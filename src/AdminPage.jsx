import { Shield } from "lucide-react";
import { useAuth } from "./useAuth.js";
import { useIsAdmin } from "./useIsAdmin.js";
import { LoginBar } from "./Login.jsx";
import AdminPanel from "./AdminPanel.jsx";

// Standalone page at /admin. Admin status is verified server-side via the
// is_admin() RPC (backed by RLS, see
// supabase/migrations/0001_admin_and_usage_events.sql) -- this gating is
// not just a client-side check.

export default function AdminPage() {
  const { user, loading: authLoading } = useAuth();
  const isAdmin = useIsAdmin(user);

  return (
    <div className="app-root">
      <LoginBar user={user} />
      <style>{`
        .app-root {
          --bg: #10141b; --panel: #171d27; --panel-2: #1d2430; --line: #2a3341;
          --accent: #ff7a29; --accent-dim: #ff7a2933; --teal: #4fd1c5;
          --slate: #7c8798; --text: #e9ecf1; --text-dim: #94a0b2;
          font-family: 'Inter', -apple-system, sans-serif;
          background: var(--bg); color: var(--text); min-height: 100vh;
          padding: 28px 22px 40px; box-sizing: border-box;
        }
        .app-root * { box-sizing: border-box; }
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap');
        .display { font-family: 'Oswald', sans-serif; letter-spacing: 0.01em; text-transform: uppercase; }
        .header-title { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; }
        .header-icon { width: 38px; height: 38px; border-radius: 8px; background: var(--accent-dim); display: flex; align-items: center; justify-content: center; color: var(--accent); flex-shrink: 0; }
        .header-title h1 { font-size: 22px; margin: 0; font-weight: 700; }
        .panel { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 20px; }
        .panel + .panel { margin-top: 16px; }
        .field-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-dim); margin-bottom: 6px; display: block; }
        .stat-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 12px; }
        @media (max-width: 700px) { .stat-row { grid-template-columns: 1fr; } }
        .stat-box { background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px; padding: 14px; }
        .stat-box .label { font-size: 11px; text-transform: uppercase; color: var(--text-dim); letter-spacing: 0.05em; margin-bottom: 6px; }
        .stat-box .value { font-family: 'IBM Plex Mono', monospace; font-weight: 600; color: var(--accent); }
        .num-input { flex: 1; background: var(--panel-2); border: 1px solid var(--line); border-radius: 7px; color: var(--text); padding: 9px 10px; font-size: 13px; }
        .btn { background: var(--panel-2); border: 1px solid var(--line); color: var(--text); padding: 8px 14px; border-radius: 7px; font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; }
        .btn:hover { border-color: var(--slate); }
        .btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .btn-primary { background: var(--accent); border-color: var(--accent); color: #10141b; font-weight: 600; }
        .btn-danger { background: transparent; border-color: var(--line); color: var(--text-dim); padding: 6px 10px; }
        .btn-danger:hover { border-color: #ff9b6a; color: #ff9b6a; }
        .admin-row { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); font-size: 13px; }
        .admin-row:first-child { border-top: none; }
        .admin-meta { color: var(--text-dim); font-size: 11px; font-family: 'IBM Plex Mono', monospace; }
        .error-text { color: #ff9b6a; font-size: 12px; margin-top: 10px; display: flex; gap: 6px; align-items: flex-start; }
        .add-admin-row { display: flex; gap: 10px; margin-top: 14px; }
        .empty-note { color: var(--text-dim); font-size: 12px; }
      `}</style>

      <div className="header-title">
        <div className="header-icon"><Shield size={20} /></div>
        <div>
          <h1 className="display">Admin</h1>
          <div style={{ color: "var(--text-dim)", fontSize: 13, marginTop: 3 }}>
            Usage analytics and admin management
          </div>
        </div>
      </div>

      {!authLoading && !user && (
        <div className="panel">
          <div className="field-label">Sign in required</div>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>Sign in above to access the admin page.</p>
        </div>
      )}

      {user && isAdmin === null && (
        <div className="panel empty-note">Checking access…</div>
      )}

      {user && isAdmin === false && (
        <div className="panel">
          <div className="field-label">Not authorized</div>
          <p style={{ color: "var(--text-dim)", fontSize: 13 }}>
            Signed in as {user.email}, which doesn't have admin access.
          </p>
        </div>
      )}

      {user && isAdmin === true && <AdminPanel user={user} />}
    </div>
  );
}
