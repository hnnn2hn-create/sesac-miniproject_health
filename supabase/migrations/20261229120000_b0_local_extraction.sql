-- B-0 / PRD v1.21: 로컬 추출에는 민감정보 동의와 가림 확인을 적용한다.

create or replace function private.tr5_extractions_consent()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile_id uuid;
begin
  select d.profile_id into v_profile_id from public.documents d where d.id = new.document_id;
  if v_profile_id is null or not private.has_subject_consent(v_profile_id, 'sensitive') then
    raise exception 'TR-5: 본인 동의가 필요합니다(sensitive)' using errcode = 'P0001';
  end if;
  if new.provider not in ('manual', 'ollama') and not private.has_subject_consent(v_profile_id, 'overseas_transfer') then
    raise exception 'TR-5: 본인 동의가 필요합니다(overseas_transfer)' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.precheck_extraction(p_extraction_id uuid)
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
  elsif v_ext.provider not in ('manual', 'ollama') and not private.has_subject_consent(v_doc.profile_id, 'overseas_transfer') then
    return query select false, 'no_overseas_consent'::text;
  else
    return query select true, null::text;
  end if;
end;
$$;

create or replace function public.begin_extraction(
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
  v_existing_provider text;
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

  select e.id, e.provider into v_ext_id, v_existing_provider from public.extractions e where e.job_id = p_job_id;

  if v_ext_id is not null and v_existing_provider is distinct from p_provider then
    raise exception 'begin_extraction: 추출 제공자 변경' using errcode = '22023';
  end if;

  if v_ext_id is null then
    -- 동의가 없으면 행을 만들지 않고(TR-5 예외로 재시도·실패가 되지 않게) 수동 입력으로 보낸다(E2).
    if not private.has_subject_consent(v_doc.profile_id, 'sensitive')
      or (p_provider <> 'ollama' and not private.has_subject_consent(v_doc.profile_id, 'overseas_transfer')) then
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

  -- 기본 요청 한도 15분보다 긴 시간 동안 로컬 추출 작업을 선점한다.
  if p_provider = 'ollama' then
    update public.jobs set locked_until = greatest(locked_until, now() + interval '20 minutes')
    where id = p_job_id;
  end if;

  return query
    select 'ok'::text, v_ext_id, v_doc.id, v_doc.profile_id, v_doc.document_type;
end;
$$;
