-- S1-4 작업 큐·워커·가림 확인(PRD 9장 "예약 작업"·"작업 큐", 8.2 jobs, F-01-R1 ②, F-01-R2c ①, F-01-R13, AC-F01-11).
-- ① jobs insert 트리거 → pg_net으로 워커(/api/internal/jobs) 즉시 호출
-- ② pg_cron 1분 안전망(놓친 작업 줍기)과 매일 KST 00:05 purge_stale_upload 작업 넣기
-- ③ 워커 전용 함수: 선점(for update skip locked + locked_until), 가림 확인 통과·거부, 재시도 1회, 미완료 업로드 정리
-- 워커 주소·공유 비밀은 Vault(worker_url·worker_secret)에 환경마다 따로 넣는다(마이그레이션 밖:
-- supabase/vault/setup-worker-secrets.sql). 값이 없으면 호출하지 않고 cron 안전망도 조용히 넘어간다.
-- 워커 함수는 service_role에만 실행 권한을 준다(사용자 세션은 부를 수 없음).

-- ---------------------------------------------------------------------------
-- 확장: 실제 Supabase에만 있다. 테스트 DB(PGlite)는 supabase/tests/_stub_supabase.sql의 흉내 함수를 쓴다.
-- ---------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 워커 호출(트리거·cron 공통). 본문에는 값 없이 호출 이유만 넣는다(NFR-07).
-- ---------------------------------------------------------------------------

create function private.call_worker(p_reason text)
returns bigint
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'worker_url';
  select s.decrypted_secret into v_secret from vault.decrypted_secrets s where s.name = 'worker_secret';
  if v_url is null or v_secret is null then
    return null;
  end if;
  -- 요청은 트랜잭션이 커밋된 뒤에 나간다(pg_net). 작업 행이 보인 뒤에 워커가 깨어난다.
  return net.http_post(
    url := v_url,
    body := jsonb_build_object('reason', p_reason),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    timeout_milliseconds := 5000
  );
end;
$$;
revoke all on function private.call_worker(text) from public;

create function private.jobs_call_worker()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform private.call_worker('job_insert');
  return null;
end;
$$;
revoke all on function private.jobs_call_worker() from public;

-- 문장 단위: enqueue_mask_check가 10건을 넣어도 호출은 1번(워커가 한 번에 여러 건을 처리한다)
create trigger jobs_call_worker
  after insert on public.jobs
  for each statement execute function private.jobs_call_worker();

-- ---------------------------------------------------------------------------
-- 선점(8.2): queued이고 run_after가 지났거나, running인데 locked_until이 지난(죽은) 작업.
-- 동시에 불려도 for update skip locked라 한 작업은 한 워커만 집는다. 집을 때 attempts를 1 올린다.
-- ---------------------------------------------------------------------------

create function public.claim_jobs(p_limit int, p_kinds public.job_kind[])
returns setof public.jobs
language sql security definer set search_path = ''
as $$
  with picked as (
    select j.id
    from public.jobs j
    where j.kind = any (p_kinds)
      and (
        (j.status = 'queued' and j.run_after <= now())
        or (j.status = 'running' and j.locked_until < now())
      )
    order by j.run_after, j.created_at
    limit greatest(p_limit, 0)
    for update skip locked
  )
  update public.jobs j
  set status = 'running', locked_until = now() + interval '5 minutes', attempts = j.attempts + 1
  from picked
  where j.id = picked.id
  returning j.*
$$;

-- ---------------------------------------------------------------------------
-- 가림 확인 통과(F-01-R2c ①): 페이지 masked_at. 모든 페이지가 통과하면 identifier_masked = true,
-- status = extracting, 서류 단위 extract 작업 1건(AC-F01-11). 서류 행을 잠가 두 페이지가 동시에 끝나도 1건만 생긴다.
-- ---------------------------------------------------------------------------

create function public.mask_check_pass(p_job_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_job public.jobs;
  v_status public.document_status;
begin
  select * into v_job from public.jobs j
  where j.id = p_job_id and j.kind = 'mask_check' and j.status = 'running';
  if not found then
    raise exception 'mask_check_pass: 처리 중인 가림 확인 작업이 아닙니다' using errcode = 'P0001';
  end if;

  select d.status into v_status from public.documents d where d.id = v_job.document_id for update;

  update public.jobs set status = 'done', locked_until = null, last_error_code = null where id = p_job_id;

  -- 이미 실패(다른 페이지 거부)했거나 정리된 서류는 바꾸지 않는다.
  if v_status is distinct from 'verifying' then
    return;
  end if;

  update public.document_pages
  set masked_at = now()
  where document_id = v_job.document_id and page_no = v_job.page_no and masked_at is null;

  if not exists (
    select 1 from public.document_pages dp
    where dp.document_id = v_job.document_id and dp.masked_at is null
  ) then
    update public.documents
    set identifier_masked = true, status = 'extracting'
    where id = v_job.document_id;

    insert into public.jobs (kind, document_id)
    select 'extract', v_job.document_id
    where not exists (
      select 1 from public.jobs j where j.document_id = v_job.document_id and j.kind = 'extract'
    );
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 가림 확인·파일 검사 거부(F-01-R1 ②, F-01-R2c ①). 워커가 객체를 먼저 지운 뒤 부른다.
-- 서류는 failed(사유 코드), 이 작업은 failed, 남은 대기 작업은 done(서류 실패로 건너뜀).
-- ---------------------------------------------------------------------------

create function public.mask_check_reject(p_job_id uuid, p_code public.document_failure_code)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_job public.jobs;
begin
  if p_code not in ('mask_check_failed', 'file_check_failed') then
    raise exception 'mask_check_reject: 가림 확인 사유 코드가 아닙니다' using errcode = '22023';
  end if;

  select * into v_job from public.jobs j
  where j.id = p_job_id and j.kind = 'mask_check' and j.status = 'running';
  if not found then
    raise exception 'mask_check_reject: 처리 중인 가림 확인 작업이 아닙니다' using errcode = 'P0001';
  end if;

  perform 1 from public.documents d where d.id = v_job.document_id for update;

  update public.documents
  set status = 'failed', failure_code = p_code, identifier_masked = false
  where id = v_job.document_id and status = 'verifying';

  update public.jobs
  set status = 'failed', locked_until = null, last_error_code = p_code::text
  where id = p_job_id;

  update public.jobs
  set status = 'done', last_error_code = 'document_failed'
  where document_id = v_job.document_id and kind = 'mask_check' and status = 'queued';
end;
$$;

-- ---------------------------------------------------------------------------
-- 일반 작업 완료와 실패(E3: 작업당 1회 재시도). 두 번째 실패면 failed로 끝내고,
-- 가림 확인 작업이면 서류도 failed(mask_check_failed)로 둔다. 그때 서류의 profile_id를 돌려주어
-- 워커가 남은 객체를 지우게 한다(재시도면 null).
-- ---------------------------------------------------------------------------

create function public.complete_job(p_job_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  update public.jobs set status = 'done', locked_until = null, last_error_code = null
  where id = p_job_id and status = 'running'
$$;

create function public.fail_job(p_job_id uuid, p_error_code text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_job public.jobs;
  v_profile uuid;
begin
  if p_error_code !~ '^[a-z_]{1,40}$' then
    raise exception 'fail_job: 오류 코드는 영문 소문자·밑줄만 씁니다(값 기록 금지)' using errcode = '22023';
  end if;

  select * into v_job from public.jobs j where j.id = p_job_id and j.status = 'running' for update;
  if not found then
    return null;
  end if;

  if v_job.attempts < 2 then
    update public.jobs
    set status = 'queued', locked_until = null, run_after = now() + interval '30 seconds', last_error_code = p_error_code
    where id = p_job_id;
    return null;
  end if;

  update public.jobs set status = 'failed', locked_until = null, last_error_code = p_error_code where id = p_job_id;

  if v_job.kind = 'mask_check' then
    update public.documents
    set status = 'failed', failure_code = 'mask_check_failed', identifier_masked = false
    where id = v_job.document_id and status = 'verifying'
    returning profile_id into v_profile;

    update public.jobs
    set status = 'done', last_error_code = 'document_failed'
    where document_id = v_job.document_id and kind = 'mask_check' and status = 'queued';
  end if;
  return v_profile;
end;
$$;

-- ---------------------------------------------------------------------------
-- purge_stale_upload(9장): 24시간 넘게 uploaded에 머문 서류. 워커가 객체를 먼저 지운 뒤 행을 지운다(8.5 documents delete).
-- ---------------------------------------------------------------------------

create function public.stale_uploads()
returns table (document_id uuid, profile_id uuid)
language sql stable security definer set search_path = ''
as $$
  select d.id, d.profile_id
  from public.documents d
  where d.status = 'uploaded' and d.created_at < now() - interval '24 hours'
  order by d.created_at
  limit 100
$$;

create function public.delete_stale_upload(p_document_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.documents d
  where d.id = p_document_id and d.status = 'uploaded' and d.created_at < now() - interval '24 hours';
  return found;
end;
$$;

-- 매일 KST 00:05 작업 넣기. 이미 대기 중이면 다시 넣지 않는다(멱등).
create function private.enqueue_daily_purge()
returns void
language sql security definer set search_path = ''
as $$
  insert into public.jobs (kind)
  select 'purge_stale_upload'
  where not exists (
    select 1 from public.jobs j where j.kind = 'purge_stale_upload' and j.status in ('queued', 'running')
  )
$$;
revoke all on function private.enqueue_daily_purge() from public;

-- 워커 함수: service_role만
revoke all on function public.claim_jobs(int, public.job_kind[]) from public, anon, authenticated;
revoke all on function public.mask_check_pass(uuid) from public, anon, authenticated;
revoke all on function public.mask_check_reject(uuid, public.document_failure_code) from public, anon, authenticated;
revoke all on function public.complete_job(uuid) from public, anon, authenticated;
revoke all on function public.fail_job(uuid, text) from public, anon, authenticated;
revoke all on function public.stale_uploads() from public, anon, authenticated;
revoke all on function public.delete_stale_upload(uuid) from public, anon, authenticated;
grant execute on function
  public.claim_jobs(int, public.job_kind[]),
  public.mask_check_pass(uuid),
  public.mask_check_reject(uuid, public.document_failure_code),
  public.complete_job(uuid),
  public.fail_job(uuid, text),
  public.stale_uploads(),
  public.delete_stale_upload(uuid)
to service_role;

-- ---------------------------------------------------------------------------
-- pg_cron(UTC 기준). 같은 이름으로 다시 부르면 일정이 바뀐다(멱등).
-- ---------------------------------------------------------------------------

select cron.schedule('worker-sweep', '* * * * *', $$select private.call_worker('cron')$$);
select cron.schedule('purge-stale-upload', '5 15 * * *', $$select private.enqueue_daily_purge()$$);
