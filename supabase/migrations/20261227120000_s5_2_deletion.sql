-- S5-2 동의 철회·삭제 요청(P0). PRD F-11-R1·R3·R4·R5, 8.4 request_deletion, 8.12, AC-F11-1·3·5·6·8.
-- 1) 동의 철회(F-11-R1·R5): consents.withdrawn_at이 null → 시각으로 바뀌면(사용자 직접 update든 definer든) 트리거가
--    감사 1건(consent.withdraw)을 남기고, 정보주체 기준 sensitive(관리 프로필은 legal_guardian)가 더는 없으면
--    그 프로필의 유효 공유 링크를 폐기하고(링크마다 감사) 대기 중 초대를 지운다. overseas_transfer 철회는 이후 추출만 멈춘다
--    (precheck_extraction이 이미 검사). 신규 업로드는 TR-5, 신규 추출은 precheck_extraction이 막는다(AC-F11-1).
-- 2) 서명 URL(F-11-R5): can_view_page가 정보주체 sensitive 동의도 본다(철회 뒤 발급 중단).
-- 3) request_deletion(scope, profile_id)(8.4): 'profile'은 정보주체 본인 또는 관리 프로필의 is_manager,
--    'account'는 본인 계정. 접수 즉시 deletion_requested_at → 헬퍼·resolve_share_link가 그 프로필을 뺀다(F-11-R4).
--    계정 삭제면 그 사용자의 profile_access 전부 revoke(TR-2가 링크 폐기, 마지막 관리자인 관리 프로필은 TR-1이 거부),
--    그 사용자가 만든 링크 전부 폐기, 알림 설정 끄기·구독 삭제(S4-5 이월), ban_user 작업 1건(워커만 Auth 차단, F-11-R3 ③).
-- 4) 스냅샷 파기(F-04-R10): 삭제 요청 프로필의 링크 스냅샷은 접수 때 바로 지우고, purge_snapshot도 기한과 상관없이 지운다.
-- 5) my_deletion_requests(): 진행 상태 화면(F-11-R4)용. 물리 삭제(보존 30일 뒤, Q-24 기본값)와 내보내기는 0b B-1.
-- jobs.user_id는 ban_user 작업에만 쓰는 대상 사용자 ID다(값·본문 아님, NFR-07). 8.2 jobs 열에 없는 추가 열이다.

-- ---------------------------------------------------------------------------
-- jobs: ban_user 대상 사용자
-- ---------------------------------------------------------------------------

alter table public.jobs add column user_id uuid references auth.users (id) on delete cascade;
alter table public.jobs add constraint jobs_user_id_ban_only check ((user_id is not null) = (kind = 'ban_user'));
create unique index jobs_ban_user_key on public.jobs (user_id) where kind = 'ban_user';

-- ---------------------------------------------------------------------------
-- 동의 철회 트리거(F-11-R1·R5, AC-F11-5)
-- ---------------------------------------------------------------------------

create function private.consent_withdrawn()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_kind public.audit_actor_kind := case when auth.uid() is null then 'system' else 'user' end;
  v_link record;
begin
  if old.withdrawn_at is not null or new.withdrawn_at is null then
    return null;
  end if;
  -- 대상은 동의 종류 이름만(값 없음)
  perform private.write_audit(v_kind, v_actor, new.profile_id, 'consent.withdraw', 'consent:' || new.type::text);

  if new.type in ('sensitive', 'legal_guardian') and not private.has_subject_consent(new.profile_id, 'sensitive') then
    for v_link in
      update public.share_links l set revoked_at = now()
      where l.profile_id = new.profile_id and l.revoked_at is null
      returning l.id
    loop
      perform private.write_audit(v_kind, v_actor, new.profile_id, 'share_link.revoke_auto', 'share_link:' || v_link.id);
    end loop;
    delete from public.invitations i
    where i.profile_id = new.profile_id and i.accepted_at is null and i.rejected_at is null;
  end if;
  return null;
end;
$$;
revoke all on function private.consent_withdrawn() from public;

create trigger consent_withdrawn
  after update of withdrawn_at on public.consents
  for each row execute function private.consent_withdrawn();

-- ---------------------------------------------------------------------------
-- can_view_page(8.5): S1-3 조건 + 정보주체 sensitive 동의(철회 뒤 서명 URL 발급 중단, F-11-R5)
-- ---------------------------------------------------------------------------

create or replace function public.can_view_page(p_page_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select dp.storage_path
  from public.document_pages dp
  join public.documents d on d.id = dp.document_id
  where dp.id = p_page_id
    and d.profile_id in (select private.viewable_profile_ids())
    and private.has_subject_consent(d.profile_id, 'sensitive')
    and dp.hidden_at is null
    and dp.masked_at is not null
    and exists (
      select 1 from storage.objects o
      where o.bucket_id = 'documents' and o.name = dp.storage_path
    )
$$;

-- ---------------------------------------------------------------------------
-- 삭제 요청 접수(한 프로필). 이미 접수된 프로필이면 아무것도 하지 않는다(멱등).
-- 링크 폐기(감사)·스냅샷 즉시 파기·그 프로필 알림 설정 끄기(S4-5 이월)·감사 deletion.request.
-- ---------------------------------------------------------------------------

create function private.mark_profile_deletion(p_profile_id uuid, p_actor uuid, p_scope text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_link record;
begin
  update public.profiles p set deletion_requested_at = now()
  where p.id = p_profile_id and p.deletion_requested_at is null;
  if not found then
    return;
  end if;

  for v_link in
    update public.share_links l set revoked_at = now()
    where l.profile_id = p_profile_id and l.revoked_at is null
    returning l.id
  loop
    perform private.write_audit('user', p_actor, p_profile_id, 'share_link.revoke_auto', 'share_link:' || v_link.id);
  end loop;
  update public.share_links l set card_snapshot = null, snapshot_purged_at = now()
  where l.profile_id = p_profile_id and l.card_snapshot is not null;

  update public.notification_prefs n set enabled = false where n.profile_id = p_profile_id and n.enabled;

  perform private.write_audit('user', p_actor, p_profile_id, 'deletion.request', 'scope:' || p_scope);
end;
$$;
revoke all on function private.mark_profile_deletion(uuid, uuid, text) from public;

-- ---------------------------------------------------------------------------
-- request_deletion(8.4, F-11-R3·R4)
-- ---------------------------------------------------------------------------

create function public.request_deletion(p_scope text, p_profile_id uuid default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_profile uuid;
  v_link record;
begin
  if v_uid is null then
    raise exception 'request_deletion: 로그인이 필요합니다' using errcode = '42501';
  end if;

  if p_scope = 'profile' then
    -- 정보주체 본인 또는 관리 프로필의 is_manager(동의 철회와 같은 기준, 8.5)
    if p_profile_id is null or not private.can_manage_consent(p_profile_id) then
      raise exception 'request_deletion: 삭제를 요청할 수 없는 프로필입니다' using errcode = '42501';
    end if;
    perform private.mark_profile_deletion(p_profile_id, v_uid, 'profile');
    return;
  end if;

  if p_scope is distinct from 'account' then
    raise exception 'request_deletion: 범위는 account 또는 profile입니다' using errcode = '22023';
  end if;

  -- ① 본인 프로필 접수(먼저 해야 TR-1이 이 프로필의 본인 관리자 행 회수를 막지 않는다)
  select p.id into v_profile from public.profiles p where p.account_user_id = v_uid;
  if v_profile is not null then
    perform private.mark_profile_deletion(v_profile, v_uid, 'account');
  else
    perform private.write_audit('user', v_uid, null, 'deletion.request', 'scope:account');
  end if;

  -- ② 그 사용자의 권한 전부 회수. TR-2가 편집을 잃은 프로필의 링크를 폐기하고, TR-1이 마지막 관리자인 관리 프로필을 거부한다.
  update public.profile_access a set revoked_at = now() where a.user_id = v_uid and a.revoked_at is null;

  -- 그 사용자가 만든 남은 유효 링크(TR-2가 건너뛴 것까지) 폐기
  for v_link in
    update public.share_links l set revoked_at = now()
    where l.created_by = v_uid and l.revoked_at is null
    returning l.id, l.profile_id
  loop
    perform private.write_audit('user', v_uid, v_link.profile_id, 'share_link.revoke_auto', 'share_link:' || v_link.id);
  end loop;

  -- 알림 수신 중단(8.12 수신 잔여 방지)
  update public.notification_prefs n set enabled = false where n.recipient_user_id = v_uid and n.enabled;
  delete from public.push_subscriptions s where s.user_id = v_uid;

  -- ③ 로그인 차단은 워커만(service_role, Auth Admin API). 사용자당 1건.
  insert into public.jobs (kind, user_id)
  values ('ban_user', v_uid)
  on conflict (user_id) where kind = 'ban_user' do nothing;
end;
$$;
revoke all on function public.request_deletion(text, uuid) from public, anon;
grant execute on function public.request_deletion(text, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 진행 상태(F-11-R4, SCR-19): 내가 정보주체이거나 is_manager인 삭제 요청 프로필.
-- purge_due_on = 접수 + 30일(Q-24 기본값, KST 날짜). login_blocked = 내 ban_user 작업이 끝났는지
-- (계정 삭제를 요청한 본인 프로필 행만, 그 밖에는 null).
-- ---------------------------------------------------------------------------

create function public.my_deletion_requests()
returns table (
  profile_id uuid,
  display_name text,
  is_self boolean,
  requested_at timestamptz,
  purge_due_on date,
  login_blocked boolean
)
language sql stable security definer set search_path = ''
as $$
  select p.id, p.display_name, coalesce(p.account_user_id = auth.uid(), false), p.deletion_requested_at,
    private.kst_date(p.deletion_requested_at + interval '30 days'),
    case
      when coalesce(p.account_user_id = auth.uid(), false)
        and exists (select 1 from public.jobs j where j.kind = 'ban_user' and j.user_id = auth.uid())
      then exists (select 1 from public.jobs j where j.kind = 'ban_user' and j.user_id = auth.uid() and j.status = 'done')
    end
  from public.profiles p
  where auth.uid() is not null
    and p.deletion_requested_at is not null
    and (p.account_user_id = auth.uid() or private.is_manager(p.id))
  order by p.deletion_requested_at desc
$$;
revoke all on function public.my_deletion_requests() from public, anon;
grant execute on function public.my_deletion_requests() to authenticated;

-- ---------------------------------------------------------------------------
-- 스냅샷 파기 작업(F-04-R10)에 삭제 요청 프로필을 더한다(기한과 상관없이 다음 실행에서 파기).
-- ---------------------------------------------------------------------------

create or replace function private.purge_snapshot(p_now timestamptz default now())
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  update public.share_links l
  set card_snapshot = null, snapshot_purged_at = p_now
  where l.card_snapshot is not null
    and (
      least(l.expires_at, coalesce(l.revoked_at, l.expires_at)) <= p_now - interval '6 days'
      or exists (select 1 from public.profiles p where p.id = l.profile_id and p.deletion_requested_at is not null)
    );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
