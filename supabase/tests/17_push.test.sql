-- S4-5 웹 푸시 알림(F-15-R4·R5·R7, 8.5 push_subscriptions·notification_prefs·notification_deliveries, AC-F15-2·5·6).
-- 시각 판정(조용한 시간·놓침 2시간)은 앱 규칙(tests/notify.test.ts, 가짜 시계)이 보고, 여기서는 후보·권한·중복 방지·트리거를 본다.
-- 계정: a 본인, b a의 가족(보기), d a의 가족(보기, 철회 예정), e a의 가족(보기, 권한 행 삭제 예정), c 무관.
begin;
select plan(39);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@example.test'),
  ('00000000-0000-0000-0000-00000000000d', 'd@example.test'),
  ('00000000-0000-0000-0000-00000000000e', 'e@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1950-01-01'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', '무관', '1980-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000d', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000e', true, false, false, false, '00000000-0000-0000-0000-00000000000a'),
  ('10000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000c', true, true, true, true, '00000000-0000-0000-0000-00000000000c');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1');
insert into public.medications (id, profile_id, source_record_ids, drug_name_raw, times_per_day, total_days, instructions_raw, is_prn, course_start, expected_end_date, status, status_confirmed_at) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-00000000000a', '{}', '가상약01', 1, 30, '점심', false, '2026-12-14', '2027-01-12', 'active', '2026-12-14 09:00+09'),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-00000000000a', '{}', '가상약02', 1, 30, '점심', false, '2026-12-14', '2027-01-12', 'stopped_by_user', '2026-12-14 09:00+09');
insert into public.medication_doses (id, medication_id, scheduled_at) values
  ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', '2026-12-16 12:30+09'),
  ('60000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000002', '2026-12-16 12:30+09'),
  ('60000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000001', '2026-12-17 12:30+09');

-- ── push_subscriptions RLS(본인만, update 없음) ──
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values
  ('00000000-0000-0000-0000-00000000000b', 'https://fcm.googleapis.com/fcm/send/b', 'kb', 'ab'),
  ('00000000-0000-0000-0000-00000000000e', 'https://fcm.googleapis.com/fcm/send/e', 'ke', 'ae');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth, user_agent_family) values ('https://fcm.googleapis.com/fcm/send/a', 'ka', 'aa', 'chrome')$$,
  'push_subscriptions 본인 구독 추가(user_id는 기본값 auth.uid())');
select is((select count(*)::int from public.push_subscriptions), 1, 'push_subscriptions 본인 것만 보임(b 구독은 안 보임)');
select throws_ok($$update public.push_subscriptions set p256dh = 'x'$$, '42501', null, 'push_subscriptions update 권한 없음(재구독은 삭제 후 추가)');
select throws_ok($$insert into public.push_subscriptions (endpoint, p256dh, auth) values ('http://push.example.test/x', 'k', 'a')$$,
  '23514', null, 'push_subscriptions https 주소만');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('00000000-0000-0000-0000-00000000000a', 'https://fcm.googleapis.com/fcm/send/c', 'k', 'a')$$,
  '42501', null, '무관 계정 c는 남의 user_id로 구독을 넣을 수 없음(열 권한)');
select is((select count(*)::int from public.push_subscriptions), 0, '무관 계정 c는 구독을 하나도 못 봄');
delete from public.push_subscriptions;
reset role;
select is((select count(*)::int from public.push_subscriptions), 3, '무관 계정 c의 delete는 남의 구독을 지우지 못함');

-- ── notification_prefs RLS(수신자 본인 + 볼 수 있는 프로필) ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$insert into public.notification_prefs (profile_id, kind, enabled) values ('10000000-0000-0000-0000-00000000000a', 'dose', true)$$,
  '본인 a가 자기 프로필 복약 알림을 켬');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
select lives_ok($$insert into public.notification_prefs (profile_id, kind, enabled) values ('10000000-0000-0000-0000-00000000000a', 'missed_dose', true)$$,
  '보기 권한 가족 b가 a 프로필 미복용 알림을 켬');
select is((select count(*)::int from public.notification_prefs), 1, '가족 b는 자기 설정만 보임(a의 설정은 안 보임)');
select throws_ok($$insert into public.notification_prefs (profile_id, recipient_user_id, kind, enabled) values ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'missed_dose', true)$$,
  '42501', null, '가족 b는 남(a)을 수신자로 넣을 수 없음(열 권한)');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select lives_ok($$insert into public.notification_prefs (profile_id, kind, enabled) values ('10000000-0000-0000-0000-00000000000a', 'missed_dose', true)$$,
  '가족 d도 미복용 알림을 켬');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
select lives_ok($$insert into public.notification_prefs (profile_id, kind, enabled) values ('10000000-0000-0000-0000-00000000000a', 'missed_dose', true)$$,
  '가족 e도 미복용 알림을 켬');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
select throws_ok($$insert into public.notification_prefs (profile_id, kind, enabled) values ('10000000-0000-0000-0000-00000000000a', 'missed_dose', true)$$,
  '42501', null, 'F-15-R5 무관 계정 c는 볼 수 없는 프로필의 알림을 켤 수 없음');
select is((select count(*)::int from public.notification_prefs), 0, '무관 계정 c는 설정을 하나도 못 봄');
select throws_ok($$select count(*) from public.notification_deliveries$$, '42501', null, 'notification_deliveries 사용자 권한 없음(워커만)');
select throws_ok($$select * from public.notify_candidates(now())$$, '42501', null, 'notify_candidates 사용자 실행 불가');
select throws_ok($$select public.claim_notification_delivery('60000000-0000-0000-0000-000000000001', 'dose', '00000000-0000-0000-0000-00000000000c', 'dose_v1', now())$$,
  '42501', null, 'claim_notification_delivery 사용자 실행 불가');
reset role;

-- ── 후보(워커): 켠 설정 × 지금 볼 수 있음 × 구독 있음, active 약만 ──
select is((select array_agg(kind::text || ':' || right(recipient_user_id::text, 1) order by kind, recipient_user_id)
  from public.notify_candidates('2026-12-16 14:30+09')),
  array['dose:a', 'missed_dose:b', 'missed_dose:e'], '후보: a 복약, b·e 미복용(d는 구독 없음, 그만둔 약·미래 dose 제외)');
select is((select profile_name || '/' || has_active_log::text || '/' || quiet_start::text || '~' || quiet_end::text
  from public.notify_candidates('2026-12-16 14:30+09') where kind = 'dose'),
  '본인/false/22:00:00~07:00:00', '후보에는 표시 이름·체크 여부·조용한 시간(기본 22:00~07:00)만, 약 이름 없음');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values ('00000000-0000-0000-0000-00000000000d', 'https://fcm.googleapis.com/fcm/send/d', 'kd', 'ad');
select is((select count(*)::int from public.notify_candidates('2026-12-16 14:30+09')), 4, '구독을 만든 d도 후보가 됨');
select is((select count(*)::int from public.notify_candidates('2026-12-16 12:29+09')), 0, '예정 시각 전에는 후보 없음');
select is((select count(*)::int from public.notify_candidates('2026-12-19 01:00+09')), 0, '예정 36시간 뒤에는 후보 없음');

-- ── AC-F15-2: 같은 dose·종류·수신자는 1건 ──
select isnt(public.claim_notification_delivery('60000000-0000-0000-0000-000000000001', 'missed_dose', '00000000-0000-0000-0000-00000000000b', 'missed_dose_v1', '2026-12-16 14:30+09'),
  null, 'AC-F15-2 첫 선점은 발송 기록 id');
select is(public.claim_notification_delivery('60000000-0000-0000-0000-000000000001', 'missed_dose', '00000000-0000-0000-0000-00000000000b', 'missed_dose_v1', '2026-12-16 14:31+09'),
  null, 'AC-F15-2 워커가 다시 돌아도 두 번째 선점은 null');
-- 체크했다가 취소해 다시 놓침이 되어도
insert into public.medication_logs (medication_id, dose_id, taken_at, checked_by, canceled_at) values
  ('50000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '2026-12-16 14:40+09', '00000000-0000-0000-0000-00000000000a', '2026-12-16 14:45+09');
select is(public.claim_notification_delivery('60000000-0000-0000-0000-000000000001', 'missed_dose', '00000000-0000-0000-0000-00000000000b', 'missed_dose_v1', '2026-12-16 14:50+09'),
  null, 'AC-F15-2 체크 취소 뒤 다시 놓침이 되어도 선점 null');
select is((select count(*)::int from public.notification_deliveries where dose_id = '60000000-0000-0000-0000-000000000001' and kind = 'missed_dose'), 1,
  'AC-F15-2 발송 기록은 1건');
select ok(not exists (select 1 from public.notify_candidates('2026-12-16 14:50+09') where kind = 'missed_dose' and recipient_user_id = '00000000-0000-0000-0000-00000000000b'),
  'AC-F15-2 기록이 있는 키는 다음 후보에서 빠짐');
select isnt((select recipient_ref from public.notification_deliveries limit 1), '00000000-0000-0000-0000-00000000000b'::uuid,
  'NFR-07 수신자는 가명(recipient_ref)으로만 기록');
select lives_ok($$select public.finish_notification_delivery((select id from public.notification_deliveries limit 1), 'sent', '2026-12-16 14:30:02+09', 2000)$$,
  '발송 결과 기록');
select is((select status || '/' || latency_ms from public.notification_deliveries limit 1), 'sent/2000', '발송 결과와 지연(ms)만 남음');

-- ── AC-F15-5: 권한 철회 → 설정 비활성, 발송 0건 ──
update public.profile_access set revoked_at = now()
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000d';
select is((select enabled from public.notification_prefs where recipient_user_id = '00000000-0000-0000-0000-00000000000d'), false,
  'AC-F15-5 철회(revoked_at)되면 트리거가 d의 설정을 끔');
delete from public.profile_access
where profile_id = '10000000-0000-0000-0000-00000000000a' and user_id = '00000000-0000-0000-0000-00000000000e';
select is((select enabled from public.notification_prefs where recipient_user_id = '00000000-0000-0000-0000-00000000000e'), false,
  'AC-F15-5 권한 행이 지워지면 트리거가 e의 설정을 끔');
select ok(not exists (select 1 from public.notify_candidates('2026-12-16 14:30+09') where recipient_user_id in ('00000000-0000-0000-0000-00000000000d', '00000000-0000-0000-0000-00000000000e')),
  'AC-F15-5 철회된 가족은 후보 0건');
update public.notification_prefs set enabled = true where recipient_user_id = '00000000-0000-0000-0000-00000000000e';
select is(public.claim_notification_delivery('60000000-0000-0000-0000-000000000001', 'missed_dose', '00000000-0000-0000-0000-00000000000e', 'missed_dose_v1', '2026-12-16 14:30+09'),
  null, 'AC-F15-5 설정이 켜져 있어도 볼 수 없는 수신자는 선점 null(발송 0건)');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
update public.notification_prefs set enabled = true;
reset role;
select is((select enabled from public.notification_prefs where recipient_user_id = '00000000-0000-0000-0000-00000000000d'), false,
  'F-15-R5 철회된 d는 설정을 다시 켤 수 없음(RLS)');

-- ── AC-F15-6: 410 구독 삭제 → 다음 후보에서 빠짐 ──
delete from public.push_subscriptions where endpoint = 'https://fcm.googleapis.com/fcm/send/a';
select ok(not exists (select 1 from public.notify_candidates('2026-12-16 12:31+09') where recipient_user_id = '00000000-0000-0000-0000-00000000000a'),
  'AC-F15-6 구독이 지워진 a는 다음 발송 대상에서 빠짐');

-- ── notify 작업(F-15-R7): 매분 넣기, 멱등 ──
select private.enqueue_notify();
select private.enqueue_notify();
select is((select count(*)::int from public.jobs where kind = 'notify'), 1, 'F-15-R7 notify 작업은 대기 중이면 다시 넣지 않음');
select is((select schedule from cron.job where jobname = 'notify'), '* * * * *', 'F-15-R7 pg_cron 매분 notify');

select * from finish();
rollback;
