import { useState, useEffect, useRef } from "react";
import { Mail, X, Send, AlertTriangle, Check } from "lucide-react";
import { Analytics } from "@vercel/analytics/react";
import { supabase } from "./supabaseClient.js";
import { useAuth } from "./useAuth.js";
import { useIsAdmin } from "./useIsAdmin.js";
import { logPageView, initClickTracking } from "./analyticsClient.js";
import { AccountMenu } from "./AccountMenu.jsx";
import Sidebar from "./Sidebar.jsx";
import GettingStarted from "./GettingStarted.jsx";
import Simulator from "./Simulator.jsx";
import DigitalTwin from "./DigitalTwin.jsx";
import Owners from "./Owners.jsx";
import ModelDocumentation from "./ModelDocumentation.jsx";
import AdminPanel from "./AdminPanel.jsx";

const PAGE_TITLES = {
  "getting-started": "Getting Started",
  simulator: "Slotting Optimization Simulator",
  "digital-twin": "Digital Twin",
  owners: "Owners",
  admin: "Admin",
  "model-docs": "Model Documentation",
};

function ContactModal({ onClose }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null); // null | "success" | error string

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    const { error } = await supabase.functions.invoke("contact-owner", {
      body: { name, email, message },
    });
    setBusy(false);
    setResult(error ? error.message || "Something went wrong. Please try again." : "success");
  }

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 20, display: "flex", alignItems: "center", justifyContent: "center", background: "#000000aa" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0 }} />
      <div className="panel" style={{ position: "relative", width: 420, maxWidth: "90vw" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div className="field-label" style={{ marginBottom: 0 }}>Contact owner</div>
          <button className="btn" onClick={onClose} style={{ padding: 6 }}><X size={14} /></button>
        </div>

        {result === "success" ? (
          <div style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--teal)", fontSize: 13 }}>
            <Check size={16} /> Message sent — thanks for reaching out.
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <label className="field-label">Name</label>
            <input className="num-input" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} style={{ marginBottom: 10 }} />
            <label className="field-label">Email</label>
            <input className="num-input" type="email" required maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} style={{ marginBottom: 10 }} />
            <label className="field-label">Message</label>
            <textarea
              className="num-input textarea"
              required
              maxLength={2000}
              rows={4}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              style={{ marginBottom: 12 }}
            />
            <button className="btn btn-primary" type="submit" disabled={busy} style={{ width: "100%", justifyContent: "center" }}>
              <Send size={14} /> {busy ? "Sending…" : "Send message"}
            </button>
            {result && result !== "success" && (
              <div className="error-text"><AlertTriangle size={13} /> {result}</div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

export default function App() {
  const { user } = useAuth();
  const isAdmin = useIsAdmin(user);
  const [page, setPage] = useState("getting-started");
  const [contactOpen, setContactOpen] = useState(false);

  // Ref so the delegated click listener always sees the current user even
  // though it is attached once on mount.
  const userEmailRef = useRef(user?.email ?? null);
  userEmailRef.current = user?.email ?? null;

  useEffect(() => {
    logPageView(window.location.pathname, user?.email);
    initClickTracking(() => userEmailRef.current);
  }, []);

  useEffect(() => {
    if (!isAdmin && page === "admin") setPage("getting-started");
  }, [isAdmin, page]);

  return (
    <div className="app-root">
      <Analytics />
      <style>{`
        .app-root {
          --bg: #10141b;
          --panel: #171d27;
          --panel-2: #1d2430;
          --line: #2a3341;
          --accent: #ff7a29;
          --accent-dim: #ff7a2933;
          --teal: #4fd1c5;
          --slate: #7c8798;
          --text: #e9ecf1;
          --text-dim: #94a0b2;
          font-family: 'Inter', -apple-system, sans-serif;
          background: var(--bg);
          color: var(--text);
          min-height: 100vh;
          box-sizing: border-box;
        }
        .app-root * { box-sizing: border-box; }
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@500;600;700&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap');
        .display { font-family: 'Oswald', sans-serif; letter-spacing: 0.01em; text-transform: uppercase; }
        .mono { font-family: 'IBM Plex Mono', monospace; }

        .app-shell { display: flex; min-height: 100vh; align-items: stretch; }
        @media (max-width: 860px) { .app-shell { flex-direction: column; } }

        .sidebar { width: 230px; flex-shrink: 0; background: var(--panel); border-right: 1px solid var(--line); display: flex; flex-direction: column; padding: 20px 16px; }
        @media (max-width: 860px) { .sidebar { width: auto; border-right: none; border-bottom: 1px solid var(--line); } }
        .sidebar-brand { display: flex; align-items: center; gap: 10px; margin-bottom: 20px; }
        .sidebar-nav { display: flex; flex-direction: column; gap: 4px; flex: 1; }
        .sidebar-tab { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 8px; color: var(--text-dim); font-size: 13px; cursor: pointer; border: 1px solid transparent; background: none; text-align: left; }
        .sidebar-tab:hover { background: var(--panel-2); }
        .sidebar-tab.active { background: var(--accent-dim); color: var(--text); border-color: var(--accent); }
        .sidebar-owner { font-size: 11px; color: var(--text-dim); margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--line); }

        .main-content { flex: 1; min-width: 0; padding: 24px 22px 40px; }
        .main-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 22px; flex-wrap: wrap; gap: 12px; }
        .page-title { font-size: 18px; font-weight: 700; }
        .header-icon { width: 34px; height: 34px; border-radius: 8px; background: var(--accent-dim); display: flex; align-items: center; justify-content: center; color: var(--accent); flex-shrink: 0; }
        .header-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }

        .stepper { display: flex; gap: 0; margin-bottom: 24px; border: 1px solid var(--line); border-radius: 10px; overflow: hidden; background: var(--panel); }
        .stepdot { flex: 1; display: flex; align-items: center; gap: 9px; padding: 13px 16px; border-right: 1px solid var(--line); font-size: 13px; }
        .stepdot:last-child { border-right: none; }
        .stepdot-marker { width: 22px; height: 22px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 11px; font-family: 'IBM Plex Mono', monospace; flex-shrink: 0; border: 1px solid var(--line); color: var(--text-dim); }
        .stepdot-active .stepdot-marker { background: var(--accent); border-color: var(--accent); color: #10141b; font-weight: 600; }
        .stepdot-active .stepdot-label { color: var(--text); font-weight: 600; }
        .stepdot-done .stepdot-marker { background: var(--teal); border-color: var(--teal); color: #10141b; }
        .stepdot-label { color: var(--text-dim); }

        .layout-grid { display: grid; grid-template-columns: 1fr 300px; gap: 18px; align-items: start; }
        @media (max-width: 860px) { .layout-grid { grid-template-columns: 1fr; } }

        .panel { background: var(--panel); border: 1px solid var(--line); border-radius: 12px; padding: 20px; }
        .panel + .panel { margin-top: 16px; }

        .tier-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
        @media (max-width: 700px) { .tier-grid { grid-template-columns: 1fr; } }
        .tier-card { background: var(--panel-2); border: 1.5px solid var(--line); border-radius: 10px; padding: 16px; cursor: pointer; transition: border-color .15s ease; }
        .tier-card:hover { border-color: var(--slate); }
        .tier-card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
        .tier-card h3 { margin: 0 0 3px; font-size: 15px; display:flex; align-items:center; gap:8px; }
        .tier-card p.sub { color: var(--text-dim); font-size: 12px; margin: 0 0 12px; }
        .tier-stat { display: flex; justify-content: space-between; font-size: 12px; padding: 5px 0; border-top: 1px solid var(--line); }
        .tier-stat span:first-child { color: var(--text-dim); }
        .tier-stat span:last-child { font-family: 'IBM Plex Mono', monospace; }

        .option-row { display: flex; gap: 10px; margin-bottom: 14px; flex-wrap: wrap; }
        .option-btn { padding: 9px 14px; border-radius: 8px; border: 1.5px solid var(--line); background: var(--panel-2); color: var(--text-dim); font-size: 13px; cursor: pointer; display: flex; align-items: center; gap: 7px; }
        .option-btn.active { border-color: var(--accent); color: var(--text); background: var(--accent-dim); }

        .field-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-dim); margin-bottom: 6px; display: block; }
        .num-input { width: 100%; background: var(--panel-2); border: 1px solid var(--line); border-radius: 7px; color: var(--text); padding: 9px 10px; font-family: 'IBM Plex Mono', monospace; font-size: 13px; }
        .textarea { font-family: 'Inter', sans-serif; resize: vertical; }
        .num-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; margin-top: 6px; }

        .upload-zone { border: 1.5px dashed var(--line); border-radius: 10px; padding: 22px; text-align: center; color: var(--text-dim); font-size: 13px; }
        .upload-zone.has-file { border-color: var(--teal); color: var(--text); }
        .btn { background: var(--panel-2); border: 1px solid var(--line); color: var(--text); padding: 8px 14px; border-radius: 7px; font-size: 13px; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; }
        .btn:hover { border-color: var(--slate); }
        .btn-primary { background: var(--accent); border-color: var(--accent); color: #10141b; font-weight: 600; }
        .btn-primary:hover { opacity: 0.92; }
        .btn:disabled { opacity: 0.45; cursor: not-allowed; }
        .btn-danger { background: transparent; border-color: var(--line); color: var(--text-dim); padding: 6px 10px; }
        .btn-danger:hover { border-color: #ff9b6a; color: #ff9b6a; }
        .admin-row { display: flex; justify-content: space-between; align-items: center; padding: 10px 0; border-top: 1px solid var(--line); font-size: 13px; }
        .admin-row:first-child { border-top: none; }
        .admin-meta { color: var(--text-dim); font-size: 11px; font-family: 'IBM Plex Mono', monospace; }
        .add-admin-row { display: flex; gap: 10px; margin-top: 14px; }

        .nav-row { display: flex; justify-content: space-between; margin-top: 20px; }

        .error-text { color: #ff9b6a; font-size: 12px; margin-top: 8px; display: flex; gap: 6px; align-items: flex-start; }

        .sidebar-title { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 600; margin-bottom: 12px; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.05em; }
        .history-item { padding: 10px 0; border-top: 1px solid var(--line); font-size: 12px; }
        .history-item:first-child { border-top: none; }
        .history-top { display: flex; justify-content: space-between; margin-bottom: 3px; }
        .history-improve { color: var(--teal); font-family: 'IBM Plex Mono', monospace; font-weight: 600; }
        .history-meta { color: var(--text-dim); font-family: 'IBM Plex Mono', monospace; font-size: 11px; }
        .empty-note { color: var(--text-dim); font-size: 12px; }

        .stat-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-top: 16px; }
        .stat-box { background: var(--panel-2); border: 1px solid var(--line); border-radius: 10px; padding: 14px; }
        .stat-box .label { font-size: 11px; text-transform: uppercase; color: var(--text-dim); letter-spacing: 0.05em; margin-bottom: 6px; }
        .stat-box .value { font-family: 'IBM Plex Mono', monospace; font-size: 22px; font-weight: 600; }
        .stat-box.hero { background: linear-gradient(135deg, var(--accent-dim), transparent); border-color: var(--accent); }
        .stat-box.hero .value { color: var(--accent); font-size: 30px; }

        .grid-viz { display: grid; gap: 2px; margin-top: 14px; }
        .grid-cell { border-radius: 2px; }

        .assignment-compare { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
        @media (max-width: 700px) { .assignment-compare { grid-template-columns: 1fr; } }

        .table-wrap { max-height: 340px; overflow-y: auto; margin-top: 12px; border: 1px solid var(--line); border-radius: 8px; }
        .assign-table { width: 100%; border-collapse: collapse; font-size: 12px; }
        .assign-table th { position: sticky; top: 0; background: var(--panel-2); text-align: left; padding: 8px 10px; color: var(--text-dim); font-weight: 600; text-transform: uppercase; font-size: 10px; letter-spacing: 0.05em; }
        .assign-table td { padding: 6px 10px; border-top: 1px solid var(--line); font-family: 'IBM Plex Mono', monospace; }
        .assign-table tr:first-child td { border-top: none; }

        .method-tag { display:inline-flex; align-items:center; gap:6px; background: var(--panel-2); border:1px solid var(--line); border-radius:20px; padding: 4px 11px; font-size:11px; color: var(--text-dim); margin-top:8px;}
        .running-note { display:flex; align-items:center; gap:9px; color: var(--text-dim); font-size:13px; margin-top:10px;}
        .spin { width:14px; height:14px; border-radius:50%; border:2px solid var(--line); border-top-color: var(--accent); animation: spin 0.8s linear infinite; }
        @keyframes spin { to { transform: rotate(360deg); } }

        .doc-toc { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
        .doc-toc a { font-size: 11.5px; color: var(--text-dim); background: var(--panel-2); border: 1px solid var(--line); border-radius: 20px; padding: 4px 11px; text-decoration: none; }
        .doc-toc a:hover { color: var(--text); border-color: var(--slate); }
        .doc-section { scroll-margin-top: 16px; }
        .doc-section h3 { font-size: 15px; margin: 0 0 6px; }
        .doc-section h4 { font-size: 12.5px; margin: 16px 0 6px; color: var(--text-dim); text-transform: uppercase; letter-spacing: 0.04em; }
        .doc-section + .doc-section { margin-top: 10px; padding-top: 22px; border-top: 1px solid var(--line); }
        .code-block { background: var(--bg); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; overflow-x: auto; font-family: 'IBM Plex Mono', monospace; font-size: 12px; line-height: 1.6; margin: 0 0 12px; white-space: pre; color: var(--text-dim); }
        .callout-box { border: 1px solid var(--line); border-left: 3px solid var(--accent); background: var(--accent-dim); border-radius: 6px; padding: 12px 14px; margin: 10px 0; font-size: 13px; }
        .callout-label { font-family: 'IBM Plex Mono', monospace; font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; color: var(--accent); font-weight: 700; margin-bottom: 6px; }
        .doc-timeline { border-left: 2px solid var(--line); margin: 10px 0; padding-left: 18px; }
        .doc-timeline-item { position: relative; margin-bottom: 14px; }
        .doc-timeline-item::before { content: ""; position: absolute; left: -23px; top: 5px; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); }
        .doc-timeline-item .t-title { font-weight: 600; font-size: 13px; }
        .doc-timeline-item .t-desc { color: var(--text-dim); font-size: 12px; margin-top: 2px; }
        .doc-card-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; margin: 10px 0; }
        .glossary-term { color: var(--text); font-weight: 600; }
      `}</style>

      <div className="app-shell">
        <Sidebar page={page} onNavigate={setPage} isAdmin={isAdmin} />

        <div className="main-content">
          <div className="main-header">
            <div className="page-title">{PAGE_TITLES[page]}</div>
            <div className="header-actions">
              <button className="btn" onClick={() => setContactOpen(true)}>
                <Mail size={14} /> Contact owner
              </button>
              <AccountMenu user={user} />
            </div>
          </div>

          {page === "getting-started" && <GettingStarted />}
          {page === "simulator" && <Simulator user={user} />}
          {page === "digital-twin" && <DigitalTwin />}
          {page === "owners" && <Owners />}
          {page === "admin" && isAdmin && <AdminPanel user={user} />}
          {page === "model-docs" && <ModelDocumentation />}
        </div>
      </div>

      {contactOpen && <ContactModal onClose={() => setContactOpen(false)} />}
    </div>
  );
}
