-- Roll back ONLY the new usage analytics. This permanently deletes optional
-- duration preferences and day totals, but does not touch messages or profiles.
begin;
drop function if exists public.get_founder_usage_metrics();
drop function if exists public.report_usage_duration(integer);
drop function if exists public.set_usage_duration_consent(boolean);
drop function if exists public.get_usage_duration_consent();
drop function if exists wavo_usage_private.get_founder_usage_metrics();
drop function if exists wavo_usage_private.report_duration(integer);
drop function if exists wavo_usage_private.set_duration_consent(boolean);
drop function if exists wavo_usage_private.get_duration_consent();
drop table if exists wavo_usage_private.duration_totals;
drop table if exists wavo_usage_private.duration_preferences;
drop schema if exists wavo_usage_private;
commit;
