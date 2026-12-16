-- S5-1 신고와 즉시 숨김: report_issue(8.4)·issue_reports RLS(8.5)·숨김 페이지 서명 URL 미발급(AC-F13-1 0a 범위)·
-- 값 없는 신고와 감사(AC-F13-2). NFR-03 계정 교차.
-- 계정: a 본인(is_manager), m a의 가족(is_manager), b a의 가족(편집), d a의 가족(보기만), c 무관.
begin;
select plan(27);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'm@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1980-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000e', true, true, false, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'sensitive', 'v1');
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'confirmed', true);
insert into public.document_pages (id, document_id, page_no, storage_path, masked_at) values
  ('30000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a1', 1,
   '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', now()),
  ('30000000-0000-0000-0000-0000000000a2', '20000000-0000-0000-0000-0000000000a1', 2,
   '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.jpg', now());
insert into storage.objects (bucket_id, name, owner) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', '00000000-0000-0000-0000-00000000000a'),
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.jpg', '00000000-0000-0000-0000-00000000000a');

-- ── AC-F13-2: 신고 표에는 유형·document_id·page_no·신고자·시각만(자유 텍스트·값 열 없음) ──
select columns_are('public', 'issue_reports',
  array['id', 'document_id', 'page_no', 'kind', 'reported_by', 'created_at', 'resolved_at'],
  'AC-F13-2 issue_reports 열은 유형·서류·쪽·신고자·시각뿐(식별자·건강정보 값 필드 0)');
select enum_has_labels('public', 'issue_kind', array['masking_miss', 'extraction_error'], 'F-13-R1 신고 유형 2가지');

set local role authenticated;

-- 신고 전에는 보기 전용 가족도 1쪽 경로를 받는다(기준선).
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a1'),
  '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', '신고 전: 보기 가족은 1쪽 경로를 받음');

-- ── 무관 계정: 신고 불가, 신고도 못 봄 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select public.report_issue('20000000-0000-0000-0000-0000000000a1', 1, 'masking_miss')$$,
  '42501', null, 'NFR-03 무관 계정은 다른 프로필 페이지를 신고할 수 없음(숨김도 안 됨)');

-- 로그인하지 않은 호출
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$select public.report_issue('20000000-0000-0000-0000-0000000000a1', 1, 'masking_miss')$$,
  '42501', null, '로그인하지 않은 호출은 신고 불가');

-- ── 보기 전용 가족 d의 masking_miss 신고: 즉시 숨김(F-13-R2) ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select throws_ok($$insert into public.issue_reports (document_id, page_no, kind, reported_by)
  values ('20000000-0000-0000-0000-0000000000a1', 1, 'masking_miss', '00000000-0000-0000-0000-00000000000d')$$,
  '42501', null, '8.5 issue_reports 직접 insert 불가(report_issue만)');
select throws_ok($$select public.report_issue('20000000-0000-0000-0000-0000000000a1', 9, 'masking_miss')$$,
  '42501', null, '없는 쪽은 신고 불가');
select lives_ok($$select public.report_issue('20000000-0000-0000-0000-0000000000a1', 1, 'masking_miss')$$,
  'F-13-R2 보기 전용 가족도 masking_miss 신고 가능');
select isnt((select hidden_at from public.document_pages where id = '30000000-0000-0000-0000-0000000000a1'), null,
  'F-13-R2 같은 트랜잭션에서 hidden_at 설정');

-- ── AC-F13-1(0a): 숨긴 페이지는 is_manager 포함 누구에게도 서명 URL(can_view_page) 미발급 ──
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a1'), null, 'AC-F13-1 보기 가족(신고자): 숨긴 페이지 경로 없음');
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a2'),
  '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/2.jpg', 'AC-F13-1 신고하지 않은 2쪽은 그대로 보임');
select is((select count(*)::int from storage.objects where bucket_id = 'documents'), 0,
  'AC-F13-1 클라이언트 SDK 직접 조회: 사용자 select 정책 없음(0행)');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a1'), null, 'AC-F13-1 편집 가족(is_manager 아님): 경로 없음');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a1'), null, 'AC-F13-1 가족 is_manager도 0a에서는 경로 없음');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a1'), null, 'AC-F13-1 정보주체 본인(is_manager)도 0a에서는 경로 없음');
select throws_ok($$update public.document_pages set hidden_at = null where id = '30000000-0000-0000-0000-0000000000a1'$$,
  '42501', null, 'AC-F13-1 본인도 숨김을 직접 풀 수 없음(재가리기는 Stage 1)');

-- ── 신고 열람 RLS ──
select is((select count(*)::int from public.issue_reports), 1, '본인은 자기 프로필 서류의 신고 1건을 봄');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.issue_reports), 0, 'NFR-03 무관 계정은 신고를 못 봄');
select throws_ok($$update public.issue_reports set resolved_at = now()$$, '42501', null, '8.5 issue_reports update 금지');
select throws_ok($$delete from public.issue_reports$$, '42501', null, '8.5 issue_reports delete 금지');

-- ── extraction_error는 숨기지 않는다 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select lives_ok($$select public.report_issue('20000000-0000-0000-0000-0000000000a1', 2, 'extraction_error')$$,
  'F-13-R1 편집 가족의 extraction_error 신고');
select is((select hidden_at from public.document_pages where id = '30000000-0000-0000-0000-0000000000a2'), null,
  'extraction_error는 페이지를 숨기지 않음');

reset role;

-- ── AC-F13-2: masking_miss 신고 1건 → issue_reports·audit_logs 각 1건, 값 없음 ──
select is((select count(*)::int from public.issue_reports where kind = 'masking_miss'), 1, 'AC-F13-2 masking_miss 신고 issue_reports 1건');
select is((select reported_by from public.issue_reports where kind = 'masking_miss'), '00000000-0000-0000-0000-00000000000d'::uuid,
  'F-13-R3 신고자 = 현재 사용자');
select is(
  (select count(*)::int from public.audit_logs a join public.issue_reports r on a.target = 'issue_report:' || r.id
   where a.action = 'issue_reported' and r.kind = 'masking_miss'),
  1, 'AC-F13-2 그 신고의 audit_logs 1건(대상은 신고 ID만)');
select is((select count(*)::int from public.audit_logs where action = 'issue_reported' and target !~ '^issue_report:[0-9a-f-]{36}$'), 0,
  'AC-F13-2 감사 대상에 ID 외 값 0건');
select is((select count(*)::int from public.ops_alerts where kind = 'issue_reported'), 2, 'F-13-R3 운영자 경보는 건수·서류 ID만(신고 2건)');

select * from finish();
rollback;
