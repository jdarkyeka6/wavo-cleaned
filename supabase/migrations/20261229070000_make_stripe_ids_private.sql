-- Moves Stripe customer IDs out of public.profiles, which every signed-in user
-- can read, into public.wavo_billing_customer_links, which only the server can.
-- The column stays, but empty, so installed apps that select all columns work.
--
-- DEPLOY ORDER: the checkout and cancel APIs that read the private table must be
-- live first. The older versions would treat existing subscribers as new.
begin;
set local lock_timeout = '5s';
lock table public.profiles in share row exclusive mode;

-- 1. Copy any ID the private table does not have yet, then check the copy.
insert into public.wavo_billing_customer_links (user_id, stripe_customer_id)
select id, stripe_customer_id from public.profiles
where stripe_customer_id is not null
on conflict (user_id) do nothing;

do $$
begin
  if exists (
    select 1 from public.profiles p
    left join public.wavo_billing_customer_links l on l.user_id = p.id
    where p.stripe_customer_id is not null
      and l.stripe_customer_id is distinct from p.stripe_customer_id
  ) then
    raise exception 'Stripe ID copy does not match; nothing was changed';
  end if;
end $$;

-- 2. Anything written to the old column later goes to the private table. The
--    name sorts after protect_premium and wavo_guard_*, so a value sent by an
--    ordinary user has already been discarded when this runs.
create or replace function private.wavo_move_stripe_customer_id()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.stripe_customer_id is not null then
    insert into public.wavo_billing_customer_links as l (user_id, stripe_customer_id)
    values (new.id, new.stripe_customer_id)
    on conflict (user_id) do update
      set stripe_customer_id = excluded.stripe_customer_id, updated_at = now();
    new.stripe_customer_id := null;
  end if;
  return new;
end $$;
revoke all on function private.wavo_move_stripe_customer_id()
  from public, anon, authenticated, service_role;

drop trigger if exists wavo_move_stripe_customer_id on public.profiles;
create trigger wavo_move_stripe_customer_id
before insert or update of stripe_customer_id on public.profiles
for each row execute function private.wavo_move_stripe_customer_id();

-- 3. Gifts are only for accounts with no billing history. That check read the
--    old column, so point it at the private table. Nothing else changes.
create or replace function public.redeem_wavo_gift(p_session text, p_user uuid, p_plan text, p_months integer)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare p public.profiles%rowtype; expiry timestamptz;
begin
  if p_plan not in ('standard','pro') or p_months not in (1,3,6,12) then raise exception 'invalid gift'; end if;
  select * into p from public.profiles where id=p_user for update;
  -- Conservative initial release: free accounts without previous billing history only.
  if not found or coalesce(p.banned,false) or coalesce(p.is_premium,false)
     or exists (select 1 from public.wavo_billing_customer_links l where l.user_id=p_user)
     or p.premium_until is not null
     or coalesce(p.entitlement_source,'') <> '' then raise exception 'ineligible recipient'; end if;
  expiry := now() + make_interval(months => p_months);
  insert into public.wavo_gift_redemptions(stripe_session_id,redeemed_by,plan,months,expires_at)
    values(p_session,p_user,p_plan,p_months,expiry);
  update public.profiles set is_premium=true,premium_until=expiry,
    tier=case when p_plan='pro' then 'pro' else 'premium' end,
    entitlement_source='gift' where id=p_user;
  return expiry;
end $$;
revoke all on function public.redeem_wavo_gift(text,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.redeem_wavo_gift(text,uuid,text,integer) to service_role;

-- 4. Empty the readable column.
update public.profiles set stripe_customer_id = null where stripe_customer_id is not null;

commit;
