-- Two profile fields that other signed-in users should not be able to read:
--   last_active       for people who turned off "show online"
--   location_default  a copy of a private setting; the app reads the original
-- It also limits user_stats, which includes a last active day, to its owner.
-- Both columns stay on public.profiles, so installed apps that select all
-- columns keep working. Safe to apply before or after the matching app release.
begin;
set local lock_timeout = '5s';
lock table public.profiles in share row exclusive mode;

create table if not exists private.hidden_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_active timestamptz not null
);
alter table private.hidden_activity enable row level security;
revoke all on private.hidden_activity from public, anon, authenticated, service_role;

-- 1. While someone hides their online status, their last-active time is kept
--    privately. Turning the setting back on restores it.
create or replace function private.wavo_shield_profile_fields()
returns trigger language plpgsql security definer set search_path = '' as $$
declare kept timestamptz;
begin
  new.location_default := 'off';
  if new.show_online is false then
    if new.last_active is not null then
      insert into private.hidden_activity as h (user_id, last_active)
      values (new.id, new.last_active)
      on conflict (user_id) do update set last_active = greatest(h.last_active, excluded.last_active);
      new.last_active := null;
    end if;
  elsif tg_op = 'UPDATE' and old.show_online is false then
    delete from private.hidden_activity where user_id = new.id returning last_active into kept;
    new.last_active := greatest(new.last_active, kept);
  end if;
  return new;
end $$;
revoke all on function private.wavo_shield_profile_fields()
  from public, anon, authenticated, service_role;

drop trigger if exists wavo_shield_profile_fields on public.profiles;
create trigger wavo_shield_profile_fields
before insert or update of last_active, show_online, location_default on public.profiles
for each row execute function private.wavo_shield_profile_fields();

update public.profiles set location_default = 'off'
where location_default is distinct from 'off' or (show_online is false and last_active is not null);

-- 2. The owner and the admins still see the real last-active time.
create or replace function public.wavo_get_my_profile_v1()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  result jsonb;
begin
  if caller is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  select to_jsonb(p) || coalesce(to_jsonb(d) - 'user_id' - 'updated_at', '{}'::jsonb)
    || jsonb_build_object('last_active', coalesce(p.last_active, h.last_active))
  into result
  from public.profiles as p
  left join private.profile_details as d on d.user_id = p.id
  left join private.hidden_activity as h on h.user_id = p.id
  where p.id = caller;
  return result;
end $$;

create or replace function public.wavo_get_admin_profiles_v1()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  result jsonb;
begin
  if caller is null or not exists (
    select 1 from public.profiles where id = caller and is_admin is true
  ) then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(
    to_jsonb(p) || coalesce(to_jsonb(d) - 'user_id' - 'updated_at', '{}'::jsonb)
      || jsonb_build_object('last_active', coalesce(p.last_active, h.last_active))
    order by p.created_at desc), '[]'::jsonb)
  into result
  from public.profiles as p
  left join private.profile_details as d on d.user_id = p.id
  left join private.hidden_activity as h on h.user_id = p.id;
  return result;
end $$;
revoke all on function public.wavo_get_my_profile_v1() from public, anon;
revoke all on function public.wavo_get_admin_profiles_v1() from public, anon;
grant execute on function public.wavo_get_my_profile_v1() to authenticated, service_role;
grant execute on function public.wavo_get_admin_profiles_v1() to authenticated, service_role;

-- 3. Founder stats count active people from last_active. Give that function the
--    hidden times too, or hidden people would be counted as inactive. The rest
--    of the function is left exactly as it is; stop if it isn't what we expect.
do $$
declare
  def text := pg_get_functiondef('public.get_founder_stats()'::regprocedure);
  old_cte constant text := 'real_profiles as (
    select *
    from public.profiles
    where is_internal = false';
  new_cte constant text := 'real_profiles as (
    select p0.id, p0.created_at, p0.is_premium,
           coalesce(p0.last_active, h.last_active) as last_active
    from public.profiles p0
    left join private.hidden_activity h on h.user_id = p0.id
    where is_internal = false';
begin
  if position('private.hidden_activity' in def) > 0 then return; end if;
  if (length(def) - length(replace(def, old_cte, ''))) <> length(old_cte) then
    raise exception 'get_founder_stats is not the expected version; nothing was changed';
  end if;
  execute replace(def, old_cte, new_cte);
end $$;

-- 4. Streaks and activity counts: your own row only. The app reads nothing else,
--    and the functions behind profile cards and streaks don't use this rule.
drop policy if exists "stats readable" on public.user_stats;
drop policy if exists "own stats readable" on public.user_stats;
create policy "own stats readable" on public.user_stats
  for select to authenticated using (user_id = (select auth.uid()));

commit;
