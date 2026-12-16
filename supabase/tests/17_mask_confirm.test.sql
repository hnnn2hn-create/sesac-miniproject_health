-- 직접 가리기 확인 필수(사용자 결정 2026-12-16, F-01-R2a ③·NFR-02 D-12b·Q-23): document_pages.mask_confirmed_at·by 기록과
-- enqueue_mask_check 거부. 계정: a 본인(업로더), b a의 가족(편집).
begin;
select plan(13);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1960-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1');
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user'),
  ('20000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user');
insert into storage.objects (bucket_id, name, owner) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', '00000000-0000-0000-0000-00000000000a'),
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.jpg', '00000000-0000-0000-0000-00000000000a'),
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a2/1.jpg', '00000000-0000-0000-0000-00000000000a');

select has_column('public', 'document_pages', 'mask_confirmed_at', 'MASK-CONFIRM document_pages.mask_confirmed_at 열');
select has_column('public', 'document_pages', 'mask_confirmed_by', 'MASK-CONFIRM document_pages.mask_confirmed_by 열');
select is(private.mask_confirm_required(), true, 'MASK-CONFIRM D-12b 통과 전에는 DB 스위치가 켜져 있음');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);

-- 확인한 사람은 직접 적을 수 없다(열 권한 없음).
select throws_ok($$insert into public.document_pages (document_id, page_no, storage_path, mask_regions, mask_confirmed_at, mask_confirmed_by)
  values ('20000000-0000-0000-0000-0000000000a1', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg',
    '[{"x":10,"y":20,"w":100,"h":30,"kind":"rrn"}]'::jsonb, now(), '00000000-0000-0000-0000-00000000000b')$$,
  '42501', null, 'MASK-CONFIRM mask_confirmed_by는 사용자가 넣을 수 없음');

-- 1쪽: 확인함(클라이언트가 보낸 옛 시각은 서버 시각으로 덮임). 2쪽: 확인 안 함.
insert into public.document_pages (document_id, page_no, storage_path, mask_regions, mask_confirmed_at) values
  ('20000000-0000-0000-0000-0000000000a1', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg',
   '[{"x":10,"y":20,"w":100,"h":30,"kind":"rrn"}]'::jsonb, '2000-01-01T00:00:00Z'),
  ('20000000-0000-0000-0000-0000000000a1', 2, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.jpg',
   '[{"x":10,"y":20,"w":100,"h":30,"kind":"rrn"}]'::jsonb, null);
select is((select mask_confirmed_at = now() from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1' and page_no = 1),
  true, 'MASK-CONFIRM 확인 시각은 클라이언트 값이 아니라 서버 시각(now())');
select is((select mask_confirmed_by::text from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1' and page_no = 1),
  '00000000-0000-0000-0000-00000000000a', 'MASK-CONFIRM 확인한 사람 = 로그인한 업로더(auth.uid())');
select is((select mask_confirmed_by from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a1' and page_no = 2),
  null, 'MASK-CONFIRM 확인하지 않은 쪽은 확인한 사람도 비어 있음');

select throws_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a1', 2)$$,
  'P0001', null, 'MASK-CONFIRM 여러 쪽 중 한 쪽이라도 확인이 없으면 enqueue 거부');
select is((select status::text from public.documents where id = '20000000-0000-0000-0000-0000000000a1'), 'uploaded',
  'MASK-CONFIRM 거부되면 서류는 uploaded 그대로(작업 없음)');

-- 확인 기록은 나중에 사용자가 채우거나 바꿀 수 없다(update 권한 없음·TR-7).
select throws_ok($$update public.document_pages set mask_confirmed_at = now()
  where document_id = '20000000-0000-0000-0000-0000000000a1' and page_no = 2$$,
  '42501', null, 'MASK-CONFIRM 사용자는 올린 뒤 확인 기록을 바꿀 수 없음');

-- 가림 0개 + "번호 없음"만 확인하고 가림 위치 확인이 없으면 거부, 둘 다 있으면 통과.
insert into public.document_pages (document_id, page_no, storage_path, no_identifier_confirmed) values
  ('20000000-0000-0000-0000-0000000000a2', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a2/1.jpg', true);
select throws_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a2', 1)$$,
  'P0001', null, 'MASK-CONFIRM "번호 없음" 확인만으로는 enqueue 거부(가림 위치 확인 필요)');

reset role;
delete from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000a2';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into public.document_pages (document_id, page_no, storage_path, no_identifier_confirmed, mask_confirmed_at) values
  ('20000000-0000-0000-0000-0000000000a2', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a2/1.jpg', true, now());
select lives_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000a2', 1)$$,
  'MASK-CONFIRM 모든 쪽을 확인하면 enqueue');
reset role;
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000a2' and kind = 'mask_check'), 1,
  'MASK-CONFIRM 확인한 서류만 가림 확인 작업이 생김');

select * from finish();
rollback;
