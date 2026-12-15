-- S2-3 진료과별 타임라인(PRD F-03, 5.3.3 DEP-5).
-- 타임라인 조회는 records RLS(viewable_profile_ids)와 records_profile_id_idx(profile_id, occurred_on desc, S2-2)로 한다.
-- 이 마이그레이션은 미분류 기록의 진료과 지정(DEP-5 "타임라인에서 바로 진료과를 지정", can_edit)만 더한다.
-- 코드는 사용 중인 기준표 코드(private.active_department_codes)만 받는다. 권한·미분류 여부도 여기서 본다.

-- 사용 중인 D-09 코드(lib/records/departments.ts의 active 코드와 같아야 한다. tests/timeline.test.tsx가 어긋남을 잡는다).
-- 기준표 버전을 올리면(DEP-6) 새 마이그레이션에서 이 함수를 다시 만든다.
create function private.active_department_codes()
returns text[]
language sql immutable set search_path = ''
as $$
  select array['GP', 'IM', 'IM-CARD', 'IM-GI', 'IM-PUL', 'IM-ENDO', 'IM-NEPH', 'IM-HO', 'IM-ID', 'IM-RHEU', 'IM-ALLE', 'NR', 'NP', 'GS', 'OS', 'NS', 'CS', 'PS', 'AN', 'OG', 'PD', 'OPH', 'ENT', 'DER', 'URO', 'RAD', 'RO', 'PATH', 'LM', 'TB', 'RM', 'NM', 'FM', 'EM', 'OEM', 'PM', 'DEN', 'KM', 'ETC']::text[]
$$;
revoke all on function private.active_department_codes() from public;

create function public.set_record_department(p_record_id uuid, p_department_code text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_rec public.records;
begin
  select * into v_rec from public.records r
  where r.id = p_record_id and r.profile_id in (select private.editable_profile_ids())
  for update;
  if not found then
    raise exception 'set_record_department: 편집 권한이 없거나 없는 기록입니다' using errcode = '42501';
  end if;
  if p_department_code is null or not (p_department_code = any (private.active_department_codes())) then
    raise exception 'set_record_department: 기준표(D-09)에 없는 진료과 코드입니다' using errcode = '22023';
  end if;
  if v_rec.department_code is not null then
    raise exception 'set_record_department: 이미 진료과가 정해진 기록입니다' using errcode = 'P0001';
  end if;
  update public.records r
  set department_code = p_department_code, department_source = 'user'
  where r.id = v_rec.id;
  perform private.write_audit('user', auth.uid(), v_rec.profile_id, 'record_department_set', 'record:' || v_rec.id);
end;
$$;

revoke all on function public.set_record_department(uuid, text) from public, anon;
grant execute on function public.set_record_department(uuid, text) to authenticated;
