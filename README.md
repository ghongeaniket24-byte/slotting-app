# Slotting Optimizer

**A warehouse slotting simulator that shows, in feet and labor-hours, what demand-driven slotting is worth.** Pick an operation size, run the simulation, and compare generic putaway against an optimized plan — fast movers in the golden zone near the dock, heavy items low, same-category SKUs clustered together. The result is a concrete travel-distance and pick-time reduction, a payback estimate, and a downloadable assignment plan you can hand to a warehouse team.

**Live demo: https://slotting-app-cyan.vercel.app**

![Slotting Optimizer — Getting Started view](docs/screenshot.png)

## What it does

- **Realistic warehouse model, not a toy grid.** Each tier is a standard fulfillment-center layout: numbered aisles, bays, and 4 racking levels (L1 floor, L2–L3 golden zone at ergonomic height, L4 top), dock doors on the front wall, 8 ft bays, a 12 ft pick aisle, and travel distance measured in feet. Addresses look like `Aisle 03, Bay 12, Level 2`.
- **Realistic SKU catalog.** A catalog of 50+ plausible e-commerce product types — electronics, apparel, home goods, health, sports, toys, grocery, office, pet, auto — each with real dimensions (L×W×H), weight, pick-face stock volume, and an ABC velocity class. Fast movers are real products (earbuds, charging cables, coffee beans), not `SKU-00001`.
- **Realistic demand.** Picks per day follow a Zipf distribution (the same skew seen in public retail datasets such as Instacart Market Basket, M5 / Walmart, and UCI Online Retail): the fastest 20% of SKUs drive roughly three-quarters of picks. Total volume is tied to the tier's orders per day (2.5 lines per order, a typical e-commerce figure).
- **Real slotting rules, enforced by the optimizer.** Golden zone (fast movers at ergonomic height, L2–L3), velocity-based placement (busiest SKUs closest to the dock), heavy items low (per-level weight caps — a 35 lb TV can never go to the top level), bulky items low (per-level volume caps), family grouping (same-category SKUs pull toward the same aisle), and pick-path efficiency (travel distance in feet, round-trip walking at ~2.7 ft/s).
- **Credible results.** The improvement is reported as travel-distance and pick-time reduction, labor-hours and dollars saved per day, one-time relocation effort, and payback — all computed from the inputs, not invented. Compare four optimization presets side by side (Simple, Balanced, Space-First, Stability-First) and test what-if scenarios (demand change, layout change, dock change, order-profile change) against the same layout.
- **Bring your own data.** Upload your own order data (CSV/XLSX — SKU, quantity, pick frequency, weight, volume, category, current location) and your own layout (location id, aisle, bay, level, distance from dock, max weight, capacity, zone), and the same engine runs on real data. A digital-twin tab simulates a full shift against your last slotting plan.
- **Usage tracking + admin.** Page views, simulation runs, and clicks are logged to Supabase (`usage_events`); an admin page shows totals. Sign in with an email magic link.

## About the data

The built-in catalog and layout are a **realistic model based on standard fulfillment-center layouts** — real product types with plausible dimensions and weights, standard racking geometry (8 ft bays, 12 ft aisles, 12 ft rack height), and a Zipf demand shape matching public retail datasets. **They are not real data from any company, and no proprietary or internal data is used.** The numbers in the app (dimensions, weights, aisle widths, walking pace, labor rate) are documented assumptions in `src/warehouseData.js` and `src/optimizationEngine.js`; change them there if your operation differs. Upload your own files to run it on real data.

## How to run locally

```bash
npm install
npm run dev
```

Opens at `http://localhost:5173`.

You will need a Supabase project for auth and usage tracking. Copy the project URL and anon key into a `.env` file (see `src/supabaseClient.js`); without them the app still runs locally, but sign-in and tracking are disabled.

## Tech stack

- **Frontend:** React 18 + Vite, Recharts (Pareto / charts), lucide-react (icons), Papa Parse + SheetJS (CSV/XLSX upload)
- **Backend / data:** Supabase (Postgres + Auth) — `usage_events` table for page views, simulation runs, and clicks; email magic-link sign-in; Row-Level Security (only admins can read usage data)
- **Hosting:** Vercel, auto-deploys from `main`
- **Simulation:** client-side multi-objective weighted assignment engine (`src/optimizationEngine.js`) with a discrete-event digital twin (`simulation-server/`)

## Project layout

```
src/
  App.jsx              — app shell, sidebar, auth gating, admin route
  Simulator.jsx        — the simulator: tiers, data/layout input, run, results
  warehouseData.js     — realistic catalog + layout model (products, racking,
                         dock doors, travel in feet, ABC classes)
  optimizationEngine.js— multi-objective weighted assignment, trade-off report,
                         affinity, scenarios, seeded RNG
  DigitalTwin.jsx      — shift simulation against the last slotting plan
  GettingStarted.jsx   — intro / how-it-works page
  ModelDocumentation.jsx — in-app model documentation
  AdminPage.jsx / AdminPanel.jsx — usage stats (admins only)
  analyticsClient.js   — best-effort usage/click logging (never throws)
  storage.js           — persistence (localStorage + Supabase usage_events)
  supabaseClient.js    — Supabase client init, reads from env vars
  useAuth.js / useIsAdmin.js — auth session + admin-role hooks
  Login.jsx / AccountMenu.jsx / Sidebar.jsx / Owners.jsx — UI pieces
simulation-server/     — discrete-event engine behind the Digital Twin
```

## Deploying, and keeping the ability to update + roll back

This is a plain static Vite build, so any static host works. **Vercel** or
**Netlify** are the easiest fits because they give you versioning and
rollback for free through git — you don't need to build that yourself.

### One-time setup

1. Push this folder to a GitHub repo:
   ```bash
   git add -A
   git commit -m "Initial version"
   gh repo create slotting-optimizer --private --source=. --push
   # or manually: create a repo on github.com, then
   # git remote add origin <your-repo-url>
   # git push -u origin main
   ```
2. Go to [vercel.com](https://vercel.com), sign in with GitHub, click **Add
   New Project**, select this repo. It auto-detects Vite — just click
   Deploy. (Netlify's "Add new site → Import from Git" works the same way.)
   Set the Supabase URL + anon key as environment variables on the project.

You'll get a live URL immediately (e.g. `slotting-optimizer.vercel.app`).

### Every time you want to update the app

```bash
git add -A
git commit -m "describe what changed"
git push
```

That's it — Vercel automatically builds and deploys the new version within
about a minute. No manual redeploy step.

### Going back to an old version

**A. Instant rollback in Vercel's dashboard (no git needed in the moment)**
Every push creates a new deployment, and Vercel keeps *all* previous ones
live at their own permanent URL. In the Vercel dashboard → your project →
**Deployments**, you'll see the full history. Click any older one → **Promote
to Production** and your live URL instantly serves that version again. This
takes seconds and doesn't touch your git history.

**B. Reverting the actual code (if you want the rollback to be permanent
going forward)**
```bash
git log --oneline          # find the commit you want to go back to
git revert <bad-commit>    # creates a new commit that undoes it, keeps history
# or, harder reset:
git reset --hard <good-commit>
git push --force
```
`git revert` is usually the safer option since it doesn't rewrite history.

### Recommended habit going forward

- Commit each meaningful change separately with a clear message
  (`git commit -m "add LP solver for enterprise tier"`), rather than one big
  commit — makes it much easier to find the exact point to roll back to.
- Optionally tag releases you're happy with:
  ```bash
  git tag v1.0
  git push --tags
  ```
  so you can always get back to a known-good state with `git checkout v1.0`.
- For anything riskier (a big refactor, swapping the storage backend),
  branch first:
  ```bash
  git checkout -b experiment
  # ...make changes, push, Vercel gives this branch its own preview URL...
  ```
  Preview deployments let you test changes on a real URL before merging to
  `main` (which is what your production URL tracks).

## Known gaps vs. the eventual production version

- The Enterprise-tier optimization runs client-side with a weighted
  heuristic (with a candidate cap so it stays fast); a true LP/OR-Tools
  solver for large SKU counts belongs on a backend, not in the browser.
- Travel distance is a scalar distance-from-dock proxy, not true 2D
  pathing — the Digital Twin notes this explicitly.
- The built-in catalog is a realistic model, not a real assortment; for a
  production rollout, upload real order and layout data.
