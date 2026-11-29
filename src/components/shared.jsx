import { useState, useEffect } from "react";
import { S } from "../styles/S";
import { formatDate, formatShort, todayStr, monthDay, birthdayLabel, eventPhase } from "../lib/utils";
import { splitLink, openLink, LinkViewer } from "./NotifLink";

// ── CONFIRM DIALOG ────────────────────────────────────────────────────────────
function Confirm({ msg, onOk, onCancel, icon, okLabel, tone }) {
  const notice = !onCancel; // אין ביטול = התראת-יידוע (כפתור אחד) במקום אישור פעולה
  const accent = tone === "warn" ? "#f59e0b" : (notice ? "#1a237e" : "#ef4444");
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ background: "white", borderRadius: 20, padding: 28, maxWidth: 320, width: "100%", textAlign: "center", boxShadow: "0 20px 60px rgba(0,0,0,0.3)" }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>{icon || (notice ? "🗓️" : "⚠️")}</div>
        <p style={{ fontSize: 15, color: "#1e293b", fontWeight: 600, marginBottom: 22, lineHeight: 1.6 }}>{msg}</p>
        <div style={{ display: "flex", gap: 10 }}>
          {!notice && <button onClick={onCancel} style={{ flex: 1, padding: 12, background: "#f1f5f9", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600, color: "#64748b" }}>ביטול</button>}
          <button onClick={onOk} style={{ flex: 1, padding: 12, background: accent, border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 700, color: "white" }}>{okLabel || (notice ? "הבנתי" : "אישור")}</button>
        </div>
      </div>
    </div>
  );
}

// ── ATTENDANCE MODAL ──────────────────────────────────────────────────────────
function AttModal({ title, list, players, attendance, eventId, onClose, pc, sc }) {
  // לחיצה על ריבוע אחר (מגיעות / לא מגיעות / טרם ענו) כשהרשימה פתוחה מחליפה
  // ישר את הרשימה, במקום רק לסגור אותה ולחייב לחיצה שנייה (אפי, 22.11.26)
  const onOverlay = (e) => {
    const ov = e.currentTarget;
    ov.style.pointerEvents = "none";
    const under = document.elementFromPoint(e.clientX, e.clientY);
    ov.style.pointerEvents = "";
    onClose();
    const btn = under && under.closest && under.closest("[data-att]");
    if (btn) btn.click();
  };
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 400, display: "flex", alignItems: "flex-end" }} onClick={onOverlay}>
      <div style={{ background: "white", borderRadius: "20px 20px 0 0", padding: 24, width: "100%", maxHeight: "65vh", overflowY: "auto", boxSizing: "border-box" }} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 15, fontWeight: 700, color: pc, marginBottom: 14 }}>{title} ({list.length})</div>
        {list.length === 0 && <p style={{ color: "#94a3b8", textAlign: "center" }}>אף אחת עדיין</p>}
        {list.map(p => {
          const prof = players.find(x => x.id === p.id) || p;
          const rec = attendance[`${eventId}_${p.id}`];
          return (
            <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderBottom: "1px solid #f1f5f9" }}>
              {prof.photo ? <img src={prof.photo} style={{ width: 38, height: 38, borderRadius: "50%", objectFit: "cover" }} />
                : <div style={{ width: 38, height: 38, borderRadius: "50%", background: pc, color: sc, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>{p.name[0]}</div>}
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                {rec?.note && <div style={{ fontSize: 12, color: "#6b7280", fontStyle: "italic" }}>"{rec.note}"</div>}
              </div>
            </div>
          );
        })}
        <button onClick={onClose} style={{ width: "100%", marginTop: 16, padding: 12, background: "#f1f5f9", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600, color: "#64748b" }}>סגור</button>
      </div>
    </div>
  );
}

// ── באנר שיווקי מתחלף (fade) — דף בית שחקנית + דף נחיתה ──────────────────────
function PurchaseBanner({ pc, sc, onClick }) {
  const [showB, setShowB] = useState(false);
  useEffect(() => {
    const id = setInterval(() => setShowB(v => !v), 3000);
    return () => clearInterval(id);
  }, []);
  return (
    <button onClick={onClick}
      style={{ width: "100%", border: `1px dashed ${pc}55`, background: `${pc}0a`, borderRadius: 14, padding: "12px 16px", cursor: "pointer", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center", minHeight: 46 }}>
      <span style={{ position: "relative", display: "inline-block", height: 20, lineHeight: "20px" }}>
        <span style={{ opacity: showB ? 0 : 1, transition: "opacity 0.5s", color: pc, fontWeight: 700, fontSize: 14 }}>
          🏐 רוצה אפליקציה כזו לקבוצה שלך?
        </span>
        <span style={{ position: "absolute", inset: 0, opacity: showB ? 1 : 0, transition: "opacity 0.5s", color: pc, fontWeight: 800, fontSize: 14, whiteSpace: "nowrap" }}>
          🎁 נסי חינם 14 יום ←
        </span>
      </span>
    </button>
  );
}

// ── הודעה חדשה בולטת עד "קראתי" (אפי, 29.11.26) ─────────────────────────────
// הודעה שהמכשיר עוד לא סימן כנקראה מוצגת ככרטיס זהב פועם (ביטול — אדום) עם
// כפתור "קראתי ✓". הסימון מקומי למכשיר, בלי דיווח לאף אחד. אחרי "קראתי"
// ההודעה חוזרת לסרגל הרגיל.
export const NOTIF_LOUD_FOR_ALL = false; // בינתיים רק לחשבון הבדיקה
const READ_KEY = "vb_notif_read";
const readIds = () => { try { return new Set(JSON.parse(localStorage.getItem(READ_KEY) || "[]").map(String)); } catch { return new Set(); } };
const LOUD_CSS = `
.vb-loud{animation:vb-loud 1.8s ease-in-out infinite}
@keyframes vb-loud{0%,100%{box-shadow:0 0 0 0 rgba(245,184,30,0)}50%{box-shadow:0 0 0 3px rgba(245,184,30,.5),0 0 18px rgba(245,184,30,.55)}}
.vb-loud.cx{animation-name:vb-loud-cx}
@keyframes vb-loud-cx{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}50%{box-shadow:0 0 0 3px rgba(239,68,68,.45),0 0 18px rgba(239,68,68,.5)}}
@media (prefers-reduced-motion:reduce){.vb-loud{animation:none;box-shadow:0 0 0 2px #f5b81e}.vb-loud.cx{box-shadow:0 0 0 2px #ef4444}}
`;
function LoudNotif({ n, onRead }) {
  const [viewer, setViewer] = useState(null);
  const cx = n.type === "cancel";
  const { text: bare, url } = splitLink(n.text);
  return (
    <div className={"vb-loud" + (cx ? " cx" : "")} role="alert"
      style={{ marginBottom: 12, borderRadius: 14, padding: "12px 14px", border: cx ? "1.5px solid #ef4444" : "1.5px solid #f5b81e",
        background: cx ? "linear-gradient(135deg,#fff1f1,#fecaca)" : "linear-gradient(135deg,#fff7d6,#fde68a)" }}>
      <LinkViewer url={viewer} onClose={() => setViewer(null)} />
      <div style={{ fontSize: 13, fontWeight: 900, color: cx ? "#9a1c1c" : "#8a3c0c", marginBottom: 4 }}>{cx ? "❌ הודעת ביטול" : n.type === "coach" ? "📢 הודעה מהמאמן/ת" : "📢 הודעה חדשה"}</div>
      <div style={{ fontSize: 15.5, fontWeight: 800, color: cx ? "#7f1d1d" : "#422006", lineHeight: 1.5, overflowWrap: "break-word" }}>
        {url ? (bare || "לחצי לצפייה") : n.text}
        {url && <button onClick={() => openLink(url, setViewer)} style={{ marginRight: 6, background: "transparent", border: "none", padding: 0, color: "#1f3fae", fontWeight: 800, fontSize: 14, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit" }}>🔗 לצפייה</button>}
      </div>
      <button onClick={onRead}
        style={{ display: "block", marginTop: 10, marginRight: "auto", background: cx ? "#b91c1c" : "#78350f", color: "#fff7d6", border: "none", borderRadius: 999, padding: "7px 18px", fontSize: 13.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>קראתי ✓</button>
    </div>
  );
}

// ── NOTIFICATIONS TICKER ──────────────────────────────────────────────────────
function NotifTicker({ notifs: allNotifs, pc, sc, loud = false }) {
  const [idx, setIdx] = useState(0);
  const [visible, setVisible] = useState(true);
  const [viewer, setViewer] = useState(null);
  const [read, setRead] = useState(readIds);
  const unread = loud ? allNotifs.filter(n => !read.has(String(n.id))) : [];
  const notifs = loud ? allNotifs.filter(n => read.has(String(n.id))) : allNotifs;
  const markRead = (id) => {
    const next = new Set(read); next.add(String(id));
    try { localStorage.setItem(READ_KEY, JSON.stringify([...next].slice(-200))); } catch { /* private mode */ }
    setRead(next);
  };

  // קדימות לביטול: אם יש הודעת ביטול פעילה — מציגים רק אותה/ן, בלי שאר ההודעות
  const cancels = notifs.filter(x => x.type === "cancel");
  const list = cancels.length > 0 ? cancels : notifs;

  useEffect(() => {
    setIdx(0);
    if (list.length <= 1) return;
    const timer = setInterval(() => {
      setVisible(false);
      setTimeout(() => {
        setIdx(i => (i + 1) % list.length);
        setVisible(true);
      }, 400);
    }, 3500);
    return () => clearInterval(timer);
  }, [list.length]);

  const loudCards = unread.length > 0 && (
    <>
      <style>{LOUD_CSS}</style>
      {[...unread].reverse().map(u => <LoudNotif key={u.id} n={u} onRead={() => markRead(u.id)} />)}
    </>
  );
  if (list.length === 0) return loudCards || null;
  const n = list[idx] || list[0];
  const isCancel = n.type === "cancel";
  const isCoach = n.type === "coach";
  const bgColor = isCancel ? "#ef4444" : pc;
  const borderColor = isCancel ? "#ff6b6b" : sc;
  // קישור בהודעה: הכתובת לא מוצגת, וכל ההודעה נהיית לחיצה (ראה NotifLink)
  const { text: bare, url } = splitLink(n.text);
  const shown = url ? (bare || "לחצי לצפייה") : n.text;
  const displayText = isCoach ? `הודעה מהמאמן/ת: ${shown}` : shown;

  return (
    <>
    {loudCards}
    <div style={{ marginBottom: 12, overflow: "hidden" }}>
      <LinkViewer url={viewer} onClose={() => setViewer(null)} />
      <div onClick={url ? () => openLink(url, setViewer) : undefined} role={url ? "button" : undefined} style={{
        cursor: url ? "pointer" : "default",
        background: bgColor,
        borderRadius: 12,
        padding: "10px 14px",
        boxSizing: "border-box",
        maxWidth: "100%",
        boxShadow: `0 4px 16px rgba(0,0,0,0.15), inset -5px 0 0 0 ${borderColor}`,
        transform: visible ? "translateY(0)" : "translateY(20px)",
        opacity: visible ? 1 : 0,
        transition: "all 0.4s ease",
        textAlign: "center",
      }}>
        <div style={{ height: list.length > 1 ? 58 : "auto", display: "flex", alignItems: "center", justifyContent: "center", overflowY: "auto", overflowX: "hidden" }}>
          <div style={{ color: "white", fontWeight: isCancel ? 800 : 700, fontSize: 13, lineHeight: 1.4, overflowWrap: "break-word", wordBreak: "break-word", width: "100%" }}>{displayText}{url && <span style={{ display: "inline-block", marginRight: 6, background: "rgba(255,255,255,0.22)", borderRadius: 999, padding: "1px 9px", fontSize: 12, fontWeight: 800 }}>🔗 לצפייה</span>}</div>
        </div>
        {list.length > 1 && (
          <div style={{ display: "flex", justifyContent: "center", gap: 5, marginTop: 10 }}>
            {list.map((_, i) => (
              <div key={i} style={{ width: i === idx ? 18 : 6, height: 6, borderRadius: 3, background: i === idx ? (isCancel ? "white" : sc) : "rgba(255,255,255,0.4)", transition: "all 0.3s" }} />
            ))}
          </div>
        )}
      </div>
    </div>
    </>
  );
}

// שורת אירוע בלוח. אירוע שאורכב נושא attendanceData — צילום מצב הנוכחות
// שנשמר ברגע הארכוב — ולכן לחיצה עליו מציגה מי השתתפה בפועל. זו האמת
// ההיסטורית, והיא לא משתנה גם אם רשימת השחקניות השתנתה מאז.
function CalEventRow({ ev, players = [], pc, bg = "white", dateLabel }) {
  const [open, setOpen] = useState(false);
  const snap = (ev && ev.attendanceData) || null;
  const came = snap
    ? snap.filter(a => a.status === "coming")
      .map(a => { const p = players.find(x => String(x.id) === String(a.playerId)); return p ? p.name : null; })
      .filter(Boolean)
    : [];
  const canOpen = !ev.cancelled && came.length > 0;
  const title = ev.type === "training" ? "אימון" : (ev.opponent ? `משחק מול ${ev.opponent}` : "משחק");
  const sub = dateLabel || (ev.location ? `📍 ${ev.location}` : "");
  const Tag = canOpen ? "button" : "div";
  return (
    <div style={{ marginBottom: 8 }}>
      <Tag onClick={canOpen ? () => setOpen(o => !o) : undefined}
        style={{ width: "100%", textAlign: "right", fontFamily: "inherit", border: "none", boxSizing: "border-box",
          display: "flex", alignItems: "center", gap: 10, background: bg,
          borderRadius: open ? "10px 10px 0 0" : 10, padding: "10px 12px",
          opacity: ev.cancelled ? 0.6 : 1, cursor: canOpen ? "pointer" : "default" }}>
        <span style={{ fontSize: 22, flexShrink: 0 }}>{ev.type === "training" ? "🏋️" : "🏆"}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#1e293b", textDecoration: ev.cancelled ? "line-through" : "none" }}>
            {title}{ev.time && !dateLabel ? ` · ${ev.time}` : ""}
          </div>
          {sub && <div style={{ fontSize: 12, color: "#64748b" }}>{sub}</div>}
          {ev.outcome && <div style={{ marginTop: 4 }}><OutcomeBadge outcome={ev.outcome} result={ev.result} /></div>}
          {canOpen && <div style={{ fontSize: 12, fontWeight: 800, color: pc, marginTop: 4 }}>👥 {came.length} השתתפו {open ? "▲" : "▼"}</div>}
        </div>
        {ev.cancelled && <span style={{ background: "#fee2e2", color: "#ef4444", borderRadius: 8, padding: "2px 8px", fontSize: 11, fontWeight: 800, flexShrink: 0 }}>בוטל</span>}
      </Tag>
      {open && (
        <div style={{ background: bg, borderRadius: "0 0 10px 10px", padding: "0 12px 12px", display: "flex", flexWrap: "wrap", gap: 6 }}>
          {came.map((n, i) => (
            <span key={i} style={{ background: "#dcfce7", color: "#166534", borderRadius: 20, padding: "4px 11px", fontSize: 12.5, fontWeight: 700 }}>{n}</span>
          ))}
        </div>
      )}
    </div>
  );
}

// תג תוצאה צבעוני — ניצחון/הפסד/תיקו + ציון אופציונלי
// מסך "כל האירועים מסוג X" — נפתח בלחיצה על פריט במקרא הלוח. משותף למנהל ולשחקנית.
// kind: "training" | "game" | "birthday" | "cancelled". משחקים נשלפים מהפתוחים + הארכיון (כולל תוצאה).
function LegendEventsModal({ kind, events, archive, players, playerProfiles, pc, onClose }) {
  const meta = ({
    training:  { icon: "🏋️", label: "אימונים" },
    game:      { icon: "🏆", label: "משחקים" },
    birthday:  { icon: "🎂", label: "ימי הולדת" },
    cancelled: { icon: "❌", label: "אירועים שבוטלו" },
  })[kind] || { icon: "📅", label: "אירועים" };

  // איחוד אירועים פתוחים + ארכיון, ללא כפילויות לפי id (ארכוב מסיר מהפתוחים — מסירים ליתר ביטחון).
  const seen = new Set();
  const allEvents = [...(events || []), ...(archive || [])].filter(e => {
    if (seen.has(e.id)) return false; seen.add(e.id); return true;
  });

  let rows = [];
  if (kind === "birthday") {
    rows = (players || [])
      .map(p => ({ p, b: (playerProfiles[p.id] || {}).birthday }))
      .filter(x => x.b)
      .sort((a, b) => monthDay(a.b).localeCompare(monthDay(b.b))) // לפי יום בשנה
      .map(({ p, b }) => ({
        key: "b" + p.id, icon: "🎂", title: p.name,
        dateLabel: birthdayLabel(b),
      }));
  } else {
    const today = todayStr();
    // כולל אירועים שעברו: הם נשארים בלוח אחרי הארכוב, וזו הדרך להגיע אליהם
    // ולראות מי השתתפה. עתידיים ראשונים (הקרוב תחילה), ואז מה שהיה (החדש תחילה).
    const base = kind === "cancelled"
      ? allEvents.filter(e => e.cancelled)
      : allEvents.filter(e => e.type === kind && !e.cancelled);
    const byDate = (dir) => (a, b) => dir * (a.date || "").localeCompare(b.date || "");
    // "היה" = אורכב, או שהסתיים (שעתיים אחרי תחילתו) — לא רק "תאריך שעבר".
    // לפי תאריך בלבד, אימון של היום נשאר בין הקרובים עד חצות גם אחרי שנגמר
    // ואורכב עם רשימת המשתתפות (דווח 4.10.26).
    const isPast = (e) => !!e.attendanceData || (e.date || "") < today || eventPhase(e) === "done";
    const ordered = kind === "cancelled"
      ? [...base].sort(byDate(-1))
      : [...base.filter(e => !isPast(e)).sort(byDate(1)),
         ...base.filter(e => isPast(e)).sort(byDate(-1))];
    rows = ordered.map(ev => ({
      key: "e" + ev.id, ev,
      past: isPast(ev),
      dateLabel: formatDate(ev.date) + (ev.time ? ` · ${ev.time}` : ""),
    }));
  }

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: "white", borderRadius: 18, padding: 18, maxWidth: 360, width: "100%", boxSizing: "border-box", maxHeight: "82vh", display: "flex", flexDirection: "column", boxShadow: "0 18px 50px rgba(0,0,0,0.25)" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, flexShrink: 0 }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: pc }}>{meta.icon} {meta.label} <span style={{ color: "#94a3b8", fontWeight: 600, fontSize: 14 }}>({rows.length})</span></div>
          <button onClick={onClose} style={{ background: "#f1f5f9", border: "none", borderRadius: 10, width: 32, height: 32, cursor: "pointer", fontSize: 16, color: "#64748b", fontWeight: 800 }}>✕</button>
        </div>
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 8 }}>
          {rows.length === 0 && <Empty icon={meta.icon} text={`אין ${meta.label} להצגה`} />}
          {rows.map((r, i) => (
            <div key={r.key}>
              {/* הכותרת מופיעה גם כשכל הרשימה היא אירועים שהסתיימו */}
              {r.past && !rows[i - 1]?.past && (
                <div style={{ fontSize: 11.5, fontWeight: 800, color: "#94a3b8", margin: "6px 2px 6px" }}>
                  {kind === "game" ? "משחקים שהסתיימו" : "אימונים שהסתיימו"}
                </div>
              )}
              {r.ev
                ? <CalEventRow ev={r.ev} players={players} pc={pc} dateLabel={r.dateLabel}
                    bg={r.ev.cancelled ? "#fef2f2" : "#f8fafc"} />
                : (
                  <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#f8fafc", borderRadius: 12, padding: "10px 12px", marginBottom: 8 }}>
                    <span style={{ fontSize: 22, flexShrink: 0 }}>{r.icon}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: "#1e293b" }}>{r.title}</div>
                      <div style={{ fontSize: 12, color: "#64748b" }}>{r.dateLabel}</div>
                    </div>
                  </div>
                )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function OutcomeBadge({ outcome, result, size }) {
  const map = { win: { lbl: "ניצחון", c: "#16a34a", bg: "#dcfce7" }, loss: { lbl: "הפסד", c: "#ef4444", bg: "#fee2e2" }, draw: { lbl: "תיקו", c: "#64748b", bg: "#f1f5f9" } };
  const o = map[outcome];
  if (!o) return null;
  return <span style={{ display: "inline-block", background: o.bg, color: o.c, borderRadius: 8, padding: size === "lg" ? "6px 14px" : "3px 10px", fontSize: size === "lg" ? 15 : 13, fontWeight: 800, whiteSpace: "nowrap" }}>{o.lbl}{result ? ` ${result}` : ""}</span>;
}

function Empty({ icon, text }) {
  return <div style={{ textAlign: "center", padding: "40px 20px", color: "#94a3b8" }}><div style={{ fontSize: 48 }}>{icon}</div><p style={{ marginTop: 8 }}>{text}</p></div>;
}
function Label({ children }) {
  return <div style={{ fontSize: 12, fontWeight: 700, color: "#374151", marginBottom: 4 }}>{children}</div>;
}
// כרטיס מתקפל לשימוש חוזר — כותרת לחיצה + מונה אופציונלי + חץ מסתובב
function Collapsible({ title, count, defaultOpen = false, accent = "#1e293b", children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ ...S.card, padding: 0, overflow: "hidden" }}>
      <button onClick={() => setOpen(o => !o)}
        style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", background: "transparent", border: "none", cursor: "pointer", padding: 14, textAlign: "right" }}>
        <span style={{ fontSize: 14, fontWeight: 800, color: accent }}>{title}{typeof count === "number" ? ` (${count})` : ""}</span>
        <span style={{ fontSize: 12, color: "#94a3b8", display: "inline-block", transform: open ? "rotate(180deg)" : "none", transition: "transform 0.25s ease" }}>▾</span>
      </button>
      <div className="collapse-grid" style={{ display: "grid", gridTemplateRows: open ? "1fr" : "0fr", transition: "grid-template-rows 0.28s ease" }}>
        <div style={{ overflow: "hidden" }}>
          <div style={{ padding: "0 14px 14px" }}>{children}</div>
        </div>
      </div>
    </div>
  );
}
// ── ניווט תחתון (מובייל-ראשון) — מחליף את שורת הטאבים העליונה הצפופה ──────────
// items: הטאבים הראשיים [{key, icon, label, badge?}]. moreItems: השאר, נפתחים בגיליון "עוד".
// כשטאב מתוך "עוד" פעיל — המשבצת האחרונה מציגה אותו (אייקון+שם) במקום "עוד".
function BottomNav({ items, moreItems = [], active, onChange, pc }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const activeMoreItem = moreItems.find(m => m.key === active) || null;

  function Slot({ icon, label, isActive, badge, onClick }) {
    return (
      <button onClick={onClick}
        style={{ flex: 1, minWidth: 0, padding: "7px 2px 6px", background: "transparent", border: "none", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
        <span style={{ position: "relative", fontSize: 21, lineHeight: "27px", background: isActive ? `${pc}14` : "transparent", borderRadius: 14, padding: "1px 13px", transition: "background 0.2s" }}>
          {icon}
          {badge && <span style={{ position: "absolute", top: 1, left: 6, width: 8, height: 8, borderRadius: "50%", background: "#ef4444", border: "1.5px solid white", animation: "navDotPulse 1s ease-in-out infinite" }} />}
        </span>
        <span style={{ fontSize: 11.5, fontWeight: isActive ? 800 : 600, color: isActive ? pc : "#64748b", whiteSpace: "nowrap", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
      </button>
    );
  }

  return (
    <>
      <style>{`@keyframes navDotPulse { 0%,100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.35; transform: scale(1.4); } }`}</style>
      {moreOpen && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 240 }} onClick={() => setMoreOpen(false)}>
          <div onClick={e => e.stopPropagation()}
            style={{ position: "absolute", bottom: 0, left: 0, right: 0, background: "white", borderRadius: "20px 20px 0 0", padding: "14px 14px", paddingBottom: "calc(14px + env(safe-area-inset-bottom))", boxShadow: "0 -10px 40px rgba(0,0,0,0.2)" }}>
            <div style={{ width: 36, height: 4, borderRadius: 2, background: "#e2e8f0", margin: "0 auto 12px" }} />
            {/* accent — פריט שאינו לשונית תפעולית (אודות). רקע בצבע הקבוצה
                כדי שיבלוט מול הפריטים הרגילים שעל רקע לבן. */}
            {moreItems.map(m => (
              <button key={m.key} onClick={() => { onChange(m.key); setMoreOpen(false); }}
                style={{ width: "100%", display: "flex", alignItems: "center", gap: 14, padding: "13px 12px", background: m.accent ? pc : active === m.key ? `${pc}0d` : "transparent", border: "none", borderRadius: 12, cursor: "pointer", textAlign: "right", marginTop: m.accent ? 6 : 0 }}>
                <span style={{ fontSize: 22, flexShrink: 0 }}>{m.icon}</span>
                <span style={{ fontSize: 15, fontWeight: m.accent || active === m.key ? 800 : 600, color: m.accent ? "white" : active === m.key ? pc : "#334155" }}>{m.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <nav className="bottom-nav" style={{ position: "fixed", bottom: 0, left: 0, right: 0, zIndex: 230, background: "white", borderTop: "1px solid #e2e8f0", boxShadow: "0 -4px 16px rgba(0,0,0,0.07)", display: "flex", paddingBottom: "env(safe-area-inset-bottom)" }}>
        {items.map(it => (
          <Slot key={it.key} icon={it.icon} label={it.label} badge={it.badge} isActive={active === it.key && !moreOpen}
            onClick={() => { setMoreOpen(false); onChange(it.key); }} />
        ))}
        {moreItems.length > 0 && (
          <Slot icon={activeMoreItem ? activeMoreItem.icon : "⊞"} label={activeMoreItem ? activeMoreItem.label : "עוד"}
            badge={moreItems.some(m => m.badge)} isActive={!!activeMoreItem || moreOpen}
            onClick={() => setMoreOpen(v => !v)} />
        )}
      </nav>
    </>
  );
}

// ── סרגל צד למסך רחב (≥900px) ────────────────────────────────────────────────
// מעל 900px הניווט התחתון מוחלף בסרגל צד קבוע מימין (ראה styles/index.css).
// הסרגל מציג בדיוק את אותם טאבים כמו BottomNav — כולל אלה שבמובייל מוסתרים
// בגיליון "עוד" — עם אותן תוויות, אותם אייקונים ואותה קריאת ניווט (onChange).
// מתחת ל-900px הוא display:none מוחלט, כך שבמובייל שום דבר לא משתנה.
function SideRail({ items, moreItems = [], active, onChange, pc, teamName, onHome }) {
  const all = [...items, ...moreItems];
  return (
    // --color-primary נדרס מקומית לצבע הקבוצה, כדי שגוון הטאב הפעיל יתאים לכל קבוצה
    <aside className="side" style={{ "--color-primary": pc }}>
      <button className="side-brand" onClick={() => onHome && onHome()} title="חזרה למסך הבית">
        <span className="side-logo">🏐</span>
        <span className="side-name">{teamName || "הקבוצה שלי"}</span>
      </button>
      {all.map(it => (
        <button key={it.key} className={"side-item" + (active === it.key ? " on" : "")}
          onClick={() => onChange(it.key)}>
          <span className="side-ico">{it.icon}</span>
          <span className="side-label">{it.label}</span>
          {it.badge && <span className="side-dot" />}
        </button>
      ))}
    </aside>
  );
}

export { Confirm, AttModal, PurchaseBanner, NotifTicker, LegendEventsModal, CalEventRow, OutcomeBadge, Empty, Label, Collapsible, BottomNav, SideRail };
