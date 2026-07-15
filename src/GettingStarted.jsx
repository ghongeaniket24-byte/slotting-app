import { Gauge, Sparkles, TrendingDown } from "lucide-react";
import { TIERS } from "./Simulator.jsx";

export default function GettingStarted() {
  return (
    <>
      <div className="panel">
        <div className="field-label">What this is</div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
          This simulator compares two ways of assigning SKUs to warehouse bins:
          <strong style={{ color: "var(--text)" }}> generic putaway</strong> (arbitrary
          bin assignment — the default when there's no slotting strategy) against{" "}
          <strong style={{ color: "var(--text)" }}>demand-driven slotting</strong>, where
          high-velocity SKUs are placed closest to the dock. It's sized to your operation
          via the three tiers below.
        </p>
      </div>

      <div className="panel">
        <div className="field-label">How the comparison works</div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
          Both strategies are scored on the same cost function:
        </p>
        <div className="method-tag" style={{ marginTop: 8 }}>
          <TrendingDown size={12} /> Cost = Σ (SKU order velocity × distance from dock)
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
              <div className="tier-stat"><span>Aisles × bins</span><span>{t.aisles} × {t.binsPerAisle}</span></div>
              <div className="tier-stat"><span>Docks</span><span>{t.dockCount}</span></div>
              <div className="method-tag"><Sparkles size={12} /> {t.method}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="panel">
        <div className="field-label">Using the simulator</div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
          Head to <strong style={{ color: "var(--text)" }}>Simulator</strong> in the account
          menu and step through: pick an operation size, choose demand data (a generated
          sample, or upload your own order data as CSV), choose a warehouse layout (a
          standard template, a custom builder, or your own uploaded layout), then run the
          simulation to see the travel-cost reduction.
        </p>
      </div>
    </>
  );
}
