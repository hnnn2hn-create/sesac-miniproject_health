-- S4-4 가족 초대·권한(PRD F-07-R1·R2·R4·R5·R9, 8.2 invitations·consent_requests, 8.5, 8.9 TR-2, SCR-17·18,
-- AC-F07-1·3·4·5·7·15).
-- 1) invitations: PRD 8.2 열 그대로(kind enum 포함). 0a는 kind = access만 만든다(link는 Stage 6, request는 0b B-2).
--    토큰 원문은 저장하지 않고 SHA-256 해시(16진수 64자)만 둔다. 72시간 만료, 1회 수락(accepted_at).
-- 2) 수락은 accept_invitation(definer)만. 토큰으로 초대 내용을 보여 주는 조회도 get_invitation(definer)만(8.5).
-- 3) consent_requests: 편집자가 정보주체 본인에게 보내는 동의 요청(F-01-R10, F-07-R9). 처리는 정보주체 본인만
--    resolve_consent_request(definer)로, 동의 행(granted_by_user_id = 정보주체)도 같은 함수에서 만든다.
-- 4) TR-2: profile_access의 revoked_at 설정·can_edit 해제 때 그 사용자가 그 프로필로 만든 유효 링크를 폐기하고
--    링크마다 감사 1건. 같은 트리거가 권한 변경 자체도 감사에 남긴다(S6 4단계 "profile_access 갱신, audit_logs 기록").
-- 5) S3-2 이월: 편집 권한을 잃은 생성자는 자기 링크를 볼 수도, 잠금을 풀 수도 없다(share_links_select·unlock_share_link).

create type public.invitation_kind as enum ('access', 'link', 'request');
create type public.access_preset as enum ('view', 'view_edit');
create type public.consent_request_result as enum ('granted', 'declined');

-- ---------------------------------------------------------------------------
-- invitations(8.2)
-- ---------------------------------------------------------------------------

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  profile_id uuid references public.profiles (id) on delete cascade,
  kind public.invitation_kind not null default 'access',
  preset public.access_preset not null,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- 호칭(관리 요청만, 0b)
  label text check (label is null or char_length(label) <= 40),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours',
  accepted_at timestamptz,
  rejected_at timestamptz,
  check ((kind = 'request') = (profile_id is null)),
  check (label is null or kind = 'request'),
  check (expires_at > created_at and expires_at <= created_at + interval '72 hours'),
  check (accepted_at is null or rejected_at is null)
);
create index invitations_profile_id_idx on public.invitations (profile_id, created_at desc);

-- ---------------------------------------------------------------------------
-- consent_requests(8.2)
-- ---------------------------------------------------------------------------

create table public.consent_requests (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid default auth.uid() references auth.users (id) on delete set null,
  types public.consent_type[] not null
    check (cardinality(types) > 0 and types <@ array['sensitive', 'overseas_transfer']::public.consent_type[]),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  result public.consent_request_result,
  check ((resolved_at is null) = (result is null))
);
-- 같은 요청자가 같은 프로필에 대기 중인 요청은 하나만
create unique index consent_requests_pending_key on public.consent_requests (profile_id, requested_by)
  where resolved_at is null;

-- ---------------------------------------------------------------------------
-- RLS(8.5)
-- ---------------------------------------------------------------------------

alter table public.invitations enable row level security;
alter table public.consent_requests enable row level security;
revoke all on table public.invitations, public.consent_requests from public, anon, authenticated;
grant all on table public.invitations, public.consent_requests to service_role;

-- invitations: token_hash는 읽을 수 없다(열 권한). update 정책 없음(수락·거절은 definer 함수).
grant select (id, profile_id, kind, preset, created_by, label, created_at, expires_at, accepted_at, rejected_at)
  on table public.invitations to authenticated;
grant insert (token_hash, profile_id, kind, preset) on table public.invitations to authenticated;
grant delete on table public.invitations to authenticated;

create policy invitations_select on public.invitations
  for select to authenticated
  using (
    (kind <> 'request' and (select private.is_manager(profile_id)))
    or (kind = 'request' and profile_id is null and created_by = (select auth.uid()))
  );

-- 0a는 access만(link는 Stage 6, request는 0b B-2에서 정책을 넓힌다)
create policy invitations_insert on public.invitations
  for insert to authenticated
  with check (kind = 'access' and created_by = (select auth.uid()) and (select private.is_manager(profile_id)));

create policy invitations_delete on public.invitations
  for delete to authenticated
  using (
    (kind <> 'request' and (select private.is_manager(profile_id)))
    or (kind = 'request' and profile_id is null and created_by = (select auth.uid()))
  );

-- consent_requests: select는 요청자 또는 정보주체 본인, insert는 편집 가능한 남의 본인 계정 프로필.
-- update는 사용자 권한 없음(정보주체 본인이 resolve_consent_request로만 처리).
grant select on table public.consent_requests to authenticated;
grant insert (profile_id, types) on table public.consent_requests to authenticated;

create policy consent_requests_select on public.consent_requests
  for select to authenticated
  using (
    requested_by = (select auth.uid())
    or profile_id in (select p.id from public.profiles p where p.account_user_id = (select auth.uid()))
  );

create policy consent_requests_insert on public.consent_requests
  for insert to authenticated
  with check (
    requested_by = (select auth.uid())
    and profile_id in (select private.editable_profile_ids())
    and profile_id in (
      select p.id from public.profiles p
      where p.account_user_id is not null and p.account_user_id <> (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- create_invitation(F-07-R1·R2): 해당 프로필 is_manager만, kind = access, 프리셋 2개. 토큰 원문은 이때만 반환.
-- 토큰은 gen_random_uuid() 두 개(244비트)를 base64url로 적는다(share_links와 같은 방식).
-- ---------------------------------------------------------------------------

create function public.create_invitation(p_profile_id uuid, p_preset public.access_preset)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_id uuid;
  v_expires timestamptz;
begin
  if v_uid is null or p_profile_id is null or not private.is_manager(p_profile_id)
     or not (p_profile_id in (select private.viewable_profile_ids())) then
    raise exception 'create_invitation: 이 프로필에 가족을 초대할 권한이 없습니다' using errcode = '42501';
  end if;
  if p_preset is null then
    raise exception 'create_invitation: 권한(보기·보기+편집)을 골라 주세요' using errcode = '22023';
  end if;

  v_token := translate(
    encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'),
    '+/=', '-_');
  insert into public.invitations (token_hash, profile_id, kind, preset, created_by)
  values (private.sha256_hex(v_token), p_profile_id, 'access', p_preset, v_uid)
  returning id, invitations.expires_at into v_id, v_expires;

  perform private.write_audit('user', v_uid, p_profile_id, 'invitation.create', 'invitation:' || v_id);
  invitation_id := v_id;
  token := v_token;
  expires_at := v_expires;
  return next;
end;
$$;
revoke all on function public.create_invitation(uuid, public.access_preset) from public, anon;
grant execute on function public.create_invitation(uuid, public.access_preset) to authenticated;

-- ---------------------------------------------------------------------------
-- 초대 상태 판정(get_invitation·accept_invitation 공통). 반환: ok · expired · accepted · rejected · invalid
-- (만든 사람이 더는 관리자가 아니거나 프로필 삭제 요청 중이면 invalid).
-- ---------------------------------------------------------------------------

create function private.invitation_status(p_inv public.invitations)
returns text
language sql stable security definer set search_path = ''
as $$
  select case
    when p_inv.accepted_at is not null then 'accepted'
    when p_inv.rejected_at is not null then 'rejected'
    when p_inv.expires_at <= now() then 'expired'
    when p_inv.kind <> 'access'
      or exists (select 1 from public.profiles p where p.id = p_inv.profile_id and p.deletion_requested_at is not null)
      or not exists (
        select 1 from public.profile_access a
        where a.profile_id = p_inv.profile_id and a.user_id = p_inv.created_by and a.is_manager and a.revoked_at is null)
      then 'invalid'
    else 'ok'
  end
$$;
revoke all on function private.invitation_status(public.invitations) from public;

-- 표시용 이름: 그 사용자의 본인 프로필 이름(없으면 null)
create function private.user_display_name(p_user_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select p.display_name from public.profiles p where p.account_user_id = p_user_id
$$;
revoke all on function private.user_display_name(uuid) from public;

-- ---------------------------------------------------------------------------
-- get_invitation(SCR-18): 토큰으로 초대 내용을 본다. 건강정보는 주지 않는다.
-- 초대한 사람 이름(F-07-R1 링크 유출 대비), 대상 프로필 이름, 프리셋, 만료 시각, 정보주체 본인 동의 상태(F-07-R9).
-- ---------------------------------------------------------------------------

create function public.get_invitation(p_token text)
returns table (
  status text,
  inviter_name text,
  profile_display_name text,
  preset public.access_preset,
  expires_at timestamptz,
  subject_has_sensitive boolean,
  subject_has_overseas boolean
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_inv public.invitations%rowtype;
begin
  if auth.uid() is null then
    raise exception 'get_invitation: 로그인이 필요합니다' using errcode = '42501';
  end if;
  select i.* into v_inv from public.invitations i
  where p_token is not null and i.token_hash = private.sha256_hex(p_token);
  if not found then
    status := 'not_found';
    return next;
    return;
  end if;
  status := private.invitation_status(v_inv);
  inviter_name := private.user_display_name(v_inv.created_by);
  select p.display_name into profile_display_name from public.profiles p where p.id = v_inv.profile_id;
  preset := v_inv.preset;
  expires_at := v_inv.expires_at;
  subject_has_sensitive := private.has_subject_consent(v_inv.profile_id, 'sensitive');
  subject_has_overseas := private.has_subject_consent(v_inv.profile_id, 'overseas_transfer');
  return next;
end;
$$;
revoke all on function public.get_invitation(text) from public, anon;
grant execute on function public.get_invitation(text) to authenticated;

-- ---------------------------------------------------------------------------
-- accept_invitation(F-07-R1, AC-F07-1): 만료·수락·거절·무효 초대는 거부하고 profile_access를 만들지 않는다.
-- 정보주체 본인·이미 유효한 권한이 있는 사람은 거부. 예전에 철회된 권한 행이 있으면 그 행을 다시 살린다.
-- ---------------------------------------------------------------------------

create function public.accept_invitation(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_inv public.invitations%rowtype;
  v_status text;
  v_edit boolean;
begin
  if v_uid is null then
    raise exception 'accept_invitation: 로그인이 필요합니다' using errcode = '42501';
  end if;
  select i.* into v_inv from public.invitations i
  where p_token is not null and i.token_hash = private.sha256_hex(p_token)
  for update;
  if not found then
    raise exception 'accept_invitation: 초대를 찾을 수 없습니다' using errcode = 'P0002';
  end if;
  v_status := private.invitation_status(v_inv);
  if v_status <> 'ok' then
    raise exception 'accept_invitation: 수락할 수 없는 초대입니다(%)', v_status using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles p where p.id = v_inv.profile_id and p.account_user_id = v_uid) then
    raise exception 'accept_invitation: 내 프로필의 초대는 수락할 수 없습니다' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.profile_access a
    where a.profile_id = v_inv.profile_id and a.user_id = v_uid and a.revoked_at is null and a.can_view
  ) then
    raise exception 'accept_invitation: 이미 이 프로필의 가족입니다' using errcode = '23505';
  end if;

  v_edit := v_inv.preset = 'view_edit';
  insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by)
  values (v_inv.profile_id, v_uid, true, v_edit, false, false, v_inv.created_by)
  on conflict (profile_id, user_id) do update
    set can_view = true, can_edit = v_edit, can_notify = false, is_manager = false,
        hidden_record_types = '{}', granted_by = v_inv.created_by, revoked_at = null;

  update public.invitations i set accepted_at = now() where i.id = v_inv.id;
  perform private.write_audit('user', v_uid, v_inv.profile_id, 'invitation.accept', 'invitation:' || v_inv.id);
  return v_inv.profile_id;
end;
$$;
revoke all on function public.accept_invitation(text) from public, anon;
grant execute on function public.accept_invitation(text) to authenticated;

-- ---------------------------------------------------------------------------
-- resolve_consent_request(F-07-R9, AC-F07-15): 정보주체 본인만. 고른 항목은 정보주체 명의로 동의를 남기고
-- (이미 유효한 동의가 있으면 다시 넣지 않음), 하나도 고르지 않으면 거절(declined)로 닫는다.
-- 요청한 항목에 sensitive가 있으면 sensitive 없이 overseas_transfer만 주는 것은 거부(화면의 수락 버튼 규칙과 같다).
-- ---------------------------------------------------------------------------

create function public.resolve_consent_request(
  p_request_id uuid,
  p_sensitive boolean,
  p_overseas boolean,
  p_version text default 'v1'
)
returns public.consent_request_result
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_req public.consent_requests%rowtype;
  v_type public.consent_type;
  v_result public.consent_request_result;
begin
  select r.* into v_req from public.consent_requests r where r.id = p_request_id for update;
  if v_uid is null or v_req.id is null
     or not exists (select 1 from public.profiles p where p.id = v_req.profile_id and p.account_user_id = v_uid) then
    raise exception 'resolve_consent_request: 정보주체 본인만 처리할 수 있습니다' using errcode = '42501';
  end if;
  if v_req.resolved_at is not null then
    raise exception 'resolve_consent_request: 이미 처리한 요청입니다' using errcode = '22023';
  end if;
  if p_version is null or btrim(p_version) = '' then
    raise exception 'resolve_consent_request: 동의 문서 버전이 없습니다' using errcode = '22023';
  end if;
  if coalesce(p_overseas, false) and not coalesce(p_sensitive, false) and 'sensitive' = any (v_req.types) then
    raise exception 'resolve_consent_request: 민감정보 처리 동의가 먼저입니다' using errcode = '22023';
  end if;

  v_result := 'declined';
  foreach v_type in array v_req.types loop
    if (v_type = 'sensitive' and coalesce(p_sensitive, false))
       or (v_type = 'overseas_transfer' and coalesce(p_overseas, false)) then
      v_result := 'granted';
      if not private.has_subject_consent(v_req.profile_id, v_type) then
        insert into public.consents (profile_id, granted_by_user_id, type, version)
        values (v_req.profile_id, v_uid, v_type, p_version);
      end if;
    end if;
  end loop;

  update public.consent_requests r set resolved_at = now(), result = v_result where r.id = v_req.id;
  perform private.write_audit('user', v_uid, v_req.profile_id, 'consent_request.' || v_result::text,
    'consent_request:' || v_req.id);
  return v_result;
end;
$$;
revoke all on function public.resolve_consent_request(uuid, boolean, boolean, text) from public, anon;
grant execute on function public.resolve_consent_request(uuid, boolean, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- TR-2(8.9, F-07-R4, AC-F07-3): profile_access after update/delete.
-- revoked_at 설정·can_edit 해제(또는 권한 행 삭제)면 그 사용자가 그 프로필로 만든 유효 링크를 모두 폐기하고 링크마다 감사 1건.
-- 정보주체 본인은 권한 행과 상관없이 편집할 수 있으므로 제외한다. 프로필·사용자 물리 삭제(cascade) 중에는 하지 않는다.
-- 권한 변경 자체도 감사에 남긴다(누가 바꿨는지는 auth.uid(), 없으면 system).
-- ---------------------------------------------------------------------------

create function private.tr2_profile_access_changed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_kind public.audit_actor_kind := case when auth.uid() is null then 'system' else 'user' end;
  v_lost_edit boolean;
  v_link record;
  -- definer 트리거 안의 current_user는 소유자라서 요청의 역할(set role)로 판정한다. 워커·마이그레이션은 감사 대상 아님.
  v_user_session boolean := coalesce(current_setting('role', true), '') in ('authenticated', 'anon');
begin
  -- 프로필이 지워지는 중이거나 사용자가 지워지는 중(cascade)이면 아무것도 하지 않는다
  if not exists (select 1 from public.profiles p where p.id = old.profile_id)
     or not exists (select 1 from auth.users u where u.id = old.user_id) then
    return null;
  end if;

  if tg_op = 'DELETE' then
    v_lost_edit := old.revoked_at is null and old.can_edit;
    if v_user_session then
      perform private.write_audit(v_kind, v_actor, old.profile_id, 'profile_access.delete',
        'user:' || private.audit_subject_ref('user', old.user_id));
    end if;
  else
    v_lost_edit := old.revoked_at is null and old.can_edit and (new.revoked_at is not null or not new.can_edit);
    -- 권한 변경 감사는 사용자 세션의 직접 변경만(definer 함수는 스스로 감사를 남긴다)
    if not v_user_session then
      null;
    elsif new.revoked_at is not null and old.revoked_at is null then
      perform private.write_audit(v_kind, v_actor, new.profile_id, 'profile_access.revoke',
        'user:' || private.audit_subject_ref('user', new.user_id));
    elsif new.can_view is distinct from old.can_view or new.can_edit is distinct from old.can_edit
       or new.is_manager is distinct from old.is_manager or new.revoked_at is distinct from old.revoked_at then
      perform private.write_audit(v_kind, v_actor, new.profile_id, 'profile_access.update',
        'user:' || private.audit_subject_ref('user', new.user_id));
    end if;
  end if;

  if v_lost_edit
     and not exists (select 1 from public.profiles p where p.id = old.profile_id and p.account_user_id = old.user_id) then
    for v_link in
      update public.share_links l set revoked_at = now()
      where l.profile_id = old.profile_id and l.created_by = old.user_id and l.revoked_at is null
      returning l.id
    loop
      perform private.write_audit(v_kind, v_actor, old.profile_id, 'share_link.revoke_auto', 'share_link:' || v_link.id);
    end loop;
  end if;
  return null;
end;
$$;
revoke all on function private.tr2_profile_access_changed() from public;

create trigger tr2_profile_access_changed
  after update or delete on public.profile_access
  for each row execute function private.tr2_profile_access_changed();

-- ---------------------------------------------------------------------------
-- S3-2 이월: 편집 권한을 잃은 생성자는 자기 링크를 볼 수 없고 잠금도 풀 수 없다.
-- (폐기는 TR-2가 이미 했으므로 revoke_share_link는 그대로 둔다.)
-- ---------------------------------------------------------------------------

drop policy share_links_select on public.share_links;
create policy share_links_select on public.share_links
  for select to authenticated
  using (
    (created_by = (select auth.uid()) and profile_id in (select private.editable_profile_ids()))
    or (select private.is_manager(profile_id))
    or profile_id in (select p.id from public.profiles p where p.account_user_id = (select auth.uid()))
  );

create or replace function public.unlock_share_link(p_link_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_link public.share_links%rowtype;
begin
  select l.* into v_link from public.share_links l where l.id = p_link_id for update;
  if v_uid is null or v_link.id is null or v_link.created_by is distinct from v_uid
     or not (v_link.profile_id in (select private.editable_profile_ids())) then
    raise exception 'unlock_share_link: 링크를 만든 사람만 잠금을 풀 수 있습니다' using errcode = '42501';
  end if;
  update public.share_links l set locked_at = null, pin_fail_count = 0 where l.id = v_link.id;
  perform private.write_audit('user', v_uid, v_link.profile_id, 'share_link.unlock', 'share_link:' || v_link.id);
end;
$$;

-- ---------------------------------------------------------------------------
-- S4-2 검토 반영: 체크 취소도 지금 편집 권한이 있어야 한다(30분 안에 "보기"로 낮춰진 사람의 취소 거부).
-- ---------------------------------------------------------------------------

drop policy medication_logs_update on public.medication_logs;
create policy medication_logs_update on public.medication_logs
  for update to authenticated
  using (
    checked_by = (select auth.uid()) and canceled_at is null and taken_at > now() - interval '30 minutes'
    and profile_id in (select private.editable_profile_ids())
  )
  with check (checked_by = (select auth.uid()) and canceled_at is not null);
