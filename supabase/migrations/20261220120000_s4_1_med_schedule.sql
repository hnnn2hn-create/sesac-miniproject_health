-- S4-1 용법 파서와 예정 시각 생성(PRD F-05-R1~R4, 8.2 medication_schedules·medication_doses·medication_logs, 8.5, 8.8 날짜 기준).
-- 흐름: 일정 미리보기(앱: lib/meds/regimen.ts M-06 파서가 기본 시각 제안, 사용자가 시각 수정) → 확인 →
--   set_medication_schedule(사용자 세션, 편집 권한)이 schedules를 저장하고 dose를 만든다. PRN은 dose 없이 is_prn만 켠다(F-05-R2).
-- dose 생성 규칙(lib/meds/doses.ts planDoses와 같음): course_start ~ expected_end_date, max(course_start, 확인 시각) 이후 슬롯,
--   확인 날(KST)부터 30일치. 나머지는 매일 KST 00:05 extend_doses가 채운다. 날짜는 Asia/Seoul로만 계산한다.
-- medication_doses에는 사용자 쓰기 정책이 없다(8.5): 이 파일의 definer 함수와 예약 작업만 만들고 지운다.
-- medication_logs는 AC-F05-3·4·7·14 때문에 여기서 표·정책·열 권한까지 만든다. 범용 TR-7 트리거·폴링·화면 연결은 S4-2.

-- ---------------------------------------------------------------------------
-- 날짜 헬퍼: 주어진 시각의 KST 날짜(today_kst()의 시각 지정판. 예약 작업·테스트가 시각을 넘긴다)
-- ---------------------------------------------------------------------------

create function private.kst_date(p_at timestamptz)
returns date
language sql immutable security definer set search_path = ''
as $$
  select (p_at at time zone 'Asia/Seoul')::date
$$;
revoke all on function private.kst_date(timestamptz) from public;

-- ---------------------------------------------------------------------------
-- 표(8.2)
-- ---------------------------------------------------------------------------

-- 규칙: 하루 중 KST 시각 1개 = 1행. activated_at null이면 미활성(미리보기 확인 전).
create table public.medication_schedules (
  id uuid primary key default gen_random_uuid(),
  medication_id uuid not null references public.medications (id) on delete cascade,
  time_of_day time not null check (time_of_day = date_trunc('minute', time_of_day)),
  rule text not null default 'daily' check (rule in ('daily')),
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  unique (medication_id, time_of_day)
);
create index medication_schedules_medication_id_idx on public.medication_schedules (medication_id);

-- 예정 시각 인스턴스. 시각을 바꾸면 체크 기록이 없는 미래 dose만 지우므로 남은 dose의 schedule은 null이 될 수 있다.
create table public.medication_doses (
  id uuid primary key default gen_random_uuid(),
  medication_id uuid not null references public.medications (id) on delete cascade,
  schedule_id uuid references public.medication_schedules (id) on delete set null,
  scheduled_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (medication_id, scheduled_at)
);
create index medication_doses_scheduled_at_idx on public.medication_doses (scheduled_at);

-- 체크 기록(F-05-R3·R3a). dose_id null = PRN 수동 기록. 취소는 canceled_at update(삭제 없음).
create table public.medication_logs (
  id uuid primary key default gen_random_uuid(),
  -- insert 때 트리거가 medications에서 복사한다(RLS는 조인 없이 이 열로 판정)
  profile_id uuid not null references public.profiles (id) on delete cascade,
  medication_id uuid not null references public.medications (id) on delete cascade,
  dose_id uuid references public.medication_doses (id),
  taken_at timestamptz not null default now(),
  checked_by uuid default auth.uid() references auth.users (id) on delete set null,
  canceled_at timestamptz,
  check (canceled_at is null or canceled_at >= taken_at)
);
-- AC-F05-3: 취소되지 않은 체크는 dose당 1건. PRN(dose_id null)은 제한 없음.
create unique index medication_logs_dose_once on public.medication_logs (dose_id) where canceled_at is null;
create index medication_logs_profile_id_idx on public.medication_logs (profile_id, taken_at desc);
create index medication_logs_medication_id_idx on public.medication_logs (medication_id);

-- insert: profile_id를 약에서 복사하고, dose가 그 약의 것인지, dose 없는 기록은 PRN 약만인지 확인한다.
create function private.medication_logs_fill()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_med public.medications;
begin
  select * into v_med from public.medications m where m.id = new.medication_id;
  if not found then
    raise exception 'medication_logs: 없는 약입니다' using errcode = '23503';
  end if;
  new.profile_id := v_med.profile_id;
  if new.dose_id is null then
    if not v_med.is_prn then
      raise exception 'medication_logs: 정시 일정 약은 예정 시각(dose)에 체크합니다' using errcode = '23514';
    end if;
  elsif not exists (select 1 from public.medication_doses d where d.id = new.dose_id and d.medication_id = new.medication_id) then
    raise exception 'medication_logs: 이 약의 예정 시각이 아닙니다' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function private.medication_logs_fill() from public;

create trigger medication_logs_fill
  before insert on public.medication_logs
  for each row execute function private.medication_logs_fill();

-- ---------------------------------------------------------------------------
-- RLS(8.5)
-- ---------------------------------------------------------------------------

alter table public.medication_schedules enable row level security;
alter table public.medication_doses enable row level security;
alter table public.medication_logs enable row level security;
revoke all on table public.medication_schedules, public.medication_doses, public.medication_logs from public, anon, authenticated;
grant all on table public.medication_schedules, public.medication_doses, public.medication_logs to service_role;

-- schedules: viewable / editable(두 헬퍼). 앱은 set_medication_schedule로만 바꾼다(dose 재계산).
grant select, insert, update, delete on table public.medication_schedules to authenticated;
create policy medication_schedules_select on public.medication_schedules
  for select to authenticated
  using (exists (
    select 1 from public.medications m
    where m.id = medication_id and m.profile_id in (select private.viewable_profile_ids())
  ));
create policy medication_schedules_insert on public.medication_schedules
  for insert to authenticated
  with check (exists (
    select 1 from public.medications m
    where m.id = medication_id and m.profile_id in (select private.editable_profile_ids())
  ));
create policy medication_schedules_update on public.medication_schedules
  for update to authenticated
  using (exists (
    select 1 from public.medications m
    where m.id = medication_id and m.profile_id in (select private.editable_profile_ids())
  ))
  with check (exists (
    select 1 from public.medications m
    where m.id = medication_id and m.profile_id in (select private.editable_profile_ids())
  ));
create policy medication_schedules_delete on public.medication_schedules
  for delete to authenticated
  using (exists (
    select 1 from public.medications m
    where m.id = medication_id and m.profile_id in (select private.editable_profile_ids())
  ));

-- doses: select viewable만. 사용자 쓰기 정책·권한 없음(definer 함수·예약 작업만).
grant select on table public.medication_doses to authenticated;
create policy medication_doses_select on public.medication_doses
  for select to authenticated
  using (exists (
    select 1 from public.medications m
    where m.id = medication_id and m.profile_id in (select private.viewable_profile_ids())
  ));

-- logs: select viewable, insert editable이고 checked_by = 본인. 사용자는 medication_id·dose_id만 넣을 수 있다
-- (taken_at = now(), checked_by = auth.uid()는 기본값으로만 채워진다. 범용 TR-7 덮어쓰기는 S4-2).
-- update는 canceled_at 열만, 체크한 본인, taken_at부터 30분 안(8.5). delete 권한 없음.
grant select on table public.medication_logs to authenticated;
grant insert (medication_id, dose_id) on table public.medication_logs to authenticated;
grant update (canceled_at) on table public.medication_logs to authenticated;
create policy medication_logs_select on public.medication_logs
  for select to authenticated
  using (profile_id in (select private.viewable_profile_ids()));
create policy medication_logs_insert on public.medication_logs
  for insert to authenticated
  with check (
    profile_id in (select private.editable_profile_ids())
    and checked_by = (select auth.uid())
    and canceled_at is null
  );
create policy medication_logs_update on public.medication_logs
  for update to authenticated
  using (checked_by = (select auth.uid()) and canceled_at is null and taken_at > now() - interval '30 minutes')
  with check (checked_by = (select auth.uid()) and canceled_at is not null);

-- ---------------------------------------------------------------------------
-- dose 생성(F-05-R3). p_from 이후 슬롯을 확인 날(KST)부터 30일치까지 만든다. 이미 있는 시각은 건너뛴다.
-- ---------------------------------------------------------------------------

create function private.generate_doses(p_medication_id uuid, p_from timestamptz)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_med public.medications;
  v_today date := private.kst_date(p_from);
  v_first date;
  v_last date;
  v_count int;
begin
  select * into v_med from public.medications m where m.id = p_medication_id;
  if not found or v_med.is_prn or v_med.status <> 'active' then
    return 0;
  end if;
  v_first := greatest(v_med.course_start, v_today);
  v_last := least(coalesce(v_med.expected_end_date, 'infinity'::date), v_today + 29);
  if v_last < v_first then
    return 0;
  end if;
  insert into public.medication_doses (medication_id, schedule_id, scheduled_at)
  select v_med.id, s.id, (d::date + s.time_of_day) at time zone 'Asia/Seoul'
  from public.medication_schedules s
  cross join generate_series(v_first::timestamp, v_last::timestamp, interval '1 day') as d
  where s.medication_id = v_med.id
    and s.activated_at is not null
    and ((d::date + s.time_of_day) at time zone 'Asia/Seoul') >= p_from
  on conflict (medication_id, scheduled_at) do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.generate_doses(uuid, timestamptz) from public;

-- 일정 확인·시각 바꾸기 본체(시각 지정판). 권한 검사는 public.set_medication_schedule이 한다.
-- p_is_prn: 앱 서버가 M-06 파서로 다시 계산한 값. PRN이면 p_times는 비어 있어야 한다.
-- 반환: 새로 만든 dose 수. 종료 예정일이 지난 약은 dose 없이 ended로 만들고 0을 돌려준다.
create function private.apply_medication_schedule(
  p_medication_id uuid,
  p_times text[],
  p_is_prn boolean,
  p_now timestamptz
)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_med public.medications;
  v_times time[];
begin
  select * into v_med from public.medications m where m.id = p_medication_id for update;
  if not found then
    raise exception 'set_medication_schedule: 없는 약입니다' using errcode = '42501';
  end if;
  if v_med.status <> 'active' then
    raise exception 'set_medication_schedule: 복용 중인 약이 아닙니다' using errcode = 'P0001';
  end if;

  if p_is_prn then
    if coalesce(cardinality(p_times), 0) <> 0 then
      raise exception 'set_medication_schedule: 필요할 때 먹는 약에는 시각을 정하지 않습니다' using errcode = '22023';
    end if;
  else
    if p_times is null or cardinality(p_times) < 1 or cardinality(p_times) > 6
      or exists (select 1 from unnest(p_times) t where t is null or t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
      or (select count(distinct t) from unnest(p_times) t) <> cardinality(p_times) then
      raise exception 'set_medication_schedule: 시각은 HH:MM 1~6개, 겹치지 않게' using errcode = '22023';
    end if;
    select array_agg(t::time order by t) into v_times from unnest(p_times) t;
  end if;

  -- 확정할 때 종료 예정일이 오늘(KST)보다 앞이면 dose 없이 ended(F-05-R3)
  if v_med.expected_end_date is not null and v_med.expected_end_date < private.kst_date(p_now) then
    update public.medications m set status = 'ended' where m.id = v_med.id;
    return 0;
  end if;

  -- 시각을 바꾸면 체크 기록이 없는 미래 dose를 지우고 새 시각으로 다시 만든다(F-05-R3)
  delete from public.medication_doses d
  where d.medication_id = v_med.id
    and d.scheduled_at >= p_now
    and not exists (select 1 from public.medication_logs l where l.dose_id = d.id);
  delete from public.medication_schedules s
  where s.medication_id = v_med.id
    and (p_is_prn or not (s.time_of_day = any (v_times)));

  update public.medications m set is_prn = p_is_prn where m.id = v_med.id;
  if p_is_prn then
    return 0;
  end if;

  insert into public.medication_schedules (medication_id, time_of_day, activated_at)
  select v_med.id, t, p_now from unnest(v_times) t
  on conflict (medication_id, time_of_day) do update set activated_at = coalesce(public.medication_schedules.activated_at, excluded.activated_at);
  return private.generate_doses(v_med.id, p_now);
end;
$$;
revoke all on function private.apply_medication_schedule(uuid, text[], boolean, timestamptz) from public;

-- 일정 미리보기 확인(사용자 세션). 편집 권한 필요, 감사 1건(값 없음).
create function public.set_medication_schedule(p_medication_id uuid, p_times text[], p_is_prn boolean)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_count int;
begin
  select m.profile_id into v_profile from public.medications m
  where m.id = p_medication_id and m.profile_id in (select private.editable_profile_ids());
  if not found then
    raise exception 'set_medication_schedule: 편집 권한이 없거나 없는 약입니다' using errcode = '42501';
  end if;
  v_count := private.apply_medication_schedule(p_medication_id, p_times, coalesce(p_is_prn, false), now());
  perform private.write_audit('user', auth.uid(), v_profile, 'medication_schedule_set', 'medication:' || p_medication_id);
  return v_count;
end;
$$;
revoke all on function public.set_medication_schedule(uuid, text[], boolean) from public, anon;
grant execute on function public.set_medication_schedule(uuid, text[], boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 예약 작업(F-05-R3·R4). pg_cron 식은 UTC: KST 00:05 = '5 15 * * *'.
-- ---------------------------------------------------------------------------

-- 활성 일정이 있는 active 약의 dose를 앞으로 30일치까지 채운다(이미 있는 시각은 건너뜀).
create function private.extend_doses(p_now timestamptz default now())
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_total int := 0;
begin
  for v_id in
    select m.id from public.medications m
    where m.status = 'active' and not m.is_prn
      and (m.expected_end_date is null or m.expected_end_date >= private.kst_date(p_now))
      and exists (select 1 from public.medication_schedules s where s.medication_id = m.id and s.activated_at is not null)
  loop
    v_total := v_total + private.generate_doses(v_id, p_now);
  end loop;
  return v_total;
end;
$$;
revoke all on function private.extend_doses(timestamptz) from public;

-- 종료 예정일이 지난 active 약의 저장된 status를 unknown으로 맞춘다(F-05-R4). 화면·카드는 이를 기다리지 않고 날짜로 판정한다.
create function private.mark_overdue_medications(p_today date default private.today_kst())
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int;
begin
  update public.medications m
  set status = 'unknown'
  where m.status = 'active' and m.expected_end_date is not null and m.expected_end_date < p_today;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function private.mark_overdue_medications(date) from public;

select cron.schedule('medication-status-unknown', '5 15 * * *', $$select private.mark_overdue_medications()$$);
select cron.schedule('extend-doses', '5 15 * * *', $$select private.extend_doses()$$);
