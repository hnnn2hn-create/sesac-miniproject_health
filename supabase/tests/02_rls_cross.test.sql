-- S1-1 RLS 3계정 교차 테스트(NFR-03, PRD 8.5)
-- 계정: a 본인(자기 프로필 관리자), b 가족(a 프로필 보기·편집, 관리자 아님), c 무관
begin;
select plan(33);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1960-01-01'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', '가족', '1990-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1985-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', true, true, true, true, '00000000-0000-0000-0000-00000000000b'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a');

-- ── 본인 a ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

select set_eq('select id from public.profiles', array['10000000-0000-0000-0000-00000000000a']::uuid[],
  'NFR-03 본인: 프로필은 자기 것만 보임');
select is((select count(*)::int from public.profile_access), 2,
  'NFR-03 본인(관리자): 자기 프로필의 권한 행 전부 보임');
select isnt_empty($$update public.profiles set display_name = '본인2' where id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  'NFR-03 본인: 자기 프로필 표시 이름 수정');
select is_empty($$update public.profiles set display_name = 'x' where id = '10000000-0000-0000-0000-00000000000c' returning id$$,
  'NFR-03 본인: 타인 프로필 수정 0행');
select throws_ok($$update public.profiles set birth_date = '2000-01-01' where id = '10000000-0000-0000-0000-00000000000a'$$,
  '42501', null, '본인: 생년월일은 직접 수정 불가(definer 함수만)');
select throws_ok($$insert into public.profiles (account_user_id, display_name, birth_date) values ('00000000-0000-0000-0000-00000000000a', '둘째', '1960-01-01')$$,
  '42501', null, '프로필 직접 insert 불가(definer 함수만)');
select throws_ok($$delete from public.profiles where id = '10000000-0000-0000-0000-00000000000a'$$,
  '42501', null, '프로필 직접 delete 불가(request_deletion과 워커만)');
select lives_ok($$insert into public.consents (profile_id, granted_by_user_id, type, version) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1')$$,
  '본인: 자기 프로필 동의 insert');
select throws_ok($$insert into public.consents (profile_id, granted_by_user_id, type, version) values ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1')$$,
  '42501', null, 'NFR-03 본인: 타인 프로필 동의 insert 거부');
select throws_ok($$insert into public.consents (profile_id, granted_by_user_id, type, version) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'terms', 'v1')$$,
  '42501', null, '동의 insert는 granted_by_user_id가 현재 사용자일 때만');
select throws_ok($$delete from public.consents$$, '42501', null, '동의 delete 불가');

-- ── 가족 b ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);

select set_eq('select id from public.profiles',
  array['10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b']::uuid[],
  'NFR-03 가족: 권한 받은 프로필과 자기 프로필만 보임');
select isnt_empty($$update public.profiles set display_name = '어머니' where id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  'NFR-03 가족(편집 권한): 표시 이름 수정');
select set_eq($$select profile_id from public.profile_access$$,
  array['10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b']::uuid[],
  'NFR-03 가족: 권한 행은 자기 행만 보임');
select is_empty($$select 1 from public.profile_access where user_id = '00000000-0000-0000-0000-00000000000a'$$,
  'NFR-03 가족(관리자 아님): 다른 사람 권한 행 안 보임');
select throws_ok($$insert into public.profile_access (profile_id, user_id, can_view, granted_by) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c', true, '00000000-0000-0000-0000-00000000000b')$$,
  '42501', null, 'NFR-03 가족(관리자 아님): 권한 부여 거부');
select is_empty($$update public.profile_access set can_edit = true where user_id = '00000000-0000-0000-0000-00000000000b' and profile_id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  '가족(관리자 아님): 자기 권한 올리기 0행');
select is_empty($$delete from public.profile_access where user_id = '00000000-0000-0000-0000-00000000000a' returning id$$,
  '가족(관리자 아님): 관리자 권한 삭제 0행');
select is((select count(*)::int from public.consents where profile_id = '10000000-0000-0000-0000-00000000000a'), 1,
  '가족: 볼 수 있는 프로필의 동의는 보임');
select throws_ok($$insert into public.consents (profile_id, granted_by_user_id, type, version) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'sensitive', 'v1')$$,
  '42501', null, '가족: 본인 계정 프로필의 동의는 정보주체만 insert');
select is_empty($$update public.consents set withdrawn_at = now() where profile_id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  '가족: 정보주체 동의 철회 0행');

-- ── 무관 c ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);

select set_eq('select id from public.profiles', array['10000000-0000-0000-0000-00000000000c']::uuid[],
  'NFR-03 무관: 자기 프로필만 보임');
select is_empty($$select 1 from public.profiles where id = '10000000-0000-0000-0000-00000000000a'$$,
  'NFR-03 무관: 타인 프로필 조회 0행');
select is_empty($$update public.profiles set display_name = 'x' where id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  'NFR-03 무관: 타인 프로필 수정 0행');
select is_empty($$select 1 from public.profile_access where profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  'NFR-03 무관: 타인 프로필 권한 행 0행');
select throws_ok($$insert into public.profile_access (profile_id, user_id, can_view, granted_by) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c', true, '00000000-0000-0000-0000-00000000000c')$$,
  '42501', null, 'NFR-03 무관: 타인 프로필에 스스로 권한 부여 거부');
select is_empty($$select 1 from public.consents where profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  'NFR-03 무관: 타인 동의 조회 0행');
select throws_ok($$insert into public.consents (profile_id, granted_by_user_id, type, version) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c', 'sensitive', 'v1')$$,
  '42501', null, 'NFR-03 무관: 타인 동의 insert 거부');

-- ── 동의 철회는 null → 시각만 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select isnt_empty($$update public.consents set withdrawn_at = now() where profile_id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  '본인: 자기 동의 철회');
select is_empty($$update public.consents set withdrawn_at = null where profile_id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  '본인: 철회 되돌리기 0행');
select throws_ok($$update public.consents set version = 'v2' where profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  '42501', null, '동의는 withdrawn_at 외 열 수정 불가');

-- ── 로그인하지 않은 요청(anon) ──
reset role;
set local role anon;
select throws_ok($$select 1 from public.profiles$$, '42501', null, 'NFR-03 anon: 프로필 조회 불가');
select throws_ok($$select 1 from public.consents$$, '42501', null, 'NFR-03 anon: 동의 조회 불가');

reset role;
select * from finish();
rollback;
