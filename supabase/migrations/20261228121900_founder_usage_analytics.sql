-- First-party founder analytics. No message contents, per-user session history,
-- device identifiers, location, tracking cookies, or third-party analytics.
begin;

create schema if not exists wavo_usage_private;
revoke all on schema wavo_usage_private from public, anon, authenticated;

-- One preference / bounded rate-limit record per account, not an event log.
create table wavo_usage_private.duration_preferences (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  enabled boolean not null default false,
  report_day date,
  reports_today integer not null default 0 check (reports_today between 0 and 12)
);
-- Session durations are immediately rolled into anonymous day totals.
create table wavo_usage_private.duration_totals (
  day date primary key,
  samples bigint not null default 0,
  contributor_days bigint not null default 0,
  total_seconds bigint not null default 0,
  check (samples >= 0 and contributor_days >= 0 and total_seconds >= 0)
);
alter table wavo_usage_private.duration_preferences enable row level security;
alter table wavo_usage_private.duration_totals enable row level security;
revoke all on all tables in schema wavo_usage_private from public, anon, authenticated;

create function wavo_usage_private.get_duration_consent()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select enabled from wavo_usage_private.duration_preferences where user_id = auth.uid()), false)
$$;

create function wavo_usage_private.set_duration_consent(p_enabled boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or p_enabled is null or not exists (select 1 from public.profiles where id = uid) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  insert into wavo_usage_private.duration_preferences (user_id, enabled)
  values (uid, p_enabled)
  on conflict (user_id) do update set enabled = excluded.enabled;
  return p_enabled;
end;
$$;

create function wavo_usage_private.report_duration(p_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  today date := (now() at time zone 'Australia/Perth')::date;
  report_count integer;
  seconds integer;
begin
  if uid is null or p_seconds is null or p_seconds < 30 or p_seconds > 7200 then
    return false;
  end if;
  -- Round down to 30-second bins; never store a precise session timestamp.
  seconds := (p_seconds / 30) * 30;
  if not exists (
    select 1 from public.profiles
    where id = uid and is_internal = false and coalesce(is_fictional_character, false) = false
  ) then return false; end if;
  -- Atomic rate limit. Concurrent tabs cannot bypass the 12-report daily cap.
  update wavo_usage_private.duration_preferences
  set report_day = today,
      reports_today = case when report_day = today then reports_today + 1 else 1 end
  where user_id = uid and enabled
    and (report_day is distinct from today or reports_today < 12)
  returning reports_today into report_count;
  if not found then return false; end if;

  insert into wavo_usage_private.duration_totals(day, samples, contributor_days, total_seconds)
  values (today, 1, case when report_count = 1 then 1 else 0 end, seconds)
  on conflict (day) do update
  set samples = wavo_usage_private.duration_totals.samples + 1,
      contributor_days = wavo_usage_private.duration_totals.contributor_days + excluded.contributor_days,
      total_seconds = wavo_usage_private.duration_totals.total_seconds + excluded.total_seconds;
  -- Only non-identifying day totals. Remove stale totals during collection.
  delete from wavo_usage_private.duration_totals where day < today - 89;
  return true;
end;
$$;

create function wavo_usage_private.get_founder_usage_metrics()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  today date := (now() at time zone 'Australia/Perth')::date;
  result jsonb;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles where id = auth.uid() and is_admin = true
  ) then raise exception 'Not authorized' using errcode = '42501'; end if;

  with real_profiles as (
    select id, (created_at at time zone 'Australia/Perth')::date as signup_day,
           (last_active at time zone 'Australia/Perth')::date as last_active_day
    from public.profiles
    where is_internal = false and coalesce(is_fictional_character, false) = false
  ), message_metadata as (
    -- Read sender/date/deletion metadata only, not message text or attachments.
    select m.sender_id as user_id, (m.created_at at time zone 'Australia/Perth')::date as day,
           (m.receiver_id is not null and m.receiver_id <> m.sender_id) as conversation
    from public.messages m join real_profiles p on p.id = m.sender_id
    where m.deleted_at is null
    union all
    select p.id, (m.created_at at time zone 'Australia/Perth')::date, true
    from public.group_messages m join real_profiles p on p.id::text = coalesce(m.sender_id, m.user_id)
    where m.deleted_at is null
  ), active_days as (
    -- Union rather than greatest(): the two sources can cover different accounts.
    select a.user_id, a.day from public.activity_log a join real_profiles p on p.id = a.user_id
    where a.day between today - 29 and today
    union
    select id, last_active_day from real_profiles where last_active_day between today - 29 and today
    union
    select user_id, day from message_metadata where day between today - 29 and today
  ), counts as (
    select count(*) as total, count(*) filter (where signup_day = today) as new_today,
           count(*) filter (where signup_day between today - 6 and today) as new_week,
           count(*) filter (where signup_day between today - 29 and today) as new_month
    from real_profiles
  ), messages as (
    select count(*) filter (where day = today) as today_count,
           count(*) filter (where day between today - 6 and today) as week_count,
           count(*) filter (where day between today - 29 and today) as month_count,
           count(*) filter (where day <= today) as all_count,
           count(distinct user_id) filter (where conversation and day <= today) as activated
    from message_metadata
  ), duration as (
    select coalesce(sum(samples), 0) as sample_count,
           coalesce(max(contributor_days), 0) as max_daily_contributors,
           sum(total_seconds) as seconds
    from wavo_usage_private.duration_totals where day between today - 29 and today
  )
  select jsonb_build_object(
    'total_users', counts.total, 'new_users_today', counts.new_today,
    'new_users_week', counts.new_week, 'new_users_month', counts.new_month,
    'dau', (select count(distinct user_id) from active_days where day = today),
    'dau_yesterday', (select count(distinct user_id) from active_days where day = today - 1),
    'wau', (select count(distinct user_id) from active_days where day between today - 6 and today),
    'mau', (select count(distinct user_id) from active_days),
    'returning_today', (select count(distinct a.user_id) from active_days a join real_profiles p on p.id = a.user_id where a.day = today and a.day > p.signup_day),
    'returning_week', (select count(distinct a.user_id) from active_days a join real_profiles p on p.id = a.user_id where a.day between today - 6 and today and a.day > p.signup_day),
    'returning_month', (select count(distinct a.user_id) from active_days a join real_profiles p on p.id = a.user_id where a.day > p.signup_day),
    'messages_today', messages.today_count, 'messages_week', messages.week_count,
    'messages_month', messages.month_count, 'total_messages', messages.all_count,
    'activated_users', messages.activated,
    'first_message_percent', round(100.0 * messages.activated / nullif(counts.total, 0), 1),
    'avg_session_seconds', case when duration.max_daily_contributors >= 5 and duration.sample_count >= 5
      then round(duration.seconds::numeric / duration.sample_count, 0) else null end,
    'duration_samples', case when duration.max_daily_contributors >= 5 then duration.sample_count else null end,
    'dau_history', (
      select jsonb_agg(jsonb_build_object('day', d.day::date, 'count',
        (select count(distinct user_id) from active_days a where a.day = d.day::date)) order by d.day)
      from generate_series((today - 13)::timestamp, today::timestamp, interval '1 day') d(day)
    )
  ) into result from counts cross join messages cross join duration;
  return result;
end;
$$;

-- Non-exposed security-definer implementation; narrowly scoped invoker RPCs.
revoke all on all functions in schema wavo_usage_private from public, anon, authenticated;
grant usage on schema wavo_usage_private to authenticated;
grant execute on function wavo_usage_private.get_duration_consent(), wavo_usage_private.set_duration_consent(boolean),
  wavo_usage_private.report_duration(integer), wavo_usage_private.get_founder_usage_metrics() to authenticated;

create function public.get_usage_duration_consent() returns boolean
language sql stable security invoker set search_path = '' as $$ select wavo_usage_private.get_duration_consent() $$;
create function public.set_usage_duration_consent(p_enabled boolean) returns boolean
language sql security invoker set search_path = '' as $$ select wavo_usage_private.set_duration_consent(p_enabled) $$;
create function public.report_usage_duration(p_seconds integer) returns boolean
language sql security invoker set search_path = '' as $$ select wavo_usage_private.report_duration(p_seconds) $$;
create function public.get_founder_usage_metrics() returns jsonb
language sql stable security invoker set search_path = '' as $$ select wavo_usage_private.get_founder_usage_metrics() $$;
revoke all on function public.get_usage_duration_consent(), public.set_usage_duration_consent(boolean),
  public.report_usage_duration(integer), public.get_founder_usage_metrics() from public, anon, authenticated;
grant execute on function public.get_usage_duration_consent(), public.set_usage_duration_consent(boolean),
  public.report_usage_duration(integer), public.get_founder_usage_metrics() to authenticated;
commit;
