import { useState } from "react";
import { supabase } from "./supabaseClient.js";

export function LoginBar({ user }) {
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
  }

  const barStyle = {
    display: "flex", alignItems: "center", gap: 10, padding: "8px 14px",
    background: "#171d27", borderBottom: "1px solid #2a3341", fontSize: 13,
    color: "#94a0b2", fontFamily: "Inter, sans-serif",
  };

  if (user) {
    return (
      <div style={barStyle}>
        Signed in as {user.email}
        <button onClick={handleLogout} style={{ marginLeft: "auto", background: "none", border: "1px solid #2a3341", color: "#e9ecf1", padding: "4px 10px", borderRadius: 6, cursor: "pointer" }}>
          Sign out
        </button>
      </div>
    );
  }

  if (sent) {
    return <div style={barStyle}>Check your email for a login link.</div>;
  }

  return (
    <form onSubmit={handleLogin} style={barStyle}>
      <input
        type="email" required placeholder="you@email.com" value={email}
        onChange={(e) => setEmail(e.target.value)}
        style={{ background: "#1d2430", border: "1px solid #2a3341", color: "#e9ecf1", padding: "5px 9px", borderRadius: 6 }}
      />
      <button type="submit" style={{ background: "#ff7a29", border: "none", color: "#10141b", fontWeight: 600, padding: "5px 12px", borderRadius: 6, cursor: "pointer" }}>
        Send login link
      </button>
    </form>
  );
}
