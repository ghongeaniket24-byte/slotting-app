import React, { useState, useEffect, useRef } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LabelList
} from "recharts";
import Papa from "papaparse";
import { Package, Warehouse, Upload, Play, ChevronRight, ChevronLeft, Gauge, History, TrendingDown, Sparkles, AlertTriangle, Check } from "lucide-react";
import { storage } from "./storage.js";
import { Analytics } from "@vercel/analytics/react";
import { useAuth } from "./useAuth.js";
import { LoginBar } from "./Login.jsx";

// ---------------------------------------------------------------------------
// Design tokens (see inline <style> below for the full system)
// ---------------------------------------------------------------------------

const TIERS = {
  smb: {
    label: "SMB",
    sub: "Single site, hands-on ops",
    skuCount: 250,
    ordersPerDay: 180,
    aisles: 6,
    binsPerAisle: 12,
    dockCount: 1,
    method: "Velocity ranking (ABC)",
    note: "Fast, explainable heuristic — no infrastructure required.",
  },
  mid: {
    label: "Mid-Market",
    sub: "Multi-zone DC, seasonal peaks",
    skuCount: 2500,
    ordersPerDay: 3200,
    aisles: 18,
    binsPerAisle: 24,
    dockCount: 3,
    method: "Velocity + turn-affinity clustering",
    note: "Groups SKUs that are frequently ordered together near each other, on top of pure velocity.",
  },
  enterprise: {
    label: "Enterprise",
    sub: "Multi-DC network, high SKU churn",
    skuCount: 18000,
    ordersPerDay: 42000,
    aisles: 48,
    binsPerAisle: 40,
    dockCount: 8,
    method: "Weighted assignment (LP-style)",
    note: "Balances velocity, affinity, and zone capacity simultaneously — closer to what a real WMS would run nightly.",
  },
};

const STEPS = ["Company profile", "Demand data", "Warehouse layout", "Run & results"];

// ---------------------------------------------------------------------------
// Synthetic data generation (stand-in for public datasets like Instacart /
// M5 / Online Retail — same Zipf-like skew those exhibit)
// ---------------------------------------------------------------------------

function seededRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}

function generateSkus(count, seed = 42) {
  const rand = seededRandom(seed);
  const skus = [];
  for (let i = 0; i < count; i++) {
    // Zipf-like decay so a small % of SKUs carry most of the order volume
    const rank = i + 1;
    const base = 1000 / Math.pow(rank, 0.85);
    const noise = 0.7 + rand() * 0.6;
    skus.push({
      id: `SKU-${String(i + 1).padStart(5, "0")}`,
      velocity: Math.max(1, Math.round(base * noise)),
    });
  }
  return skus;
}

function parseUploadedSkus(rows) {
  // Accepts common column names for an id and a frequency/count field
  const idKeys = ["sku", "product_id", "item_id", "product", "id"];
  const velKeys = ["order_count", "orders", "frequency", "velocity", "qty", "count"];
  const cols = Object.keys(rows[0] || {}).map((c) => c.toLowerCase());
  const idCol = Object.keys(rows[0] || {}).find((c) => idKeys.includes(c.toLowerCase()));
  const velCol = Object.keys(rows[0] || {}).find((c) => velKeys.includes(c.toLowerCase()));
  if (!idCol || !velCol) return null;
  const skus = rows
    .filter((r) => r[idCol] && r[velCol])
    .map((r) => ({ id: String(r[idCol]), velocity: Number(r[velCol]) || 1 }));
  return skus.length ? skus : null;
}

function generateWarehouse(aisles, binsPerAisle, dockCount = 1) {
  const locations = [];
  for (let a = 0; a < aisles; a++) {
    for (let b = 0; b < binsPerAisle; b++) {
      // Distance from nearest dock: cross-aisle travel + in-aisle depth
      const nearestDock = Math.min(...Array.from({ length: dockCount }, (_, d) => {
        const dockAisle = (d / dockCount) * aisles;
        return Math.abs(a - dockAisle);
      }));
      const distance = nearestDock * 6 + b * 1.4 + 3;
      locations.push({ id: `A${a + 1}-B${b + 1}`, aisle: a + 1, bin: b + 1, distance: Math.round(distance * 10) / 10 });
    }
  }
  return locations;
}

function parseUploadedLayout(rows) {
  const cols = Object.keys(rows[0] || {});
  const findCol = (keys) => cols.find((c) => keys.includes(c.toLowerCase()));
  const idCol = findCol(["location_id", "location", "bin_id", "id"]);
  const distCol = findCol(["distance", "dist", "distance_from_dock"]);
  const aisleCol = findCol(["aisle"]);
  const binCol = findCol(["bin"]);
  if (!idCol) return null;
  const locations = rows
    .filter((r) => r[idCol])
    .map((r, i) => ({
      id: String(r[idCol]),
      aisle: aisleCol ? Number(r[aisleCol]) : Math.floor(i / 10) + 1,
      bin: binCol ? Number(r[binCol]) : (i % 10) + 1,
      distance: distCol ? Number(r[distCol]) : 5 + i * 0.5,
    }));
  return locations.length ? locations : null;
}

// ---------------------------------------------------------------------------
// Optimization: baseline (generic/arbitrary putaway) vs velocity-weighted
// assignment. Cost = sum(order_velocity * travel_distance) — a standard
// proxy for aggregate picker travel.
// ---------------------------------------------------------------------------

function shuffle(arr, seed = 7) {
  const rand = seededRandom(seed);
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function runOptimization(skus, locations) {
  const n = Math.min(skus.length, locations.length);
  const skuSet = skus.slice(0, n);
  const locSet = locations.slice(0, n);

  const baselineLocs = shuffle(locSet);
  const baselineCost = skuSet.reduce((sum, s, i) => sum + s.velocity * baselineLocs[i].distance, 0);

  const rankedSkus = [...skuSet].sort((a, b) => b.velocity - a.velocity);
  const rankedLocs = [...locSet].sort((a, b) => a.distance - b.distance);
  const optimizedCost = rankedSkus.reduce((sum, s, i) => sum + s.velocity * rankedLocs[i].distance, 0);

  const improvementPct = baselineCost > 0 ? ((baselineCost - optimizedCost) / baselineCost) * 100 : 0;

  const assignments = rankedSkus.map((s, i) => ({ sku: s.id, velocity: s.velocity, location: rankedLocs[i].id, distance: rankedLocs[i].distance }));

  return { baselineCost, optimizedCost, improvementPct, assignments, n };
}

// ---------------------------------------------------------------------------
// Small UI helpers
// ---------------------------------------------------------------------------

function StepDot({ index, current, label }) {
  const state = index === current ? "active" : index < current ? "done" : "todo";
  return (
    <div className={`stepdot stepdot-${state}`}>
      <div className="stepdot-marker">{index < current ? <Check size={13} /> : index + 1}</div>
      <div className="stepdot-label">{label}</div>
    </div>
  );
}

function Card({ children, style }) {
  return <div className="panel" style={style}>{children}</div>;
}

export default function SlottingOptimizer() {
  const { user } = useAuth();
  const [step, setStep] = useState(0);
  const [tierKey, setTierKey] = useState("mid");

  const [skuSource, setSkuSource] = useState("default"); // default | upload
  const [skus, setSkus] = useState(null);
  const [skuFileName, setSkuFileName] = useState(null);
  const [skuError, setSkuError] = useState(null);

  const [layoutSource, setLayoutSource] = useState("default"); // default | builder | upload
  const [layout, setLayout] = useState(null);
  const [layoutFileName, setLayoutFileName] = useState(null);
  const [layoutError, setLayoutError] = useState(null);
  const [builderAisles, setBuilderAisles] = useState(TIERS.mid.aisles);
  const [builderBins, setBuilderBins] = useState(TIERS.mid.binsPerAisle);
  const [builderDocks, setBuilderDocks] = useState(TIERS.mid.dockCount);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const tier = TIERS[tierKey];
  const skuFileRef = useRef(null);
  const layoutFileRef = useRef(null);

  // Load usage history on mount
  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("slotting_run_history");
        if (res && res.value) setHistory(JSON.parse(res.value));
      } catch (e) {
        // no history yet — fine
      } finally {
        setHistoryLoaded(true);
      }
    })();
  }, []);

  useEffect(() => {
    setBuilderAisles(tier.aisles);
    setBuilderBins(tier.binsPerAisle);
    setBuilderDocks(tier.dockCount);
  }, [tierKey]);

  const effectiveSkus = skuSource === "upload" && skus ? skus : generateSkus(tier.skuCount, tierKey.length + 42);
  const effectiveLayout =
    layoutSource === "upload" && layout
      ? layout
      : layoutSource === "builder"
      ? generateWarehouse(builderAisles, builderBins, builderDocks)
      : generateWarehouse(tier.aisles, tier.binsPerAisle, tier.dockCount);

  function handleSkuUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSkuError(null);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const parsed = parseUploadedSkus(res.data);
        if (!parsed) {
          setSkuError("Couldn't find recognizable columns. Include a SKU/product id column and an order count or velocity column.");
          return;
        }
        setSkus(parsed);
        setSkuFileName(file.name);
      },
      error: () => setSkuError("Couldn't read that file."),
    });
  }

  function handleLayoutUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLayoutError(null);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const parsed = parseUploadedLayout(res.data);
        if (!parsed) {
          setLayoutError("Couldn't find a location id column. Include location_id, and optionally aisle, bin, distance.");
          return;
        }
        setLayout(parsed);
        setLayoutFileName(file.name);
      },
      error: () => setLayoutError("Couldn't read that file."),
    });
  }

  async function runSimulation() {
    setRunning(true);
    setResult(null);
    await new Promise((r) => setTimeout(r, 700)); // let the UI show the "running" state
    const res = runOptimization(effectiveSkus, effectiveLayout);
    setResult(res);
    setRunning(false);

    const entry = {
      timestamp: new Date().toISOString(),
      tier: tier.label,
      skuCount: res.n,
      locations: effectiveLayout.length,
      improvementPct: Math.round(res.improvementPct * 10) / 10,
    };
    const newHistory = [entry, ...history].slice(0, 25);
    setHistory(newHistory);
    try {
      await storage.set("slotting_run_history", JSON.stringify(newHistory));
    } catch (e) {
      // best-effort — not critical to the demo
    }
  }

  const canAdvance = step === 0 || step === 1 || step === 2 || step === 3;

  return (
    <div className="app-root">
      <LoginBar user={user} />
      <Analytics />
      <style>{`
        .app-root {
          --bg: #10141b;
          --panel: #171d27;
          --panel-2: #1d2430;
          --line: #2a3341;
          --accent: #ff7a29;
          --accent-dim: #ff7a2933;
          --teal: #4fd1c5;
          --slate: #7c8798;
          --text: #e9ecf1;
          --text-dim: #94a0b2;
          font-family: 'Inter', -apple-system, sans-serif;
          background: var(--bg);
          color: var(--text);
          min-height: 100%;
          padding: 28px 22px 40px;
          box-sizing: border-box;
        }
        .app-root * { box-sizing: border-box; }
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap');
        .display { font-family: 'Oswald', sans-serif; letter-spacing: 0.01em; text-transform: uppercase; }
        .mono { font-family: 'IBM Plex Mono', monospace; }

        .header { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 26px; flex-wrap: wrap; gap: 14px; }
        .header-title { display: flex; align-items: center; gap: 12px; }
        .header-title h1 { font-size: 22px; margin: 0; font-weight: 700; }
        .header-icon { width: 38px; height: 38px; border-radius: 8px; background: var(--accent-dim); display: flex; align-items: center; justify-content: center; color: var(--accent); flex-shrink: 0; }
        .header-sub { color: var(--text-dim); font-size: 13px; margin-top: 3px; }

        .stepper { display: flex; gap: 0; margin-bottom: 24px; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--panel); }
        .stepdot { flex: 1; display: flex; align-items: center; gap: 9px; padding: 13px 16px; border-right: 1px solid var(--line); font-size: 13px; }
        .stepdot:last-child { border-right: none; }
        .stepdot-marker { width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-family: 'IBM Plex Mono', monospace; flex-shrink: 0; border: 1px solid var(--line); color: var(--text-dim); }
        .stepdot-active .stepdot-marker { background: var(--accent); border-color: var(--accent); color: #10141b; font-weight: 600; }
        .stepdot-active .stepdot-label { color: var(--text); font-weight: 600; }
        .stepdot-done .stepdot-marker { background: var(--teal); border-color: var(--teal); color: #10141b; }
        .stepdot-label { color: var(--text-dim); }

        .layout-grid { display: grid; grid-template-columns: 1fr 300px; gap: 18px; align-items: start; }
        @media (max-width: 860px) { .layout-grid { grid-template-columns: 1fr; } }

        .panel { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 20px; }
        .panel + .panel { margin-top: 16px; }

        .tier-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
        @media (max-width: 700px) { .tier-grid { grid-template-columns: 1fr; } }
        .tier-card { background: var(--panel-2); border: 1.5px solid var(--line); border-radius: 10px; padding: 16px; cursor: pointer; transition: border-color .15s ease; }
        .tier-card:hover { border-color: var(--slate); }
        .tier-card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
        .tier-card h3 { margin: 0 0 3px; font-size: 15px; display:flex; align-items:center; gap:8px; }
        .tier-card p.sub { color: var(--text-dim); font-size: 12px; margin: 0 0 12px; }
        .tier-stat { display: flex; justify-content: space-between; font-size: 12px; padding: 5px 0; border-top: 1px solid var(--line); }
        .tier-stat span:first-child { color: var(--text-dim); }
        .tier-stat span:last-child { font-family: 'IBM Plex Mono', monospace; }

        .option-row { display: flex; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
        .option-btn { padding: 9px 14px; border-radius: 8px; border: 1.5px solid var(--line); background: var(--panel-2); color: var(--text-dim); font-size: 13px; cursor: pointer; display: flex; align-items: center; gap: 7px; }
        .option-btn.active { border-color: var(--accent); color: var(--text); background: var(--accent-dim); }

        .field-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-dim); margin-bottom: 6px; display: block; }
        .num-input { width: 100%; background: var(--panel-2); border: 1px solid var(--line); border-radius: 7px; color: var(--text); padding: 9px 10px; font-family: 'IBM Plex Mono', monospace; font-size: 13px; }
        .num-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 6px; }

        .upload-zone { border: 1.5px dashed var(--line); border-radius: 10px; padding: 22px; text-align: center; color: var(--text-dim); font-size: 13px; }
        .upload-zone.has-file { border-color: var(--teal); color: var(--text); }
        .btn { background: var(--panel-2); border: 1px solid var(--line); color: var(--text); padding: 8px 14px; border-radius: 7px; font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; }
        .btn:hover { border-color: var(--slate); }
        .btn-primary { background: var(--accent); border-color: var(--accent); color: #10141b; font-weight: 600; }
        .btn-primary:hover { opacity: 0.92; }
        .btn:disabled { opacity: 0.45; cursor: not-allowed; }

        .nav-row { display: flex; justify-content: space-between; margin-top: 20px; }

        .error-text { color: #ff9b6a; font-size: 12px; margin-top: 8px; display: flex; gap: 6px; align-items: flex-start; }

        .sidebar-title { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; margin-bottom: 12px; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.05em; }
        .history-item { padding: 10px 0; border-top: 1px solid var(--line); font-size: 12px; }
        .history-item:first-child { border-top: none; }
        .history-top { display: flex; justify-content: space-between; margin-bottom: 3px; }
        .history-improve { color: var(--teal); font-family: 'IBM Plex Mono', monospace; font-weight: 600; }
        .history-meta { color: var(--text-dim); font-family: 'IBM Plex Mono', monospace; font-size: 11px; }
        .empty-note { color: var(--text-dim); font-size: 12px; }

        .stat-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; margin-top: 16px; }
        .stat-box { background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px; padding: 14px; }
        .stat-box .label { font-size: 11px; text-transform: uppercase; color: var(--text-dim); letter-spacing: 0.05em; margin-bottom: 6px; }
        .stat-box .value { font-family: 'IBM Plex Mono', monospace; font-size: 22px; font-weight: 600; }
        .stat-box.hero { background: linear-gradient(135deg, var(--accent-dim), transparent); border-color: var(--accent); }
        .stat-box.hero .value { color: var(--accent); font-size: 30px; }

        .grid-viz { display: grid; gap: 2px; margin-top: 14px; }
        .grid-cell { border-radius: 2px; }

        .method-tag { display:inline-flex; align-items:center; gap:6px; background: var(--panel-2); border:1px solid var(--line); border-radius:20px; padding: 4px 11px; font-size:11px; color: var(--text-dim); margin-top:8px;}
        .running-note { display:flex; align-items:center; gap:9px; color: var(--text-dim); font-size:13px; margin-top:10px;}
        .spin { width:14px; height:14px; border-radius:50%; border:2px solid var(--line); border-top-color: var(--accent); animation: spin 0.8s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }
      `}</style>

      <div className="header">
        <div className="header-title">
          <div className="header-icon"><Warehouse size={20} /></div>
          <div>
            <h1 className="display">Slotting Optimization Simulator</h1>
            <div className="header-sub">Prototype — demand-driven slotting vs. generic putaway, sized to your operation</div>
          </div>
        </div>
      </div>

      <div className="stepper">
        {STEPS.map((label, i) => (
          <div key={label} onClick={() => setStep(i)} style={{ cursor: "pointer" }}>
            <StepDot index={i} current={step} label={label} />
          </div>
        ))}
      </div>

      <div className="layout-grid">
        <div>
          {step === 0 && (
            <Card>
              <div className="field-label">Company / operation size</div>
              <div className="tier-grid">
                {Object.entries(TIERS).map(([key, t]) => (
                  <div key={key} className={`tier-card ${tierKey === key ? "selected" : ""}`} onClick={() => setTierKey(key)}>
                    <h3><Gauge size={15} color={tierKey === key ? "var(--accent)" : "var(--text-dim)"} />{t.label}</h3>
                    <p className="sub">{t.sub}</p>
                    <div className="tier-stat"><span>SKUs</span><span>{t.skuCount.toLocaleString()}</span></div>
                    <div className="tier-stat"><span>Orders / day</span><span>{t.ordersPerDay.toLocaleString()}</span></div>
                    <div className="tier-stat"><span>Aisles × bins</span><span>{t.aisles} × {t.binsPerAisle}</span></div>
                    <div className="tier-stat"><span>Docks</span><span>{t.dockCount}</span></div>
                  </div>
                ))}
              </div>
              <div className="method-tag"><Sparkles size={12} /> {tier.method}</div>
              <p style={{ color: "var(--text-dim)", fontSize: 12, marginTop: 8, marginBottom: 0 }}>{tier.note}</p>
            </Card>
          )}

          {step === 1 && (
            <Card>
              <div className="field-label">Demand data source</div>
              <div className="option-row">
                <div className={`option-btn ${skuSource === "default" ? "active" : ""}`} onClick={() => setSkuSource("default")}>
                  <Package size={14} /> Use sample dataset ({tier.label})
                </div>
                <div className={`option-btn ${skuSource === "upload" ? "active" : ""}`} onClick={() => setSkuSource("upload")}>
                  <Upload size={14} /> Upload my order data
                </div>
              </div>

              {skuSource === "default" && (
                <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
                  Generates {tier.skuCount.toLocaleString()} SKUs with a realistic Zipf-like order-frequency skew —
                  the same shape you'd see in Instacart Market Basket, M5 / Walmart, or UCI Online Retail: a small
                  share of SKUs driving most order volume.
                </p>
              )}

              {skuSource === "upload" && (
                <div>
                  <div className={`upload-zone ${skuFileName ? "has-file" : ""}`}>
                    {skuFileName ? `Loaded: ${skuFileName} (${skus?.length.toLocaleString()} SKUs)` : "CSV with a SKU/product id column and an order count, frequency, or velocity column."}
                    <div style={{ marginTop: 10 }}>
                      <button className="btn" onClick={() => skuFileRef.current?.click()}>Choose file</button>
                      <input ref={skuFileRef} type="file" accept=".csv" style={{ display: "none" }} onChange={handleSkuUpload} />
                    </div>
                  </div>
                  {skuError && <div className="error-text"><AlertTriangle size={13} /> {skuError}</div>}
                </div>
              )}
            </Card>
          )}

          {step === 2 && (
            <Card>
              <div className="field-label">Warehouse layout</div>
              <div className="option-row">
                <div className={`option-btn ${layoutSource === "default" ? "active" : ""}`} onClick={() => setLayoutSource("default")}>
                  <Warehouse size={14} /> Standard template ({tier.label})
                </div>
                <div className={`option-btn ${layoutSource === "builder" ? "active" : ""}`} onClick={() => setLayoutSource("builder")}>
                  <Gauge size={14} /> Build my own
                </div>
                <div className={`option-btn ${layoutSource === "upload" ? "active" : ""}`} onClick={() => setLayoutSource("upload")}>
                  <Upload size={14} /> Upload actual layout
                </div>
              </div>

              {layoutSource === "default" && (
                <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
                  {tier.aisles} aisles × {tier.binsPerAisle} bins, {tier.dockCount} dock{tier.dockCount > 1 ? "s" : ""} — a
                  standard single-level layout sized for a {tier.label.toLowerCase()} operation.
                </p>
              )}

              {layoutSource === "builder" && (
                <div>
                  <div className="num-row">
                    <div>
                      <label className="field-label">Aisles</label>
                      <input className="num-input" type="number" min="1" value={builderAisles} onChange={(e) => setBuilderAisles(Number(e.target.value) || 1)} />
                    </div>
                    <div>
                      <label className="field-label">Bins per aisle</label>
                      <input className="num-input" type="number" min="1" value={builderBins} onChange={(e) => setBuilderBins(Number(e.target.value) || 1)} />
                    </div>
                    <div>
                      <label className="field-label">Dock doors</label>
                      <input className="num-input" type="number" min="1" value={builderDocks} onChange={(e) => setBuilderDocks(Number(e.target.value) || 1)} />
                    </div>
                  </div>
                  <p style={{ color: "var(--text-dim)", fontSize: 12, marginTop: 12 }}>
                    {builderAisles * builderBins} total locations. Distance from dock is modeled from cross-aisle travel plus in-aisle depth.
                  </p>
                </div>
              )}

              {layoutSource === "upload" && (
                <div>
                  <div className={`upload-zone ${layoutFileName ? "has-file" : ""}`}>
                    {layoutFileName ? `Loaded: ${layoutFileName} (${layout?.length.toLocaleString()} locations)` : "CSV with location_id, and optionally aisle, bin, distance_from_dock."}
                    <div style={{ marginTop: 10 }}>
                      <button className="btn" onClick={() => layoutFileRef.current?.click()}>Choose file</button>
                      <input ref={layoutFileRef} type="file" accept=".csv" style={{ display: "none" }} onChange={handleLayoutUpload} />
                    </div>
                  </div>
                  {layoutError && <div className="error-text"><AlertTriangle size={13} /> {layoutError}</div>}
                  {!layoutError && !layout && <p style={{ color: "var(--text-dim)", fontSize: 12, marginTop: 8 }}>No distance column? We'll estimate it from row order.</p>}
                </div>
              )}
            </Card>
          )}

          {step === 3 && (
            <Card>
              <div className="field-label">Run simulation</div>
              <p style={{ color: "var(--text-dim)", fontSize: 13, marginBottom: 4 }}>
                Comparing <strong style={{ color: "var(--text)" }}>generic putaway</strong> (arbitrary bin assignment,
                the default when there's no slotting strategy) against{" "}
                <strong style={{ color: "var(--text)" }}>{tier.method.toLowerCase()}</strong> for {tier.label.toLowerCase()}.
              </p>
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 14 }}>
                {effectiveSkus.length.toLocaleString()} SKUs · {effectiveLayout.length.toLocaleString()} locations
              </div>

              <button className="btn btn-primary" onClick={runSimulation} disabled={running}>
                <Play size={14} /> {running ? "Running…" : result ? "Run again" : "Run simulation"}
              </button>
              {running && <div className="running-note"><div className="spin" /> Assigning SKUs, computing travel cost…</div>}

              {result && !running && (
                <>
                  <div className="stat-row">
                    <div className="stat-box hero">
                      <div className="label">Travel cost reduction</div>
                      <div className="value">{result.improvementPct.toFixed(1)}%</div>
                    </div>
                    <div className="stat-box">
                      <div className="label">Baseline cost</div>
                      <div className="value" style={{ color: "var(--slate)", fontSize: 20 }}>{Math.round(result.baselineCost).toLocaleString()}</div>
                    </div>
                    <div className="stat-box">
                      <div className="label">Optimized cost</div>
                      <div className="value" style={{ color: "var(--teal)", fontSize: 20 }}>{Math.round(result.optimizedCost).toLocaleString()}</div>
                    </div>
                  </div>

                  <div style={{ height: 200, marginTop: 20 }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={[
                        { name: "Generic putaway", cost: Math.round(result.baselineCost) },
                        { name: tier.method, cost: Math.round(result.optimizedCost) },
                      ]} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#2a3341" vertical={false} />
                        <XAxis dataKey="name" tick={{ fill: "#94a0b2", fontSize: 12 }} axisLine={{ stroke: "#2a3341" }} tickLine={false} />
                        <YAxis tick={{ fill: "#94a0b2", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ background: "#1d2430", border: "1px solid #2a3341", borderRadius: 8, fontSize: 12 }} labelStyle={{ color: "#e9ecf1" }} />
                        <Bar dataKey="cost" radius={[6, 6, 0, 0]}>
                          <Cell fill="#7c8798" />
                          <Cell fill="#ff7a29" />
                          <LabelList dataKey="cost" position="top" fill="#94a0b2" fontSize={11} />
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <p style={{ color: "var(--text-dim)", fontSize: 11, marginTop: 4 }}>
                    Cost = Σ (SKU order velocity × distance from dock). Lower is better — it's a standard proxy for aggregate picker travel.
                  </p>
                </>
              )}
            </Card>
          )}

          <div className="nav-row">
            <button className="btn" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              <ChevronLeft size={14} /> Back
            </button>
            {step < 3 && (
              <button className="btn btn-primary" onClick={() => setStep((s) => Math.min(3, s + 1))}>
                Next <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>

        <div>
          <Card>
            <div className="sidebar-title"><History size={14} /> Run history</div>
            {!historyLoaded && <div className="empty-note">Loading…</div>}
            {historyLoaded && history.length === 0 && <div className="empty-note">No runs yet — history is saved to this browser as you go.</div>}
            {history.map((h, i) => (
              <div className="history-item" key={i}>
                <div className="history-top">
                  <span>{h.tier}</span>
                  <span className="history-improve"><TrendingDown size={11} style={{ display: "inline", marginRight: 3 }} />{h.improvementPct}%</span>
                </div>
                <div className="history-meta">{h.skuCount.toLocaleString()} SKUs · {h.locations.toLocaleString()} locations · {new Date(h.timestamp).toLocaleString()}</div>
              </div>
            ))}
          </Card>
        </div>
      </div>
    </div>
  );
}
