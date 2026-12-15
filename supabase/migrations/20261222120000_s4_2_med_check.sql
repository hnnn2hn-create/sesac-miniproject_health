-- S4-2 복약 체크·취소·동기화(PRD F-05-R3a·R4~R7, 8.9 TR-7, NFR-12, AC-F05-9~13, AC-F04-6·10)와 S4-1 검토 반영.
-- 체크는 medication_logs insert, 취소는 canceled_at update(삭제 없음). 가족 화면 반영은 앱의 3초 폴링(Realtime·S-05는 Stage 1).
-- 재확인 답하기·복용 그만두기는 definer 함수로만(미래 dose 정리가 함께 일어나야 하고 dose에는 사용자 쓰기 권한이 없다).
-- S4-1 검토 반영:
--   ① medication_schedules 직접 쓰기 권한 회수(8.5: 앱은 set_medication_schedule로만 바꾼다. 직접 insert로 1,440개 시각을 만들면
--      extend_doses가 dose 수만 건을 만들 수 있었다)
--   ② 시각 바꾸기·그만두기 때 "취소된 체크만 있는" 미래 dose도 그 취소 기록과 함께 지운다(남으면 놓침으로 보였다)
--   ③ canceled_at은 TR-7이 now()로 덮어쓴다(사용자가 고른 시각을 믿지 않음)
--   ④ PRN 여부는 확정(confirm_document) 때 서버가 M-06 파서로 정해 저장하고, set_medication_schedule은 저장값과 다른 p_is_prn을 거부한다
--   ⑤ 체크는 예정 시각 2시간 전부터, 복용 중(active)인 약만(사용자 세션)
--   ⑥ extend_doses는 약 하나가 실패해도 나머지를 계속 만들고 실패는 ops_alerts에 종류만 남긴다(값 없음)

-- ---------------------------------------------------------------------------
-- ① medication_schedules: select만 남긴다
-- ---------------------------------------------------------------------------

revoke insert, update, delete on table public.medication_schedules from authenticated;
drop policy medication_schedules_insert on public.medication_schedules;
drop policy medication_schedules_update on public.medication_schedules;
drop policy medication_schedules_delete on public.medication_schedules;

-- ---------------------------------------------------------------------------
-- ② 미래 dose 정리: 취소되지 않은 체크가 없는 p_now 이후 dose를 지운다(취소된 체크 기록도 함께).
-- 이미 체크된 dose와 지난 dose는 남는다(AC-F05-12).
-- ---------------------------------------------------------------------------

create function private.drop_future_unchecked_doses(p_medication_id uuid, p_now timestamptz)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  select coalesce(array_agg(d.id), '{}') into v_ids
  from public.medication_doses d
  where d.medication_id = p_medication_id
    and d.scheduled_at >= p_now
    and not exists (select 1 from public.medication_logs l where l.dose_id = d.id and l.canceled_at is null);
  delete from public.medication_logs l where l.dose_id = any (v_ids);
  delete from public.medication_doses d where d.id = any (v_ids);
  return cardinality(v_ids);
end;
$$;
revoke all on function private.drop_future_unchecked_doses(uuid, timestamptz) from public;

-- 일정 확인·시각 바꾸기 본체(S4-1과 같고 ②·④만 바뀜). p_is_prn은 저장된 is_prn과 같아야 한다.
create or replace function private.apply_medication_schedule(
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
  -- ④ PRN 여부는 확정 때 저장된 값만 믿는다
  if p_is_prn is distinct from v_med.is_prn then
    raise exception 'set_medication_schedule: 필요할 때 먹는 약인지가 저장된 값과 다릅니다' using errcode = '22023';
  end if;

  if v_med.is_prn then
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

  -- ② 시각을 바꾸면 체크되지 않은 미래 dose(취소만 된 것 포함)를 지우고 새 시각으로 다시 만든다(F-05-R3)
  perform private.drop_future_unchecked_doses(v_med.id, p_now);
  delete from public.medication_schedules s
  where s.medication_id = v_med.id
    and (v_med.is_prn or not (s.time_of_day = any (v_times)));
  if v_med.is_prn then
    return 0;
  end if;

  insert into public.medication_schedules (medication_id, time_of_day, activated_at)
  select v_med.id, t, p_now from unnest(v_times) t
  on conflict (medication_id, time_of_day) do update set activated_at = coalesce(public.medication_schedules.activated_at, excluded.activated_at);
  return private.generate_doses(v_med.id, p_now);
end;
$$;

-- ---------------------------------------------------------------------------
-- ④ confirm_document: 새 약·병합 약의 is_prn을 서버 계획(M-06 파서 결과, line.is_prn·set.is_prn)으로 저장한다.
-- S2-2 본문과 같고 is_prn 두 줄만 더했다.
-- ---------------------------------------------------------------------------

create or replace function public.confirm_document(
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

  update public.extraction_fields f
  set confirmed_value_json = case when p_values ? f.field_path then p_values -> f.field_path else f.value_json end,
      confirmed_by = v_actor,
      confirmed_at = now()
  where f.extraction_id = v_ext.id;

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
          is_prn = coalesce((v_set ->> 'is_prn')::boolean, m.is_prn),
          course_start = (v_set ->> 'course_start')::date,
          expected_end_date = (v_set ->> 'expected_end_date')::date,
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
        total_days, instructions_raw, is_prn, course_start, expected_end_date, status
      ) values (
        v_doc.profile_id, array[v_rec_id], 'document',
        v_line ->> 'drug_name_raw', v_line ->> 'drug_code', (v_line ->> 'dose_per_time')::numeric, v_line ->> 'dose_unit',
        (v_line ->> 'times_per_day')::int, (v_line ->> 'total_days')::int, v_line ->> 'instructions_raw',
        coalesce((v_line ->> 'is_prn')::boolean, false),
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

-- ---------------------------------------------------------------------------
-- TR-7(8.9): 사용자 세션의 변경은 테이블별 허용 컬럼만. security invoker이고 current_user가 authenticated·anon일 때만 검사한다
-- (definer 함수·워커의 변경은 건너뜀). 열 권한(S1-1·S1-2·S4-1)과 함께 두 겹으로 막는다.
-- medication_logs: insert 때 checked_by = auth.uid(), taken_at = now()로 덮어쓰고(AC-F05-10), 예정 2시간 전부터·active 약만(⑤).
--   update는 canceled_at null → now()만(③), taken_at + 30분 안.
-- ---------------------------------------------------------------------------

create function private.tr7_user_columns()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
declare
  v_new jsonb;
  v_old jsonb;
  v_col text;
  v_at timestamptz;
  v_status text;
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if tg_table_name = 'medication_logs' and tg_op = 'INSERT' then
    new.checked_by := auth.uid();
    new.taken_at := now();
    new.canceled_at := null;
    -- 볼 수 없는 약·dose는 여기서 찾지 못한다(RLS). 그 경우 insert 정책이 거부한다.
    select m.status::text into v_status from public.medications m where m.id = new.medication_id;
    if found and v_status <> 'active' then
      raise exception 'TR-7: 복용 중인 약만 체크할 수 있습니다' using errcode = '22023';
    end if;
    if new.dose_id is not null then
      select d.scheduled_at into v_at from public.medication_doses d where d.id = new.dose_id;
      if found and v_at > now() + interval '2 hours' then
        raise exception 'TR-7: 예정 시각 2시간 전부터 체크할 수 있습니다' using errcode = '22023';
      end if;
    end if;
    return new;
  end if;

  v_new := to_jsonb(new);
  v_old := to_jsonb(old);

  if tg_table_name = 'medication_logs' then
    if (v_new - 'canceled_at') <> (v_old - 'canceled_at') then
      raise exception 'TR-7: 체크 기록은 취소 시각만 바꿀 수 있습니다' using errcode = '42501';
    end if;
    if old.canceled_at is not null or new.canceled_at is null then
      raise exception 'TR-7: 취소는 한 번만, 되돌릴 수 없습니다' using errcode = '42501';
    end if;
    if old.taken_at + interval '30 minutes' < now() then
      raise exception 'TR-7: 체크한 지 30분이 지나 취소할 수 없습니다' using errcode = '42501';
    end if;
    new.canceled_at := now();
  elsif tg_table_name = 'consents' then
    if (v_new - 'withdrawn_at') <> (v_old - 'withdrawn_at')
      or (new.withdrawn_at is distinct from old.withdrawn_at and (old.withdrawn_at is not null or new.withdrawn_at is null)) then
      raise exception 'TR-7: 동의는 철회 시각을 한 번 정하는 것만 됩니다' using errcode = '42501';
    end if;
  elsif tg_table_name = 'document_pages' then
    if (v_new - 'hidden_at') <> (v_old - 'hidden_at')
      or (new.hidden_at is distinct from old.hidden_at and (old.hidden_at is not null or new.hidden_at is null)) then
      raise exception 'TR-7: 페이지는 숨기기만 할 수 있습니다' using errcode = '42501';
    end if;
  else
    foreach v_col in array case tg_table_name
      when 'profiles' then array['account_user_id', 'birth_date', 'deletion_requested_at']
      when 'documents' then array['status', 'identifier_masked']
      else array[]::text[] end
    loop
      if (v_new -> v_col) is distinct from (v_old -> v_col) then
        raise exception 'TR-7: 바꿀 수 없는 항목입니다(%)', v_col using errcode = '42501';
      end if;
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function private.tr7_user_columns() from public;

create trigger tr7_user_columns before insert or update on public.medication_logs
  for each row execute function private.tr7_user_columns();
create trigger tr7_user_columns before update on public.profiles
  for each row execute function private.tr7_user_columns();
create trigger tr7_user_columns before update on public.consents
  for each row execute function private.tr7_user_columns();
create trigger tr7_user_columns before update on public.documents
  for each row execute function private.tr7_user_columns();
create trigger tr7_user_columns before update on public.document_pages
  for each row execute function private.tr7_user_columns();

-- ---------------------------------------------------------------------------
-- 재확인 답하기(F-05-R4·R7, AC-F05-13)·복용 그만두기(AC-F05-12). 시각 지정판 + 사용자 함수(편집 권한, 감사 1건, 값 없음).
-- 예: 종료 예정일이 지났으면(또는 unknown) 장기 복용으로 보고 expected_end_date = null, 남은 dose를 앞으로 30일치까지 채운다.
--     30일 주기 재확인이면 status_confirmed_at만 갱신한다.
-- 아니오: 종료 예정일이 지났으면 ended, 아니면 stopped_by_user. 체크 없는 미래 dose를 지운다.
-- ---------------------------------------------------------------------------

create function private.answer_medication_recheck(p_medication_id uuid, p_still_taking boolean, p_now timestamptz)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_med public.medications;
  v_past_end boolean;
begin
  select * into v_med from public.medications m where m.id = p_medication_id for update;
  if not found then
    raise exception 'answer_medication_recheck: 없는 약입니다' using errcode = '42501';
  end if;
  if v_med.status not in ('active', 'unknown') then
    raise exception 'answer_medication_recheck: 이미 끝난 약입니다' using errcode = 'P0001';
  end if;
  v_past_end := v_med.status = 'unknown'
    or (v_med.expected_end_date is not null and v_med.expected_end_date < private.kst_date(p_now));

  if p_still_taking then
    update public.medications m
    set status = 'active',
        status_confirmed_at = p_now,
        expected_end_date = case when v_past_end then null else m.expected_end_date end
    where m.id = v_med.id;
    return private.generate_doses(v_med.id, p_now);
  end if;

  update public.medications m
  set status = case when v_past_end then 'ended'::public.medication_status else 'stopped_by_user'::public.medication_status end,
      status_confirmed_at = p_now
  where m.id = v_med.id;
  perform private.drop_future_unchecked_doses(v_med.id, p_now);
  return 0;
end;
$$;
revoke all on function private.answer_medication_recheck(uuid, boolean, timestamptz) from public;

create function private.stop_medication(p_medication_id uuid, p_now timestamptz)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_med public.medications;
begin
  select * into v_med from public.medications m where m.id = p_medication_id for update;
  if not found then
    raise exception 'stop_medication: 없는 약입니다' using errcode = '42501';
  end if;
  if v_med.status not in ('active', 'unknown') then
    raise exception 'stop_medication: 이미 끝난 약입니다' using errcode = 'P0001';
  end if;
  update public.medications m set status = 'stopped_by_user', status_confirmed_at = p_now where m.id = v_med.id;
  return private.drop_future_unchecked_doses(v_med.id, p_now);
end;
$$;
revoke all on function private.stop_medication(uuid, timestamptz) from public;

create function public.answer_medication_recheck(p_medication_id uuid, p_still_taking boolean)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_count int;
begin
  select m.profile_id into v_profile from public.medications m
  where m.id = p_medication_id and m.profile_id in (select private.editable_profile_ids());
  if not found or p_still_taking is null then
    raise exception 'answer_medication_recheck: 편집 권한이 없거나 없는 약입니다' using errcode = '42501';
  end if;
  v_count := private.answer_medication_recheck(p_medication_id, p_still_taking, now());
  perform private.write_audit('user', auth.uid(), v_profile,
    case when p_still_taking then 'medication_recheck_yes' else 'medication_recheck_no' end, 'medication:' || p_medication_id);
  return v_count;
end;
$$;
revoke all on function public.answer_medication_recheck(uuid, boolean) from public, anon;
grant execute on function public.answer_medication_recheck(uuid, boolean) to authenticated;

create function public.stop_medication(p_medication_id uuid)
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
    raise exception 'stop_medication: 편집 권한이 없거나 없는 약입니다' using errcode = '42501';
  end if;
  v_count := private.stop_medication(p_medication_id, now());
  perform private.write_audit('user', auth.uid(), v_profile, 'medication_stopped', 'medication:' || p_medication_id);
  return v_count;
end;
$$;
revoke all on function public.stop_medication(uuid) from public, anon;
grant execute on function public.stop_medication(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- ⑥ extend_doses: 약마다 따로 처리하고 실패는 ops_alerts에 종류만 남긴다(약 이름·값 없음).
-- ---------------------------------------------------------------------------

create or replace function private.extend_doses(p_now timestamptz default now())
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
    begin
      v_total := v_total + private.generate_doses(v_id, p_now);
    exception when others then
      insert into public.ops_alerts (kind) values ('extend_doses_failed');
    end;
  end loop;
  return v_total;
end;
$$;
