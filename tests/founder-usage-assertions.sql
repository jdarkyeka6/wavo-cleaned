-- Apply after fixture and migration on a disposable PostgreSQL database.
set role anon;
do $$ begin
  begin perform public.get_founder_usage_metrics(); raise exception 'anon RPC unexpectedly allowed'; exception when insufficient_privilege then null; end;
  begin perform public.report_usage_duration(60); raise exception 'anon report unexpectedly allowed'; exception when insufficient_privilege then null; end;
end $$;
reset role;

set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$ begin
  if public.get_usage_duration_consent() is distinct from false then raise exception 'Consent not off by default'; end if;
  if public.report_usage_duration(60) is distinct from false then raise exception 'Unconsented reporting succeeded'; end if;
  begin perform public.get_founder_usage_metrics(); raise exception 'Non-admin aggregate access'; exception when insufficient_privilege then null; end;
  begin perform 1 from wavo_usage_private.duration_preferences; raise exception 'Direct preference access'; exception when insufficient_privilege then null; end;
  begin perform 1 from wavo_usage_private.duration_totals; raise exception 'Direct totals access'; exception when insufficient_privilege then null; end;
  if not public.set_usage_duration_consent(true) then raise exception 'Opt-in failed'; end if;
  if public.report_usage_duration(29) or public.report_usage_duration(7201) then raise exception 'Invalid duration accepted'; end if;
  if not public.report_usage_duration(61) then raise exception 'Valid duration rejected'; end if;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000006',false);
do $$ declare s jsonb;
begin
  s := public.get_founder_usage_metrics();
  if (s->>'total_users')::int <> 5 or (s->>'dau')::int <> 3 or (s->>'wau')::int <> 4 or (s->>'mau')::int <> 5 then raise exception 'Incorrect active-user deduplication: %', s; end if;
  if (s->>'new_users_today')::int <> 1 or (s->>'new_users_week')::int <> 2 or (s->>'new_users_month')::int <> 4 then raise exception 'Incorrect signups: %', s; end if;
  if (s->>'returning_today')::int <> 2 or (s->>'returning_week')::int <> 3 or (s->>'returning_month')::int <> 4 then raise exception 'Incorrect returning users: %', s; end if;
  if (s->>'messages_today')::int <> 2 or (s->>'messages_week')::int <> 3 or (s->>'total_messages')::int <> 3 then raise exception 'Incorrect message counts: %', s; end if;
  if (s->>'activated_users')::int <> 2 or (s->>'first_message_percent')::numeric <> 40 then raise exception 'Incorrect first-message activation: %', s; end if;
  if s->>'avg_session_seconds' is not null or s->>'duration_samples' is not null then raise exception 'Small-sample statistic disclosed'; end if;
  if jsonb_array_length(s->'dau_history') <> 14 then raise exception 'Incorrect daily history'; end if;
  perform public.set_usage_duration_consent(true);
  if public.report_usage_duration(60) then raise exception 'Internal account counted'; end if;
end $$;
do $$ declare uid text;
begin
  foreach uid in array array['00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000005'] loop
    perform set_config('request.jwt.claim.sub',uid,false);
    perform public.set_usage_duration_consent(true);
    if not public.report_usage_duration(60) then raise exception 'Valid report failed'; end if;
  end loop;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000006',false);
  if (public.get_founder_usage_metrics()->>'avg_session_seconds')::int <> 60 then raise exception 'Incorrect coarse average'; end if;
  if (public.get_founder_usage_metrics()->>'duration_samples')::int <> 5 then raise exception 'Incorrect sample count'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
  for i in 1..11 loop
    if not public.report_usage_duration(60) then raise exception 'Daily limit applied early'; end if;
  end loop;
  if public.report_usage_duration(60) then raise exception 'Daily limit bypassed'; end if;
  perform public.set_usage_duration_consent(false);
  if public.get_usage_duration_consent() or public.report_usage_duration(60) then raise exception 'Opt-out failed'; end if;
end $$;
reset role;
select 'Founder usage analytics: all assertions passed' as result;
