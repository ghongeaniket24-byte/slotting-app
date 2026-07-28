import { Warehouse, BookOpen, Gauge, Activity, Shield, Users, FileText } from "lucide-react";

const OWNER_NAMES = "Aniket Ghonge, Anushka Dwivedi";

const TABS = [
  { key: "getting-started", label: "Getting started", icon: BookOpen },
  { key: "simulator", label: "Simulator", icon: Gauge },
  { key: "digital-twin", label: "Digital twin", icon: Activity },
  { key: "owners", label: "Owners", icon: Users },
  { key: "admin", label: "Admin", icon: Shield, adminOnly: true },
  { key: "model-docs", label: "Model Documentation", icon: FileText },
];

// Persistent left nav -- replaces the old dropdown-based page switcher.
// Admin tab only renders when isAdmin is true (UI convenience; the actual
// security boundary is server-side, see useIsAdmin.js).

export default function Sidebar({ page, onNavigate, isAdmin }) {
  return (
    <div className="sidebar">
      <div className="sidebar-brand">
        <div className="header-icon"><Warehouse size={18} /></div>
        <div className="display" style={{ fontSize: 14 }}>Slotting Optimizer</div>
      </div>

      <div className="sidebar-nav">
        {TABS.filter((t) => !t.adminOnly || isAdmin).map((t) => (
          <button
            key={t.key}
            className={`sidebar-tab ${page === t.key ? "active" : ""}`}
            onClick={() => onNavigate(t.key)}
          >
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </div>

      <div className="sidebar-owner">Owner: {OWNER_NAMES}</div>
    </div>
  );
}
