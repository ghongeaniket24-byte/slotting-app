import { useState, useEffect } from "react";
import { Play, AlertTriangle } from "lucide-react";
import { storage } from "./storage.js";

const API_URL = import.meta.env.VITE_SIMULATION_API_URL || "http://localhost:8787";

const DEFAULT_SHIFT = { durationMinutes: 480, pickerCount: 4, pickerSpeed: 60, pickTimeSeconds: 20 };
const DEFAULT_REPLENISHMENT = { forkliftCount: 2, initialStock: 40, triggerQuantity: 10, restockQuantity: 30, replenishTimeSeconds: 90, sourceDistance: 2 };
const DEFAULT_ORDER_ARRIVAL = { totalOrders: 200, minItemsPerOrder: 1, maxItemsPerOrder: 3, randomSeed: 1 };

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
      </div>

      {plan && (
        <div className="panel">
          <div className="field-label">Shift</div>
          <div className="num-row">
            {numField("Duration (minutes)", shift.durationMinutes, (v) => setShift((s) => ({ ...s, durationMinutes: v })), { min: 30 })}
            {numField("Pickers", shift.pickerCount, (v) => setShift((s) => ({ ...s, pickerCount: v })), { min: 1 })}
            {numField("Picker speed (distance/min)", shift.pickerSpeed, (v) => setShift((s) => ({ ...s, pickerSpeed: v })), { min: 1 })}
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
            {numField("Source distance (dock)", replenishment.sourceDistance, (v) => setReplenishment((r) => ({ ...r, sourceDistance: v })), { min: 0 })}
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
            </>
          )}
        </div>
      )}
    </>
  );
}
