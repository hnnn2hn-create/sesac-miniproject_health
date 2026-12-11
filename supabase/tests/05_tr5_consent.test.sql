-- S1-2 TR-5 동의 없는 insert 거부(PRD 8.9, AC-F01-7·8·10, AC-F12-4의 documents·extractions 부분)
-- 계정: a 아버지(본인 계정 프로필), b 딸(a 프로필 보기·편집), c 무관, d 관리 프로필 m의 관리자(Stage 6 경로)
-- 워커(service_role)의 추출 행 insert는 RLS를 우회하는 소유자 역할(reset role)로 흉내 낸다. 트리거는 똑같이 돈다.
-- AC-F01-10 해석: 이 단계에는 LLM 호출 코드가 없으므로 DB 층에서 검사한다. F-01-R12 순서상 외부 LLM 호출 전에
-- extractions 행을 pending으로 먼저 insert해야 하고, 그 insert가 TR-5로 막히면 호출 단계에 갈 수 없다.
-- 모의 서버 수신 0건 검사는 워커·추출 작업을 만드는 S2-1에서 한다.
begin;
select plan(14);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '아버지', '1955-01-01'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', '딸', '1985-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1980-01-01'),
  ('10000000-0000-0000-0000-0000000000ff', null, '관리 프로필', '2020-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000b', true, true, true, true, '00000000-0000-0000-0000-00000000000b'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c'),
  ('10000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-00000000000d', true, true, true, true, '00000000-0000-0000-0000-00000000000d'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a');

-- ── 동의 없음 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_like($$insert into public.documents (profile_id, uploaded_by) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a')$$,
  '%TR-5%', 'AC-F12-4 TR-5 본인 계정 프로필: sensitive 동의 없는 documents insert 거부');

-- 딸이 아버지 프로필에 준 sensitive는 정보주체 동의가 아니다(granted_by_user_id = account_user_id만 인정)
reset role;
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'sensitive', 'v1');
set local role authenticated;
select throws_like($$insert into public.documents (profile_id, uploaded_by) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a')$$,
  '%TR-5%', 'TR-5 본인 계정 프로필: 정보주체가 아닌 사람이 준 sensitive로는 documents insert 거부');

-- ── 정보주체 sensitive 동의, overseas_transfer는 딸만(AC-F01-7 전제) ──
reset role;
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'overseas_transfer', 'v1');
-- 서류 id를 고정하려고 소유자 역할로 넣는다(사용자 insert 권한에는 id가 없다)
insert into public.documents (id, profile_id, uploaded_by) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a');
set local role authenticated;
select lives_ok($$insert into public.documents (profile_id, uploaded_by) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a')$$,
  'TR-5 본인 계정 프로필: 정보주체 sensitive 동의 뒤 documents insert');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select lives_ok($$insert into public.documents (profile_id, uploaded_by) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')$$,
  'TR-5 편집 가족의 업로드도 정보주체 동의로 판정해 통과');

-- 가림 확인 통과 상태로 만든다(TR-4 통과)
reset role;
insert into public.document_pages (document_id, page_no, storage_path, masked_at) values
  ('20000000-0000-0000-0000-0000000000a1', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', now());
update public.documents set identifier_masked = true, status = 'extracting' where id = '20000000-0000-0000-0000-0000000000a1';

select throws_like($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  '%본인 동의가 필요합니다%', 'AC-F01-7 정보주체 overseas_transfer 없고 편집자(딸)만 동의: 추출 행 insert 거부(본인 동의가 필요합니다)');
select is((select count(*)::int from public.extractions where document_id = '20000000-0000-0000-0000-0000000000a1'), 0,
  'AC-F01-7 extractions insert 0행');

insert into public.jobs (id, kind, document_id) values
  ('30000000-0000-0000-0000-0000000000a1', 'extract', '20000000-0000-0000-0000-0000000000a1');
select throws_like($$insert into public.extractions (document_id, job_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  '%TR-5%', 'AC-F01-10 동의 없는 프로필의 extract 작업은 pending 추출 행을 못 만들어 LLM 호출 단계(F-01-R12 ③)에 가지 못함');

set local role authenticated;
select lives_ok($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'manual', 'manual', 'manual', '1.2.0')$$,
  'AC-F01-10 수동 입력(provider = manual)은 외부 전송이 없어 overseas_transfer 없이 가능');

-- ── 정보주체 overseas_transfer 동의 → 통과, 철회 → 거부 ──
reset role;
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'overseas_transfer', 'v1');
select lives_ok($$insert into public.extractions (document_id, job_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  'TR-5 정보주체 overseas_transfer 동의 뒤 추출 행 insert');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
update public.consents set withdrawn_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and type = 'overseas_transfer'
  and granted_by_user_id = '00000000-0000-0000-0000-00000000000a';
reset role;
select throws_like($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  '%TR-5%', 'AC-F01-10 overseas_transfer 철회 뒤 새 추출 행 insert 거부');

-- ── 정보주체 sensitive 철회 ──
set local role authenticated;
update public.consents set withdrawn_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and type = 'sensitive'
  and granted_by_user_id = '00000000-0000-0000-0000-00000000000a';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_like($$insert into public.documents (profile_id, uploaded_by) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')$$,
  '%TR-5%', 'AC-F01-8 정보주체가 sensitive를 철회하면 편집 가족의 업로드 거부');
select throws_like($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'manual', 'manual', 'manual', '1.2.0')$$,
  '%TR-5%', 'AC-F12-4 sensitive 없으면 extractions insert(수동 입력 포함) 거부');

-- ── 관리 프로필(Stage 6 경로, 판정만 확인): 지금 관리자가 준 legal_guardian ──
reset role;
select throws_like($$insert into public.documents (profile_id, uploaded_by) values ('10000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-00000000000d')$$,
  '%TR-5%', 'TR-5 관리 프로필: legal_guardian 동의 없으면 documents insert 거부');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-00000000000d', 'legal_guardian', 'v1');
select lives_ok($$insert into public.documents (profile_id, uploaded_by) values ('10000000-0000-0000-0000-0000000000ff', '00000000-0000-0000-0000-00000000000d')$$,
  'TR-5 관리 프로필: 관리자가 준 legal_guardian 동의 뒤 documents insert');

select * from finish();
rollback;
