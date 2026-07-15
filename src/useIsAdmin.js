import { useState, useEffect } from "react";
import { supabase } from "./supabaseClient.js";

// Server-verified admin check (backed by RLS -- see
// supabase/migrations/0001_admin_and_usage_events.sql), not just a
// client-side flag. Shared by App.jsx (to show/hide the admin toggle) and
// AdminPage.jsx (to gate the standalone /admin route).
export function useIsAdmin(user) {
  const [isAdmin, setIsAdmin] = useState(null); // null = unknown/checking

  useEffect(() => {
    if (!user) {
      setIsAdmin(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase.rpc("is_admin", { check_email: user.email });
      if (!cancelled) setIsAdmin(!error && data === true);
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  return isAdmin;
}
