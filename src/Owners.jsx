import { Mail, MapPin, Briefcase } from "lucide-react";

const OWNERS = [
  {
    name: "Aniket Ghonge",
    title: "Senior Supply Chain Manager",
    company: "Amazon",
    location: "San Diego, CA",
    email: "ghongeaniket24@gmail.com",
    photo: "/owners/aniket-ghonge.jpg",
  },
  {
    name: "Anushka Dwivedi",
    title: "Senior Product Manager, Tech",
    company: "Amazon",
    location: "Bellevue, WA",
    photo: "/owners/anushka-dwivedi.jpg",
  },
];

function OwnerCard({ owner }) {
  return (
    <div className="panel owner-card">
      <img className="owner-photo" src={owner.photo} alt={owner.name} />
      <div className="owner-name">{owner.name}</div>
      <div className="owner-title">
        <Briefcase size={13} /> {owner.title}, {owner.company}
      </div>
      <div className="owner-title">
        <MapPin size={13} /> {owner.location}
      </div>
      {owner.email && (
        <a className="owner-email" href={`mailto:${owner.email}`}>
          <Mail size={13} /> {owner.email}
        </a>
      )}
    </div>
  );
}

export default function Owners() {
  return (
    <div>
      <style>{`
        .owners-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; }
        @media (max-width: 700px) { .owners-grid { grid-template-columns: 1fr; } }
        .owner-card { text-align: center; }
        .owner-photo { width: 132px; height: 132px; border-radius: 50%; object-fit: cover; border: 2px solid var(--line); margin-bottom: 14px; }
        .owner-name { font-size: 17px; font-weight: 700; margin-bottom: 6px; }
        .owner-title { display: flex; align-items: center; justify-content: center; gap: 7px; color: var(--text-dim); font-size: 13px; margin-bottom: 4px; }
        .owner-email { display: flex; align-items: center; justify-content: center; gap: 7px; color: var(--accent); font-size: 13px; margin-top: 10px; text-decoration: none; }
        .owner-email:hover { text-decoration: underline; }
      `}</style>

      <p className="empty-note" style={{ marginBottom: 18 }}>
        The Slotting Optimization Simulator is built and maintained by:
      </p>

      <div className="owners-grid">
        {OWNERS.map((o) => (
          <OwnerCard key={o.name} owner={o} />
        ))}
      </div>
    </div>
  );
}
