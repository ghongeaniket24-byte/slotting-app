# Slotting Optimization Simulator — Project Context

## What this is
A prototype web app that simulates warehouse slotting optimization: compares
"generic putaway" (arbitrary bin assignment) against velocity-based slotting,
for SMB / Mid-Market / Enterprise sized operations. Built as a Claude
artifact first, then converted to a standalone deployable app.

## Stack
- Vite + React (plain JS, not TypeScript)
- Styling: inline `<style>` tag with CSS variables in App.jsx (no Tailwind
  build — don't try to use Tailwind utility classes, they won't compile)
- Charts: recharts
- CSV parsing: papaparse
- Icons: lucide-react
- Auth + DB: Supabase (`@supabase/supabase-js`), email magic-link auth, with
  custom SMTP via Resend (Supabase's built-in email sender has a very low
  hourly cap — fine for a couple of test sends, not for iterating)
- Backend logic beyond the DB: one Supabase Edge Function (Deno), for the
  contact form — see "Edge Functions" below
- Analytics: `@vercel/analytics` (visitor tracking) plus a custom
  `usage_events` table in Supabase (page views / simulation runs, feeds the
  admin dashboard)
- Hosting: Vercel, deployed from GitHub via git push (auto-deploy on push to `main`)
- Version control: git + GitHub Desktop (owner is new to git — prefer
  explaining/using simple git commands, avoid rebase/force-push unless
  truly necessary, and explain destructive commands before running them)

## Commands
- `npm run dev` — start the Vite dev server (http://localhost:5173)
- `npm run build` — production build
- `npm run preview` — serve the production build locally
- No test suite and no lint script are configured in this repo.

## Current file structure
```
src/
  App.jsx             — shell: header (title + AccountMenu + Contact owner
                        button), owner banner, contact modal, the big
                        shared <style> block (every page below relies on
                        these classes), and a `page` state that switches
                        between the three sections
  Simulator.jsx        — the actual tool: tier picker, data input
                        (default/CSV upload), warehouse layout
                        (template/builder/upload), simulation, results
                        chart, run-history sidebar. Was originally
                        App.jsx's whole return value; extracted so App.jsx
                        could become a shell with multiple pages.
  GettingStarted.jsx   — static page explaining the methodology and tiers
  AccountMenu.jsx      — Amazon-style "Hello, ..." dropdown: sign in/out
                        (magic link) + nav between Getting
                        started/Simulator/Admin (Admin link only shown
                        when isAdmin — a UI convenience, not the security
                        boundary)
  AdminPanel.jsx       — usage stats + admin add/remove UI. Rendered both
                        embedded in App.jsx (via the account menu) and
                        standalone at /admin (via AdminPage.jsx) — same
                        component, two entry points
  AdminPage.jsx        — standalone page at the /admin URL (routed via
                        main.jsx's pathname check, independent of the
                        embedded Admin section in App.jsx). Thin wrapper:
                        gating states (signed out / not admin / admin) +
                        <AdminPanel />
  useIsAdmin.js        — shared hook: calls the is_admin() Postgres RPC to
                        check the signed-in user's email against
                        admin_emails, server-verified via RLS
  storage.js           — persistence abstraction for the localStorage
                        run-history; currently localStorage, intended to
                        be swapped for real backend calls later
  analyticsClient.js   — logPageView()/logSimulationRun(), best-effort
                        inserts into the usage_events table (separate
                        concern from storage.js's per-browser history)
  supabaseClient.js    — Supabase client init, reads from env vars
  useAuth.js            — React hook exposing Supabase auth session/user
  Login.jsx             — LoginBar component: email magic-link sign
                        in/out (used by AdminPage.jsx's standalone page;
                        App.jsx uses AccountMenu instead, which has its
                        own sign-in form)
  main.jsx              — React 18 entry point; pathname routing (`/admin`
                        → AdminPage, else → App)
supabase/
  migrations/0001_admin_and_usage_events.sql
                        — admin_emails + usage_events tables, RLS
                        policies, is_admin()/admin_unique_user_count()
                        helper functions. NOT auto-applied — Supabase CLI
                        isn't linked to this project, so this was run
                        manually via the Dashboard's SQL Editor
  functions/contact-owner/index.ts
                        — Deno Edge Function backing the "Contact owner"
                        form; POSTs to Resend's REST API. Also NOT
                        deployed via CLI — pasted directly into the
                        Dashboard's Edge Functions code editor
vercel.json             — SPA rewrite (`/(.*)` → `/index.html`), needed
                        once the app gained a second route (`/admin`) —
                        without it, a direct browser hit or refresh on
                        /admin 404s on Vercel's static hosting
```

## Architecture notes
- **App.jsx** is a shell, not the tool itself — don't add simulator logic
  here. It owns: the shared `<style>` block (all CSS classes used by every
  page), the `page` state machine (`"simulator" | "getting-started" |
  "admin"`, default `"simulator"`), the contact modal, and the owner
  banner. `isAdmin` (via `useIsAdmin`) is computed once here and passed
  down to `AccountMenu` (to decide whether to show the Admin nav link) and
  used to gate rendering `<AdminPanel />` for the `"admin"` page — this is
  the actual security-relevant gate for the embedded page; the standalone
  `/admin` route (`AdminPage.jsx`) has its own equivalent gate, since it's
  reached independently via `main.jsx`'s routing.
- **Simulator.jsx** — `TIERS`, `STEPS`, the synthetic data generators
  (`generateSkus`, `generateWarehouse`), CSV ingestion
  (`parseUploadedSkus`/`parseUploadedLayout`), and the optimization core
  (`runOptimization`: baseline = shuffled/arbitrary bin assignment,
  optimized = velocity-sorted SKUs matched to distance-sorted locations,
  cost = `Σ(velocity × distance)`, lower is better) all live here now,
  unchanged from when they were in App.jsx. `TIERS` is exported and reused
  by `GettingStarted.jsx`. Note: despite the tier `note` text describing
  more elaborate methods (affinity clustering, LP-style weighting) for
  Mid-Market/Enterprise, the actual code path is the same velocity-sort
  for all three tiers — the fancier methods described in the UI aren't
  implemented yet.
- **Admin security model** — enforced by Postgres Row Level Security, not
  client-side checks. `admin_emails` and `usage_events` both have RLS
  policies keyed off an `is_admin(check_email)` SQL function
  (`SECURITY DEFINER`, case-insensitive email comparison, pinned
  `search_path` to avoid the search_path-hijack class of bug). Only admins
  can read either table or add/remove rows from `admin_emails`; anyone
  (including anonymous visitors) can INSERT into `usage_events` (that's
  how page views/simulation runs get logged pre-login).
- **storage.js** — deliberate abstraction (`storage.get`/`storage.set`)
  currently wrapping `localStorage`; only `Simulator.jsx` calls these two
  methods (for the run-history sidebar) so swapping in real backend calls
  later shouldn't require touching it. This is separate from
  `analyticsClient.js`, which is the cross-user tracking that feeds the
  admin dashboard.

## Environment variables (set in Vercel project settings AND local .env.local)
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
(Values are already configured in Vercel — under the PROJECT's own
Environment Variables, not the Team/Shared ones, which caused a bug earlier
when they were only set at the Shared level and not linked to this project.)

Supabase-side secrets (not in `.env.local`, set in the Supabase Dashboard):
- Auth → Emails → SMTP settings: Resend SMTP credentials (custom SMTP,
  replaces Supabase's low-cap built-in email sender)
- Edge Functions → Secrets → `RESEND_API_KEY`: same Resend API key,
  entered again here since Edge Functions don't share the Auth SMTP config
  — used by the `contact-owner` function

## What's done so far
1. Built the core simulator as a Claude artifact, validated the optimization
   math against a real public dataset (grocery transaction data) as well as
   synthetic Zipf-distributed data — confirmed the velocity-sort assignment
   always beats random baseline (expected, per rearrangement inequality).
2. Converted to a standalone Vite/React project, git-initialized.
3. Deployed to Vercel, connected to GitHub for auto-deploy on push.
   Live at: slotting-app-cyan.vercel.app (also has a second auto-generated
   Vercel URL from an earlier deploy — cyan one is the one being used).
4. Added @vercel/analytics for visitor tracking.
5. Set up Supabase project (auth + Postgres DB), email magic-link login.
6. Built the full admin roadmap: `admin_emails` + `usage_events` tables
   with RLS, a `/admin` page and an embedded Admin section (both
   server-gated), self-service admin add/remove, and cross-user usage
   tracking (page views + simulation runs) feeding the dashboard.
7. Restructured the app around an Amazon-style account menu (Getting
   started / Simulator / Admin), added an owner banner, and added a
   "Contact owner" form that emails the owner via a Supabase Edge
   Function + Resend.

## Known gaps vs. the eventual production version
- `storage.js` is localStorage-only — the run-history *sidebar* stays
  per-browser (this is separate from the cross-user `usage_events`
  tracking, which already works across users/devices).
- The Enterprise-tier optimization still runs client-side with the same
  simplified heuristic as the other tiers; a true LP/OR-Tools solver for
  large SKU counts belongs on a backend, not in the browser.
- The contact form's sender is Resend's sandbox address
  (`onboarding@resend.dev`), which can only deliver to the Resend account
  owner's own verified email — fine for a single-owner prototype, but
  would need a verified sending domain to notify anyone else.

## Known gotchas encountered (so we don't repeat the debugging loop)
- Windows: PowerShell blocks npm scripts by default — needed
  `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned`
- `.env.local` must be in the **project root** (same level as package.json),
  not the Windows home folder — and must not accidentally get a `.txt`
  extension from Notepad's Save-As. Using `notepad .env.local` from inside
  the project directory in PowerShell avoids that.
- Vite only reads `.env.local` at dev-server startup — must restart
  `npm run dev` after any change to it.
- Supabase anon key is a long `eyJ...` JWT — not the short project-ref
  string that appears in the URL.
- Vercel: env vars added at the "Shared/Team" level are NOT automatically
  available to a project's build unless explicitly linked — add them
  directly under the project's own Settings → Environment Variables instead.
- After adding/changing env vars in Vercel, a redeploy is required (env
  vars are baked in at build time); use Deployments → ⋯ → Redeploy, and
  uncheck "Use existing Build Cache" if a stale build is suspected.
- **Magic-link redirects**: `signInWithOtp` needs an explicit
  `options: { emailRedirectTo: window.location.href }` — without it,
  Supabase falls back to whatever "Site URL" is configured in
  Authentication → URL Configuration, which can silently send users to a
  stale/wrong deployment URL. Also needs the target origin(s) — including
  `http://localhost:5173/**` for local dev — added to the **Redirect
  URLs** allow-list there, or the explicit redirect gets ignored anyway.
- **Supabase's built-in email sender** (no custom SMTP configured) has a
  very low hourly cap — a handful of test sign-ins in a row will 429. Fix
  is custom SMTP (we used Resend); the symptom is a 429 on
  `.../auth/v1/otp` that doesn't clear quickly even after waiting.
- **Edge Function slug is set at creation time and can't be renamed** —
  the function's "Name" field in the dashboard is a display label only
  ("your slug and endpoint URL will remain the same"); if you don't type
  the intended name in the initial creation dialog, you end up with a
  mismatched URL (e.g. accidentally created as `super-service` from a
  template) and the frontend's `functions.invoke("contact-owner")` call
  will fail with a CORS-flavored network error (hitting a nonexistent
  route returns a response without proper CORS headers, which surfaces in
  the browser as "Failed to send a request to the Edge Function" rather
  than a clear 404). Only fix is deleting and recreating with the right
  name typed in upfront.
- **Edge Function templates**: the Dashboard's default new-function
  scaffold uses a `withSupabase({ auth: ["publishable", "secret"] })`
  wrapper that expects the *newer* Supabase key format and will 401 a
  legacy-format JWT anon key (this project still uses legacy-format keys)
  — make sure a full paste actually replaces the template content (select
  all + delete first) rather than sitting alongside it.
- **Edge Function JWT verification**: public/anonymous-facing functions
  (like the contact form) need "Enforce JWT Verification" turned off in
  that function's Settings tab, or Supabase's gateway rejects the request
  — including the CORS preflight — before your code ever runs. This is a
  per-function toggle; changing it needs an explicit "Save changes" click.
- Edge Function **secrets are project-level**, shared across all
  functions — no need to re-add `RESEND_API_KEY` per function.
- Resend's sandbox sender (`onboarding@resend.dev`, used before a domain
  is verified) can only deliver to the Resend account's own verified
  email — fine for auth magic links and the contact form here since both
  ultimately land in the owner's inbox, but won't work for notifying
  anyone else until a real sending domain is verified.
- `min-height: 100%` on `.app-root` doesn't reliably fill the viewport
  unless `html`/`body` also have an explicit height — showed up as a
  white strip below short content. Fixed with `min-height: 100vh` instead,
  plus a `background` set directly on `<body>` in `index.html` as a
  fallback so there's no flash of white before React mounts either.

## Owner's working style / preferences
- Prefers Claude to make code edits directly / do the work, rather than
  hand-editing files themselves.
- New to git and the terminal generally — explain what commands do, don't
  assume familiarity, confirm before anything destructive or hard-to-undo.
- Wants a workflow where they can keep shipping incremental features and
  redeploy each time, with the ability to roll back easily (currently
  relying on Vercel's per-deployment rollback/promote feature, plus git
  history).
- For steps that require action in the Supabase/Resend/Vercel dashboards
  (SQL migrations, SMTP setup, Edge Function deploys, secrets), Claude
  writes the exact content and gives copy-paste-able step-by-step
  instructions, since there's no CLI/API credential access in this
  environment to do it directly.

## Deployment reminder
Push to `main` on GitHub → Vercel auto-builds and deploys → check the
Deployments tab in Vercel to confirm it went to Production, and to roll
back instantly if something breaks.
