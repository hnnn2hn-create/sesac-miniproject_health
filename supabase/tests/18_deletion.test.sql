-- S5-2 동의 철회·삭제 요청: 동의 철회 트리거(F-11-R1·R5), request_deletion(8.4, F-11-R3·R4), my_deletion_requests,
-- can_view_page 동의 검사, purge_snapshot 삭제 요청 프로필, ban_user 작업. AC-F11-1·3·5·6·8, NFR-03 계정 교차.
-- 계정: a 정보주체(동의 철회), b a·e의 가족(편집), c 무관, e 정보주체(프로필 삭제 요청),
--       u 계정 삭제 요청자(f·k 프로필 편집 + 링크 생성), f·k u가 편집하던 가족, g 관리 프로필의 유일한 관리자.
begin;
select plan(63);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'e@example.test'),
  ('00000000-0000-0000-0000-000000000001', 'u@example.test'),
  ('00000000-0000-0000-0000-00000000000f', 'f@example.test'),
  ('00000000-0000-0000-0000-000000000002', 'k@example.test'),
  ('00000000-0000-0000-0000-000000000003', 'g@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '가상본인', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '가상무관', '1980-01-01'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', '가상삭제', '1955-01-01'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', '가상탈퇴', '1985-01-01'),
  ('10000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000f', '가상아버지', '1952-01-01'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', '가상아이', '2015-01-01'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000003', '가상관리자', '1970-01-01'),
  ('10000000-0000-0000-0000-000000000004', null, '가상관리프로필', '1940-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', true, true, true, true, '00000000-0000-0000-0000-00000000000e'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000e'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', true, true, true, true, '00000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000f', true, true, true, true, '00000000-0000-0000-0000-00000000000f'),
  ('10000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-000000000001', true, true, true, false, '00000000-0000-0000-0000-00000000000f'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', true, true, true, true, '00000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', true, true, true, false, '00000000-0000-0000-0000-000000000002'),
  ('10000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000003', true, true, true, true, '00000000-0000-0000-0000-000000000003'),
  ('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000003', true, true, true, true, '00000000-0000-0000-0000-000000000003');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'overseas_transfer', 'v1'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000f', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'sensitive', 'v1');
-- 서류·쪽·기록(a, e, f). a에는 가림 확인이 끝난 서류의 대기 중 추출 1건.
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'extracting', true),
  ('20000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', 'prescription', 'model', 'confirmed', true),
  ('20000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-00000000000f', '00000000-0000-0000-0000-00000000000f', 'prescription', 'model', 'confirmed', true);
insert into public.document_pages (id, document_id, page_no, storage_path, masked_at) values
  ('30000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a1', 1, '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', now()),
  ('30000000-0000-0000-0000-0000000000e1', '20000000-0000-0000-0000-0000000000e1', 1, '10000000-0000-0000-0000-00000000000e/20000000-0000-0000-0000-0000000000e1/1.jpg', now()),
  ('30000000-0000-0000-0000-0000000000f1', '20000000-0000-0000-0000-0000000000f1', 1, '10000000-0000-0000-0000-00000000000f/20000000-0000-0000-0000-0000000000f1/1.jpg', now());
insert into storage.objects (bucket_id, name, owner) values
  ('documents', '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', '00000000-0000-0000-0000-00000000000a'),
  ('documents', '10000000-0000-0000-0000-00000000000e/20000000-0000-0000-0000-0000000000e1/1.jpg', '00000000-0000-0000-0000-00000000000e'),
  ('documents', '10000000-0000-0000-0000-00000000000f/20000000-0000-0000-0000-0000000000f1/1.jpg', '00000000-0000-0000-0000-00000000000f');
insert into public.extractions (id, document_id, provider, model_id, prompt_version, schema_version) values
  ('50000000-0000-0000-0000-0000000000a1', '20000000-0000-0000-0000-0000000000a1', 'anthropic', 'm', 'p', '1.3.0');
insert into public.records (id, profile_id, record_type, occurred_on, institution_name, title, user_confirmed, source_document_id) values
  ('40000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-00000000000e', 'prescription', '2026-01-05', '가상내과의원', '가상 처방', true, '20000000-0000-0000-0000-0000000000e1'),
  ('40000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-00000000000f', 'prescription', '2026-01-06', '가상정형외과', '가상 처방', true, '20000000-0000-0000-0000-0000000000f1');

create temp table t_tokens (name text primary key, link_id uuid, token text);
grant all on t_tokens to anon, authenticated;

select has_function('public', 'request_deletion', array['text', 'uuid'], '8.4 request_deletion(scope, profile_id)');
select col_is_null('public', 'jobs', 'user_id', 'jobs.user_id(ban_user 대상) null 허용');

-- ═══ 1. 동의 철회(F-11-R1·R5, AC-F11-1) ═══
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into t_tokens select 'a_link', link_id, token from public.create_share_link('10000000-0000-0000-0000-00000000000a');
insert into t_tokens select 'a_inv', invitation_id, token from public.create_invitation('10000000-0000-0000-0000-00000000000a', 'view');
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a1'),
  '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000a1/1.jpg', '철회 전: 본인은 쪽 경로를 받음(기준선)');

-- 편집 가족·무관 계정은 남의 동의를 철회할 수 없다(RLS: 0행)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
update public.consents set withdrawn_at = now() where profile_id = '10000000-0000-0000-0000-00000000000a';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
update public.consents set withdrawn_at = now() where profile_id = '10000000-0000-0000-0000-00000000000a';
reset role;
select is((select count(*)::int from public.consents where profile_id = '10000000-0000-0000-0000-00000000000a' and withdrawn_at is not null), 0,
  'F-11-R1 편집 가족·무관 계정의 철회는 0행(정보주체 본인만)');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$update public.consents set withdrawn_at = now() where type = 'sensitive' and profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  'F-11-R1 정보주체 본인이 sensitive 동의 철회');
update public.consents set withdrawn_at = null where type = 'sensitive';
select isnt((select withdrawn_at from public.consents where type = 'sensitive' and profile_id = '10000000-0000-0000-0000-00000000000a'), null,
  '8.5 철회를 되돌릴 수 없음(update 0행)');
select throws_like($$insert into public.documents (profile_id, uploaded_by, document_type, document_type_source)
  values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user')$$,
  'TR-5%', 'AC-F11-1 철회 뒤 본인의 새 서류 업로드 차단(TR-5)');
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a1'), null, 'F-11-R5 sensitive 철회 뒤 서명 URL 발급 중단(본인)');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_like($$insert into public.documents (profile_id, uploaded_by, document_type, document_type_source)
  values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', 'prescription', 'user')$$,
  'TR-5%', 'AC-F11-1 철회 뒤 편집 가족의 업로드도 차단');
select is(public.can_view_page('30000000-0000-0000-0000-0000000000a1'), null, 'F-11-R5 편집 가족도 서명 URL 없음');
reset role;

set local role service_role;
select is((select reason from public.precheck_extraction('50000000-0000-0000-0000-0000000000a1')), 'no_sensitive_consent',
  'AC-F11-1 철회 전에 대기하던 추출도 LLM 호출 직전 차단(신규 추출 호출 0건)');
reset role;

set local role anon;
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_tokens where name = 'a_link'))),
  'revoked', 'F-11-R5 sensitive 철회 즉시 공유 링크 무효');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select status from public.get_invitation((select token from t_tokens where name = 'a_inv'))), 'not_found',
  'F-11-R5 sensitive 철회 즉시 초대 토큰 무효');
reset role;

select is((select count(*)::int from public.audit_logs where action = 'consent.withdraw' and target = 'consent:sensitive'), 1,
  'AC-F11-5 동의 철회 audit_logs 1건(대상은 동의 종류만)');
select is((select count(*)::int from public.audit_logs where action = 'share_link.revoke_auto'
  and profile_ref = (select id from public.audit_subjects where subject_kind = 'profile' and subject_id = '10000000-0000-0000-0000-00000000000a')), 1,
  'F-11-R5 철회로 폐기한 링크마다 감사 1건');
select is((select count(*)::int from public.audit_logs
  where action = 'consent.withdraw' and actor_ref = '00000000-0000-0000-0000-00000000000a'), 0,
  '8.12 감사 actor_ref는 사용자 ID가 아닌 가명');

-- overseas_transfer 철회는 링크·토큰에 영향 없음(F-11-R5): e에 링크를 만들고 별도 동의를 철회해 본다
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$update public.consents set withdrawn_at = now() where type = 'overseas_transfer'$$, 'overseas_transfer 철회');
reset role;
select is((select count(*)::int from public.audit_logs where action = 'consent.withdraw'), 2, 'AC-F11-5 철회마다 감사 1건(2건)');

-- ═══ 2. 프로필 삭제 요청(F-11-R4, AC-F11-6) ═══
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
insert into t_tokens select 'e_link_b', link_id, token from public.create_share_link('10000000-0000-0000-0000-00000000000e');
insert into public.notification_prefs (profile_id, kind, enabled) values ('10000000-0000-0000-0000-00000000000e', 'dose', true);
select is((select count(*)::int from public.records where profile_id = '10000000-0000-0000-0000-00000000000e'), 1, '요청 전: 편집 가족 b는 e 기록 1행(기준선)');
select throws_ok($$select public.request_deletion('profile', '10000000-0000-0000-0000-00000000000e')$$,
  '42501', null, 'F-11-R4 편집 가족은 남의 프로필 삭제를 요청할 수 없음');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select public.request_deletion('profile', '10000000-0000-0000-0000-00000000000e')$$,
  '42501', null, 'NFR-03 무관 계정은 삭제를 요청할 수 없음');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select throws_ok($$update public.profiles set deletion_requested_at = now() where id = '10000000-0000-0000-0000-00000000000e'$$,
  '42501', null, '8.5 deletion_requested_at 직접 변경 금지(request_deletion만)');
select throws_ok($$select public.request_deletion('everything', null)$$, '22023', null, '범위는 account·profile만');
select lives_ok($$select public.request_deletion('profile', '10000000-0000-0000-0000-00000000000e')$$, 'F-11-R4 정보주체 본인의 프로필 삭제 요청');
select lives_ok($$select public.request_deletion('profile', '10000000-0000-0000-0000-00000000000e')$$, '같은 요청을 다시 해도 오류 없음(멱등)');
select is((select count(*)::int from public.my_deletion_requests()), 1, 'F-11-R4 진행 상태: 요청한 프로필 1건');
select is((select purge_due_on from public.my_deletion_requests()), private.today_kst() + 30, 'F-11-R4 물리 삭제 예정일 = 접수 + 30일(KST)');
select is((select count(*)::int from public.profiles where id = '10000000-0000-0000-0000-00000000000e'), 0, 'F-11-R4 본인에게도 즉시 노출 중단');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select count(*)::int from public.records where profile_id = '10000000-0000-0000-0000-00000000000e'), 0,
  'AC-F11-6 편집 권한이 있던 가족의 records 직접 조회 0행');
select is((select count(*)::int from public.documents where profile_id = '10000000-0000-0000-0000-00000000000e'), 0,
  'AC-F11-6 documents 직접 조회 0행');
select is(public.can_view_page('30000000-0000-0000-0000-0000000000e1'), null, 'AC-F11-6 서명 URL 발급 거부(can_view_page null)');
select is((select count(*)::int from storage.objects where bucket_id = 'documents'), 0, 'AC-F11-6 Storage 직접 조회 0행');
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000e')$$,
  '42501', null, 'F-11 금지 사항: 삭제 요청 뒤 공유 링크 발급 거부');
select is((select count(*)::int from public.my_deletion_requests()), 0, 'NFR-03 편집 가족에게는 삭제 진행 상태가 보이지 않음');
reset role;
set local role anon;
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_tokens where name = 'e_link_b'))),
  'revoked', 'AC-F11-6 그 프로필의 공유 링크 즉시 차단');
reset role;
select is((select count(*)::int from public.share_links where profile_id = '10000000-0000-0000-0000-00000000000e' and card_snapshot is not null), 0,
  'F-04-R10 삭제 요청 프로필의 스냅샷 즉시 파기');
select is((select count(*)::int from public.notification_prefs where profile_id = '10000000-0000-0000-0000-00000000000e' and enabled), 0,
  'S4-5 이월: 삭제 요청 프로필의 알림 설정 끔');
select is((select count(*)::int from public.audit_logs where action = 'deletion.request' and target = 'scope:profile'), 1,
  'AC-F11-5 삭제 요청 audit_logs 1건(다시 요청해도 1건)');

-- ═══ 3. 계정 삭제 요청(F-11-R3, AC-F11-3·8) ═══
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
insert into t_tokens select 'u_f', link_id, token from public.create_share_link('10000000-0000-0000-0000-00000000000f');
insert into t_tokens select 'u_k', link_id, token from public.create_share_link('10000000-0000-0000-0000-000000000002');
insert into t_tokens select 'u_u', link_id, token from public.create_share_link('10000000-0000-0000-0000-000000000001');
insert into public.push_subscriptions (endpoint, p256dh, auth) values ('https://fcm.googleapis.com/fcm/send/u', 'ku', 'au');
insert into public.notification_prefs (profile_id, kind, enabled) values ('10000000-0000-0000-0000-00000000000f', 'missed_dose', true);
select is((select count(*)::int from public.profiles), 3, '요청 전: u는 본인·아버지·아이 프로필 3개를 봄(기준선)');
select lives_ok($$select public.request_deletion('account')$$, 'F-11-R3 계정 삭제 요청');
select lives_ok($$select public.request_deletion('account')$$, '계정 삭제 요청을 다시 해도 오류 없음(멱등)');
-- AC-F11-3: 바로 접근하면 0행, 서명 URL 차단
select is((select count(*)::int from public.profiles), 0, 'AC-F11-3 요청 직후 그 사용자의 프로필 조회 0행');
select is((select count(*)::int from public.records), 0, 'AC-F11-3 요청 직후 records 조회 0행(아버지 기록 포함)');
select is(public.can_view_page('30000000-0000-0000-0000-0000000000f1'), null, 'AC-F11-3 서명 URL 발급 차단');
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000f')$$,
  '42501', null, 'AC-F11-3 새 공유 링크 발급 거부');
reset role;

-- AC-F11-8: 두 프로필 권한 즉시 revoke, 링크 모두 폐기, ban_user 작업
select is((select count(*)::int from public.profile_access
  where user_id = '00000000-0000-0000-0000-000000000001' and revoked_at is null), 0,
  'AC-F11-8 아버지·아이 프로필(과 본인)의 profile_access 즉시 revoke');
select is((select count(*)::int from public.share_links
  where created_by = '00000000-0000-0000-0000-000000000001' and revoked_at is null), 0,
  'AC-F11-8 그 사용자가 만든 공유 링크 모두 폐기');
set local role anon;
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_tokens where name = 'u_k'))),
  'revoked', 'AC-F11-8 아이 프로필 링크 열람 차단');
reset role;
select is((select count(*)::int from public.jobs where kind = 'ban_user' and user_id = '00000000-0000-0000-0000-000000000001' and status = 'queued'), 1,
  'F-11-R3 ③ ban_user 작업 1건(다시 요청해도 1건)');
select is((select count(*)::int from public.push_subscriptions where user_id = '00000000-0000-0000-0000-000000000001'), 0,
  '8.12 계정 삭제 요청 때 웹 푸시 구독 삭제');
select is((select count(*)::int from public.notification_prefs where recipient_user_id = '00000000-0000-0000-0000-000000000001' and enabled), 0,
  'F-15-R5 계정 삭제 요청자의 알림 설정 끔');

-- 아버지 f는 자기 프로필을 그대로 본다(남의 계정 삭제가 가족 기록을 지우지 않음)
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000f', true);
select is((select count(*)::int from public.records where profile_id = '10000000-0000-0000-0000-00000000000f'), 1,
  '8.12 아버지의 기록은 남음(아버지 본인 조회 1행)');
reset role;

-- 워커(service_role)가 ban_user를 집으면 대상 사용자 ID가 함께 온다. 사용자는 작업을 볼 수 없다.
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
select throws_ok($$select * from public.claim_jobs(1, array['ban_user']::public.job_kind[])$$, '42501', null, 'ban_user 작업은 워커만 집음');
select is((select login_blocked from public.my_deletion_requests()), false, 'F-11-R4 진행 상태: 로그인 차단 전');
reset role;
set local role service_role;
create temp table t_claimed as select * from public.claim_jobs(5, array['ban_user']::public.job_kind[]);
select is((select user_id from t_claimed), '00000000-0000-0000-0000-000000000001'::uuid, 'F-11-R3 워커가 ban_user 작업의 대상 사용자를 받음');
select lives_ok($$select public.complete_job((select id from t_claimed))$$, '워커가 차단 뒤 작업 완료');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
select is((select login_blocked from public.my_deletion_requests()), true, 'F-11-R4 진행 상태: 로그인 차단 끝남');
reset role;

select ok((select count(*) from public.audit_logs where action = 'deletion.request' and target = 'scope:account') = 1
  and (select count(*) from public.audit_logs where action = 'profile_access.revoke') >= 2,
  'AC-F11-5 계정 삭제 요청·권한 회수 감사 기록');

-- ═══ 4. TR-1: 관리 프로필의 유일한 관리자는 계정 삭제 전에 이전·삭제가 먼저 ═══
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', true);
select throws_like($$select public.request_deletion('account')$$, 'TR-1%', 'F-11-R3 마지막 관리자인 관리 프로필이 있으면 계정 삭제 거부(TR-1)');
reset role;
select is((select deletion_requested_at from public.profiles where id = '10000000-0000-0000-0000-000000000003'), null,
  'TR-1 거부 때 본인 프로필 접수도 되돌림');

-- ═══ 5. 로그인하지 않은 호출·익명 ═══
set local role authenticated;
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$select public.request_deletion('account')$$, '42501', null, '로그인하지 않은 삭제 요청 거부');
reset role;
set local role anon;
select throws_ok($$select public.request_deletion('account')$$, '42501', null, '익명(anon)은 request_deletion 실행 권한 없음');
reset role;

-- ═══ 6. 스냅샷 파기 작업(purge_snapshot)도 삭제 요청 프로필을 지운다 ═══
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
insert into t_tokens select 'c_link', link_id, token from public.create_share_link('10000000-0000-0000-0000-00000000000c');
reset role;
update public.profiles set deletion_requested_at = now() where id = '10000000-0000-0000-0000-00000000000c';
select is(private.purge_snapshot(), 1, 'F-04-R10 purge_snapshot이 삭제 요청 프로필 스냅샷을 기한과 상관없이 파기');

select * from finish();
rollback;
