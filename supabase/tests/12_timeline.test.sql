-- S2-3 타임라인: 조회 RLS 계정 교차(NFR-03, AC-F03-3), 미분류 기록 진료과 지정(set_record_department, DEP-5 can_edit).
-- 진료과 2단계 필터(DEP-5, AC-F03-1)와 미확인 배지(AC-F03-2)는 순수 함수·화면 테스트(tests/timeline.test.tsx)가 본다.
-- 계정: a 본인, b a의 가족(편집), d a의 가족(보기만), c 무관.
begin;
select plan(18);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1980-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'sensitive', 'v1');
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'confirmed', true),
  ('20000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'prescription', 'model', 'confirmed', true);
-- a: 순환기내과(IM-CARD) 1, 정형외과(OS) 1, 미분류 1. c: 1.
insert into public.records (id, profile_id, record_type, occurred_on, institution_name, title, department_code, department_source, user_confirmed, source_document_id) values
  ('40000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', 'prescription', '2026-11-02', '가상서울병원', '처방', 'IM-CARD', 'document', true, '20000000-0000-0000-0000-0000000000a1'),
  ('40000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', 'visit', '2026-10-02', '가상정형외과의원', '진료', 'OS', 'institution_name', true, '20000000-0000-0000-0000-0000000000a1'),
  ('40000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-00000000000a', 'prescription', '2026-09-02', '가상의원', '처방', null, null, true, '20000000-0000-0000-0000-0000000000a1'),
  ('40000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', 'prescription', '2026-11-01', '가상의원', '처방', null, null, true, '20000000-0000-0000-0000-0000000000c1');

select has_index('public', 'records', 'records_profile_id_idx', 'AC-F03-4 타임라인 조회 인덱스(profile_id, occurred_on desc)');

set local role authenticated;

-- ── AC-F03-3: 권한 없는 프로필은 전환 목록에 없고 직접 요청도 0행 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.profiles where id = '10000000-0000-0000-0000-00000000000a'), 0,
  'AC-F03-3 무관 계정의 전환 목록(profiles)에 a 프로필이 없음');
select is((select count(*)::int from public.records where profile_id = '10000000-0000-0000-0000-00000000000a'), 0,
  'AC-F03-3 무관 계정이 a 프로필 기록을 직접 요청하면 0행');
select is((select count(*)::int from public.records), 1, '무관 계정은 자기 기록만 봄');
select throws_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000a3', 'IM')$$,
  '42501', null, '무관 계정은 진료과 지정 불가');

-- ── 보기 전용 가족: 조회는 되고 지정은 안 됨 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select is((select count(*)::int from public.profiles where id = '10000000-0000-0000-0000-00000000000a'), 1, '보기 가족의 전환 목록에 a 프로필이 있음');
select is((select count(*)::int from public.records where profile_id = '10000000-0000-0000-0000-00000000000a'), 3, '보기 가족은 a 기록 3건을 봄');
select throws_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000a3', 'IM')$$,
  '42501', null, '보기 전용 가족은 진료과 지정 불가');

-- ── 편집 가족: 미분류 기록에 진료과 지정 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000a3', 'im; drop')$$,
  '22023', null, '형식이 아닌 코드는 거부');
select throws_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000a3', 'ZZ')$$,
  '22023', null, '형식은 맞아도 기준표(D-09)에 없는 코드는 거부');
select throws_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000a3', null)$$,
  '22023', null, '빈 코드는 거부');
select throws_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000a1', 'OS')$$,
  'P0001', null, '이미 진료과가 있는 기록은 바꾸지 않음(미분류만 지정)');
select throws_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000c1', 'IM')$$,
  '42501', null, '편집 가족도 다른 프로필 기록은 지정 불가');
select lives_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000a3', 'IM-CARD')$$,
  '편집 가족이 미분류 기록에 순환기내과 지정');
select is((select department_code from public.records where id = '40000000-0000-0000-0000-0000000000a3'), 'IM-CARD', '지정한 코드 저장');
select is((select department_source::text from public.records where id = '40000000-0000-0000-0000-0000000000a3'), 'user', '출처는 user(DEP-3)');
select throws_ok($$select public.set_record_department('40000000-0000-0000-0000-0000000000a3', 'OS')$$,
  'P0001', null, '한 번 지정하면 다시 미분류 지정 경로로 바꾸지 않음');

reset role;
select is((select count(*)::int from public.audit_logs where action = 'record_department_set'), 1, '지정은 감사 기록 1건');

select * from finish();
rollback;
