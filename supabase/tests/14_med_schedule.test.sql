-- S4-1 예정 시각 생성(F-05-R3), 예약 작업(extend_doses·status 정리, F-05-R4), 복약 표 RLS 계정 교차(NFR-03).
-- 시각에 따라 달라지는 규칙은 시각 지정판(private.apply_medication_schedule·extend_doses·mark_overdue_medications)으로 본다.
-- 파서(M-06)·미리보기·화면은 tests/med-schedule.test.tsx.
-- 계정: a 본인, b a의 가족(편집), d a의 가족(보기만), c 무관.
begin;
select plan(54);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1980-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, true, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'sensitive', 'v1');
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, status, identifier_masked) values
  ('20000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'confirmed', true),
  ('20000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', 'prescription', 'model', 'confirmed', true);
insert into public.records (id, profile_id, record_type, occurred_on, title, user_confirmed, source_document_id) values
  ('40000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', 'prescription', '2026-12-22', '처방', true, '20000000-0000-0000-0000-0000000000a1'),
  ('40000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', 'prescription', '2026-12-22', '처방', true, '20000000-0000-0000-0000-0000000000c1');
-- m1·m2: 1일 3회 5일(처방일 12-22). m3: 90일. m4: 필요 시. m5: 이미 끝난 처방. m6: 종료 예정일 지난 active. m7: 오늘 처방(사용자 세션용). mc: 무관 계정 약.
insert into public.medications (id, profile_id, source_record_ids, drug_name_raw, dose_per_time, dose_unit, times_per_day, total_days, instructions_raw, course_start, expected_end_date, status) values
  ('50000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약A', 1, '정', 3, 5, '매 식후 30분', '2026-12-22', '2026-12-26', 'active'),
  ('50000000-0000-0000-0000-0000000000a2', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약B', 1, '정', 3, 5, '매 식후 30분', '2026-12-22', '2026-12-26', 'active'),
  ('50000000-0000-0000-0000-0000000000a3', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약C', 1, '정', 1, 90, '아침 식후', '2026-12-22', '2027-03-21', 'active'),
  ('50000000-0000-0000-0000-0000000000a4', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약D', 1, '정', null, 5, '필요 시 1정', '2026-12-22', '2026-12-26', 'active'),
  ('50000000-0000-0000-0000-0000000000a5', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약E', 1, '정', 1, 5, '아침', '2026-12-01', '2026-12-05', 'active'),
  ('50000000-0000-0000-0000-0000000000a6', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약F', 1, '정', 1, 7, '아침', '2026-12-15', '2026-12-21', 'active'),
  ('50000000-0000-0000-0000-0000000000a7', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약G', 1, '정', 1, 30, '아침', private.today_kst(), private.today_kst() + 29, 'active'),
  ('50000000-0000-0000-0000-0000000000c1', '10000000-0000-0000-0000-00000000000c', '{40000000-0000-0000-0000-0000000000c1}', '가상약H', 1, '정', 1, 5, '아침', '2026-12-22', '2026-12-26', 'active');
-- S4-2: PRN 여부는 확정(confirm_document) 때 M-06 파서 결과로 저장된다
update public.medications set is_prn = true where id = '50000000-0000-0000-0000-0000000000a4';

-- ── AC-F05-2: 미리보기를 확인하기 전에는 일정 0건 ──
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a3'), 0,
  'AC-F05-2 미리보기 확인 전에는 그 약의 dose 0건');

-- ── AC-F05-1: 1일 3회 5일, 처방일 = 오늘, 첫 복용 시각 전 확인 → 15건, 각각 출처 처방 링크 ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a1', array['08:00', '12:30', '18:30'], false, '2026-12-22 07:00+09'), 15,
  'AC-F05-1 첫 복용 시각(08:00) 전에 확인하면 dose 15건');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1'), 15,
  'AC-F05-1 저장된 dose 15건');
select is((
  select count(*)::int from public.medication_doses d
  join public.medications m on m.id = d.medication_id
  join public.records r on r.id = any (m.source_record_ids) and r.record_type = 'prescription'
  where d.medication_id = '50000000-0000-0000-0000-0000000000a1'), 15,
  'AC-F05-1 dose 15건 모두 약을 거쳐 출처 처방 기록에 닿음');
select is((select min(scheduled_at) from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1'),
  '2026-12-22 08:00+09'::timestamptz, 'AC-F05-1 첫 dose는 12-22 08:00 KST');
select is((select max(scheduled_at) from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1'),
  '2026-12-26 18:30+09'::timestamptz, 'AC-F05-1 마지막 dose는 종료 예정일 12-26 18:30 KST');
select is(private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a2', array['08:00', '12:30', '18:30'], false, '2026-12-22 09:00+09'), 14,
  'AC-F05-1 첫 복용 시각 뒤(09:00) 확인하면 지난 슬롯을 뺀 14건');
select is((select min(scheduled_at) from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a2'),
  '2026-12-22 12:30+09'::timestamptz, 'AC-F05-1 지난 08:00 슬롯은 만들지 않음(놓침으로 잡히지 않음)');
select is((select count(*)::int from public.medication_schedules where medication_id = '50000000-0000-0000-0000-0000000000a1' and activated_at is not null), 3,
  '확인하면 시각 규칙 3개가 활성(activated_at)');

-- ── 30일 넘는 처방은 30일치만, extend_doses가 매일 채움(F-05-R3) ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a3', array['08:00'], false, '2026-12-22 07:00+09'), 30,
  'F-05-R3 90일 처방은 확인 날부터 30일치(30건)만');
select is((select max(scheduled_at) from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a3'),
  '2027-01-20 08:00+09'::timestamptz, 'F-05-R3 30일째(2027-01-20)까지');
select is(private.extend_doses('2026-12-23 00:05+09'), 1, 'extend_doses: 다음 날 00:05에 90일 약 1건(2027-01-21)만 더함(5일 약은 끝까지 있음)');
select is((select max(scheduled_at) from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a3'),
  '2027-01-21 08:00+09'::timestamptz, 'extend_doses 뒤에도 앞으로 30일치 유지');
select is(private.extend_doses('2026-12-23 00:10+09'), 0, 'extend_doses는 같은 날 다시 돌려도 중복을 만들지 않음');

-- ── AC-F05-8: KST 2026-12-22 07:30(UTC 12-21 22:30)의 오늘은 12-22 ──
select is(private.kst_date('2026-12-21 22:30+00'), '2026-12-22'::date, 'AC-F05-8 UTC 12-21 22:30은 KST 날짜 12-22');
select is((
  select count(*)::int from public.medication_doses d
  join public.medications m on m.id = d.medication_id
  where m.profile_id = '10000000-0000-0000-0000-00000000000a'
    and private.kst_date(d.scheduled_at) = private.kst_date('2026-12-21 22:30+00')), 6,
  'AC-F05-8 그 시각의 오늘의 복약 = 12-22 dose 6건(3+2+1)');

-- ── AC-F05-14: 필요 시 약은 확인해도 dose 0행 ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a4', '{}', true, '2026-12-22 07:00+09'), 0,
  'AC-F05-14 필요 시 약 확인 결과 dose 0건');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a4'), 0,
  'AC-F05-14 medication_doses 0행');
select ok((select is_prn from public.medications where id = '50000000-0000-0000-0000-0000000000a4'), 'AC-F05-14 약은 PRN(수동 기록만)으로 표시');
select throws_ok($$select private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a4', array['08:00'], true, '2026-12-22 07:00+09')$$,
  '22023', null, 'PRN에 시각을 주면 거부');
select throws_ok($$select private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a6', array['08:00', '08:00'], false, '2026-12-22 07:00+09')$$,
  '22023', null, '같은 시각이 겹치면 거부');
select throws_ok($$select private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a6', array['8시'], false, '2026-12-22 07:00+09')$$,
  '22023', null, 'HH:MM이 아니면 거부');

-- ── F-05-R3: 확정할 때 종료 예정일이 오늘보다 앞이면 dose 없이 ended ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a5', array['08:00'], false, '2026-12-22 07:00+09'), 0,
  'F-05-R3 이미 끝난 처방은 dose 0건');
select is((select status::text from public.medications where id = '50000000-0000-0000-0000-0000000000a5'), 'ended', 'F-05-R3 이미 끝난 처방은 ended');

-- ── AC-F05-5: 매일 KST 00:05 예약 작업이 종료 예정일 지난 약을 unknown으로 ──
select is(private.mark_overdue_medications('2026-12-22'), 1, 'AC-F05-5 12-22 00:05 작업: 종료 예정일(12-21) 지난 약 1개를 바꿈');
select is((select status::text from public.medications where id = '50000000-0000-0000-0000-0000000000a6'), 'unknown', 'AC-F05-5 작업 뒤 저장된 status는 unknown');
select is((select status::text from public.medications where id = '50000000-0000-0000-0000-0000000000a1'), 'active', '종료 예정일 전인 약은 active 유지');
select is((select schedule from cron.job where jobname = 'medication-status-unknown'), '5 15 * * *', 'F-05-R4 status 정리: 매일 KST 00:05(UTC 15:05)');
select is((select schedule from cron.job where jobname = 'extend-doses'), '5 15 * * *', 'extend_doses: 매일 KST 00:05(UTC 15:05)');

-- ── 시각 바꾸기: 체크 없는 미래 dose만 지우고 새 시각으로(F-05-R3) ──
insert into public.medication_logs (medication_id, dose_id, checked_by, taken_at)
select '50000000-0000-0000-0000-0000000000a1', d.id, '00000000-0000-0000-0000-00000000000a', '2026-12-23 08:05+09'
from public.medication_doses d
where d.medication_id = '50000000-0000-0000-0000-0000000000a1' and d.scheduled_at = '2026-12-23 08:00+09';
select is(private.apply_medication_schedule('50000000-0000-0000-0000-0000000000a1', array['20:00', '08:00'], false, '2026-12-23 07:00+09'), 7,
  'F-05-R3 시각 바꾸기: 12-23~26 × 08:00·20:00 중 체크된 1건을 뺀 7건 새로 만듦');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1'), 11,
  'F-05-R3 지난 dose 3건 + 체크된 dose 1건은 남고 새 dose 7건(합계 11)');
select is((select array_agg(time_of_day::text order by time_of_day) from public.medication_schedules where medication_id = '50000000-0000-0000-0000-0000000000a1'),
  array['08:00:00', '20:00:00'], 'F-05-R3 시각 규칙은 새 시각 2개만');

-- S4-2 TR-7: 사용자 체크는 예정 2시간 전부터라 체크 시험에 쓸 dose 3개를 지금 근처로 옮긴다
update public.medication_doses set scheduled_at = now() - interval '1 hour' where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = '2026-12-24 08:00+09';
update public.medication_doses set scheduled_at = now() - interval '2 hours' where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = '2026-12-25 08:00+09';
update public.medication_doses set scheduled_at = now() - interval '3 hours' where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = '2026-12-26 08:00+09';

-- ── 사용자 세션: RLS 계정 교차 ──
set local role authenticated;

-- 무관 계정
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1'), 0, '무관 계정은 a의 dose를 못 봄');
select is((select count(*)::int from public.medication_schedules where medication_id = '50000000-0000-0000-0000-0000000000a1'), 0, '무관 계정은 a의 시각 규칙을 못 봄');
select throws_ok($$select public.set_medication_schedule('50000000-0000-0000-0000-0000000000a7', array['08:00'], false)$$,
  '42501', null, '무관 계정은 a 약의 일정 확인 불가');
select throws_ok($$insert into public.medication_logs (medication_id) values ('50000000-0000-0000-0000-0000000000a4')$$,
  '42501', null, '무관 계정은 a 약을 기록할 수 없음(RLS)');

-- 보기 전용 가족
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1'), 11, '보기 가족은 a의 dose를 봄');
select throws_ok($$select public.set_medication_schedule('50000000-0000-0000-0000-0000000000a7', array['08:00'], false)$$,
  '42501', null, '보기 전용 가족은 일정 확인 불가');
select throws_ok($$insert into public.medication_logs (medication_id, dose_id)
  select medication_id, id from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = now() - interval '1 hour'$$,
  '42501', null, 'AC-F05-4 보기 전용 사용자의 체크는 서버(RLS)가 거부');

-- 편집 가족
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select cmp_ok(public.set_medication_schedule('50000000-0000-0000-0000-0000000000a7', array['08:00'], false), '>=', 2,
  '편집 가족이 오늘 처방 약의 일정을 확인하면 dose가 생김(now() 기준)');
select throws_ok($$insert into public.medication_doses (medication_id, scheduled_at) values ('50000000-0000-0000-0000-0000000000a1', '2026-12-30 08:00+09')$$,
  '42501', null, '8.5 medication_doses에는 사용자 쓰기 권한 없음');
select throws_ok($$insert into public.medication_logs (medication_id, dose_id, checked_by)
  select medication_id, id, '00000000-0000-0000-0000-00000000000a' from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1' limit 1$$,
  '42501', null, 'checked_by는 사용자가 정할 수 없음(열 권한)');
select lives_ok($$insert into public.medication_logs (medication_id, dose_id)
  select medication_id, id from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = now() - interval '1 hour'$$,
  'AC-F05-3 첫 번째 체크 저장');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_ok($$insert into public.medication_logs (medication_id, dose_id)
  select medication_id, id from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = now() - interval '1 hour'$$,
  '23505', null, 'AC-F05-3 같은 dose를 다른 계정이 다시 체크하면 거부(unique)');
select is((select count(*)::int from public.medication_logs l join public.medication_doses d on d.id = l.dose_id
  where d.scheduled_at = now() - interval '1 hour' and d.medication_id = '50000000-0000-0000-0000-0000000000a1'), 1,
  'AC-F05-3 medication_logs는 1건');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select is((select checked_by from public.medication_logs l join public.medication_doses d on d.id = l.dose_id
  where d.scheduled_at = now() - interval '1 hour' and d.medication_id = '50000000-0000-0000-0000-0000000000a1'),
  '00000000-0000-0000-0000-00000000000b'::uuid, 'checked_by는 체크한 본인(기본값 auth.uid())');

-- AC-F05-14 PRN 수동 기록(dose 없음, 중복 제한 없음)
select lives_ok($$insert into public.medication_logs (medication_id) values ('50000000-0000-0000-0000-0000000000a4');
  insert into public.medication_logs (medication_id) values ('50000000-0000-0000-0000-0000000000a4')$$,
  'AC-F05-14 필요 시 약은 dose 없이 수동 기록(두 번도 됨)');
select throws_ok($$insert into public.medication_logs (medication_id) values ('50000000-0000-0000-0000-0000000000a1')$$,
  '23514', null, '정시 일정 약은 dose 없이 기록할 수 없음');

-- AC-F05-7: 체크한 본인이 25분 뒤 취소 → 예정으로 돌아가 다시 체크 가능. 30분 넘으면 취소 안 됨.
reset role;
insert into public.medication_logs (medication_id, dose_id, checked_by, taken_at)
select '50000000-0000-0000-0000-0000000000a1', d.id, '00000000-0000-0000-0000-00000000000b', now() - interval '25 minutes'
from public.medication_doses d where d.medication_id = '50000000-0000-0000-0000-0000000000a1' and d.scheduled_at = now() - interval '2 hours';
insert into public.medication_logs (medication_id, dose_id, checked_by, taken_at)
select '50000000-0000-0000-0000-0000000000a1', d.id, '00000000-0000-0000-0000-00000000000b', now() - interval '35 minutes'
from public.medication_doses d where d.medication_id = '50000000-0000-0000-0000-0000000000a1' and d.scheduled_at = now() - interval '3 hours';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
update public.medication_logs set canceled_at = now()
where dose_id = (select id from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = now() - interval '2 hours');
select is((select count(*)::int from public.medication_logs where canceled_at is not null), 0, '다른 사람의 체크는 취소할 수 없음(0행)');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
update public.medication_logs set canceled_at = now()
where dose_id = (select id from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = now() - interval '2 hours');
select is((select count(*)::int from public.medication_logs where canceled_at is not null), 1, 'AC-F05-7 체크한 본인이 25분 뒤 취소(canceled_at update)');
select lives_ok($$insert into public.medication_logs (medication_id, dose_id)
  select medication_id, id from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = now() - interval '2 hours'$$,
  'AC-F05-7 취소된 dose는 다시 체크할 수 있음');
update public.medication_logs set canceled_at = now()
where dose_id = (select id from public.medication_doses where medication_id = '50000000-0000-0000-0000-0000000000a1' and scheduled_at = now() - interval '3 hours');
select is((select count(*)::int from public.medication_logs where canceled_at is not null), 1, '30분이 지난 체크는 취소되지 않음');
select throws_ok($$delete from public.medication_logs$$, '42501', null, '체크 기록은 지울 수 없음(취소는 update)');

reset role;
select is((select count(*)::int from public.audit_logs where action = 'medication_schedule_set'), 1, '일정 확인은 감사 기록 1건(값 없음)');

select * from finish();
rollback;
