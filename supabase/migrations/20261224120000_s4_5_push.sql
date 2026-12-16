-- S4-5 웹 푸시 알림(PRD F-15-R1~R8, 5.3.5 M-09, 8.2·8.5 push_subscriptions·notification_prefs·notification_deliveries, NFR-20).
-- ① 표 3개와 RLS: 구독은 본인만, 설정은 수신자 본인 + 볼 수 있는 프로필만, 발송 기록은 사용자 정책 없음(워커만)
-- ② 권한 철회 트리거(F-15-R5): profile_access의 can_view가 꺼지거나 revoked_at이 정해지거나 행이 지워지면 그 사람의 설정을 enabled = false
-- ③ notify 작업(F-15-R7): pg_cron이 매분 jobs에 notify 1건을 넣고(이미 대기 중이면 넣지 않음), insert 트리거가 워커를 깨운다.
--    워커(lib/worker/notify.ts)가 notify_candidates로 후보를 받고 M-09 시각 판정(lib/notify/rules.ts) 뒤
--    claim_notification_delivery로 (dose, kind, recipient)마다 1번만 기록을 만들고 보낸다(F-15-R4).
-- 웹 푸시는 앱 서버(Node web-push)가 보내므로 VAPID 키는 서버 환경 변수에만 둔다. DB는 키를 쓰지 않는다(Vault 불필요).
-- 발송 기록에는 약 이름·본문 컬럼이 없다(NFR-07). 수신자는 audit_subjects 가명(recipient_ref)으로만 남긴다.

-- ---------------------------------------------------------------------------
-- 열거형. job_kind에 notify를 더한다(새 값은 이 파일 안 SQL 함수 본문에서 쓰지 않고 plpgsql에서만 쓴다).
-- ---------------------------------------------------------------------------

alter type public.job_kind add value if not exists 'notify';

create type public.notification_kind as enum ('dose', 'missed_dose', 'supply_end', 'emergency_view');
create type public.notification_channel as enum ('web_push', 'alimtalk');

-- ---------------------------------------------------------------------------
-- 표(8.2)
-- ---------------------------------------------------------------------------

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 2048),
  p256dh text not null check (length(p256dh) between 1 and 256),
  auth text not null check (length(auth) between 1 and 64),
  user_agent_family text check (user_agent_family is null or length(user_agent_family) <= 40),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

-- 조용한 시간은 KST 시각(F-15-R3 기본 22:00~07:00). 미복용 알림에만 적용한다(워커 규칙).
create table public.notification_prefs (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  recipient_user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind public.notification_kind not null,
  enabled boolean not null default false,
  quiet_start time not null default '22:00' check (quiet_start = date_trunc('minute', quiet_start)),
  quiet_end time not null default '07:00' check (quiet_end = date_trunc('minute', quiet_end)),
  unique (profile_id, recipient_user_id, kind)
);
create index notification_prefs_recipient_idx on public.notification_prefs (recipient_user_id);

create table public.notification_deliveries (
  id uuid primary key default gen_random_uuid(),
  dose_id uuid not null references public.medication_doses (id) on delete cascade,
  kind public.notification_kind not null,
  -- audit_subjects 가명(FK 아님, 8.12)
  recipient_ref uuid not null,
  channel public.notification_channel not null default 'web_push',
  template_id text not null check (template_id ~ '^[a-z_0-9]{1,40}$'),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'gone')),
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  latency_ms int check (latency_ms is null or latency_ms >= 0),
  created_at timestamptz not null default now(),
  unique (dose_id, kind, recipient_ref)
);

-- ---------------------------------------------------------------------------
-- RLS(8.5)
-- ---------------------------------------------------------------------------

alter table public.push_subscriptions enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.notification_deliveries enable row level security;
revoke all on table public.push_subscriptions, public.notification_prefs, public.notification_deliveries
  from public, anon, authenticated;
grant all on table public.push_subscriptions, public.notification_prefs, public.notification_deliveries to service_role;

-- push_subscriptions: 본인만 select/insert/delete. update 없음(재구독은 삭제 후 insert).
grant select, delete on table public.push_subscriptions to authenticated;
grant insert (endpoint, p256dh, auth, user_agent_family) on table public.push_subscriptions to authenticated;
create policy push_subscriptions_select on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));
create policy push_subscriptions_insert on public.push_subscriptions
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy push_subscriptions_delete on public.push_subscriptions
  for delete to authenticated using (user_id = (select auth.uid()));

-- notification_prefs: 수신자 본인이고 그 프로필을 볼 수 있을 때만(F-15-R5). 철회 뒤에는 보이지도 바꾸지도 못한다.
grant select, delete on table public.notification_prefs to authenticated;
grant insert (profile_id, kind, enabled, quiet_start, quiet_end) on table public.notification_prefs to authenticated;
grant update (enabled, quiet_start, quiet_end) on table public.notification_prefs to authenticated;
create policy notification_prefs_select on public.notification_prefs
  for select to authenticated
  using (recipient_user_id = (select auth.uid()) and profile_id in (select private.viewable_profile_ids()));
create policy notification_prefs_insert on public.notification_prefs
  for insert to authenticated
  with check (recipient_user_id = (select auth.uid()) and profile_id in (select private.viewable_profile_ids()));
create policy notification_prefs_update on public.notification_prefs
  for update to authenticated
  using (recipient_user_id = (select auth.uid()) and profile_id in (select private.viewable_profile_ids()))
  with check (recipient_user_id = (select auth.uid()) and profile_id in (select private.viewable_profile_ids()));
create policy notification_prefs_delete on public.notification_prefs
  for delete to authenticated
  using (recipient_user_id = (select auth.uid()) and profile_id in (select private.viewable_profile_ids()));

-- notification_deliveries: 사용자 정책·권한 없음(워커만)

-- ---------------------------------------------------------------------------
-- 권한 철회 시 설정 비활성(F-15-R5, 8.5). S4-4 TR-2와 별개의 트리거다(같은 표, 다른 이름).
-- ---------------------------------------------------------------------------

create function private.f15_disable_notification_prefs()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update public.notification_prefs
    set enabled = false
    where profile_id = old.profile_id and recipient_user_id = old.user_id and enabled;
    return old;
  end if;
  if not new.can_view or new.revoked_at is not null then
    update public.notification_prefs
    set enabled = false
    where profile_id = new.profile_id and recipient_user_id = new.user_id and enabled;
  end if;
  return new;
end;
$$;
revoke all on function private.f15_disable_notification_prefs() from public;

create trigger f15_disable_notification_prefs
  after update of can_view, revoked_at or delete on public.profile_access
  for each row execute function private.f15_disable_notification_prefs();

-- ---------------------------------------------------------------------------
-- 수신 권한(F-15-R5): 그 사용자가 지금 그 프로필을 볼 수 있는지(viewable_profile_ids의 사용자 지정판, 워커용)
-- ---------------------------------------------------------------------------

create function private.user_can_view(p_user_id uuid, p_profile_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_profile_id
      and p.deletion_requested_at is null
      and (
        p.account_user_id = p_user_id
        or exists (
          select 1 from public.profile_access a
          where a.profile_id = p.id and a.user_id = p_user_id and a.can_view and a.revoked_at is null
        )
      )
  )
$$;
revoke all on function private.user_can_view(uuid, uuid) from public;

-- ---------------------------------------------------------------------------
-- 워커 함수(service_role만). 시각은 인자로 받는다(테스트의 가짜 시계).
-- notify_candidates: active 약의 지난 36시간 dose × 켜진 설정 × 지금 can_view인 수신자 × 구독 1개 이상,
--   이미 발송 기록이 있는 키는 뺀다. 보낼 시각 판정(조용한 시간, 놓침 2시간)은 워커의 M-09 규칙이 한다.
-- ---------------------------------------------------------------------------

create function public.notify_candidates(p_now timestamptz)
returns table (
  dose_id uuid,
  profile_id uuid,
  profile_name text,
  scheduled_at timestamptz,
  has_active_log boolean,
  kind public.notification_kind,
  recipient_user_id uuid,
  quiet_start time,
  quiet_end time
)
language sql stable security definer set search_path = ''
as $$
  select d.id, p.id, p.display_name, d.scheduled_at,
    exists (select 1 from public.medication_logs l where l.dose_id = d.id and l.canceled_at is null),
    n.kind, n.recipient_user_id, n.quiet_start, n.quiet_end
  from public.medication_doses d
  join public.medications m on m.id = d.medication_id and m.status = 'active'
  join public.profiles p on p.id = m.profile_id
  join public.notification_prefs n on n.profile_id = p.id and n.enabled and n.kind in ('dose', 'missed_dose')
  where d.scheduled_at <= p_now
    and d.scheduled_at > p_now - interval '36 hours'
    and private.user_can_view(n.recipient_user_id, p.id)
    and exists (select 1 from public.push_subscriptions s where s.user_id = n.recipient_user_id)
    and not exists (
      select 1
      from public.notification_deliveries x
      join public.audit_subjects a on a.id = x.recipient_ref
      where x.dose_id = d.id and x.kind = n.kind
        and a.subject_kind = 'user' and a.subject_id = n.recipient_user_id
    )
  order by d.scheduled_at
$$;

-- 발송 기록 선점. 같은 (dose, kind, 수신자)가 이미 있으면 null(F-15-R4: 3번 돌거나 취소 뒤 다시 놓쳐도 1건).
-- 선점 때 수신 권한을 한 번 더 본다(판정과 발송 사이 철회, AC-F15-5).
create function public.claim_notification_delivery(
  p_dose_id uuid,
  p_kind public.notification_kind,
  p_recipient_user_id uuid,
  p_template_id text,
  p_scheduled_for timestamptz
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_id uuid;
begin
  select m.profile_id into v_profile
  from public.medication_doses d join public.medications m on m.id = d.medication_id
  where d.id = p_dose_id;
  if v_profile is null or not private.user_can_view(p_recipient_user_id, v_profile) then
    return null;
  end if;
  insert into public.notification_deliveries (dose_id, kind, recipient_ref, template_id, scheduled_for)
  values (p_dose_id, p_kind, private.audit_subject_ref('user', p_recipient_user_id), p_template_id, p_scheduled_for)
  on conflict (dose_id, kind, recipient_ref) do nothing
  returning id into v_id;
  return v_id;
end;
$$;

create function public.finish_notification_delivery(p_id uuid, p_status text, p_sent_at timestamptz, p_latency_ms int)
returns void
language sql security definer set search_path = ''
as $$
  update public.notification_deliveries
  set status = p_status, sent_at = p_sent_at, latency_ms = p_latency_ms
  where id = p_id and status = 'pending'
$$;

-- 매분 notify 작업 넣기. 이미 대기·처리 중이면 넣지 않는다(멱등). plpgsql이라 새 enum 값을 실행 때 읽는다.
create function private.enqueue_notify()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.jobs (kind)
  select 'notify'::public.job_kind
  where not exists (
    select 1 from public.jobs j where j.kind = 'notify'::public.job_kind and j.status in ('queued', 'running')
  );
end;
$$;
revoke all on function private.enqueue_notify() from public;

revoke all on function public.notify_candidates(timestamptz) from public, anon, authenticated;
revoke all on function public.claim_notification_delivery(uuid, public.notification_kind, uuid, text, timestamptz)
  from public, anon, authenticated;
revoke all on function public.finish_notification_delivery(uuid, text, timestamptz, int) from public, anon, authenticated;
grant execute on function
  public.notify_candidates(timestamptz),
  public.claim_notification_delivery(uuid, public.notification_kind, uuid, text, timestamptz),
  public.finish_notification_delivery(uuid, text, timestamptz, int)
to service_role;

-- pg_cron(UTC 식이지만 매분이라 시간대와 상관없다)
select cron.schedule('notify', '* * * * *', $$select private.enqueue_notify()$$);
