-- S2-1 서류 단위 추출 작업(PRD F-01-R12·R13, F-01-R2c ②, 5.3.4 M-01, 8.2 extractions·extraction_fields, 8.4 precheck_extraction,
-- 8.10 V-01~V-07·M-04, E2·E3, NFR-18). 워커 흐름:
--   begin_extraction(작업) → precheck_extraction(행) → [외부 LLM 호출] → 주민등록번호 형식 검사 → finish_extraction 또는 reject_extraction_identifier
-- ① extractions 행은 LLM 호출 전에 pending으로 먼저 넣는다(TR-4·TR-5 검사). 재시도는 같은 작업(job_id unique)의 같은 행을 다시 쓴다.
-- ② LLM 호출 직전에 precheck_extraction이 동의·가림·삭제 요청을 다시 본다(재시도 포함, AC-F01-16).
-- ③ 결과의 필드 값은 extraction_fields에 저장한다. 검증(V-01~V-05)은 워커 코드(lib/extraction/validate.ts)가 계산해 넘기고,
--    DB를 봐야 하는 V-06(중복 서류)은 finish_extraction이 계산한다. V-07은 Q-32 전까지 실행하지 않는다.
-- ④ 주민등록번호 형식이 보이면 필드를 저장하지 않고 모든 페이지를 숨기며 감사 기록과 운영자 경보(ops_alerts)를 남긴다(AC-F01-20).
-- 워커 함수는 service_role에만 실행 권한을 준다.

-- ---------------------------------------------------------------------------
-- 열거형·열
-- ---------------------------------------------------------------------------

create type public.field_absent_reason as enum ('not_on_document', 'unreadable', 'masked');
create type public.field_risk_tier as enum ('critical', 'standard');
create type public.field_validation_status as enum ('pass', 'fail', 'not_applicable');

-- 실패 사유 코드(값 없음), 원가 계측(NFR-18: 토큰 수 × 단가). 값·본문은 넣지 않는다.
alter table public.extractions
  add column error_code text check (error_code is null or error_code ~ '^[a-z_]{1,40}$'),
  add column input_tokens int check (input_tokens is null or input_tokens >= 0),
  add column output_tokens int check (output_tokens is null or output_tokens >= 0),
  add column cost_usd numeric(10, 6) check (cost_usd is null or cost_usd >= 0),
  add column updated_at timestamptz not null default now();

-- ---------------------------------------------------------------------------
-- extraction_fields(8.2). 값은 value_json(원본)과 confirmed_value_json(사용자 수정, S2-2)으로 나눈다.
-- ---------------------------------------------------------------------------

create table public.extraction_fields (
  id uuid primary key default gen_random_uuid(),
  extraction_id uuid not null references public.extractions (id) on delete cascade,
  -- 예: items[0].drug_name, amounts.total_paid, issued_at
  field_path text not null check (field_path ~ '^[a-z_]+(\[[0-9]+\])?(\.[a-z_]+(\[[0-9]+\])?)*$'),
  value_json jsonb,
  confirmed_value_json jsonb,
  absent_reason public.field_absent_reason,
  confidence numeric(3, 2) not null check (confidence between 0 and 1),
  risk_tier public.field_risk_tier not null,
  validation_status public.field_validation_status not null,
  needs_attention boolean not null,
  source_page int not null check (source_page between 1 and 10),
  bbox jsonb check (bbox is null or (jsonb_typeof(bbox) = 'array' and jsonb_array_length(bbox) = 4)),
  confirmed_by uuid references auth.users (id) on delete set null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (extraction_id, field_path)
);

alter table public.extraction_fields enable row level security;
revoke all on table public.extraction_fields from public, anon, authenticated;

-- select는 상위 서류 viewable(extractions_select와 같은 조건). 쓰기는 워커 함수만(수동 입력·확인은 S2-2에서 연다).
grant select on table public.extraction_fields to authenticated;
create policy extraction_fields_select on public.extraction_fields
  for select to authenticated
  using (exists (
    select 1
    from public.extractions e
    join public.documents d on d.id = e.document_id
    where e.id = extraction_id
      and d.profile_id in (select private.viewable_profile_ids())
  ));

-- ---------------------------------------------------------------------------
-- 운영자 경보(R-06, 11.3). 외부 알림 서비스는 쓰지 않는다(ST-9): 운영자가 이 표와 서버 로그의 경보 코드를 본다.
-- 값·이름·번호는 넣지 않는다. 사용자 정책 없음(service_role만).
-- ---------------------------------------------------------------------------

create table public.ops_alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind ~ '^[a-z_]{1,40}$'),
  document_id uuid references public.documents (id) on delete set null,
  created_at timestamptz not null default now(),
  acknowledged_at timestamptz
);
alter table public.ops_alerts enable row level security;
revoke all on table public.ops_alerts from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- precheck_extraction(8.4): LLM 호출 직전 재검사. TR-4(가림 완료)·TR-5(sensitive + 외부 처리면 overseas_transfer)·
-- 삭제 요청(F-11-R4). TR-6(14세 유예)은 관리 프로필(Stage 6)과 함께 더한다.
-- ---------------------------------------------------------------------------

create function public.precheck_extraction(p_extraction_id uuid)
returns table (ok boolean, reason text)
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_ext public.extractions;
  v_doc public.documents;
  v_deletion timestamptz;
begin
  select * into v_ext from public.extractions e where e.id = p_extraction_id;
  if not found then
    return query select false, 'not_found'::text;
    return;
  end if;
  select * into v_doc from public.documents d where d.id = v_ext.document_id;
  select p.deletion_requested_at into v_deletion from public.profiles p where p.id = v_doc.profile_id;

  if v_deletion is not null then
    return query select false, 'deletion_requested'::text;
  elsif not v_doc.identifier_masked or exists (
    select 1 from public.document_pages dp
    where dp.document_id = v_doc.id and (dp.masked_at is null or dp.hidden_at is not null)
  ) then
    return query select false, 'not_masked'::text;
  elsif not private.has_subject_consent(v_doc.profile_id, 'sensitive') then
    return query select false, 'no_sensitive_consent'::text;
  elsif v_ext.provider <> 'manual' and not private.has_subject_consent(v_doc.profile_id, 'overseas_transfer') then
    return query select false, 'no_overseas_consent'::text;
  else
    return query select true, null::text;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- begin_extraction: 추출 작업의 extractions 행을 준비한다(F-01-R12 ①).
--   skip   : 서류가 extracting이 아님(이미 끝났거나 실패·삭제됨) → 작업 완료
--   manual : 외부 처리 동의(overseas_transfer)가 없음 → LLM 호출 없이 서류를 manual로(E2, AC-F01-2)
--   ok     : pending 행 id(첫 시도는 insert, 재시도는 같은 행)
-- ---------------------------------------------------------------------------

create function public.begin_extraction(
  p_job_id uuid,
  p_provider text,
  p_model_id text,
  p_prompt_version text,
  p_schema_version text
)
returns table (outcome text, extraction_id uuid, document_id uuid, profile_id uuid, document_type public.document_type)
language plpgsql security definer set search_path = ''
as $$
declare
  v_job public.jobs;
  v_doc public.documents;
  v_ext_id uuid;
begin
  if p_provider = 'manual' then
    raise exception 'begin_extraction: 워커 추출은 manual이 아닙니다' using errcode = '22023';
  end if;

  select * into v_job from public.jobs j where j.id = p_job_id and j.kind = 'extract' and j.status = 'running';
  if not found then
    raise exception 'begin_extraction: 처리 중인 추출 작업이 아닙니다' using errcode = 'P0001';
  end if;

  select * into v_doc from public.documents d where d.id = v_job.document_id for update;
  if not found or v_doc.status <> 'extracting' then
    -- 할 일이 없다: 작업을 끝낸다(잠금이 풀려 다시 집히지 않게).
    update public.jobs set status = 'done', locked_until = null, last_error_code = 'document_not_extracting'
    where id = p_job_id;
    return query select 'skip'::text, null::uuid, v_job.document_id, v_doc.profile_id, v_doc.document_type;
    return;
  end if;

  select e.id into v_ext_id from public.extractions e where e.job_id = p_job_id;

  if v_ext_id is null then
    -- 동의가 없으면 행을 만들지 않고(TR-5 예외로 재시도·실패가 되지 않게) 수동 입력으로 보낸다(E2).
    if not private.has_subject_consent(v_doc.profile_id, 'sensitive')
      or not private.has_subject_consent(v_doc.profile_id, 'overseas_transfer') then
      update public.documents set status = 'manual' where id = v_doc.id;
      update public.jobs set status = 'done', locked_until = null, last_error_code = 'manual_no_consent'
      where id = p_job_id;
      return query select 'manual'::text, null::uuid, v_doc.id, v_doc.profile_id, v_doc.document_type;
      return;
    end if;
    -- TR-4·TR-5가 여기서 다시 검사한다.
    insert into public.extractions (document_id, job_id, provider, model_id, prompt_version, schema_version)
    values (v_doc.id, p_job_id, p_provider, p_model_id, p_prompt_version, p_schema_version)
    returning id into v_ext_id;
  end if;

  return query
    select 'ok'::text, v_ext_id, v_doc.id, v_doc.profile_id, v_doc.document_type;
end;
$$;

-- 추출에 보낼 페이지(가림 확인 통과, 숨김 아님). 경로만 돌려준다.
create function public.extraction_pages(p_extraction_id uuid)
returns table (page_no int, storage_path text)
language sql stable security definer set search_path = ''
as $$
  select dp.page_no, dp.storage_path
  from public.extractions e
  join public.document_pages dp on dp.document_id = e.document_id
  where e.id = p_extraction_id and dp.masked_at is not null and dp.hidden_at is null
  order by dp.page_no
$$;

-- ---------------------------------------------------------------------------
-- precheck 거부(AC-F01-16): LLM을 부르지 않았다. 행은 failed(사유), 동의 문제면 서류를 manual로(E2),
-- 삭제 요청·가림 문제면 서류는 그대로 두고 작업만 끝낸다.
-- ---------------------------------------------------------------------------

create function public.block_extraction(p_extraction_id uuid, p_job_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_doc_id uuid;
begin
  if p_reason !~ '^[a-z_]{1,30}$' then
    raise exception 'block_extraction: 사유 코드 형식' using errcode = '22023';
  end if;
  update public.extractions
  set status = 'failed', error_code = 'precheck_' || p_reason, updated_at = now()
  where id = p_extraction_id and status = 'pending'
  returning document_id into v_doc_id;

  if p_reason in ('no_overseas_consent', 'no_sensitive_consent') then
    update public.documents set status = 'manual' where id = v_doc_id and status = 'extracting';
  end if;

  update public.jobs set status = 'done', locked_until = null, last_error_code = 'precheck_' || p_reason
  where id = p_job_id and status = 'running';
end;
$$;

-- ---------------------------------------------------------------------------
-- finish_extraction: 결과 저장(F-01-R12 ④). 한 트랜잭션에서 필드 insert, 행 done, 서류 needs_review, 작업 done.
-- p_fields: [{field_path, value_json, absent_reason, confidence, risk_tier, validation_status, needs_attention, source_page, bbox}]
-- V-06(중복 서류)은 여기서 계산해 validation_report.duplicate_document_id에 넣는다.
-- 반환: 중복으로 보이는 확정 서류 id(없으면 null).
-- ---------------------------------------------------------------------------

create function public.finish_extraction(
  p_extraction_id uuid,
  p_job_id uuid,
  p_document_type public.document_type,
  p_issued_at date,
  p_institution text,
  p_raw_json jsonb,
  p_validation_report jsonb,
  p_fields jsonb,
  p_latency_ms int,
  p_input_tokens int,
  p_output_tokens int,
  p_cost_usd numeric
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_ext public.extractions;
  v_doc public.documents;
  v_dup uuid;
begin
  if p_document_type = 'other' then
    raise exception 'finish_extraction: 추출 유형이 아닙니다' using errcode = '22023';
  end if;
  select * into v_ext from public.extractions e where e.id = p_extraction_id and e.status = 'pending' for update;
  if not found or v_ext.job_id is distinct from p_job_id then
    raise exception 'finish_extraction: 대기 중인 추출 행이 아닙니다' using errcode = 'P0001';
  end if;
  select * into v_doc from public.documents d where d.id = v_ext.document_id for update;

  -- LLM 호출 중에 삭제 요청이 들어왔으면 결과를 저장하지 않는다(F-11-R4). 원가는 남긴다.
  if exists (select 1 from public.profiles p where p.id = v_doc.profile_id and p.deletion_requested_at is not null) then
    update public.extractions
    set status = 'failed', error_code = 'deletion_requested', latency_ms = p_latency_ms,
        input_tokens = p_input_tokens, output_tokens = p_output_tokens, cost_usd = p_cost_usd, updated_at = now()
    where id = p_extraction_id;
    update public.jobs set status = 'done', locked_until = null, last_error_code = 'deletion_requested'
    where id = p_job_id and status = 'running';
    return null;
  end if;

  -- V-06: 같은 프로필·기관·발행일·유형으로 확정된 다른 서류
  select d.id into v_dup
  from public.documents d
  where d.profile_id = v_doc.profile_id
    and d.id <> v_doc.id
    and d.status = 'confirmed'
    and d.document_type = p_document_type
    and d.issued_at = p_issued_at
    and d.institution_name = p_institution
  order by d.created_at
  limit 1;

  insert into public.extraction_fields (
    extraction_id, field_path, value_json, absent_reason, confidence, risk_tier,
    validation_status, needs_attention, source_page, bbox
  )
  select
    p_extraction_id,
    f.field_path,
    f.value_json,
    f.absent_reason,
    f.confidence,
    f.risk_tier,
    f.validation_status,
    f.needs_attention,
    f.source_page,
    f.bbox
  from jsonb_to_recordset(p_fields) as f(
    field_path text,
    value_json jsonb,
    absent_reason public.field_absent_reason,
    confidence numeric,
    risk_tier public.field_risk_tier,
    validation_status public.field_validation_status,
    needs_attention boolean,
    source_page int,
    bbox jsonb
  );

  update public.extractions
  set status = 'done',
      error_code = null,
      raw_json = p_raw_json,
      validation_report = coalesce(p_validation_report, '{}'::jsonb)
        || jsonb_build_object('duplicate_document_id', v_dup),
      latency_ms = p_latency_ms,
      input_tokens = p_input_tokens,
      output_tokens = p_output_tokens,
      cost_usd = p_cost_usd,
      updated_at = now()
  where id = p_extraction_id;

  -- 모델이 분류한 유형(F-01-R4, 사용자가 이후 바꿀 수 있음)과 발행일·기관
  update public.documents
  set status = 'needs_review',
      document_type = p_document_type,
      document_type_source = 'model',
      issued_at = p_issued_at,
      institution_name = p_institution
  where id = v_doc.id and status = 'extracting';

  update public.jobs set status = 'done', locked_until = null, last_error_code = null
  where id = p_job_id and status = 'running';

  return v_dup;
end;
$$;

-- ---------------------------------------------------------------------------
-- reject_extraction_identifier(F-01-R2c ②, AC-F01-20): 결과에 주민등록번호 형식이 보였다.
-- 필드·원출력을 저장하지 않는다(raw_json null). 행 failed(identifier_detected), 서류 failed(identifier_detected),
-- 모든 페이지 hidden_at, 감사 기록(system), 운영자 경보 1건. 원가는 남긴다(이미 호출함).
-- ---------------------------------------------------------------------------

create function public.reject_extraction_identifier(
  p_extraction_id uuid,
  p_job_id uuid,
  p_latency_ms int,
  p_input_tokens int,
  p_output_tokens int,
  p_cost_usd numeric
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_ext public.extractions;
  v_doc public.documents;
begin
  select * into v_ext from public.extractions e where e.id = p_extraction_id and e.status = 'pending' for update;
  if not found or v_ext.job_id is distinct from p_job_id then
    raise exception 'reject_extraction_identifier: 대기 중인 추출 행이 아닙니다' using errcode = 'P0001';
  end if;
  select * into v_doc from public.documents d where d.id = v_ext.document_id for update;

  update public.extractions
  set status = 'failed', error_code = 'identifier_detected', raw_json = null, validation_report = null,
      latency_ms = p_latency_ms, input_tokens = p_input_tokens, output_tokens = p_output_tokens,
      cost_usd = p_cost_usd, updated_at = now()
  where id = p_extraction_id;

  update public.documents
  set status = 'failed', failure_code = 'identifier_detected'
  where id = v_doc.id;

  update public.document_pages set hidden_at = now()
  where document_id = v_doc.id and hidden_at is null;

  perform private.write_audit('system', null, v_doc.profile_id, 'identifier_detected', 'document:' || v_doc.id::text);
  insert into public.ops_alerts (kind, document_id) values ('identifier_detected', v_doc.id);

  update public.jobs set status = 'done', locked_until = null, last_error_code = 'identifier_detected'
  where id = p_job_id and status = 'running';
end;
$$;

-- ---------------------------------------------------------------------------
-- fail_job 확장(E3, M-01 실패): 추출 작업이 두 번째로 실패하면 행 failed, 서류 failed(extract_failed) → 수동 입력 안내.
-- 첫 실패는 재시도(같은 행 재사용). 가림 확인 작업 동작은 S1-4와 같다.
-- 비재시도 실패(p_final = true, 예: 추출 모듈 미설정)는 시도 횟수와 상관없이 바로 끝낸다.
-- ---------------------------------------------------------------------------

drop function public.fail_job(uuid, text);

create function public.fail_job(p_job_id uuid, p_error_code text, p_final boolean default false)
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

  if v_job.attempts < 2 and not p_final then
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
  elsif v_job.kind = 'extract' then
    update public.extractions
    set status = 'failed', error_code = p_error_code, updated_at = now()
    where job_id = p_job_id and status = 'pending';

    update public.documents
    set status = 'failed', failure_code = 'extract_failed'
    where id = v_job.document_id and status = 'extracting';
    -- 추출 실패는 객체를 지우지 않는다(수동 입력 화면에서 원본 페이지를 본다). v_profile은 null로 둔다.
  end if;
  return v_profile;
end;
$$;

-- ---------------------------------------------------------------------------
-- save_manual_extraction(F-01-R7, E2, AC-F01-15): 수동 입력을 같은 형식으로 저장한다(사용자 세션, 편집 권한 필요).
-- extractions(provider·model_id·prompt_version = manual, job_id null, done) + extraction_fields. 외부 LLM은 관여하지 않는다.
-- TR-4·TR-5가 insert에서 다시 검사한다(manual 행에는 overseas_transfer를 보지 않음). 사람이 넣은 값이라 confidence 1.
-- 서류 상태는 바꾸지 않는다: 확인·기록 반영은 S2-2 확인 화면이 한다.
-- p_fields: [{field_path, value_json, absent_reason, risk_tier, validation_status, needs_attention, source_page}]
-- ---------------------------------------------------------------------------

create function public.save_manual_extraction(p_document_id uuid, p_schema_version text, p_fields jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_doc public.documents;
  v_ext_id uuid;
begin
  select * into v_doc from public.documents d
  where d.id = p_document_id and d.profile_id in (select private.editable_profile_ids());
  if not found then
    raise exception 'save_manual_extraction: 편집 권한이 없거나 없는 서류입니다' using errcode = '42501';
  end if;
  -- 실패 서류는 추출 실패(extract_failed)만. 번호가 검출된 서류(identifier_detected)는 페이지가 숨겨져 있어 다시 가리기(Stage 1) 전에는 받지 않는다.
  if not (v_doc.status in ('manual', 'needs_review') or (v_doc.status = 'failed' and v_doc.failure_code = 'extract_failed')) then
    raise exception 'save_manual_extraction: 수동 입력할 수 없는 상태입니다' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_fields) <> 'array' or jsonb_array_length(p_fields) = 0 then
    raise exception 'save_manual_extraction: 필드가 없습니다' using errcode = '22023';
  end if;
  -- 출처 페이지는 이 서류의 숨기지 않은 페이지여야 한다(확인 화면의 원본 링크).
  if exists (
    select 1 from jsonb_to_recordset(p_fields) as f(source_page int)
    where not exists (
      select 1 from public.document_pages dp
      where dp.document_id = v_doc.id and dp.page_no = f.source_page and dp.hidden_at is null
    )
  ) then
    raise exception 'save_manual_extraction: 출처 페이지가 맞지 않습니다' using errcode = '22023';
  end if;
  -- 위험 등급·검증 결과는 지금은 입력값을 그대로 저장한다. 서버 계산(M-04)으로 바꾸는 일은 S2-2 확인 화면과 함께 한다.

  insert into public.extractions (document_id, provider, model_id, prompt_version, schema_version, status)
  values (v_doc.id, 'manual', 'manual', 'manual', p_schema_version, 'done')
  returning id into v_ext_id;

  insert into public.extraction_fields (
    extraction_id, field_path, value_json, absent_reason, confidence, risk_tier,
    validation_status, needs_attention, source_page
  )
  select v_ext_id, f.field_path, f.value_json, f.absent_reason, 1, f.risk_tier,
    f.validation_status, coalesce(f.needs_attention, false), f.source_page
  from jsonb_to_recordset(p_fields) as f(
    field_path text,
    value_json jsonb,
    absent_reason public.field_absent_reason,
    risk_tier public.field_risk_tier,
    validation_status public.field_validation_status,
    needs_attention boolean,
    source_page int
  );
  return v_ext_id;
end;
$$;
revoke all on function public.save_manual_extraction(uuid, text, jsonb) from public, anon;
grant execute on function public.save_manual_extraction(uuid, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- 권한: 워커 함수는 service_role만
-- ---------------------------------------------------------------------------

revoke all on function public.precheck_extraction(uuid) from public, anon, authenticated;
revoke all on function public.begin_extraction(uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.extraction_pages(uuid) from public, anon, authenticated;
revoke all on function public.block_extraction(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.finish_extraction(uuid, uuid, public.document_type, date, text, jsonb, jsonb, jsonb, int, int, int, numeric)
  from public, anon, authenticated;
revoke all on function public.reject_extraction_identifier(uuid, uuid, int, int, int, numeric) from public, anon, authenticated;
revoke all on function public.fail_job(uuid, text, boolean) from public, anon, authenticated;
grant execute on function
  public.precheck_extraction(uuid),
  public.begin_extraction(uuid, text, text, text, text),
  public.extraction_pages(uuid),
  public.block_extraction(uuid, uuid, text),
  public.finish_extraction(uuid, uuid, public.document_type, date, text, jsonb, jsonb, jsonb, int, int, int, numeric),
  public.reject_extraction_identifier(uuid, uuid, int, int, int, numeric),
  public.fail_job(uuid, text, boolean)
to service_role;
grant all on table public.extraction_fields, public.ops_alerts to service_role;
