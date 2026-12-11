-- S1-2 서류 테이블 RLS 3계정 교차 테스트(NFR-03, PRD 8.5 documents·document_pages·extractions·jobs)
-- 계정: a 본인(자기 프로필 관리자), b 가족(a 프로필 보기·편집, 관리자 아님), c 무관
-- 모두 동의(sensitive·overseas_transfer)를 받은 상태라 TR-5는 통과하고 RLS·열 권한만 검사한다.
begin;
select plan(34);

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
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'overseas_transfer', 'v1'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'sensitive', 'v1');

-- 워커가 처리 중인 a의 서류(가림 확인 통과, 추출 작업·행 있음)와 c의 서류
insert into public.documents (id, profile_id, uploaded_by, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'extracting', true),
  ('20000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'uploaded', false);
insert into public.document_pages (document_id, page_no, storage_path, masked_at) values
  ('20000000-0000-0000-0000-0000000000a1', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', now()),
  ('20000000-0000-0000-0000-0000000000c1', 1, '10000000-0000-0000-0000-00000000000c/20000000-0000-0000-0000-0000000000c1/1.jpg', null);
insert into public.jobs (id, kind, document_id) values
  ('30000000-0000-0000-0000-0000000000a1', 'extract', '20000000-0000-0000-0000-0000000000a1');
insert into public.extractions (document_id, job_id, provider, model_id, prompt_version, schema_version) values
  ('20000000-0000-0000-0000-0000000000a1', '30000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0');

-- ── 본인 a ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

select set_eq('select id from public.documents', array['20000000-0000-0000-0000-0000000000a1']::uuid[],
  'NFR-03 본인: 자기 프로필 서류만 보임');
select isnt_empty($$insert into public.documents (profile_id) values ('10000000-0000-0000-0000-00000000000a') returning id$$,
  '본인: 서류 insert(uploaded_by 기본값은 현재 사용자)');
select is((select status::text || '/' || identifier_masked::text from public.documents where status = 'uploaded'), 'uploaded/false',
  '본인: 새 서류는 uploaded, identifier_masked = false로 시작');
select lives_ok($$insert into public.document_pages (document_id, page_no, storage_path) select id, 1, 'p/1.jpg' from public.documents where status = 'uploaded'$$,
  '본인: 자기가 올린 uploaded 서류에 페이지 insert');
select throws_ok($$insert into public.document_pages (document_id, page_no, storage_path) values ('20000000-0000-0000-0000-0000000000a1', 2, 'p/2.jpg')$$,
  '42501', null, '본인: 업로드가 끝난(extracting) 서류에는 페이지 추가 불가');
select throws_ok($$insert into public.document_pages (document_id, page_no, storage_path, masked_at) select id, 2, 'p/2.jpg', now() from public.documents where status = 'uploaded'$$,
  '42501', null, '본인: document_pages.masked_at은 직접 쓸 수 없음(워커만)');
select throws_ok($$update public.document_pages set hidden_at = now()$$,
  '42501', null, '본인: document_pages.hidden_at 수정 불가(워커·definer 함수만)');
select throws_ok($$update public.documents set status = 'confirmed'$$,
  '42501', null, '본인: documents.status 수정 불가(워커만)');
select throws_ok($$update public.documents set identifier_masked = true$$,
  '42501', null, '본인: documents.identifier_masked 수정 불가(워커만)');
select isnt_empty($$update public.documents set document_type = 'prescription', document_type_source = 'user' where id = '20000000-0000-0000-0000-0000000000a1' returning id$$,
  '본인: 서류 유형 수정');
select throws_ok($$delete from public.documents$$,
  '42501', null, 'documents 사용자 delete 불가(워커만)');
select throws_ok($$delete from public.document_pages$$,
  '42501', null, 'document_pages 사용자 delete 불가(워커만)');
select throws_ok($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'anthropic', 'model-x', 'p1', '1.2.0')$$,
  '42501', null, '본인: 모델 추출 행 insert 불가(워커만, 사용자는 manual만)');
select throws_ok($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version, raw_json) values ('20000000-0000-0000-0000-0000000000a1', 'manual', 'manual', 'manual', '1.2.0', '{}')$$,
  '42501', null, '본인: extractions.raw_json 직접 쓰기 불가(워커만)');
select throws_ok($$update public.extractions set status = 'done'$$,
  '42501', null, '본인: extractions.status 수정 불가(워커만)');
select lives_ok($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'manual', 'manual', 'manual', '1.2.0')$$,
  '본인: 수동 입력 추출 행 insert(provider = manual)');
select is((select count(*)::int from public.extractions), 2,
  '본인: 자기 서류의 추출 행 보임');
select throws_ok($$select 1 from public.jobs$$, '42501', null, 'jobs 사용자 조회 불가(워커만)');
select throws_ok($$insert into public.jobs (kind, document_id) values ('extract', '20000000-0000-0000-0000-0000000000a1')$$,
  '42501', null, 'jobs 사용자 insert 불가(definer 함수만)');

-- ── 가족 b ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);

select is((select count(*)::int from public.documents where profile_id = '10000000-0000-0000-0000-00000000000a'), 2,
  'NFR-03 가족: 권한 받은 프로필의 서류 보임');
select is((select count(*)::int from public.document_pages), 2,
  'NFR-03 가족: 권한 받은 프로필의 페이지만 보임');
select is((select count(*)::int from public.extractions), 2,
  'NFR-03 가족: 권한 받은 프로필의 추출 행 보임');
select lives_ok($$insert into public.documents (profile_id) values ('10000000-0000-0000-0000-00000000000a')$$,
  'NFR-03 가족(편집 권한): 서류 insert');
select throws_ok($$insert into public.documents (profile_id, uploaded_by) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a')$$,
  '42501', null, '가족: uploaded_by를 다른 사람으로 넣을 수 없음');
select throws_ok($$insert into public.document_pages (document_id, page_no, storage_path) select id, 2, 'p/2.jpg' from public.documents where status = 'uploaded' and uploaded_by = '00000000-0000-0000-0000-00000000000a'$$,
  '42501', null, '가족: 다른 사람이 올린 서류에는 페이지 insert 불가');
select isnt_empty($$update public.documents set document_type = 'pharmacy_receipt', document_type_source = 'user' where id = '20000000-0000-0000-0000-0000000000a1' returning id$$,
  'NFR-03 가족(편집 권한): 서류 유형 수정');

-- ── 무관 c ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);

select set_eq('select id from public.documents', array['20000000-0000-0000-0000-0000000000c1']::uuid[],
  'NFR-03 무관: 자기 서류만 보임');
select is_empty($$select 1 from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1'$$,
  'NFR-03 무관: 타인 서류 페이지 조회 0행');
select is_empty($$select 1 from public.extractions where document_id = '20000000-0000-0000-0000-0000000000a1'$$,
  'NFR-03 무관: 타인 추출 행 조회 0행');
select throws_ok($$insert into public.documents (profile_id) values ('10000000-0000-0000-0000-00000000000a')$$,
  '42501', null, 'NFR-03 무관: 타인 프로필에 서류 insert 거부');
select is_empty($$update public.documents set document_type = 'other' where id = '20000000-0000-0000-0000-0000000000a1' returning id$$,
  'NFR-03 무관: 타인 서류 수정 0행');
select throws_ok($$insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version) values ('20000000-0000-0000-0000-0000000000a1', 'manual', 'manual', 'manual', '1.2.0')$$,
  '42501', null, 'NFR-03 무관: 타인 서류에 추출 행 insert 거부');

-- ── 가족 권한 철회 ──
reset role;
update public.profile_access set revoked_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is_empty($$select 1 from public.documents where profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  'NFR-03 가족 권한 철회 뒤 서류 0행');

-- ── 로그인하지 않은 요청(anon) ──
reset role;
set local role anon;
select throws_ok($$select 1 from public.documents$$, '42501', null, 'NFR-03 anon: 서류 조회 불가');

reset role;
select * from finish();
rollback;
