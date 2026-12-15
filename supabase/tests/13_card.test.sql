-- S3-1 요약 카드와 증상 메모·자가 보고: self_reports·symptoms RLS 계정 교차(NFR-03), TR-5(AC-F12-4),
-- 보기 전용 저장 거부(AC-F02-2), build_card 권한·미확인 기록 제외(AC-F04-1)·결정성(AC-F04-2)·카드 포함 토글(AC-F02-1).
-- 집계 규칙 전체가 앱(lib/card/aggregate.ts)과 같은지는 tests/db/card-parity.test.ts가 본다.
-- 계정: a 본인, b a의 가족(편집), d a의 가족(보기만), c 무관, n 본인(sensitive 동의 없음).
begin;
select plan(36);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'n@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1980-01-01'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', '미동의', '1955-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', true, true, true, true, '00000000-0000-0000-0000-00000000000e');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'sensitive', 'v1');
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'confirmed', true);
-- a1 확정 처방, a2 미확인 처방, a3 확정 진단
insert into public.records (id, profile_id, record_type, occurred_on, institution_name, title, user_confirmed, source_document_id) values
  ('40000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', 'prescription', '2026-12-01', '가상내과의원', '처방', true, '20000000-0000-0000-0000-0000000000a1'),
  ('40000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', 'prescription', '2026-12-05', '가상의원', '미확인 처방', false, '20000000-0000-0000-0000-0000000000a1'),
  ('40000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-00000000000a', 'diagnosis', '2026-12-01', '가상내과의원', '가상 진단', true, '20000000-0000-0000-0000-0000000000a1');
insert into public.medications (id, profile_id, source_record_ids, drug_name_raw, course_start, expected_end_date, status_confirmed_at) values
  ('50000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', array['40000000-0000-0000-0000-0000000000a1']::uuid[], '가상정 10mg', '2026-12-01', '2027-02-28', '2026-12-01 09:00+09');

select ok((select relrowsecurity from pg_class where oid = 'public.self_reports'::regclass), 'self_reports RLS 켜짐');
select ok((select relrowsecurity from pg_class where oid = 'public.symptoms'::regclass), 'symptoms RLS 켜짐');

-- ── AC-F12-4: sensitive 동의가 없는 프로필에 증상 메모·자가 보고 insert는 거부, 0행 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select throws_like($$insert into public.symptoms (profile_id, body_part, severity, started_on) values ('10000000-0000-0000-0000-00000000000e', '머리', 3, '2026-12-01')$$,
  '%TR-5%', 'AC-F12-4 동의 없는 프로필의 증상 메모 insert 거부');
select throws_like($$insert into public.self_reports (profile_id, category, content) values ('10000000-0000-0000-0000-00000000000e', 'allergy', '가상')$$,
  '%TR-5%', 'AC-F12-4 동의 없는 프로필의 자가 보고 insert 거부');
reset role;
select is((select count(*)::int from public.symptoms where profile_id = '10000000-0000-0000-0000-00000000000e')
  + (select count(*)::int from public.self_reports where profile_id = '10000000-0000-0000-0000-00000000000e'), 0, 'AC-F12-4 insert 0행');

-- ── 본인: 저장(작성자는 본인) ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$insert into public.symptoms (id, profile_id, body_part, severity, started_on, note, include_in_card)
  values ('60000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '머리', 4, '2026-12-08', '가상 메모 켬', true),
         ('60000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', '무릎', 3, '2026-12-07', '가상 메모 끔', false)$$,
  '본인이 증상 메모 2건 저장');
select lives_ok($$insert into public.self_reports (id, profile_id, category, content, include_in_card, reported_at)
  values ('70000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', 'allergy', '가상 알레르기', true, '2026-12-02 10:00+09')$$,
  '본인이 자가 보고 저장');
select is((select reported_by from public.self_reports where id = '70000000-0000-0000-0000-0000000000a1'),
  '00000000-0000-0000-0000-00000000000a'::uuid, '작성자는 현재 사용자로 기본 설정');
select throws_ok($$insert into public.symptoms (profile_id, body_part, severity, started_on) values ('10000000-0000-0000-0000-00000000000a', '머리', 11, '2026-12-01')$$,
  '23514', null, 'F-02-R1 강도는 0~10');
select throws_ok($$insert into public.symptoms (profile_id, body_part, severity, started_on, note) values ('10000000-0000-0000-0000-00000000000a', '머리', 1, '2026-12-01', repeat('가', 1001))$$,
  '23514', null, 'F-02-R1 메모는 1,000자 이하');
select throws_ok($$insert into public.self_reports (profile_id, category, content, reported_by) values ('10000000-0000-0000-0000-00000000000a', 'other', '가상', '00000000-0000-0000-0000-00000000000b')$$,
  '42501', null, '다른 사람 이름으로 자가 보고를 남기지 못함');

-- ── 편집 가족: 저장·카드 포함 변경 가능, 작성자 변경 불가 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select lives_ok($$insert into public.self_reports (profile_id, category, content) values ('10000000-0000-0000-0000-00000000000a', 'past_history', '가상 과거력 끔')$$,
  '편집 가족이 자가 보고 저장(카드 포함 기본 꺼짐)');
select is((select include_in_card from public.self_reports where content = '가상 과거력 끔'), false, 'F-02-R2 카드 포함 기본값 꺼짐');
select is((select count(*)::int from public.symptoms where profile_id = '10000000-0000-0000-0000-00000000000a'), 2, '편집 가족은 a 증상 메모를 봄');
select throws_ok($$update public.self_reports set reported_by = '00000000-0000-0000-0000-00000000000b' where id = '70000000-0000-0000-0000-0000000000a1'$$,
  '42501', null, '작성자 열은 바꿀 수 없음(열 권한)');

-- ── AC-F02-2: 보기 전용 가족은 보기만, 저장·변경·삭제는 거부 또는 0행 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select is((select count(*)::int from public.symptoms where profile_id = '10000000-0000-0000-0000-00000000000a'), 2, '보기 가족은 a 증상 메모를 봄');
select throws_ok($$insert into public.symptoms (profile_id, body_part, severity, started_on) values ('10000000-0000-0000-0000-00000000000a', '허리', 2, '2026-12-01')$$,
  '42501', null, 'AC-F02-2 보기 전용 사용자의 증상 메모 저장 거부');
select throws_ok($$insert into public.self_reports (profile_id, category, content, reported_by) values ('10000000-0000-0000-0000-00000000000a', 'other', '가상', '00000000-0000-0000-0000-00000000000d')$$,
  '42501', null, 'AC-F02-2 보기 전용 사용자의 자가 보고 저장 거부');
update public.symptoms set include_in_card = true where id = '60000000-0000-0000-0000-0000000000a2';
delete from public.self_reports where profile_id = '10000000-0000-0000-0000-00000000000a';

-- ── 무관 계정: 0행 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.symptoms where profile_id = '10000000-0000-0000-0000-00000000000a')
  + (select count(*)::int from public.self_reports where profile_id = '10000000-0000-0000-0000-00000000000a'), 0, '무관 계정은 a 메모·자가 보고 0행');
select throws_ok($$insert into public.symptoms (profile_id, body_part, severity, started_on) values ('10000000-0000-0000-0000-00000000000a', '허리', 2, '2026-12-01')$$,
  '42501', null, '무관 계정의 a 증상 메모 저장 거부');
select throws_ok($$select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09')$$,
  '42501', null, '무관 계정은 a 카드를 만들 수 없음');
reset role;
select is((select count(*)::int from public.symptoms where profile_id = '10000000-0000-0000-0000-00000000000a'), 2, 'AC-F02-2 보기 전용 저장 0건(메모 2건 그대로)');
select is((select include_in_card from public.symptoms where id = '60000000-0000-0000-0000-0000000000a2'), false, 'AC-F02-2 보기 전용의 카드 포함 변경 0행');
select is((select count(*)::int from public.self_reports where profile_id = '10000000-0000-0000-0000-00000000000a'), 2, '보기 전용의 삭제 0행');

-- ── build_card: 보기 전용도 미리보기(F-04-R11), 미확인 기록 제외, 결정성 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select lives_ok($$select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09')$$, '보기 전용 가족도 카드 미리보기');
select is((select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') ->> 'as_of'), '2026-12-11T12:00:00+09:00', 'as_of는 KST로 카드에 남음(F-04-R1a)');
select is((select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') -> 'focus_department'), 'null'::jsonb, 'focus_department는 0a에서 null');
select ok(position('40000000-0000-0000-0000-0000000000a2' in (select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09')::text)) = 0,
  'AC-F04-1 미확인 기록은 카드에 없음');
select is((select jsonb_array_length(public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') #> '{blocks,b,items}')), 1, 'B블록은 확정 처방 1건');
select is((select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') #>> '{blocks,c,items,0,title}'), '가상 진단', 'C블록은 확정 진단');
select is((select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') #>> '{blocks,a,items,0,source_record_id}'),
  '40000000-0000-0000-0000-0000000000a1', 'A블록 약의 출처는 확정 기록(F-04-R3)');
select is((select jsonb_path_query_array(public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09'), '$.blocks.e.items[*].note')),
  '["가상 메모 켬"]'::jsonb, 'AC-F02-1 카드 포함 꺼진 메모는 E블록에 없음');
select is((select jsonb_path_query_array(public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09'), '$.blocks.d.items[*].content')),
  '["가상 알레르기"]'::jsonb, '카드 포함 꺼진 자가 보고는 D블록에 없음');
select is((select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') - 'generated_at'),
  (select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') - 'generated_at'),
  'AC-F04-2 같은 데이터·같은 as_of면 generated_at을 뺀 카드가 같음');
-- 30일 경계: 확인일 12-01 → 12-30(경과 29일) A, 12-31(경과 30일) 확인 필요
select is((select jsonb_array_length(public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-30 12:00+09') #> '{blocks,a,items}')), 1, 'F-04-R1 경과 29일은 A블록');
select is((select public.build_card('10000000-0000-0000-0000-00000000000a', '2026-12-31 12:00+09') #>> '{blocks,a_review,items,0,reason}'), 'reconfirm', 'F-04-R1 경과 30일은 재확인 대기');
reset role;

select * from finish();
rollback;
