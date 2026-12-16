-- 직접 가리기(영역 위치) 확인 필수(사용자 결정 2026-12-16, docs/verification/S3-3.md "사용자 결정 반영").
-- 실촬영 식별자 영역 100개(D-12b) 누락 0건이 확인되기 전까지 모든 페이지는 업로더가 "가린 곳이 식별자를 모두
-- 덮었다"고 확인해야 enqueue_mask_check를 통과한다(NFR-02, Q-23 기본값, F-01-R2a ③).
--
-- 기록: document_pages.mask_confirmed_at·mask_confirmed_by. 업로더는 insert 때 mask_confirmed_at에 아무 시각이나
-- 넣어 "확인함"만 알린다. 값은 트리거가 서버 시각(now())과 auth.uid()로 덮어쓴다(클라이언트 값을 믿지 않음).
-- mask_confirmed_by는 사용자 insert 권한이 없다. 이후 변경은 TR-7(document_pages는 hidden_at만)이 막는다.
--
-- 끄는 법(D-12b 통과 뒤): 새 마이그레이션에서 private.mask_confirm_required()가 false를 돌려주게 바꾼다.
-- 앱 쪽 스위치는 lib/upload/limits.ts의 MASK_CONFIRM_REQUIRED. 기록 열은 그대로 둔다.

alter table public.document_pages
  add column mask_confirmed_at timestamptz,
  add column mask_confirmed_by uuid references auth.users (id) on delete set null;

grant insert (mask_confirmed_at) on table public.document_pages to authenticated;

create function private.stamp_mask_confirmation()
returns trigger
language plpgsql security invoker set search_path = ''
as $$
begin
  if new.mask_confirmed_at is not null then
    new.mask_confirmed_at := now();
    new.mask_confirmed_by := auth.uid();
  else
    new.mask_confirmed_by := null;
  end if;
  return new;
end;
$$;
revoke all on function private.stamp_mask_confirmation() from public;

create trigger stamp_mask_confirmation before insert on public.document_pages
  for each row execute function private.stamp_mask_confirmation();

-- 하나뿐인 DB 스위치. true인 동안 enqueue_mask_check가 확인 없는 페이지를 거부한다.
create function private.mask_confirm_required()
returns boolean
language sql immutable set search_path = ''
as $$ select true $$;
revoke all on function private.mask_confirm_required() from public;

-- S1-3 정의에 "가림 위치 확인" 조건 하나를 더한다(나머지는 그대로).
create or replace function public.enqueue_mask_check(p_document_id uuid, p_page_count int)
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

  if private.mask_confirm_required() and exists (
    select 1 from public.document_pages dp
    where dp.document_id = p_document_id
      and dp.mask_confirmed_at is null
  ) then
    raise exception 'enqueue_mask_check: 모든 페이지에서 가린 곳 확인이 필요합니다' using errcode = 'P0001';
  end if;

  insert into public.jobs (kind, document_id, page_no)
  select 'mask_check', p_document_id, g.n from generate_series(1, p_page_count) as g(n);

  update public.documents set status = 'verifying' where id = p_document_id;
end;
$$;
