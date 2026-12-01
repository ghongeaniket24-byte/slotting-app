import { useState, useEffect } from "react";
import { Play, AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { storage } from "./storage.js";

const API_URL = import.meta.env.VITE_SIMULATION_API_URL || "http://localhost:8787";

const DEFAULT_SHIFT = { durationMinutes: 480, pickerCount: 4, pickerSpeed: 160, pickTimeSeconds: 20 };
const DEFAULT_REPLENISHMENT = { forkliftCount: 2, initialStock: 40, triggerQuantity: 10, restockQuantity: 30, replenishTimeSeconds: 90, sourceDistance: 30 };
const DEFAULT_ORDER_ARRIVAL = { totalOrders: 200, minItemsPerOrder: 1, maxItemsPerOrder: 3, randomSeed: 1 };

const TERMS = [
  { term: "Orders completed", def: "Orders whose every item was picked before the shift ended." },
  { term: "Orders backlogged", def: "Orders that arrived but never got assigned a picker before the shift ended — picker capacity ran out, not a data problem." },
  { term: "Avg order cycle time", def: "Average time from an order arriving to its last item being picked, across completed orders only." },
  { term: "Picker / forklift utilization", def: "% of total shift time that resource pool spent actively traveling, picking, or replenishing rather than idle." },
  { term: "Congestion index", def: "Peak concurrent aisle occupancy ÷ average concurrent aisle occupancy, time-weighted. 1.0× = picking activity spread evenly across aisles; higher = concentrated in fewer aisles at the same time." },
  { term: "Replenishment trips", def: "Completed forklift restocking runs — triggered when a location's simulated on-hand stock drops to or below the reorder trigger level you set." },
];

const MECHANICS = [
  "Orders arrive via a Poisson-process approximation (randomized gaps between arrivals) spread across the shift, with the count you set in \"Total orders this shift.\"",
  "Each order's items are sampled weighted by SKU velocity — busier SKUs show up in more orders, the same demand skew used everywhere else in this app.",
  "Picker travel time = the difference in distance-from-dock between successive stops ÷ picker speed — a scalar-distance proxy, not true 2D pathing, consistent with how distance is used throughout the app.",
  "Forklifts travel at a fixed 2× picker speed (not separately configurable, to keep the input list short) and only handle replenishment, not picking.",
  "Each picker finishes one order completely before starting the next — no batch picking across multiple orders at once.",
];

function numField(label, value, onChange, opts = {}) {
  return (
    <div>
      <label className="field-label">{label}</label>
      <input
        className="num-input"
        type="number"
        min={opts.min ?? 0}
        step={opts.step ?? 1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value) || 0)}
      />
    </div>
  );
}

export default function DigitalTwin() {
  const [plan, setPlan] = useState(null);
  const [planLoaded, setPlanLoaded] = useState(false);

  const [shift, setShift] = useState(DEFAULT_SHIFT);
  const [replenishment, setReplenishment] = useState(DEFAULT_REPLENISHMENT);
  const [orderArrival, setOrderArrival] = useState(DEFAULT_ORDER_ARRIVAL);

  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [showMethodology, setShowMethodology] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const res = await storage.get("slotting_last_result");
        if (res?.value) setPlan(JSON.parse(res.value));
      } catch (e) {
        // no plan yet -- fine
      } finally {
        setPlanLoaded(true);
      }
    })();
  }, []);

  async function runDigitalTwin() {
    if (!plan) return;
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(`${API_URL}/simulate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locations: plan.locations,
          assignments: plan.assignments,
          shift,
          replenishment,
          orderArrival,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `Simulation request failed (${res.status})`);
      }
      setResult(await res.json());
    } catch (e) {
      setError(e.message || "Couldn't reach the simulation service.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <>
      <div className="panel">
        <div className="field-label">Digital twin — shift simulation</div>
        <p style={{ color: "var(--text-dim)", fontSize: 13, lineHeight: 1.6 }}>
          Runs a real time-based simulation of a shift against your last slotting plan: orders arrive over time,
          pickers travel and pick, congestion emerges from concurrent aisle activity, and forklifts respond to
          replenishment triggers — rather than the static peak/average proxies shown on the Simulator results page.
        </p>

        {!planLoaded && <div className="empty-note">Loading your last plan…</div>}
        {planLoaded && !plan && (
          <div className="error-text"><AlertTriangle size={13} /> No plan found yet — run a simulation on the Simulator tab first.</div>
        )}
        {plan && (
          <p style={{ color: "var(--text-dim)", fontSize: 12 }}>
            Using the last plan from <strong style={{ color: "var(--text)" }}>{plan.tier}</strong> —{" "}
            {plan.assignments.length.toLocaleString()} SKUs across {plan.locations.length.toLocaleString()} locations.
          </p>
        )}

        <button className="btn" onClick={() => setShowMethodology((v) => !v)} style={{ marginTop: 10 }}>
          {showMethodology ? <ChevronUp size={13} /> : <ChevronDown size={13} />} How this works &amp; what the terms mean
        </button>
        {showMethodology && (
          <div style={{ marginTop: 12 }}>
            <div className="field-label">Simulation mechanics</div>
            <ul style={{ margin: "0 0 14px", paddingLeft: 18, color: "var(--text-dim)", fontSize: 12, lineHeight: 1.7 }}>
              {MECHANICS.map((m) => <li key={m}>{m}</li>)}
            </ul>
            <div className="field-label">Terms</div>
            {TERMS.map((t) => (
              <div key={t.term} style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>{t.term}</div>
                <div style={{ fontSize: 12, color: "var(--text-dim)" }}>{t.def}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      {plan && (
        <div className="panel">
          <div className="field-label">Shift</div>
          <div className="num-row">
            {numField("Duration (minutes)", shift.durationMinutes, (v) => setShift((s) => ({ ...s, durationMinutes: v })), { min: 30 })}
            {numField("Pickers", shift.pickerCount, (v) => setShift((s) => ({ ...s, pickerCount: v })), { min: 1 })}
            {numField("Picker speed (ft/min)", shift.pickerSpeed, (v) => setShift((s) => ({ ...s, pickerSpeed: v })), { min: 1 })}
          </div>
          <div className="num-row" style={{ marginTop: 12 }}>
            {numField("Pick time (seconds)", shift.pickTimeSeconds, (v) => setShift((s) => ({ ...s, pickTimeSeconds: v })), { min: 1 })}
            {numField("Total orders this shift", orderArrival.totalOrders, (v) => setOrderArrival((o) => ({ ...o, totalOrders: v })), { min: 1 })}
            {numField("Max items / order", orderArrival.maxItemsPerOrder, (v) => setOrderArrival((o) => ({ ...o, maxItemsPerOrder: v })), { min: 1 })}
          </div>

          <div className="field-label" style={{ marginTop: 18 }}>Replenishment</div>
          <div className="num-row">
            {numField("Forklifts", replenishment.forkliftCount, (v) => setReplenishment((r) => ({ ...r, forkliftCount: v })), { min: 1 })}
            {numField("Initial stock / location", replenishment.initialStock, (v) => setReplenishment((r) => ({ ...r, initialStock: v })), { min: 1 })}
            {numField("Reorder trigger level", replenishment.triggerQuantity, (v) => setReplenishment((r) => ({ ...r, triggerQuantity: v })), { min: 0 })}
          </div>
          <div className="num-row" style={{ marginTop: 12 }}>
            {numField("Restock quantity", replenishment.restockQuantity, (v) => setReplenishment((r) => ({ ...r, restockQuantity: v })), { min: 1 })}
            {numField("Replenish time (seconds)", replenishment.replenishTimeSeconds, (v) => setReplenishment((r) => ({ ...r, replenishTimeSeconds: v })), { min: 1 })}
            {numField("Source distance (ft from dock)", replenishment.sourceDistance, (v) => setReplenishment((r) => ({ ...r, sourceDistance: v })), { min: 0 })}
          </div>

          <button className="btn btn-primary" onClick={runDigitalTwin} disabled={running} style={{ marginTop: 18 }}>
            <Play size={14} /> {running ? "Simulating…" : "Run digital twin simulation"}
          </button>
          {running && <div className="running-note"><div className="spin" /> Stepping through the shift, order by order…</div>}
          {error && <div className="error-text"><AlertTriangle size={13} /> {error}</div>}

          {result && !running && (
            <>
              <div className="stat-row">
                <div className="stat-box hero">
                  <div className="label">Orders completed</div>
                  <div className="value">{result.ordersCompleted.toLocaleString()}</div>
                </div>
                <div className="stat-box">
                  <div className="label">Orders backlogged</div>
                  <div className="value" style={{ color: result.ordersBacklogged > 0 ? "var(--accent)" : "var(--teal)", fontSize: 22 }}>
                    {result.ordersBacklogged.toLocaleString()}
                  </div>
                </div>
                <div className="stat-box">
                  <div className="label">Avg order cycle time</div>
                  <div className="value" style={{ fontSize: 22 }}>{result.avgOrderCycleTimeMinutes.toFixed(1)} min</div>
                </div>
                <div className="stat-box">
                  <div className="label">Picker utilization</div>
                  <div className="value" style={{ fontSize: 22 }}>{result.pickerUtilizationPct.toFixed(0)}%</div>
                </div>
                <div className="stat-box">
                  <div className="label">Forklift utilization</div>
                  <div className="value" style={{ fontSize: 22 }}>{result.forkliftUtilizationPct.toFixed(0)}%</div>
                </div>
                <div className="stat-box">
                  <div className="label">Replenishment trips</div>
                  <div className="value" style={{ fontSize: 22 }}>{result.replenishmentTripCount.toLocaleString()}</div>
                </div>
              </div>

              <div className="panel" style={{ marginTop: 16 }}>
                <div className="field-label">Congestion: static estimate vs. simulated</div>
                <div className="stat-row">
                  <div className="stat-box">
                    <div className="label">Static (Simulator results page)</div>
                    <div className="value" style={{ color: "var(--slate)", fontSize: 20 }}>
                      {plan.metrics?.optimized?.congestionIndex != null ? `${plan.metrics.optimized.congestionIndex.toFixed(2)}×` : "—"}
                    </div>
                  </div>
                  <div className="stat-box">
                    <div className="label">Simulated (time-weighted)</div>
                    <div className="value" style={{ color: "var(--teal)", fontSize: 20 }}>{result.congestionIndex.toFixed(2)}×</div>
                  </div>
                </div>
                <p style={{ color: "var(--text-dim)", fontSize: 11, marginTop: 8 }}>
                  Both are peak-aisle-load ÷ average-aisle-load, computed two different ways: the static figure from
                  the final assignment alone, the simulated figure from actual concurrent picker activity over the
                  shift. They won't match exactly — this is what the static proxy is standing in for.
                </p>
              </div>

              <div className="panel" style={{ marginTop: 16 }}>
                <div className="field-label">Hour-by-hour breakdown</div>
                <div style={{ height: 240 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={result.hourlyBreakdown} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#2a3341" vertical={false} />
                      <XAxis dataKey="hour" tickFormatter={(h) => `Hr ${h + 1}`} tick={{ fill: "#94a0b2", fontSize: 11 }} axisLine={{ stroke: "#2a3341" }} tickLine={false} />
                      <YAxis yAxisId="left" tick={{ fill: "#94a0b2", fontSize: 11 }} axisLine={false} tickLine={false} label={{ value: "Orders", angle: -90, position: "insideLeft", fill: "#94a0b2", fontSize: 11 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fill: "#94a0b2", fontSize: 11 }} axisLine={false} tickLine={false} label={{ value: "Congestion ×", angle: 90, position: "insideRight", fill: "#94a0b2", fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{ background: "#1d2430", border: "1px solid #2a3341", borderRadius: 8, fontSize: 12 }}
                        labelStyle={{ color: "#e9ecf1" }}
                        labelFormatter={(h) => `Hour ${h + 1}`}
                      />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar yAxisId="left" dataKey="ordersCompleted" name="Orders completed" fill="#7c8798" radius={[4, 4, 0, 0]} />
                      <Line yAxisId="right" type="monotone" dataKey="congestionIndex" name="Congestion ×" stroke="#ff7a29" strokeWidth={2} dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>

                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="assign-table">
                    <thead>
                      <tr>
                        <th>Hour</th>
                        <th>Orders</th>
                        <th>Picks</th>
                        <th>Congestion</th>
                        <th>Picker util.</th>
                        <th>Forklift util.</th>
                        <th>Replen. trips</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.hourlyBreakdown.map((b) => (
                        <tr key={b.hour}>
                          <td>{b.startMinute}–{b.endMinute} min</td>
                          <td>{b.ordersCompleted}</td>
                          <td>{b.picksCompleted}</td>
                          <td>{b.congestionIndex.toFixed(2)}×</td>
                          <td>{b.pickerUtilizationPct.toFixed(0)}%</td>
                          <td>{b.forkliftUtilizationPct.toFixed(0)}%</td>
                          <td>{b.replenishmentTrips}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
