# WavoX console sign-in by code

The console shows a code, a person signed in to Wavo approves it (profile, Settings, Link a console), and the console gets its own session.
Database: `supabase/migrations/*_console_device_sign_in.sql`. Server: the four `device-*` Edge Functions and `_shared/wavox-device*.ts`. App: `src/ConsoleLinkSettings.jsx`.

## Console contract
Use HTTPS. All endpoints are POST /functions/v1/{name} with JSON and the normal publishable API key in the apikey header (not the service-role key). Only device-info and device-decide need the app user's Bearer access token; the console never receives it. Do not log codes, token hashes, or sessions; keep the device code in memory and show only the human code. Example values below are placeholders, not credentials.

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
- 403 birth_date_needed (info/decide): the account has no private birth date. The app asks once, saves it with the wavo_save_birth_date RPC and tries again.
- 403 age_restricted: under 12.
- 403 password_login_required (info/decide only): this session did not start with a password, for example a support pass or another console. Sign in to the app with a password.
- 403 mfa_required: enrolled verified MFA factor; normal login required because the one-time magic link grants AAL1.
- 404 invalid_or_expired_code: wrong, expired, denied or used human code; intentionally indistinguishable.
- 405 method_not_allowed: non-POST (OPTIONS preflight returns 204).
- 429 rate_limited: wait at least 60 seconds (Retry-After: 60); if the local expiry passes restart.
- 503 not_enabled: no server key, or no valid client address from the gateway.
- 503 temporarily_unavailable: transient DB/policy/server failure, retry with bounded backoff.
- 503 restart_required: code consumed but token issuance or response failed, create a new code.
Gateway/auth verify may also return independent HTTP errors; don't interpret those as approved.

## Security decisions
- 32 cryptographically random bytes, 64 hex display format (hidden from people); separate unbiased 8-character human code. HMAC-SHA256 with domain separation and a pepper derived from the server-only key for both codes and rate identifiers.
- Transactional row locks and state changes: exactly one pending decision and exactly one redemption claim. A losing request sees expired; a crash after the claim deliberately sacrifices availability rather than issue two login tokens. The DB never stores raw codes or the Supabase token hash.
- Rate limits are atomic per-IP (IPv6 grouped by /64), per authenticated user on human-code endpoints, plus a global budget. All signed-in lookups/decisions, including wrong guesses, count against the budget. Requests refused by a narrower limit do not spend the global budget, so one address cannot lock everyone out. An attacker with many addresses still can.
- Only a session that began with a password (the verified token's amr claim) can view or approve a code. Support passes and consoles linked by code sign in with one-time links, so neither can add a console. A console signed in with a typed password still counts as a password session.
- An approval that the console does not collect lapses after 2 minutes.
- Explicit consent and warning text. The device name is arbitrary untrusted display text, not verified identity.
- Server retrieves verified app user via Auth getUser, checks live account data and MFA again before link generation, does not accept an account ID from clients. New RLS-enabled tables and service-only SECURITY INVOKER RPC grants. No service-role credentials client-side.
- Accounts made before private birth dates add theirs once. The RPC only ever inserts the caller's own row, needs a password session, uses the signup age range, and refuses an account already known to be under 12 that claims to be older. Self-declared, like signup.
- Under-12s are refused until the console has its own age rules; the signup guardian step is an on-device acknowledgement, not verified consent.
- Accounts with a verified second factor are refused, not downgraded. A later version could ask for a fresh authenticator code at approval.
- Settings can remove an authenticator after a correct code. The card only shows for accounts that have one.
- Supabase generateLink may supersede an existing outstanding magic link for the same user; concurrent *different* devices may need a restart. 
- The client address comes from cf-connecting-ip, which Cloudflare sets in front of hosted Supabase. Without a valid one the functions refuse to work.
- Each device-start deletes a bounded number of rows that expired over an hour ago. Add monitoring and audit safe metadata only. No raw codes, IPs, token hashes or secrets in logs.

## Deploying
1. Apply the migration. It needs `private.profile_details`, which exists on the live project.
2. Deploy the four functions with verify_jwt=false: start and poll have no user, info and decide check their bearer with Auth themselves. No secrets to set.
3. Release the app. To switch the feature off, delete the four functions; the app then says it cannot connect.

## Tests
- Handlers and migration in a throwaway local Postgres, Auth faked (also in CI; Node 22.15+ and psql):
  `WAVOX_LOCAL_PG_URL=postgresql://postgres@127.0.0.1:5432/postgres node --test supabase/device-auth/codes.test.mjs supabase/device-auth/handler.test.mjs`
- Real Auth on a local `supabase start` stack: copy the functions and _shared into a scratch project with verify_jwt=false and TOTP on, put WAVOX_DEVICE_TRUSTED_IP_HEADER=x-real-ip in supabase/functions/.env, create minimal profiles, account_identity and private.profile_details tables, apply the migration and run `notify pgrst, 'reload schema'`. With API_URL, PUBLISHABLE_KEY and SECRET_KEY from `supabase status -o env`:
  `node --test supabase/device-auth/local-stack.test.mjs`
