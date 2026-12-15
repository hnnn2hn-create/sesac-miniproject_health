-- S3-1 요약 카드 집계와 증상 메모(PRD F-04-R1·R1a·R2·R3·R13·R15, F-02-R1~R4, 8.2 self_reports·symptoms, 8.5, 8.9 TR-5).
-- 1) self_reports(알레르기·과거력 자가 보고)·symptoms(증상 메모) 테이블, RLS(select viewable, 쓰기 editable), TR-5 동의 검사.
-- 2) 카드 결정적 집계 private.card_blocks(profile_id, as_of): LLM·해석 문장 없이 확정 데이터만 모은다(M-11).
--    앱의 lib/card/aggregate.ts(buildCard)와 결과가 같아야 한다(tests/db/card-parity.test.ts가 어긋남을 잡는다).
--    S3-2의 create_share_link는 이 함수로 스냅샷을 만든다(F-04-R14 "함수 안에서 집계").
-- 3) public.build_card(profile_id, as_of): 카드 미리보기(SCR-08). can_view면 누구나(F-04-R11 보기 전용도 미리보기).
-- 날짜 판정은 as_of의 KST 날짜로만 한다(F-04-R1a). now()·current_date는 쓰지 않는다(build_card의 기본값·generated_at만 now()).

-- ---------------------------------------------------------------------------
-- self_reports(8.2, D-06). source_kind는 D-26 통일 열(MVP는 self_report만)
-- ---------------------------------------------------------------------------

create type public.self_report_category as enum ('allergy', 'past_history', 'surgery_history', 'other');

create table public.self_reports (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  category public.self_report_category not null,
  content text not null check (btrim(content) <> '' and char_length(content) <= 500),
  source_kind public.source_kind not null default 'self_report' check (source_kind <> 'document'),
  reported_by uuid default auth.uid() references auth.users (id) on delete set null,
  reported_at timestamptz not null default now() check (reported_at <= now() + interval '5 minutes'),
  -- 사용자가 켠 항목만 카드에 포함(F-02-R2와 같은 기준, 기본 꺼짐)
  include_in_card boolean not null default false
);
create index self_reports_profile_id_idx on public.self_reports (profile_id, reported_at desc);

-- ---------------------------------------------------------------------------
-- symptoms(8.2, F-02-R1): 부위, 강도 0~10, 시작일, 메모 1,000자 이하
-- ---------------------------------------------------------------------------

create table public.symptoms (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  body_part text not null check (btrim(body_part) <> '' and char_length(body_part) <= 40),
  severity int not null check (severity between 0 and 10),
  started_on date not null,
  note text not null default '' check (char_length(note) <= 1000),
  include_in_card boolean not null default false,
  created_at timestamptz not null default now()
);
create index symptoms_profile_id_idx on public.symptoms (profile_id, started_on desc);

-- ---------------------------------------------------------------------------
-- TR-5(8.9): self_reports·symptoms insert는 documents와 같은 동의 조건(sensitive, 관리 프로필은 legal_guardian)
-- ---------------------------------------------------------------------------

create function private.tr5_self_reports_consent()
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
revoke all on function private.tr5_self_reports_consent() from public;

create trigger tr5_self_reports_consent
  before insert on public.self_reports
  for each row execute function private.tr5_self_reports_consent();
create trigger tr5_symptoms_consent
  before insert on public.symptoms
  for each row execute function private.tr5_self_reports_consent();

-- ---------------------------------------------------------------------------
-- RLS(8.5): select viewable, insert·update·delete editable(update는 using·with check 모두).
-- update는 내용·카드 포함 열만 열어 둔다(작성자·프로필·입력 시각은 바꿀 수 없다).
-- ---------------------------------------------------------------------------

alter table public.self_reports enable row level security;
alter table public.symptoms enable row level security;
revoke all on table public.self_reports, public.symptoms from public, anon, authenticated;
grant select, insert, delete on table public.self_reports, public.symptoms to authenticated;
grant update (category, content, include_in_card) on table public.self_reports to authenticated;
grant update (body_part, severity, started_on, note, include_in_card) on table public.symptoms to authenticated;
grant all on table public.self_reports, public.symptoms to service_role;

create policy self_reports_select on public.self_reports
  for select to authenticated
  using (profile_id in (select private.viewable_profile_ids()));
-- 작성자는 현재 사용자로만 남긴다(카드 라벨 "환자 자가 보고(입력일)"의 입력자).
create policy self_reports_insert on public.self_reports
  for insert to authenticated
  with check (profile_id in (select private.editable_profile_ids()) and reported_by = (select auth.uid()));
create policy self_reports_update on public.self_reports
  for update to authenticated
  using (profile_id in (select private.editable_profile_ids()))
  with check (profile_id in (select private.editable_profile_ids()));
create policy self_reports_delete on public.self_reports
  for delete to authenticated
  using (profile_id in (select private.editable_profile_ids()));

create policy symptoms_select on public.symptoms
  for select to authenticated
  using (profile_id in (select private.viewable_profile_ids()));
create policy symptoms_insert on public.symptoms
  for insert to authenticated
  with check (profile_id in (select private.editable_profile_ids()));
create policy symptoms_update on public.symptoms
  for update to authenticated
  using (profile_id in (select private.editable_profile_ids()))
  with check (profile_id in (select private.editable_profile_ids()));
create policy symptoms_delete on public.symptoms
  for delete to authenticated
  using (profile_id in (select private.editable_profile_ids()));

-- ---------------------------------------------------------------------------
-- 카드 결정적 집계(F-04-R1·R1a·R2·R15, M-11). 카드 스키마 1.0.0(D-27).
-- 블록: a 현재 복용약(전부), a_review 최근 종료 또는 확인 필요 약, b 최근 진료(visit·prescription·test, 10건),
--       c 진단·수술(diagnosis·surgery, 10건), d 알레르기·과거력(카드 포함, 10건), e 증상 메모(카드 포함, 5건).
-- 상한을 넘은 수는 more(화면·PDF의 "외 N건"). 정렬은 날짜 내림차순 + id 오름차순으로 고정한다.
-- 약 분류(as_of의 KST 날짜 D, 확인일 = status_confirmed_at의 KST 날짜):
--   a        status = active, 종료 예정일이 없거나 D 이상, D − 확인일 < 30
--   unknown  status = unknown
--   reconfirm status = active, 종료 예정일 전인데 D − 확인일 ≥ 30(재확인 대기)
--   ended    종료일(그만둠은 확인일, 그 밖에는 종료 예정일, 없으면 확인일)이 D − 30 이상(최근 30일 안 종료)
--   그 밖의 약은 카드에 없다. 직접 등록 약(self_report, F-12 Stage 1)은 카드 포함이 켜진 것만 본다.
-- ---------------------------------------------------------------------------

create function private.card_blocks(p_profile_id uuid, p_as_of timestamptz)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with d as (
    select (p_as_of at time zone 'Asia/Seoul')::date as day
  ),
  meds as (
    select m.*,
      (m.status_confirmed_at at time zone 'Asia/Seoul')::date as confirmed_on,
      (m.expected_end_date is not null and m.expected_end_date < d.day) as past_end,
      d.day
    from public.medications m cross join d
    where m.profile_id = p_profile_id
      and (m.source_kind <> 'self_report' or m.include_in_card)
  ),
  classified as (
    select meds.*,
      case
        when status = 'active' and not past_end and day - confirmed_on < 30 then 'a'
        when status = 'unknown' then 'unknown'
        when status = 'active' and not past_end then 'reconfirm'
        when (case when status = 'stopped_by_user' then confirmed_on else coalesce(expected_end_date, confirmed_on) end) >= day - 30
          then 'ended'
      end as bucket,
      case
        when status = 'stopped_by_user' then confirmed_on
        when status = 'ended' or (status = 'active' and past_end) then coalesce(expected_end_date, confirmed_on)
      end as ended_on
    from meds
  ),
  med_items as (
    select c.bucket, c.course_start, c.id,
      jsonb_build_object(
        'medication_id', c.id,
        'drug_name', c.drug_name_raw,
        'dose_per_time', c.dose_per_time,
        'dose_unit', c.dose_unit,
        'times_per_day', c.times_per_day,
        'is_prn', c.is_prn,
        'instructions', c.instructions_raw,
        'source_kind', c.source_kind,
        'source_date', case when c.source_kind = 'document' then src.occurred_on else c.confirmed_on end,
        'source_institution', src.institution_name,
        'source_record_id', src.id
      ) as item,
      c.ended_on
    from classified c
    -- 서류 근거 라벨: 출처 기록 중 확정된 가장 최근 기록(날짜 내림차순, 같으면 id 내림차순)
    left join lateral (
      select r.id, r.occurred_on, r.institution_name
      from public.records r
      where c.source_kind = 'document' and r.profile_id = p_profile_id and r.id = any (c.source_record_ids) and r.user_confirmed
      order by r.occurred_on desc, r.id desc
      limit 1
    ) src on true
    where c.bucket is not null
  ),
  recs as (
    select r.*,
      (r.record_type in ('diagnosis', 'surgery')) as is_c,
      row_number() over (partition by (r.record_type in ('diagnosis', 'surgery')) order by r.occurred_on desc, r.id) as rn,
      count(*) over (partition by (r.record_type in ('diagnosis', 'surgery'))) as total
    from public.records r cross join d
    where r.profile_id = p_profile_id and r.user_confirmed and r.occurred_on <= d.day
  ),
  rec_items as (
    select is_c, rn, total,
      jsonb_build_object(
        'record_id', id,
        'record_type', record_type,
        'occurred_on', occurred_on,
        'institution', institution_name,
        'title', title,
        'department_code', department_code
      ) as item
    from recs
  ),
  reports as (
    select s.*,
      row_number() over (order by s.reported_at desc, s.id) as rn,
      count(*) over () as total
    from public.self_reports s
    where s.profile_id = p_profile_id and s.include_in_card and s.reported_at <= p_as_of
  ),
  notes as (
    select s.*,
      row_number() over (order by s.started_on desc, s.id) as rn,
      count(*) over () as total
    from public.symptoms s cross join d
    where s.profile_id = p_profile_id and s.include_in_card and s.started_on <= d.day
  )
  select jsonb_build_object(
    'a', jsonb_build_object('items', coalesce(
      (select jsonb_agg(item order by course_start desc, id) from med_items where bucket = 'a'), '[]'::jsonb)),
    'a_review', jsonb_build_object('items', coalesce(
      (select jsonb_agg(item || jsonb_build_object('reason', bucket, 'ended_on', ended_on) order by course_start desc, id)
       from med_items where bucket <> 'a'), '[]'::jsonb)),
    'b', jsonb_build_object(
      'items', coalesce((select jsonb_agg(item order by rn) from rec_items where not is_c and rn <= 10), '[]'::jsonb),
      'more', coalesce((select max(total) - 10 from rec_items where not is_c and total > 10), 0)),
    'c', jsonb_build_object(
      'items', coalesce((select jsonb_agg(item order by rn) from rec_items where is_c and rn <= 10), '[]'::jsonb),
      'more', coalesce((select max(total) - 10 from rec_items where is_c and total > 10), 0)),
    'd', jsonb_build_object(
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'self_report_id', id,
          'category', category,
          'content', content,
          'reported_on', (reported_at at time zone 'Asia/Seoul')::date
        ) order by rn) from reports where rn <= 10), '[]'::jsonb),
      'more', coalesce((select max(total) - 10 from reports where total > 10), 0)),
    'e', jsonb_build_object(
      'items', coalesce((select jsonb_agg(jsonb_build_object(
          'symptom_id', id,
          'body_part', body_part,
          'severity', severity,
          'started_on', started_on,
          'note', note
        ) order by rn) from notes where rn <= 5), '[]'::jsonb),
      'more', coalesce((select max(total) - 5 from notes where total > 5), 0))
  )
$$;
revoke all on function private.card_blocks(uuid, timestamptz) from public;

-- 카드 전체(스키마 버전·기준 시각·블록). as_of는 KST로 적는다(F-04-R1a "as_of는 스냅샷에 함께 저장").
-- focus_department는 0a에서 항상 null(F-04-R16 Stage 1). generated_at만 결정성 해시에서 뺀다(AC-F04-2).
create function private.card_document(p_profile_id uuid, p_as_of timestamptz)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'card_schema_version', '1.0.0',
    'as_of', to_char(p_as_of at time zone 'Asia/Seoul', 'YYYY-MM-DD"T"HH24:MI:SS"+09:00"'),
    'focus_department', null,
    'blocks', private.card_blocks(p_profile_id, p_as_of)
  )
$$;
revoke all on function private.card_document(uuid, timestamptz) from public;

create function public.build_card(p_profile_id uuid, p_as_of timestamptz default now())
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_as_of is null or not (p_profile_id in (select private.viewable_profile_ids())) then
    raise exception 'build_card: 볼 수 없는 프로필입니다' using errcode = '42501';
  end if;
  return private.card_document(p_profile_id, p_as_of)
    || jsonb_build_object('generated_at', to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD"T"HH24:MI:SS"+09:00"'));
end;
$$;
revoke all on function public.build_card(uuid, timestamptz) from public, anon;
grant execute on function public.build_card(uuid, timestamptz) to authenticated;
