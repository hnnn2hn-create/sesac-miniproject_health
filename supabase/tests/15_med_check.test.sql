-- S4-2 복약 체크·취소·재확인·그만두기(F-05-R3a·R4~R7, 8.9 TR-7, AC-F05-9~13, AC-F04-6·10)와 S4-1 검토 반영(①~⑥).
-- 시각에 따라 달라지는 규칙은 시각 지정판(private.*(…, p_now))으로, 사용자 세션 규칙은 now() 근처 dose로 본다.
-- 계정: a 본인, b a의 가족(편집), d a의 가족(보기만), c 무관.
begin;
select plan(70);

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
  ('20000000-0000-0000-0000-0000000000f1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'model', 'needs_review', true);
insert into public.extractions (id, document_id, provider, model_id, prompt_version, schema_version, status) values
  ('30000000-0000-0000-0000-0000000000f1', '20000000-0000-0000-0000-0000000000f1', 'manual', 'manual', 'manual', '1.3.0', 'done');
insert into public.records (id, profile_id, record_type, occurred_on, title, user_confirmed, source_document_id) values
  ('40000000-0000-0000-0000-0000000000a1', '10000000-0000-0000-0000-00000000000a', 'prescription', '2026-12-01', '처방', true, '20000000-0000-0000-0000-0000000000a1');

-- m01 90일(AC-F04-10) · m02 종료 지난 unknown(AC-F05-13) · m03 그만두기(AC-F05-12) · m04 취소만 남은 dose(②) · m05 PRN(④)
-- m06·m07 AC-F05-9 · m08·m09 아니오 · m10 unknown(AC-F04-6) · m11·m12 extend_doses(⑥) · m13 사용자 세션 체크
insert into public.medications (id, profile_id, source_record_ids, drug_name_raw, times_per_day, total_days, instructions_raw, is_prn, course_start, expected_end_date, status, status_confirmed_at) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약01', 1, 90, '아침', false, '2026-12-01', '2027-02-28', 'active', '2026-12-01 09:00+09'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약02', 1, 7, '아침', false, '2026-12-14', '2026-12-20', 'active', '2026-12-14 09:00+09'),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약03', 1, 30, '아침', false, '2026-12-14', '2027-01-12', 'active', '2026-12-14 09:00+09'),
  ('50000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약04', 1, 30, '아침', false, '2026-12-14', '2027-01-12', 'active', '2026-12-14 09:00+09'),
  ('50000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약05', null, 5, '필요 시 1정', true, '2026-12-14', '2026-12-18', 'active', '2026-12-14 09:00+09'),
  ('50000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약06', 1, 5, '아침', false, '2026-12-01', '2026-12-05', 'active', '2026-12-10 10:00+09'),
  ('50000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약07', 3, 5, '매 식후', false, '2026-12-08', '2026-12-12', 'active', '2026-12-10 10:00+09'),
  ('50000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약08', 1, 120, '아침', false, '2026-11-01', '2027-02-28', 'active', '2026-11-01 09:00+09'),
  ('50000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약09', 1, 10, '아침', false, '2026-12-01', '2026-12-10', 'active', '2026-12-01 09:00+09'),
  ('50000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약10', 1, 10, '아침', false, '2026-12-01', '2026-12-10', 'unknown', '2026-12-01 09:00+09'),
  ('50000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약11', 1, 90, '아침', false, '2026-12-14', '2027-03-13', 'active', '2026-12-14 09:00+09'),
  ('50000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약12', 1, 90, '아침', false, '2026-12-14', '2027-03-13', 'active', '2026-12-14 09:00+09'),
  ('50000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-00000000000a', '{40000000-0000-0000-0000-0000000000a1}', '가상약13', 1, 90, '아침', false, private.today_kst() - 1, private.today_kst() + 88, 'active', now());

-- ── AC-F05-9: 늦게 올린 처방 ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-000000000006', array['08:00'], false, '2026-12-10 10:00+09'), 0,
  'AC-F05-9 12-01 처방 5일치를 12-10에 확정하면 dose 0건');
select is((select status::text from public.medications where id = '50000000-0000-0000-0000-000000000006'), 'ended', 'AC-F05-9 그 약은 ended');
select ok(not ((private.card_blocks('10000000-0000-0000-0000-00000000000a', '2026-12-10 10:00+09') -> 'a' -> 'items') @> '[{"medication_id":"50000000-0000-0000-0000-000000000006"}]'),
  'AC-F05-9 그 약은 카드 A블록에 없음');
select is(private.apply_medication_schedule('50000000-0000-0000-0000-000000000007', array['08:00', '12:30', '18:30'], false, '2026-12-10 10:00+09'), 8,
  'AC-F05-9 12-08 처방 5일치를 12-10 10:00에 확정하면 남은 슬롯 8건');
select is((select min(scheduled_at) from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000007'),
  '2026-12-10 12:30+09'::timestamptz, 'AC-F05-9 12-10 10:00 이후 슬롯부터(첫 dose 12:30)');
select is((select expected_end_date from public.medications where id = '50000000-0000-0000-0000-000000000007'), '2026-12-12'::date,
  'AC-F05-9 expected_end_date는 12-12');

-- ── AC-F04-10: 90일 약, 1일 확정 → 30일째 A, 31일째 확인 필요, 31일째 "예" 뒤 45일째 다시 A ──
select ok((private.card_blocks('10000000-0000-0000-0000-00000000000a', '2026-12-30 12:00+09') -> 'a' -> 'items') @> '[{"medication_id":"50000000-0000-0000-0000-000000000001"}]',
  'AC-F04-10 30일째(경과 29일) 카드 A블록에 있음');
select ok((private.card_blocks('10000000-0000-0000-0000-00000000000a', '2026-12-31 12:00+09') -> 'a_review' -> 'items') @> '[{"medication_id":"50000000-0000-0000-0000-000000000001","reason":"reconfirm"}]',
  'AC-F04-10 31일째(경과 30일) "확인 필요 약"으로 옮겨짐');
select is(private.answer_medication_recheck('50000000-0000-0000-0000-000000000001', true, '2026-12-31 12:00+09'), 0,
  'AC-F04-10 31일째 재확인에 "예"(일정 없는 약이라 dose 0)');
select ok((private.card_blocks('10000000-0000-0000-0000-00000000000a', '2027-01-14 12:00+09') -> 'a' -> 'items') @> '[{"medication_id":"50000000-0000-0000-0000-000000000001"}]',
  'AC-F04-10 45일째 카드 A블록에 다시 있음');
select is((select expected_end_date from public.medications where id = '50000000-0000-0000-0000-000000000001'), '2027-02-28'::date,
  'F-05-R7 종료 예정일 전 주기 재확인 "예"는 종료 예정일을 그대로 둠');

-- ── AC-F05-13: 종료 예정일 지난 약에 "예" → 장기 복용, 30일 뒤 다시 재확인 ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-000000000002', array['08:00'], false, '2026-12-14 07:00+09'), 7, 'm02 일정 확인 7건');
update public.medications set status = 'unknown' where id = '50000000-0000-0000-0000-000000000002';
select is(private.answer_medication_recheck('50000000-0000-0000-0000-000000000002', true, '2026-12-21 10:00+09'), 29,
  'AC-F05-13 "예"면 dose를 앞으로 30일치까지 다시 만듦(12-22~01-19, 29건)');
select is((select status::text || '/' || coalesce(expected_end_date::text, 'null') || '/' || status_confirmed_at::text
  from public.medications where id = '50000000-0000-0000-0000-000000000002'),
  'active/null/' || ('2026-12-21 10:00+09'::timestamptz)::text, 'AC-F05-13 status active, expected_end_date null, status_confirmed_at 갱신');
select ok((private.card_blocks('10000000-0000-0000-0000-00000000000a', '2027-01-19 12:00+09') -> 'a' -> 'items') @> '[{"medication_id":"50000000-0000-0000-0000-000000000002"}]',
  'AC-F05-13 경과 29일에는 A블록');
select ok((private.card_blocks('10000000-0000-0000-0000-00000000000a', '2027-01-20 12:00+09') -> 'a_review' -> 'items') @> '[{"medication_id":"50000000-0000-0000-0000-000000000002","reason":"reconfirm"}]',
  'AC-F05-13 경과 30일이 되면 다시 재확인 대기');

-- ── AC-F04-6: unknown 약은 A블록에 없고 "확인 필요 약" 영역에만 ──
select ok(not ((private.card_blocks('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') -> 'a' -> 'items') @> '[{"medication_id":"50000000-0000-0000-0000-000000000010"}]'),
  'AC-F04-6 unknown 약은 A블록에 없음');
select ok((private.card_blocks('10000000-0000-0000-0000-00000000000a', '2026-12-11 12:00+09') -> 'a_review' -> 'items') @> '[{"medication_id":"50000000-0000-0000-0000-000000000010","reason":"unknown"}]',
  'AC-F04-6 unknown 약은 "최근 종료 또는 확인 필요 약"에 있음');

-- ── AC-F05-12: 그만두기 → 체크 없는 미래 dose 0, 체크된 과거 기록은 남음 ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-000000000003', array['08:00'], false, '2026-12-14 07:00+09'), 30, 'm03 일정 확인 30건');
insert into public.medication_logs (medication_id, dose_id, checked_by, taken_at)
select d.medication_id, d.id, '00000000-0000-0000-0000-00000000000b', d.scheduled_at + interval '5 minutes'
from public.medication_doses d where d.medication_id = '50000000-0000-0000-0000-000000000003' and d.scheduled_at < '2026-12-16 00:00+09';
select is(private.stop_medication('50000000-0000-0000-0000-000000000003', '2026-12-16 12:00+09'), 27, 'AC-F05-12 그만두면 미래 dose 27건(12-17~01-12)을 지움');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000003' and scheduled_at >= '2026-12-16 12:00+09'), 0,
  'AC-F05-12 미래 dose 0건');
select is((select count(*)::int from public.medication_logs where medication_id = '50000000-0000-0000-0000-000000000003'), 2, 'AC-F05-12 체크된 과거 기록 2건은 남음');
select is((select status::text from public.medications where id = '50000000-0000-0000-0000-000000000003'), 'stopped_by_user', 'AC-F05-12 status = stopped_by_user');
select throws_ok($$select private.stop_medication('50000000-0000-0000-0000-000000000003', '2026-12-16 13:00+09')$$, 'P0001', null, '이미 그만둔 약은 다시 그만둘 수 없음');
select throws_ok($$select private.answer_medication_recheck('50000000-0000-0000-0000-000000000003', true, '2026-12-16 13:00+09')$$, 'P0001', null, '그만둔 약은 재확인 답을 받지 않음');

-- ── "아니오": 주기 재확인이면 stopped_by_user, 종료 예정일이 지났으면 ended(F-05-R4·R7) ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-000000000008', array['08:00'], false, '2026-12-14 07:00+09'), 30, 'm08 일정 확인 30건');
select is(private.answer_medication_recheck('50000000-0000-0000-0000-000000000008', false, '2026-12-14 12:00+09'), 0, 'F-05-R7 주기 재확인에 "아니오"');
select is((select status::text from public.medications where id = '50000000-0000-0000-0000-000000000008'), 'stopped_by_user', 'F-05-R7 "아니오"면 stopped_by_user');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000008'), 1, 'F-05-R7 "아니오"면 미래 dose를 지우고 지난 1건만 남음');
select is(private.answer_medication_recheck('50000000-0000-0000-0000-000000000009', false, '2026-12-11 10:00+09'), 0, 'F-05-R4 종료 예정일 지난 약에 "아니오"');
select is((select status::text from public.medications where id = '50000000-0000-0000-0000-000000000009'), 'ended', 'F-05-R4 "아니오"면 ended');

-- ── ② 시각을 바꾸면 취소만 된 미래 dose도 그 취소 기록과 함께 지움(놓침으로 남지 않음) ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-000000000004', array['08:00'], false, '2026-12-14 07:00+09'), 30, 'm04 일정 확인 30건');
insert into public.medication_logs (medication_id, dose_id, checked_by, taken_at, canceled_at)
select d.medication_id, d.id, '00000000-0000-0000-0000-00000000000b', '2026-12-14 08:00+09', '2026-12-14 08:10+09'
from public.medication_doses d where d.medication_id = '50000000-0000-0000-0000-000000000004' and d.scheduled_at = '2026-12-20 08:00+09';
select lives_ok($$select private.apply_medication_schedule('50000000-0000-0000-0000-000000000004', array['09:00'], false, '2026-12-16 12:00+09')$$,
  'AC-F05-12 시각 바꾸기(08:00 → 09:00)');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000004' and scheduled_at = '2026-12-20 08:00+09'), 0,
  '② 취소된 체크만 있던 미래 dose(12-20 08:00)도 지움');
select is((select count(*)::int from public.medication_logs where medication_id = '50000000-0000-0000-0000-000000000004'), 0, '② 그 dose의 취소 기록도 함께 지움');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000004' and scheduled_at = '2026-12-20 09:00+09'), 1,
  'AC-F05-12 새 시각(09:00)의 dose로 다시 만들어짐');

-- ── ④ PRN 여부는 저장값만 믿는다 ──
select throws_ok($$select private.apply_medication_schedule('50000000-0000-0000-0000-000000000005', array['08:00'], false, '2026-12-14 07:00+09')$$,
  '22023', null, '④ 필요 시 약(저장 is_prn)을 정시 일정으로 확인하려 하면 거부');
select throws_ok($$select private.apply_medication_schedule('50000000-0000-0000-0000-000000000012', '{}', true, '2026-12-14 07:00+09')$$,
  '22023', null, '④ 정시 약을 PRN이라고 우기면 거부');

-- ── ⑥ extend_doses: 약 하나가 실패해도 나머지는 만들고, 실패는 종류만 남김 ──
select is(private.apply_medication_schedule('50000000-0000-0000-0000-000000000011', array['08:00'], false, '2026-12-14 07:00+09'), 30, 'm11 일정 확인 30건');
select is(private.apply_medication_schedule('50000000-0000-0000-0000-000000000012', array['08:00'], false, '2026-12-14 07:00+09'), 30, 'm12 일정 확인 30건');
create function public.test_fail_dose() returns trigger language plpgsql as $f$
begin
  if new.medication_id = '50000000-0000-0000-0000-000000000011' then raise exception 'test failure'; end if;
  return new;
end;
$f$;
create trigger test_fail_dose before insert on public.medication_doses for each row execute function public.test_fail_dose();
select lives_ok($$select private.extend_doses('2026-12-15 00:05+09')$$, '⑥ 한 약이 실패해도 extend_doses 전체가 실패하지 않음');
drop trigger test_fail_dose on public.medication_doses;
select is((select max(scheduled_at) from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000012'),
  '2027-01-13 08:00+09'::timestamptz, '⑥ 다른 약(m12)은 하루치를 더 만듦');
select is((select max(scheduled_at) from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000011'),
  '2027-01-12 08:00+09'::timestamptz, '⑥ 실패한 약(m11)은 그대로');
select is((select array_agg(kind) from public.ops_alerts), array['extend_doses_failed'], '⑥ 실패는 ops_alerts에 종류만 1건(값 없음)');

-- ── ④ confirm_document가 서버 계획의 is_prn을 저장 ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select lives_ok($$select public.confirm_document('20000000-0000-0000-0000-0000000000f1', '30000000-0000-0000-0000-0000000000f1', '{}',
  '[{"key":0,"record_type":"prescription","occurred_on":"2026-12-14","institution_name":"가상의원","title":"처방","department_code":null,
     "department_raw":null,"department_source":null,"code_system":null,"code":null,"source_field_paths":[]}]',
  '[{"op":"insert","separate_from":null,"line":{"record_key":0,"drug_name_raw":"가상확정PRN","course_start":"2026-12-14","is_prn":true,"status":"active"}},
    {"op":"insert","separate_from":null,"line":{"record_key":0,"drug_name_raw":"가상확정정시","course_start":"2026-12-14","is_prn":false,"status":"active"}}]')$$,
  '④ 편집 가족이 처방전 확정');
reset role;
select is((select array_agg(drug_name_raw || ':' || is_prn order by drug_name_raw) from public.medications where drug_name_raw like '가상확정%'),
  array['가상확정PRN:true', '가상확정정시:false'], '④ 확정 때 PRN 여부가 약에 저장됨');

-- ── 사용자 세션: now() 근처 dose(m13) ──
insert into public.medication_doses (id, medication_id, scheduled_at) values
  ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000013', now() - interval '1 hour'),
  ('60000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000013', now() + interval '1 hour'),
  ('60000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000013', now() + interval '3 hours');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);

-- ① schedules 직접 쓰기 금지(8.5)
select throws_ok($$insert into public.medication_schedules (medication_id, time_of_day, activated_at) values ('50000000-0000-0000-0000-000000000013', '08:00', now())$$,
  '42501', null, '① 편집 가족도 medication_schedules에 직접 insert 불가(set_medication_schedule로만)');
select throws_ok($$update public.medication_schedules set time_of_day = '09:00'$$, '42501', null, '① medication_schedules 직접 update 불가');
select throws_ok($$delete from public.medication_schedules$$, '42501', null, '① medication_schedules 직접 delete 불가');
select is((select count(*)::int from public.medication_schedules where medication_id = '50000000-0000-0000-0000-000000000012'), 1, '① select는 그대로');

-- AC-F05-10: checked_by·taken_at을 사용자가 정할 수 없다
select throws_ok($$insert into public.medication_logs (medication_id, dose_id, checked_by, taken_at)
  values ('50000000-0000-0000-0000-000000000013', '60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000d', now() + interval '1 day')$$,
  '42501', null, 'AC-F05-10 checked_by를 남으로·taken_at을 미래로 넣으면 거부(열 권한)');
-- 열 권한이 풀려도 TR-7이 덮어쓰는지(이 트랜잭션 안에서만 권한을 넓혀 본다)
reset role;
grant insert (checked_by, taken_at, canceled_at) on table public.medication_logs to authenticated;
set local role authenticated;
select lives_ok($$insert into public.medication_logs (medication_id, dose_id, checked_by, taken_at, canceled_at)
  values ('50000000-0000-0000-0000-000000000013', '60000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', '2030-01-01', '2030-01-02')$$,
  'AC-F05-10 열 권한을 넓혀도 insert는 되고');
reset role;
revoke insert (checked_by, taken_at, canceled_at) on table public.medication_logs from authenticated;
select is((select checked_by::text || '/' || (taken_at = now())::text || '/' || coalesce(canceled_at::text, 'null')
  from public.medication_logs where dose_id = '60000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-00000000000b/true/null', 'AC-F05-10 TR-7이 checked_by = 본인, taken_at = 서버 시각, canceled_at = null로 덮어씀');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);

-- ⑤ 예정 2시간 전부터, 복용 중인 약만
select throws_ok($$insert into public.medication_logs (medication_id, dose_id) values ('50000000-0000-0000-0000-000000000013', '60000000-0000-0000-0000-000000000003')$$,
  '22023', null, '⑤ 3시간 뒤 예정 dose는 체크 불가');
select lives_ok($$insert into public.medication_logs (medication_id, dose_id) values ('50000000-0000-0000-0000-000000000013', '60000000-0000-0000-0000-000000000002')$$,
  '⑤ 1시간 뒤 예정 dose는 체크 가능');
select throws_ok($$insert into public.medication_logs (medication_id, dose_id)
  select medication_id, id from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000003' and scheduled_at = '2026-12-15 08:00+09'$$,
  '22023', null, '⑤ 그만둔 약(stopped_by_user)의 dose는 체크 불가');

-- ③ canceled_at은 서버 시각(TR-7)
update public.medication_logs set canceled_at = '2099-01-01' where dose_id = '60000000-0000-0000-0000-000000000002';
select is((select canceled_at from public.medication_logs where dose_id = '60000000-0000-0000-0000-000000000002'), now(),
  '③ 취소 시각을 2099년으로 보내도 서버 시각(now())으로 저장');
update public.medication_logs set canceled_at = null where dose_id = '60000000-0000-0000-0000-000000000002';
select is((select count(*)::int from public.medication_logs where dose_id = '60000000-0000-0000-0000-000000000002' and canceled_at is null), 0,
  'TR-7 취소는 되돌릴 수 없음');

-- 재확인·그만두기 권한(계정 3개 교차)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$select public.stop_medication('50000000-0000-0000-0000-000000000013')$$, '42501', null, '무관 계정은 그만두기 불가');
select throws_ok($$select public.answer_medication_recheck('50000000-0000-0000-0000-000000000013', true)$$, '42501', null, '무관 계정은 재확인 답 불가');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select throws_ok($$select public.stop_medication('50000000-0000-0000-0000-000000000013')$$, '42501', null, '보기 전용 가족은 그만두기 불가');
select throws_ok($$select public.answer_medication_recheck('50000000-0000-0000-0000-000000000013', false)$$, '42501', null, '보기 전용 가족은 재확인 답 불가');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000013'), 3, '보기 전용 가족도 dose 3건을 봄');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select lives_ok($$select public.answer_medication_recheck('50000000-0000-0000-0000-000000000013', true)$$, '편집 가족이 재확인 "예"');
select is(public.stop_medication('50000000-0000-0000-0000-000000000013'), 2,
  'AC-F05-12 편집 가족이 그만두기: 미래 dose 2건(취소만 된 것 포함) 지움');
select is((select count(*)::int from public.medication_doses where medication_id = '50000000-0000-0000-0000-000000000013'), 1, 'AC-F05-12 체크된 지난 dose 1건만 남음');

-- TR-7 다른 표(열 권한을 이 트랜잭션 안에서만 넓혀 트리거만 본다)
reset role;
grant update (birth_date) on table public.profiles to authenticated;
grant update (version) on table public.consents to authenticated;
grant update (status) on table public.documents to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select throws_like($$update public.profiles set birth_date = '1951-01-01' where id = '10000000-0000-0000-0000-00000000000a'$$,
  '%TR-7%', 'TR-7 profiles birth_date는 사용자 세션이 바꿀 수 없음(AC-F07-7과 같은 장치)');
select throws_like($$update public.consents set version = 'v2' where profile_id = '10000000-0000-0000-0000-00000000000a'$$,
  '%TR-7%', 'TR-7 consents는 withdrawn_at 말고 바꿀 수 없음');
select throws_like($$update public.documents set status = 'failed' where id = '20000000-0000-0000-0000-0000000000a1'$$,
  '%TR-7%', 'TR-7 documents status는 워커만');
reset role;
select is((select count(*)::int from public.audit_logs where action in ('medication_recheck_yes', 'medication_stopped')), 2,
  '재확인·그만두기는 감사 기록(값 없음)');

select * from finish();
rollback;
