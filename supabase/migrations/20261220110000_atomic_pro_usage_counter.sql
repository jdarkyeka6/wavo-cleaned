-- Atomic daily allowance for wavo-pro-ai.
--
-- The edge function used to read pro_usage_daily, call OpenAI, then write
-- back count+1. Parallel requests all read the same count, so the daily cap
-- could be bypassed, and an AI request and a transcription finishing together
-- overwrote each other's counter. These functions reserve a slot in a single
-- statement before the OpenAI call and hand it back if the call fails.
-- Only the service role (the edge function) can call them.

create or replace function public.wavo_pro_usage_take(p_user uuid, p_kind text, p_limit integer, p_day date)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  used integer;
begin
  if p_kind not in ('ai', 'transcribe') then
    raise exception 'unknown usage kind %', p_kind;
  end if;

  insert into public.pro_usage_daily (user_id, usage_date)
  values (p_user, p_day)
  on conflict (user_id, usage_date) do nothing;

  if p_kind = 'ai' then
    update public.pro_usage_daily
       set ai_requests = ai_requests + 1
     where user_id = p_user and usage_date = p_day and ai_requests < p_limit
    returning ai_requests into used;
  else
    update public.pro_usage_daily
       set transcriptions = transcriptions + 1
     where user_id = p_user and usage_date = p_day and transcriptions < p_limit
    returning transcriptions into used;
  end if;

  -- NULL means the allowance is used up.
  return used;
end;
$$;

create or replace function public.wavo_pro_usage_refund(p_user uuid, p_kind text, p_day date)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_kind = 'ai' then
    update public.pro_usage_daily set ai_requests = greatest(ai_requests - 1, 0)
     where user_id = p_user and usage_date = p_day;
  elsif p_kind = 'transcribe' then
    update public.pro_usage_daily set transcriptions = greatest(transcriptions - 1, 0)
     where user_id = p_user and usage_date = p_day;
  end if;
end;
$$;

revoke all on function public.wavo_pro_usage_take(uuid, text, integer, date) from public, anon, authenticated;
revoke all on function public.wavo_pro_usage_refund(uuid, text, date) from public, anon, authenticated;
grant execute on function public.wavo_pro_usage_take(uuid, text, integer, date) to service_role;
grant execute on function public.wavo_pro_usage_refund(uuid, text, date) to service_role;
