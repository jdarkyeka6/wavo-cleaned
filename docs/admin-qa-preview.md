# Interactive read-only QA
Admin > Interactive QA launches the real core App.jsx and its UI styles in a sandboxed iframe. It starts signed in as a synthetic profile, with sample friends, messages and a group. Free/Plus/Pro/Black fixtures are selectable; separate enhancement overlays from main.jsx are not included yet. There is no actual customer session or customer data.

npm run build creates the normal site and a separate QA bundle under dist/qa-preview. Vite QA aliases the Supabase client (including direct createClient imports), data modules, push and offline modules to local read-only fixtures. Production VITE_ environment variables are not exposed in this build. The sandbox omits allow-same-origin, popups and top navigation. CSP denies network connections, native form submissions and child frames. QA asset CORS headers allow module loading in the opaque-origin sandbox. No production access token is transferred. Mutation calls reject; no message queue or persisted settings exists. A UI guard suppresses common send/save controls, settings inputs and file drops. This is not an authorization mechanism for production: the separate mock data layer and sandbox are the isolation boundary.

## Required verification before merging
- npm run build; check both dist/index.html and dist/qa-preview/index.html.
- On a Vercel preview, confirm QA HTML and JS assets resolve correctly, sandboxed modules load, and browser console shows no unexpected errors.
- Verify synthetic session, phone/tablet/desktop dimensions, chats, groups, profile, settings inspection, search and reset.
- Verify send button, Enter, attachments, profile saving, privacy toggles and all other writes fail. Check DevTools network for no API, Supabase, or external calls; no production auth/session storage access.
- Verify fixture tier behavior and document missing enhancement overlays. No production session impersonation or live customer private content.
- Viewport emulation does not reproduce mobile OS keyboards or device hardware. Use a dedicated test device for those cases.

Build and browser acceptance checks have not been run in this change.
