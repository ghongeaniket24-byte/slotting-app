import { useState, useEffect, useRef } from "react";
import {
  BarChart, Bar, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LabelList
} from "recharts";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { Package, Warehouse, Upload, Download, Play, ChevronRight, ChevronLeft, Gauge, History, TrendingDown, Sparkles, AlertTriangle, Check } from "lucide-react";
import { storage } from "./storage.js";
import { logSimulationRun } from "./analyticsClient.js";
import { seededRandom, runOptimization, computeAffinity, applyScenario, computeTradeoffReport, DEFAULT_TRADEOFF_ASSUMPTIONS, DEFAULT_WEIGHTS, WEIGHT_PRESETS } from "./optimizationEngine.js";
import { generateSkus, generateWarehouse, layoutSummary, LEVEL_SPECS } from "./warehouseData.js";

// ---------------------------------------------------------------------------
// Design tokens (see App.jsx's inline <style> for the full system -- this
// component relies on classes defined there, since App.jsx is always the
// mounted parent)
// ---------------------------------------------------------------------------

export const TIERS = {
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

// Every tier is a 4-level racking layout: aisles × bays × 4 levels
// (L1 floor, L2–L3 golden zone, L4 top), with dock doors on the front wall
// and travel distance in feet. The SKU catalog is a realistic product set
// (see warehouseData.js) — real product types with dimensions, weights, and
// ABC velocity classes, not generic SKU-1…SKU-n placeholders.

const STEPS = ["Company profile", "Demand data", "Warehouse layout", "Optimization settings", "Run & results"];

const WEIGHT_LABELS = {
  distance: "Travel distance",
  laborTime: "Labor time",
  congestion: "Congestion",
  replenishment: "Replenishment effort",
  spaceFit: "Space utilization",
  slotStability: "Slot stability",
};

// Smallest tier whose reference SKU count can fit the uploaded count --
// otherwise the tier's warehouse (aisles x bins) has far fewer locations
// than uploaded SKUs, and most of the upload gets silently truncated by
// runOptimization's min(skus.length, locations.length).
function pickTierForSkuCount(count) {
  const ordered = ["smb", "mid", "enterprise"];
  for (const key of ordered) {
    if (count <= TIERS[key].skuCount) return key;
  }
  return "enterprise";
}

// ---------------------------------------------------------------------------
// Built-in data (a realistic model of a standard fulfillment center — see
// warehouseData.js for the full data-honesty note). The catalog is real
// product types with dimensions/weights and ABC velocity classes; the
// layout is aisles × bays × 4 racking levels with dock doors and travel
// distance in feet. It is NOT real data from any company.
// ---------------------------------------------------------------------------

// SKU catalog and warehouse layout now live in warehouseData.js — a
// realistic model of a standard fulfillment center (real product types
// with dimensions/weights, 4-level racking with bay/level addresses, dock
// doors, and travel distance in feet). generateSkus / generateWarehouse are
// re-exported from there so the rest of this file (and the Digital Twin)
// keeps the same call sites. See warehouseData.js for the data-honesty note.
export { generateSkus, generateWarehouse } from "./warehouseData.js";

// Matches column headers loosely (case/space/underscore/hyphen-insensitive,
// exact match preferred, substring match as a fallback) so real-world
// exports -- e.g. "StockCode", "Quantity" -- map onto the fields we need
// without the user having to rename their columns first.
const SKU_ID_SYNONYMS = ["sku", "productid", "itemid", "product", "id", "stockcode", "skuid", "upc", "asin"];
const SKU_VELOCITY_SYNONYMS = ["ordercount", "orders", "frequency", "velocity", "qty", "count", "quantity", "units", "unitssold", "salesqty"];
const SKU_PICK_FREQUENCY_SYNONYMS = ["pickfrequency", "picks", "orderlines", "linecount", "pickcount", "timesordered"];
const SKU_WEIGHT_SYNONYMS = ["weight", "wt", "unitweight", "grossweight"];
const SKU_VOLUME_SYNONYMS = ["volume", "cube", "cubicvolume", "cuft", "cubicfeet", "unitvolume"];
const SKU_CATEGORY_SYNONYMS = ["category", "class", "producttype", "hazmatclass", "storageclass", "productcategory"];
const SKU_CURRENT_LOCATION_SYNONYMS = ["currentlocation", "currentbin", "homelocation", "existinglocation", "currentslot", "homebin"];

function normalizeHeader(h) {
  return h.toLowerCase().replace(/[\s_-]/g, "");
}

function findBestColumn(columns, synonyms) {
  const normalized = columns.map((c) => ({ original: c, norm: normalizeHeader(c) }));
  for (const syn of synonyms) {
    const hit = normalized.find((c) => c.norm === syn);
    if (hit) return hit.original;
  }
  for (const syn of synonyms) {
    const hit = normalized.find((c) => c.norm.includes(syn));
    if (hit) return hit.original;
  }
  return null;
}

function parseUploadedSkus(rows) {
  if (!rows.length) return null;
  const columns = Object.keys(rows[0]);
  const idCol = findBestColumn(columns, SKU_ID_SYNONYMS);
  const velCol = findBestColumn(columns, SKU_VELOCITY_SYNONYMS);
  const pickFreqCol = findBestColumn(columns, SKU_PICK_FREQUENCY_SYNONYMS);
  const weightCol = findBestColumn(columns, SKU_WEIGHT_SYNONYMS);
  const volumeCol = findBestColumn(columns, SKU_VOLUME_SYNONYMS);
  const categoryCol = findBestColumn(columns, SKU_CATEGORY_SYNONYMS);
  const currentLocCol = findBestColumn(columns, SKU_CURRENT_LOCATION_SYNONYMS);
  if (!idCol) return null;

  // Sums velocity/pick-frequency by id rather than taking rows at face
  // value, so raw transaction-level exports (one row per order line,
  // repeated ids) get totaled into one figure per SKU instead of one
  // artificially-low entry per row. Files that are already
  // one-row-per-SKU aggregate to themselves. Weight/volume/category/
  // current-location are per-SKU attributes, not quantities -- taken from
  // the first row seen for each id rather than summed.
  const totals = new Map();
  const pickTotals = new Map();
  const rowCounts = new Map();
  const attrs = new Map();
  for (const r of rows) {
    const id = r[idCol];
    if (!id) continue;
    const key = String(id);
    const amount = velCol ? Number(r[velCol]) : NaN;
    totals.set(key, (totals.get(key) || 0) + (Number.isFinite(amount) ? amount : 1));
    rowCounts.set(key, (rowCounts.get(key) || 0) + 1);
    if (pickFreqCol) {
      const pf = Number(r[pickFreqCol]);
      if (Number.isFinite(pf)) pickTotals.set(key, (pickTotals.get(key) || 0) + pf);
    }
    if (!attrs.has(key)) {
      attrs.set(key, {
        weight: weightCol && Number.isFinite(Number(r[weightCol])) ? Number(r[weightCol]) : undefined,
        volume: volumeCol && Number.isFinite(Number(r[volumeCol])) ? Number(r[volumeCol]) : undefined,
        category: categoryCol && r[categoryCol] ? String(r[categoryCol]) : undefined,
        currentLocation: currentLocCol && r[currentLocCol] ? String(r[currentLocCol]) : undefined,
      });
    }
  }

  // Row count only stands in for pick frequency when the file is genuinely
  // transaction-level (some id appears more than once) -- for
  // already-aggregated one-row-per-SKU files, a row count of 1 for every
  // SKU isn't a meaningful frequency signal, so it's left undefined and
  // the optimization engine falls back to velocity instead.
  const isTransactionLevel = rows.length > totals.size;

  const skus = [...totals.entries()].map(([id, total]) => {
    const a = attrs.get(id) || {};
    const pickFrequency = pickTotals.has(id)
      ? Math.max(1, Math.round(pickTotals.get(id)))
      : isTransactionLevel
      ? rowCounts.get(id)
      : undefined;
    return {
      id,
      velocity: Math.max(1, Math.round(total)),
      ...(pickFrequency !== undefined && { pickFrequency }),
      ...(a.weight !== undefined && { weight: a.weight }),
      ...(a.volume !== undefined && { volume: a.volume }),
      ...(a.category !== undefined && { category: a.category }),
      ...(a.currentLocation !== undefined && { currentLocation: a.currentLocation }),
    };
  });
  return skus.length ? skus : null;
}

const LOCATION_ID_SYNONYMS = ["locationid", "location", "binid", "id"];
const LOCATION_DISTANCE_SYNONYMS = ["distance", "dist", "distancefromdock"];
const LOCATION_MAX_WEIGHT_SYNONYMS = ["maxweight", "weightcapacity", "weightlimit"];
const LOCATION_CAPACITY_SYNONYMS = ["capacity", "maxvolume", "volumecapacity", "cubecapacity"];
const LOCATION_ZONE_SYNONYMS = ["zone", "reservedzone", "restrictedcategory", "allowedcategory"];

function parseUploadedLayout(rows) {
  const cols = Object.keys(rows[0] || {});
  const idCol = findBestColumn(cols, LOCATION_ID_SYNONYMS);
  const distCol = findBestColumn(cols, LOCATION_DISTANCE_SYNONYMS);
  const aisleCol = findBestColumn(cols, ["aisle"]);
  const binCol = findBestColumn(cols, ["bin"]);
  const levelCol = findBestColumn(cols, ["level"]);
  const maxWeightCol = findBestColumn(cols, LOCATION_MAX_WEIGHT_SYNONYMS);
  const capacityCol = findBestColumn(cols, LOCATION_CAPACITY_SYNONYMS);
  const zoneCol = findBestColumn(cols, LOCATION_ZONE_SYNONYMS);
  if (!idCol) return null;
  const locations = rows
    .filter((r) => r[idCol])
    .map((r, i) => {
      const maxWeight = maxWeightCol ? Number(r[maxWeightCol]) : NaN;
      const capacity = capacityCol ? Number(r[capacityCol]) : NaN;
      const level = levelCol ? Number(r[levelCol]) : NaN;
      return {
        id: String(r[idCol]),
        aisle: aisleCol ? Number(r[aisleCol]) : Math.floor(i / 10) + 1,
        bin: binCol ? Number(r[binCol]) : (i % 10) + 1,
        ...(Number.isFinite(level) && { level }),
        distance: distCol ? Number(r[distCol]) : 5 + i * 0.5,
        ...(Number.isFinite(maxWeight) && { maxWeight }),
        ...(Number.isFinite(capacity) && { capacity }),
        ...(zoneCol && r[zoneCol] && { zone: String(r[zoneCol]) }),
      };
    });
  return locations.length ? locations : null;
}

const ORDER_ID_SYNONYMS = ["orderid", "order", "invoice", "invoiceno", "transactionid"];

// Order-line-level data (one row per item on an order) -> {orderId, sku}
// pairs, fed into computeAffinity for turn-affinity clustering. Distinct
// from parseUploadedSkus, which expects (or aggregates down to) one row
// per SKU -- this is deliberately row-per-order-line.
function parseHistoricalOrders(rows) {
  if (!rows.length) return null;
  const columns = Object.keys(rows[0]);
  const orderCol = findBestColumn(columns, ORDER_ID_SYNONYMS);
  const skuCol = findBestColumn(columns, SKU_ID_SYNONYMS);
  if (!orderCol || !skuCol) return null;
  const orders = rows
    .filter((r) => r[orderCol] && r[skuCol])
    .map((r) => ({ orderId: String(r[orderCol]), sku: String(r[skuCol]) }));
  return orders.length ? orders : null;
}

function pctReduction(base, opt) {
  return base > 0 ? ((base - opt) / base) * 100 : 0;
}

// Reads a .csv (via papaparse, off the main thread for large files) or
// .xlsx/.xls (via SheetJS) into a plain array of row objects, so the
// column-matching logic above doesn't need to care which format the user
// exported from.
function parseSpreadsheetFile(file) {
  const isExcel = /\.(xlsx|xls)$/i.test(file.name);
  if (isExcel) {
    return file.arrayBuffer().then((buf) => {
      const workbook = XLSX.read(buf, { type: "array" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      return XLSX.utils.sheet_to_json(sheet, { defval: "" });
    });
  }
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      worker: true,
      complete: (res) => resolve(res.data),
      error: reject,
    });
  });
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

const GRID_PREVIEW_CELL_LIMIT = 3000; // protects against unbounded "build my own" input freezing the tab

function lerpColor(hexA, hexB, t) {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `rgb(${r}, ${g}, ${bl})`;
}

// Shared 2D grid renderer: one cell per bin, colored by a 0 (hottest,
// accent color) to 1 (coldest, panel color) intensity. Used both for the
// layout preview (colored by distance from dock) and the post-run
// assignment heatmaps (colored by assigned SKU velocity).
function HeatmapGrid({ maxAisle, maxBin, cells, legendLeft, legendRight, locationCount }) {
  if (maxAisle * maxBin > GRID_PREVIEW_CELL_LIMIT) {
    return (
      <p className="empty-note" style={{ marginTop: 16 }}>
        {locationCount.toLocaleString()} locations across {maxAisle} aisles × {maxBin} bins — too large to preview live.
      </p>
    );
  }
  return (
    <div>
      <div
        className="grid-viz"
        style={{ gridTemplateColumns: `repeat(${maxBin}, 1fr)`, gridTemplateRows: `repeat(${maxAisle}, 1fr)` }}
      >
        {Array.from({ length: maxAisle }, (_, a) =>
          Array.from({ length: maxBin }, (_, b) => {
            const cell = cells.get(`${a + 1}-${b + 1}`);
            return (
              <div
                key={`${a}-${b}`}
                className="grid-cell"
                title={cell ? cell.tooltip : "empty"}
                style={{ aspectRatio: "1", background: cell ? lerpColor("#ff7a29", "#1d2430", cell.t) : "transparent" }}
              />
            );
          })
        )}
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "var(--text-dim)", marginTop: 8 }}>
        <span>● {legendLeft}</span>
        <span>{legendRight} ●</span>
      </div>
    </div>
  );
}

// Schematic building floor plan: an office corner, a dock wall with door
// markers and trailers backed up to each door, rack rows (one per aisle)
// running back from the dock with real aisle gaps between them for the
// walking lane, and a conveyor spine with an animated flow marker. The
// existing distance model (nearestDock + in-aisle depth) maps directly
// onto "aisles spread along the dock wall, bins going deeper into each
// rack", so this is a physically-grounded reading of the same data
// HeatmapGrid shows abstractly, not a separate simulation. Bins are
// clickable (not just hoverable) so the same component works as an
// inspectable model for both the layout preview and the results
// comparison, not just a static picture.
function WarehouseFloorPlan({ maxAisle, maxBin, dockCount, cells }) {
  const [selected, setSelected] = useState(null);
  if (maxAisle * maxBin > GRID_PREVIEW_CELL_LIMIT) return null;

  const rackWidth = 18;
  const aisleGap = 10;
  const binHeight = 10;
  const headerHeight = 34;
  const dockWallHeight = 26;
  const truckHeight = 20;
  const margin = 20;

  const fieldWidth = maxAisle * rackWidth + Math.max(0, maxAisle - 1) * aisleGap;
  const fieldHeight = maxBin * binHeight;
  const totalWidth = fieldWidth + margin * 2;
  const totalHeight = margin + headerHeight + fieldHeight + dockWallHeight + truckHeight + margin;

  const racksTop = margin + headerHeight;
  const dockWallY = racksTop + fieldHeight;
  const buildingBottom = dockWallY + dockWallHeight;
  const officeWidth = Math.min(72, fieldWidth * 0.3);
  const dockCountSafe = Math.max(1, dockCount || 1);
  const doorWidth = Math.min(22, (fieldWidth / dockCountSafe) * 0.55);
  const conveyorX = margin + fieldWidth / 2;
  const conveyorPath = `M ${conveyorX} ${dockWallY} L ${conveyorX} ${racksTop}`;
  const showAisleLabels = maxAisle <= 30;

  return (
    <div style={{ marginTop: 18 }}>
      <div className="field-label">Building floor plan</div>
      <svg
        viewBox={`0 0 ${totalWidth} ${totalHeight}`}
        style={{ width: "100%", height: "auto", maxHeight: 460, background: "var(--panel-2)", borderRadius: 10, border: "1px solid var(--line)" }}
      >
        {/* Building outline (office header + racking + dock wall) */}
        <rect x={margin - 4} y={margin - 4} width={fieldWidth + 8} height={buildingBottom - margin + 8} fill="none" stroke="var(--line)" strokeWidth={2} rx={4} />

        {/* Office corner */}
        <rect x={margin} y={margin} width={officeWidth} height={headerHeight - 6} fill="var(--panel)" stroke="var(--line)" strokeWidth={1} />
        <text x={margin + officeWidth / 2} y={margin + (headerHeight - 6) / 2} textAnchor="middle" fontSize="7" fill="var(--text-dim)" dominantBaseline="middle">OFFICE</text>

        {/* Conveyor spine: roller ticks + an animated flow marker */}
        <path d={conveyorPath} stroke="var(--teal)" strokeWidth={4} fill="none" opacity={0.3} />
        {Array.from({ length: Math.floor(fieldHeight / 9) }, (_, i) => (
          <line key={i} x1={conveyorX - 5} y1={dockWallY - i * 9} x2={conveyorX + 5} y2={dockWallY - i * 9} stroke="var(--teal)" strokeWidth={1} opacity={0.4} />
        ))}
        <circle r={3} fill="var(--teal)">
          <animateMotion dur="3s" repeatCount="indefinite" path={conveyorPath} />
        </circle>

        {/* Rack rows, one per aisle, bins stacked from the dock wall outward */}
        {Array.from({ length: maxAisle }, (_, a) => {
          const x = margin + a * (rackWidth + aisleGap);
          return (
            <g key={a}>
              {showAisleLabels && (
                <text x={x + rackWidth / 2} y={racksTop - 4} textAnchor="middle" fontSize="6" fill="var(--text-dim)">{a + 1}</text>
              )}
              {Array.from({ length: maxBin }, (_, b) => {
                const key = `${a + 1}-${b + 1}`;
                const cell = cells.get(key);
                const y = dockWallY - (b + 1) * binHeight;
                return (
                  <rect
                    key={b}
                    x={x}
                    y={y}
                    width={rackWidth}
                    height={binHeight - 1}
                    fill={cell ? lerpColor("#ff7a29", "#1d2430", cell.t) : "var(--line)"}
                    stroke={selected?.key === key ? "var(--text)" : "var(--bg)"}
                    strokeWidth={selected?.key === key ? 1.5 : 0.5}
                    style={{ cursor: cell ? "pointer" : "default" }}
                    onClick={() => cell && setSelected({ key, tooltip: cell.tooltip })}
                  >
                    <title>{cell ? cell.tooltip : "empty"}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}

        {/* Dock wall, door markers, and trailers backed up to each door */}
        <rect x={margin} y={dockWallY} width={fieldWidth} height={dockWallHeight} fill="var(--panel)" stroke="var(--line)" strokeWidth={1} />
        <text x={margin + fieldWidth / 2} y={dockWallY + dockWallHeight / 2} textAnchor="middle" fontSize="8" fill="var(--text-dim)" dominantBaseline="middle">
          DOCK DOORS ({dockCountSafe})
        </text>
        {Array.from({ length: dockCountSafe }, (_, d) => {
          const doorX = margin + (fieldWidth / dockCountSafe) * (d + 0.5) - doorWidth / 2;
          return (
            <g key={d}>
              <rect x={doorX} y={dockWallY - 2} width={doorWidth} height={4} fill="var(--teal)" rx={1} />
              <rect x={doorX - 2} y={buildingBottom + 3} width={doorWidth + 4} height={truckHeight - 5} fill="var(--panel-2)" stroke="var(--slate)" strokeWidth={1} rx={2} />
              <line x1={doorX + doorWidth / 2} y1={buildingBottom + 3} x2={doorX + doorWidth / 2} y2={buildingBottom + truckHeight - 2} stroke="var(--slate)" strokeWidth={0.5} />
            </g>
          );
        })}
      </svg>
      {selected && (
        <div className="panel" style={{ marginTop: 8, padding: "8px 12px", fontSize: 12 }}>
          {selected.tooltip}
        </div>
      )}
    </div>
  );
}

// Live 2D preview of the current warehouse layout -- colored by distance
// from dock, so switching between the standard template / builder /
// upload options is visible immediately rather than just as numbers.
function WarehouseGrid({ locations, dockCount }) {
  if (!locations.length) return null;
  const maxAisle = Math.max(...locations.map((l) => l.aisle));
  const maxBin = Math.max(...locations.map((l) => l.bin));
  const distances = locations.map((l) => l.distance);
  const minD = Math.min(...distances);
  const range = Math.max(...distances) - minD || 1;
  // Locations now span 4 racking levels per (aisle, bay); the floor plan
  // shows the best (closest) level per bay, so the preview reads as a
  // bird's-eye view of the building.
  const cells = new Map();
  for (const l of locations) {
    const key = `${l.aisle}-${l.bin}`;
    const t = (l.distance - minD) / range;
    const prev = cells.get(key);
    if (!prev || t < prev.t) cells.set(key, { t, tooltip: `${l.id} — ${l.distance} ft from dock` });
  }

  return (
    <div style={{ marginTop: 18 }}>
      <div className="field-label">Warehouse layout preview</div>
      <HeatmapGrid maxAisle={maxAisle} maxBin={maxBin} cells={cells} locationCount={locations.length} legendLeft="Closer to dock" legendRight="Farther from dock" />
      <WarehouseFloorPlan maxAisle={maxAisle} maxBin={maxBin} dockCount={dockCount} cells={cells} />
    </div>
  );
}

// Post-run heatmap: colors each bin by the velocity of whichever SKU
// landed there, so the difference between random placement and
// velocity-sorted placement is visible on the actual floor plan, not just
// as an aggregate cost number.
function AssignmentHeatmap({ locations, assignments, dockCount, title }) {
  const maxAisle = Math.max(...locations.map((l) => l.aisle));
  const maxBin = Math.max(...locations.map((l) => l.bin));
  const locById = new Map(locations.map((l) => [l.id, l]));
  const maxV = Math.max(...assignments.map((a) => a.velocity)) || 1;
  // Locations span 4 racking levels per (aisle, bay); the floor plan colors
  // each bay by the fastest SKU slotted into any of its levels, so the
  // velocity pattern reads at a glance.
  const cells = new Map();
  for (const a of assignments) {
    const loc = locById.get(a.location);
    if (!loc) continue;
    const key = `${loc.aisle}-${loc.bin}`;
    const prev = cells.get(key);
    if (!prev || a.velocity > prev.velocity) {
      cells.set(key, { t: 1 - a.velocity / maxV, velocity: a.velocity, tooltip: `${a.sku} — ${a.velocity} picks/day @ ${loc.id}` });
    }
  }
  return (
    <div>
      <div className="field-label">{title}</div>
      <HeatmapGrid maxAisle={maxAisle} maxBin={maxBin} cells={cells} locationCount={locations.length} legendLeft="High velocity" legendRight="Low velocity" />
      <WarehouseFloorPlan maxAisle={maxAisle} maxBin={maxBin} dockCount={dockCount} cells={cells} />
    </div>
  );
}

// Runs side by side, same underlying data -- lets a user see the tradeoff
// between presets before committing to one, rather than only ever seeing
// whichever preset happens to be selected. Column headers double as
// selectors: clicking one instantly swaps the detailed view above to that
// preset's already-computed result (no re-run needed).
function PresetComparisonTable({
  presetResults,
  activePreset,
  onSelect,
  title = "Compare presets",
  description = "Same data, run under each preset — click a column to switch the detailed view above to that option.",
}) {
  if (!presetResults) return null;
  const names = Object.keys(presetResults);
  const anySpace = names.some((n) => presetResults[n].metrics.optimized.spaceUtilizationPct != null);
  const anyMoved = names.some((n) => presetResults[n].metrics.optimized.skusMoved != null);

  const rows = [
    { label: "Travel cost reduction", get: (r) => `${r.improvementPct.toFixed(1)}%` },
    { label: "Labor time reduction", get: (r) => `${pctReduction(r.metrics.baseline.laborTime, r.metrics.optimized.laborTime).toFixed(1)}%` },
    { label: "Replenishment effort reduction", get: (r) => `${pctReduction(r.metrics.baseline.replenishmentEffort, r.metrics.optimized.replenishmentEffort).toFixed(1)}%` },
    { label: "Congestion index", get: (r) => `${r.metrics.optimized.congestionIndex.toFixed(2)}×` },
    ...(anySpace ? [{ label: "Space utilization", get: (r) => (r.metrics.optimized.spaceUtilizationPct != null ? `${r.metrics.optimized.spaceUtilizationPct.toFixed(0)}%` : "—") }] : []),
    ...(anyMoved ? [{ label: "SKUs moved", get: (r) => (r.metrics.optimized.skusMoved != null ? `${r.metrics.optimized.skusMoved.toLocaleString()} of ${r.metrics.optimized.skusWithCurrentLocation.toLocaleString()}` : "—") }] : []),
  ];

  return (
    <div style={{ marginTop: 20 }}>
      <div className="field-label">{title}</div>
      <p style={{ color: "var(--text-dim)", fontSize: 12, marginBottom: 10 }}>{description}</p>
      <div className="table-wrap">
        <table className="assign-table">
          <thead>
            <tr>
              <th>KPI</th>
              {names.map((name) => (
                <th
                  key={name}
                  style={onSelect ? { cursor: "pointer", color: name === activePreset ? "var(--accent)" : undefined } : undefined}
                  onClick={onSelect ? () => onSelect(name) : undefined}
                >
                  {name}{name === activePreset ? " ●" : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td style={{ color: "var(--text-dim)" }}>{row.label}</td>
                {names.map((name) => (
                  <td key={name}>{row.get(presetResults[name])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function downloadAssignmentsCsv(assignments, skus) {
  const byId = new Map((skus || []).map((s) => [s.id, s]));
  const header = "sku,product,category,abc_class,picks_per_day,location,distance_ft\n";
  const rows = assignments.map((a) => {
    const s = byId.get(a.sku) || {};
    const name = (s.name || "").replace(/"/g, '""');
    return `${a.sku},"${name}",${s.category || ""},${s.abcClass || ""},${a.velocity},${a.location},${a.distance}`;
  }).join("\n");
  const blob = new Blob([header + rows], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "slotting_assignment.csv";
  link.click();
  URL.revokeObjectURL(url);
}

// Classic ABC/Pareto curve: cumulative % of order volume vs cumulative %
// of SKUs, ranked by velocity descending. Downsampled to a fixed number of
// points so it stays fast for large uploads. `evenPct` is the diagonal a
// perfectly even (non-skewed) demand distribution would trace, plotted
// alongside for visual contrast.
function computeParetoCurve(skus, points = 60) {
  const sorted = [...skus].sort((a, b) => b.velocity - a.velocity);
  const total = sorted.reduce((s, x) => s + x.velocity, 0) || 1;
  const n = sorted.length;
  const step = Math.max(1, Math.floor(n / points));
  const data = [{ skuPct: 0, volumePct: 0, evenPct: 0 }];
  let cum = 0;
  for (let i = 0; i < n; i++) {
    cum += sorted[i].velocity;
    if ((i + 1) % step === 0 || i === n - 1) {
      const skuPct = Math.round(((i + 1) / n) * 1000) / 10;
      data.push({ skuPct, volumePct: Math.round((cum / total) * 1000) / 10, evenPct: skuPct });
    }
  }
  return data;
}

function DemandConcentrationChart({ skus }) {
  if (skus.length < 5) return null;
  const curve = computeParetoCurve(skus);
  const top20 = (curve.find((p) => p.skuPct >= 20) || curve[curve.length - 1]).volumePct;

  return (
    <div style={{ marginTop: 18 }}>
      <div className="field-label">Demand concentration</div>
      <div className="method-tag">
        <TrendingDown size={12} /> Top 20% of SKUs drive {top20}% of total order volume
      </div>
      <div style={{ height: 200, marginTop: 12 }}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={curve} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#2a3341" vertical={false} />
            <XAxis dataKey="skuPct" tick={{ fill: "#94a0b2", fontSize: 11 }} axisLine={{ stroke: "#2a3341" }} tickLine={false} tickFormatter={(v) => `${v}%`} />
            <YAxis tick={{ fill: "#94a0b2", fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `${v}%`} />
            <Tooltip
              contentStyle={{ background: "#1d2430", border: "1px solid #2a3341", borderRadius: 8, fontSize: 12 }}
              labelStyle={{ color: "#e9ecf1" }}
              formatter={(value, name) => [`${value}%`, name === "volumePct" ? "Cumulative volume" : "Even distribution"]}
              labelFormatter={(v) => `Top ${v}% of SKUs`}
            />
            <Area type="monotone" dataKey="volumePct" stroke="#ff7a29" fill="#ff7a2933" strokeWidth={2} />
            <Line type="linear" dataKey="evenPct" stroke="#7c8798" strokeDasharray="4 4" dot={false} strokeWidth={1} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <p style={{ color: "var(--text-dim)", fontSize: 11, marginTop: 4 }}>
        Orange = actual cumulative order volume by SKU rank (busiest first). Dashed line = what evenly-distributed
        demand would look like — the bigger the gap, the more velocity-based slotting matters for this dataset.
      </p>
    </div>
  );
}

export default function Simulator({ user }) {
  const [step, setStep] = useState(0);
  const [tierKey, setTierKey] = useState("mid");

  const [skuSource, setSkuSource] = useState("default"); // default | upload
  const [skus, setSkus] = useState(null);
  const [skuFileName, setSkuFileName] = useState(null);
  const [skuError, setSkuError] = useState(null);
  const [skuParsing, setSkuParsing] = useState(false);

  const [layoutSource, setLayoutSource] = useState("default"); // default | builder | upload
  const [layout, setLayout] = useState(null);
  const [layoutFileName, setLayoutFileName] = useState(null);
  const [layoutError, setLayoutError] = useState(null);
  const [layoutParsing, setLayoutParsing] = useState(false);
  const [builderAisles, setBuilderAisles] = useState(TIERS.mid.aisles);
  const [builderBins, setBuilderBins] = useState(TIERS.mid.binsPerAisle);
  const [builderDocks, setBuilderDocks] = useState(TIERS.mid.dockCount);

  const [presetName, setPresetName] = useState("Simple");
  const [weights, setWeights] = useState(WEIGHT_PRESETS.Simple);
  const [showFineTune, setShowFineTune] = useState(false);
  const [orders, setOrders] = useState(null);
  const [ordersFileName, setOrdersFileName] = useState(null);
  const [ordersError, setOrdersError] = useState(null);
  const [ordersParsing, setOrdersParsing] = useState(false);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [presetResults, setPresetResults] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const [scenarioType, setScenarioType] = useState("demandChange"); // demandChange | zoneDedication
  const [scenarioTarget, setScenarioTarget] = useState("all");
  const [scenarioMultiplier, setScenarioMultiplier] = useState(2);
  const [scenarioAisleCount, setScenarioAisleCount] = useState(1);
  const [scenarioCategory, setScenarioCategory] = useState("");
  const [scenarioResult, setScenarioResult] = useState(null);
  const [scenarioRunning, setScenarioRunning] = useState(false);

  const [tradeoffAssumptions, setTradeoffAssumptions] = useState(DEFAULT_TRADEOFF_ASSUMPTIONS);
  const [showAssumptions, setShowAssumptions] = useState(false);

  const tier = TIERS[tierKey];
  const skuFileRef = useRef(null);
  const layoutFileRef = useRef(null);
  const ordersFileRef = useRef(null);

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

  const effectiveSkus = skuSource === "upload" && skus ? skus : generateSkus(tier.skuCount, tierKey.length + 42, tier.ordersPerDay);
  const effectiveLayout =
    layoutSource === "upload" && layout
      ? layout
      : layoutSource === "builder"
      ? generateWarehouse(builderAisles, builderBins, builderDocks)
      : generateWarehouse(tier.aisles, tier.binsPerAisle, tier.dockCount);

  const activeFactorLabels = result
    ? Object.entries(WEIGHT_LABELS).filter(([key]) => (result.weights?.[key] ?? 0) > 0).map(([, label]) => label)
    : [];

  function handleSkuUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSkuError(null);
    setSkuParsing(true);
    parseSpreadsheetFile(file)
      .then((rows) => {
        setSkuParsing(false);
        const parsed = parseUploadedSkus(rows);
        if (!parsed) {
          setSkuError("Couldn't find a SKU/product id column. Common names like sku, product_id, or StockCode are recognized automatically.");
          return;
        }
        setSkus(parsed);
        setSkuFileName(file.name);
        setTierKey(pickTierForSkuCount(parsed.length));
      })
      .catch(() => {
        setSkuParsing(false);
        setSkuError("Couldn't read that file.");
      });
  }

  function handleLayoutUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLayoutError(null);
    setLayoutParsing(true);
    parseSpreadsheetFile(file)
      .then((rows) => {
        setLayoutParsing(false);
        const parsed = parseUploadedLayout(rows);
        if (!parsed) {
          setLayoutError("Couldn't find a location id column. Include location_id, and optionally aisle, bin, distance.");
          return;
        }
        setLayout(parsed);
        setLayoutFileName(file.name);
      })
      .catch(() => {
        setLayoutParsing(false);
        setLayoutError("Couldn't read that file.");
      });
  }

  function handleOrdersUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setOrdersError(null);
    setOrdersParsing(true);
    parseSpreadsheetFile(file)
      .then((rows) => {
        setOrdersParsing(false);
        const parsed = parseHistoricalOrders(rows);
        if (!parsed) {
          setOrdersError("Couldn't find an order id column and a SKU column.");
          return;
        }
        setOrders(parsed);
        setOrdersFileName(file.name);
      })
      .catch(() => {
        setOrdersParsing(false);
        setOrdersError("Couldn't read that file.");
      });
  }

  async function runSimulation() {
    setRunning(true);
    setResult(null);
    await new Promise((r) => setTimeout(r, 700)); // let the UI show the "running" state
    const affinity = orders ? computeAffinity(orders) : new Map();

    // Runs every named preset (plus the current custom weights, if the
    // user fine-tuned away from a preset) on the same data, so results
    // can be compared side by side instead of only seeing the one
    // currently selected.
    const weightsToRun = { ...WEIGHT_PRESETS };
    if (presetName === "Custom") weightsToRun.Custom = weights;
    const allResults = {};
    for (const [name, w] of Object.entries(weightsToRun)) {
      allResults[name] = runOptimization(effectiveSkus, effectiveLayout, { weights: w, affinity });
    }
    setPresetResults(allResults);

    const res = allResults[presetName];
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
    try {
      // Handoff for the Digital twin page -- it has no access to this
      // component's local state, so the last plan is persisted the same
      // way run history already is.
      await storage.set(
        "slotting_last_result",
        JSON.stringify({ assignments: res.assignments, locations: effectiveLayout, metrics: res.metrics, tier: tier.label })
      );
    } catch (e) {
      // best-effort
    }
    logSimulationRun({
      tier: tier.label,
      skuCount: res.n,
      locations: effectiveLayout.length,
      improvementPct: res.improvementPct,
      userEmail: user?.email,
    });
  }

  // Instantly swap the detailed view to an already-computed preset result
  // (from the comparison table) without re-running the optimization.
  function switchToPreset(name) {
    if (!presetResults?.[name]) return;
    setPresetName(name);
    if (WEIGHT_PRESETS[name]) setWeights(WEIGHT_PRESETS[name]);
    setResult(presetResults[name]);
  }

  const availableCategories = [...new Set(effectiveSkus.map((s) => s.category).filter(Boolean))];

  async function runScenario() {
    setScenarioRunning(true);
    setScenarioResult(null);
    await new Promise((r) => setTimeout(r, 400));
    const scenario =
      scenarioType === "demandChange"
        ? { type: "demandChange", target: scenarioTarget, multiplier: scenarioMultiplier }
        : { type: "zoneDedication", aisleCount: scenarioAisleCount, category: scenarioCategory || "reserved" };
    const { skus: scenarioSkus, locations: scenarioLocations } = applyScenario(effectiveSkus, effectiveLayout, scenario);
    const affinity = orders ? computeAffinity(orders) : new Map();
    const res = runOptimization(scenarioSkus, scenarioLocations, { weights, affinity });
    setScenarioResult(res);
    setScenarioRunning(false);
  }

  const scenarioCategoryHasNoMatches =
    scenarioType === "zoneDedication" &&
    scenarioResult &&
    !effectiveSkus.some((s) => s.category === (scenarioCategory || "reserved"));

  const tradeoffReport = result ? computeTradeoffReport(result, tradeoffAssumptions) : null;

  return (
    <>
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
                    <div className="tier-stat"><span>Aisles × bays × levels</span><span>{t.aisles} × {t.binsPerAisle} × 4</span></div>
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
                  A realistic catalog of {tier.skuCount.toLocaleString()} products — real product types with dimensions,
                  weights, and ABC velocity classes — with a Zipf-like demand skew (a small share of SKUs driving most
                  picks), the same shape seen in public retail datasets such as Instacart Market Basket, M5 / Walmart,
                  and UCI Online Retail. It is a realistic model, not real data from any company.
                </p>
              )}

              {skuSource === "upload" && (
                <div>
                  <div className={`upload-zone ${skuFileName ? "has-file" : ""}`}>
                    {skuParsing
                      ? "Parsing…"
                      : skuFileName
                      ? `Loaded: ${skuFileName} (${skus?.length.toLocaleString()} SKUs)`
                      : "CSV or Excel (.xlsx) with a SKU/product id column (e.g. sku, product_id, StockCode) and optionally a quantity/order-count column. Raw transaction-level exports work too — repeated SKUs are totaled automatically."}
                    <div style={{ marginTop: 10 }}>
                      <button className="btn" onClick={() => skuFileRef.current?.click()} disabled={skuParsing}>Choose file</button>
                      <input ref={skuFileRef} type="file" accept=".csv,.xlsx,.xls" style={{ display: "none" }} onChange={handleSkuUpload} />
                    </div>
                  </div>
                  {skuError && <div className="error-text"><AlertTriangle size={13} /> {skuError}</div>}
                  {skuFileName && !skuError && (
                    <p style={{ color: "var(--text-dim)", fontSize: 12, marginTop: 8 }}>
                      Operation size set to <strong style={{ color: "var(--text)" }}>{tier.label}</strong> to fit all {skus?.length.toLocaleString()} SKUs.
                    </p>
                  )}
                </div>
              )}

              <DemandConcentrationChart skus={effectiveSkus} />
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
                  {tier.aisles} aisles × {tier.binsPerAisle} bays × 4 racking levels (L1 floor, L2–L3 golden zone, L4 top),{" "}
                  {tier.dockCount} dock door{tier.dockCount > 1 ? "s" : ""} on the front wall — a standard fulfillment-center
                  layout, {layoutSummary(tier.aisles, tier.binsPerAisle, tier.dockCount).toLocaleString()} pick faces, travel
                  distance in feet. Bay width 8 ft, 12 ft pick aisle, rack height 12 ft.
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
                    {builderAisles * builderBins * 4} total pick faces (aisles × bays × 4 levels). Distance from dock is
                    modeled in feet from cross-aisle travel plus in-aisle depth, with a level-access allowance (golden
                    zone L2–L3 free; floor level and top level cost extra).
                  </p>
                </div>
              )}

              {layoutSource === "upload" && (
                <div>
                  <div className={`upload-zone ${layoutFileName ? "has-file" : ""}`}>
                    {layoutParsing
                      ? "Parsing…"
                      : layoutFileName
                      ? `Loaded: ${layoutFileName} (${layout?.length.toLocaleString()} locations)`
                      : "CSV or Excel (.xlsx) with location_id, and optionally aisle, bin, level, distance_from_dock (ft), max_weight, capacity, zone."}
                    <div style={{ marginTop: 10 }}>
                      <button className="btn" onClick={() => layoutFileRef.current?.click()} disabled={layoutParsing}>Choose file</button>
                      <input ref={layoutFileRef} type="file" accept=".csv,.xlsx,.xls" style={{ display: "none" }} onChange={handleLayoutUpload} />
                    </div>
                  </div>
                  {layoutError && <div className="error-text"><AlertTriangle size={13} /> {layoutError}</div>}
                  {!layoutError && !layout && <p style={{ color: "var(--text-dim)", fontSize: 12, marginTop: 8 }}>No distance column? We'll estimate it from row order.</p>}
                </div>
              )}

              <WarehouseGrid locations={effectiveLayout} dockCount={tier.dockCount} />
            </Card>
          )}

          {step === 3 && (
            <Card>
              <div className="field-label">Optimization objectives</div>
              <p style={{ color: "var(--text-dim)", fontSize: 13, marginBottom: 12 }}>
                The default (Simple) reproduces pure velocity-vs-distance slotting. Pick a preset for a
                quick change, or fine-tune individual weights below. Slotting rules are always enforced:
                fast movers go to the golden zone (L2–L3, ergonomic height), heavy and bulky items stay low
                (per-level weight/volume caps), and same-category SKUs cluster in nearby aisles.
              </p>
              <div className="option-row">
                {Object.keys(WEIGHT_PRESETS).map((name) => (
                  <div
                    key={name}
                    className={`option-btn ${presetName === name ? "active" : ""}`}
                    onClick={() => {
                      setPresetName(name);
                      setWeights(WEIGHT_PRESETS[name]);
                    }}
                  >
                    <Sparkles size={14} /> {name}
                  </div>
                ))}
              </div>

              <button className="btn" onClick={() => setShowFineTune((v) => !v)} style={{ marginTop: 6 }}>
                <Gauge size={14} /> {showFineTune ? "Hide" : "Fine-tune"} weights
              </button>

              {showFineTune && (
                <div style={{ marginTop: 14 }}>
                  {Object.keys(WEIGHT_LABELS).map((key) => (
                    <div key={key} style={{ marginBottom: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                        <label className="field-label" style={{ marginBottom: 0 }}>{WEIGHT_LABELS[key]}</label>
                        <span className="mono" style={{ fontSize: 12, color: "var(--text-dim)" }}>{weights[key].toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="2"
                        step="0.1"
                        value={weights[key]}
                        onChange={(e) => {
                          setPresetName("Custom");
                          setWeights((w) => ({ ...w, [key]: Number(e.target.value) }));
                        }}
                        style={{ width: "100%" }}
                      />
                    </div>
                  ))}
                </div>
              )}

              <div className="field-label" style={{ marginTop: 18 }}>Historical orders (optional)</div>
              <p style={{ color: "var(--text-dim)", fontSize: 12, marginBottom: 10 }}>
                Order-line data (order id + SKU columns) lets the model cluster SKUs that are frequently
                ordered together, on top of whatever weights are set above.
              </p>
              <div className={`upload-zone ${ordersFileName ? "has-file" : ""}`}>
                {ordersParsing
                  ? "Parsing…"
                  : ordersFileName
                  ? `Loaded: ${ordersFileName} (${orders?.length.toLocaleString()} order lines)`
                  : "CSV or Excel (.xlsx) with an order id column and a SKU column."}
                <div style={{ marginTop: 10 }}>
                  <button className="btn" onClick={() => ordersFileRef.current?.click()} disabled={ordersParsing}>Choose file</button>
                  <input ref={ordersFileRef} type="file" accept=".csv,.xlsx,.xls" style={{ display: "none" }} onChange={handleOrdersUpload} />
                </div>
              </div>
              {ordersError && <div className="error-text"><AlertTriangle size={13} /> {ordersError}</div>}
            </Card>
          )}

          {step === 4 && (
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
                  <div className="panel" style={{ marginBottom: 16, borderColor: "var(--accent)" }}>
                    <div className="field-label">Recommendation</div>
                    <p style={{ fontSize: 14, lineHeight: 1.7 }}>
                      {tradeoffReport.skusMoved != null ? (
                        <>Move <strong style={{ color: "var(--accent)" }}>{tradeoffReport.skusMoved.toLocaleString()} of {tradeoffReport.skusWithCurrentLocation.toLocaleString()} SKUs</strong> to their new locations. </>
                      ) : (
                        <>This is an initial slotting plan — upload current locations (Demand data step) to also see relocation effort and payback. </>
                      )}
                      Estimated <strong style={{ color: "var(--teal)" }}>{tradeoffReport.travelReductionPct.toFixed(0)}%</strong> walking reduction,{" "}
                      <strong style={{ color: "var(--teal)" }}>{tradeoffReport.laborReductionPct.toFixed(0)}%</strong> picking time reduction
                      {tradeoffReport.hoursSavedPerPeriod > 0 && (
                        <> — about <strong>{tradeoffReport.hoursSavedPerPeriod.toFixed(1)} labor-hours</strong> (~${tradeoffReport.dollarsSavedPerPeriod.toFixed(0)}) saved per {tradeoffAssumptions.periodLabel}</>
                      )}.
                      {tradeoffReport.relocationHours != null && (
                        <>
                          {" "}One-time relocation effort: <strong>~{tradeoffReport.relocationHours.toFixed(1)} labor-hours</strong> (~${tradeoffReport.relocationCost.toFixed(0)}).{" "}
                          {tradeoffReport.paybackPeriods != null ? (
                            <>Expected payback: <strong style={{ color: "var(--accent)" }}>~{tradeoffReport.paybackPeriods < 1 ? "under 1" : tradeoffReport.paybackPeriods.toFixed(1)} {tradeoffAssumptions.periodLabel}{tradeoffReport.paybackPeriods >= 2 ? "s" : ""}</strong>.</>
                          ) : (
                            <>Payback period not calculable at these assumptions (no net savings).</>
                          )}
                        </>
                      )}
                    </p>

                    <button className="btn" onClick={() => setShowAssumptions((v) => !v)} style={{ marginTop: 4 }}>
                      {showAssumptions ? "Hide" : "Adjust"} assumptions
                    </button>

                    {showAssumptions && (
                      <div className="num-row" style={{ gridTemplateColumns: "1fr 1fr 1fr 1fr", marginTop: 12 }}>
                        <div>
                          <label className="field-label">Seconds per foot (round-trip walk)</label>
                          <input
                            className="num-input"
                            type="number"
                            min="0.1"
                            step="0.1"
                            value={tradeoffAssumptions.secondsPerDistanceUnit}
                            onChange={(e) => setTradeoffAssumptions((a) => ({ ...a, secondsPerDistanceUnit: Number(e.target.value) || 0 }))}
                          />
                        </div>
                        <div>
                          <label className="field-label">Pick data is per</label>
                          <select
                            className="num-input"
                            value={tradeoffAssumptions.periodLabel}
                            onChange={(e) => setTradeoffAssumptions((a) => ({ ...a, periodLabel: e.target.value }))}
                          >
                            <option value="day">Day</option>
                            <option value="week">Week</option>
                            <option value="month">Month</option>
                          </select>
                        </div>
                        <div>
                          <label className="field-label">Labor cost / hour ($)</label>
                          <input
                            className="num-input"
                            type="number"
                            min="0"
                            step="1"
                            value={tradeoffAssumptions.laborCostPerHour}
                            onChange={(e) => setTradeoffAssumptions((a) => ({ ...a, laborCostPerHour: Number(e.target.value) || 0 }))}
                          />
                        </div>
                        <div>
                          <label className="field-label">Hours / SKU relocation</label>
                          <input
                            className="num-input"
                            type="number"
                            min="0"
                            step="0.05"
                            value={tradeoffAssumptions.hoursPerRelocation}
                            onChange={(e) => setTradeoffAssumptions((a) => ({ ...a, hoursPerRelocation: Number(e.target.value) || 0 }))}
                          />
                        </div>
                      </div>
                    )}
                    <p style={{ color: "var(--text-dim)", fontSize: 11, marginTop: 8 }}>
                      Walking/picking-time reductions are computed directly from this run. Hours, dollars, and payback
                      are estimates based on the assumptions above — adjust them to match your real warehouse.
                    </p>
                  </div>

                  <div className="stat-row">
                    <div className="stat-box hero">
                      <div className="label">Travel cost reduction</div>
                      <div className="value">{result.improvementPct.toFixed(1)}%</div>
                    </div>
                    <div className="stat-box">
                      <div className="label">Labor time reduction</div>
                      <div className="value" style={{ color: "var(--teal)", fontSize: 22 }}>
                        {pctReduction(result.metrics.baseline.laborTime, result.metrics.optimized.laborTime).toFixed(1)}%
                      </div>
                    </div>
                    <div className="stat-box">
                      <div className="label">Replenishment effort reduction</div>
                      <div className="value" style={{ color: "var(--teal)", fontSize: 22 }}>
                        {pctReduction(result.metrics.baseline.replenishmentEffort, result.metrics.optimized.replenishmentEffort).toFixed(1)}%
                      </div>
                    </div>
                    <div className="stat-box">
                      <div className="label">Congestion index</div>
                      <div className="value" style={{ color: result.metrics.optimized.congestionIndex <= 1.5 ? "var(--teal)" : "var(--accent)", fontSize: 22 }}>
                        {result.metrics.optimized.congestionIndex.toFixed(2)}×
                      </div>
                    </div>
                    {result.metrics.optimized.spaceUtilizationPct != null && (
                      <div className="stat-box">
                        <div className="label">Space utilization</div>
                        <div className="value" style={{ color: "var(--teal)", fontSize: 22 }}>{result.metrics.optimized.spaceUtilizationPct.toFixed(0)}%</div>
                      </div>
                    )}
                    {result.metrics.optimized.skusMoved != null && (
                      <div className="stat-box">
                        <div className="label">SKUs moved</div>
                        <div className="value" style={{ color: "var(--slate)", fontSize: 22 }}>
                          {result.metrics.optimized.skusMoved.toLocaleString()} <span style={{ fontSize: 13, color: "var(--text-dim)" }}>of {result.metrics.optimized.skusWithCurrentLocation.toLocaleString()}</span>
                        </div>
                      </div>
                    )}
                    <div className="stat-box">
                      <div className="label">Baseline cost</div>
                      <div className="value" style={{ color: "var(--slate)", fontSize: 20 }}>{Math.round(result.baselineCost).toLocaleString()}</div>
                    </div>
                    <div className="stat-box">
                      <div className="label">Optimized cost</div>
                      <div className="value" style={{ color: "var(--teal)", fontSize: 20 }}>{Math.round(result.optimizedCost).toLocaleString()}</div>
                    </div>
                  </div>
                  <p style={{ color: "var(--text-dim)", fontSize: 11, marginTop: 6 }}>
                    Congestion index: peak-aisle-load ÷ average-aisle-load — 1.00× means demand is perfectly spread
                    across aisles, higher means picks concentrate in fewer aisles.
                  </p>

                  <PresetComparisonTable presetResults={presetResults} activePreset={presetName} onSelect={switchToPreset} />

                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 14 }}>
                    {activeFactorLabels.length === 0 && !orders && (
                      <div className="method-tag" style={{ marginTop: 0 }}><Sparkles size={11} /> Simple (distance only)</div>
                    )}
                    {activeFactorLabels.map((label) => (
                      <div key={label} className="method-tag" style={{ marginTop: 0 }}><Sparkles size={11} /> {label}</div>
                    ))}
                    {orders && <div className="method-tag" style={{ marginTop: 0 }}><Sparkles size={11} /> Turn-affinity clustering</div>}
                    {result.excludedCount > 0 && (
                      <div className="method-tag" style={{ marginTop: 0, color: "#ff9b6a", borderColor: "#ff9b6a" }}>
                        <AlertTriangle size={11} /> {result.excludedCount.toLocaleString()} SKU{result.excludedCount === 1 ? "" : "s"} excluded by storage constraints
                      </div>
                    )}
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
                    Cost = Σ (SKU picks/day × distance from dock in feet). Lower is better — it's a standard proxy for aggregate picker travel.
                  </p>
                  <p style={{ color: "var(--text-dim)", fontSize: 11, marginTop: 8, fontStyle: "italic" }}>
                    About the data: the built-in catalog and layout are a realistic model of a standard fulfillment
                    center (real product types, dimensions, and weights; 4-level racking; travel in feet) — not real
                    data from any company. Upload your own order and layout files to run it on real data.
                  </p>

                  <div className="assignment-compare" style={{ marginTop: 20 }}>
                    <AssignmentHeatmap locations={effectiveLayout} assignments={result.baselineAssignments} dockCount={tier.dockCount} title="Generic putaway — bin by velocity" />
                    <AssignmentHeatmap locations={effectiveLayout} assignments={result.assignments} dockCount={tier.dockCount} title="Optimized — bin by velocity" />
                  </div>

                  <div style={{ marginTop: 20, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div className="field-label" style={{ marginBottom: 0 }}>
                      Assignment plan ({result.assignments.length.toLocaleString()} SKUs)
                    </div>
                    <button className="btn" onClick={() => downloadAssignmentsCsv(result.assignments, effectiveSkus)}>
                      <Download size={13} /> Download CSV
                    </button>
                  </div>
                  <div className="table-wrap">
                    <table className="assign-table">
                      <thead>
                        <tr>
                          <th>SKU</th>
                          <th>Product</th>
                          <th>Category</th>
                          <th>ABC</th>
                          <th>Picks / day</th>
                          <th>Location</th>
                          <th>Distance (ft)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.assignments.slice(0, 50).map((a) => {
                          const s = effectiveSkus.find((x) => x.id === a.sku);
                          return (
                            <tr key={a.sku}>
                              <td>{a.sku}</td>
                              <td>{s?.name || "—"}</td>
                              <td>{s?.category || "—"}</td>
                              <td>{s?.abcClass || "—"}</td>
                              <td>{a.velocity.toLocaleString()}</td>
                              <td>{a.location}</td>
                              <td>{a.distance} ft</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {result.assignments.length > 50 && (
                    <p style={{ color: "var(--text-dim)", fontSize: 11, marginTop: 6 }}>
                      Showing the top 50 highest-velocity SKUs of {result.assignments.length.toLocaleString()} — download the CSV for the full plan.
                    </p>
                  )}

                  <div style={{ marginTop: 24, borderTop: "1px solid var(--line)", paddingTop: 20 }}>
                    <div className="field-label">What-if scenario</div>
                    <p style={{ color: "var(--text-dim)", fontSize: 12, marginBottom: 10 }}>
                      Test a change against this same layout and settings, without overwriting your current result.
                    </p>
                    <div className="option-row">
                      <div className={`option-btn ${scenarioType === "demandChange" ? "active" : ""}`} onClick={() => setScenarioType("demandChange")}>
                        <TrendingDown size={14} /> Demand change
                      </div>
                      <div className={`option-btn ${scenarioType === "zoneDedication" ? "active" : ""}`} onClick={() => setScenarioType("zoneDedication")}>
                        <Warehouse size={14} /> Dedicate a zone
                      </div>
                    </div>

                    {scenarioType === "demandChange" && (
                      <div className="num-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
                        <div>
                          <label className="field-label">Apply to</label>
                          <select className="num-input" value={scenarioTarget} onChange={(e) => setScenarioTarget(e.target.value)}>
                            <option value="all">All SKUs (e.g. new customer onboarded)</option>
                            <option value="top10">Top 10% by velocity</option>
                            <option value="top25">Top 25% by velocity</option>
                            {availableCategories.map((c) => (
                              <option key={c} value={`category:${c}`}>Category: {c}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="field-label">Demand multiplier</label>
                          <input
                            className="num-input"
                            type="number"
                            min="0.1"
                            step="0.1"
                            value={scenarioMultiplier}
                            onChange={(e) => setScenarioMultiplier(Number(e.target.value) || 1)}
                          />
                        </div>
                      </div>
                    )}

                    {scenarioType === "zoneDedication" && (
                      <div className="num-row" style={{ gridTemplateColumns: "1fr 1fr" }}>
                        <div>
                          <label className="field-label">Aisles to reserve</label>
                          <input
                            className="num-input"
                            type="number"
                            min="1"
                            value={scenarioAisleCount}
                            onChange={(e) => setScenarioAisleCount(Number(e.target.value) || 1)}
                          />
                        </div>
                        <div>
                          <label className="field-label">Reserved for category</label>
                          <input
                            className="num-input"
                            placeholder="e.g. ecommerce"
                            value={scenarioCategory}
                            onChange={(e) => setScenarioCategory(e.target.value)}
                          />
                        </div>
                      </div>
                    )}

                    <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
                      <button className="btn btn-primary" onClick={runScenario} disabled={scenarioRunning}>
                        <Play size={13} /> {scenarioRunning ? "Running…" : "Run scenario"}
                      </button>
                      {scenarioResult && (
                        <button className="btn" onClick={() => setScenarioResult(null)}>Clear</button>
                      )}
                    </div>

                    {scenarioCategoryHasNoMatches && (
                      <div className="error-text">
                        <AlertTriangle size={13} /> No SKUs currently have category "{scenarioCategory || "reserved"}" — this zone will sit empty.
                      </div>
                    )}

                    {scenarioResult && (
                      <PresetComparisonTable
                        presetResults={{ Current: result, Scenario: scenarioResult }}
                        title="Scenario comparison"
                        description="How this change would affect the same KPIs, all else held equal."
                      />
                    )}
                  </div>
                </>
              )}
            </Card>
          )}

          <div className="nav-row">
            <button className="btn" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}>
              <ChevronLeft size={14} /> Back
            </button>
            {step < 4 && (
              <button className="btn btn-primary" onClick={() => setStep((s) => Math.min(4, s + 1))}>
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
    </>
  );
}
