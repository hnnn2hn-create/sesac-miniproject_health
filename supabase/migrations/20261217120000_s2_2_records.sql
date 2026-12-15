-- S2-2 행 단위 확인과 수동 입력(PRD F-01-R6·R7, 8.2 records·medications, 8.5, 8.6 매핑, 8.7 MG-1~5, 5.3.3 M-07, D-26).
-- 확인 저장 흐름: 확인 화면 → 서버(Route Handler·Server Action)가 lib/records/confirm.ts로 계획을 다시 계산 →
--   confirm_document(사용자 세션, 편집 권한)가 계획을 한 트랜잭션으로 적용한다.
-- 매핑·진료과 판정·병합 판정은 결정적 순수 함수(앱 코드, 단위 테스트)가 하고, 이 함수는 권한·상태·소속을 다시 검사한다:
--   편집 권한, 서류 상태, 추출 행 소속, 합칠 약이 같은 프로필의 서류 약인지, 기록 키 연결.
-- 병합·분리 결정은 audit_logs에 남긴다(MG-4).

-- ---------------------------------------------------------------------------
-- 열거형
-- ---------------------------------------------------------------------------

create type public.record_type as enum ('visit', 'prescription', 'diagnosis', 'surgery', 'test');
create type public.department_source as enum ('document', 'same_day_visit', 'institution_name', 'user');
-- D-26: 출처 종류 통일. MVP는 document·self_report만 쓰고 public_record는 Stage 1.
create type public.source_kind as enum ('document', 'public_record', 'self_report');
create type public.medication_status as enum ('active', 'ended', 'stopped_by_user', 'unknown');

-- ---------------------------------------------------------------------------
-- records(8.2, D-04 확정 기록)
-- ---------------------------------------------------------------------------

create table public.records (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  record_type public.record_type not null,
  occurred_on date not null,
  institution_name text,
  title text not null default '',
  -- 진료과 기준표 코드(D-09, lib/records/departments.ts). null = 미분류
  department_code text check (department_code is null or department_code ~ '^[A-Z]{2,4}(-[A-Z]{2,5})?$'),
  department_raw text,
  department_source public.department_source,
  code_system text check (code_system is null or code_system in ('KCD', 'EDI')),
  code text,
  user_confirmed boolean not null default false,
  source_kind public.source_kind not null default 'document',
  -- public_record일 때 null 허용으로 바꾸는 일은 Stage 1(D-26)
  source_document_id uuid not null references public.documents (id) on delete cascade,
  source_field_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  check (department_source is null or department_code is not null)
);
create index records_profile_id_idx on public.records (profile_id, occurred_on desc);
create index records_source_document_id_idx on public.records (source_document_id);

-- 기록의 출처 서류는 같은 프로필의 서류여야 한다(사용자 세션·definer 함수 모두).
create function private.records_document_profile()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.documents d where d.id = new.source_document_id and d.profile_id = new.profile_id
  ) then
    raise exception 'records: 출처 서류가 같은 프로필의 서류가 아닙니다' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.records_document_profile() from public;

create trigger records_document_profile
  before insert or update of profile_id, source_document_id on public.records
  for each row execute function private.records_document_profile();

-- ---------------------------------------------------------------------------
-- medications(8.2). 약봉투(조제 영수증)에는 1회량·횟수가 없어 null을 허용한다(8.6).
-- ---------------------------------------------------------------------------

create table public.medications (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- 병합 시 여러 출처(MG-2). self_report면 빈 배열
  source_record_ids uuid[] not null default '{}',
  source_kind public.source_kind not null default 'document',
  reported_by uuid references auth.users (id) on delete set null,
  include_in_card boolean not null default true,
  drug_name_raw text not null check (btrim(drug_name_raw) <> ''),
  drug_code text,
  dose_per_time numeric check (dose_per_time is null or dose_per_time > 0),
  dose_unit text,
  times_per_day int check (times_per_day is null or times_per_day >= 1),
  total_days int check (total_days is null or total_days >= 1),
  instructions_raw text,
  is_prn boolean not null default false,
  -- 처방일(처방전 발행일), 약봉투는 조제일(F-05-R3)
  course_start date not null,
  expected_end_date date,
  reported_start_date date,
  status public.medication_status not null default 'active',
  status_confirmed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  check (expected_end_date is null or expected_end_date >= course_start)
);
create index medications_profile_id_idx on public.medications (profile_id);

-- ---------------------------------------------------------------------------
-- TR-5: medications insert는 documents와 같은 동의 조건(sensitive, 관리 프로필은 legal_guardian. 8.9)
-- ---------------------------------------------------------------------------

create function private.tr5_medications_consent()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_subject_consent(new.profile_id, 'sensitive') then
    raise exception 'TR-5: 본인 동의가 필요합니다(sensitive)' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.tr5_medications_consent() from public;

create trigger tr5_medications_consent
  before insert on public.medications
  for each row execute function private.tr5_medications_consent();

-- ---------------------------------------------------------------------------
-- RLS(8.5): select viewable, insert·update·delete editable(update는 using·with check 모두)
-- ---------------------------------------------------------------------------

alter table public.records enable row level security;
alter table public.medications enable row level security;
revoke all on table public.records, public.medications from public, anon, authenticated;
grant select, insert, update, delete on table public.records, public.medications to authenticated;
grant all on table public.records, public.medications to service_role;

create policy records_select on public.records
  for select to authenticated
  using (profile_id in (select private.viewable_profile_ids()));
create policy records_insert on public.records
  for insert to authenticated
  with check (profile_id in (select private.editable_profile_ids()));
create policy records_update on public.records
  for update to authenticated
  using (profile_id in (select private.editable_profile_ids()))
  with check (profile_id in (select private.editable_profile_ids()));
create policy records_delete on public.records
  for delete to authenticated
  using (profile_id in (select private.editable_profile_ids()));

create policy medications_select on public.medications
  for select to authenticated
  using (profile_id in (select private.viewable_profile_ids()));
create policy medications_insert on public.medications
  for insert to authenticated
  with check (profile_id in (select private.editable_profile_ids()));
create policy medications_update on public.medications
  for update to authenticated
  using (profile_id in (select private.editable_profile_ids()))
  with check (profile_id in (select private.editable_profile_ids()));
create policy medications_delete on public.medications
  for delete to authenticated
  using (profile_id in (select private.editable_profile_ids()));

-- ---------------------------------------------------------------------------
-- confirm_document: 확인 계획 적용(F-01-R6, 8.6, 8.7). 사용자 세션, 편집 권한 필요.
-- p_values: {field_path: 확인 값}. p_records: [{key, record_type, occurred_on, institution_name, title, department_code,
--   department_raw, department_source, code_system, code, source_field_paths[]}]
-- p_medications: [{op: insert|merge, line: {record_key, drug_name_raw, drug_code, dose_per_time, dose_unit, times_per_day,
--   total_days, instructions_raw, course_start, expected_end_date, status}, set: {…용법}, medication_id, decision, separate_from}]
-- ---------------------------------------------------------------------------

create function public.confirm_document(
  p_document_id uuid,
  p_extraction_id uuid,
  p_values jsonb,
  p_records jsonb,
  p_medications jsonb
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_doc public.documents;
  v_ext public.extractions;
  v_keys jsonb := '{}'::jsonb;
  v_rec jsonb;
  v_med jsonb;
  v_line jsonb;
  v_set jsonb;
  v_rec_id uuid;
  v_med_id uuid;
  v_target public.medications;
  v_actor uuid := auth.uid();
  v_count int;
begin
  select * into v_doc from public.documents d
  where d.id = p_document_id and d.profile_id in (select private.editable_profile_ids())
  -- 같은 서류를 두 번 동시에 저장하지 못하게 행을 잠근다(두 번째 호출은 잠금이 풀린 뒤 confirmed 상태를 보고 거부된다).
  for update;
  if not found then
    raise exception 'confirm_document: 편집 권한이 없거나 없는 서류입니다' using errcode = '42501';
  end if;
  if not (v_doc.status in ('manual', 'needs_review') or (v_doc.status = 'failed' and v_doc.failure_code = 'extract_failed')) then
    raise exception 'confirm_document: 확인할 수 없는 상태입니다' using errcode = 'P0001';
  end if;
  select * into v_ext from public.extractions e
  where e.id = p_extraction_id and e.document_id = v_doc.id and e.status = 'done';
  if not found then
    raise exception 'confirm_document: 이 서류의 추출 결과가 아닙니다' using errcode = '22023';
  end if;
  if jsonb_typeof(p_values) <> 'object' or jsonb_typeof(p_records) <> 'array' or jsonb_typeof(p_medications) <> 'array' then
    raise exception 'confirm_document: 형식이 맞지 않습니다' using errcode = '22023';
  end if;

  -- 필드 확인 값(고치지 않은 필드는 원래 값)
  update public.extraction_fields f
  set confirmed_value_json = case when p_values ? f.field_path then p_values -> f.field_path else f.value_json end,
      confirmed_by = v_actor,
      confirmed_at = now()
  where f.extraction_id = v_ext.id;

  -- 확정 기록(user_confirmed). 근거 필드 경로는 이 추출의 필드 id로 바꾼다.
  for v_rec in select * from jsonb_array_elements(p_records) loop
    insert into public.records (
      profile_id, record_type, occurred_on, institution_name, title, department_code, department_raw, department_source,
      code_system, code, user_confirmed, source_kind, source_document_id, source_field_ids
    ) values (
      v_doc.profile_id,
      (v_rec ->> 'record_type')::public.record_type,
      (v_rec ->> 'occurred_on')::date,
      v_rec ->> 'institution_name',
      coalesce(v_rec ->> 'title', ''),
      v_rec ->> 'department_code',
      v_rec ->> 'department_raw',
      (v_rec ->> 'department_source')::public.department_source,
      v_rec ->> 'code_system',
      v_rec ->> 'code',
      true,
      'document',
      v_doc.id,
      coalesce((
        select array_agg(f.id) from public.extraction_fields f
        where f.extraction_id = v_ext.id
          and f.field_path in (select jsonb_array_elements_text(coalesce(v_rec -> 'source_field_paths', '[]'::jsonb)))
      ), '{}')
    )
    returning id into v_rec_id;
    v_keys := v_keys || jsonb_build_object(v_rec ->> 'key', v_rec_id);
  end loop;

  -- 약: 새로 넣기 또는 같은 투약에 합치기(MG-1~3). 합칠 대상은 같은 프로필의 서류 약만(MG-5).
  for v_med in select * from jsonb_array_elements(p_medications) loop
    v_line := v_med -> 'line';
    v_rec_id := (v_keys ->> (v_line ->> 'record_key'))::uuid;
    if v_rec_id is null then
      raise exception 'confirm_document: 약의 출처 기록이 없습니다' using errcode = '22023';
    end if;

    if v_med ->> 'op' not in ('insert', 'merge')
      or (v_med ->> 'op' = 'merge' and coalesce(v_med ->> 'decision', 'auto') not in ('auto', 'use_existing', 'use_new')) then
      raise exception 'confirm_document: 알 수 없는 약 처리입니다' using errcode = '22023';
    end if;

    if v_med ->> 'op' = 'merge' or v_med ->> 'separate_from' is not null then
      select * into v_target from public.medications m
      where m.id = coalesce(v_med ->> 'medication_id', v_med ->> 'separate_from')::uuid;
      if not found or v_target.profile_id <> v_doc.profile_id or v_target.source_kind <> 'document' then
        raise exception 'confirm_document: 합칠 약이 이 프로필의 서류 약이 아닙니다' using errcode = '22023';
      end if;
    end if;

    if v_med ->> 'op' = 'merge' then
      v_set := v_med -> 'set';
      update public.medications m
      set dose_per_time = (v_set ->> 'dose_per_time')::numeric,
          dose_unit = v_set ->> 'dose_unit',
          times_per_day = (v_set ->> 'times_per_day')::int,
          total_days = (v_set ->> 'total_days')::int,
          instructions_raw = v_set ->> 'instructions_raw',
          course_start = (v_set ->> 'course_start')::date,
          expected_end_date = (v_set ->> 'expected_end_date')::date,
          -- 사용자가 그만둔 약은 병합으로 되살리지 않는다
          status = case when m.status = 'stopped_by_user' then m.status else (v_set ->> 'status')::public.medication_status end,
          status_confirmed_at = now(),
          source_record_ids = case when v_rec_id = any (m.source_record_ids) then m.source_record_ids
                                   else array_append(m.source_record_ids, v_rec_id) end
      where m.id = v_target.id;
      perform private.write_audit('user', v_actor, v_doc.profile_id,
        case coalesce(v_med ->> 'decision', 'auto') when 'auto' then 'medication_merged'
          else 'medication_merged_' || (v_med ->> 'decision') end,
        'medication:' || v_target.id);
    elsif v_med ->> 'op' = 'insert' then
      insert into public.medications (
        profile_id, source_record_ids, source_kind, drug_name_raw, drug_code, dose_per_time, dose_unit, times_per_day,
        total_days, instructions_raw, course_start, expected_end_date, status
      ) values (
        v_doc.profile_id, array[v_rec_id], 'document',
        v_line ->> 'drug_name_raw', v_line ->> 'drug_code', (v_line ->> 'dose_per_time')::numeric, v_line ->> 'dose_unit',
        (v_line ->> 'times_per_day')::int, (v_line ->> 'total_days')::int, v_line ->> 'instructions_raw',
        (v_line ->> 'course_start')::date, (v_line ->> 'expected_end_date')::date,
        coalesce(v_line ->> 'status', 'active')::public.medication_status
      )
      returning id into v_med_id;
      if v_med ->> 'separate_from' is not null then
        perform private.write_audit('user', v_actor, v_doc.profile_id, 'medication_kept_separate', 'medication:' || v_med_id);
      end if;
    else
      raise exception 'confirm_document: 알 수 없는 약 처리입니다' using errcode = '22023';
    end if;
  end loop;

  update public.documents d
  set status = 'confirmed',
      failure_code = null,
      issued_at = coalesce(case when jsonb_typeof(p_values -> 'issued_at') = 'string' then (p_values ->> 'issued_at')::date end, d.issued_at),
      institution_name = coalesce(case when jsonb_typeof(p_values -> 'institution') = 'string' then p_values ->> 'institution' end, d.institution_name)
  where d.id = v_doc.id
    and (d.status in ('manual', 'needs_review') or (d.status = 'failed' and d.failure_code = 'extract_failed'));
  get diagnostics v_count = row_count;
  if v_count <> 1 then
    raise exception 'confirm_document: 이미 처리된 서류입니다' using errcode = 'P0001';
  end if;
  perform private.write_audit('user', v_actor, v_doc.profile_id, 'document_confirmed', 'document:' || v_doc.id);
end;
$$;
revoke all on function public.confirm_document(uuid, uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.confirm_document(uuid, uuid, jsonb, jsonb, jsonb) to authenticated;
