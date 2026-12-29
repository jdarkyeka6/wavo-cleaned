-- Run against an EMPTY throwaway Postgres, never a real project:
--   psql -v ON_ERROR_STOP=1 -f tests/sql/stripe-id-privacy.sql
-- Rebuilds the relevant part of the live schema, applies the migration, and
-- checks it as each role.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema private;
grant usage on schema public, auth to anon, authenticated, service_role;
grant usage on schema private to authenticated;
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claims', true)::json->>'sub','')::uuid $$;
create table auth.users (id uuid primary key);
create table public.profiles (
  id uuid primary key references auth.users(id), username text, bio text, banned boolean default false,
  is_premium boolean default false, premium_until timestamptz, tier text default 'free',
  entitlement_source text, stripe_customer_id text);
alter table public.profiles enable row level security;
grant all on public.profiles to anon, authenticated, service_role;
create policy "profiles readable" on public.profiles for select using (auth.uid() is not null);
create policy "create own profile" on public.profiles for insert with check (auth.uid() = id);
create policy "profile update own" on public.profiles for update to authenticated
  using (auth.uid() = id) with check (auth.uid() = id);
-- Same behaviour as the live guards for this column.
create function public.protect_premium_columns() returns trigger language plpgsql as $$ begin
  if current_user not in ('service_role','postgres') then new.stripe_customer_id := old.stripe_customer_id; end if;
  return new; end $$;
create trigger protect_premium before update on public.profiles for each row execute function public.protect_premium_columns();
create function public.wavo_guard_privileged_profile_insert() returns trigger language plpgsql as $$ begin
  if current_user not in ('postgres','service_role','supabase_admin') then new.stripe_customer_id := null; end if;
  return new; end $$;
create trigger wavo_guard_privileged_profile_insert before insert on public.profiles for each row execute function public.wavo_guard_privileged_profile_insert();
create table public.wavo_billing_customer_links (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text not null unique, updated_at timestamptz not null default now());
alter table public.wavo_billing_customer_links enable row level security;
grant all on public.wavo_billing_customer_links to service_role;
create table public.wavo_gift_redemptions (stripe_session_id text primary key, redeemed_by uuid, plan text, months int, expires_at timestamptz);
grant select, insert on public.wavo_gift_redemptions to service_role;

insert into auth.users select ('00000000-0000-4000-8000-00000000000'||n)::uuid from generate_series(1,5) n;
insert into public.profiles (id, username, stripe_customer_id) values
  ('00000000-0000-4000-8000-000000000001','linked','cus_1'),
  ('00000000-0000-4000-8000-000000000002','notlinked','cus_2'),
  ('00000000-0000-4000-8000-000000000003','free',null),
  ('00000000-0000-4000-8000-000000000004','free2',null);
insert into public.wavo_billing_customer_links (user_id, stripe_customer_id)
  values ('00000000-0000-4000-8000-000000000001','cus_1');

\ir ../../supabase/migrations/20261229070000_make_stripe_ids_private.sql
-- Running it twice must be harmless.
\ir ../../supabase/migrations/20261229070000_make_stripe_ids_private.sql

do $$ begin
  assert (select count(*) from public.wavo_billing_customer_links) = 2, 'every ID is kept privately';
  assert (select stripe_customer_id from public.wavo_billing_customer_links where user_id::text like '%2') = 'cus_2', 'missing ID copied';
end $$;

-- A signed-in user: all-columns reads work, but carry no Stripe IDs.
set role authenticated;
set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000003"}';
do $$ declare r record; begin
  select count(*) n, count(stripe_customer_id) ids into r from (select * from public.profiles) p;
  assert r.n = 4 and r.ids = 0, 'signed-in users see profiles without Stripe IDs';
  begin
    perform 1 from public.wavo_billing_customer_links;
    raise exception 'private table was readable';
  exception when insufficient_privilege then null; end;
  update public.profiles set bio = 'hello' where id = auth.uid();
  assert (select bio from public.profiles where id = auth.uid()) = 'hello', 'own profile still editable';
  -- Trying to claim someone's Stripe ID is discarded, not moved.
  update public.profiles set stripe_customer_id = 'cus_1' where id = auth.uid();
end $$;
set request.jwt.claims = '{"sub":"00000000-0000-4000-8000-000000000005"}';
insert into public.profiles (id, username, stripe_customer_id)
  values ('00000000-0000-4000-8000-000000000005','new','cus_1');
reset role;
do $$ begin
  assert (select count(*) from public.wavo_billing_customer_links) = 2, 'users cannot write billing links';
end $$;

-- The server: a write to the old column lands in the private table only.
set role service_role;
update public.profiles set stripe_customer_id = 'cus_3' where username = 'free';
do $$ begin
  assert (select stripe_customer_id from public.profiles where username = 'free') is null, 'column stays empty';
  assert (select stripe_customer_id from public.wavo_billing_customer_links where user_id::text like '%3') = 'cus_3', 'moved';
  begin
    perform public.redeem_wavo_gift('cs_a','00000000-0000-4000-8000-000000000001','standard',1);
    raise exception 'gift allowed despite billing history';
  exception when raise_exception then
    assert sqlerrm = 'ineligible recipient', sqlerrm;
  end;
  perform public.redeem_wavo_gift('cs_b','00000000-0000-4000-8000-000000000004','standard',1);
  assert (select is_premium from public.profiles where username = 'free2'), 'gift works for a free account';
end $$;
reset role;
\echo PASS: Stripe IDs are private
