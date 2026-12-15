-- S3-2 공유 링크: share_links RLS 계정 교차(NFR-03), 직접 쓰기 거부(AC-F04-12), TR-3, create/resolve/revoke/unlock_share_link,
-- 생성 권한(AC-F04-8), 기본 24시간(AC-F04-18), 차단(AC-F04-3), PIN 잠금(AC-F04-4·13), 폐기·해제 권한(AC-F04-14), 스냅샷 파기(AC-F04-20).
-- 계정: a 정보주체 본인(관리자), b a의 가족(편집, 관리자 아님), d a의 가족(보기만), c 무관(자기 프로필 c), 그리고 익명(anon).
begin;
select plan(71);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '가상본인', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '가상무관', '1980-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1');
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'confirmed', true);
insert into public.records (id, profile_id, record_type, occurred_on, institution_name, title, user_confirmed, source_document_id) values
  ('40000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', 'prescription', '2026-01-05', '가상내과의원', '가상 처방', true, '20000000-0000-0000-0000-0000000000a1');

-- 함수 결과(링크 ID·토큰)를 시험 동안 담아 둔다
create temp table t_links (name text primary key, link_id uuid, token text);
grant all on t_links to anon, authenticated;

select ok((select relrowsecurity from pg_class where oid = 'public.share_links'::regclass), 'share_links RLS 켜짐');

-- ── AC-F04-8: 보기 전용·무관 계정은 생성 거부, insert 0행 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000a')$$, '42501', null, 'AC-F04-8 보기 전용 가족의 링크 생성 거부');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000a')$$, '42501', null, '무관 계정의 a 링크 생성 거부');
reset role;
select is((select count(*)::int from public.share_links), 0, 'AC-F04-8 share_links insert 0행');

-- ── 입력 검사(F-04-R6·R14·R16) ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000a', 48)$$, '22023', null, 'F-04-R14 유효기간은 1·6·24시간만(48 거부)');
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000a', 24, '12345')$$, '22023', null, 'F-04-R6 PIN은 숫자 6자리(5자리 거부)');
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000a', 24, '12345a')$$, '22023', null, 'F-04-R6 PIN은 숫자만');
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000a', 24, null, 'IM')$$, '22023', null, 'F-04-R16 focus_department는 0a에서 null만');

-- ── 생성: 편집 가족 b(기본 24시간), PIN 링크, 본인 a의 링크 ──
insert into t_links select 'b24', * from public.create_share_link('10000000-0000-0000-0000-00000000000a');
insert into t_links select 'pin', * from public.create_share_link('10000000-0000-0000-0000-00000000000a', 6, '123456');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into t_links select 'a1', * from public.create_share_link('10000000-0000-0000-0000-00000000000a', 1);
reset role;

select is((select expires_at - created_at from public.share_links where id = (select link_id from t_links where name = 'b24')),
  interval '24 hours', 'AC-F04-18 기간을 고르지 않으면 expires_at = 생성 시각 + 24시간');
select is((select expires_at - created_at from public.share_links where id = (select link_id from t_links where name = 'a1')),
  interval '1 hour', '1시간 링크');
select ok((select length(token) >= 43 and token ~ '^[A-Za-z0-9_-]+$' from t_links where name = 'b24'), 'F-04-R5 토큰은 base64url 43자 이상(244비트)');
select is((select token_hash from public.share_links where id = (select link_id from t_links where name = 'b24')),
  (select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'b24'), 'F-04-R5 DB에는 토큰의 SHA-256 해시만 저장');
select is((select count(*)::int from public.share_links l, t_links t where position(t.token in l::text) > 0), 0, 'F-04-R5 토큰 원문은 share_links 어느 열에도 없음');
select ok((select pin_hash ~ '^[0-9a-f]{32}\$[0-9a-f]{64}$' and position('123456' in pin_hash) = 0 from public.share_links where id = (select link_id from t_links where name = 'pin')),
  'PIN은 소금+해시로만 저장');
select is((select created_by from public.share_links where id = (select link_id from t_links where name = 'b24')), '00000000-0000-0000-0000-00000000000b'::uuid, '생성자는 현재 사용자');
select is((select card_snapshot ->> 'card_schema_version' from public.share_links where id = (select link_id from t_links where name = 'b24')), '1.0.0', '스냅샷에 카드 스키마 버전');
select is((select card_snapshot #>> '{blocks,b,items,0,title}' from public.share_links where id = (select link_id from t_links where name = 'b24')), '가상 처방', '스냅샷은 생성 때 함수 안에서 집계(F-04-R14)');
select is((select count(*)::int from public.audit_logs where action = 'share_link.create'), 3, '링크 생성마다 감사 1건');

-- ── AC-F04-12: 클라이언트 직접 쓰기 거부, 비밀 열 읽기 거부 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$insert into public.share_links (token_hash, profile_id, created_by, card_snapshot, expires_at)
  values (repeat('0', 64), '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '{"fake": true}', now() + interval '1 hour')$$,
  '42501', null, 'AC-F04-12 임의 card_snapshot 직접 insert 거부');
select throws_ok($$update public.share_links set expires_at = expires_at + interval '1 day'$$, '42501', null, 'AC-F04-12 expires_at 직접 update 거부');
select throws_ok($$update public.share_links set pin_fail_count = 0$$, '42501', null, 'AC-F04-12 pin_fail_count 직접 update 거부');
select throws_ok($$delete from public.share_links$$, '42501', null, 'share_links 직접 delete 거부');
select throws_ok($$select token_hash from public.share_links$$, '42501', null, 'token_hash 열은 읽을 수 없음');
select throws_ok($$select card_snapshot from public.share_links$$, '42501', null, 'card_snapshot 열은 읽을 수 없음(열람은 resolve_share_link만)');
reset role;
select is((select count(*)::int from public.share_links), 3, 'AC-F04-12 변경 0행(3행 그대로)');

-- ── TR-3: 스냅샷은 파기(null)만, 토큰·프로필·만료는 못 바꿈 ──
select throws_like($$update public.share_links set card_snapshot = '{"x": 1}' where id = (select link_id from t_links where name = 'a1')$$, '%TR-3%', 'TR-3 스냅샷을 다른 값으로 고치기 거부');
select throws_like($$update public.share_links set token_hash = repeat('1', 64) where id = (select link_id from t_links where name = 'a1')$$, '%TR-3%', 'TR-3 token_hash 변경 거부');
select throws_like($$update public.share_links set profile_id = '10000000-0000-0000-0000-00000000000c' where id = (select link_id from t_links where name = 'a1')$$, '%TR-3%', 'TR-3 profile_id 변경 거부');
select throws_like($$update public.share_links set expires_at = expires_at + interval '1 hour' where id = (select link_id from t_links where name = 'a1')$$, '%TR-3%', 'F-04-R14 만료 연장 거부');

-- ── RLS select 교차: 생성자·정보주체 본인·관리자만 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select count(*)::int from public.share_links), 2, '편집 가족 b는 자기가 만든 링크 2건만 봄');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is((select count(*)::int from public.share_links), 3, '정보주체 본인 a는 자기 프로필 링크 3건을 봄');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select is((select count(*)::int from public.share_links), 0, '보기 전용 가족 d는 0행');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.share_links), 0, '무관 계정 c는 0행');
reset role;

-- ── 익명 열람(F-04-R7): 확정 데이터가 바뀌어도 스냅샷은 그대로(F-04-R12) ──
insert into public.records (id, profile_id, record_type, occurred_on, institution_name, title, user_confirmed, source_document_id) values
  ('40000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', 'visit', '2026-01-06', '가상의원', '나중 기록', true, '20000000-0000-0000-0000-0000000000a1');
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$select * from public.share_links$$, '42501', null, '익명은 share_links를 읽을 수 없음');
select throws_ok($$select * from public.create_share_link('10000000-0000-0000-0000-00000000000a')$$, '42501', null, '익명은 링크를 만들 수 없음');
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'b24'))),
  'ok', '익명이 해시로 열면 ok');
select is((select card_snapshot #>> '{subject,display_name}' from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'b24'))),
  '가상본인', 'ok면 card_snapshot을 돌려줌(머리글 이름 포함)');
select ok((select position('나중 기록' in card_snapshot::text) = 0 from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'b24'))),
  'F-04-R12 링크를 만든 뒤 바뀐 확정 데이터는 스냅샷에 없음');
select is((select row(status, card_snapshot)::text from public.resolve_share_link(repeat('f', 64))), '(not_found,)', '없는 해시는 not_found, 카드 없음');
select is((select status from public.resolve_share_link('not-a-hash')), 'not_found', '형식이 틀린 해시는 not_found');
reset role;
select is((select view_count from public.share_links where id = (select link_id from t_links where name = 'b24')), 3, 'ok 열람 3회 → view_count 3');
select is((select count(*)::int from public.audit_logs where actor_kind = 'share_link' and action = 'share_link.view'
  and actor_ref = (select link_id from t_links where name = 'b24')), 3, '열람은 actor_kind = share_link로 감사(열람마다 1건)');

-- ── AC-F04-13·4: PIN 오답 3회 → 카운터 3·감사 3건(롤백 없음), 5회 → 잠금, 올바른 PIN도 거부 ──
set local role anon;
select is((select row(status, card_snapshot)::text from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'pin'))),
  '(pin_required,)', 'PIN 링크를 PIN 없이 열면 pin_required, 카드 없음');
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'pin'), '000001')), 'pin_wrong', 'PIN 오답 1회');
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'pin'), '000002')), 'pin_wrong', 'PIN 오답 2회');
select is((select row(status, card_snapshot)::text from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'pin'), '000003')),
  '(pin_wrong,)', 'PIN 오답 3회, 카드 없음');
reset role;
select is((select pin_fail_count from public.share_links where id = (select link_id from t_links where name = 'pin')), 3, 'AC-F04-13 틀린 PIN 3회 → pin_fail_count = 3');
select is((select count(*)::int from public.audit_logs where actor_kind = 'share_link' and action = 'share_link.blocked' and target = 'pin_wrong'
  and actor_ref = (select link_id from t_links where name = 'pin')), 3, 'AC-F04-13 audit_logs에 오답 3건(롤백 없음)');
set local role anon;
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'pin'), '000004')), 'pin_wrong', 'PIN 오답 4회');
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'pin'), '000005')), 'locked', 'PIN 오답 5회 → locked');
select is((select row(status, card_snapshot)::text from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'pin'), '123456')),
  '(locked,)', 'AC-F04-4 잠긴 뒤에는 올바른 PIN으로도 열리지 않음');
reset role;
select ok((select locked_at is not null and pin_fail_count = 5 from public.share_links where id = (select link_id from t_links where name = 'pin')), 'AC-F04-4 PIN 5회 오답 → locked_at 설정');

-- ── AC-F04-14: 잠금 해제는 생성자만, 폐기는 생성자·정보주체 본인·관리자 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok($$select public.unlock_share_link((select link_id from t_links where name = 'pin'))$$, '42501', null, 'AC-F04-14 정보주체 본인도 남이 만든 링크의 잠금은 못 풂');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select throws_ok($$select public.revoke_share_link((select link_id from t_links where name = 'a1'))$$, '42501', null, 'AC-F04-14 관리자가 아닌 편집 가족은 남의 링크 폐기 거부');
select throws_ok($$select public.unlock_share_link((select link_id from t_links where name = 'a1'))$$, '42501', null, 'AC-F04-14 관리자가 아닌 편집 가족은 남의 링크 잠금 해제 거부');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select public.revoke_share_link((select link_id from t_links where name = 'b24'))$$, '42501', null, '무관 계정은 폐기 거부');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select lives_ok($$select public.unlock_share_link((select link_id from t_links where name = 'pin'))$$, '생성자 b는 잠금 해제');
reset role;
select ok((select locked_at is null and pin_fail_count = 0 and expires_at - created_at = interval '6 hours' from public.share_links where id = (select link_id from t_links where name = 'pin')),
  'AC-F04-14 잠금 해제는 locked_at·pin_fail_count만 초기화, expires_at 그대로');
set local role anon;
select is((select status from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'pin'), '123456')), 'ok', '잠금 해제 뒤 올바른 PIN이면 ok');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$select public.revoke_share_link((select link_id from t_links where name = 'b24'))$$, 'AC-F04-14 정보주체 본인 a가 딸 b의 링크를 폐기');
reset role;
select ok((select revoked_at is not null from public.share_links where id = (select link_id from t_links where name = 'b24')), 'AC-F04-14 revoked_at 설정');
select is((select count(*)::int from public.audit_logs where action = 'share_link.revoke' and target = 'share_link:' || (select link_id from t_links where name = 'b24')
  and actor_kind = 'user' and actor_ref = (select id from public.audit_subjects where subject_kind = 'user' and subject_id = '00000000-0000-0000-0000-00000000000a')),
  1, 'AC-F04-14 audit_logs에 폐기한 사람(a의 가명)이 남음');

-- ── AC-F04-3: 폐기·만료·삭제 요청 링크는 카드 없이 차단, 감사 기록 ──
insert into public.share_links (token_hash, profile_id, created_by, card_snapshot, card_schema_version, created_at, expires_at, max_views, view_count) values
  (encode(sha256(convert_to('expired-token', 'UTF8')), 'hex'), '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '{"blocks": {}}', '1.0.0',
   now() - interval '2 days', now() - interval '1 day', null, 0),
  (encode(sha256(convert_to('maxed-token', 'UTF8')), 'hex'), '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', '{"blocks": {}}', '1.0.0',
   now(), now() + interval '1 hour', 1, 1);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
insert into t_links select 'c', * from public.create_share_link('10000000-0000-0000-0000-00000000000c');
set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select is((select row(status, card_snapshot)::text from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'b24'))),
  '(revoked,)', 'AC-F04-3 폐기된 링크는 revoked, 카드 없음');
select is((select row(status, card_snapshot)::text from public.resolve_share_link(encode(sha256(convert_to('expired-token', 'UTF8')), 'hex'))),
  '(expired,)', 'AC-F04-3 만료된 링크는 expired, 카드 없음');
select is((select status from public.resolve_share_link(encode(sha256(convert_to('maxed-token', 'UTF8')), 'hex'))), 'expired', 'F-04-R6 max_views를 다 쓰면 차단');
reset role;
update public.profiles set deletion_requested_at = now() where id = '10000000-0000-0000-0000-00000000000c';
set local role anon;
select is((select row(status, card_snapshot)::text from public.resolve_share_link((select encode(sha256(convert_to(token, 'UTF8')), 'hex') from t_links where name = 'c'))),
  '(revoked,)', 'F-11-R4 삭제 요청한 프로필의 링크는 차단');
reset role;
select is((select count(*)::int from public.audit_logs where actor_kind = 'share_link' and action = 'share_link.blocked' and target in ('revoked', 'expired')), 4,
  'AC-F04-3 차단 접근마다 audit_logs 기록');

-- ── AC-F04-20: 폐기된 지 7일 지난 링크 스냅샷 파기, 열람 기록은 남음 ──
insert into public.share_links (id, token_hash, profile_id, created_by, card_snapshot, card_schema_version, created_at, expires_at, revoked_at, view_count) values
  ('90000000-0000-0000-0000-000000000001', encode(sha256(convert_to('old-token', 'UTF8')), 'hex'), '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b',
   '{"blocks": {}}', '1.0.0', now() - interval '7 days 1 hour', now() - interval '6 days 1 hour', now() - interval '7 days', 2);
select ok(private.purge_snapshot() >= 1, 'purge_snapshot 실행');
select ok((select card_snapshot is null and snapshot_purged_at is not null and view_count = 2 from public.share_links where id = '90000000-0000-0000-0000-000000000001'),
  'AC-F04-20 card_snapshot이 null이 되고 열람 횟수는 남음');
select ok((select card_snapshot is not null from public.share_links where id = (select link_id from t_links where name = 'b24')), '방금 폐기한 링크는 아직 파기하지 않음');
select is((select schedule from cron.job where jobname = 'purge-share-snapshot'), '15 15 * * *', '파기 작업은 매일 KST 00:15(UTC 15:15)');

select * from finish();
rollback;
