-- S2-1 서류 단위 추출(PRD F-01-R12·R13, F-01-R2c ②, 8.4 precheck_extraction, 8.10 V-06, E2·E3)
-- AC-F01-2·13·16·20 DB 쪽과 extraction_fields RLS 계정 3개 교차(NFR-03). 워커 함수는 service_role로 부른다.
-- 계정: a 본인(sensitive·overseas_transfer), b a의 가족(보기 권한), c 무관, n 본인(sensitive만, 외부 처리 미동의).
begin;
select plan(69);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'n@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1980-01-01'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', '미동의', '1955-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', true, true, true, true, '00000000-0000-0000-0000-00000000000e');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'overseas_transfer', 'v1'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', 'sensitive', 'v1');

-- e0: 확정된 기존 서류(V-06 중복 기준). e1 저장, e2 미동의(E2), e3 철회 후 재시도, e4 번호 검출, e5 재시도 소진, e6 3쪽 중 2쪽만 가림,
-- e7 sensitive 철회 뒤 시작, e8 LLM 호출 중 삭제 요청
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked, issued_at, institution_name) values
  ('20000000-0000-0000-0000-0000000000e0', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'confirmed', true, '2026-11-02', '가상내과의원'),
  ('20000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'pharmacy_receipt', 'user', 'extracting', true, null, null),
  ('20000000-0000-0000-0000-0000000000e2', '10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', 'prescription', 'user', 'extracting', true, null, null),
  ('20000000-0000-0000-0000-0000000000e3', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', 'extracting', true, null, null),
  ('20000000-0000-0000-0000-0000000000e4', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', 'extracting', true, null, null),
  ('20000000-0000-0000-0000-0000000000e5', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', 'extracting', true, null, null),
  ('20000000-0000-0000-0000-0000000000e6', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', 'extracting', true, null, null),
  ('20000000-0000-0000-0000-0000000000e7', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', 'extracting', true, null, null),
  ('20000000-0000-0000-0000-0000000000e8', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', 'extracting', true, null, null);

insert into public.document_pages (document_id, page_no, storage_path, masked_at)
select d.id, g.n, d.profile || '/' || d.id || '/' || g.n || '.jpg',
  case when d.id = '20000000-0000-0000-0000-0000000000e6'::uuid and g.n = 3 then null else now() end
from (values
  ('20000000-0000-0000-0000-0000000000e1'::uuid, '10000000-0000-0000-0000-00000000000a', 1),
  ('20000000-0000-0000-0000-0000000000e2'::uuid, '10000000-0000-0000-0000-00000000000e', 1),
  ('20000000-0000-0000-0000-0000000000e3'::uuid, '10000000-0000-0000-0000-00000000000a', 1),
  ('20000000-0000-0000-0000-0000000000e4'::uuid, '10000000-0000-0000-0000-00000000000a', 2),
  ('20000000-0000-0000-0000-0000000000e5'::uuid, '10000000-0000-0000-0000-00000000000a', 1),
  ('20000000-0000-0000-0000-0000000000e6'::uuid, '10000000-0000-0000-0000-00000000000a', 3),
  ('20000000-0000-0000-0000-0000000000e7'::uuid, '10000000-0000-0000-0000-00000000000a', 1),
  ('20000000-0000-0000-0000-0000000000e8'::uuid, '10000000-0000-0000-0000-00000000000a', 1)
) as d(id, profile, pages)
cross join lateral generate_series(1, d.pages) as g(n);

-- 추출 작업(워커가 집은 상태: running, attempts 1)
insert into public.jobs (id, kind, document_id, status, attempts, locked_until)
select ('30000000-0000-0000-0000-0000000000' || right(d::text, 2))::uuid, 'extract', d, 'running', 1, now() + interval '5 minutes'
from unnest(array[
  '20000000-0000-0000-0000-0000000000e1', '20000000-0000-0000-0000-0000000000e2', '20000000-0000-0000-0000-0000000000e3',
  '20000000-0000-0000-0000-0000000000e4', '20000000-0000-0000-0000-0000000000e5', '20000000-0000-0000-0000-0000000000e7',
  '20000000-0000-0000-0000-0000000000e8'
]::uuid[]) as d;

-- ── 권한: 사용자 세션은 워커 함수·경보·필드 쓰기 불가 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok($$select * from public.begin_extraction('30000000-0000-0000-0000-0000000000e1', 'anthropic', 'm', 'p', '1.3.0')$$,
  '42501', null, 'begin_extraction은 사용자 세션이 부를 수 없음');
select throws_ok($$select * from public.precheck_extraction('30000000-0000-0000-0000-000000000000')$$,
  '42501', null, 'precheck_extraction은 워커 전용');
select throws_ok($$select count(*) from public.ops_alerts$$, '42501', null, '운영자 경보는 사용자 세션이 읽을 수 없음');
reset role;

-- ── AC-F01-13: 3쪽 중 1·2쪽만 가림 확인 → 추출 행 insert를 TR-4가 거부 ──
select throws_like($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000e6', 'anthropic', 'm', 'p', '1.3.0')$$,
  '%TR-4%', 'AC-F01-13 3페이지 서류에서 1·2쪽만 마스킹 → TR-4 거부');

set local role service_role;

-- ── e1: 시작 → 사전 검사 → 저장 ──
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e1', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  'ok', 'F-01-R12 ① 동의·가림 확인을 거친 서류는 pending 행을 만든다');
select is((select status::text from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e1'), 'pending',
  'F-01-R12 ① LLM 호출 전 행은 pending');
select is((select extraction_id from public.begin_extraction('30000000-0000-0000-0000-0000000000e1', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  (select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e1'),
  'E3 재시도는 같은 extractions 행을 다시 쓴다');
select is((select count(*)::int from public.extractions where document_id = '20000000-0000-0000-0000-0000000000e1'), 1,
  'E3 재시도해도 행은 1개(unique job_id)');
select is((select ok from public.precheck_extraction((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e1'))),
  true, 'precheck_extraction 통과');
select is((select count(*)::int from public.extraction_pages((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e1'))),
  1, '추출에 보낼 페이지는 가림 확인을 통과한 페이지');

select is(public.finish_extraction(
  (select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e1'),
  '30000000-0000-0000-0000-0000000000e1',
  'prescription', '2026-11-02', '가상내과의원',
  '{"schema_version":"1.3.0"}'::jsonb,
  '{"failed_rules":["V-02"]}'::jsonb,
  '[{"field_path":"issued_at","value_json":"2026-11-02","absent_reason":null,"confidence":0.95,"risk_tier":"standard","validation_status":"pass","needs_attention":false,"source_page":1,"bbox":[0.1,0.1,0.2,0.2]},
    {"field_path":"items[0].drug_name","value_json":"가상정 10mg","absent_reason":null,"confidence":0.9,"risk_tier":"critical","validation_status":"pass","needs_attention":false,"source_page":1,"bbox":null},
    {"field_path":"items[0].times_per_day","value_json":0,"absent_reason":null,"confidence":0.4,"risk_tier":"critical","validation_status":"fail","needs_attention":true,"source_page":1,"bbox":null},
    {"field_path":"diagnosis_code","value_json":null,"absent_reason":"not_on_document","confidence":0,"risk_tier":"standard","validation_status":"not_applicable","needs_attention":false,"source_page":1,"bbox":null}]'::jsonb,
  1234, 2000, 500, 0.009),
  '20000000-0000-0000-0000-0000000000e0'::uuid,
  'V-06 같은 프로필·기관·발행일·유형의 확정 서류를 중복 후보로 돌려준다');
select is((select count(*)::int from public.extraction_fields f join public.extractions e on e.id = f.extraction_id where e.job_id = '30000000-0000-0000-0000-0000000000e1'),
  4, 'extraction_fields 저장');
select is((select status::text || '/' || input_tokens || '/' || output_tokens || '/' || cost_usd from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e1'),
  'done/2000/500/0.009000', 'NFR-18 토큰 수와 원가를 행에 남긴다');
select is((select validation_report ->> 'duplicate_document_id' from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e1'),
  '20000000-0000-0000-0000-0000000000e0', 'V-06 결과를 validation_report에 넣는다');
select is((select status::text || '/' || document_type::text || '/' || document_type_source::text || '/' || issued_at || '/' || institution_name
  from public.documents where id = '20000000-0000-0000-0000-0000000000e1'),
  'needs_review/prescription/model/2026-11-02/가상내과의원', 'F-01-R4 모델 분류 유형으로 바꾸고 확인 대기');
select is((select status::text from public.jobs where id = '30000000-0000-0000-0000-0000000000e1'), 'done', '작업 완료');
select throws_ok($$select public.finish_extraction((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e1'), '30000000-0000-0000-0000-0000000000e1', 'prescription', null, null, '{}', '{}', '[]', 1, 1, 1, 0)$$,
  'P0001', null, '이미 끝난 행에는 다시 저장하지 않는다');
select throws_like($$select public.finish_extraction(gen_random_uuid(), gen_random_uuid(), 'other', null, null, '{}', '{}', '[]', 1, 1, 1, 0)$$,
  '%추출 유형%', 'other 유형은 저장하지 않는다');

-- ── AC-F01-2 / E2: 외부 처리 미동의 → LLM 호출 없이 manual ──
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e2', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  'manual', 'AC-F01-2 overseas_transfer 미동의면 추출 행 없이 manual');
select is((select count(*)::int from public.extractions where document_id = '20000000-0000-0000-0000-0000000000e2'), 0,
  'AC-F01-2 외부 처리 행이 생기지 않는다(LLM 호출 0건)');
select is((select status::text from public.documents where id = '20000000-0000-0000-0000-0000000000e2'), 'manual',
  'AC-F01-2 서류는 수동 입력 상태');
select is((select status::text || '/' || last_error_code from public.jobs where id = '30000000-0000-0000-0000-0000000000e2'),
  'done/manual_no_consent', 'AC-F01-2 작업은 끝(다시 집히지 않음)');
reset role;
update public.jobs set status = 'running' where id = '30000000-0000-0000-0000-0000000000e1';
set local role service_role;
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e1', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  'skip', '추출 중이 아닌 서류의 작업은 건너뛴다');
select is((select status::text from public.jobs where id = '30000000-0000-0000-0000-0000000000e1'), 'done',
  '건너뛴 작업은 끝(다시 집히지 않음)');

-- sensitive 철회 뒤 시작: TR-5 예외로 재시도·실패가 되지 않고 manual
reset role;
update public.consents set withdrawn_at = now() where profile_id = '10000000-0000-0000-0000-00000000000a' and type = 'sensitive';
set local role service_role;
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e7', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  'manual', 'E2 sensitive가 없어도 행 없이 manual');
select is((select d.status::text || '/' || j.status::text from public.documents d join public.jobs j on j.document_id = d.id
  where d.id = '20000000-0000-0000-0000-0000000000e7'), 'manual/done', 'E2 서류 manual, 작업 done');
reset role;
update public.consents set withdrawn_at = null where profile_id = '10000000-0000-0000-0000-00000000000a' and type = 'sensitive';
set local role service_role;

-- LLM 호출 중 삭제 요청: 결과를 저장하지 않는다(F-11-R4)
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e8', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  'ok', 'e8 pending 행 생성');
reset role;
update public.profiles set deletion_requested_at = now() where id = '10000000-0000-0000-0000-00000000000a';
set local role service_role;
select is(public.finish_extraction((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e8'),
  '30000000-0000-0000-0000-0000000000e8', 'prescription', '2026-11-03', '가상의원', '{}', '{}',
  '[{"field_path":"issued_at","value_json":"2026-11-03","absent_reason":null,"confidence":0.9,"risk_tier":"standard","validation_status":"pass","needs_attention":false,"source_page":1,"bbox":null}]'::jsonb,
  10, 100, 10, 0.0003), null, 'F-11-R4 호출 중 삭제 요청이면 저장하지 않는다');
select is((select e.status::text || '/' || e.error_code || '/' || (select count(*) from public.extraction_fields f where f.extraction_id = e.id)
  from public.extractions e where e.job_id = '30000000-0000-0000-0000-0000000000e8'), 'failed/deletion_requested/0',
  'F-11-R4 행 failed(deletion_requested), 필드 0건');
reset role;
update public.profiles set deletion_requested_at = null where id = '10000000-0000-0000-0000-00000000000a';
set local role service_role;

-- ── AC-F01-16: pending 행을 만든 뒤 철회 → 재시도 precheck 거부 ──
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e3', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  'ok', 'AC-F01-16 동의 상태에서 pending 행 생성');
reset role;
update public.consents set withdrawn_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and type = 'overseas_transfer';
set local role service_role;
select is((select ok::text || '/' || reason from public.precheck_extraction((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e3'))),
  'false/no_overseas_consent', 'AC-F01-16 철회 뒤 재시도하면 precheck_extraction이 거부');
select lives_ok($$select public.block_extraction((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e3'), '30000000-0000-0000-0000-0000000000e3', 'no_overseas_consent')$$,
  'AC-F01-16 거부 기록');
select is((select status::text || '/' || error_code from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e3'),
  'failed/precheck_no_overseas_consent', 'AC-F01-16 행은 failed(사유 코드)');
select is((select status::text from public.documents where id = '20000000-0000-0000-0000-0000000000e3'), 'manual',
  'AC-F01-16 서류는 수동 입력으로(E2)');
select is((select status::text from public.jobs where id = '30000000-0000-0000-0000-0000000000e3'), 'done', 'AC-F01-16 작업은 끝');
reset role;
update public.consents set withdrawn_at = null
where profile_id = '10000000-0000-0000-0000-00000000000a' and type = 'overseas_transfer';
set local role service_role;

-- 삭제 요청·숨김 페이지도 precheck가 막는다
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e4', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  'ok', 'e4 pending 행 생성');
reset role;
update public.profiles set deletion_requested_at = now() where id = '10000000-0000-0000-0000-00000000000a';
set local role service_role;
select is((select reason from public.precheck_extraction((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e4'))),
  'deletion_requested', 'F-11-R4 삭제 요청된 프로필은 precheck 거부');
reset role;
update public.profiles set deletion_requested_at = null where id = '10000000-0000-0000-0000-00000000000a';
update public.document_pages set hidden_at = now() where document_id = '20000000-0000-0000-0000-0000000000e4' and page_no = 2;
set local role service_role;
select is((select reason from public.precheck_extraction((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e4'))),
  'not_masked', '숨김 페이지가 있으면 precheck 거부');
reset role;
update public.document_pages set hidden_at = null where document_id = '20000000-0000-0000-0000-0000000000e4';
set local role service_role;

-- ── AC-F01-20: 결과에 주민등록번호 형식 → 필드 0, failed, 모든 페이지 숨김, 감사·경보 1건 ──
select lives_ok($$select public.reject_extraction_identifier((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e4'), '30000000-0000-0000-0000-0000000000e4', 900, 1800, 300, 0.0066)$$,
  'AC-F01-20 번호 검출 처리');
select is((select count(*)::int from public.extraction_fields f join public.extractions e on e.id = f.extraction_id where e.job_id = '30000000-0000-0000-0000-0000000000e4'),
  0, 'AC-F01-20 extraction_fields 0건');
select is((select status::text || '/' || error_code || '/' || coalesce(raw_json::text, 'null') from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e4'),
  'failed/identifier_detected/null', 'AC-F01-20 extractions failed(identifier_detected), 원출력 미저장');
select is((select status::text || '/' || failure_code::text from public.documents where id = '20000000-0000-0000-0000-0000000000e4'),
  'failed/identifier_detected', 'AC-F01-20 서류 failed(identifier_detected)');
select is((select count(*)::int from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000e4' and hidden_at is not null),
  2, 'AC-F01-20 해당 서류 모든 페이지 hidden_at');
select is((select count(*)::int from public.audit_logs where action = 'identifier_detected'
  and target = 'document:20000000-0000-0000-0000-0000000000e4' and actor_kind = 'system'), 1, 'AC-F01-20 감사 기록 1건');
select is((select count(*)::int from public.ops_alerts where kind = 'identifier_detected'
  and document_id = '20000000-0000-0000-0000-0000000000e4'), 1, 'AC-F01-20 운영자 경보 1건');
select is((select cost_usd from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e4'), 0.0066::numeric,
  'NFR-18 번호 검출로 버린 호출도 원가는 남긴다');

-- ── E3: 추출 작업 실패 1회는 재시도, 2회째는 failed(extract_failed) ──
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e5', 'anthropic', 'claude-sonnet-5-5', 'p1', '1.3.0')),
  'ok', 'e5 pending 행 생성');
select is(public.fail_job('30000000-0000-0000-0000-0000000000e5', 'schema_invalid'), null, 'E3 첫 실패는 재시도');
select is((select status::text || '/' || attempts from public.jobs where id = '30000000-0000-0000-0000-0000000000e5'), 'queued/1',
  'E3 작업은 다시 대기');
select is((select status::text from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e5'), 'pending',
  'E3 재시도 동안 행은 pending 그대로');
reset role;
update public.jobs set status = 'running', attempts = 2 where id = '30000000-0000-0000-0000-0000000000e5';
set local role service_role;
select is(public.fail_job('30000000-0000-0000-0000-0000000000e5', 'schema_invalid'), null, 'E3 두 번째 실패');
select is((select status::text || '/' || error_code from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e5'),
  'failed/schema_invalid', 'M-01 다시 실패하면 같은 행을 failed');
select is((select status::text || '/' || failure_code::text from public.documents where id = '20000000-0000-0000-0000-0000000000e5'),
  'failed/extract_failed', 'M-01 서류 failed(extract_failed) → 수동 입력 안내');
reset role;

-- ── AC-F01-15 / F-01-R7: 미동의 프로필의 수동 입력 저장(provider = manual), 외부 처리 행 0 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select lives_ok($$select public.save_manual_extraction('20000000-0000-0000-0000-0000000000e2', '1.3.0',
  '[{"field_path":"prescribed_on","value_json":"2026-11-02","absent_reason":null,"risk_tier":"critical","validation_status":"pass","needs_attention":false,"source_page":1},
    {"field_path":"items[0].drug_name","value_json":"가상정 10mg","absent_reason":null,"risk_tier":"critical","validation_status":"pass","needs_attention":false,"source_page":1}]')$$,
  'AC-F01-15 overseas_transfer 미동의 본인이 수동 입력을 저장한다');
select is((select provider || '/' || model_id || '/' || prompt_version || '/' || status::text || '/' || coalesce(job_id::text, 'null')
  from public.extractions where document_id = '20000000-0000-0000-0000-0000000000e2'),
  'manual/manual/manual/done/null', 'AC-F01-15 extractions.provider = manual 행(job_id 없음)');
select is((select count(*)::int from public.extraction_fields f join public.extractions e on e.id = f.extraction_id
  where e.document_id = '20000000-0000-0000-0000-0000000000e2'), 2, 'AC-F01-15 필드 저장');
select is((select count(*)::int from public.extractions where document_id = '20000000-0000-0000-0000-0000000000e2' and provider <> 'manual'),
  0, 'AC-F01-15 외부 LLM 처리 행 0건');
select throws_ok($$select public.save_manual_extraction('20000000-0000-0000-0000-0000000000e2', '1.3.0', '[{"field_path":"issued_at","value_json":"2026-11-02","risk_tier":"standard","validation_status":"pass","source_page":5}]')$$,
  '22023', null, '수동 입력의 출처 페이지는 그 서류의 페이지여야 한다');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok($$select public.save_manual_extraction('20000000-0000-0000-0000-0000000000e4', '1.3.0', '[{"field_path":"issued_at","value_json":"2026-11-02","risk_tier":"standard","validation_status":"pass","source_page":1}]')$$,
  'P0001', null, '번호가 검출된 서류(identifier_detected)는 수동 입력을 받지 않는다');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select public.save_manual_extraction('20000000-0000-0000-0000-0000000000e1', '1.3.0', '[{"field_path":"issued_at","value_json":"2026-11-02","risk_tier":"standard","validation_status":"pass","source_page":1}]')$$,
  '42501', null, '보기 전용 가족은 수동 입력을 저장할 수 없다');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select public.save_manual_extraction('20000000-0000-0000-0000-0000000000e2', '1.3.0', '[{"field_path":"issued_at","value_json":"2026-11-02","risk_tier":"standard","validation_status":"pass","source_page":1}]')$$,
  '42501', null, '무관 계정은 수동 입력을 저장할 수 없다');
reset role;

-- ── extraction_fields RLS 계정 3개 교차(NFR-03) ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is((select count(*)::int from public.extraction_fields), 4, 'RLS 본인은 자기 서류 필드를 본다');
select throws_ok($$insert into public.extraction_fields (extraction_id, field_path, confidence, risk_tier, validation_status, needs_attention, source_page) values ((select id from public.extractions limit 1), 'issued_at', 0.5, 'standard', 'pass', false, 1)$$,
  '42501', null, 'RLS 사용자 세션은 필드를 직접 넣을 수 없다(워커만)');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select count(*)::int from public.extraction_fields), 4, 'RLS 보기 권한 가족은 필드를 본다');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.extraction_fields), 0, 'RLS 무관 계정은 0건');
reset role;

-- PRD v1.21: 같은 서류를 로컬 읽기로 전환하면 국외 이전 동의 없이 처리할 수 있다.
update public.documents set status = 'extracting' where id = '20000000-0000-0000-0000-0000000000e2';
update public.jobs set status = 'running', locked_until = now() + interval '5 minutes' where id = '30000000-0000-0000-0000-0000000000e2';
set local role service_role;
select is((select outcome from public.begin_extraction('30000000-0000-0000-0000-0000000000e2', 'ollama', 'local', 'p1', '1.3.0')),
  'ok', 'B-0 로컬 AI는 민감정보 동의만으로 시작한다');
select is((select ok from public.precheck_extraction((select id from public.extractions where job_id = '30000000-0000-0000-0000-0000000000e2'))),
  true, 'B-0 로컬 AI 사전 동의 확인 통과');
select ok((select locked_until >= now() + interval '20 minutes' from public.jobs where id = '30000000-0000-0000-0000-0000000000e2'),
  'B-0 CPU 요청 시간 동안 재선점 방지');
select throws_ok($case$select public.begin_extraction('30000000-0000-0000-0000-0000000000e2', 'anthropic', 'external', 'p1', '1.3.0')$case$,
  '22023', null, 'B-0 재시도 시 동의 검사 제공자와 실제 제공자가 달라질 수 없다');
reset role;

select * from finish();
rollback;
