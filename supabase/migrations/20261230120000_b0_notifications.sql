-- B-0 실제 세션에서 복약 알림 설정과 기기 재등록을 저장한다.
create function public.save_notification_preferences(
  p_profile_id uuid, p_dose boolean, p_missed_dose boolean, p_quiet_start text, p_quiet_end text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_is_self boolean;
begin
  if v_user is null or not exists (
    select 1 from private.viewable_profile_ids() as visible(id) where visible.id = p_profile_id
  ) then
    raise exception 'notification profile unavailable' using errcode = '42501';
  end if;
  if p_quiet_start is null or p_quiet_end is null
     or p_quiet_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or p_quiet_end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
     or p_dose is null or p_missed_dose is null then
    raise exception 'invalid notification preferences' using errcode = '22023';
  end if;

  select coalesce(p.account_user_id = v_user, false) into strict v_is_self
  from public.profiles p where p.id = p_profile_id;

  insert into public.notification_prefs (profile_id, recipient_user_id, kind, enabled, quiet_start, quiet_end)
  values
    (p_profile_id, v_user, 'dose', p_dose, p_quiet_start::time, p_quiet_end::time),
    (p_profile_id, v_user, 'missed_dose', p_missed_dose and not v_is_self, p_quiet_start::time, p_quiet_end::time)
  on conflict (profile_id, recipient_user_id, kind) do update
  set enabled = excluded.enabled, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end;
end;
$$;
revoke all on function public.save_notification_preferences(uuid, boolean, boolean, text, text) from public, anon;
grant execute on function public.save_notification_preferences(uuid, boolean, boolean, text, text) to authenticated;

create function public.register_push_subscription(
  p_endpoint text, p_p256dh text, p_auth text, p_user_agent_family text
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'push subscription unavailable' using errcode = '42501';
  end if;

  -- 구독 상한 검사와 같은 사용자 잠금을 써서 동시 재등록을 직렬화한다.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('push_subscriptions:' || v_user::text, 0));
  update public.push_subscriptions
    set p256dh = p_p256dh, auth = p_auth, user_agent_family = p_user_agent_family
    where endpoint = p_endpoint and user_id = v_user;

  if not found then
    insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent_family)
    values (v_user, p_endpoint, p_p256dh, p_auth, p_user_agent_family);
  end if;
end;
$$;
revoke all on function public.register_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.register_push_subscription(text, text, text, text) to authenticated;
