// שידור חי — הפס האדום במסך הבית והנגן בחלון מלמטה. ראה lib/live.js
import { useBack } from "../lib/back";
import { ytId } from "../lib/live";

const CSS = `
@keyframes vb-live-dot{50%{opacity:.25}}
.vb-live-dot{width:10px;height:10px;border-radius:50%;background:#fff;flex-shrink:0;animation:vb-live-dot 1.2s infinite}
@media (prefers-reduced-motion: reduce){.vb-live-dot{animation:none}}
`;

const shortOpp = (o) => String(o || "").replace(/\s*\([^)]*\)/g, "").trim() || o;

export function LiveBanner({ ev, onOpen }) {
  return (
    <>
      <style>{CSS}</style>
      <button onClick={onOpen}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, background: "#dc2626", color: "white", border: "none", borderRadius: 14, padding: "11px 14px", marginBottom: 12, cursor: "pointer", fontFamily: "inherit", textAlign: "right", boxShadow: "0 4px 14px rgba(220,38,38,0.35)" }}>
        <span className="vb-live-dot" />
        <span style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 800 }}>שידור חי עכשיו{ev.opponent ? ` · מול ${shortOpp(ev.opponent)}` : ""}</span>
        <span style={{ flexShrink: 0, background: "white", color: "#dc2626", borderRadius: 999, padding: "4px 12px", fontSize: 13, fontWeight: 800 }}>צפייה</span>
      </button>
    </>
  );
}

// rec = הקלטה אחרי המשחק (אותו קישור, אחרי שהוחלף ל"לא רשום")
export function LiveSheet({ ev, rec = false, onClose }) {
  useBack(true, onClose);
  const id = ytId(ev.live && ev.live.url);
  return (
    <div onClick={onClose} role="dialog" aria-label={rec ? "הקלטת המשחק" : "שידור חי"}
      style={{ position: "fixed", inset: 0, zIndex: 1250, background: "rgba(8,10,30,0.7)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ background: "white", width: "100%", maxWidth: 640, borderRadius: "20px 20px 0 0", padding: "14px 14px calc(14px + env(safe-area-inset-bottom))" }}>
        <div style={{ fontSize: 15.5, fontWeight: 800, color: "#1a237e", marginBottom: 10 }}>
          {rec ? "▶ הקלטת המשחק" : "🔴 בשידור חי"}{ev.opponent ? ` · מול ${shortOpp(ev.opponent)}` : ""}
        </div>
        {id ? (
          <div style={{ position: "relative", width: "100%", aspectRatio: "16 / 9", borderRadius: 12, overflow: "hidden", background: "#0a0f2e" }}>
            <iframe src={`https://www.youtube.com/embed/${id}?autoplay=1&playsinline=1&rel=0`} title="YouTube"
              allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }} />
          </div>
        ) : (
          <div style={{ padding: 20, textAlign: "center", color: "#64748b", fontWeight: 600 }}>הקישור לא תקין</div>
        )}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginTop: 10 }}>
          <a href={ev.live && ev.live.url} target="_blank" rel="noopener noreferrer" style={{ color: "#1a237e", fontWeight: 700, fontSize: 14 }}>פתיחה ביוטיוב ↗</a>
          <button onClick={onClose} style={{ background: "#f1f5f9", border: "none", borderRadius: 10, padding: "9px 18px", fontSize: 14, fontWeight: 700, color: "#475569", cursor: "pointer", fontFamily: "inherit" }}>סגירה</button>
        </div>
        <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 6 }}>אפשר לסובב את הטלפון למסך מלא.</div>
      </div>
    </div>
  );
}
