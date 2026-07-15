import { useState } from "react";
import { User, ChevronDown, LogOut, BookOpen, Warehouse, Shield } from "lucide-react";
import { supabase } from "./supabaseClient.js";

// Amazon-style "Hello, ..." control: click opens a dropdown with sign
// in/out plus navigation between the app's pages. The Admin link is only
// ever rendered when isAdmin is true -- a convenience, not the actual
// security boundary (that's server-side RLS, see useIsAdmin.js).

export function AccountMenu({ user, isAdmin, page, onNavigate }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  async function handleLogin(e) {
    e.preventDefault();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.href },
    });
    if (!error) setSent(true);
  }

  async function handleLogout() {
    await supabase.auth.signOut();
    setOpen(false);
  }

  function go(target) {
    onNavigate(target);
    setOpen(false);
  }

  return (
    <div style={{ position: "relative" }}>
      <button className="btn" onClick={() => setOpen((v) => !v)}>
        <User size={14} />
        {user ? `Hello, ${user.email}` : "Hello, sign in"}
        <ChevronDown size={14} />
      </button>

      {open && (
        <>
          <div
            onClick={() => setOpen(false)}
            style={{ position: "fixed", inset: 0, zIndex: 10 }}
          />
          <div
            className="panel"
            style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, minWidth: 260, zIndex: 11 }}
          >
            {user ? (
              <>
                <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 10 }}>
                  Signed in as {user.email}
                </div>
                <button className="btn" onClick={handleLogout} style={{ width: "100%", justifyContent: "center", marginBottom: 14 }}>
                  <LogOut size={13} /> Sign out
                </button>
              </>
            ) : sent ? (
              <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 14 }}>
                Check your email for a login link.
              </div>
            ) : (
              <form onSubmit={handleLogin} style={{ marginBottom: 14 }}>
                <label className="field-label">Sign in</label>
                <input
                  className="num-input"
                  type="email"
                  required
                  placeholder="you@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ marginBottom: 8 }}
                />
                <button className="btn btn-primary" type="submit" style={{ width: "100%", justifyContent: "center" }}>
                  Send login link
                </button>
              </form>
            )}

            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "flex", flexDirection: "column", gap: 4 }}>
              <button
                className="btn"
                onClick={() => go("getting-started")}
                style={{ justifyContent: "flex-start", background: page === "getting-started" ? "var(--accent-dim)" : undefined }}
              >
                <BookOpen size={14} /> Getting started
              </button>
              <button
                className="btn"
                onClick={() => go("simulator")}
                style={{ justifyContent: "flex-start", background: page === "simulator" ? "var(--accent-dim)" : undefined }}
              >
                <Warehouse size={14} /> Simulator
              </button>
              {isAdmin && (
                <button
                  className="btn"
                  onClick={() => go("admin")}
                  style={{ justifyContent: "flex-start", background: page === "admin" ? "var(--accent-dim)" : undefined }}
                >
                  <Shield size={14} /> Admin
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
