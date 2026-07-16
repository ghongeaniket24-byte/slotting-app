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
  App.jsx             — shell: header (page title + Contact owner button +
                        AccountMenu for sign in/out only), owner banner,
                        contact modal, the big shared <style> block (every
                        page below relies on these classes), and a `page`
                        state that switches between the four sections.
                        Default page is "getting-started".
  Sidebar.jsx          — persistent left nav (Getting started / Simulator
                        / Admin tabs — Admin only shown when isAdmin) that
                        drives `page`; owns the owner banner display too
  Simulator.jsx        — the tool itself: tier picker, demand data input
                        (default/CSV/XLSX upload, now with optional
                        weight/pick-frequency/current-location/category
                        columns), warehouse layout (template/builder/
                        upload, now with optional maxWeight/capacity/zone
                        columns), a 2D layout preview + realistic SVG
                        building floor plan (dock doors, trucks, animated
                        conveyor, click-to-inspect bins), an "Optimization
                        settings" step (weight presets + fine-tune
                        sliders + historical-orders upload), results
                        (baseline-vs-optimized stat boxes, active-factors
                        tags, before/after assignment heatmaps + floor
                        plans, assignment table + CSV export, demand
                        concentration/Pareto chart), and the run-history
                        sidebar. This file is large (~1000+ lines) — it's
                        the UI layer only now; the actual optimization
                        math lives in optimizationEngine.js.
  optimizationEngine.js — pure functions, no React: the multi-objective
                        weighted assignment engine (see "Optimization
                        model" below). Exports `runOptimization`,
                        `computeAffinity`, `applyScenario`,
                        `computeTradeoffReport`, `WEIGHT_PRESETS`,
                        `DEFAULT_WEIGHTS`, `DEFAULT_TRADEOFF_ASSUMPTIONS`,
                        `seededRandom`.
  GettingStarted.jsx   — static page explaining the methodology and tiers
                        (the default landing page)
  AccountMenu.jsx      — Amazon-style "Hello, ..." dropdown, sign in/out
                        (magic link) only — page navigation lives in
                        Sidebar.jsx, not here
  AdminPanel.jsx       — usage stats + admin add/remove UI. Rendered both
                        embedded in App.jsx (via the sidebar's Admin tab)
                        and standalone at /admin (via AdminPage.jsx) —
                        same component, two entry points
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
  (`generateSkus`, `generateWarehouse`), and CSV/XLSX ingestion
  (`parseUploadedSkus`/`parseUploadedLayout`/`parseHistoricalOrders`,
  fuzzy column-matching via `findBestColumn`) live here; the actual
  optimization math is in `optimizationEngine.js` (imported, not
  duplicated). `TIERS` is exported and reused by `GettingStarted.jsx`.
  `pickTierForSkuCount` auto-selects the smallest tier whose reference
  SKU count can fit an uploaded file, so uploads don't silently get
  truncated by a too-small default layout.
- **Optimization model** (`optimizationEngine.js`) — as of the
  multi-objective pass, the tier `note` copy describing affinity
  clustering / weighted assignment for Mid-Market/Enterprise is no longer
  aspirational-only: `runOptimization(skus, locations, { weights,
  affinity })` is a real weighted greedy assignment engine covering
  travel distance, labor time, congestion, replenishment effort, space
  utilization, and slot stability (user-adjustable weights, presets in
  `WEIGHT_PRESETS`), plus hard constraints (SKU weight vs. location
  `maxWeight`, SKU volume vs. location `capacity`, SKU `category` vs.
  location `zone`) and turn-affinity clustering from uploaded historical
  order-line data (`computeAffinity`). Critically: whenever nothing new is
  configured (Simple preset, no optional SKU/location fields, no
  historical orders), it dispatches to `legacyOptimization` — a verbatim
  copy of the original single-factor algorithm — rather than relying on
  the general formula happening to reduce to the same thing, so existing
  users/saved runs see byte-identical output unless they opt into the new
  inputs. `runOptimization`'s return value also includes `metrics.baseline`
  /`metrics.optimized` (via `computeMetrics`/`computeSkusMoved`) — real
  KPIs computed from the resulting assignments regardless of which code
  path produced them: labor time, replenishment effort, a congestion
  index (peak-aisle-load ÷ average-aisle-load), space utilization % (null
  unless location `capacity` data exists), and SKUs moved vs. their
  uploaded `currentLocation` (null unless that data exists). `Simulator.jsx`
  runs every named preset on each "Run simulation" click (not just the
  selected one) and shows them side by side in `PresetComparisonTable`,
  so a user can compare tradeoffs before committing — clicking a column
  swaps the detailed view to that preset's already-computed result, no
  re-run needed. **What-if scenarios**: `applyScenario(skus, locations,
  scenario)` transforms a copy of the current inputs — `demandChange`
  (scales velocity/pickFrequency for `"all"` SKUs, a velocity percentile,
  or a `category`) or `zoneDedication` (tags the last N aisles with a
  `zone`, reusing the existing hard-constraint mechanism) — then
  `Simulator.jsx` re-runs `runOptimization` with the *same* weights and
  shows a Current-vs-Scenario table via the now-generic
  `PresetComparisonTable`. "New customer onboarded" is modeled as
  `target: "all"` demand growth rather than fabricating synthetic SKUs;
  autonomous mobile robots are explicitly not modeled (no picker-vs-robot
  cost differentiation exists) and were called out as out of scope rather
  than faked. **Explainable trade-off report**: `computeTradeoffReport(result,
  assumptions)` converts `result.metrics` into the "Move N SKUs, X%
  walking reduction, Y labor-hours to relocate, ~Z day payback" narrative
  shown at the top of the results step. The only new inputs are physical/
  cost assumptions (`DEFAULT_TRADEOFF_ASSUMPTIONS`: seconds per distance
  unit, labor cost/hour, hours per relocation, period label) — exposed to
  the user as adjustable via a "Adjust assumptions" disclosure, not hidden
  constants, since the model's distance units aren't real-world units on
  their own. When no `currentLocation` data was uploaded (`skusMoved` is
  null), the report degrades to an "initial plan" framing and omits
  relocation/payback rather than fabricating a move count. **Explicitly
  out of scope** still: a true time-based digital twin (picker-agent/
  forklift/congestion discrete-event simulation) — see "Roadmap" below.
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
7. Restructured the app around an account menu + a persistent left
   sidebar (Getting started / Simulator / Admin tabs, default landing
   page is Getting started), added an owner banner, and added a
   "Contact owner" form that emails the owner via a Supabase Edge
   Function + Resend.
8. Added a live 2D warehouse layout preview and a realistic SVG building
   floor plan (dock doors with trailers, animated conveyor, aisle labels,
   click-to-inspect bins) shown on both the layout step and the
   before/after results comparison; added CSV/XLSX upload support with
   automatic column detection and transaction-level aggregation, and a
   demand-concentration (ABC/Pareto) chart.
9. Replaced the single-factor velocity model with a multi-objective
   weighted optimization engine (`optimizationEngine.js`) — see
   "Optimization model" above. Added an "Optimization settings" wizard
   step, new optional inputs (weight, volume, pick frequency, category,
   current location, historical orders, location capacity/zone), and an
   active-factors summary on the results page.
10. Added real multi-KPI reporting (labor time, replenishment effort,
    congestion index, space utilization, SKUs moved — see "Optimization
    model" above) and a side-by-side preset comparison table so all four
    presets' results are visible at once, not just whichever is selected.
11. Added what-if scenario testing (demand change + zone dedication — see
    "Optimization model" above) so a planner can test a hypothesis against
    the current layout/settings and compare it to their current result
    without losing it.
12. Added the explainable trade-off report (see "Optimization model"
    above) — the "Move N SKUs, X% walking reduction, Y labor-hours to
    relocate, ~Z day payback" narrative, with adjustable cost/time
    assumptions.

## Roadmap — what's next
Per the phased approach agreed when the multi-objective engine was built,
the last item deliberately not started yet:
1. **True time-based digital twin** — picker-agent routes, congestion as
   a discrete-event simulation (not the current static peak/average
   proxy), forklift replenishment runs, shift scheduling. A separate,
   larger engineering project — likely needs its own architecture
   discussion (e.g. whether it stays client-side or needs a backend) before
   starting, not just an incremental addition to `optimizationEngine.js`.

## Known gaps vs. the eventual production version
- `storage.js` is localStorage-only — the run-history *sidebar* stays
  per-browser (this is separate from the cross-user `usage_events`
  tracking, which already works across users/devices).
- The optimization engine is a real multi-objective *greedy heuristic*
  (see "Optimization model" above), not a true LP/OR-Tools/MILP solver —
  fine for demonstrating the concept and for the SKU counts tested so far
  (verified fast even at Enterprise scale, ~90ms for 18k SKUs), but a real
  global-optimum solver for production use would still belong on a
  backend, not in the browser.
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
