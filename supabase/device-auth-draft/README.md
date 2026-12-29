# WavoX Device Authentication v1 — TEST ONLY

**DO NOT MERGE, MIGRATE OR DEPLOY TO LIVE WAVO WITHOUT JAKE'S APPROVAL.**
The API/UI are explicitly disabled on the production reference and unless the separate test URL is configured. No existing tables or policies are modified. The SQL is intentionally outside migrations while testing is blocked.

## Console contract (for Claude)
Use HTTPS. All endpoints are POST /functions/v1/{name} with JSON and the test project's normal publishable API key in the apikey header (not the service-role key). Only device-info and device-decide need the app user's Bearer access token; the console never receives it. Do not log codes, token hashes, or sessions; keep the device code in memory and show only the human code. Example values below are placeholders, not credentials.

| Endpoint | Input | Success HTTP 200 |
|---|---|---|
| device-start | {"device_name":"WavoX Living Room"} | {"device_code":"<64 lower-case hex characters>","user_code":"KXTP-4M7R","expires_in":600,"interval":5} |
| device-info | {"user_code":"KXTP-4M7R"} | {"device_name":"WavoX Living Room","created_at":"<ISO-8601 UTC timestamp>"} |
| device-decide | {"user_code":"KXTP-4M7R","approve":true} | {"status":"approved"} |
| device-decide | {"user_code":"KXTP-4M7R","approve":false} | {"status":"denied"} |
| device-poll | {"device_code":"<64 lower-case hex characters>"} | See statuses below |

Poll no earlier than 5 seconds after device-start completes, using a single in-flight poll. For pending wait the provided interval (initially 5 seconds); for slow_down use the returned interval, which increases by 5 seconds to a cap of 60. Use monotonic time. On network failure do not concurrently retry. On expired, restart with a new code. Denied is terminal.

Poll status examples (all HTTP 200):
- {"status":"pending","interval":5}
- {"status":"slow_down","interval":10}
- {"status":"denied"}
- {"status":"expired"} (includes unknown, expired, and already redeemed codes; deliberately indistinguishable)
- {"status":"approved","token_hash":"<one-time Supabase hashed token>"} exactly once.

On approval immediately exchange via normal Supabase Auth POST /auth/v1/verify with the publishable key and {"token_hash":"<hash>","type":"email"} (or SDK verifyOtp). Store the console's own access/refresh token securely, not in plaintext logs or screenshots. Do not retain the original device code or raw token hash. Sign out through the console's own auth client. The hash is a bearer credential, not safe to log. Supabase Auth governs the hash's independent TTL; the device code itself expires at 600 seconds, or 2 minutes after approval if that is sooner. If the verify request or approval response fails, restart from device-start; never try to issue another link for the consumed code.

### All function error replies
JSON body {"error":"<code>"}:
- 400 invalid_request: malformed JSON, missing/invalid fields, wrong code format.
- 401 unauthorized: missing, invalid or anonymous app login on info/decide.
- 403 account_restricted: banned, unconfirmed or otherwise ineligible account.
- 403 age_restricted: age unknown/unverified in private identity or under 12; blocked pending console age-policy parity.
- 403 password_login_required (info/decide only): this session did not start with a password, for example a support pass or another console. Sign in to the app with a password.
- 403 mfa_required: enrolled verified MFA factor; normal login required because the one-time magic link grants AAL1.
- 404 invalid_or_expired_code: wrong, expired, denied or used human code; intentionally indistinguishable.
- 405 method_not_allowed: non-POST (OPTIONS preflight returns 204).
- 429 rate_limited: wait at least 60 seconds (Retry-After: 60); if the local expiry passes restart.
- 503 not_enabled: isolated test deployment not configured or trusted IP header absent.
- 503 temporarily_unavailable: transient DB/policy/server failure, retry with bounded backoff.
- 503 restart_required: code consumed but token issuance or response failed, create a new code.
Gateway/auth verify may also return independent HTTP errors; don't interpret those as approved.

## Security decisions
- 32 cryptographically random bytes, 64 hex display format (hidden from people); separate unbiased 8-character human code. HMAC-SHA256 with a server-only pepper and domain separation for both codes and rate identifiers.
- Transactional row locks and state changes: exactly one pending decision and exactly one redemption claim. A losing request sees expired; a crash after the claim deliberately sacrifices availability rather than issue two login tokens. The DB never stores raw codes or the Supabase token hash.
- Rate limits are atomic per-IP (IPv6 grouped by /64), per authenticated user on human-code endpoints, plus a global budget. All signed-in lookups/decisions, including wrong guesses, count against the budget. Requests refused by a narrower limit do not spend the global budget, so one address cannot lock everyone out. An attacker with many addresses still can.
- Only a session that began with a password (the verified token's amr claim) can view or approve a code. Support passes and consoles linked by code sign in with one-time links, so neither can add a console. A console signed in with a typed password still counts as a password session.
- An approval that the console does not collect lapses after 2 minutes.
- Explicit consent and warning text. The device name is arbitrary untrusted display text, not verified identity.
- Server retrieves verified app user via Auth getUser, checks live account data and MFA again before link generation, does not accept an account ID from clients. New RLS-enabled tables and service-only SECURITY INVOKER RPC grants. No service-role credentials client-side.
- Accounts without the private identity DOB (including legacy signups) and under 12 cannot use this initial version. This is intentionally conservative until age policy parity is confirmed. Verified MFA accounts are refused, not downgraded.
- Settings includes test-only TOTP removal after successful challenge and verification. Enabling MFA and full normal-login AAL2 enforcement are NOT part of this draft: existing normal-login flow and existing RLS rules need separate review. No code disables another person's MFA or bypasses the second factor.
- Supabase generateLink may supersede an existing outstanding magic link for the same user; concurrent *different* devices may need a restart. Validate OTP lifetime and competing sign-ins before rollout.
- Each device-start deletes a bounded number of rows that expired over an hour ago. Add monitoring and audit safe metadata only. No raw codes, IPs, token hashes or secrets in logs.

## Mandatory isolated-project deployment checklist
1. Create/identify a separate test Supabase project containing **only fake users** and compatible Wavo schema (profiles and account_identity). No live users, no live data copy.
2. Apply schema.sql there only, using SQL editor or correctly linked local/test CLI after review. Inspect RLS, grants and Supabase advisors; create proper migration with Supabase CLI only after verification.
3. Configure EDGE-only WAVOX_DEVICE_TEST_URL (exact test SUPABASE_URL), WAVOX_DEVICE_PEPPER (random >=32-character secret, do not expose), and WAVOX_DEVICE_TRUSTED_IP_HEADER. Confirm the real gateway overwrites and normalizes that single client-IP header, including IPv6; attempt spoofed headers in tests. If it cannot guarantee this, require a trusted proxy that supplies a verified IP header and prevents direct spoofed access; do not ship until fixed.
4. Deploy only the four named device functions. Set verify_jwt=false for all (public endpoints need no user; info and decide validate their bearer explicitly with Auth). All functions share _shared/wavox-device*.ts.
5. Configure the separate preview web build using the test Supabase URL/publishable key plus VITE_WAVOX_DEVICE_TEST_URL equal to that URL. Use a real synthetic password account with verified email, private date_of_birth >=12 years old, no ban, no MFA.
6. Run the local tests (Node 22.15+ and psql). They use the real handlers and schema.sql in a throwaway local Postgres with fake users, and fake only Supabase Auth:
   WAVOX_LOCAL_PG_URL=postgresql://postgres@127.0.0.1:5432/postgres node --test supabase/device-auth-draft/codes.test.mjs supabase/device-auth-draft/handler.test.mjs
   Real Auth, on a local `supabase start` stack (Docker): copy the four functions and _shared into a scratch project with verify_jwt=false and [auth.mfa.totp] on; set WAVOX_DEVICE_TEST_URL=http://kong:8000, a pepper and WAVOX_DEVICE_TRUSTED_IP_HEADER=x-real-ip in supabase/functions/.env; create minimal profiles and account_identity tables that service_role can read and write, then apply schema.sql and run `notify pgrst, 'reload schema'`. With API_URL, PUBLISHABLE_KEY and SECRET_KEY from `supabase status -o env`, run node --test supabase/device-auth-draft/local-stack.test.mjs
7. Set TEST_SUPABASE_URL and CONFIRMED_ISOLATED_TEST_URL (same test URL), TEST_SUPABASE_PUBLISHABLE_KEY, and TEST_WAVOX_ACCESS_TOKEN (synthetic test user's password sign-in session, never commit any of these). Run node supabase/device-auth-draft/integration.test.mjs.
8. Further mandatory tests: both 10-minute expiration paths, profile ban before approval and after approval, auth ban/deletion, under-12/missing-identity, verified MFA enabled before approval/after approval, wrong-code and per-IP limits (including across isolates), duplicate and lost response, wrong account and consent/cancel UI on iOS/desktop. Test TOTP disable with wrong/correct code and multi-factor accounts, review existing MFA enforcement. Verify real DB concurrency and cleanup/advisors.
9. Report results and get Jake's explicit go-live approval before normal migration, production UI flag or deploying any endpoint. Keep production hard-stop until approved after review.

## Refused accounts: proposal, not implemented
- **No saved birth date (older accounts).** Ask once in the app, with the signup checks, and save it to the private account_identity table through a server function that can add but never change a date. Do not copy profiles.birthday: that row is readable by other users. Like signup, this is self-declared, not proof of age.
- **Ages 8 to 11.** Keep refusing until the console has its own age rules. The signup guardian step is an on-device acknowledgement, not verified consent.
- **Two-step sign-in.** Keep refusing in the first release. Later, require a fresh authenticator code in the app at the moment of approval (an aal2 session). The console would still receive an aal1 session, so check anything that relies on aal2 first.

## Current status
Source draft only; production hasn't been changed. Local handler and database tests pass. The full flow also passes on a local Supabase stack with fake users: real token exchange, amr values, authenticator factors, bans and sign-out. Not yet tested: the hosted gateway's client-IP header, the full Wavo schema, the Settings screens on iOS/desktop, and the console itself (it has no sign-in by code screen yet, and its source is not in this repository).
