-- S1-1 헬퍼 단위 테스트(PRD 8.4)와 가입 시 본인 프로필 생성
-- 계정: a 본인, b 가족(a 프로필 보기·편집), c 무관
begin;
select plan(24);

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

-- 공통 규칙
select is(private.today_kst(), (now() at time zone 'Asia/Seoul')::date, 'today_kst는 Asia/Seoul 기준 날짜');
select is(
  (select count(*)::int from pg_proc
   where pronamespace in ('private'::regnamespace, 'public'::regnamespace)
     and proname in ('today_kst', 'viewable_profile_ids', 'editable_profile_ids', 'is_manager', 'can_manage_consent',
                     'audit_readable_profile_refs', 'audit_subject_ref', 'write_audit', 'create_own_profile',
                     'handle_new_user', 'tr1_keep_last_manager')
     and not (prosecdef and proconfig @> array['search_path=""'])),
  0,
  '모든 함수·트리거는 security definer + search_path 빈 값'
);

-- 본인 a
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select set_eq('select private.viewable_profile_ids()', array['10000000-0000-0000-0000-00000000000a']::uuid[], 'viewable: 본인은 자기 프로필만');
select set_eq('select private.editable_profile_ids()', array['10000000-0000-0000-0000-00000000000a']::uuid[], 'editable: 본인은 자기 프로필만');
select ok(private.is_manager('10000000-0000-0000-0000-00000000000a'), 'is_manager: 본인은 자기 프로필 관리자');

-- 가족 b
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select set_eq('select private.viewable_profile_ids()',
  array['10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b']::uuid[], 'viewable: 가족은 권한 받은 프로필 포함');
select set_eq('select private.editable_profile_ids()',
  array['10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000b']::uuid[], 'editable: can_edit 권한 프로필 포함');
select ok(not private.is_manager('10000000-0000-0000-0000-00000000000a'), 'is_manager: 관리자 아닌 가족은 false');

-- 무관 c
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select set_eq('select private.viewable_profile_ids()', array['10000000-0000-0000-0000-00000000000c']::uuid[], 'viewable: 무관 계정은 타인 프로필 없음');
select ok(not private.is_manager('10000000-0000-0000-0000-00000000000a'), 'is_manager: 무관 계정은 false');

-- 로그인하지 않은 요청
select set_config('request.jwt.claim.sub', '', true);
select is_empty('select private.viewable_profile_ids()', 'viewable: 사용자 없으면 빈 목록');

-- 보기 전용으로 바꾸면 editable에서 빠진다
reset role;
update public.profile_access set can_edit = false
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select set_eq('select private.editable_profile_ids()', array['10000000-0000-0000-0000-00000000000b']::uuid[], 'editable: 보기 전용 권한은 제외');
select ok('10000000-0000-0000-0000-00000000000a' in (select private.viewable_profile_ids()), 'viewable: 보기 전용 권한은 포함');

-- 철회된 권한은 빠진다
reset role;
update public.profile_access set revoked_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b';
set local role authenticated;
select set_eq('select private.viewable_profile_ids()', array['10000000-0000-0000-0000-00000000000b']::uuid[], 'viewable: 철회된 권한은 제외');

-- 철회된 관리자 권한은 is_manager가 아니다(다른 관리자를 먼저 둔다)
reset role;
update public.profile_access set revoked_at = null, is_manager = true
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b';
update public.profile_access set revoked_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select ok(not private.is_manager('10000000-0000-0000-0000-00000000000a'), 'is_manager: 철회된 관리자 권한은 false');

-- 삭제 요청 프로필은 빠진다(F-11-R4)
reset role;
update public.profiles set deletion_requested_at = now() where id = '10000000-0000-0000-0000-00000000000a';
set local role authenticated;
select is_empty('select private.viewable_profile_ids()', 'viewable: 삭제 요청 프로필은 본인에게도 제외');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select set_eq('select private.editable_profile_ids()', array['10000000-0000-0000-0000-00000000000b']::uuid[], 'editable: 삭제 요청 프로필은 제외');

-- 가입 시 본인 프로필·관리자 권한 생성
reset role;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test', '{"display_name": "새 사용자", "birth_date": "1970-05-05"}');
select is(
  (select count(*)::int from public.profiles
   where account_user_id = '00000000-0000-0000-0000-00000000000d' and display_name = '새 사용자' and birth_date = '1970-05-05'),
  1, '가입하면 본인 프로필 생성');
select is(
  (select count(*)::int from public.profile_access a join public.profiles p on p.id = a.profile_id
   where p.account_user_id = '00000000-0000-0000-0000-00000000000d' and a.user_id = p.account_user_id
     and a.is_manager and a.can_view and a.can_edit and a.revoked_at is null),
  1, '가입하면 본인에게 관리자 권한 부여');

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000e', 'e@example.test', '{}'),
  ('00000000-0000-0000-0000-00000000000f', 'f@example.test', '{"display_name": "잘못", "birth_date": "not-a-date"}');
select is(
  (select count(*)::int from public.profiles
   where account_user_id in ('00000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000f')),
  0, '이름·생년월일이 없거나 잘못되면 가입은 되고 프로필은 건너뜀');

-- 온보딩에서 본인 프로필 만들기(public 래퍼)
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select isnt(public.create_own_profile('이용자', '1999-01-01'), null, 'create_own_profile: 본인 프로필 생성');
select is(
  public.create_own_profile('다른 이름', '1999-01-01'),
  (select id from public.profiles where account_user_id = '00000000-0000-0000-0000-00000000000e'),
  'create_own_profile: 이미 있으면 기존 프로필 ID 반환');
select ok(private.is_manager((select id from public.profiles where account_user_id = '00000000-0000-0000-0000-00000000000e')),
  'create_own_profile: 본인에게 관리자 권한');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', true);
select throws_ok($$select public.create_own_profile('미래', private.today_kst() + 1)$$, '22023', null,
  'create_own_profile: 미래 생년월일은 거부');

select * from finish();
rollback;
