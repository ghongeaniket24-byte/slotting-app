// Full end-to-end documentation, embedded directly in the app (not just an
// external artifact) so it stays one click away for anyone using the tool.
// This is a snapshot of the codebase at the time it was written, not a
// live-generated doc -- if the app changes materially, this page should be
// updated alongside it, the same way CLAUDE.md is kept current for every
// phase of work.

const TOC = [
  { id: "what-it-is", label: "What this app is" },
  { id: "who-its-for", label: "Who it's for" },
  { id: "page-tour", label: "Tour of every page" },
  { id: "how-it-was-built", label: "How it was built" },
  { id: "roadmap", label: "What's not done yet" },
  { id: "stack", label: "Stack & repo layout" },
  { id: "frontend-arch", label: "Frontend architecture" },
  { id: "optimization-engine", label: "Optimization engine" },
  { id: "data-ingestion", label: "CSV/XLSX ingestion" },
  { id: "digital-twin-tech", label: "Digital twin engine" },
  { id: "data-model", label: "Data model" },
  { id: "auth-security", label: "Auth & admin security" },
  { id: "analytics-storage", label: "Analytics & storage" },
  { id: "contact-form", label: "Contact form" },
  { id: "deployment", label: "Deployment & infra" },
  { id: "validation", label: "Empirical validation" },
  { id: "known-gaps", label: "Known gaps" },
  { id: "gotchas", label: "Gotchas reference" },
  { id: "history", label: "Development history" },
  { id: "academic", label: "Academic outputs" },
  { id: "glossary", label: "Glossary" },
];

function Section({ id, title, children }) {
  return (
    <div className="doc-section" id={id}>
      <div className="field-label">{title}</div>
      {children}
    </div>
  );
}

function DocTable({ headers, rows, numCols = [] }) {
  return (
    <div className="table-wrap">
      <table className="assign-table">
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} className={numCols.includes(h) ? "num" : ""}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) => (
                <td key={j} className={numCols.includes(headers[j]) ? "num" : ""} style={{ whiteSpace: "normal" }}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const WEIGHT_MEANING_ROWS = [
  ["distance", "Raw travel distance — the classic velocity-vs-distance objective"],
  ["laborTime", "Pick frequency × distance × a handling penalty for heavier items"],
  ["congestion", "Avoids piling high-traffic SKUs into the same aisle at once"],
  ["replenishment", "Keeps frequently-restocked SKUs close, minimizing forklift travel"],
  ["spaceFit", "Prefers locations whose capacity closely matches the SKU's volume"],
  ["slotStability", "Penalizes moving a SKU far from where it currently sits"],
];

const PRESET_ROWS = [
  ["Simple", "1", "0", "0", "0", "0", "0"],
  ["Balanced", "1", "1", "0.5", "0.5", "0.5", "0.5"],
  ["Labor-focused", "0.5", "1", "0.5", "1", "0.2", "0.2"],
  ["Stability-focused", "0.5", "0.3", "0.2", "0.2", "0.2", "1"],
];

const METRIC_ROWS = [
  ["travelCost", "Σ (velocity × distance) across all assignments"],
  ["laborTime", "Σ (pickFrequency × distance × handlingFactor)"],
  ["replenishmentEffort", "Σ (pickFrequency × distance)"],
  ["congestionIndex", "Peak per-aisle velocity load ÷ average per-aisle velocity load (1.0× = perfectly even)"],
  ["spaceUtilizationPct", "Average (volume ÷ capacity) across locations with a declared capacity — null, not 0%, if none do"],
];

const ASSUMPTION_ROWS = [
  ["secondsPerDistanceUnit", "1", "Walking-speed proxy converting distance units to seconds"],
  ["laborCostPerHour", "$25", "Fully-loaded labor rate"],
  ["hoursPerRelocation", "0.25", "Pull + move + re-slot + record, per SKU physically relocated"],
  ["periodLabel", '"day"', "Just relabels the output — no unit math depends on it"],
];

const SYNONYM_ROWS = [
  ["SKU ID", "sku, productid, itemid, product, id, stockcode, skuid, upc, asin"],
  ["Velocity", "ordercount, orders, frequency, velocity, qty, count, quantity, units, unitssold, salesqty"],
  ["Pick frequency", "pickfrequency, picks, orderlines, linecount, pickcount, timesordered"],
  ["Weight", "weight, wt, unitweight, grossweight"],
  ["Volume", "volume, cube, cubicvolume, cuft, cubicfeet, unitvolume"],
  ["Category", "category, class, producttype, hazmatclass, storageclass, productcategory"],
  ["Current location", "currentlocation, currentbin, homelocation, existinglocation, currentslot, homebin"],
  ["Order ID (historical orders)", "orderid, order, invoice, invoiceno, transactionid"],
];

const DIGITAL_TWIN_OUTPUT_ROWS = [
  ["ordersCompleted / ordersBacklogged", "Fulfilled before shift end vs. never assigned a picker"],
  ["avgOrderCycleTimeMinutes", "Average arrival-to-last-pick time, completed orders only"],
  ["pickerUtilizationPct / forkliftUtilizationPct", "% of shift time actively busy vs. idle"],
  ["congestionIndex", "Shift-aggregate peak ÷ average aisle load"],
  ["replenishmentTripCount", "Completed forklift restocking runs"],
  ["hourlyBreakdown", "Array of per-hour buckets — all of the above, broken out hourly"],
  ["eventLog", "Capped at 500 entries — structured for a future animated-playback feature"],
];

const SKU_FIELD_ROWS = [
  ["id", "Required", "Identity"],
  ["velocity", "Required", "Drives the distance term, the demand-concentration chart, and the synthetic Zipf generator"],
  ["pickFrequency", "Optional", "Drives labor/replenishment terms; falls back to velocity if absent"],
  ["weight", "Optional", "Hard eligibility filter against a location's maxWeight; also feeds handlingFactor"],
  ["volume", "Optional", "Hard filter against a location's capacity; feeds spaceFit"],
  ["category", "Optional", "Hard filter against a location's zone"],
  ["currentLocation", "Optional", "Feeds slotStability and the \"SKUs moved\" KPI"],
];

const LOCATION_FIELD_ROWS = [
  ["id, aisle, bin", "Required", "Identity + congestion grouping (by aisle)"],
  ["distance", "Required", "The core travel proxy used everywhere"],
  ["maxWeight", "Optional", "Hard eligibility constraint"],
  ["capacity", "Optional", "Hard eligibility constraint + enables space-utilization reporting"],
  ["zone", "Optional", "Hard eligibility constraint against SKU category"],
];

const RLS_ROWS = [
  ["admin_emails", "SELECT / INSERT / DELETE", "authenticated", "is_admin(jwt email)"],
  ["usage_events", "INSERT", "anon + authenticated", "always allowed — this is how page views get logged pre-login"],
  ["usage_events", "SELECT", "authenticated", "is_admin(jwt email)"],
];

const ENV_VAR_ROWS = [
  ["VITE_SUPABASE_URL", "Vercel + .env.local", "Supabase project URL"],
  ["VITE_SUPABASE_ANON_KEY", "Vercel + .env.local", "Supabase anon (public) key"],
  ["VITE_SIMULATION_API_URL", "Vercel + .env.local", "Digital-twin backend base URL; defaults to localhost:8787 if unset"],
  ["Auth SMTP settings", "Supabase Dashboard only", "Resend credentials for magic-link email"],
  ["RESEND_API_KEY", "Supabase Edge Function secret", "Used by contact-owner (project-level secret, shared across all functions)"],
];

const DATASET_SOURCE_ROWS = [
  [
    "UCI Online Retail II",
    <a href="https://archive.ics.uci.edu/dataset/502/online+retail+ii" target="_blank" rel="noreferrer">archive.ics.uci.edu</a>,
    "UK online gift retailer, real invoice-level transactions (2009–2011)",
    "No login",
  ],
  [
    "UCI Sales Transactions Weekly",
    <a href="https://archive.ics.uci.edu/dataset/396/sales+transactions+dataset+weekly" target="_blank" rel="noreferrer">archive.ics.uci.edu</a>,
    "811 products, 52 weeks of unit sales",
    "No login",
  ],
  [
    "Groceries basket dataset",
    <a href="https://github.com/stedy/Machine-Learning-with-R-datasets/blob/master/groceries.csv" target="_blank" rel="noreferrer">github.com/stedy</a>,
    "9,835 real grocery-store transactions, 169 items",
    "No login",
  ],
  [
    "Sample Superstore",
    <a href="https://github.com/PacktPublishing/Learning-Tableau-10/blob/master/Chapter%2001/Superstore.csv" target="_blank" rel="noreferrer">github.com/PacktPublishing</a>,
    "Tableau's well-known US retail order-line sample data",
    "No login",
  ],
  [
    "Instacart Market Basket Analysis",
    <a href="https://www.kaggle.com/competitions/instacart-market-basket-analysis/data" target="_blank" rel="noreferrer">kaggle.com</a>,
    "3.2M real grocery-delivery orders, 49,685 products",
    "Kaggle login",
  ],
  [
    "Olist Brazilian E-Commerce",
    <a href="https://www.kaggle.com/datasets/olistbr/brazilian-ecommerce" target="_blank" rel="noreferrer">kaggle.com</a>,
    "Real Brazilian marketplace orders, incl. product weight/dimensions",
    "Kaggle login",
  ],
  [
    "M5 Forecasting — Accuracy (Walmart)",
    <a href="https://www.kaggle.com/competitions/m5-forecasting-accuracy/data" target="_blank" rel="noreferrer">kaggle.com</a>,
    "5.4 years of daily unit sales, 3,049 items × 10 stores",
    "Kaggle login",
  ],
];

const VALIDATION_ROWS = [
  ["UCI Online Retail II", "4,985", "1,044,420", "23.5%", "1.58×→8.27×"],
  ["UCI Sales Transactions Weekly", "811", "—", "27.6%", "1.18×→1.57×"],
  ["Groceries basket dataset", "169", "43,367", "28.1%", "1.19×→2.53×"],
  ["Sample Superstore", "1,263", "9,426", "0.1%", "1.04×→1.04×"],
  ["Instacart Market Basket", "49,685", "1,384,617", "29.0%", "1.97×→9.92×"],
  ["Olist Brazilian E-Commerce", "32,951", "112,650", "35.6%", "1.64×→2.46×"],
  ["M5 Forecasting (Walmart)", "3,049", "—", "41.9%", "1.80×→1.92×"],
];

const GOTCHA_ROWS = [
  ["PowerShell blocks npm scripts", "Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned"],
  ["Env vars not picked up", ".env.local must sit in the project root and Vite only reads it at dev-server startup — restart required after any change"],
  ["Vercel build missing an env var", "Set at the project's own Settings level, not Team/Shared — and redeploy, since it's baked in at build time"],
  ["Magic link sends to the wrong URL", "Needs explicit emailRedirectTo plus that origin added to Supabase's Redirect URLs allow-list"],
  ["429 on /auth/v1/otp", "Supabase's built-in email sender has a very low hourly cap — fixed with custom SMTP (Resend)"],
  ["Edge Function URL doesn't match its display name", "The function's slug is fixed at creation and can't be renamed later — only fix is delete and recreate with the right name typed upfront"],
  ["Edge Function 401s a legacy anon key", "The Dashboard's default scaffold expects the newer key format; this project still uses legacy-format keys"],
  ["Contact form fails with a CORS-flavored error", "\"Enforce JWT Verification\" must be off for a public-facing function, or the gateway rejects the request (including the preflight) before the code runs"],
  ["White strip below short page content", "min-height: 100% doesn't reliably fill the viewport unless html/body also have explicit height — fixed with min-height: 100vh"],
  ["Render deploy: \"Root directory does not exist\"", "The subdirectory must actually be pushed to the branch Render is watching, not just committed locally"],
  ["Digital-twin changes don't show up locally", "Kill and restart any already-running backend process on port 8787 after rebuilding — the browser will otherwise silently hit the stale build"],
];

const GLOSSARY_ROWS = [
  ["SKU", "Stock-keeping unit — one distinct product"],
  ["Slotting", "Deciding which warehouse location each SKU is stored in"],
  ["Velocity", "How often a SKU sells/is ordered — the primary driver of where it should sit"],
  ["Generic putaway", "Arbitrary/random bin assignment — the \"do nothing\" baseline this app compares against"],
  ["Congestion index", "Peak concurrent aisle activity ÷ average — 1.0× is perfectly even, higher means bottlenecked in a few aisles"],
  ["Turn-affinity", "How often two SKUs are ordered together — used to cluster them physically close"],
  ["RLS (Row Level Security)", "Postgres feature enforcing who can read/write which rows, at the database level — the actual admin security boundary here, not just a UI check"],
  ["Discrete-event simulation (DES)", "A simulation that jumps directly from one meaningful event to the next rather than stepping through time in fixed small increments"],
  ["Zipf distribution", "A skewed statistical pattern (a small share of items account for most of the volume) commonly observed in real retail demand"],
  ["Rearrangement inequality", "The theorem guaranteeing that pairing the largest values of one sequence with the smallest of another minimizes their weighted sum — why velocity-sorted-vs-distance-sorted pairing is provably optimal in the single-objective case"],
];

const HISTORY_ITEMS = [
  "Initial commit",
  "Add Vercel analytics",
  "Add login and analytics",
  "Update README to reflect current auth setup",
  "Add admin dashboard, account menu, and contact form",
  "Replace page dropdown with persistent sidebar navigation",
  "Auto-detect CSV columns and aggregate transaction-level uploads",
  "Accept .xlsx/.xls uploads for demand data and warehouse layout",
  "Auto-select tier on upload, add layout preview and assignment visuals",
  "Add demand concentration (ABC/Pareto) chart",
  "Add realistic building floor plan alongside the abstract grid",
  "Make the floor plan more realistic and interactive",
  "Add sort/pack zone with loop sorter, manual sort, and staffed workers",
  "Revert “Add sort/pack zone with loop sorter, manual sort, and staffed workers” — owner review caught this as over-elaborate",
  "Add multi-objective weighted optimization engine",
  "Add multi-KPI reporting and side-by-side preset comparison",
  "Add what-if scenarios and explainable trade-off report",
  "Add digital twin: discrete-event shift simulation backend",
  "Add hourly breakdown and methodology panel to digital twin",
  "Fix baseline/optimized comparing different SKU subsets in weightedOptimization — the bug described above",
  "Add Owners page with photos and contact info",
  "Add Model Documentation page",
];

export default function ModelDocumentation() {
  return (
    <div>
      <div className="panel">
        <div className="field-label">The Slotting Optimizer, end to end</div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.65, maxWidth: 720 }}>
          Every system in this app, in two parts: a plain-English walkthrough of what it does and how
          it was built, followed by a full technical reference — exact formulas, schema, file layout,
          and the real bug real-world testing caught. This is a snapshot as of when it was written, not
          a live-generated doc — if the app changes materially, treat this page as due for a refresh.
        </p>
        <div className="doc-toc">
          {TOC.map((t) => (
            <a key={t.id} href={`#${t.id}`}>{t.label}</a>
          ))}
        </div>
      </div>

      <div className="panel">
        <Section id="what-it-is" title="Part I · What this app is">
          <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.65 }}>
            Warehouses lose real money to a boring problem: where you put things determines how far
            someone has to walk to get them. A worker fetching your best-selling product from the back
            corner of the building, every single order, all day, is waste that compounds — and most
            small and mid-sized operations have no tool to fix it. Big companies buy expensive warehouse
            management software with "slotting" built in; everyone else uses whatever arrangement they
            started with and never revisits it.
          </p>
          <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.65 }}>
            This app is a free, browser-based tool that does that job: it takes a list of products
            (with how often each one sells) and a warehouse layout (with how far each storage spot is
            from the loading dock), and works out which product should go where to minimize total
            walking. It shows the before-and-after side by side — a random "generic putaway" arrangement
            versus the optimized one — with real numbers on how much travel, labor time, and congestion
            improve.
          </p>
          <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.65 }}>
            Beyond the basic version, it also supports uploading your own real data, weighing multiple
            competing priorities at once (not just distance — labor time, congestion, replenishment
            ease, how disruptive a plan is to actually execute), testing hypothetical what-if scenarios,
            and — the most advanced piece — running an actual minute-by-minute simulation of a shift to
            see how a proposed plan behaves once time and randomness enter the picture, not just a
            single snapshot number.
          </p>
        </Section>

        <Section id="who-its-for" title="Who it's for">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Three "operation sizes," each pre-loaded with realistic sample data so a visitor can try it
            instantly without uploading anything. Picking a tier changes the sample data size, the
            warehouse dimensions, and (for Mid-Market/Enterprise) unlocks the more advanced parts of the
            model.
          </p>
          <div className="stat-row">
            <div className="stat-box"><div className="label">SMB</div><div className="value" style={{ fontSize: 16 }}>250 SKUs · 6 aisles</div></div>
            <div className="stat-box"><div className="label">Mid-Market</div><div className="value" style={{ fontSize: 16 }}>2,500 SKUs · 18 aisles</div></div>
            <div className="stat-box"><div className="label">Enterprise</div><div className="value" style={{ fontSize: 16 }}>18,000 SKUs · 48 aisles</div></div>
          </div>
        </Section>

        <Section id="page-tour" title="A tour of every page">
          <h3>Getting Started</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            A static explainer: what the tool compares, the cost formula in plain terms, and a card for
            each operation size. No login needed.
          </p>
          <h3>Simulator</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>A five-step wizard:</p>
          <ol style={{ color: "var(--text-dim)", fontSize: 13, paddingLeft: 20 }}>
            <li><strong style={{ color: "var(--text)" }}>Company profile</strong> — pick SMB, Mid-Market, or Enterprise.</li>
            <li><strong style={{ color: "var(--text)" }}>Demand data</strong> — sample data, or upload your own CSV/Excel; column names are recognized automatically, and a chart shows how concentrated demand is.</li>
            <li><strong style={{ color: "var(--text)" }}>Warehouse layout</strong> — a ready-made template, a builder, or your own upload, with a live 2D preview and floor plan.</li>
            <li><strong style={{ color: "var(--text)" }}>Optimization settings</strong> — choose how the model weighs competing priorities, and optionally upload historical orders.</li>
            <li><strong style={{ color: "var(--text)" }}>Run &amp; results</strong> — headline KPIs, a preset comparison table, a plain-English trade-off narrative, before/after heatmaps, a downloadable assignment table, and a demand-concentration chart.</li>
          </ol>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            The results step also has a <strong style={{ color: "var(--text)" }}>what-if</strong> section
            and a run-history sidebar (your last 25 runs, this browser only).
          </p>
          <h3>Digital Twin</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Simulates a real shift against your last computed plan — orders arriving, pickers walking
            and picking, forklifts responding to low stock — and reports orders completed/backlogged,
            cycle time, utilization, a genuinely time-measured congestion number (shown next to the
            Simulator's quick-estimate version), and an hour-by-hour breakdown.
          </p>
          <h3>Owners</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>Photo, name, title, company, and location for each owner.</p>
          <h3>Admin <span className="pill" style={{ display: "inline-block" }}>restricted</span></h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Visible only to admins. Usage analytics across every visitor, and self-service admin
            add/remove — enforced on the server, not just hidden in the menu (see Auth &amp; Admin
            Security below).
          </p>
        </Section>

        <Section id="how-it-was-built" title="How it was built">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Started as a single-file prototype validated against a real public grocery-transaction
            dataset and synthetic data shaped like real demand, then converted into this standalone app
            and built out in phases — each shipped and verified before the next began:
          </p>
          <div className="doc-timeline">
            <div className="doc-timeline-item"><div className="t-title">Core simulator</div><div className="t-desc">Single-factor velocity-vs-distance model, tier picker, results comparison.</div></div>
            <div className="doc-timeline-item"><div className="t-title">Auth &amp; admin</div><div className="t-desc">Magic-link sign-in, usage-tracking database, server-enforced admin dashboard.</div></div>
            <div className="doc-timeline-item"><div className="t-title">Navigation rebuild</div><div className="t-desc">Sidebar nav + a realistic floor-plan visual (an over-elaborate sorter/conveyor version was tried, then explicitly reverted after review).</div></div>
            <div className="doc-timeline-item"><div className="t-title">Multi-objective engine</div><div className="t-desc">Configurable weighted optimizer across six objectives, plus real CSV/Excel upload with automatic column detection.</div></div>
            <div className="doc-timeline-item"><div className="t-title">Multi-KPI reporting</div><div className="t-desc">Labor time, congestion, replenishment, space utilization, and a side-by-side preset comparison.</div></div>
            <div className="doc-timeline-item"><div className="t-title">What-if &amp; explainability</div><div className="t-desc">Hypothetical scenario testing, plus the plain-English trade-off narrative.</div></div>
            <div className="doc-timeline-item"><div className="t-title">Academic paper</div><div className="t-desc">A 2-page methodology paper with real literature citations.</div></div>
            <div className="doc-timeline-item"><div className="t-title">Digital twin</div><div className="t-desc">A genuine discrete-event, minute-by-minute shift simulation as its own backend service.</div></div>
            <div className="doc-timeline-item"><div className="t-title">Real-world validation</div><div className="t-desc">Ran the model against seven public datasets instead of only synthetic data — surfaced and fixed a real bug (see Optimization Engine below).</div></div>
            <div className="doc-timeline-item"><div className="t-title">WSC extended abstract</div><div className="t-desc">A separate submission for the Winter Simulation Conference, reframed around the digital twin.</div></div>
            <div className="doc-timeline-item"><div className="t-title">Owners &amp; this page</div><div className="t-desc">Added owner photos/contact info, and this documentation page.</div></div>
          </div>
        </Section>

        <Section id="roadmap" title="What's not done yet">
          <ul style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <li><strong style={{ color: "var(--text)" }}>Animated picker movement</strong> on the floor plan — the digital twin's event log already records what's needed, it just isn't rendered.</li>
            <li><strong style={{ color: "var(--text)" }}>A true optimal-solution solver</strong> — the engine is a fast, explainable heuristic, not a guaranteed-optimal one (see Optimization Engine).</li>
            <li><strong style={{ color: "var(--text)" }}>Cross-device run history</strong> — the "last 25 runs" list is per-browser only.</li>
            <li><strong style={{ color: "var(--text)" }}>Formal statistical validation of the digital twin</strong> — replicated runs with confidence intervals, warm-up-period analysis.</li>
            <li><strong style={{ color: "var(--text)" }}>Kaggle-hosted validation datasets</strong> were pulled in manually (no Kaggle login in the dev environment); a Dunnhumby grocery dataset is still pending manual registration.</li>
          </ul>
        </Section>
      </div>

      <div className="panel">
        <Section id="stack" title="Part II · Stack & repo layout">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>Two deployable services in one repo:</p>
          <ul style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <li><strong style={{ color: "var(--text)" }}>Frontend</strong> — Vite + React 18, plain JavaScript, deployed to Vercel (auto-deploys on push to <code style={{ fontFamily: "monospace" }}>main</code>).</li>
            <li><strong style={{ color: "var(--text)" }}>Digital-twin backend</strong> — standalone Node/TypeScript service (<code style={{ fontFamily: "monospace" }}>simulation-server/</code>), deployed to Render, also auto-deploying.</li>
          </ul>
          <h4>Key dependencies</h4>
          <DocTable
            headers={["Package", "Used for"]}
            rows={[
              ["@supabase/supabase-js", "Auth (magic-link) + Postgres client"],
              ["@vercel/analytics", "Visitor analytics (separate from custom usage_events tracking)"],
              ["recharts", "All charts — Pareto/demand-concentration, hourly breakdown"],
              ["papaparse", "CSV parsing (off the main thread via a Web Worker for large files)"],
              ["xlsx (SheetJS, cdn.sheetjs.com)", "Excel parsing — sourced from SheetJS's own CDN, not npm"],
              ["lucide-react", "Icons throughout"],
              ["express + cors", "The digital-twin backend's HTTP layer"],
            ]}
          />
          <h4>File layout</h4>
          <pre className="code-block">{`src/
  App.jsx             — shell: header, owner banner, contact modal, page router
  Sidebar.jsx          — left nav
  Simulator.jsx        — the tool itself (~1,470 lines)
  optimizationEngine.js — pure functions: the multi-objective assignment engine
  GettingStarted.jsx   — static landing page
  DigitalTwin.jsx       — shift-simulation page
  Owners.jsx            — owner photo/name/title cards
  ModelDocumentation.jsx — this page
  AccountMenu.jsx       — sign-in/out dropdown
  AdminPanel.jsx / AdminPage.jsx / useIsAdmin.js — admin dashboard + server-verified gate
  storage.js            — localStorage abstraction (run history, plan handoff)
  analyticsClient.js    — cross-user usage-event logging
  supabaseClient.js / useAuth.js / Login.jsx
  main.jsx              — entry point; pathname routing (/admin → AdminPage, else → App)
supabase/
  migrations/0001_admin_and_usage_events.sql — schema + RLS
  functions/contact-owner/index.ts            — contact-form Edge Function
simulation-server/       — separate Node/TypeScript service
  src/types.ts / engine.ts / server.ts
vercel.json               — SPA rewrite so /admin doesn't 404 on refresh`}</pre>
        </Section>

        <Section id="frontend-arch" title="Frontend architecture">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>App.jsx</code> is a shell, not the tool — it owns
            the shared design tokens, the <code style={{ fontFamily: "monospace" }}>page</code> state
            machine (<code style={{ fontFamily: "monospace" }}>getting-started | simulator |
            digital-twin | owners | model-docs | admin</code>), the contact modal, and the owner
            banner. <code style={{ fontFamily: "monospace" }}>isAdmin</code> is computed once here and
            gates both the Admin nav link and the embedded Admin page — the standalone
            <code style={{ fontFamily: "monospace" }}> /admin</code> route has its own independent copy
            of that gate, since it's reached through <code style={{ fontFamily: "monospace" }}>main.jsx</code>'s
            routing, not <code style={{ fontFamily: "monospace" }}>App.jsx</code> at all.
          </p>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Typography: <strong style={{ color: "var(--text)" }}>Oswald</strong> for display/brand text,
            <strong style={{ color: "var(--text)" }}> Inter</strong> for body copy,
            <strong style={{ color: "var(--text)" }}> IBM Plex Mono</strong> for anything numeric or
            code-like.
          </p>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>Simulator.jsx</code> owns <code style={{ fontFamily: "monospace" }}>TIERS</code>,
            the wizard steps, the synthetic data generators, and all CSV/XLSX ingestion — the
            optimization math itself is imported from <code style={{ fontFamily: "monospace" }}>optimizationEngine.js</code>,
            never duplicated. <code style={{ fontFamily: "monospace" }}>pickTierForSkuCount</code> auto-selects
            the smallest tier that fits an uploaded file's SKU count, so an upload never gets silently
            truncated.
          </p>
        </Section>

        <Section id="optimization-engine" title="The optimization engine">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Lives entirely in <code style={{ fontFamily: "monospace" }}>src/optimizationEngine.js</code> —
            pure functions, zero React/DOM dependency, independently testable and reusable.
          </p>
          <h3>Two code paths: legacy vs. weighted</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>runOptimization(skus, locations, {"{"}weights, affinity{"}"})</code> dispatches
            based on <code style={{ fontFamily: "monospace" }}>isDefaultScenario()</code>:
          </p>
          <ul style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <li><strong style={{ color: "var(--text)" }}>legacyOptimization</strong> runs when nothing beyond
              absolute defaults is configured (Simple preset, no optional fields, no historical-order
              data) — a verbatim copy of the original single-factor algorithm (sort SKUs by velocity
              desc, sort locations by distance asc, pair by rank), kept byte-identical for backward
              compatibility rather than trusting the general formula to reduce to the same thing.</li>
            <li><strong style={{ color: "var(--text)" }}>weightedOptimization</strong> runs the moment
              any non-Simple preset, optional field, or historical-order data is present — a greedy
              assignment: SKUs processed in descending (velocity + pickFrequency) priority, each taking
              whichever remaining <em>eligible</em> location minimizes a weighted cost. "Eligible" is a
              hard filter (weight capacity, volume/capacity fit, zone match), not part of the weighted
              score.</li>
          </ul>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            True global optimization of this problem class is NP-hard, so this greedy heuristic —
            bounded by roughly min(SKUs, locations)², fast even at 18,000 SKUs (~90ms) — is the standard
            practical approach for an interactive tool, not a shortcut standing in for a "real" solver.
          </p>

          <h3>The weighted cost formula</h3>
          <pre className="code-block">{`cost =
    weights.distance      × (velocity / maxVelocity) × (distance / maxDistance)
  + weights.laborTime      × (pickFrequency / maxPickFrequency) × (distance / maxDistance) × handlingFactor
  + weights.congestion     × (currentAisleLoad / totalVelocity)
  + weights.replenishment  × (pickFrequency / maxPickFrequency) × (distance / maxDistance)
  + weights.spaceFit       × max(0, (capacity - volume) / capacity)   // 0 if location has no capacity set
  + weights.slotStability  × (|distance - currentLocationDistance| / maxDistance)
  - 0.5 × affinityTerm                                                // co-purchase clustering, always on

handlingFactor = 1 + (weight / maxWeightAcrossAllSkus) × 0.5`}</pre>
          <DocTable headers={["Weight", "What it optimizes for"]} rows={WEIGHT_MEANING_ROWS} />
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>Four built-in presets set these six dials at once — <strong style={{ color: "var(--text)" }}>every preset runs on every "Run simulation" click</strong>, not just the selected one, so the results page can compare them side by side:</p>
          <DocTable
            headers={["Preset", "distance", "laborTime", "congestion", "replenishment", "spaceFit", "slotStability"]}
            numCols={["distance", "laborTime", "congestion", "replenishment", "spaceFit", "slotStability"]}
            rows={PRESET_ROWS}
          />

          <h3>Turn-affinity clustering</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            If historical order-line data is uploaded, <code style={{ fontFamily: "monospace" }}>computeAffinity()</code> counts
            how often every pair of SKUs appears together in the same order (capped at 200 items per
            order so one giant order can't hang the browser). The result feeds the
            <code style={{ fontFamily: "monospace" }}> -0.5 × affinityTerm</code> in the cost formula
            above — always on once historical data exists, not a user-facing slider.
          </p>

          <h3>Real KPIs, not just a single score</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}><code style={{ fontFamily: "monospace" }}>computeMetrics()</code> runs against both baseline and optimized assignments, independent of which code path produced them:</p>
          <DocTable headers={["Metric", "Formula"]} rows={METRIC_ROWS} />

          <h3>What-if scenarios</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>applyScenario(skus, locations, scenario)</code> transforms
            a copy of the inputs (never mutates) into two shapes: <code style={{ fontFamily: "monospace" }}>demandChange</code> (scales
            velocity/pickFrequency for all SKUs, a velocity percentile, or a category — "new customer
            onboarded" is modeled as aggregate growth, not fabricated new SKUs) or
            <code style={{ fontFamily: "monospace" }}> zoneDedication</code> (tags the last N aisles with
            a zone, reusing the same hard-constraint mechanism as real zone restrictions).
          </p>

          <h3>The explainable trade-off report</h3>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>computeTradeoffReport()</code> converts the raw
            metrics into the "Move N SKUs, X% walking reduction, ~Z day payback" narrative. None of the
            travel/labor numbers are fabricated; the only new inputs are physical/cost assumptions the
            model can't know on its own:
          </p>
          <DocTable headers={["Assumption", "Default", "Meaning"]} rows={ASSUMPTION_ROWS} />
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            These are adjustable via an "Adjust assumptions" disclosure, not baked in. When no
            <code style={{ fontFamily: "monospace" }}> currentLocation</code> data was uploaded, the
            report degrades to an "initial plan" framing and omits payback rather than inventing a move
            count.
          </p>

          <h3>The baseline-comparison bug — found by real-world testing</h3>
          <div className="callout-box">
            <div className="callout-label">Real defect, found and fixed this project</div>
            Whenever a dataset has more SKUs than warehouse locations — true at every single tier,
            including the built-in synthetic demo — the weighted engine's baseline ("generic putaway")
            loop originally iterated SKUs in raw upload order, while the optimized pass iterated them in
            priority order. Once locations ran out, the two ended up scoring two <em>different subsets</em> of
            SKUs: the baseline kept whichever SKUs happened to appear first in the file, the optimized
            pass kept the highest-velocity ones — not a fair comparison, and in one real case (UCI
            Online Retail II) it made the optimized plan <em>appear</em> to increase travel cost.
          </div>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            This stayed invisible while the app was only tested against its own synthetic generator,
            because that generator happens to emit SKUs already sorted by descending velocity — so
            "raw upload order" and "priority order" were coincidentally identical. It surfaced only
            once real, unsorted public datasets were run through the model (see Empirical Validation
            below). The fix: the baseline loop now iterates the same priority-sorted list the optimized
            pass uses, so both are always scored on an identical SKU subset — verified synthetically
            (a shuffled-order test reproduced the bug on demand) and re-confirmed against all seven
            real datasets before being committed and deployed.
          </p>
        </Section>

        <Section id="data-ingestion" title="CSV / XLSX ingestion">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Real-world exports are never pre-labeled to match this app's field names, so every upload
            runs through fuzzy column matching (<code style={{ fontFamily: "monospace" }}>findBestColumn</code>):
            normalize every header, try an exact synonym match first, then fall back to a substring
            match. This is how a column literally named <code style={{ fontFamily: "monospace" }}>StockCode</code> gets
            recognized as a SKU ID without renaming anything.
          </p>
          <DocTable headers={["Field", "Recognized synonyms"]} rows={SYNONYM_ROWS} />
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>parseUploadedSkus</code> auto-detects whether a
            file is already one row per SKU or one row per transaction line — if a SKU ID repeats, the
            file is treated as transaction-level and quantities are summed rather than taken at face
            value. File reading branches on extension: CSV through Papa Parse (off the main thread via
            a Web Worker), .xlsx/.xls through SheetJS.
          </p>
        </Section>

        <Section id="digital-twin-tech" title="The digital twin engine">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            A genuine time-based discrete-event simulation, architecturally separate from
            <code style={{ fontFamily: "monospace" }}> optimizationEngine.js</code>'s static KPI
            proxies — it lives in its own deployed Node/TypeScript service.
          </p>
          <h4>Event queue</h4>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            A binary min-heap keyed by simulated minute processes six event types:
            <code style={{ fontFamily: "monospace" }}> ORDER_ARRIVAL, PICKER_ARRIVE, PICKER_FINISH_PICK,
            REPLENISHMENT_NEEDED, FORKLIFT_ARRIVE, FORKLIFT_FINISH</code>. A realistic run generates
            several thousand events.
          </p>
          <h4>Order arrivals &amp; item sampling</h4>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Orders are pre-generated via a Poisson-process approximation (exponential inter-arrival
            gaps summed across the shift). Items are chosen via weighted sampling without replacement,
            weighted by SKU velocity — the same demand skew used everywhere else in the app.
          </p>
          <h4>Picker travel &amp; picking</h4>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Travel time = |current position − next item distance| ÷ picker speed — a scalar-distance
            proxy, not true 2D pathing, consistent with how distance is used everywhere else. Each
            picker finishes one order completely before starting the next — no batch picking.
          </p>
          <h4>Replenishment</h4>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Each pick decrements a location's stock; when it drops to or below the trigger quantity, a
            replenishment request queues for the first idle forklift. Forklifts travel at a fixed 2×
            picker speed and only replenish, never pick.
          </p>
          <h4>Congestion &amp; hourly bucketing</h4>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Concurrent aisle occupancy is tracked via an interval-distribution accumulator that splits
            any known time interval across whichever hour buckets it overlaps. This produces both an
            hour-by-hour congestion index and a shift-aggregate figure recomputed from the same
            underlying accounting, so the two are always internally consistent (hourly
            orders/picks/trips always sum exactly to shift totals). Congestion tracks concurrent
            picking <em>presence</em> in an aisle, not travel-through.
          </p>
          <h4>Output contract</h4>
          <DocTable headers={["Field", "Meaning"]} rows={DIGITAL_TWIN_OUTPUT_ROWS} />
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>DigitalTwin.jsx</code> gets its input plan via a
            handoff in <code style={{ fontFamily: "monospace" }}>storage.js</code> (<code style={{ fontFamily: "monospace" }}>slotting_last_result</code>) —
            there's no shared React state between the two pages.
          </p>
        </Section>

        <Section id="data-model" title="Data model">
          <h4>SKU</h4>
          <DocTable headers={["Field", "Required?", "Effect"]} rows={SKU_FIELD_ROWS} />
          <h4>Location</h4>
          <DocTable headers={["Field", "Required?", "Effect"]} rows={LOCATION_FIELD_ROWS} />
          <h4>Historical order-line (for affinity)</h4>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>{"{ orderId, sku }"}</code> — one row per item on
            an order. Deliberately not aggregated; the whole point is preserving which SKUs co-occurred.
          </p>
        </Section>

        <Section id="auth-security" title="Auth & admin security model">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Authentication is Supabase email magic-link (passwordless) — <code style={{ fontFamily: "monospace" }}>signInWithOtp</code> with
            an explicit <code style={{ fontFamily: "monospace" }}>emailRedirectTo</code>, needed because
            without it Supabase falls back to whatever "Site URL" is configured, which can silently
            send users to a stale deployment. Email delivery runs through custom SMTP (Resend), since
            Supabase's built-in sender has a very low hourly cap.
          </p>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Admin access is enforced by <strong style={{ color: "var(--text)" }}>Postgres Row Level
            Security</strong>, not a client-side check:
          </p>
          <pre className="code-block">{`create table public.admin_emails (
  email text primary key, added_by text, created_at timestamptz not null default now()
);
create table public.usage_events (
  id bigint generated always as identity primary key,
  event_type text not null,  -- 'page_view' | 'simulation_run'
  user_email, tier, sku_count, locations, improvement_pct, path, created_at
);

create function public.is_admin(check_email text) returns boolean
  language sql security definer stable set search_path = ''
  as $$ select exists (
    select 1 from public.admin_emails where lower(email) = lower(check_email)
  ) $$;`}</pre>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>is_admin()</code> is <code style={{ fontFamily: "monospace" }}>SECURITY DEFINER</code> specifically
            so it can read <code style={{ fontFamily: "monospace" }}>admin_emails</code> without
            triggering that table's own RLS policy (which itself calls
            <code style={{ fontFamily: "monospace" }}> is_admin</code>) — avoiding infinite recursion.
            Its <code style={{ fontFamily: "monospace" }}>search_path</code> is pinned to empty to close
            off the classic search_path-hijack risk. Email comparison is case-insensitive.
          </p>
          <DocTable headers={["Table", "Operation", "Who", "Rule"]} rows={RLS_ROWS} />
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <code style={{ fontFamily: "monospace" }}>useIsAdmin(user)</code> calls the
            <code style={{ fontFamily: "monospace" }}> is_admin</code> RPC directly, shared by both
            <code style={{ fontFamily: "monospace" }}> App.jsx</code> and
            <code style={{ fontFamily: "monospace" }}> AdminPage.jsx</code>. The migration file is
            <strong style={{ color: "var(--text)" }}> not auto-applied</strong> — run once manually via
            the Dashboard's SQL Editor, kept in the repo as the source of record.
          </p>
        </Section>

        <Section id="analytics-storage" title="Analytics & local storage">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>Two entirely separate persistence concerns, deliberately not merged:</p>
          <ul style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <li><strong style={{ color: "var(--text)" }}>analyticsClient.js</strong> writes to
              <code style={{ fontFamily: "monospace" }}> usage_events</code> — cross-user, cross-device,
              admin-readable only. Best-effort: wrapped in try/catch, never throws.</li>
            <li><strong style={{ color: "var(--text)" }}>storage.js</strong> wraps
              <code style={{ fontFamily: "monospace" }}> localStorage</code> — per-browser only. Exactly
              two keys: <code style={{ fontFamily: "monospace" }}>slotting_run_history</code> and
              <code style={{ fontFamily: "monospace" }}> slotting_last_result</code>.</li>
          </ul>
        </Section>

        <Section id="contact-form" title="Contact form">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            The "Contact owner" modal POSTs to a Supabase Edge Function (Deno), which relays to
            Resend's REST API. CORS is an explicit allow-list, and "Enforce JWT Verification" is off
            since anonymous visitors submit this form. Not CLI-deployed — pasted directly into the
            Dashboard's Edge Function editor. The sandbox sender can only deliver to the owner's own
            verified inbox — fine here since that's the recipient anyway.
          </p>
        </Section>

        <Section id="deployment" title="Deployment & infrastructure">
          <DocTable headers={["Env var", "Where", "Purpose"]} rows={ENV_VAR_ROWS} />
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <strong style={{ color: "var(--text)" }}>Frontend</strong>: Vercel, auto-deploys on push to
            main. <code style={{ fontFamily: "monospace" }}>vercel.json</code> rewrites every path to
            index.html so /admin doesn't 404 on refresh. Env vars must be set at the project level, not
            Team/Shared, and need a redeploy to take effect.
          </p>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <strong style={{ color: "var(--text)" }}>Digital-twin backend</strong>: Render, also
            auto-deploying, Root Directory set to <code style={{ fontFamily: "monospace" }}>simulation-server</code> —
            that subdirectory must actually be pushed for a deploy to succeed.
          </p>
        </Section>

        <Section id="validation" title="Empirical validation on real-world data">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Beyond synthetic Zipf-distributed test data, the engine was run against seven public
            datasets:
          </p>
          <DocTable
            headers={["Dataset", "SKUs", "Order-lines", "Travel ↓ (Balanced)", "Congestion (baseline→optimized)"]}
            numCols={["SKUs", "Order-lines", "Travel ↓ (Balanced)"]}
            rows={VALIDATION_ROWS}
          />

          <h4>Where to get these datasets</h4>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            All seven are public — direct links to the original source for each, so the exact same data
            can be pulled and re-run independently. Four need no account at all; the three
            Kaggle-hosted ones need a free Kaggle login before the download unlocks (two of those are
            Kaggle <em>competitions</em> specifically, which also require accepting the competition
            rules — a formality, not a submission).
          </p>
          <DocTable
            headers={["Dataset", "Source", "What it is", "Access"]}
            rows={DATASET_SOURCE_ROWS}
          />

          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>This produced three real findings:</p>
          <ol style={{ color: "var(--text-dim)", fontSize: 13, paddingLeft: 20 }}>
            <li><strong style={{ color: "var(--text)" }}>The baseline-comparison bug</strong> above — the headline result.</li>
            <li><strong style={{ color: "var(--text)" }}>Congestion vs. affinity is a genuine trade-off.</strong> Every
              dataset with real order-line co-occurrence data showed congestion rise substantially
              alongside travel/labor improvements — synthetic demand data, lacking real co-purchase
              structure, never showed this.</li>
            <li><strong style={{ color: "var(--text)" }}>Olist</strong> is the only dataset with real
              weight/dimension data, confirming those fields flow correctly into the labor-time term —
              though the hard-constraint eligibility path remains untested against real data, since the
              synthetic layouts used never declare maxWeight/capacity.</li>
          </ol>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Caveat: Instacart and M5's "velocity" reflects aggregate demand across their entire
            multi-year history, not one day, overstating the trade-off report's "$/day saved" framing
            by orders of magnitude for those two datasets only — the percentage reductions are
            unaffected.
          </p>
        </Section>

        <Section id="known-gaps" title="Known gaps vs. a production version">
          <ul style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <li><code style={{ fontFamily: "monospace" }}>storage.js</code> is localStorage-only — run history stays per-browser.</li>
            <li>The engine is a real multi-objective <strong style={{ color: "var(--text)" }}>greedy heuristic</strong>, not a true LP/OR-Tools/MILP solver.</li>
            <li>The contact form's sandbox sender can only deliver to the owner's own inbox.</li>
            <li>The digital twin models one warehouse-wide picker pool and one forklift pool, no zone/shift assignment, and no AMR cost differentiation — named explicitly as out of scope.</li>
            <li>No formal statistical validation of the digital twin yet (replication, confidence intervals, warm-up analysis).</li>
          </ul>
        </Section>

        <Section id="gotchas" title="Gotchas reference">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>Real problems hit and fixed during development:</p>
          <DocTable headers={["Symptom", "Cause / fix"]} rows={GOTCHA_ROWS} />
        </Section>

        <Section id="history" title="Development history">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>The commit log, in order:</p>
          <pre className="code-block" style={{ fontSize: 11.5 }}>{HISTORY_ITEMS.join("\n")}</pre>
        </Section>

        <Section id="academic" title="Academic outputs">
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            <strong style={{ color: "var(--text)" }}>"An Interactive, Explainable Multi-Objective
            Framework for Warehouse Slotting Optimization"</strong> — a 3-page paper (Aniket Ghonge,
            Anushka Dwivedi) covering the system architecture, optimization model, explainability
            layer, and the full seven-dataset empirical validation, including the bug it caught. Cites
            de Koster/Le-Duc/Roodbergen (2007), Hardy/Littlewood/Pólya (1934), Garey &amp; Johnson
            (1979), Zipf (1949), and Frazelle (2001).
          </p>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            A separate 2-page <strong style={{ color: "var(--text)" }}>Extended Abstract</strong> was
            drafted for the Winter Simulation Conference 2026 (official WSC template), reframed to
            center the discrete-event digital twin specifically, adding Law (2015,
            <em> Simulation Modeling and Analysis</em>) as a methodology citation.
          </p>
        </Section>

        <Section id="glossary" title="Glossary">
          <DocTable headers={["Term", "Meaning"]} rows={GLOSSARY_ROWS} />
        </Section>
      </div>
    </div>
  );
}
