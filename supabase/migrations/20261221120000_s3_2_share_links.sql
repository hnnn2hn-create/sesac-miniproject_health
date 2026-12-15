-- S3-2 공유 링크·PDF(PRD F-04-R5·R6·R7·R7b·R9·R10·R14, 8.2 share_links, 8.4 create/resolve/revoke/unlock_share_link,
-- 8.5 share_links, 8.9 TR-3).
-- 1) share_links: 토큰 원문은 저장하지 않고 SHA-256 해시(16진수 64자)만 둔다. PIN도 소금 + SHA-256 해시만.
--    사용자 쓰기 정책이 없다(insert·update·delete 권한 없음). 모든 열은 아래 definer 함수로만 쓴다(F-04-R14).
--    select는 생성자·정보주체 본인·is_manager만, 그리고 token_hash·pin_hash·card_snapshot 열은 읽을 수 없다(열 권한).
-- 2) 스냅샷은 만드는 순간 private.card_document(S3-1)로 집계해 고정한다(F-04-R12, TR-3).
-- 3) resolve_share_link는 차단·PIN 오답에 예외를 던지지 않고 상태값을 돌려준다(카운터·감사가 롤백되지 않게, F-04-R7).
-- 4) 만료·폐기 뒤 스냅샷 파기(F-04-R10): 매일 KST 00:15 = '15 15 * * *'(UTC).
-- TR-6(14세 유예 종료 검사)은 Stage 6, TR-2(권한 철회 시 링크 폐기)는 S4-4, 열람 주체 구분(R7a)은 0b B-5.

create table public.share_links (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_by uuid references auth.users (id) on delete set null,
  card_snapshot jsonb,
  card_schema_version text,
  -- 익명 원본 공개는 P1(F-04-R8). 0a는 항상 false.
  include_originals boolean not null default false check (not include_originals),
  -- 방문 진료과 초점은 Stage 1(F-04-R16). 0a는 null만.
  focus_department text check (focus_department is null),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  snapshot_purged_at timestamptz,
  -- '소금$sha256(소금:PIN) 16진수'. 화면에는 has_pin만 보인다.
  pin_hash text,
  has_pin boolean generated always as (pin_hash is not null) stored,
  pin_fail_count int not null default 0 check (pin_fail_count >= 0),
  locked_at timestamptz,
  max_views int check (max_views is null or max_views > 0),
  view_count int not null default 0 check (view_count >= 0),
  check (expires_at > created_at and expires_at <= created_at + interval '24 hours')
);
create index share_links_profile_id_idx on public.share_links (profile_id, created_at desc);

-- ---------------------------------------------------------------------------
-- TR-3(8.9): card_snapshot은 null로 바꾸는 것(파기)만, token_hash·profile_id는 바꿀 수 없다.
-- created_by는 사용자 물리 삭제(FK set null)로 null이 되는 것만 허용한다. 만료 연장도 막는다(F-04-R14).
-- ---------------------------------------------------------------------------

create function private.tr3_share_links_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.card_snapshot is distinct from old.card_snapshot and new.card_snapshot is not null then
    raise exception 'TR-3: 카드 스냅샷은 고칠 수 없습니다(파기만 가능)' using errcode = 'P0001';
  end if;
  if new.token_hash is distinct from old.token_hash or new.profile_id is distinct from old.profile_id then
    raise exception 'TR-3: 링크의 토큰·프로필은 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  if new.created_by is distinct from old.created_by and new.created_by is not null then
    raise exception 'TR-3: 링크 생성자는 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  if new.expires_at is distinct from old.expires_at then
    raise exception 'TR-3: 만료 시각은 바꿀 수 없습니다' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.tr3_share_links_guard() from public;

create trigger tr3_share_links_guard
  before update on public.share_links
  for each row execute function private.tr3_share_links_guard();

-- ---------------------------------------------------------------------------
-- RLS(8.5): select만 정책, insert·update·delete는 사용자 정책·권한 없음.
-- ---------------------------------------------------------------------------

alter table public.share_links enable row level security;
revoke all on table public.share_links from public, anon, authenticated;
grant select (
  id, profile_id, created_by, card_schema_version, include_originals, focus_department, created_at, expires_at,
  revoked_at, snapshot_purged_at, has_pin, pin_fail_count, locked_at, max_views, view_count
) on table public.share_links to authenticated;
grant all on table public.share_links to service_role;

create policy share_links_select on public.share_links
  for select to authenticated
  using (
    created_by = (select auth.uid())
    or (select private.is_manager(profile_id))
    or profile_id in (select p.id from public.profiles p where p.account_user_id = (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- 해시(토큰·PIN). pg_catalog.sha256(PG 11+)만 쓴다(확장 없음).
-- ---------------------------------------------------------------------------

create function private.sha256_hex(p_text text)
returns text
language sql immutable security definer set search_path = ''
as $$
  select encode(sha256(convert_to(p_text, 'UTF8')), 'hex')
$$;
revoke all on function private.sha256_hex(text) from public;

-- ---------------------------------------------------------------------------
-- create_share_link(8.4): editable, ttl 1·6·24시간, PIN 숫자 6자리(선택), focus_department는 null만.
-- 토큰은 gen_random_uuid() 두 개(각 122비트 난수)를 이어 base64url로 적는다(244비트, F-04-R5 128비트 이상).
-- 스냅샷 = 카드 문서(as_of = now()) + generated_at + 표시용 이름·나이(PUB-01 머리글).
-- ---------------------------------------------------------------------------

create function public.create_share_link(
  p_profile_id uuid,
  p_ttl_hours int default 24,
  p_pin text default null,
  p_focus_department text default null
)
returns table (link_id uuid, token text)
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_token text;
  v_salt text;
  v_id uuid;
  v_now timestamptz := now();
  v_subject jsonb;
begin
  if v_uid is null or p_profile_id is null or not (p_profile_id in (select private.editable_profile_ids())) then
    raise exception 'create_share_link: 편집 권한이 없습니다' using errcode = '42501';
  end if;
  if p_ttl_hours is null or p_ttl_hours not in (1, 6, 24) then
    raise exception 'create_share_link: 유효기간은 1·6·24시간 중 하나입니다' using errcode = '22023';
  end if;
  if p_pin is not null and p_pin !~ '^[0-9]{6}$' then
    raise exception 'create_share_link: PIN은 숫자 6자리입니다' using errcode = '22023';
  end if;
  if p_focus_department is not null then
    raise exception 'create_share_link: 방문 진료과 초점은 아직 쓸 수 없습니다' using errcode = '22023';
  end if;

  v_token := translate(
    encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'),
    '+/=', '-_');
  if p_pin is not null then
    v_salt := replace(gen_random_uuid()::text, '-', '');
  end if;
  select jsonb_build_object(
      'display_name', p.display_name,
      'age', date_part('year', age(private.today_kst(), p.birth_date))::int)
    into v_subject
  from public.profiles p where p.id = p_profile_id;

  insert into public.share_links (token_hash, profile_id, created_by, card_snapshot, card_schema_version, created_at, expires_at, pin_hash)
  values (
    private.sha256_hex(v_token),
    p_profile_id,
    v_uid,
    private.card_document(p_profile_id, v_now)
      || jsonb_build_object(
        'generated_at', to_char(v_now at time zone 'Asia/Seoul', 'YYYY-MM-DD"T"HH24:MI:SS"+09:00"'),
        'subject', v_subject),
    '1.0.0',
    v_now,
    v_now + make_interval(hours => p_ttl_hours),
    case when p_pin is null then null else v_salt || '$' || private.sha256_hex(v_salt || ':' || p_pin) end
  )
  returning id into v_id;

  perform private.write_audit('user', v_uid, p_profile_id, 'share_link.create', 'share_link:' || v_id);
  link_id := v_id;
  token := v_token;
  return next;
end;
$$;
revoke all on function public.create_share_link(uuid, int, text, text) from public, anon;
grant execute on function public.create_share_link(uuid, int, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- resolve_share_link(8.4, F-04-R7): anon·authenticated. 해시·삭제 요청·폐기·만료·조회 상한·잠금·PIN 순으로 검사한다.
-- 반환 status: ok · expired · revoked · locked · pin_required · pin_wrong · not_found(없는 해시, 감사 없음).
-- ok일 때만 card_snapshot을 돌려준다. 열람·차단·오답은 모두 actor_kind = share_link로 감사 1건.
-- PIN 5회 오답이면 locked_at을 설정하고 locked를 돌려준다(올바른 PIN으로도 열리지 않음).
-- ---------------------------------------------------------------------------

create function public.resolve_share_link(p_token_hash text, p_pin text default null)
returns table (status text, card_snapshot jsonb)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_link public.share_links%rowtype;
  v_deleting boolean;
  v_status text;
  v_salt text;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    status := 'not_found';
    return next;
    return;
  end if;
  select l.* into v_link from public.share_links l where l.token_hash = p_token_hash for update;
  if not found then
    status := 'not_found';
    return next;
    return;
  end if;
  select p.deletion_requested_at is not null into v_deleting from public.profiles p where p.id = v_link.profile_id;

  v_status := case
    when v_deleting or v_link.revoked_at is not null then 'revoked'
    when v_link.expires_at <= now() or v_link.card_snapshot is null then 'expired'
    when v_link.max_views is not null and v_link.view_count >= v_link.max_views then 'expired'
    when v_link.locked_at is not null then 'locked'
    when v_link.pin_hash is not null and (p_pin is null or p_pin = '') then 'pin_required'
    else null
  end;

  if v_status is null and v_link.pin_hash is not null then
    v_salt := split_part(v_link.pin_hash, '$', 1);
    if v_link.pin_hash <> v_salt || '$' || private.sha256_hex(v_salt || ':' || p_pin) then
      update public.share_links l
      set pin_fail_count = l.pin_fail_count + 1,
          locked_at = case when l.pin_fail_count + 1 >= 5 then now() else null end
      where l.id = v_link.id;
      v_status := case when v_link.pin_fail_count + 1 >= 5 then 'locked' else 'pin_wrong' end;
    end if;
  end if;

  if v_status is null then
    update public.share_links l set view_count = l.view_count + 1 where l.id = v_link.id;
    perform private.write_audit('share_link', v_link.id, v_link.profile_id, 'share_link.view', null);
    status := 'ok';
    card_snapshot := v_link.card_snapshot;
    return next;
    return;
  end if;

  perform private.write_audit('share_link', v_link.id, v_link.profile_id, 'share_link.blocked', v_status);
  status := v_status;
  return next;
end;
$$;
revoke all on function public.resolve_share_link(text, text) from public;
grant execute on function public.resolve_share_link(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- revoke_share_link / unlock_share_link(8.4). 볼 수 없거나 권한이 없으면 같은 오류(링크가 있는지 알리지 않음).
-- ---------------------------------------------------------------------------

create function public.revoke_share_link(p_link_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_link public.share_links%rowtype;
  v_subject uuid;
begin
  select l.* into v_link from public.share_links l where l.id = p_link_id for update;
  select p.account_user_id into v_subject from public.profiles p where p.id = v_link.profile_id;
  if v_uid is null or v_link.id is null
     or not coalesce(v_link.created_by = v_uid or v_subject = v_uid or private.is_manager(v_link.profile_id), false) then
    raise exception 'revoke_share_link: 폐기할 수 없는 링크입니다' using errcode = '42501';
  end if;
  if v_link.revoked_at is null then
    update public.share_links l set revoked_at = now() where l.id = v_link.id;
    -- 폐기한 사람을 남긴다(생성자가 아닌 정보주체·관리자 폐기 포함, AC-F04-14).
    perform private.write_audit('user', v_uid, v_link.profile_id, 'share_link.revoke', 'share_link:' || v_link.id);
  end if;
end;
$$;
revoke all on function public.revoke_share_link(uuid) from public, anon;
grant execute on function public.revoke_share_link(uuid) to authenticated;

create function public.unlock_share_link(p_link_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_link public.share_links%rowtype;
begin
  select l.* into v_link from public.share_links l where l.id = p_link_id for update;
  if v_uid is null or v_link.id is null or v_link.created_by is distinct from v_uid then
    raise exception 'unlock_share_link: 링크를 만든 사람만 잠금을 풀 수 있습니다' using errcode = '42501';
  end if;
  update public.share_links l set locked_at = null, pin_fail_count = 0 where l.id = v_link.id;
  perform private.write_audit('user', v_uid, v_link.profile_id, 'share_link.unlock', 'share_link:' || v_link.id);
end;
$$;
revoke all on function public.unlock_share_link(uuid) from public, anon;
grant execute on function public.unlock_share_link(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 스냅샷 파기(F-04-R10, AC-F04-20). 만료·폐기 중 이른 시각에서 6일이 지나면 파기한다.
-- 하루 한 번 돌므로 6일 기준이어야 "7일 안에"를 지킨다. 열람 이력(view_count·감사)은 남는다.
-- ---------------------------------------------------------------------------

create function private.purge_snapshot(p_now timestamptz default now())
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  update public.share_links l
  set card_snapshot = null, snapshot_purged_at = p_now
  where l.card_snapshot is not null
    and least(l.expires_at, coalesce(l.revoked_at, l.expires_at)) <= p_now - interval '6 days';
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.purge_snapshot(timestamptz) from public;

select cron.schedule('purge-share-snapshot', '15 15 * * *', $$select private.purge_snapshot()$$);
