# Founder usage analytics

## What is measured

The existing Admin → Growth dashboard gains:
- Distinct DAU, WAU (7 calendar days), MAU (30 calendar days), and a 14-day DAU history. These are recorded activity, not exact login counts: deduplicated daily streak activity, existing last-active dates and retained message dates.
- Registrations today, in 7 days and in 30 days.
- Returning users today, in 7/30 days: a distinct account with recorded activity on a calendar day after its registration day.
- Counts of retained, non-deleted outgoing DM/group messages today, in 7/30 days and overall.
- First-message activation: the percentage of real accounts with at least one retained, non-deleted outgoing DM to someone else or group message. Notes-to-Self do not count toward activation. This is a retained-message estimate, not an immutable historical event log.
- Approximate average opted-in foreground session duration, across the last 30 days. Only the updated main web/Capacitor app contributes. Existing iPhone binaries, the console and standalone Waves do not report duration until separately integrated/released. Closing a browser may interrupt an attempted submission; the result is a best-effort sample, not exact time spent using Wavo.

All dates are Australia/Perth dates. The existing server-maintained internal/test and fictional flags are excluded; unusual usernames alone are not evidence of bot accounts.

## Privacy and permissions

Existing records supply all metrics except optional session duration. The founder endpoint returns aggregates and no user IDs, names, timestamps of individual actions, or message text. It checks the caller's existing protected admin flag. The new private schema is not an exposed Data API schema. Authenticated users can only execute narrow invoker wrappers; underlying security-definer routines validate caller authorization. Direct table access is revoked and RLS enabled.

Session duration defaults off. Its setting is in You → Settings → Privacy Centre. The client times visible episodes in memory, discards unfinished episodes on logout/unmount/opt-out, rounds completed episodes to 30-second bins and caps them at 2 hours. The server checks signed-in identity, consent, real-account flags, bounds and a maximum of 12 accepted reports per account/day. It stores only daily totals, plus the current consent and most recent report-day counter for rate-limiting (no identities in totals). Averages are withheld until at least five distinct contributors report on a single day within the window. No new per-account session history, device identifiers, keystrokes, content, or third-party tracker is collected. Account deletion cascades to the preference row. Opt-out prevents future submissions; prior aggregate totals cannot be individually removed. Daily totals older than 90 days are removed during normal new-report processing.

## Staging and release (do not apply concurrently with other database changes)

1. Have the ongoing profile/friendship security migration finish and obtain approval for this release.
2. Review the current database schema and the new migration against current main; security fixes may have altered nearby application files. Do not add the private analytics schema to Supabase's exposed schemas.
3. Apply `supabase/migrations/20261228121900_founder_usage_analytics.sql` to a disposable/staging database first; verify the test steps below. Run the database security advisors against staging.
4. Deploy a preview of the app and verify Admin Growth, opt-in and opt-out, sign-out/account switching, visibility/background handling, and normal messaging. The original dashboard remains usable if the analytics RPC is absent. The migration adds only new objects, so older app clients remain compatible.
5. With release approval, apply the migration and deploy the updated website. Package and submit the native app update separately; its privacy disclosure should be reviewed before releasing. Console session measurement is not part of this change.
6. To roll back, revert the application commit and apply `docs/rollback-founder-usage-analytics.sql` only if the newly collected optional analytics totals and preferences may be permanently discarded. Alternatively leave the inaccessible new tables/functions in place while rolling back app code.

## Test locally with invented accounts

Apply these files **only on a fresh disposable PostgreSQL database**, as setup creates mock roles, auth schema and application tables:

```sh
psql -X -v ON_ERROR_STOP=1 -d YOUR_EMPTY_TEST_DB \
  -f tests/founder-usage-fixture.sql \
  -f supabase/migrations/20261228121900_founder_usage_analytics.sql \
  -f tests/founder-usage-assertions.sql
node --test tests/foregroundSession.test.mjs
```

The SQL assertions cover authorization, direct table denial, opt-in/out, deduplication, returning-user definitions, account exclusion, activation, Notes-to-Self, deleted rows, thresholds and rate limiting. The JS tests cover rounding, deduplication, hidden time and cancellation.
