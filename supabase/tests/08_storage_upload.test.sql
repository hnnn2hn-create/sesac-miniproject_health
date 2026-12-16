-- S1-3 documents 버킷 Storage 정책·enqueue_mask_check·can_view_page(PRD 8.5, F-01-R13, E1, NFR-03 3계정 교차)
-- 계정: a 본인(동의 있음), b 가족(a 프로필 보기·편집, b 자기 프로필은 동의 없음), c 무관(동의 있음)
begin;
select plan(30);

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
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'sensitive', 'v1');

select is((select public::text || '/' || file_size_limit::text || '/' || array_to_string(allowed_mime_types, ',')
  from storage.buckets where id = 'documents'), 'false/20971520/image/jpeg',
  'F-01-R1 documents 버킷: 비공개, 20MB, image/jpeg만');

-- ── 본인 a: 서류 1건(1페이지)과 업로드 ──
-- 서류 행은 고정 id가 필요해 관리자 권한으로 넣는다(사용자 insert 자체는 07_rls_documents에서 검증).
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'pharmacy_receipt', 'user'),
  ('20000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', null, null);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

select lives_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg')$$,
  'F-01-R2 본인: 자기가 올린 uploaded 서류 경로에 이미지 insert');
select throws_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000a/29999999-0000-0000-0000-000000000000/1.jpg')$$,
  '42501', null, 'AC-F01-14 documents 행이 없는 경로는 Storage 정책이 거부');
select throws_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/11.jpg')$$,
  '42501', null, 'F-01-R1 11페이지 경로 거부(서류당 10페이지)');
select throws_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.png')$$,
  '42501', null, '경로 규칙({page}.jpg)과 다른 이름 거부');
select throws_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000c/20000000-0000-0000-0000-0000000000a1/2.jpg')$$,
  '42501', null, '경로의 profile_id가 서류의 프로필과 다르면 거부');
select is_empty($$select id from storage.objects$$,
  '8.5 사용자 세션에는 select 정책이 없음(직접 조회 불가)');
select is_empty($$update storage.objects set metadata = '{}'::jsonb returning id$$,
  '8.5 사용자 세션의 객체 update 불가');
select is_empty($$delete from storage.objects returning id$$,
  '8.5 사용자 세션의 객체 delete 불가(워커만)');

-- enqueue_mask_check 확인 조건
insert into public.document_pages (document_id, page_no, storage_path, mask_regions, template_id) values
  ('20000000-0000-0000-0000-0000000000a1', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', '[]'::jsonb, null);
select throws_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a1', 2)$$,
  'P0001', null, 'F-01-R13 페이지 수가 맞지 않으면 거부');
select throws_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a1', 1)$$,
  'P0001', null, 'E1 가린 곳 0개이고 "번호 없음" 확인이 없는 페이지는 거부');

-- 가족 b는 a의 서류를 대신 보낼 수 없다(업로더가 아님)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a1', 1)$$,
  '42501', null, 'F-01-R13 업로더가 아닌 가족은 enqueue 불가');
select throws_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.jpg')$$,
  '42501', null, '8.5 가족(편집 권한)이라도 다른 사람이 올리는 서류에는 이미지 추가 불가');

-- 가림 영역을 기록한 페이지로 바꾸고(업로더가 페이지를 다시 넣는 대신 테스트에서 직접 갱신) 다시 보냄
reset role;
update public.document_pages set mask_regions = '[{"x":10,"y":20,"w":100,"h":30,"kind":"rrn"}]'::jsonb, template_id = 'kr-prescription-v1',
  mask_confirmed_at = now()
  where document_id = '20000000-0000-0000-0000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a1', 1)$$,
  'F-01-R13 본인: 페이지 행·이미지·가림 영역이 갖춰지면 enqueue');
select is((select status::text from public.documents where id = '20000000-0000-0000-0000-0000000000a1'), 'verifying',
  'F-01-R13 enqueue 뒤 status = verifying');
select throws_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.jpg')$$,
  '42501', null, 'F-01-R13 verifying이 된 서류에는 이미지 추가 불가');
select throws_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a1', 1)$$,
  'P0001', null, 'enqueue는 한 번만(이미 보낸 서류)');
reset role;
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000a1' and kind = 'mask_check' and page_no = 1), 1,
  'F-01-R13 페이지마다 mask_check 작업 1건');

-- "번호 없음" 확인 페이지는 가림 영역 0개여도 보낼 수 있다(E1)
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a2/1.jpg');
insert into public.document_pages (document_id, page_no, storage_path, no_identifier_confirmed, mask_confirmed_at) values
  ('20000000-0000-0000-0000-0000000000a2', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a2/1.jpg', true, now());
select lives_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a2', 1)$$,
  'E1 가림 0개라도 "번호 없음"을 확인한 페이지는 보낼 수 있음');

-- ── 동의 없는 프로필(b 자기 프로필): 서류 행을 만들 수 없으니 이미지도 못 올림 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$insert into public.documents (profile_id) values
  ('10000000-0000-0000-0000-00000000000b')$$,
  'P0001', null, 'AC-F01-14 동의 없는 프로필은 documents insert가 TR-5에서 거부');
select throws_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000b/20000000-0000-0000-0000-0000000000b1/1.jpg')$$,
  '42501', null, 'AC-F01-14 동의 없는 프로필 경로로 직접 업로드하면 Storage 정책이 거부');

-- ── 무관 c: a의 서류 경로에 올릴 수 없음 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$insert into storage.objects (bucket_id, name) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000c1/1.jpg')$$,
  '42501', null, 'NFR-03 무관: 다른 사람 프로필 경로에 업로드 불가');

-- ── can_view_page: 가림 확인 전에는 아무도 못 봄 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is(public.can_view_page((select id from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1')), null,
  '8.5 ③ 가림 확인(masked_at) 전 페이지는 본인에게도 null');
reset role;
update public.document_pages set masked_at = now() where document_id = '20000000-0000-0000-0000-0000000000a1';
set local role authenticated;
select is(public.can_view_page((select id from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1')),
  '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg',
  '8.5 본인: 가림 확인된 페이지는 storage_path');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is(public.can_view_page((select id from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1')),
  '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg',
  'NFR-03 가족(보기 권한): storage_path');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is(public.can_view_page((select id from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1' limit 1)), null,
  'NFR-03 무관: null(페이지 id를 알아도)');
select set_config('request.jwt.claim.sub', '', true);
select is(
  (select public.can_view_page(dp.id) from public.document_pages dp where dp.document_id = '20000000-0000-0000-0000-0000000000a1'),
  null, '로그인하지 않은 호출(auth.uid 없음)은 null');
reset role;
update public.document_pages set hidden_at = now() where document_id = '20000000-0000-0000-0000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is(public.can_view_page((select id from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1')), null,
  '8.5 ② 숨김 페이지는 0a에서 누구에게도 돌려주지 않음(본인 포함)');

-- ── AC-F01-21: 모델이 영수증으로 분류한 3페이지 서류를 사용자가 처방전으로 바꿈 ──
reset role;
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status) values
  ('20000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'pharmacy_receipt', 'model', 'needs_review');
insert into public.document_pages (document_id, page_no, storage_path)
select '20000000-0000-0000-0000-0000000000a3', n,
  '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a3/' || n || '.jpg'
from generate_series(1, 3) as g(n);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
update public.documents set document_type = 'prescription', document_type_source = 'user'
  where id = '20000000-0000-0000-0000-0000000000a3';
select is((select count(*)::int from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a3'), 3,
  'AC-F01-21 document_pages 3행');
select is((select document_type::text || '/' || document_type_source::text from public.documents where id = '20000000-0000-0000-0000-0000000000a3'),
  'prescription/user', 'AC-F01-21 사용자가 바꾼 유형: prescription, source = user');

select * from finish();
rollback;
