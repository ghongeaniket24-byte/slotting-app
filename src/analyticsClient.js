// Cross-user usage analytics, written to Supabase for the admin dashboard.
//
// Separate from storage.js: storage.js is the per-browser localStorage
// abstraction backing the run-history sidebar. This is additive -- a
// write-only event log any signed-in or anonymous visitor can insert into,
// but only admins can read (enforced by RLS, see
// supabase/migrations/0001_admin_and_usage_events.sql).
//
// Best-effort, same pattern as storage.js: never throws, since analytics
// failing shouldn't break the app.

import { supabase } from "./supabaseClient.js";

export async function logPageView(path, userEmail) {
  try {
    await supabase.from("usage_events").insert({
      event_type: "page_view",
      path,
      user_email: userEmail ?? null,
    });
  } catch (e) {
    // best-effort -- not critical to the app
  }
}

export async function logSimulationRun({ tier, skuCount, locations, improvementPct, userEmail }) {
  try {
    await supabase.from("usage_events").insert({
      event_type: "simulation_run",
      tier,
      sku_count: skuCount,
      locations,
      improvement_pct: improvementPct,
      user_email: userEmail ?? null,
    });
  } catch (e) {
    // best-effort -- not critical to the app
  }
}

// Click tracking. The usage_events table has no dedicated label column, so
// for event_type "click" the action label is stored in `tier` (a plain text
// column that is meaningless for clicks) and `path` holds the page path.
// One click event per click; a click that also triggers a simulation run
// additionally produces a simulation_run event -- that is intentional, the
// two event types are counted separately.
export async function logClick({ label, path, userEmail }) {
  try {
    await supabase.from("usage_events").insert({
      event_type: "click",
      tier: label,
      path,
      user_email: userEmail ?? null,
    });
  } catch (e) {
    // best-effort -- not critical to the app
  }
}

// Short human-readable label for a clicked element: an explicit data-act
// attribute wins, then visible text, then aria-label. Returns null when
// there is nothing meaningful to record (so icon-only controls without a
// label are skipped instead of being logged as a bare tag name).
function labelFor(el) {
  const act = el.getAttribute?.("data-act");
  if (act && act.trim()) return act.trim().slice(0, 80);
  const text = (el.innerText || el.textContent || "").trim().replace(/\s+/g, " ");
  if (text) return text.slice(0, 80);
  const aria = el.getAttribute?.("aria-label");
  if (aria && aria.trim()) return aria.trim().slice(0, 80);
  return null;
}

// One document-level delegated click listener (capture phase) so every
// meaningful click is counted without editing each button. Captures the
// nearest [data-act], link, button, or table row. Idempotent -- safe to
// call again (e.g. React StrictMode double-invoking effects). getUserEmail
// is a getter so the current signed-in user is used even if login state
// changes after setup.
export function initClickTracking(getUserEmail) {
  if (typeof document === "undefined" || document.__slottingClickTracking) return;
  document.__slottingClickTracking = true;
  document.addEventListener(
    "click",
    (e) => {
      const el = e.target?.closest?.("[data-act], a, button, tr");
      if (!el) return;
      const label = labelFor(el);
      if (!label) return;
      logClick({ label, path: window.location.pathname, userEmail: getUserEmail?.() });
    },
    true
  );
}
