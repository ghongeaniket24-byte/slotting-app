import { Gauge, Sparkles, TrendingDown } from "lucide-react";
import { TIERS } from "./Simulator.jsx";

export default function GettingStarted() {
  return (
    <>
      <div className="panel">
        <div className="field-label">What this is</div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
          This simulator compares two ways of assigning SKUs to warehouse pick faces:
          <strong style={{ color: "var(--text)" }}> generic putaway</strong> (arbitrary
          assignment — the default when there's no slotting strategy) against{" "}
          <strong style={{ color: "var(--text)" }}>demand-driven slotting</strong>, where
          high-velocity SKUs are placed closest to the dock, in the ergonomic golden zone,
          and heavy items stay low. It's sized to your operation
          via the three tiers below.
        </p>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6, marginTop: 8 }}>
          The built-in data is a realistic model of a standard fulfillment center: real
          product types with dimensions and weights, 4-level racking (L1 floor, L2–L3 golden
          zone, L4 top), dock doors, and travel distance in feet — not real data from any
          company. Upload your own order and layout files to run it on real data.
        </p>
      </div>

      <div className="panel">
        <div className="field-label">How the comparison works</div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
          Both strategies are scored on the same cost function:
        </p>
        <div className="method-tag" style={{ marginTop: 8 }}>
          <TrendingDown size={12} /> Cost = Σ (SKU picks/day × distance from dock in feet)
        </div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, marginTop: 10, lineHeight: 1.6 }}>
          Lower is better — it's a standard proxy for aggregate picker travel. The baseline
          shuffles SKUs into bins at random; the optimized run sorts SKUs by velocity and
          bins by distance, so the busiest SKUs land in the closest locations.
        </p>
      </div>

      <div className="panel">
        <div className="field-label">Operation sizes</div>
        <div className="tier-grid">
          {Object.entries(TIERS).map(([key, t]) => (
            <div key={key} className="tier-card">
              <h3><Gauge size={15} color="var(--text-dim)" />{t.label}</h3>
              <p className="sub">{t.sub}</p>
              <div className="tier-stat"><span>SKUs</span><span>{t.skuCount.toLocaleString()}</span></div>
              <div className="tier-stat"><span>Orders / day</span><span>{t.ordersPerDay.toLocaleString()}</span></div>
              <div className="tier-stat"><span>Aisles × bays × levels</span><span>{t.aisles} × {t.binsPerAisle} × 4</span></div>
              <div className="tier-stat"><span>Docks</span><span>{t.dockCount}</span></div>
              <div className="method-tag"><Sparkles size={12} /> {t.method}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="panel">
        <div className="field-label">Using the simulator</div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
          Head to <strong style={{ color: "var(--text)" }}>Simulator</strong> in the sidebar
          and step through: pick an operation size, choose demand data (a generated
          sample, or upload your own order data as CSV), choose a warehouse layout (a
          standard template, a custom builder, or your own uploaded layout), then run the
          simulation to see the travel-cost reduction.
        </p>
      </div>
    </>
  );
}
