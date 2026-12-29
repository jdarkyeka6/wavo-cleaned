-- Run against an EMPTY throwaway Postgres, never a real project:
--   psql -v ON_ERROR_STOP=1 -f tests/sql/profile-fields-privacy.sql
-- Rebuilds the relevant part of the live schema, then checks the migration and
-- the pending column cutover as each kind of user.
\set ON_ERROR_STOP 1
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then
    create role anon; create role authenticated; create role service_role bypassrls;
  end if;
end $$;
create schema auth; create schema private;
grant usage on schema public, auth to anon, authenticated, service_role;
grant usage on schema private to authenticated;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub','')::uuid $$;
create table auth.users (id uuid primary key);
create table public.profiles (
  id uuid primary key references auth.users(id), username text, avatar_url text, status text,
  status_expires_at timestamptz, bio text, created_at timestamptz default now(),
  equipped_theme text, equipped_badge text, equipped_name_style text,
  first_name text, last_name text, email text, birthday date, age int,
  is_admin boolean default false, is_employee boolean default false, is_internal boolean default false,
  is_fictional_character boolean default false, support_unlimited boolean default false,
  banned boolean default false, banned_until timestamptz, account_type text default 'human',
  is_premium boolean default false, premium_until timestamptz, tier text default 'free',
  entitlement_source text, stripe_customer_id text, username_changed_at timestamptz,
  last_active timestamptz, show_online boolean default true, read_receipts boolean default true,
  allow_friend_requests boolean default true, allow_messages_from text default 'friends',
  location_default text not null default 'off');
alter table public.profiles enable row level security;
grant all on public.profiles to anon, authenticated, service_role;
create function public.is_admin(uid uuid) returns boolean language sql stable security definer set search_path = '' as
  $$ select coalesce((select is_admin from public.profiles where id = uid), false) $$;
create policy "profiles readable" on public.profiles for select using (auth.uid() is not null);
create policy "profile update own or admin" on public.profiles for update to authenticated
  using (auth.uid() = id or public.is_admin(auth.uid())) with check (auth.uid() = id or public.is_admin(auth.uid()));
create table private.profile_details (user_id uuid primary key references auth.users(id) on delete cascade,
  first_name text, last_name text, email text, birthday date, age int, updated_at timestamptz default now());
create view public.wavo_public_profiles_v1 with (security_invoker = true) as
  select id, username, avatar_url, status, bio, created_at, equipped_theme, equipped_badge, equipped_name_style,
    show_online, case when show_online then last_active end as last_active, is_premium, tier from public.profiles;
grant select on public.wavo_public_profiles_v1 to authenticated, service_role;
-- The trigger that copies privacy settings runs as the user, as it does live.
create table public.privacy_settings (user_id uuid primary key, show_online boolean default true, location_default text default 'off');
grant all on public.privacy_settings to authenticated;
create function public.sync_privacy_settings_to_profile() returns trigger language plpgsql as $$ begin
  update public.profiles set show_online = new.show_online, location_default = new.location_default where id = new.user_id;
  return new; end $$;
create trigger sync after insert or update on public.privacy_settings for each row execute function public.sync_privacy_settings_to_profile();
create function public.touch_last_active() returns void language sql security definer set search_path = '' as
  $$ update public.profiles set last_active = now() where id = auth.uid() $$;
create table public.user_stats (user_id uuid primary key, last_active date);
alter table public.user_stats enable row level security;
grant all on public.user_stats to anon, authenticated;
create policy "stats readable" on public.user_stats for select using (true);
create table public.admin_actions (actor_id uuid, note text);
create table public.signup_intelligence (user_id uuid);
create table public.friend_requests (sender_id uuid, receiver_id uuid);
create table public.messages (sender_id uuid, receiver_id uuid);
alter table public.admin_actions enable row level security;
alter table public.signup_intelligence enable row level security;
alter table public.friend_requests enable row level security;
alter table public.messages enable row level security;
grant all on public.admin_actions, public.signup_intelligence, public.friend_requests, public.messages to authenticated;
create policy "Admins can view admin actions" on public.admin_actions for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));
create policy "Admins can create admin actions" on public.admin_actions for insert to authenticated
  with check (actor_id = auth.uid() and exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));
create policy "Admins can view signup intelligence" on public.signup_intelligence for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));
create policy "send friend request safely" on public.friend_requests for insert to authenticated
  with check (sender_id = auth.uid() and coalesce((select p.allow_friend_requests from public.profiles p where p.id = receiver_id), true));
create policy "send dm safely" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and coalesce((select p.allow_messages_from from public.profiles p where p.id = receiver_id), 'friends') <> 'nobody');
-- Stands in for the live stats function; the first lines of the CTE match it.
create function public.get_founder_stats() returns jsonb language plpgsql security definer set search_path = 'public' as $$
declare result jsonb;
begin
  with real_profiles as (
    select *
    from public.profiles
    where is_internal = false
      and coalesce(is_fictional_character, false) = false
  )
  select jsonb_build_object('total', count(*), 'active', count(last_active), 'premium', count(*) filter (where is_premium)) into result from real_profiles;
  return result;
end;
$$;

insert into auth.users select ('00000000-0000-4000-8000-00000000000'||n)::uuid from generate_series(1,4) n;
insert into public.profiles (id, username, is_admin, show_online, last_active, location_default, is_premium, tier, entitlement_source, premium_until) values
  ('00000000-0000-4000-8000-000000000001','admin',true,true,'2026-01-01','off',false,'free',null,null),
  ('00000000-0000-4000-8000-000000000002','hidden',false,false,'2026-01-02','precise',true,'pro','stripe','2027-01-01'),
  ('00000000-0000-4000-8000-000000000003','viewer',false,true,'2026-01-03','off',false,'free',null,null),
  ('00000000-0000-4000-8000-000000000004','quiet',false,true,null,'approximate',false,'free',null,null);
update public.profiles set allow_friend_requests = false, allow_messages_from = 'nobody' where username = 'quiet';
insert into public.user_stats select id, current_date from public.profiles;
insert into private.profile_details (user_id, first_name) values ('00000000-0000-4000-8000-000000000002','Test');

\ir ../../supabase/migrations/20261229080000_hide_activity_and_location_setting.sql
-- Running it twice must be harmless.
\ir ../../supabase/migrations/20261229080000_hide_activity_and_location_setting.sql

\echo == after the migration: an older app still works, with less in it
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
do $$ declare r record; begin
  select count(*) n, count(*) filter (where location_default <> 'off') loc,
    count(*) filter (where not show_online and last_active is not null) act, count(last_active) seen
    into r from (select * from public.profiles) p;
  assert r.n = 4, 'select * still works';
  assert r.loc = 0, 'location setting hidden';
  assert r.act = 0, 'hidden people have no last-active time';
  assert r.seen = 2, 'people who show online still have one';
  begin perform 1 from private.hidden_activity; raise exception 'private times readable';
  exception when insufficient_privilege then null; end;
  begin perform public.wavo_get_admin_profiles_v1(); raise exception 'admin list open to everyone';
  exception when insufficient_privilege then null; end;
  assert public.wavo_get_my_profile_v1()->>'username' = 'viewer', 'own profile only';
  assert (select count(*) = 1 and bool_and(user_id = auth.uid()) from public.user_stats), 'own stats only';
end $$;
set role anon;
do $$ begin assert (select count(*) from public.user_stats) = 0, 'no stats when signed out'; end $$;
set role authenticated;

-- The person hiding: activity keeps updating privately, and returns when unhidden.
set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000002"}';
select public.touch_last_active();
do $$ declare me jsonb := public.wavo_get_my_profile_v1(); begin
  assert (me->>'last_active')::timestamptz > '2026-02-01', 'owner sees the new time';
  assert me->>'entitlement_source' = 'stripe' and me->>'first_name' = 'Test', 'owner sees own details';
  assert (select last_active from public.profiles where id = auth.uid()) is null, 'still hidden from others';
end $$;
insert into public.privacy_settings values (auth.uid(), true, 'precise');
do $$ begin
  assert (select last_active > '2026-02-01' and location_default = 'off' from public.profiles where id = auth.uid()), 'time restored, location still private';
end $$;
update public.privacy_settings set show_online = false where user_id = auth.uid();
do $$ begin
  assert (select last_active from public.profiles where id = auth.uid()) is null, 'hidden again';
end $$;
reset role;
do $$ declare s jsonb := public.get_founder_stats(); begin
  assert (s->>'total')::int = 4 and (s->>'active')::int = 3 and (s->>'premium')::int = 1, 'stats still count hidden people: ' || s;
end $$;
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
do $$ begin
  assert (select count(*) from jsonb_array_elements(public.wavo_get_admin_profiles_v1()) e where e->>'last_active' is not null) = 3, 'admin sees real times';
end $$;
reset role;

\echo == after the pending cutover
\ir ../../supabase/pending/profile_column_cutover.sql
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
do $$ declare c text; begin
  foreach c in array array['is_admin','is_employee','is_internal','is_fictional_character','account_type','support_unlimited','banned','banned_until',
    'premium_until','entitlement_source','stripe_customer_id','first_name','last_name','email','birthday','age','location_default','read_receipts','username_changed_at'] loop
    begin execute format('select %I from public.profiles limit 1', c); raise exception '% is still readable', c;
    exception when insufficient_privilege then null; end;
  end loop;
  -- What the app and the WavoX console ask for.
  perform id, username, avatar_url, status, bio, last_active, is_premium, tier from public.wavo_public_profiles_v1;
  perform id, username, status, status_expires_at, last_active, show_online from public.profiles;
  assert public.wavo_get_my_profile_v1() ? 'premium_until', 'own plan details still available';
  update public.profiles set bio = 'hi', status = 'ok', last_active = now() where id = auth.uid();
  assert (select bio from public.wavo_public_profiles_v1 where id = auth.uid()) = 'hi', 'own profile editable';
  insert into public.privacy_settings values (auth.uid(), true, 'off');
  insert into public.friend_requests values (auth.uid(), '00000000-0000-4000-8000-000000000002');
  insert into public.messages values (auth.uid(), '00000000-0000-4000-8000-000000000002');
  begin insert into public.friend_requests values (auth.uid(), '00000000-0000-4000-8000-000000000004'); raise exception 'request rule lost';
  exception when insufficient_privilege then null; end;
  begin insert into public.messages values (auth.uid(), '00000000-0000-4000-8000-000000000004'); raise exception 'message rule lost';
  exception when insufficient_privilege then null; end;
  begin insert into public.admin_actions values (auth.uid(), 'x'); raise exception 'non-admin wrote admin action';
  exception when insufficient_privilege then null; end;
end $$;
set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000001"}';
insert into public.admin_actions values (auth.uid(), 'x');
update public.profiles set banned_until = now(), is_employee = true where id = '00000000-0000-4000-8000-000000000003';
do $$ begin
  assert (select count(*) from public.admin_actions) = 1, 'admin log works';
  assert (select count(*) from jsonb_array_elements(public.wavo_get_admin_profiles_v1()) e where (e->>'is_employee')::boolean) = 1, 'admin tools work';
end $$;
reset role;
\echo PASS: profile fields are private
