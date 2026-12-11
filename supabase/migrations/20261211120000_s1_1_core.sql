-- S1-1 핵심 스키마·헬퍼·RLS·감사
-- PRD 8.1·8.2(profiles, profile_access, consents, audit_logs, audit_subjects), 8.4 헬퍼, 8.5 RLS, 8.9 TR-1, 8.12 감사 가명.
-- 규칙(MVP-SPEC 2절): 함수·트리거는 security definer + set search_path = '', 헬퍼는 private 스키마,
-- 정책 안 auth.uid()와 헬퍼는 (select ...)로 감싼다, 날짜는 private.today_kst()로만 판정한다.
-- 권한은 Supabase 기본 노출 설정과 상관없이 같게 동작하도록 모두 회수한 뒤 필요한 것만 준다.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------------------
-- 열거형
-- ---------------------------------------------------------------------------

-- PRD 6.2의 동의 9종(MVP 화면은 3종)
create type public.consent_type as enum (
  'terms', 'sensitive', 'overseas_transfer', 'legal_guardian', 'proxy_registration',
  'subject_confirmation', 'emergency_card', 'org_share', 'messaging'
);
create type public.audit_actor_kind as enum ('user', 'share_link', 'system');
create type public.audit_subject_kind as enum ('user', 'profile');

-- ---------------------------------------------------------------------------
-- 테이블
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  -- null이면 관리 프로필(Stage 6). 계정 물리 삭제 시 본인 프로필과 건강정보도 지운다(8.12).
  account_user_id uuid references auth.users (id) on delete cascade,
  display_name text not null check (btrim(display_name) <> ''),
  birth_date date not null,
  created_at timestamptz not null default now(),
  -- 설정되면 헬퍼가 이 프로필을 뺀다(F-11-R4)
  deletion_requested_at timestamptz
);
-- 계정마다 본인 프로필은 하나
create unique index profiles_account_user_id_key on public.profiles (account_user_id)
  where account_user_id is not null;

create table public.profile_access (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  can_view boolean not null default false,
  can_edit boolean not null default false,
  can_notify boolean not null default false,
  is_manager boolean not null default false,
  hidden_record_types text[] not null default '{}',
  granted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  unique (profile_id, user_id)
);
create index profile_access_user_id_idx on public.profile_access (user_id);

create table public.consents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- 다른 사람 프로필에 남은 행위자 칼럼은 set null(8.12)
  granted_by_user_id uuid references auth.users (id) on delete set null,
  type public.consent_type not null,
  version text not null,
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index consents_profile_id_idx on public.consents (profile_id);

-- 가명 매핑. 물리 삭제 때 행을 지워 감사 로그의 가명을 되돌릴 수 없게 한다(8.12). FK를 두지 않는다.
create table public.audit_subjects (
  id uuid primary key default gen_random_uuid(),
  subject_kind public.audit_subject_kind not null,
  subject_id uuid not null,
  created_at timestamptz not null default now(),
  unique (subject_kind, subject_id)
);

-- 추가만 가능. actor_ref·profile_ref는 audit_subjects의 무작위 ID(FK 아님).
create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_kind public.audit_actor_kind not null,
  actor_ref uuid,
  profile_ref uuid,
  action text not null,
  target text,
  created_at timestamptz not null default now()
);
create index audit_logs_profile_ref_idx on public.audit_logs (profile_ref);

-- ---------------------------------------------------------------------------
-- 헬퍼(PRD 8.4)
-- ---------------------------------------------------------------------------

create function private.today_kst()
returns date
language sql stable security definer set search_path = ''
as $$
  select (now() at time zone 'Asia/Seoul')::date
$$;

-- 본인 프로필 + can_view이고 철회되지 않은 권한의 프로필. 삭제 요청 프로필은 뺀다.
create function private.viewable_profile_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.deletion_requested_at is null
    and (
      p.account_user_id = (select auth.uid())
      or exists (
        select 1 from public.profile_access a
        where a.profile_id = p.id
          and a.user_id = (select auth.uid())
          and a.can_view
          and a.revoked_at is null
      )
    )
$$;

-- viewable과 같되 can_edit 기준
create function private.editable_profile_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.deletion_requested_at is null
    and (
      p.account_user_id = (select auth.uid())
      or exists (
        select 1 from public.profile_access a
        where a.profile_id = p.id
          and a.user_id = (select auth.uid())
          and a.can_edit
          and a.revoked_at is null
      )
    )
$$;

create function private.is_manager(p_profile_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profile_access a
    where a.profile_id = p_profile_id
      and a.user_id = (select auth.uid())
      and a.is_manager
      and a.revoked_at is null
  )
$$;

-- 동의 insert·철회 권한(8.5 consents): 본인 계정 프로필이면 정보주체 본인, 관리 프로필이면 그 프로필의 is_manager
create function private.can_manage_consent(p_profile_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_profile_id
      and (
        p.account_user_id = (select auth.uid())
        or (p.account_user_id is null and private.is_manager(p.id))
      )
  )
$$;

-- 감사 로그 열람 대상의 가명(8.5 audit_logs select): 정보주체 본인 또는 그 프로필의 is_manager
create function private.audit_readable_profile_refs()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select s.id
  from public.audit_subjects s
  join public.profiles p on p.id = s.subject_id
  where s.subject_kind = 'profile'
    and (p.account_user_id = (select auth.uid()) or private.is_manager(p.id))
$$;

revoke all on function
  private.today_kst(),
  private.viewable_profile_ids(),
  private.editable_profile_ids(),
  private.is_manager(uuid),
  private.can_manage_consent(uuid),
  private.audit_readable_profile_refs()
from public;
grant execute on function
  private.today_kst(),
  private.viewable_profile_ids(),
  private.editable_profile_ids(),
  private.is_manager(uuid),
  private.can_manage_consent(uuid),
  private.audit_readable_profile_refs()
to authenticated;

-- ---------------------------------------------------------------------------
-- 감사 기록(8.12 가명)
-- ---------------------------------------------------------------------------

-- 대상의 가명을 돌려준다. 없으면 무작위 UUID로 만든다.
create function private.audit_subject_ref(p_kind public.audit_subject_kind, p_subject_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_ref uuid;
begin
  if p_subject_id is null then
    return null;
  end if;
  insert into public.audit_subjects (subject_kind, subject_id)
  values (p_kind, p_subject_id)
  on conflict (subject_kind, subject_id) do nothing;
  select s.id into v_ref
  from public.audit_subjects s
  where s.subject_kind = p_kind and s.subject_id = p_subject_id;
  return v_ref;
end;
$$;

-- definer 함수·트리거만 부른다(사용자 실행 권한 없음).
-- actor_kind = user면 사용자 가명, share_link면 링크 ID(사람이 아님), system이면 null.
create function private.write_audit(
  p_actor_kind public.audit_actor_kind,
  p_actor_id uuid,
  p_profile_id uuid,
  p_action text,
  p_target text default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.audit_logs (actor_kind, actor_ref, profile_ref, action, target)
  values (
    p_actor_kind,
    case p_actor_kind
      when 'user' then private.audit_subject_ref('user', p_actor_id)
      when 'share_link' then p_actor_id
      else null
    end,
    private.audit_subject_ref('profile', p_profile_id),
    p_action,
    p_target
  );
end;
$$;

revoke all on function
  private.audit_subject_ref(public.audit_subject_kind, uuid),
  private.write_audit(public.audit_actor_kind, uuid, uuid, text, text)
from public;

-- ---------------------------------------------------------------------------
-- 본인 프로필 생성(8.5 profiles insert: definer 함수가 프로필과 is_manager 권한을 같은 트랜잭션에서 만든다)
-- ---------------------------------------------------------------------------

-- 이미 본인 프로필이 있으면 그 ID를 돌려준다.
create function private.create_own_profile(p_user_id uuid, p_display_name text, p_birth_date date)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile_id uuid;
begin
  if p_user_id is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_display_name is null or btrim(p_display_name) = '' then
    raise exception 'display_name required' using errcode = '22023';
  end if;
  if p_birth_date is null or p_birth_date > private.today_kst() then
    raise exception 'invalid birth_date' using errcode = '22023';
  end if;

  select p.id into v_profile_id from public.profiles p where p.account_user_id = p_user_id;
  if v_profile_id is not null then
    return v_profile_id;
  end if;

  insert into public.profiles (account_user_id, display_name, birth_date)
  values (p_user_id, btrim(p_display_name), p_birth_date)
  returning id into v_profile_id;

  insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by)
  values (v_profile_id, p_user_id, true, true, true, true, p_user_id);

  return v_profile_id;
end;
$$;
revoke all on function private.create_own_profile(uuid, text, date) from public;

-- 사용자가 직접 부르는 public 래퍼(가입 때 이름·생년월일을 받지 못했을 때 온보딩에서 호출)
create function public.create_own_profile(display_name text, birth_date date)
returns uuid
language sql security definer set search_path = ''
as $$
  select private.create_own_profile((select auth.uid()), display_name, birth_date)
$$;
revoke all on function public.create_own_profile(text, date) from public, anon;
grant execute on function public.create_own_profile(text, date) to authenticated;

-- 가입 시 본인 프로필·관리자 권한 생성. 가입 메타데이터(display_name, birth_date)가 없거나
-- 잘못되었으면 가입은 막지 않고 건너뛴다(그때는 public.create_own_profile로 만든다).
create function private.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := nullif(btrim(new.raw_user_meta_data ->> 'display_name'), '');
  v_birth date;
begin
  begin
    v_birth := (new.raw_user_meta_data ->> 'birth_date')::date;
  exception when others then
    v_birth := null;
  end;
  if v_name is null or v_birth is null or v_birth > private.today_kst() then
    return new;
  end if;
  perform private.create_own_profile(new.id, v_name, v_birth);
  return new;
end;
$$;
revoke all on function private.handle_new_user() from public;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------------------
-- TR-1: 마지막 유효 관리자 보호(8.9)
-- ---------------------------------------------------------------------------

create function private.tr1_keep_last_manager()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_deletion_requested_at timestamptz;
begin
  -- 유효한 관리자 행이 아니면 검사하지 않는다
  if not (old.is_manager and old.revoked_at is null) then
    return coalesce(new, old);
  end if;
  -- 관리자 자격이 그대로 남는 update는 통과
  if tg_op = 'UPDATE' and new.is_manager and new.revoked_at is null and new.profile_id = old.profile_id then
    return new;
  end if;

  -- 부모 프로필 행을 잠가 동시 제거를 직렬화한다. 행이 없으면 프로필 삭제(cascade) 중이다.
  select p.deletion_requested_at into v_deletion_requested_at
  from public.profiles p
  where p.id = old.profile_id
  for update;
  if not found or v_deletion_requested_at is not null then
    return coalesce(new, old);
  end if;
  -- 사용자 물리 삭제(cascade)에도 적용하지 않는다(8.12)
  if tg_op = 'DELETE' and not exists (select 1 from auth.users u where u.id = old.user_id) then
    return old;
  end if;

  if not exists (
    select 1 from public.profile_access a
    where a.profile_id = old.profile_id
      and a.id <> old.id
      and a.is_manager
      and a.revoked_at is null
  ) then
    raise exception 'TR-1: 프로필의 마지막 관리자는 제거할 수 없습니다'
      using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end;
$$;
revoke all on function private.tr1_keep_last_manager() from public;

create trigger tr1_keep_last_manager
  before update or delete on public.profile_access
  for each row execute function private.tr1_keep_last_manager();

-- ---------------------------------------------------------------------------
-- 권한과 RLS(8.5)
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.profile_access enable row level security;
alter table public.consents enable row level security;
alter table public.audit_subjects enable row level security;
alter table public.audit_logs enable row level security;

revoke all on table
  public.profiles, public.profile_access, public.consents, public.audit_subjects, public.audit_logs
from public, anon, authenticated;

-- profiles: insert는 definer 함수만, delete는 사용자 정책 없음(request_deletion과 워커만).
-- update는 표시 정보(display_name)만 바꿀 수 있게 열 권한으로 막는다(account_user_id·birth_date·deletion_requested_at 금지, TR-7 전까지의 장치).
grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;

create policy profiles_select on public.profiles
  for select to authenticated
  using (id in (select private.viewable_profile_ids()));

create policy profiles_update on public.profiles
  for update to authenticated
  using (id in (select private.editable_profile_ids()))
  with check (id in (select private.editable_profile_ids()));

-- profile_access: select는 본인 행 또는 그 프로필의 is_manager, 쓰기는 is_manager만
grant select, delete on table public.profile_access to authenticated;
grant insert (profile_id, user_id, can_view, can_edit, can_notify, is_manager, hidden_record_types, granted_by)
  on table public.profile_access to authenticated;
grant update (can_view, can_edit, can_notify, is_manager, hidden_record_types, revoked_at)
  on table public.profile_access to authenticated;

create policy profile_access_select on public.profile_access
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_manager(profile_id)));

create policy profile_access_insert on public.profile_access
  for insert to authenticated
  with check ((select private.is_manager(profile_id)) and granted_by = (select auth.uid()));

create policy profile_access_update on public.profile_access
  for update to authenticated
  using ((select private.is_manager(profile_id)))
  with check ((select private.is_manager(profile_id)));

create policy profile_access_delete on public.profile_access
  for delete to authenticated
  using ((select private.is_manager(profile_id)));

-- consents: delete 정책 없음. update는 withdrawn_at을 null에서 시각으로 바꾸는 것만.
grant select on table public.consents to authenticated;
grant insert (profile_id, granted_by_user_id, type, version) on table public.consents to authenticated;
grant update (withdrawn_at) on table public.consents to authenticated;

create policy consents_select on public.consents
  for select to authenticated
  using (profile_id in (select private.viewable_profile_ids()));

create policy consents_insert on public.consents
  for insert to authenticated
  with check (
    granted_by_user_id = (select auth.uid())
    and (select private.can_manage_consent(profile_id))
  );

create policy consents_withdraw on public.consents
  for update to authenticated
  using (withdrawn_at is null and (select private.can_manage_consent(profile_id)))
  with check (withdrawn_at is not null and (select private.can_manage_consent(profile_id)));

-- audit_subjects: 사용자 정책 없음(definer 함수만)
-- audit_logs: insert는 definer 함수만, update·delete 금지. select는 가명으로 거른다.
grant select on table public.audit_logs to authenticated;

create policy audit_logs_select on public.audit_logs
  for select to authenticated
  using (profile_ref in (select private.audit_readable_profile_refs()));
