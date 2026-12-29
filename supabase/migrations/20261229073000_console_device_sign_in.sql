-- Console sign-in by code. The console shows a code, a signed-in person approves it
-- in Wavo. Only the four device-* Edge Functions (service_role) use these tables.
-- Also lets accounts without a saved birth date add it once. See supabase/device-auth.
begin;
set local lock_timeout = '5s';
create table public.wavox_device_codes (
  device_hash text primary key check (device_hash ~ '^[0-9a-f]{64}$'),
  user_hash text unique not null check (user_hash ~ '^[0-9a-f]{64}$'),
  device_name text not null check (char_length(device_name) between 1 and 64),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp() + interval '10 minutes'),
  next_poll_at timestamptz not null default (clock_timestamp() + interval '5 seconds'),
  poll_interval integer not null default 5 check (poll_interval between 5 and 60),
  state text not null default 'pending' check (state in ('pending','approved','denied','consumed')),
  approved_user_id uuid references auth.users(id) on delete cascade,
  check ((state in ('approved','consumed')) = (approved_user_id is not null))
);
create index wavox_device_codes_expiry on public.wavox_device_codes(expires_at);
alter table public.wavox_device_codes enable row level security;
revoke all on public.wavox_device_codes from public, anon, authenticated;
grant select, insert, update, delete on public.wavox_device_codes to service_role;

create table public.wavox_device_limits (
  bucket text primary key,
  window_start timestamptz not null,
  hits integer not null check (hits >= 1)
);
create index wavox_device_limits_window on public.wavox_device_limits(window_start);
alter table public.wavox_device_limits enable row level security;
revoke all on public.wavox_device_limits from public, anon, authenticated;
grant select, insert, update, delete on public.wavox_device_limits to service_role;

-- Atomic fixed-window counter. One transaction performs the increment and decision.
create function public.wavox_device_limit(p_bucket text, p_max integer)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare n integer; w timestamptz := date_trunc('minute', clock_timestamp());
begin
  if p_max < 1 or p_max > 10000 or char_length(p_bucket)>128 then
    raise exception 'invalid rate limit';
  end if;
  insert into public.wavox_device_limits as l(bucket, window_start, hits)
  values(p_bucket,w,1)
  on conflict(bucket) do update set
    hits = case when l.window_start < excluded.window_start then 1 else least(l.hits+1,10001) end,
    window_start = greatest(l.window_start,excluded.window_start)
  returning hits into n;
  return n <= p_max;
end $$;

-- Compare-and-set: two concurrent approvals cannot both change pending -> approved.
create function public.wavox_device_decide(p_user_hash text, p_user_id uuid, p_approve boolean)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare d public.wavox_device_codes%rowtype;
begin
  select * into d from public.wavox_device_codes where user_hash=p_user_hash for update;
  if not found or d.state <> 'pending' or d.expires_at <= clock_timestamp() then return false; end if;
  update public.wavox_device_codes
  set state=case when p_approve then 'approved' else 'denied' end,
      approved_user_id=case when p_approve then p_user_id else null end,
      -- An approval not collected by the waiting console lapses quickly.
      -- Two minutes leaves room for the longest (60 second) poll interval.
      expires_at=case when p_approve
        then least(d.expires_at, clock_timestamp() + interval '2 minutes') else d.expires_at end
  where device_hash=d.device_hash;
  return true;
end $$;

-- Row lock serializes all polls. Only one call can transition approved -> consumed,
-- and only that call receives the approved user ID. No token is stored in the table.
create function public.wavox_device_poll(p_device_hash text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare d public.wavox_device_codes%rowtype; n timestamptz; i integer;
begin
  select * into d from public.wavox_device_codes where device_hash=p_device_hash for update;
  if not found then return jsonb_build_object('status','expired'); end if;
  n := clock_timestamp();
  if d.expires_at <= n or d.state='consumed' then return jsonb_build_object('status','expired'); end if;
  if d.state='denied' then return jsonb_build_object('status','denied'); end if;
  if n < d.next_poll_at then
    i := least(d.poll_interval+5,60);
    update public.wavox_device_codes set poll_interval=i,next_poll_at=n+make_interval(secs=>i)
    where device_hash=p_device_hash;
    return jsonb_build_object('status','slow_down','interval',i);
  end if;
  if d.state='approved' then
    update public.wavox_device_codes set state='consumed' where device_hash=p_device_hash;
    return jsonb_build_object('status','claimed','user_id',d.approved_user_id,'expires_at',d.expires_at);
  end if;
  update public.wavox_device_codes set next_poll_at=n+make_interval(secs=>d.poll_interval)
  where device_hash=p_device_hash;
  return jsonb_build_object('status','pending','interval',d.poll_interval);
end $$;

-- Bounded cleanup, called after each device-start. Skips rows another call holds.
create function public.wavox_device_cleanup(p_limit integer)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if p_limit is null or p_limit < 1 or p_limit > 1000 then raise exception 'invalid cleanup limit'; end if;
  delete from public.wavox_device_codes where device_hash in (
    select device_hash from public.wavox_device_codes
    where expires_at < clock_timestamp() - interval '1 hour'
    order by expires_at limit p_limit for update skip locked);
  delete from public.wavox_device_limits where bucket in (
    select bucket from public.wavox_device_limits
    where window_start < clock_timestamp() - interval '1 hour'
    order by window_start limit p_limit for update skip locked);
end $$;

revoke all on function public.wavox_device_cleanup(integer) from public, anon, authenticated;
grant execute on function public.wavox_device_cleanup(integer) to service_role;
revoke all on function public.wavox_device_limit(text,integer) from public, anon, authenticated;
revoke all on function public.wavox_device_decide(text,uuid,boolean) from public, anon, authenticated;
revoke all on function public.wavox_device_poll(text) from public, anon, authenticated;
grant execute on function public.wavox_device_limit(text,integer) to service_role;
grant execute on function public.wavox_device_decide(text,uuid,boolean) to service_role;
grant execute on function public.wavox_device_poll(text) to service_role;
-- Older accounts have no private birth date (and never gave a first name privately).
alter table public.account_identity alter column first_name drop not null;

-- Adds the caller's own birth date once. It can never be changed here. Same age range
-- as signup, and like signup this is self-declared, not proof of age.
create function public.wavo_save_birth_date(p_date date)
returns text language plpgsql security definer set search_path = '' as $$
declare caller uuid := (select auth.uid()); known date;
begin
  if caller is null or coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  -- A support visit must not answer this for the account owner.
  if not coalesce((select auth.jwt())->'amr' @> '[{"method":"password"}]'::jsonb, false) then
    return 'password_login_required';
  end if;
  if exists (select 1 from public.account_identity where user_id = caller) then return 'already_saved'; end if;
  if p_date is null or p_date > (current_date - interval '8 years')::date
     or p_date < (current_date - interval '120 years')::date then return 'invalid_date'; end if;
  -- An account that said it belongs to someone under 12 cannot now claim to be older.
  select birthday into known from private.profile_details where user_id = caller;
  if known > (current_date - interval '12 years')::date
     and p_date <= (current_date - interval '12 years')::date then return 'contact_support'; end if;
  insert into public.account_identity(user_id, date_of_birth) values (caller, p_date)
  on conflict (user_id) do nothing;
  return case when found then 'saved' else 'already_saved' end;
end $$;
revoke all on function public.wavo_save_birth_date(date) from public, anon;
grant execute on function public.wavo_save_birth_date(date) to authenticated;
commit;
