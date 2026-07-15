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
