-- S1-1 감사 기록과 가명(PRD 8.5 audit_logs, 8.12)
-- 계정: a 본인(자기 프로필 관리자), b 가족(a 프로필 보기·편집, 관리자 아님), c 무관
begin;
select plan(16);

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

-- definer 함수·트리거가 부르는 감사 기록 함수
select private.write_audit('user', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000a', 'profile.view');
select private.write_audit('user', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000a', 'profile.update', 'display_name');
select private.write_audit('system', null, '10000000-0000-0000-0000-00000000000a', 'share_link.revoke');

select is((select count(*)::int from public.audit_logs), 3, '감사 기록 3건 추가');
select is_empty($$select 1 from public.audit_logs
  where actor_ref = '00000000-0000-0000-0000-00000000000b' or profile_ref = '10000000-0000-0000-0000-00000000000a'$$,
  '8.12 감사 로그에 원 사용자·프로필 ID가 없음');
select is((select count(distinct actor_ref)::int from public.audit_logs where actor_kind = 'user'), 1,
  '같은 사용자는 같은 가명');
select is(
  (select actor_ref from public.audit_logs where action = 'profile.view'),
  (select id from public.audit_subjects where subject_kind = 'user' and subject_id = '00000000-0000-0000-0000-00000000000b'),
  '사용자 가명은 audit_subjects 매핑의 무작위 ID');
select is((select actor_ref from public.audit_logs where actor_kind = 'system'), null, 'system 기록은 행위자 가명 없음');

-- ── 열람: 정보주체 본인·관리자만 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is((select count(*)::int from public.audit_logs), 3, 'NFR-03 본인(관리자): 자기 프로필 감사 로그 보임');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is_empty('select 1 from public.audit_logs', 'NFR-03 가족(관리자 아님): 감사 로그 안 보임');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is_empty('select 1 from public.audit_logs', 'NFR-03 무관: 감사 로그 안 보임');

-- 본인이 관리자 권한을 내려놓아도 자기 열람 이력은 본다
reset role;
update public.profile_access set is_manager = true
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000b';
update public.profile_access set revoked_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000a';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is((select count(*)::int from public.audit_logs), 3, '정보주체 본인은 관리자 권한 철회 후에도 감사 로그 보임');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select count(*)::int from public.audit_logs), 3, '관리자가 된 가족은 감사 로그 보임');

-- ── 추가만 가능, 사용자는 직접 쓰지 못함 ──
select throws_ok($$insert into public.audit_logs (actor_kind, action) values ('user', 'forged')$$, '42501', null,
  '감사 로그 직접 insert 불가(definer 함수만)');
select throws_ok($$update public.audit_logs set action = 'x'$$, '42501', null, '감사 로그 update 불가');
select throws_ok($$delete from public.audit_logs$$, '42501', null, '감사 로그 delete 불가');
select throws_ok($$select 1 from public.audit_subjects$$, '42501', null, '가명 매핑은 사용자에게 안 보임');
select throws_ok($$select private.write_audit('user', '00000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000a', 'forged')$$,
  '42501', null, '사용자는 감사 기록 함수를 직접 호출하지 못함');

-- 물리 삭제 때 매핑 행을 지우면 가명을 되돌릴 수 없다(8.12)
reset role;
delete from public.audit_subjects where subject_kind = 'user' and subject_id = '00000000-0000-0000-0000-00000000000b';
select is_empty($$select 1 from public.audit_logs l join public.audit_subjects s on s.id = l.actor_ref where l.actor_kind = 'user'$$,
  '8.12 매핑 삭제 후 감사 로그만으로 사용자를 되찾을 수 없음');

select * from finish();
rollback;
