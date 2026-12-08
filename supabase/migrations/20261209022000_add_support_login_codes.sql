create table if not exists public.support_login_codes (
  id uuid primary key default gen_random_uuid(),
  target_user_id uuid not null references public.profiles(id) on delete cascade,
  code_hash text not null,
  created_by uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  failed_attempts integer not null default 0 check (failed_attempts >= 0)
);

create index if not exists support_login_codes_target_active_idx
  on public.support_login_codes (target_user_id, created_at desc);

alter table public.support_login_codes enable row level security;
revoke all on table public.support_login_codes from anon, authenticated;

comment on table public.support_login_codes is
  'Server-only, short-lived one-time support login passes. Codes are stored only as hashes.';
