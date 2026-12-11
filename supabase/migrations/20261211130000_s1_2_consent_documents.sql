-- S1-2 동의와 서류 스키마
-- PRD 6.2(동의 9종), 8.2(documents, document_pages, extractions, jobs), 8.5 RLS, 8.9 TR-4·TR-5.
-- consents.type enum(public.consent_type) 9종은 S1-1 마이그레이션에서 이미 정의했다(6.2 표와 같은 순서).
-- 규칙(MVP-SPEC 2절): 함수·트리거는 security definer + set search_path = '', 헬퍼는 private 스키마,
-- 정책 안 auth.uid()와 헬퍼는 (select ...)로 감싼다. TR-6(14세 유예)은 Stage 6, TR-7은 이후 증분이다.
-- 워커 전용 열(documents.status·identifier_masked, document_pages.masked_at·hidden_at, extractions의
-- status·raw_json·validation_report·모델 정보)은 사용자 역할에 열 권한을 주지 않아 막는다.
-- 워커(service_role)는 RLS를 우회하므로 여기서 따로 권한을 주지 않는다(S1-1과 같은 방식).

-- ---------------------------------------------------------------------------
-- 열거형
-- ---------------------------------------------------------------------------

-- 서류 5종 + other(PRD 8.6)
create type public.document_type as enum (
  'medical_receipt', 'itemized_bill', 'prescription', 'pharmacy_receipt', 'diagnosis_certificate', 'other'
);
create type public.document_type_source as enum ('model', 'user');
create type public.document_status as enum (
  'uploaded', 'verifying', 'extracting', 'needs_review', 'confirmed', 'failed', 'manual'
);
create type public.document_failure_code as enum (
  'mask_check_failed', 'identifier_detected', 'file_check_failed', 'extract_failed'
);
create type public.extraction_status as enum ('pending', 'done', 'failed');
create type public.job_kind as enum (
  'mask_check', 'extract', 'purge_stale_upload', 'purge_snapshot', 'purge_deleted',
  'age14_notice', 'reconfirm', 'extend_doses', 'ban_user'
);
create type public.job_status as enum ('queued', 'running', 'done', 'failed');

-- ---------------------------------------------------------------------------
-- 테이블
-- ---------------------------------------------------------------------------

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  -- 다른 사람 프로필에 남은 행위자 칼럼은 set null(8.12)
  uploaded_by uuid default auth.uid() references auth.users (id) on delete set null,
  document_type public.document_type,
  document_type_source public.document_type_source,
  status public.document_status not null default 'uploaded',
  failure_code public.document_failure_code,
  -- 모든 document_pages의 masked_at이 채워질 때만 true(F-01-R3a). 워커만 바꾼다.
  identifier_masked boolean not null default false,
  masking_version text,
  issued_at date,
  institution_name text,
  created_at timestamptz not null default now(),
  check (failure_code is null or status = 'failed')
);
create index documents_profile_id_idx on public.documents (profile_id);

create table public.document_pages (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  page_no int not null check (page_no >= 1),
  -- documents 버킷 안 경로 {profile_id}/{document_id}/{page}.jpg(기기에서 칠한 이미지만)
  storage_path text not null,
  -- 정규화 이미지 기준 사각형 좌표 목록(값 없음). 업로더가 insert, 이후 워커만 변경
  mask_regions jsonb not null default '[]'::jsonb,
  template_id text,
  no_identifier_confirmed boolean not null default false,
  sha256 text,
  width_px int,
  height_px int,
  -- 워커 가림 확인 통과 시각, masking_miss 숨김 시각. 워커·definer 함수만 쓴다.
  masked_at timestamptz,
  hidden_at timestamptz,
  created_at timestamptz not null default now(),
  unique (document_id, page_no)
);

-- 값·본문 컬럼 없음(NFR-07)
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  kind public.job_kind not null,
  document_id uuid references public.documents (id) on delete cascade,
  -- mask_check 작업만 채우고 extract는 서류 단위(null)
  page_no int check (page_no is null or (kind = 'mask_check' and page_no >= 1)),
  status public.job_status not null default 'queued',
  attempts int not null default 0 check (attempts >= 0),
  run_after timestamptz not null default now(),
  locked_until timestamptz,
  last_error_code text,
  created_at timestamptz not null default now()
);
create index jobs_document_id_idx on public.jobs (document_id);
create index jobs_pick_idx on public.jobs (run_after) where status in ('queued', 'running');

create table public.extractions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  -- 수동 입력(provider = manual)이면 null. unique는 null을 서로 다르게 보므로 null 제외와 같다.
  job_id uuid unique references public.jobs (id) on delete set null,
  status public.extraction_status not null default 'pending',
  provider text not null,
  model_id text not null,
  prompt_version text not null,
  schema_version text not null,
  raw_json jsonb,
  validation_report jsonb,
  latency_ms int,
  created_at timestamptz not null default now(),
  check (provider <> 'manual' or job_id is null)
);
create index extractions_document_id_idx on public.extractions (document_id);

-- ---------------------------------------------------------------------------
-- 동의 판정 헬퍼(TR-5, 이후 precheck_extraction도 같은 판정을 쓴다)
-- ---------------------------------------------------------------------------

-- 정보주체 기준 유효 동의(withdrawn_at is null)가 있는지.
-- 본인 계정 프로필: granted_by_user_id = profiles.account_user_id인 p_type 동의.
-- 관리 프로필(Stage 6): 지금 is_manager인 사용자가 준 p_type 동의(sensitive 자리는 legal_guardian).
create function private.has_subject_consent(p_profile_id uuid, p_type public.consent_type)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    join public.consents c on c.profile_id = p.id
    where p.id = p_profile_id
      and c.withdrawn_at is null
      and (
        (p.account_user_id is not null
          and c.type = p_type
          and c.granted_by_user_id = p.account_user_id)
        or (p.account_user_id is null
          and c.type = case when p_type = 'sensitive' then 'legal_guardian'::public.consent_type else p_type end
          and exists (
            select 1 from public.profile_access a
            where a.profile_id = p.id
              and a.user_id = c.granted_by_user_id
              and a.is_manager
              and a.revoked_at is null
          ))
      )
  )
$$;
revoke all on function private.has_subject_consent(uuid, public.consent_type) from public;

-- ---------------------------------------------------------------------------
-- TR-5: 동의 없는 건강정보 insert 거부(8.9)
-- ---------------------------------------------------------------------------

create function private.tr5_documents_consent()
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
revoke all on function private.tr5_documents_consent() from public;

create trigger tr5_documents_consent
  before insert on public.documents
  for each row execute function private.tr5_documents_consent();

-- extractions: documents 조건 + provider가 manual이 아니면 overseas_transfer(외부 LLM 처리, F-01-R12 ①)
create function private.tr5_extractions_consent()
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
  if new.provider <> 'manual' and not private.has_subject_consent(v_profile_id, 'overseas_transfer') then
    raise exception 'TR-5: 본인 동의가 필요합니다(overseas_transfer)' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.tr5_extractions_consent() from public;

-- ---------------------------------------------------------------------------
-- TR-4: 가림 확인이 끝나지 않은 서류의 추출 행 금지(8.9)
-- ---------------------------------------------------------------------------

create function private.tr4_extractions_masked()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.documents d
    where d.id = new.document_id and d.identifier_masked
  ) or exists (
    select 1 from public.document_pages dp
    where dp.document_id = new.document_id and dp.masked_at is null
  ) then
    raise exception 'TR-4: 가림 확인이 끝나지 않은 서류는 추출할 수 없습니다' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.tr4_extractions_masked() from public;

-- before 트리거는 이름 순서로 실행된다: tr4 → tr5
create trigger tr4_extractions_masked
  before insert on public.extractions
  for each row execute function private.tr4_extractions_masked();

create trigger tr5_extractions_consent
  before insert on public.extractions
  for each row execute function private.tr5_extractions_consent();

-- ---------------------------------------------------------------------------
-- 권한과 RLS(8.5)
-- ---------------------------------------------------------------------------

alter table public.documents enable row level security;
alter table public.document_pages enable row level security;
alter table public.jobs enable row level security;
alter table public.extractions enable row level security;

revoke all on table
  public.documents, public.document_pages, public.jobs, public.extractions
from public, anon, authenticated;

-- documents: select는 viewable, insert·update는 editable. delete는 사용자 정책 없음(워커만).
-- status·identifier_masked·failure_code·masking_version은 열 권한을 주지 않는다(워커만).
grant select on table public.documents to authenticated;
grant insert (profile_id, uploaded_by, document_type, document_type_source)
  on table public.documents to authenticated;
grant update (document_type, document_type_source) on table public.documents to authenticated;

create policy documents_select on public.documents
  for select to authenticated
  using (profile_id in (select private.viewable_profile_ids()));

create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and profile_id in (select private.editable_profile_ids())
  );

create policy documents_update on public.documents
  for update to authenticated
  using (profile_id in (select private.editable_profile_ids()))
  with check (profile_id in (select private.editable_profile_ids()));

-- document_pages: select는 상위 서류 viewable. insert는 업로더가 uploaded 상태 서류에만(F-01-R13).
-- masked_at·hidden_at과 이후 변경·삭제는 워커·definer 함수만.
grant select on table public.document_pages to authenticated;
grant insert (
  document_id, page_no, storage_path, mask_regions, template_id, no_identifier_confirmed,
  sha256, width_px, height_px
) on table public.document_pages to authenticated;

create policy document_pages_select on public.document_pages
  for select to authenticated
  using (exists (
    select 1 from public.documents d
    where d.id = document_id
      and d.profile_id in (select private.viewable_profile_ids())
  ));

create policy document_pages_insert on public.document_pages
  for insert to authenticated
  with check (exists (
    select 1 from public.documents d
    where d.id = document_id
      and d.uploaded_by = (select auth.uid())
      and d.status = 'uploaded'
      and d.profile_id in (select private.editable_profile_ids())
  ));

-- jobs: 사용자 정책 없음. 작업은 definer 함수가 넣고 처리·조회는 워커만.

-- extractions: select는 상위 서류 viewable. 사용자 세션은 수동 입력(provider = manual) 행 insert만.
-- status·raw_json·validation_report·latency_ms·job_id는 워커만 쓴다.
grant select on table public.extractions to authenticated;
grant insert (document_id, provider, model_id, prompt_version, schema_version)
  on table public.extractions to authenticated;

create policy extractions_select on public.extractions
  for select to authenticated
  using (exists (
    select 1 from public.documents d
    where d.id = document_id
      and d.profile_id in (select private.viewable_profile_ids())
  ));

create policy extractions_insert_manual on public.extractions
  for insert to authenticated
  with check (
    provider = 'manual' and model_id = 'manual' and prompt_version = 'manual'
    and exists (
      select 1 from public.documents d
      where d.id = document_id
        and d.profile_id in (select private.editable_profile_ids())
    )
  );
