-- 보안 검토 반영(S4-4·S4-5). 이미 커밋한 마이그레이션은 고치지 않고 여기서 바꾼다.
-- ① push_subscriptions.endpoint: https 아무 주소 → 브라우저 푸시 서비스 허용 목록 + 길이 2048 이하(내부·느린 주소로 워커가 요청하지 않게).
--    허용 목록을 벗어난 기존 행은 먼저 지운다. 같은 식이 lib/notify/endpoint.ts에 있다(앱 검사·워커 재검사).
-- ② 사용자마다 구독 5개까지(트리거).
-- ③ invitations: authenticated의 직접 insert 권한·정책을 없앤다. 초대는 create_invitation(security definer)만 만든다
--    (임의 토큰·감사 누락 방지).
-- ④ profile_access update·delete: 정보주체 본인의 행(user_id = profiles.account_user_id)은 본인만 바꾼다(F-07-R6).
--    공동 관리자가 정보주체의 권한을 낮추거나 거둘 수 없다.

-- ---------------------------------------------------------------------------
-- ① 구독 주소 허용 목록
-- ---------------------------------------------------------------------------

delete from public.push_subscriptions
where not (
  length(endpoint) <= 2048
  and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/'
);

alter table public.push_subscriptions drop constraint push_subscriptions_endpoint_check;
alter table public.push_subscriptions add constraint push_subscriptions_endpoint_allowed check (
  length(endpoint) <= 2048
  and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/'
);

-- ---------------------------------------------------------------------------
-- ② 사용자마다 구독 5개까지. 같은 사용자의 동시 insert는 트랜잭션 잠금으로 줄 세운다.
-- ---------------------------------------------------------------------------

create function private.push_subscriptions_limit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('push_subscriptions:' || new.user_id::text, 0));
  if (select count(*) from public.push_subscriptions s where s.user_id = new.user_id) >= 5 then
    raise exception 'push_subscriptions: 알림을 받을 기기는 5개까지입니다' using errcode = '54000';
  end if;
  return new;
end;
$$;
revoke all on function private.push_subscriptions_limit() from public;

create trigger push_subscriptions_limit
  before insert on public.push_subscriptions
  for each row execute function private.push_subscriptions_limit();

-- ---------------------------------------------------------------------------
-- ③ 초대 직접 insert 차단
-- ---------------------------------------------------------------------------

drop policy invitations_insert on public.invitations;
revoke insert on table public.invitations from authenticated;

-- ---------------------------------------------------------------------------
-- ④ 정보주체 본인 행 보호(F-07-R6). profile_access를 보는 정책이라 헬퍼로만 판단한다(재귀 방지).
-- ---------------------------------------------------------------------------

-- 지금 사용자가 그 프로필의 (p_user_id) 권한 행을 바꿀 수 있는지: is_manager이고,
-- 그 행이 정보주체 본인의 것이면 지금 사용자가 정보주체 본인일 때만.
create function private.can_change_access_row(p_profile_id uuid, p_user_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select private.is_manager(p_profile_id)
    and not exists (
      select 1 from public.profiles p
      where p.id = p_profile_id
        and p.account_user_id = p_user_id
        and p.account_user_id is distinct from (select auth.uid())
    )
$$;
revoke all on function private.can_change_access_row(uuid, uuid) from public;
grant execute on function private.can_change_access_row(uuid, uuid) to authenticated;

drop policy profile_access_update on public.profile_access;
drop policy profile_access_delete on public.profile_access;

create policy profile_access_update on public.profile_access
  for update to authenticated
  using ((select private.can_change_access_row(profile_id, user_id)))
  with check ((select private.can_change_access_row(profile_id, user_id)));

create policy profile_access_delete on public.profile_access
  for delete to authenticated
  using ((select private.can_change_access_row(profile_id, user_id)));
