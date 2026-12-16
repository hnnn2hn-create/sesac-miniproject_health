-- S1-4 작업 큐·워커 함수(PRD 8.2 jobs, 9장 "작업 큐"·"예약 작업", F-01-R2c ①, F-01-R13, AC-F01-11, E3)
-- pg_net·pg_cron·Vault는 스텁(_stub_supabase.sql)이 호출을 표에 남기는 흉내다. 실제 호출 지연·cron 실행은 클라우드 연결 증분(S-01).
-- PGlite는 연결이 하나라 for update skip locked의 진짜 동시 실행은 볼 수 없다. 여기서는 선점 뒤 다시 집히지 않는 것을 본다.
begin;
select plan(42);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000a', 'a@example.test');
insert into public.profiles (id, account_user_id, display_name, birth_date) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', '본인', '1960-01-01');
insert into public.profile_access (profile_id, user_id, can_view, can_edit, can_notify, is_manager, granted_by) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', true, true, true, true, '00000000-0000-0000-0000-00000000000a');
insert into public.consents (profile_id, granted_by_user_id, type, version) values
  ('10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'sensitive', 'v1');

-- 서류 d1(2쪽, 통과), d2(3쪽, 거부), d3(1쪽, 재시도), d4(1쪽, 죽은 작업), d5·d6(정리 대상 판별)
insert into public.documents (id, profile_id, uploaded_by, document_type, document_type_source, created_at) values
  ('20000000-0000-0000-0000-0000000000d1', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', now()),
  ('20000000-0000-0000-0000-0000000000d2', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', now()),
  ('20000000-0000-0000-0000-0000000000d3', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', now()),
  ('20000000-0000-0000-0000-0000000000d4', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', now()),
  ('20000000-0000-0000-0000-0000000000d5', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', now() - interval '25 hours'),
  ('20000000-0000-0000-0000-0000000000d6', '10000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000a', 'prescription', 'user', now() - interval '1 hour');

insert into public.document_pages (document_id, page_no, storage_path, mask_regions, template_id, mask_confirmed_at)
select d.id, g.n, '10000000-0000-0000-0000-00000000000a/' || d.id || '/' || g.n || '.jpg',
  '[{"x":10,"y":20,"w":100,"h":30,"kind":"rrn"}]'::jsonb, 'kr-prescription-v1', now()
from (values
  ('20000000-0000-0000-0000-0000000000d1'::uuid, 2),
  ('20000000-0000-0000-0000-0000000000d2'::uuid, 3),
  ('20000000-0000-0000-0000-0000000000d3'::uuid, 1),
  ('20000000-0000-0000-0000-0000000000d4'::uuid, 1),
  ('20000000-0000-0000-0000-0000000000d5'::uuid, 1)
) as d(id, pages)
cross join lateral generate_series(1, d.pages) as g(n);
insert into storage.objects (bucket_id, name, owner)
select 'documents', storage_path, '00000000-0000-0000-0000-00000000000a' from public.document_pages;

-- ── pg_cron 일정(UTC) ──
select is((select schedule from cron.job where jobname = 'worker-sweep'), '* * * * *',
  '9장 1분 안전망: worker-sweep 매분');
select is((select schedule from cron.job where jobname = 'purge-stale-upload'), '5 15 * * *',
  '9장 purge_stale_upload: 매일 KST 00:05(UTC 15:05)');
select matches((select command from cron.job where jobname = 'worker-sweep'), 'call_worker',
  'cron 명령에 비밀이 없고 Vault를 읽는 call_worker만 부름');

-- ── Vault 값이 없으면 호출하지 않는다 ──
insert into public.jobs (kind) values ('purge_stale_upload');
select is((select count(*)::int from net._test_calls), 0,
  'Vault에 worker_url·worker_secret이 없으면 pg_net 호출 없음');

select vault.create_secret('http://host.docker.internal:3000/api/internal/jobs', 'worker_url');
select vault.create_secret('test-worker-secret', 'worker_secret');

-- ── enqueue_mask_check → 트리거 → pg_net(문장당 1번) ──
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select lives_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000d1', 2)$$,
  'F-01-R13 2쪽 서류 enqueue');
reset role;

select is((select count(*)::int from net._test_calls), 1,
  '9장 jobs insert 트리거가 워커를 즉시 1번 호출(작업 2건이어도 문장당 1번)');
select is((select url from net._test_calls order by id desc limit 1), 'http://host.docker.internal:3000/api/internal/jobs',
  '호출 주소는 Vault worker_url');
select is((select headers ->> 'Authorization' from net._test_calls order by id desc limit 1), 'Bearer test-worker-secret',
  'S-01 공유 비밀을 Authorization 헤더로 보냄');
select is((select body from net._test_calls order by id desc limit 1), '{"reason": "job_insert"}'::jsonb,
  'NFR-07 호출 본문에는 값 없이 이유만');
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d1' and kind = 'mask_check' and status = 'queued'), 2,
  'AC-F01-11 페이지별 가림 확인 작업 2건');
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d1' and kind = 'extract'), 0,
  'AC-F01-11 가림 확인 전에는 추출 작업 없음');

-- ── 사용자 세션은 워커 함수를 부를 수 없다 ──
set local role authenticated;
select throws_ok($$select * from public.claim_jobs(10, '{mask_check}')$$, '42501', null,
  'NFR-04 사용자 세션은 claim_jobs 불가');
select throws_ok($$select public.mask_check_pass('30000000-0000-0000-0000-000000000000')$$, '42501', null,
  '사용자 세션은 mask_check_pass 불가');
select throws_ok($$select * from public.stale_uploads()$$, '42501', null,
  '사용자 세션은 stale_uploads 불가');
reset role;

-- ── 선점 ──
set local role service_role;
create temp table c1 on commit drop as select * from public.claim_jobs(1, '{mask_check}');
select is((select count(*)::int from c1), 1, '8.2 claim_jobs(1)은 1건만 집음');
select is((select status::text || '/' || attempts from public.jobs where id = (select id from c1)), 'running/1',
  '집은 작업은 running, attempts 1');
select ok((select locked_until > now() from public.jobs where id = (select id from c1)),
  '8.2 locked_until = now() + 5분으로 선점');
select is((select count(*)::int from public.claim_jobs(10, '{mask_check}')), 1,
  '다음 호출은 아직 안 집힌 1건만(선점한 작업은 다시 집히지 않음)');
select is((select count(*)::int from public.claim_jobs(10, '{mask_check}')), 0,
  '세 번째 호출은 0건(같은 작업 처리 1회)');
select is((select status::text from public.jobs where kind = 'purge_stale_upload'), 'queued',
  'kind 필터: mask_check만 집으면 purge 작업은 그대로');

-- ── 가림 확인 통과 → 마지막 쪽에서 추출 작업 1건 ──
select lives_ok($$select public.mask_check_pass((select id from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d1' and page_no = 1))$$,
  'F-01-R2c 1쪽 통과');
select is((select status::text from public.documents where id = '20000000-0000-0000-0000-0000000000d1'), 'verifying',
  '1쪽만 통과하면 서류는 아직 verifying');
select lives_ok($$select public.mask_check_pass((select id from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d1' and page_no = 2))$$,
  'F-01-R2c 2쪽 통과');
select is((select status::text || '/' || identifier_masked from public.documents where id = '20000000-0000-0000-0000-0000000000d1'), 'extracting/true',
  'TR-4 모든 쪽 통과 → identifier_masked = true, extracting');
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d1' and kind = 'extract'), 1,
  'AC-F01-11 모든 쪽 확인 뒤 서류 단위 추출 작업 1건');
select throws_ok($$select public.mask_check_pass((select id from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d1' and page_no = 1))$$,
  'P0001', null, '끝난 작업은 다시 통과 처리 불가');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select is(public.can_view_page((select id from public.document_pages where document_id = '20000000-0000-0000-0000-0000000000d1' and page_no = 1)),
  '10000000-0000-0000-0000-00000000000a/20000000-0000-0000-0000-0000000000d1/1.jpg',
  '8.5 가림 확인을 통과한 쪽만 can_view_page가 경로를 돌려줌');
select lives_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000d2', 3)$$, 'd2 3쪽 enqueue');
select lives_ok($$select public.enqueue_mask_check('20000000-0000-0000-0000-0000000000d3', 1)$$, 'd3 1쪽 enqueue');
reset role;

-- ── 거부: 서류 failed, 남은 작업 건너뜀, 추출 0건 ──
set local role service_role;
select lives_ok($$
  select public.mask_check_reject(c.id, 'mask_check_failed')
  from public.claim_jobs(10, '{mask_check}') c
  where c.document_id = '20000000-0000-0000-0000-0000000000d2' and c.page_no = 1
$$, 'AC-F01-12 칠하지 않은 쪽 거부');
select is((select status::text || '/' || failure_code::text from public.documents where id = '20000000-0000-0000-0000-0000000000d2'),
  'failed/mask_check_failed', 'AC-F01-12 서류는 failed(mask_check_failed)');
select is((select count(*)::int from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d2' and kind = 'extract'), 0,
  'AC-F01-12 추출 작업 0건');
select throws_ok($$select public.mask_check_reject('30000000-0000-0000-0000-000000000000', 'extract_failed')$$,
  '22023', null, '가림 확인 거부 사유는 mask_check_failed·file_check_failed만');

-- ── 죽은 작업(locked_until 지남)은 다시 집는다 ──
reset role;
update public.jobs set locked_until = now() - interval '1 second'
  where document_id = '20000000-0000-0000-0000-0000000000d2' and page_no = 2;
set local role service_role;
select is((select page_no from public.claim_jobs(10, '{mask_check}') where document_id = '20000000-0000-0000-0000-0000000000d2'), 2,
  '8.2 running인데 locked_until이 지난 작업만 다시 집음');

-- ── 재시도 1회(E3): d3 작업은 위 claim에서 이미 running(attempts 1) ──
select is(public.fail_job((select id from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d3'), 'storage_read_failed'),
  null::uuid, 'E3 첫 실패는 다시 대기(queued)로');
reset role;
update public.jobs set run_after = now() where document_id = '20000000-0000-0000-0000-0000000000d3';
set local role service_role;
select is((select attempts from public.claim_jobs(10, '{mask_check}') where document_id = '20000000-0000-0000-0000-0000000000d3'), 2,
  '재시도로 다시 집으면 attempts 2');
select is(public.fail_job((select id from public.jobs where document_id = '20000000-0000-0000-0000-0000000000d3'), 'storage_read_failed'),
  '10000000-0000-0000-0000-00000000000a'::uuid, 'E3 두 번째 실패는 끝(객체를 지우도록 profile_id를 돌려줌)');
select is((select status::text || '/' || failure_code::text from public.documents where id = '20000000-0000-0000-0000-0000000000d3'),
  'failed/mask_check_failed', '가림 확인을 끝내 못 하면 서류도 failed');
select throws_ok($$select public.fail_job('30000000-0000-0000-0000-000000000000', 'Bad value 900101')$$,
  '22023', null, 'NFR-07 오류 기록은 코드만(값이 섞인 문자열 거부)');

-- ── purge_stale_upload: 24시간 넘은 uploaded만 ──
select is(array(select document_id::text from public.stale_uploads()), array['20000000-0000-0000-0000-0000000000d5'],
  '9장 24시간 넘게 uploaded인 서류만 정리 대상');
select is(public.delete_stale_upload('20000000-0000-0000-0000-0000000000d6'), false, '24시간이 안 된 서류는 지우지 않음');
select is(public.delete_stale_upload('20000000-0000-0000-0000-0000000000d5'), true, '정리 대상 서류 행 삭제(페이지 행도 함께)');
reset role;

select * from finish();
rollback;
