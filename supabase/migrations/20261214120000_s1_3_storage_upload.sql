-- S1-3 기기에서 가리기와 업로드: documents 버킷·Storage 정책·enqueue_mask_check·can_view_page
-- PRD F-01-R1·R2·R2a·R13, E1, 8.4 함수 표, 8.5 Storage 정책, NFR-04.
-- 규칙(MVP-SPEC 2절): 함수는 security definer + set search_path = '', 헬퍼는 private 스키마.
-- 사용자 세션에는 storage.objects select·update·delete 정책을 두지 않는다(8.5, 2026-12-11 결정).
-- 페이지 이미지는 Route Handler(/api/pages/[id]/url)가 can_view_page로 확인한 뒤 서명 URL 전용 모듈이 30초 URL을 만든다.

-- ---------------------------------------------------------------------------
-- 버킷: 비공개, 기기에서 칠해 다시 만든 JPEG만, 파일당 20MB(F-01-R1 ①)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 20971520, array['image/jpeg']);

-- ---------------------------------------------------------------------------
-- 경로 규칙: {profile_id}/{document_id}/{page}.jpg, page는 1~10(서류당 10페이지, F-01-R1)
-- ---------------------------------------------------------------------------

create function private.document_object_path(p_profile_id uuid, p_document_id uuid, p_page_no int)
returns text
language sql immutable security definer set search_path = ''
as $$
  select p_profile_id::text || '/' || p_document_id::text || '/' || p_page_no::text || '.jpg'
$$;
revoke all on function private.document_object_path(uuid, uuid, int) from public;

-- Storage insert 판정(8.5): 경로 형식이 맞고, profile_id가 편집 가능 목록에 있고,
-- 같은 profile_id의 documents 행이 현재 사용자가 올린 uploaded 상태일 때만 true.
create function private.can_insert_document_object(p_name text)
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_parts text[];
  v_profile_id uuid;
  v_document_id uuid;
  v_page_no int;
begin
  v_parts := regexp_match(
    p_name,
    '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/([1-9]|10)\.jpg$'
  );
  if v_parts is null then
    return false;
  end if;
  v_profile_id := v_parts[1]::uuid;
  v_document_id := v_parts[2]::uuid;
  v_page_no := v_parts[3]::int;
  return v_profile_id in (select private.editable_profile_ids())
    and exists (
      select 1 from public.documents d
      where d.id = v_document_id
        and d.profile_id = v_profile_id
        and d.uploaded_by = auth.uid()
        and d.status = 'uploaded'
    );
end;
$$;
revoke all on function private.can_insert_document_object(text) from public;
grant execute on function private.can_insert_document_object(text) to authenticated;

create policy documents_bucket_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents' and private.can_insert_document_object(name));

-- ---------------------------------------------------------------------------
-- enqueue_mask_check(document_id, page_count): 업로드 마지막 단계(F-01-R13, 8.4)
-- ---------------------------------------------------------------------------

-- 확인: 호출자가 업로더이고 status = uploaded, 페이지 1~page_count가 빠짐없이 document_pages에 있고
-- 각 페이지 경로가 규칙대로이며 그 객체가 버킷에 있다. 가림 영역이 0개인 페이지는 "번호 없음" 확인이
-- 있어야 한다(E1: 서류 유형과 상관없이). 통과하면 페이지마다 mask_check 작업을 넣고 status = verifying.
create function public.enqueue_mask_check(p_document_id uuid, p_page_count int)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_doc public.documents%rowtype;
begin
  select * into v_doc from public.documents d where d.id = p_document_id for update;
  if not found or v_doc.uploaded_by is distinct from auth.uid() then
    raise exception 'enqueue_mask_check: 올린 사람만 부를 수 있습니다' using errcode = '42501';
  end if;
  if v_doc.profile_id not in (select private.editable_profile_ids()) then
    raise exception 'enqueue_mask_check: 편집 권한이 없습니다' using errcode = '42501';
  end if;
  if v_doc.status <> 'uploaded' then
    raise exception 'enqueue_mask_check: 이미 보낸 서류입니다' using errcode = 'P0001';
  end if;
  if p_page_count is null or p_page_count < 1 or p_page_count > 10 then
    raise exception 'enqueue_mask_check: 페이지 수는 1~10입니다' using errcode = '22023';
  end if;

  if (select count(*) from public.document_pages dp where dp.document_id = p_document_id) <> p_page_count
    or exists (
      select 1 from generate_series(1, p_page_count) as g(n)
      where not exists (
        select 1 from public.document_pages dp
        where dp.document_id = p_document_id
          and dp.page_no = g.n
          and dp.storage_path = private.document_object_path(v_doc.profile_id, v_doc.id, g.n)
          and exists (
            select 1 from storage.objects o
            where o.bucket_id = 'documents' and o.name = dp.storage_path
          )
      )
    ) then
    raise exception 'enqueue_mask_check: 페이지 행이나 이미지가 빠졌습니다' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.document_pages dp
    where dp.document_id = p_document_id
      and jsonb_array_length(dp.mask_regions) = 0
      and not dp.no_identifier_confirmed
  ) then
    raise exception 'enqueue_mask_check: 가린 곳이 없는 페이지는 "번호 없음" 확인이 필요합니다' using errcode = 'P0001';
  end if;

  insert into public.jobs (kind, document_id, page_no)
  select 'mask_check', p_document_id, g.n from generate_series(1, p_page_count) as g(n);

  update public.documents set status = 'verifying' where id = p_document_id;
end;
$$;
revoke all on function public.enqueue_mask_check(uuid, int) from public;
grant execute on function public.enqueue_mask_check(uuid, int) to authenticated;

-- ---------------------------------------------------------------------------
-- can_view_page(page_id): 서명 URL 발급 전 확인(8.5 조회 조건 ①~③)
-- ---------------------------------------------------------------------------

-- ① 서류의 프로필이 viewable ② hidden_at이 null(0a는 숨김 페이지를 누구에게도 돌려주지 않음)
-- ③ masked_at이 채워짐(워커 가림 확인 통과)이고 storage_path 객체가 버킷에 있음.
-- 통과하면 storage_path, 아니면 null.
create function public.can_view_page(p_page_id uuid)
returns text
language sql stable security definer set search_path = ''
as $$
  select dp.storage_path
  from public.document_pages dp
  join public.documents d on d.id = dp.document_id
  where dp.id = p_page_id
    and d.profile_id in (select private.viewable_profile_ids())
    and dp.hidden_at is null
    and dp.masked_at is not null
    and exists (
      select 1 from storage.objects o
      where o.bucket_id = 'documents' and o.name = dp.storage_path
    )
$$;
revoke all on function public.can_view_page(uuid) from public;
grant execute on function public.can_view_page(uuid) to authenticated;
