-- Draft migration. Apply only after verifying profile constraints and refund policy.
begin;
create table public.wavo_gift_redemptions (
  stripe_session_id text primary key,
  redeemed_by uuid not null references auth.users(id),
  plan text not null check (plan in ('standard','pro')),
  months integer not null check (months in (1,3,6,12)),
  redeemed_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.wavo_gift_redemptions enable row level security;
revoke all on public.wavo_gift_redemptions from public,anon,authenticated;
grant select,insert on public.wavo_gift_redemptions to service_role;
create function public.redeem_wavo_gift(p_session text,p_user uuid,p_plan text,p_months integer)
returns timestamptz language plpgsql security invoker set search_path = '' as $$
declare p public.profiles%rowtype; expiry timestamptz;
begin
  if p_plan not in ('standard','pro') or p_months not in (1,3,6,12) then raise exception 'invalid gift'; end if;
  select * into p from public.profiles where id=p_user for update;
  -- Conservative initial release: free accounts without previous billing history only.
  if not found or coalesce(p.banned,false) or coalesce(p.is_premium,false)
     or exists (select 1 from public.wavo_billing_customer_links l where l.user_id=p_user) or p.premium_until is not null
     or coalesce(p.entitlement_source,'') <> '' then raise exception 'ineligible recipient'; end if;
  expiry := now() + make_interval(months => p_months);
  insert into public.wavo_gift_redemptions(stripe_session_id,redeemed_by,plan,months,expires_at)
    values(p_session,p_user,p_plan,p_months,expiry);
  update public.profiles set is_premium=true,premium_until=expiry,
    tier=case when p_plan='pro' then 'pro' else 'premium' end,
    entitlement_source='gift' where id=p_user;
  return expiry;
end;
$$;
revoke all on function public.redeem_wavo_gift(text,uuid,text,integer) from public,anon,authenticated;
grant execute on function public.redeem_wavo_gift(text,uuid,text,integer) to service_role;
create table public.wavo_gift_test_attempts (
buyer_id uuid primary key references auth.users(id),
stripe_session_id text unique,
created_at timestamptz not null default now()
);
alter table public.wavo_gift_test_attempts enable row level security;
revoke all on public.wavo_gift_test_attempts from public,anon,authenticated;
grant select,insert,update on public.wavo_gift_test_attempts to service_role;
commit;
