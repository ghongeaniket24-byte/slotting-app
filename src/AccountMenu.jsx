import { useState } from "react";
import { User, ChevronDown, LogOut } from "lucide-react";
import { supabase } from "./supabaseClient.js";

// Amazon-style "Hello, ..." control: click opens a dropdown with sign
// in/out. Page navigation lives in Sidebar.jsx, not here.

export function AccountMenu({ user }) {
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
            style={{ position: "absolute", top: "calc(100% + 6px)", right: 0, minWidth: 260, zIndex: 11 }}
          >
            {user ? (
              <>
                <div style={{ fontSize: 12, color: "var(--text-dim)", marginBottom: 10 }}>
                  Signed in as {user.email}
                </div>
                <button className="btn" onClick={handleLogout} style={{ width: "100%", justifyContent: "center" }}>
                  <LogOut size={13} /> Sign out
                </button>
              </>
            ) : sent ? (
              <div style={{ fontSize: 12, color: "var(--text-dim)" }}>
                Check your email for a login link.
              </div>
            ) : (
              <form onSubmit={handleLogin}>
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
          </div>
        </>
      )}
    </div>
  );
}
