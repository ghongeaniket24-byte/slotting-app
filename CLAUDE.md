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
- Auth + DB: Supabase (`@supabase/supabase-js`)
- Analytics: `@vercel/analytics`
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
  App.jsx           — main app: tier picker, data input (default/CSV upload),
                      warehouse layout (template/builder/upload), simulation,
                      results chart, run-history sidebar
  storage.js         — persistence abstraction; currently localStorage,
                      intended to be swapped for real backend calls later
  supabaseClient.js   — Supabase client init, reads from env vars
  useAuth.js          — React hook exposing Supabase auth session/user
  Login.jsx           — LoginBar component: email magic-link sign in/out
  main.jsx            — React 18 entry point (createRoot, renders <App />)
```

## Architecture notes (App.jsx internals)
Almost all logic lives in `App.jsx`'s single `SlottingOptimizer` component,
driven by a `step` state machine (`STEPS = ["Company profile", "Demand data",
"Warehouse layout", "Run & results"]`). Key pieces worth knowing before
editing:

- **`TIERS`** — the SMB / Mid-Market / Enterprise presets (SKU count,
  orders/day, aisle/bin/dock geometry, and the "method" label shown to the
  user). Adding a tier or changing sizing means editing this object.
- **Synthetic data generators** — `generateSkus` (Zipf-skewed demand) and
  `generateWarehouse` (distance-from-dock model), used whenever the user
  hasn't uploaded their own CSV.
- **CSV ingestion** — `parseUploadedSkus` / `parseUploadedLayout` via
  papaparse, with loose column-name matching (e.g. `sku`/`product_id`/
  `item_id` all accepted as the id column).
- **Optimization core** — `runOptimization`: baseline = shuffled/arbitrary
  bin assignment, optimized = velocity-sorted SKUs matched to
  distance-sorted locations. Cost = `Σ(velocity × distance)`, lower is
  better. Note: despite the tier `note` text describing more elaborate
  methods (affinity clustering, LP-style weighting) for Mid-Market/
  Enterprise, the actual code path is the same velocity-sort for all three
  tiers — the fancier methods described in the UI aren't implemented yet.
- **`storage.js`** — deliberate abstraction (`storage.get`/`storage.set`)
  currently wrapping `localStorage`; `App.jsx` only ever calls these two
  methods so swapping in real backend calls later shouldn't require
  touching `App.jsx`.

## Environment variables (set in Vercel project settings AND local .env.local)
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
(Values are already configured in Vercel — under the PROJECT's own
Environment Variables, not the Team/Shared ones, which caused a bug earlier
when they were only set at the Shared level and not linked to this project.)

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
5. Set up Supabase project (auth + Postgres DB).
6. Added email magic-link login via Supabase Auth (LoginBar component,
   useAuth hook) — working in both localhost and production.

## Known gaps vs. the eventual production version
- `storage.js` is localStorage-only — data stays on one browser, not shared
  across users or devices. `App.jsx` doesn't need to change when this is
  swapped for real backend calls.
- No admin/role distinction yet — every signed-in user has the same access
  (this is exactly what the roadmap below addresses).
- The Enterprise-tier optimization still runs client-side with the same
  simplified heuristic as the other tiers; a true LP/OR-Tools solver for
  large SKU counts belongs on a backend, not in the browser.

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

## Owner's working style / preferences
- Prefers Claude to make code edits directly / do the work, rather than
  hand-editing files themselves.
- New to git and the terminal generally — explain what commands do, don't
  assume familiarity, confirm before anything destructive or hard-to-undo.
- Wants a workflow where they can keep shipping incremental features and
  redeploy each time, with the ability to roll back easily (currently
  relying on Vercel's per-deployment rollback/promote feature, plus git
  history).

## Roadmap — what's next (this is the actual reason for switching to Claude Code)
Building an admin page, restricted to specific people, with usage analytics
and self-service admin management:

1. Create an `admin_emails` table in Supabase (list of emails with admin access)
2. Track page views / simulation runs into Supabase (replacing/supplementing
   the current localStorage-based history) so there's a real cross-user
   record to report on
3. Build a `/admin` route/page that:
   - Is only visible/accessible to signed-in users whose email is in
     `admin_emails`
   - Shows page view counts, unique user counts, total run counts, and
     other usage analytics
   - Lets an existing admin add/remove other admins by email (self-service
     management of the `admin_emails` table)
4. Wire in Row Level Security (RLS) policies in Supabase so this is
   actually enforced server-side, not just hidden in the UI (important —
   a client-side-only check would not be a real security boundary)
5. Test thoroughly, then deploy

## Deployment reminder
Push to `main` on GitHub → Vercel auto-builds and deploys → check the
Deployments tab in Vercel to confirm it went to Production, and to roll
back instantly if something breaks.
