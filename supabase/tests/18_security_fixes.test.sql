-- 보안 검토 반영(S4-4·S4-5): 20261228120000_security_fixes.sql.
-- ① push_subscriptions.endpoint 허용 목록·길이 ② 사용자마다 구독 5개 ③ invitations 직접 insert 차단
-- ④ 정보주체 본인 profile_access 행은 본인만 바꾼다(F-07-R6).
-- 계정: a 정보주체 본인(관리자), b a의 공동 관리자, d a의 가족(보기), c 무관(자기 프로필 c).
begin;
select plan(29);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '가상아버지', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '가상무관', '1980-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c');

-- ── ① 구독 주소 허용 목록 ──
select is((select count(*)::int from pg_constraint where conname = 'push_subscriptions_endpoint_check'), 0,
  '예전 https 검사는 없어지고');
select is((select count(*)::int from pg_constraint where conname = 'push_subscriptions_endpoint_allowed'), 1,
  '허용 목록 검사로 바뀜');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/abc', 'k', 'a')$$,
  '허용: fcm.googleapis.com');
select lives_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://updates.push.services.mozilla.com/wpush/v2/abc', 'k', 'a')$$,
  '허용: updates.push.services.mozilla.com');
select lives_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://web.push.apple.com/abc', 'k', 'a')$$,
  '허용: web.push.apple.com');
select lives_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://wns2-par02p.notify.windows.com/w/?token=abc', 'k', 'a')$$,
  '허용: *.notify.windows.com');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://169.254.169.254/latest/meta-data', 'k', 'a')$$,
  '23514', null, '거부: 내부 주소');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://localhost/x', 'k', 'a')$$,
  '23514', null, '거부: localhost');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com.evil.test/x', 'k', 'a')$$,
  '23514', null, '거부: 허용 호스트로 시작하는 다른 호스트');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com@evil.test/x', 'k', 'a')$$,
  '23514', null, '거부: 사용자 정보(@)로 다른 호스트');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com:8443/x', 'k', 'a')$$,
  '23514', null, '거부: 다른 포트');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://notify.windows.com/x', 'k', 'a')$$,
  '23514', null, '거부: notify.windows.com은 하위 호스트만');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('http://fcm.googleapis.com/fcm/send/x', 'k', 'a')$$,
  '23514', null, '거부: http');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/' || repeat('a', 2022), 'k', 'a')$$,
  '23514', null, '거부: 2048자 초과');

-- ── ② 사용자마다 구독 5개 ──
select lives_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/' || repeat('a', 2021), 'k', 'a')$$,
  '2048자는 허용(5번째 구독)');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/sixth', 'k', 'a')$$,
  '54000', null, '본인 a의 6번째 구독은 거부');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select lives_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/c1', 'k', 'a')$$,
  '무관 계정 c의 구독은 a의 개수와 상관없음');
reset role;
select is((select count(*)::int from public.push_subscriptions where user_id = '00000000-0000-0000-0000-00000000000a'), 5,
  'a의 구독은 5개');

-- ── ③ 초대는 create_invitation으로만 ──
select ok(not has_any_column_privilege('authenticated', 'public.invitations', 'INSERT'), 'authenticated에 invitations insert 권한 없음');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok($$insert into public.invitations (token_hash, profile_id, kind, preset) values (repeat('a', 64), '10000000-0000-0000-0000-00000000000a', 'access', 'view')$$,
  '42501', null, '관리자 a도 invitations 직접 insert 거부(임의 토큰·감사 누락 방지)');
select lives_ok($$select * from public.create_invitation('10000000-0000-0000-0000-00000000000a', 'view')$$,
  '관리자 a는 create_invitation으로 초대를 만듦');
reset role;
select is((select count(*)::int from public.audit_logs where action = 'invitation.create'), 1, '초대 만들기 감사 1건');

-- ── ④ 정보주체 본인 행 보호(F-07-R6) ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
update public.profile_access set is_manager = false, can_edit = false
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
update public.profile_access set revoked_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
delete from public.profile_access
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
update public.profile_access set can_edit = true
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000d';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
update public.profile_access set can_view = false where profile_id = '10000000-0000-0000-0000-00000000000a';
delete from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000a';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
update public.profile_access set can_view = false where profile_id = '10000000-0000-0000-0000-00000000000a';
reset role;
select is((select is_manager::text || '/' || can_edit::text || '/' || (revoked_at is null)::text from public.profile_access
  where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a'),
  'true/true/true', 'F-07-R6 공동 관리자 b는 정보주체 a의 권한을 낮추거나 거두지 못함');
select is((select count(*)::int from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000a'), 3,
  'F-07-R6 공동 관리자 b는 정보주체 a의 행을 지우지 못함, 무관 계정 c도 못 지움');
select is((select can_edit from public.profile_access
  where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000d'), true,
  '공동 관리자 b는 다른 가족 d의 권한은 바꿈');
select is((select count(*)::int from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000a' and not can_view), 0,
  'NFR-03 무관 계정 c·보기 가족 d는 권한 행을 바꾸지 못함');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
update public.profile_access set can_notify = false
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
update public.profile_access set is_manager = false
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b';
reset role;
select is((select can_notify from public.profile_access
  where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a'), false,
  'F-07-R6 정보주체 a는 자기 행을 바꿈');
select is((select is_manager from public.profile_access
  where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b'), false,
  '정보주체 a는 공동 관리자 b의 권한을 바꿈');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select ok(not private.can_change_access_row('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d'),
  '관리자에서 내려온 b는 이제 다른 행도 못 바꿈');
reset role;

select * from finish();
rollback;
