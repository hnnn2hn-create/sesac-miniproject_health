-- S1-1 TR-1 마지막 유효 관리자 보호(PRD 8.9, AC-F07-4)
-- 계정: a 본인(자기 프로필 유일 관리자), b 가족(a 프로필 보기·편집), c 무관, d 관리 프로필의 유일 관리자
begin;
select plan(12);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1960-01-01'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', '가족', '1990-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1985-01-01'),
  ('10000000-0000-0000-0000-00000000000d', null, '관리 프로필', '2020-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', true, true, true, true, '00000000-0000-0000-0000-00000000000b'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c'),
  ('10000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000d', true, true, true, true, '00000000-0000-0000-0000-00000000000d'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a');

-- ── 유일한 관리자 a ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

select throws_like($$delete from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a'$$,
  '%TR-1%', 'AC-F07-4 관리자가 1명인 프로필에서 그 관리자 삭제는 거부');
select throws_like($$update public.profile_access set is_manager = false where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a'$$,
  '%TR-1%', 'AC-F07-4 마지막 관리자의 is_manager 해제는 거부');
select throws_like($$update public.profile_access set revoked_at = now() where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a'$$,
  '%TR-1%', 'AC-F07-4 마지막 관리자의 권한 철회는 거부');
select lives_ok($$update public.profile_access set can_notify = false where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a'$$,
  'TR-1 관리자 자격이 남는 수정은 허용');

reset role;
select throws_like($$delete from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a'$$,
  '%TR-1%', 'AC-F07-4 RLS를 우회하는 소유자 권한에서도 마지막 관리자 삭제는 거부');

-- ── 관리자가 2명이면 한 명은 물러날 수 있다 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$update public.profile_access set is_manager = true where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b'$$,
  '관리자는 가족에게 관리자 권한 부여');
select lives_ok($$delete from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a'$$,
  'TR-1 다른 유효 관리자가 있으면 관리자 삭제 허용');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_like($$update public.profile_access set revoked_at = now() where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b'$$,
  '%TR-1%', 'AC-F07-4 남은 마지막 관리자는 다시 보호');

-- ── 예외: 삭제 요청 프로필, 프로필 cascade 삭제, 사용자 cascade 삭제 ──
reset role;
update public.profiles set deletion_requested_at = now() where id = '10000000-0000-0000-0000-00000000000c';
select lives_ok($$delete from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000c'$$,
  'TR-1 삭제 요청된 프로필에는 적용하지 않음');
select lives_ok($$delete from public.profiles where id = '10000000-0000-0000-0000-00000000000b'$$,
  'TR-1 프로필 삭제(cascade) 중에는 적용하지 않음');
select is((select count(*)::int from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000b'), 0,
  '프로필 삭제 시 권한 행도 cascade 삭제');
select lives_ok($$delete from auth.users where id = '00000000-0000-0000-0000-00000000000d'$$,
  'TR-1 사용자 물리 삭제(cascade)에는 적용하지 않음');

select * from finish();
rollback;
