# Interactive admin QA preview

The Admin > Interactive QA tab embeds the actual Wavo web frontend on a separate HTTPS origin. It is not a customer session, screen recording or account impersonation. No production profile IDs, credentials, tokens or messages are passed to it.

## Provision before enabling

1. Deploy the same frontend revision to a dedicated QA origin on a separate hosting project. Use separate QA Supabase URL, anon key, service credentials, storage, API configuration, webhooks, notifications, billing (test mode), and other integrations. Never copy production user data or secrets. Disable external side effects such as outbound mail and push unless using isolated test sinks. Review hard-coded production URLs and integrations before enabling.
2. Populate only synthetic test accounts covering free and paid plans, onboarding states, settings, age-based UI rules and representative chat/group data. Use fake content, not customer conversations.
3. Configure QA responses to allow framing only by the intended admin origin with Content-Security-Policy frame-ancestors. Configure the production admin page's CSP frame-src to allow only the exact dedicated QA origin; do not allow production or arbitrary origins in the frame. Verify the frame cannot navigate to production. Review any other required CSP directives and avoid weakening existing restrictions.
4. Set VITE_QA_PREVIEW_ORIGIN on the admin frontend deployment to the exact QA HTTPS origin (no path, query or fragment), and rebuild. This is public configuration, not a secret. Do not set it until steps 1–3 are verified. Without it the tab is disabled by default. Production Wavo hostnames and same-origin URLs are rejected.
5. Open /admin, choose Interactive QA, choose a viewport and route, and sign in with a synthetic QA account. Use the QA app's sign-out to switch test accounts. If embedded storage or browser restrictions prevent sign-in, the separate QA tab is available. Do not bypass browser security restrictions.

## Acceptance checklist (not yet executed)

- Non-admin users cannot access the existing admin route. Verify current admin authorization and RLS separately.
- Missing, malformed, non-HTTPS, same-origin and production Wavo preview configuration fail closed.
- Verify that staging uses a separate database and isolated API integrations and that no requests reach production services.
- Check frame-src and frame-ancestors enforcement and ensure attempts to navigate the frame to production are blocked.
- Test phone (390 × 844), tablet (768 × 1024), desktop (1440 × 900); verify actual iframe viewport dimensions and overflow.
- Test login, navigation, chats with synthetic contacts, plan UI, sign-out and reload. Check no production state changes or user notifications.
- Verify camera, microphone, geolocation and payment are unavailable in the embedded preview. Use dedicated test devices or the QA tab for permitted integration tests.
- Run npm run build and review lint results on the feature branch.
- Device presets emulate dimensions, not device hardware, mobile browser user-agent, OS keyboard or native iOS behavior.

The feature does not introduce privileged authentication endpoints or change Supabase policies. Existing admin functionality is unchanged.
