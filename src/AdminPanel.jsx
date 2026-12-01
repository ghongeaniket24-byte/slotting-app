import { useState, useEffect } from "react";
import { Users, Eye, Play, MousePointerClick, Trash2, UserPlus, AlertTriangle } from "lucide-react";
import { supabase } from "./supabaseClient.js";

// Usage stats + admin add/remove management. Pure content, no page chrome --
// rendered inside both AdminPage.jsx (the standalone /admin route) and
// App.jsx (embedded, toggled by the "Admin" header button). Both parents
// already gate rendering on useIsAdmin() being true and provide the
// .panel/.stat-box/.btn/etc classes via their own <style> blocks.

function StatBox({ icon, label, value }) {
  return (
    <div className="stat-box">
      <div className="label">{label}</div>
      <div className="value" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 22 }}>
        {icon} {value}
      </div>
    </div>
  );
}

export default function AdminPanel({ user }) {
  const [stats, setStats] = useState(null);
  const [admins, setAdmins] = useState([]);
  const [newEmail, setNewEmail] = useState("");
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(false);

  async function loadDashboard() {
    const [pageViews, runs, clicks, uniqueUsers, adminRows] = await Promise.all([
      supabase.from("usage_events").select("*", { count: "exact", head: true }).eq("event_type", "page_view"),
      supabase.from("usage_events").select("*", { count: "exact", head: true }).eq("event_type", "simulation_run"),
      supabase.from("usage_events").select("*", { count: "exact", head: true }).eq("event_type", "click"),
      supabase.rpc("admin_unique_user_count"),
      supabase.from("admin_emails").select("*").order("created_at", { ascending: true }),
    ]);
    setStats({
      pageViews: pageViews.count ?? 0,
      runs: runs.count ?? 0,
      clicks: clicks.count ?? 0,
      uniqueUsers: Number(uniqueUsers.data ?? 0),
    });
    setAdmins(adminRows.data ?? []);
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  async function handleAddAdmin(e) {
    e.preventDefault();
    const email = newEmail.trim().toLowerCase();
    if (!email) return;
    setBusy(true);
    setActionError(null);
    const { error } = await supabase.from("admin_emails").insert({ email, added_by: user.email });
    setBusy(false);
    if (error) {
      setActionError(error.message);
      return;
    }
    setNewEmail("");
    loadDashboard();
  }

  async function handleRemoveAdmin(email) {
    if (admins.length <= 1) {
      setActionError("Can't remove the last remaining admin.");
      return;
    }
    setBusy(true);
    setActionError(null);
    const { error } = await supabase.from("admin_emails").delete().eq("email", email);
    setBusy(false);
    if (error) {
      setActionError(error.message);
      return;
    }
    loadDashboard();
  }

  return (
    <>
      <div className="panel">
        <div className="field-label">Usage</div>
        {!stats && <div className="empty-note">Loading…</div>}
        {stats && (
          <div className="stat-row">
            <StatBox icon={<Eye size={16} />} label="Page views" value={stats.pageViews.toLocaleString()} />
            <StatBox icon={<Users size={16} />} label="Unique users" value={stats.uniqueUsers.toLocaleString()} />
            <StatBox icon={<Play size={16} />} label="Simulation runs" value={stats.runs.toLocaleString()} />
            <StatBox icon={<MousePointerClick size={16} />} label="Clicks" value={stats.clicks.toLocaleString()} />
          </div>
        )}
      </div>

      <div className="panel">
        <div className="field-label">Admins</div>
        {admins.length === 0 && <div className="empty-note">No admins found.</div>}
        {admins.map((a) => (
          <div className="admin-row" key={a.email}>
            <div>
              {a.email}
              <div className="admin-meta">added by {a.added_by || "—"} · {new Date(a.created_at).toLocaleDateString()}</div>
            </div>
            <button className="btn btn-danger" onClick={() => handleRemoveAdmin(a.email)} disabled={busy}>
              <Trash2 size={13} /> Remove
            </button>
          </div>
        ))}

        <form className="add-admin-row" onSubmit={handleAddAdmin}>
          <input
            className="num-input"
            type="email"
            required
            placeholder="new-admin@email.com"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
          />
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <UserPlus size={14} /> Add admin
          </button>
        </form>
        {actionError && <div className="error-text"><AlertTriangle size={13} /> {actionError}</div>}
      </div>
    </>
  );
}
