import { useState } from "react";
import { useBack } from "../lib/back";

// "מי מגיעה" בכרטיס האירוע של מסך הבית: שלושה מספרים, ולחיצה פותחת את השמות.
function WhoNames({ groups, profiles, meId, onClose }) {
  useBack(true, onClose);
  return (
    <div className="ph ph-ov" onClick={onClose} role="dialog" aria-modal="true" aria-label="מי מגיעה">
      <div className="ph-sheet" onClick={(e) => e.stopPropagation()}>
        <header>מי מגיעה<button onClick={onClose}>סגירה</button></header>
        <div>
          {groups.filter((g) => g.list.length).map((g) => (
            <section key={g.k} className={"ph-" + g.k}>
              <h3>{g.label} <b>{g.list.length}</b></h3>
              <ul className="ph-names">
                {g.list.map((p) => {
                  const photo = (profiles[p.id] || {}).photo;
                  return (
                    <li key={p.id}>
                      {photo ? <img className="ph-av" src={photo} alt="" /> : <i className="ph-av" aria-hidden>{String(p.name || "?").trim().slice(0, 2)}</i>}
                      <span>{String(p.id) === String(meId) ? "את" : p.name}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function WhoLine({ roster, attendance, eventId, profiles = {}, meId, words }) {
  const [open, setOpen] = useState(false);
  const of = (k) => roster.filter((p) => ((attendance[`${eventId}_${p.id}`] || {}).status || "pending") === k);
  const groups = [["coming", words.coming], ["pending", words.pending], ["notcoming", words.notcoming]].map(([k, label]) => ({ k, label, list: of(k) }));
  return (
    <div className="ph">
      <button className="ph-who" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span>{groups.map((g) => <span key={g.k}><b>{g.list.length}</b>{g.label}</span>)}</span>
        <u>שמות</u>
      </button>
      {open && <WhoNames groups={groups} profiles={profiles} meId={meId} onClose={() => setOpen(false)} />}
    </div>
  );
}
