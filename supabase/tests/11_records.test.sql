-- S2-2 확인 저장(confirm_document), records·medications RLS 계정 교차(NFR-03), TR-5(medications), MG-1~5 저장 쪽, AC-F01-11(10쪽).
-- 매핑·진료과·병합 판정 자체는 순수 함수 단위 테스트(tests/records.test.ts)가 본다. 여기서는 계획 적용·권한·소속을 본다.
-- 계정: a 본인, b a의 가족(편집), v a의 가족(보기만), c 무관, n 본인(sensitive 없음).
begin;
select plan(53);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'v@example.test'),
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

-- r1 처방전(확인 대기), r2 약봉투(확인 대기), r3 처방전(분리 결정), r9 확정 완료. 모두 가림 확인 통과, 수동 입력 추출(done).
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'needs_review', true),
  ('20000000-0000-0000-0000-0000000000f2', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'pharmacy_receipt', 'model', 'needs_review', true),
  ('20000000-0000-0000-0000-0000000000f3', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'manual', true);
insert into public.document_pages (document_id, page_no, storage_path, masked_at)
select id, 1, '10000000-0000-0000-0000-00000000000a/' || id || '/1.jpg', now() from public.documents;
insert into public.extractions (id, document_id, provider, model_id, prompt_version, schema_version, status) values
  ('30000000-0000-0000-0000-0000000000f1', '20000000-0000-0000-0000-0000000000f1', 'manual', 'manual', 'manual', '1.3.0', 'done'),
  ('30000000-0000-0000-0000-0000000000f2', '20000000-0000-0000-0000-0000000000f2', 'manual', 'manual', 'manual', '1.3.0', 'done'),
  ('30000000-0000-0000-0000-0000000000f3', '20000000-0000-0000-0000-0000000000f3', 'manual', 'manual', 'manual', '1.3.0', 'done'),
  ('30000000-0000-0000-0000-0000000000fe', '20000000-0000-0000-0000-0000000000f1', 'manual', 'manual', 'manual', '1.3.0', 'pending');
insert into public.extraction_fields (extraction_id, field_path, value_json, confidence, risk_tier, validation_status, needs_attention, source_page) values
  ('30000000-0000-0000-0000-0000000000f1', 'prescribed_on', '"2026-11-02"', 1, 'critical', 'pass', false, 1),
  ('30000000-0000-0000-0000-0000000000f1', 'institution', '"가상정형외과의원"', 1, 'standard', 'not_applicable', false, 1),
  ('30000000-0000-0000-0000-0000000000f1', 'diagnosis_code', '"M54.5"', 1, 'standard', 'not_applicable', false, 1),
  ('30000000-0000-0000-0000-0000000000f1', 'items[0].drug_name', '"가상정 10mg"', 1, 'critical', 'pass', false, 1),
  ('30000000-0000-0000-0000-0000000000f1', 'items[0].dose_per_time', '1', 1, 'critical', 'pass', false, 1);

-- c의 약(다른 프로필 병합 시도용)
insert into public.medications (id, profile_id, drug_name_raw, course_start) values
  ('50000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '가상정 10mg', '2026-11-02');

select ok((select relrowsecurity from pg_class where oid = 'public.records'::regclass), 'records RLS 켜짐');
select ok((select relrowsecurity from pg_class where oid = 'public.medications'::regclass), 'medications RLS 켜짐');

-- ── TR-5: medications insert는 정보주체 sensitive 동의가 있어야 한다 ──
select throws_like($$insert into public.medications (profile_id, drug_name_raw, course_start)
  values ('10000000-0000-0000-0000-00000000000e', '가상정', '2026-11-02')$$,
  '%TR-5%', 'TR-5 sensitive 동의 없는 프로필에 약 insert 거부');

-- ── 권한: 무관 계정·보기 전용은 확인 저장 불가 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select public.confirm_document('20000000-0000-0000-0000-0000000000f1', '30000000-0000-0000-0000-0000000000f1', '{}', '[]', '[]')$$,
  '42501', null, '무관 계정은 confirm_document 불가');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select throws_ok($$select public.confirm_document('20000000-0000-0000-0000-0000000000f1', '30000000-0000-0000-0000-0000000000f1', '{}', '[]', '[]')$$,
  '42501', null, '보기 전용 가족은 confirm_document 불가');

-- ── 편집 가족(b)이 처방전 확인: 처방 기록 + 진단 기록(KCD) + 약 1건(8.6) ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select public.confirm_document('20000000-0000-0000-0000-0000000000f1', '30000000-0000-0000-0000-0000000000fe', '{}', '[]', '[]')$$,
  '22023', null, 'done이 아닌 추출 행으로는 확인 불가');
select throws_ok($$select public.confirm_document('20000000-0000-0000-0000-0000000000f1', '30000000-0000-0000-0000-0000000000f2', '{}', '[]', '[]')$$,
  '22023', null, '다른 서류의 추출 행으로는 확인 불가');
select throws_ok($$select public.confirm_document('20000000-0000-0000-0000-0000000000f1', '30000000-0000-0000-0000-0000000000f1', '{}', '[]',
  '[{"op":"insert","separate_from":null,"line":{"record_key":5,"drug_name_raw":"가상정","course_start":"2026-11-02"}}]')$$,
  '22023', null, '없는 기록 키에 약을 붙일 수 없음');
select lives_ok($$select public.confirm_document(
  '20000000-0000-0000-0000-0000000000f1', '30000000-0000-0000-0000-0000000000f1',
  '{"prescribed_on":"2026-11-02","institution":"가상정형외과의원","diagnosis_code":"M54.5","items[0].drug_name":"가상정 10mg","items[0].dose_per_time":0.5}',
  '[{"key":0,"record_type":"prescription","occurred_on":"2026-11-02","institution_name":"가상정형외과의원","title":"처방",
     "department_code":"OS","department_raw":null,"department_source":"institution_name","code_system":null,"code":null,
     "source_field_paths":["prescribed_on","institution"]},
    {"key":1,"record_type":"diagnosis","occurred_on":"2026-11-02","institution_name":"가상정형외과의원","title":"질병분류기호 M54.5",
     "department_code":"OS","department_raw":null,"department_source":"institution_name","code_system":"KCD","code":"M54.5",
     "source_field_paths":["diagnosis_code"]}]',
  '[{"op":"insert","separate_from":null,"line":{"record_key":0,"drug_name_raw":"가상정 10mg","drug_code":null,"dose_per_time":0.5,
     "dose_unit":"정","times_per_day":3,"total_days":5,"instructions_raw":"식후 30분","course_start":"2026-11-02",
     "expected_end_date":"2026-11-06","status":"ended"}}]')$$,
  'F-01-R6 편집 가족이 처방전 확인 저장');
reset role;

select is((select status::text from public.documents where id = '20000000-0000-0000-0000-0000000000f1'), 'confirmed', '서류 confirmed');
select is((select institution_name || '/' || coalesce(issued_at::text, '-') from public.documents where id = '20000000-0000-0000-0000-0000000000f1'),
  '가상정형외과의원/-', '서류 기관명 반영(발행일 값이 없으면 그대로)');
select is((select count(*)::int from public.records where source_document_id = '20000000-0000-0000-0000-0000000000f1' and user_confirmed), 2,
  '8.6 처방전 → 처방 기록 1 + 진단 기록 1(확정)');
select is((select code_system || ':' || code from public.records where record_type = 'diagnosis'), 'KCD:M54.5', '8.6 진단 기록 code_system = KCD');
select is((select department_code || '/' || department_source::text from public.records where record_type = 'prescription'),
  'OS/institution_name', 'M-07 진료과 코드·출처 저장');
select is((select cardinality(source_field_ids) from public.records where record_type = 'prescription'), 2, '근거 필드 id 2개');
select is((select confirmed_value_json from public.extraction_fields where extraction_id = '30000000-0000-0000-0000-0000000000f1' and field_path = 'items[0].dose_per_time'),
  '0.5'::jsonb, '고친 값은 confirmed_value_json에');
select is((select value_json from public.extraction_fields where extraction_id = '30000000-0000-0000-0000-0000000000f1' and field_path = 'items[0].dose_per_time'),
  '1'::jsonb, '원래 값(value_json)은 그대로');
select is((select count(*)::int from public.extraction_fields where extraction_id = '30000000-0000-0000-0000-0000000000f1' and confirmed_by = '00000000-0000-0000-0000-00000000000b'),
  5, '모든 필드에 확인한 사람 기록');
select is((select count(*)::int from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a'), 1, '약 1건');
select is((select count(*)::int from public.audit_logs where action = 'document_confirmed'), 1, '감사: 서류 확인 1건');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select public.confirm_document('20000000-0000-0000-0000-0000000000f1', '30000000-0000-0000-0000-0000000000f1', '{}', '[]', '[]')$$,
  'P0001', null, '이미 확정한 서류는 다시 확인 불가');

-- ── AC-F01-6 / MG-1·2: 같은 약의 약봉투 → 기존 약에 합침(약 1건, 출처 2건) ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok(format($$select public.confirm_document('20000000-0000-0000-0000-0000000000f2', '30000000-0000-0000-0000-0000000000f2', '{}',
  '[{"key":0,"record_type":"prescription","occurred_on":"2026-11-03","title":"처방","source_field_paths":[]}]',
  '[{"op":"merge","medication_id":"%s","decision":"auto","line":{"record_key":0,"drug_name_raw":"가상정 10mg","course_start":"2026-11-03"},
     "set":{"course_start":"2026-11-02","status":"ended"}}]')$$, '50000000-0000-0000-0000-0000000000c1'),
  '22023', null, 'MG-5·소속: 다른 프로필의 약에는 합칠 수 없음');
select lives_ok(format($$select public.confirm_document('20000000-0000-0000-0000-0000000000f2', '30000000-0000-0000-0000-0000000000f2', '{}',
  '[{"key":0,"record_type":"prescription","occurred_on":"2026-11-03","institution_name":"가상약국","title":"처방","source_field_paths":[]}]',
  '[{"op":"merge","medication_id":"%s","decision":"auto","line":{"record_key":0,"drug_name_raw":"가상정 10mg","course_start":"2026-11-03"},
     "set":{"dose_per_time":0.5,"dose_unit":"정","times_per_day":3,"total_days":5,"instructions_raw":"식후 30분",
            "course_start":"2026-11-02","expected_end_date":"2026-11-06","status":"ended"}}]')$$,
  (select id from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a')),
  '약봉투 확인 저장(병합)');
reset role;
select is((select count(*)::int from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a'), 1,
  'AC-F01-6 같은 약은 medications 1건');
select is((select cardinality(source_record_ids) from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a'), 2,
  'AC-F01-6 출처 기록 2건(MG-2)');
select is((select count(distinct r.source_document_id)::int from public.medications m join public.records r on r.id = any (m.source_record_ids)
  where m.profile_id = '10000000-0000-0000-0000-00000000000a'), 2, 'AC-F01-6 출처 문서 2건');
select is((select count(*)::int from public.audit_logs where action = 'medication_merged'), 1, 'MG-4 병합 감사 1건');

-- ── MG-3 "둘 다 따로 두기": 새 약으로 넣고 분리 결정을 감사에 남김 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok(format($$select public.confirm_document('20000000-0000-0000-0000-0000000000f3', '30000000-0000-0000-0000-0000000000f3', '{}',
  '[{"key":0,"record_type":"prescription","occurred_on":"2026-11-04","title":"처방","source_field_paths":[]}]',
  '[{"op":"insert","separate_from":"%s","line":{"record_key":0,"drug_name_raw":"가상정 10mg","dose_per_time":2,"times_per_day":2,
     "course_start":"2026-11-04","status":"ended"}}]')$$,
  (select id from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a')),
  'MG-3 따로 두기 저장(manual 서류도 확인 가능)');
reset role;
select is((select count(*)::int from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a'), 2, 'MG-3 따로 두면 약 2건');
select is((select count(*)::int from public.audit_logs where action = 'medication_kept_separate'), 1, 'MG-4 분리 결정 감사 1건');

-- ── RLS 계정 교차(NFR-03) ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is((select count(*)::int from public.records), 4, 'RLS 본인은 자기 기록 4건');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select count(*)::int from public.medications), 2, 'RLS 편집 가족은 약 2건');
select lives_ok($$update public.medications set include_in_card = false where profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  '편집 가족은 약 수정 가능');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select is((select count(*)::int from public.records), 4, 'RLS 보기 가족은 기록 4건 조회');
update public.records set title = '바꿈' where profile_id = '10000000-0000-0000-0000-00000000000a';
select is((select count(*)::int from public.records where title = '바꿈'), 0, 'RLS 보기 가족의 기록 수정은 0행');
select throws_ok($$insert into public.records (profile_id, record_type, occurred_on, source_document_id)
  values ('10000000-0000-0000-0000-00000000000a', 'visit', '2026-11-01', '20000000-0000-0000-0000-0000000000f1')$$,
  '42501', null, 'RLS 보기 가족은 기록 insert 불가');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.records), 0, 'RLS 무관 계정은 a의 기록 0건');
select is((select count(*)::int from public.medications), 1, 'RLS 무관 계정은 자기 약 1건만');
delete from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a';
reset role;
select is((select count(*)::int from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a'), 2,
  'RLS 무관 계정의 삭제는 0행');

-- ── 검토 반영: 두 번 저장, 그만둔 약 병합, 선택값 검사, 출처 서류 소속 ──
select is((select count(*)::int from public.records where source_document_id = '20000000-0000-0000-0000-0000000000f1'), 2,
  '두 번째 확인 시도 뒤에도 기록은 2건(중복 없음)');

insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000f4', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'pharmacy_receipt', 'model', 'needs_review', true),
  ('20000000-0000-0000-0000-0000000000c4', '10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'prescription', 'model', 'needs_review', true);
insert into public.extractions (id, document_id, provider, model_id, prompt_version, schema_version, status) values
  ('30000000-0000-0000-0000-0000000000f4', '20000000-0000-0000-0000-0000000000f4', 'manual', 'manual', 'manual', '1.3.0', 'done');
update public.medications set status = 'stopped_by_user'
where profile_id = '10000000-0000-0000-0000-00000000000a' and cardinality(source_record_ids) = 2;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok(format($$select public.confirm_document('20000000-0000-0000-0000-0000000000f4', '30000000-0000-0000-0000-0000000000f4', '{}',
  '[{"key":0,"record_type":"prescription","occurred_on":"2026-11-03","title":"처방","source_field_paths":[]}]',
  '[{"op":"merge","medication_id":"%s","decision":"hacked","line":{"record_key":0,"drug_name_raw":"가상정 10mg","course_start":"2026-11-03"},
     "set":{"course_start":"2026-11-02","status":"active"}}]')$$,
  (select id from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a' and cardinality(source_record_ids) = 2)),
  '22023', null, '병합 선택값은 auto·use_existing·use_new만(감사 문자열 고정)');
select throws_ok($$select public.confirm_document('20000000-0000-0000-0000-0000000000f4', '30000000-0000-0000-0000-0000000000f4', '{}',
  '[{"key":0,"record_type":"prescription","occurred_on":"2026-11-03","title":"처방","source_field_paths":[]}]',
  '[{"op":"delete","line":{"record_key":0,"drug_name_raw":"가상정","course_start":"2026-11-03"}}]')$$,
  '22023', null, '약 처리는 insert·merge만');
select lives_ok(format($$select public.confirm_document('20000000-0000-0000-0000-0000000000f4', '30000000-0000-0000-0000-0000000000f4', '{}',
  '[{"key":0,"record_type":"prescription","occurred_on":"2026-11-03","title":"처방","source_field_paths":[]}]',
  '[{"op":"merge","medication_id":"%s","decision":"auto","line":{"record_key":0,"drug_name_raw":"가상정 10mg","course_start":"2026-11-03"},
     "set":{"course_start":"2026-11-02","expected_end_date":"2026-12-31","status":"active"}}]')$$,
  (select id from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a' and cardinality(source_record_ids) = 2)),
  '그만둔 약에 합치는 확인 저장');
reset role;
select is((select status::text from public.medications where profile_id = '10000000-0000-0000-0000-00000000000a' and cardinality(source_record_ids) = 3),
  'stopped_by_user', 'MG-1 병합해도 사용자가 그만둔 약은 되살리지 않음');
select throws_ok($$insert into public.records (profile_id, record_type, occurred_on, source_document_id)
  values ('10000000-0000-0000-0000-00000000000a', 'visit', '2026-11-01', '20000000-0000-0000-0000-0000000000c4')$$,
  '23514', null, '기록의 출처 서류는 같은 프로필 서류만(definer·관리자 쓰기 포함)');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$insert into public.records (profile_id, record_type, occurred_on, source_document_id)
  values ('10000000-0000-0000-0000-00000000000c', 'visit', '2026-11-01', '20000000-0000-0000-0000-0000000000f1')$$,
  '23514', null, '무관 계정이 남의 서류를 출처로 자기 기록을 만들 수 없음');
reset role;

-- ── AC-F01-11: 10쪽 서류는 작업 등록만 하고(가림 확인 10건), 추출 작업은 10쪽 모두 끝난 뒤 1건 ──
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source) values
  ('20000000-0000-0000-0000-0000000000aa', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user');
insert into public.document_pages (document_id, page_no, storage_path, mask_regions, mask_confirmed_at)
select '20000000-0000-0000-0000-0000000000aa', g.n,
  '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000aa/' || g.n || '.jpg',
  '[{"x":10,"y":20,"w":100,"h":30,"kind":"rrn"}]'::jsonb, now()
from generate_series(1, 10) as g(n);
insert into storage.objects (bucket_id, name, owner)
select 'documents', storage_path, '00000000-0000-0000-0000-00000000000a' from public.document_pages
where document_id = '20000000-0000-0000-0000-0000000000aa';

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000aa', 10)$$, 'AC-F01-11 10쪽 서류 enqueue');
reset role;
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000aa' and kind = 'mask_check'), 10,
  'AC-F01-11 페이지별 가림 확인 작업 10건');
set local role service_role;
select is((select count(*)::int from public.claim_jobs(10, '{mask_check}')), 10, '워커가 가림 확인 10건 선점');
select is((select count(*)::int from (select public.mask_check_pass(j.id) from public.jobs j
  where j.document_id = '20000000-0000-0000-0000-0000000000aa' and j.kind = 'mask_check' and j.page_no <= 9) x), 9, '1~9쪽 가림 확인 통과');
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000aa' and kind = 'extract'), 0,
  'AC-F01-11 9쪽까지 통과해도 추출 작업 없음');
select is((select count(*)::int from (select public.mask_check_pass(j.id) from public.jobs j
  where j.document_id = '20000000-0000-0000-0000-0000000000aa' and j.kind = 'mask_check' and j.page_no = 10) x), 1, '10쪽 가림 확인 통과');
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000aa' and kind = 'extract'), 1,
  'AC-F01-11 10쪽 모두 통과 뒤 추출 작업 1건');
reset role;

select * from finish();
rollback;
