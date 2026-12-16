-- S4-4 가족 초대·권한: invitations·consent_requests RLS 계정 교차(NFR-03), create/get/accept_invitation(F-07-R1·R2, AC-F07-1),
-- 정보주체 동의 요청(F-07-R9, AC-F07-15), 보기 전용 수정 0행(AC-F07-5), 편집자 profiles 변경 거부(AC-F07-7),
-- TR-2 권한 철회·편집 해제 시 링크 폐기(AC-F07-3), 마지막 관리자 보호(AC-F07-4), S3-2 이월(편집 잃은 생성자의 링크 조회·해제),
-- S4-2 검토(편집 잃은 사람의 체크 취소).
-- 계정: a 정보주체 본인(관리자), b a의 가족(편집), d a의 가족(보기만), c 무관(자기 프로필 c), e 초대받는 사람(자기 프로필 e).
begin;
select plan(68);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'e@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '가상아버지', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '가상무관', '1980-01-01'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', '가상며느리', '1986-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c'),
  ('10000000-0000-0000-0000-00000000000e', '00000000-0000-0000-0000-00000000000e', true, true, true, true, '00000000-0000-0000-0000-00000000000e');

create temp table t_inv (name text primary key, invitation_id uuid, token text, expires_at timestamptz);
create temp table t_links (name text primary key, link_id uuid, token text);
grant all on t_inv, t_links to authenticated;

select ok((select relrowsecurity from pg_class where oid = 'public.invitations'::regclass), 'invitations RLS 켜짐');
select ok((select relrowsecurity from pg_class where oid = 'public.consent_requests'::regclass), 'consent_requests RLS 켜짐');

-- ── 초대 만들기(F-07-R1·R2): 관리자만 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select * from public.create_invitation('10000000-0000-0000-0000-00000000000a', 'view')$$, '42501', null,
  'F-07-R1 편집 가족(관리자 아님)의 초대 만들기 거부');
select throws_ok($$insert into public.invitations (token_hash, profile_id, kind, preset) values (repeat('a', 64), '10000000-0000-0000-0000-00000000000a', 'access', 'view')$$,
  '42501', null, 'NFR-03 편집 가족의 invitations 직접 insert 거부');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select * from public.create_invitation('10000000-0000-0000-0000-00000000000a', 'view')$$, '42501', null,
  'NFR-03 무관 계정의 초대 만들기 거부');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into t_inv select 'edit', * from public.create_invitation('10000000-0000-0000-0000-00000000000a', 'view_edit');
insert into t_inv select 'view', * from public.create_invitation('10000000-0000-0000-0000-00000000000a', 'view');
select throws_ok($$insert into public.invitations (token_hash, profile_id, kind, preset) values (repeat('b', 64), '10000000-0000-0000-0000-00000000000a', 'request', 'view')$$,
  null, null, '0a는 kind = access만(request 직접 insert 거부)');
reset role;

select is((select count(*)::int from public.invitations), 2, '관리자 a의 초대 2건');
select is((select expires_at - created_at from public.invitations where id = (select invitation_id from t_inv where name = 'edit')),
  interval '72 hours', 'F-07-R1 초대는 72시간 뒤 만료');
select is((select token_hash from public.invitations where id = (select invitation_id from t_inv where name = 'edit')),
  private.sha256_hex((select token from t_inv where name = 'edit')), 'F-07-R1 토큰은 해시로만 저장');
select is((select count(*)::int from public.invitations i, t_inv t where i.token_hash = t.token), 0, '토큰 원문은 어디에도 저장하지 않음');
select is((select count(*)::int from public.audit_logs where action = 'invitation.create'), 2, '초대 만들기 감사 2건');

-- ── invitations RLS 3계정 교차 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is((select count(*)::int from public.invitations), 2, 'NFR-03 관리자 a: 자기 프로필 초대 보임');
select throws_ok($$select token_hash from public.invitations$$, '42501', null, 'token_hash 열은 읽을 수 없음');
select throws_ok($$update public.invitations set accepted_at = now()$$, '42501', null, '초대 직접 update 거부(수락은 함수만)');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select count(*)::int from public.invitations), 0, 'NFR-03 편집 가족 b: 초대 안 보임');
select is_empty($$delete from public.invitations returning id$$, 'NFR-03 편집 가족 b: 초대 삭제 0행');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.invitations), 0, 'NFR-03 무관 c: 초대 안 보임');

-- ── SCR-18 조회와 수락 ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select is((select status from public.get_invitation((select token from t_inv where name = 'edit'))), 'ok', 'SCR-18 유효한 초대 상태 ok');
select is((select inviter_name from public.get_invitation((select token from t_inv where name = 'edit'))), '가상아버지',
  'F-07-R1 수락 화면에 초대한 사람 이름');
select is((select preset::text from public.get_invitation((select token from t_inv where name = 'edit'))), 'view_edit', 'SCR-18 프리셋 표시');
select is((select subject_has_sensitive from public.get_invitation((select token from t_inv where name = 'edit'))), false,
  'F-07-R9 정보주체 sensitive 동의 상태(없음)');
select is((select status from public.get_invitation('없는토큰')), 'not_found', '없는 토큰은 not_found');
select throws_ok($$select public.accept_invitation('없는토큰')$$, 'P0002', null, '없는 토큰 수락 거부');

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok($$select public.accept_invitation((select token from t_inv where name = 'edit'))$$, '22023', null,
  '정보주체 본인은 자기 프로필 초대를 수락할 수 없음');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select public.accept_invitation((select token from t_inv where name = 'edit'))$$, '23505', null,
  '이미 가족인 사람의 수락 거부');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select is(public.accept_invitation((select token from t_inv where name = 'edit')), '10000000-0000-0000-0000-00000000000a'::uuid,
  'F-07-R1 초대 수락');
select set_eq('select id from public.profiles',
  array['10000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000e']::uuid[], 'F-07-R2 수락 뒤 아버지 프로필이 보임');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select public.accept_invitation((select token from t_inv where name = 'edit'))$$, '22023', null,
  'F-07-R1 초대는 1회만 수락(두 번째 거부)');
select is((select status from public.get_invitation((select token from t_inv where name = 'edit'))), 'accepted', '수락한 초대는 accepted');
reset role;

select ok((select can_view and can_edit and not is_manager from public.profile_access
  where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000e'),
  'F-07-R2 보기+편집 프리셋 = can_view·can_edit, 관리자 아님');
select isnt((select accepted_at from public.invitations where id = (select invitation_id from t_inv where name = 'edit')), null, 'accepted_at 설정');

-- ── AC-F07-1: 72시간 지난 초대 ──
insert into public.invitations (token_hash, profile_id, kind, preset, created_by, created_at, expires_at)
values (private.sha256_hex('만료토큰'), '10000000-0000-0000-0000-00000000000a', 'access', 'view_edit', '00000000-0000-0000-0000-00000000000a',
  now() - interval '73 hours', now() - interval '1 hour');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select status from public.get_invitation('만료토큰')), 'expired', 'AC-F07-1 만료 초대는 expired로 보임');
select throws_ok($$select public.accept_invitation('만료토큰')$$, '22023', null, 'AC-F07-1 72시간 지난 초대 수락 거부');
reset role;
select is((select count(*)::int from public.profile_access where user_id = '00000000-0000-0000-0000-00000000000c'
  and profile_id = '10000000-0000-0000-0000-00000000000a'), 0, 'AC-F07-1 profile_access는 생기지 않음');

-- ── AC-F07-7: 편집자의 profiles 변경 거부, 동의 없는 업로드 거부 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$update public.profiles set account_user_id = '00000000-0000-0000-0000-00000000000b' where id = '10000000-0000-0000-0000-00000000000a'$$,
  '42501', null, 'AC-F07-7 편집자가 account_user_id를 자기 ID로 바꾸기 거부');
select throws_ok($$update public.profiles set birth_date = '1960-01-01' where id = '10000000-0000-0000-0000-00000000000a'$$,
  '42501', null, 'AC-F07-7 편집자가 birth_date 바꾸기 거부');
select throws_ok($$insert into public.documents (profile_id, document_type) values ('10000000-0000-0000-0000-00000000000a', 'prescription')$$,
  'P0001', null, 'AC-F07-7 아버지 동의 없는 업로드는 계속 거부(TR-5)');

-- ── F-07-R9 동의 요청(consent_requests) ──
select lives_ok($$insert into public.consent_requests (profile_id, types) values ('10000000-0000-0000-0000-00000000000a', array['sensitive', 'overseas_transfer']::public.consent_type[])$$,
  'F-07-R9 편집자 b가 정보주체에게 동의 요청');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select throws_ok($$insert into public.consent_requests (profile_id, types) values ('10000000-0000-0000-0000-00000000000a', array['sensitive']::public.consent_type[])$$,
  '42501', null, 'NFR-03 보기 전용 d의 동의 요청 거부');
select is((select count(*)::int from public.consent_requests), 0, 'NFR-03 보기 전용 d: 남의 요청 안 보임');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$insert into public.consent_requests (profile_id, types) values ('10000000-0000-0000-0000-00000000000a', array['sensitive']::public.consent_type[])$$,
  '42501', null, 'NFR-03 무관 c의 동의 요청 거부');
select is((select count(*)::int from public.consent_requests), 0, 'NFR-03 무관 c: 요청 안 보임');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select count(*)::int from public.consent_requests), 1, 'NFR-03 요청자 b: 자기 요청 보임');
select throws_ok($$select public.resolve_consent_request((select id from public.consent_requests), true, true)$$, '42501', null,
  'F-07-R9 요청자는 처리할 수 없음(정보주체 본인만)');
select throws_ok($$update public.consent_requests set resolved_at = now(), result = 'granted'$$, '42501', null, '동의 요청 직접 update 거부');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is((select count(*)::int from public.consent_requests), 1, 'NFR-03 정보주체 a: 요청 보임');
select throws_ok($$select public.resolve_consent_request((select id from public.consent_requests), false, true)$$, '22023', null,
  'AC-F07-15 sensitive 없이 수락 거부');
select is(public.resolve_consent_request((select id from public.consent_requests), true, true)::text, 'granted', 'AC-F07-15 정보주체가 두 항목 동의');
select throws_ok($$select public.resolve_consent_request((select id from public.consent_requests), true, true)$$, '22023', null, '처리한 요청은 다시 처리 불가');
reset role;
select is((select array_agg(distinct granted_by_user_id) from public.consents where profile_id = '10000000-0000-0000-0000-00000000000a'),
  array['00000000-0000-0000-0000-00000000000a']::uuid[], 'AC-F07-15 consents의 granted_by_user_id = 아버지');
select ok(private.has_subject_consent('10000000-0000-0000-0000-00000000000a', 'sensitive')
  and private.has_subject_consent('10000000-0000-0000-0000-00000000000a', 'overseas_transfer'), 'AC-F07-15 정보주체 동의 2종 유효');

-- ── AC-F07-5: 보기 전용 사용자의 기록 수정 0행 ──
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'confirmed', true);
insert into public.records (id, profile_id, record_type, occurred_on, institution_name, title, user_confirmed, source_document_id) values
  ('40000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', 'prescription', '2026-12-01', '가상내과의원', '가상 처방', true, '20000000-0000-0000-0000-0000000000a1');
insert into public.medications (id, profile_id, source_record_ids, drug_name_raw, instructions_raw, is_prn, course_start, expected_end_date, status) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약', '필요 시', true, private.today_kst(), private.today_kst() + 5, 'active');
insert into public.medication_logs (id, profile_id, medication_id, checked_by) values
  ('60000000-0000-0000-0000-0000000000b1', '10000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b'),
  ('60000000-0000-0000-0000-0000000000e1', '10000000-0000-0000-0000-00000000000a', '50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000e');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select is_empty($$update public.records set title = '바꿈' where id = '40000000-0000-0000-0000-0000000000a1' returning id$$,
  'AC-F07-5 보기 프리셋 사용자의 기록 수정은 RLS로 0행');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select isnt_empty($$update public.medication_logs set canceled_at = now() where id = '60000000-0000-0000-0000-0000000000b1' returning id$$,
  '편집 가족은 자기 체크를 30분 안에 취소');

-- ── AC-F07-3: 링크 2개 만든 b의 권한 철회 ──
insert into t_links select 'b1', * from public.create_share_link('10000000-0000-0000-0000-00000000000a');
insert into t_links select 'b2', * from public.create_share_link('10000000-0000-0000-0000-00000000000a', 6, '123456');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
insert into t_links select 'e1', * from public.create_share_link('10000000-0000-0000-0000-00000000000a');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into t_links select 'a1', * from public.create_share_link('10000000-0000-0000-0000-00000000000a');
select isnt_empty($$update public.profile_access set revoked_at = now() where user_id = '00000000-0000-0000-0000-00000000000b' and profile_id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  'F-07-R4 관리자가 b의 권한 철회');
reset role;
select is((select count(*)::int from public.share_links where id in (select link_id from t_links where name in ('b1', 'b2')) and revoked_at is not null), 2,
  'AC-F07-3 두 링크의 revoked_at 설정');
select is((select count(*)::int from public.audit_logs where action = 'share_link.revoke_auto'), 2, 'AC-F07-3 audit_logs 2건');
select is((select count(*)::int from public.share_links where id in (select link_id from t_links where name in ('e1', 'a1')) and revoked_at is null), 2,
  'TR-2 다른 사람이 만든 링크는 그대로');
select is((select count(*)::int from public.audit_logs where action = 'profile_access.revoke'), 1, '권한 철회 감사 1건');

-- S3-2 이월: 권한을 잃은 생성자 b는 자기 링크를 보지도, 잠금을 풀지도 못한다
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select count(*)::int from public.share_links), 0, 'S3-2 이월: 권한을 잃은 생성자는 자기 링크가 안 보임');
select throws_ok($$select public.unlock_share_link((select link_id from t_links where name = 'b2'))$$, '42501', null,
  'S3-2 이월: 권한을 잃은 생성자는 잠금 해제 불가');

-- ── 편집 해제(보기+편집 → 보기)도 TR-2, 그리고 취소 거부(S4-2 검토) ──
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select isnt_empty($$update public.profile_access set can_edit = false where user_id = '00000000-0000-0000-0000-00000000000e' and profile_id = '10000000-0000-0000-0000-00000000000a' returning id$$,
  'F-07-R2 관리자가 e를 "보기"로 낮춤');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select is((select count(*)::int from public.share_links), 0, 'TR-2 편집을 잃은 생성자 e의 링크도 안 보임');
select is_empty($$update public.medication_logs set canceled_at = now() where id = '60000000-0000-0000-0000-0000000000e1' returning id$$,
  'S4-2 검토: "보기"로 낮춰진 사람은 30분 안의 자기 체크도 취소 0행');
reset role;
select isnt((select revoked_at from public.share_links where id = (select link_id from t_links where name = 'e1')), null,
  'TR-2 can_edit 해제 때도 그 사람이 만든 링크 폐기');

-- ── AC-F07-4: 마지막 관리자 제거 거부 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok($$update public.profile_access set revoked_at = now() where user_id = '00000000-0000-0000-0000-00000000000a' and profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  'P0001', null, 'AC-F07-4 관리자가 1명인 프로필에서 그 관리자 철회 거부');
select throws_ok($$delete from public.profile_access where user_id = '00000000-0000-0000-0000-00000000000a' and profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  'P0001', null, 'AC-F07-4 그 관리자 행 삭제 거부');

-- 다시 초대하면 철회된 행을 살린다(보기 프리셋)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is(public.accept_invitation((select token from t_inv where name = 'view')), '10000000-0000-0000-0000-00000000000a'::uuid,
  '철회된 사람도 새 초대로 다시 수락');
reset role;
select ok((select can_view and not can_edit and revoked_at is null from public.profile_access
  where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b'),
  'F-07-R2 보기 프리셋 = can_view만');

select * from finish();
rollback;
