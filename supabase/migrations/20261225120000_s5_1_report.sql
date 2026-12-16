-- S5-1 신고와 즉시 숨김(PRD F-13-R1~R3, 8.2 issue_reports, 8.4 report_issue, 8.5 issue_reports RLS).
-- masking_miss 신고는 같은 트랜잭션에서 document_pages.hidden_at을 채운다(보기 전용 가족의 신고도 즉시).
-- 숨긴 페이지는 can_view_page(S1-3)가 이미 누구에게도 돌려주지 않으므로(0a) 서명 URL이 발급되지 않는다(AC-F13-1).
-- 재가리기(숨김 페이지 is_manager·본인 열람, hidden_at 해제, AC-F13-3)는 Stage 1이라 여기서 만들지 않는다.
-- issue_reports에는 유형·document_id·page_no·신고자·시각만 둔다. 자유 텍스트·값 열 없음(F-13 금지 사항, AC-F13-2).

create type public.issue_kind as enum ('masking_miss', 'extraction_error');

create table public.issue_reports (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents (id) on delete cascade,
  page_no int not null check (page_no between 1 and 10),
  kind public.issue_kind not null,
  reported_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  -- 해결 처리는 definer 함수만(재가리기와 함께 Stage 1)
  resolved_at timestamptz
);
create index issue_reports_document_id_idx on public.issue_reports (document_id);

alter table public.issue_reports enable row level security;
revoke all on table public.issue_reports from public, anon, authenticated;

-- select: viewable 프로필의 서류에 대한 신고. insert·update·delete 사용자 정책 없음(report_issue만).
grant select on table public.issue_reports to authenticated;
create policy issue_reports_select on public.issue_reports
  for select to authenticated
  using (
    exists (
      select 1 from public.documents d
      where d.id = issue_reports.document_id
        and d.profile_id in (select private.viewable_profile_ids())
    )
  );
grant all on table public.issue_reports to service_role;

-- ---------------------------------------------------------------------------
-- report_issue(document_id, page_no, kind): viewable이면 누구나(보기 전용 포함).
-- 신고 1행, masking_miss면 hidden_at = now(), 감사 1건, 운영자 경보 1건(건수·ID만, F-13-R3).
-- ---------------------------------------------------------------------------

create function public.report_issue(p_document_id uuid, p_page_no int, p_kind public.issue_kind)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile_id uuid;
  v_page_id uuid;
  v_report_id uuid;
begin
  if p_kind is null then
    raise exception 'report_issue: 신고 유형이 없습니다' using errcode = '22023';
  end if;

  select d.profile_id, dp.id into v_profile_id, v_page_id
  from public.document_pages dp
  join public.documents d on d.id = dp.document_id
  where dp.document_id = p_document_id
    and dp.page_no = p_page_no
    and d.profile_id in (select private.viewable_profile_ids())
  for update of dp;
  if not found then
    raise exception 'report_issue: 볼 수 없거나 없는 페이지입니다' using errcode = '42501';
  end if;

  insert into public.issue_reports (document_id, page_no, kind, reported_by)
  values (p_document_id, p_page_no, p_kind, auth.uid())
  returning id into v_report_id;

  if p_kind = 'masking_miss' then
    update public.document_pages set hidden_at = now()
    where id = v_page_id and hidden_at is null;
  end if;

  perform private.write_audit('user', auth.uid(), v_profile_id, 'issue_reported', 'issue_report:' || v_report_id);
  insert into public.ops_alerts (kind, document_id) values ('issue_reported', p_document_id);
end;
$$;

revoke all on function public.report_issue(uuid, int, public.issue_kind) from public, anon;
grant execute on function public.report_issue(uuid, int, public.issue_kind) to authenticated;
