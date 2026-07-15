# Slotting Optimization Simulator

Standalone version of the prototype — no Claude runtime required.

## Run it locally

```bash
npm install
npm run dev
```

Opens at `http://localhost:5173`.

## Project layout

```
src/
  App.jsx           — the whole app (tiers, data input, layout, simulation, results)
  storage.js        — persistence layer (currently localStorage; swap for a real
                      backend later without touching App.jsx)
  main.jsx          — React entry point
  supabaseClient.js — Supabase client init, reads from env vars
  useAuth.js         — React hook exposing Supabase auth session/user
  Login.jsx          — LoginBar component: email magic-link sign in/out
```

---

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

You'll get a live URL immediately (e.g. `slotting-optimizer.vercel.app`).

### Every time you want to update the app

```bash
# make your changes in src/App.jsx or elsewhere
git add -A
git commit -m "describe what changed"
git push
```

That's it — Vercel automatically builds and deploys the new version within
about a minute. No manual redeploy step.

### Going back to an old version

This is the part you specifically asked about — you get it two ways:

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

---

## Known gaps vs. the eventual production version

- `storage.js` currently uses `localStorage` — data stays on one browser,
  not shared across users or devices. Swap this file for real API calls to
  a backend + database when you're ready for real multi-user usage
  tracking; nothing in `App.jsx` needs to change.
- Email magic-link auth (Supabase) is in place, but there's no admin/role
  distinction yet — every signed-in user has the same access.
- The Enterprise-tier optimization still runs client-side with a simplified
  heuristic; a true LP/OR-Tools solver for large SKU counts belongs on a
  backend, not in the browser.
