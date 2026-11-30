import { useState, useEffect } from "react";
import { db } from "../firebase";
import { doc, getDoc, deleteDoc } from "firebase/firestore";
import { S } from "../styles/S";
import { SUPER_ADMIN_EMAIL, DEFAULT_TEAM, KEYS } from "../lib/constants";
import { formatShort } from "../lib/utils";
import {
  loadInvite, saveInvite, inviteKey, generateTeamId, seedNewTeam, saveTeamKey,
  syncTeamIndex, deleteJoinRequest, loadJoinRequests, listAllTeams, setTeamStatus,
  setTeamPaid, extendTrial, setTeamPromoHidden,
  adminDeleteTeamRemote, adminResetTeamActivityRemote,
  superAdminChatList, superAdminChatDelete,
  superAdminFeedbackList, superAdminFeedbackDelete, superAdminCalendarOpens, superAdminPromoClicks,
} from "../lib/db";
import { loadErrorLogs, clearErrorLogs } from "../lib/errorLog";

// זיהוי מכשיר/דפדפן מתוך userAgent — לתצוגה נוחה בלוג השגיאות.
function deviceOf(ua) {
  if (!ua) return "לא ידוע";
  const os = /iPhone|iPad|iPod/i.test(ua) ? "iOS" : /Android/i.test(ua) ? "Android" : /Windows/i.test(ua) ? "Windows" : /Mac/i.test(ua) ? "Mac" : "אחר";
  const br = /Edg/i.test(ua) ? "Edge" : /Chrome/i.test(ua) ? "Chrome" : /Firefox/i.test(ua) ? "Firefox" : /Safari/i.test(ua) ? "Safari" : "";
  return [os, br].filter(Boolean).join(" · ");
}
// זמן יחסי קצר בעברית.
function agoOf(ts) {
  if (!ts) return "";
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return "עכשיו";
  const m = Math.floor(s / 60); if (m < 60) return `לפני ${m} דק'`;
  const h = Math.floor(m / 60); if (h < 24) return `לפני ${h} שע'`;
  return `לפני ${Math.floor(h / 24)} ימים`;
}

// ── SUPER ADMIN ──────────────────────────────────────────────────────────────
// כניסה דרך לחיצה ארוכה על הלוגו במסך הבית. הרשאה: רק בעל המוצר (Google), לעתיד הרב-קבוצתי.


function SuperAdminScreen({ pc, sc, authUser, onGoogle, onBack }) {
  const [gErr, setGErr] = useState("");
  const isOwner = authUser && (authUser.email || "").toLowerCase() === SUPER_ADMIN_EMAIL;
  const [teams, setTeams] = useState(null); // null = טוען
  const [busyId, setBusyId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [confirmText, setConfirmText] = useState("");
  const [delErr, setDelErr] = useState("");
  const [resetTarget, setResetTarget] = useState(null); // הקבוצה שממתינה לאישור איפוס
  const [resetDone, setResetDone] = useState(null);   // { teamName, archived, attendanceDocs, results }
  const [resetErr, setResetErr] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteMsg, setInviteMsg] = useState(null); // { teamId, email } | { error }
  const [inviteBusy, setInviteBusy] = useState(false);
  const [requests, setRequests] = useState(null); // בקשות הצטרפות ממתינות
  const [reqBusy, setReqBusy] = useState(null);
  // מודרציית צ'אט: הקבוצה שנפתחה, ההודעות שלה, ומי מהן ממתינה לאישור מחיקה
  const [chatTeam, setChatTeam] = useState(null);
  const [chatMsgs, setChatMsgs] = useState(null); // null = טוען
  const [chatErr, setChatErr] = useState("");
  const [chatConfirm, setChatConfirm] = useState(null); // docId שמחכה ל"כן"
  const [chatBusy, setChatBusy] = useState(null);       // docId שנמחק כרגע
  const [errors, setErrors] = useState(null);     // לוג שגיאות (null = טוען)
  const [errBusy, setErrBusy] = useState(false);
  const [expandedErr, setExpandedErr] = useState(null);
  const [feedback, setFeedback] = useState(null);   // משוב מהמשתמשות (null = טוען)
  const [promoClicks, setPromoClicks] = useState(null); // מי לחצה על באנר האפליקציות
  const [calOpens, setCalOpens] = useState(null);   // מי פתחה את "לוח הקבוצה ביומן שלי"
  const [fbConfirm, setFbConfirm] = useState(null); // המשוב שעומד להימחק
  const [fbBusy, setFbBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState(null); // איזה קישור שיווקי הועתק זה עתה

  // יוצר קבוצה ריקה + הזמנה למייל. משותף ל"כלי ידני" ול"אישור בקשה".
  async function createTeamForEmail(email) {
    const existing = await loadInvite(email);
    if (existing && existing.teamId) {
      const metaSnap = await getDoc(doc(db, "teams", existing.teamId, "data", "meta"));
      if (metaSnap.exists()) return { teamId: existing.teamId, reused: true };
      await deleteDoc(doc(db, "invites", inviteKey(email))).catch(() => {}); // הזמנה יתומה
    }
    const teamId = await generateTeamId();
    await seedNewTeam(teamId);
    await saveTeamKey(teamId, KEYS.meta, {
      ownerUid: null, ownerEmail: email, adminUids: [],
      status: "pending", plan: "free", createdAt: new Date().toISOString(),
    });
    await saveInvite(email, teamId);
    await syncTeamIndex(teamId);
    return { teamId, reused: false };
  }

  async function createTeamInvite() {
    const email = inviteEmail.trim().toLowerCase();
    if (!email || !email.includes("@")) { setInviteMsg({ error: "כתובת מייל לא תקינה" }); return; }
    setInviteBusy(true); setInviteMsg(null);
    try {
      const { teamId, reused } = await createTeamForEmail(email);
      await deleteJoinRequest(email);   // אם הייתה בקשה ממתינה לאותו מייל — מסירים
      setInviteMsg({ teamId, email, reused });
      setInviteEmail("");
      await refreshTeams();
      await refreshRequests();
    } catch (e) {
      setInviteMsg({ error: e.message || "יצירת ההזמנה נכשלה" });
    }
    setInviteBusy(false);
  }

  async function refreshRequests() {
    const list = await loadJoinRequests();
    setRequests(list);
  }
  async function approveRequest(email) {
    setReqBusy(email);
    try {
      await createTeamForEmail(email);
      await deleteJoinRequest(email);
      await refreshTeams();
      await refreshRequests();
    } catch (e) { setInviteMsg({ error: e.message || "אישור הבקשה נכשל" }); }
    setReqBusy(null);
  }
  async function rejectRequest(email) {
    setReqBusy(email);
    await deleteJoinRequest(email);
    await refreshRequests();
    setReqBusy(null);
  }

  async function refreshTeams() {
    setTeams(null);
    const list = await listAllTeams();
    setTeams(list);
  }

  // ── מודרציית צ'אט ────────────────────────────────────────────────────────
  async function openChat(t) {
    setChatTeam(t); setChatMsgs(null); setChatErr(""); setChatConfirm(null);
    try { setChatMsgs(await superAdminChatList(t.teamId)); }
    catch (e) { setChatErr(e.message || "טעינת הצ'אט נכשלה"); setChatMsgs([]); }
  }
  async function deleteChatMsg(docId) {
    setChatBusy(docId); setChatErr("");
    try {
      await superAdminChatDelete(chatTeam.teamId, docId);
      // מסירים מקומית ולא טוענים מחדש: רשימה שקופצת מתחת ליד באמצע מודרציה
      // גורמת ללחוץ על ההודעה הלא-נכונה.
      setChatMsgs(ms => ms.filter(m => m.docId !== docId));
      setChatConfirm(null);
    } catch (e) { setChatErr(e.message || "המחיקה נכשלה"); }
    setChatBusy(null);
  }
  async function refreshPromoClicks() {
    try { setPromoClicks(await superAdminPromoClicks()); } catch { setPromoClicks([]); }
  }
  async function refreshCalOpens() {
    try { setCalOpens(await superAdminCalendarOpens()); } catch { setCalOpens([]); }
  }
  async function refreshFeedback() {
    try { setFeedback(await superAdminFeedbackList()); } catch { setFeedback([]); }
  }
  async function deleteFeedback() {
    const f = fbConfirm;
    if (!f) return;
    setFbBusy(true);
    try {
      await superAdminFeedbackDelete(f.id);
      setFeedback(list => (list || []).filter(x => x.id !== f.id));
      setFbConfirm(null);
    } catch {}
    setFbBusy(false);
  }
  async function refreshErrors() {
    setErrBusy(true);
    setErrors(await loadErrorLogs(100));
    setErrBusy(false);
  }
  async function clearErrors() {
    setErrBusy(true);
    await clearErrorLogs();
    setErrors([]);
    setErrBusy(false);
  }
  useEffect(() => { if (isOwner) { refreshTeams(); refreshRequests(); refreshErrors(); refreshFeedback(); refreshCalOpens(); refreshPromoClicks(); } }, [isOwner]);

  async function act(teamId, status) {
    setBusyId(teamId);
    await setTeamStatus(teamId, status);
    await refreshTeams();
    setBusyId(null);
  }

  async function doDelete() {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.teamId); setDelErr("");
    try {
      await adminDeleteTeamRemote(deleteTarget.teamId);
      setDeleteTarget(null); setConfirmText("");
      await refreshTeams();
    } catch (e) {
      setDelErr(e.message || "המחיקה נכשלה");
    }
    setBusyId(null);
  }

  // איפוס פעילות: מוחק נוכחות, ארכיון ותוצאות משחקים — משאיר שחקניות ואירועים.
  // אין כאן הקלדת-שם כמו במחיקת קבוצה, כי זה לא אותו סדר גודל: הגיבוי הלילי
  // שומר snapshot מלא, והנתונים שנמחקים נצברים מחדש מעצמם.
  async function doReset() {
    if (!resetTarget) return;
    setBusyId(resetTarget.teamId); setResetErr("");
    try {
      const r = await adminResetTeamActivityRemote(resetTarget.teamId);
      setResetDone({ teamName: resetTarget.teamName || resetTarget.teamId, ...r });
      setResetTarget(null);
    } catch (e) {
      setResetErr(e.message || "האיפוס נכשל");
    }
    setBusyId(null);
  }

  async function login() {
    setGErr("");
    const res = await onGoogle();
    if (!res.ok && res.error) setGErr("ההתחברות נכשלה: " + res.error);
  }

  if (!isOwner) {
    return (
      <div style={{ direction: "rtl", minHeight: "100vh", background: pc, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 }}>
        <div style={{ fontSize: 60, marginBottom: 12 }}>👑</div>
        <h2 style={{ color: "white", fontSize: 22, fontWeight: 800, margin: "0 0 8px" }}>סופר אדמין</h2>
        <p style={{ color: "rgba(255,255,255,0.8)", fontSize: 13, margin: "0 0 24px", textAlign: "center" }}>אזור זה מיועד לבעל המוצר בלבד.</p>
        <div style={{ background: "white", borderRadius: 16, padding: 22, width: "100%", maxWidth: 340 }}>
          <button onClick={login} style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, width: "100%", padding: "13px 16px", background: "white", color: "#3c4043", border: "1px solid #dadce0", borderRadius: 12, cursor: "pointer", fontSize: 15, fontWeight: 600, boxShadow: "0 1px 2px rgba(0,0,0,0.1)" }}>
            <span style={{ fontSize: 18 }}>🔵</span> התחבר עם Google
          </button>
          {gErr && <p style={{ color: "#ef4444", fontSize: 12, margin: "10px 0 0", textAlign: "center", wordBreak: "break-word" }}>{gErr}</p>}
          {authUser && !authUser.isAnonymous && <p style={{ color: "#94a3b8", fontSize: 12, margin: "10px 0 0", textAlign: "center" }}>מחובר כ-{authUser.email} — אין הרשאת סופר אדמין.</p>}
          <button onClick={onBack} style={{ width: "100%", padding: "10px", background: "transparent", color: "#64748b", border: "none", cursor: "pointer", fontSize: 13, marginTop: 8 }}>ביטול</button>
        </div>
      </div>
    );
  }

  return (
    <div style={{ direction: "rtl", minHeight: "100vh", background: "#f1f5f9" }}>
      <div style={{ background: pc, padding: "18px 16px 14px", textAlign: "center", position: "relative" }}>
        <button onClick={onBack} style={{ position: "absolute", right: 14, top: 14, background: "rgba(255,255,255,0.2)", border: "none", color: "white", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13 }}>← יציאה</button>
        <div style={{ fontSize: 32 }}>👑</div>
        <h2 style={{ color: "white", fontSize: 16, fontWeight: 700, margin: "4px 0 0" }}>סופר אדמין</h2>
      </div>
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ background: "#fff", borderRadius: 14, padding: "12px 16px", color: "#64748b", fontSize: 12 }}>מחובר כבעל המוצר: {authUser.email}</div>
        {/* ── חומרי שיווק — העמודים שנשלחים למי שמתעניינת. אין אליהם כפתור משום
            מסך של האפליקציה, ולכן הם כאן: לפתוח, להעתיק קישור, לשלוח בווטסאפ. ── */}
        <div style={{ background: "white", borderRadius: 14, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", border: "1px solid #e2e8f0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 20 }}>📣</span>
            <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14 }}>חומרי שיווק</span>
          </div>
          {[
            { key: "pricing", icon: "💰", title: "עמוד שיווקי עם מחירים", sub: "מה האפליקציה עושה, שלושת הצעדים, מסלולים ושאלות נפוצות", path: "/pricing.html",
              msg: "🏐 אפליקציה לקבוצת הכדורשת — מה היא עושה וכמה זה עולה:" },
            { key: "promo", icon: "🎬", title: "סרטון הפרומו", sub: "43 שניות, עם מוזיקה", path: "/promo.html", file: "/promo.mp4",
              msg: "🏐 אפליקציה לקבוצת הכדורשת — סרטון קצר:" },
          ].map(m => {
            const url = window.location.origin + m.path;
            const btn = { border: "none", borderRadius: 8, padding: "7px 11px", cursor: "pointer", fontSize: 12.5, fontWeight: 700, textDecoration: "none", display: "inline-block" };
            return (
              <div key={m.key} style={{ borderTop: "1px solid #f1f5f9", paddingTop: 10, marginTop: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 800, color: "#1e293b" }}>{m.icon} {m.title}</div>
                <div style={{ fontSize: 12, color: "#64748b", marginTop: 1 }}>{m.sub}</div>
                <div dir="ltr" style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 4, wordBreak: "break-all", textAlign: "right" }}>{url}</div>
                <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                  <a href={m.path} target="_blank" rel="noopener noreferrer" style={{ ...btn, background: pc, color: "white" }}>👁️ פתיחה</a>
                  <button onClick={async () => {
                    try { await navigator.clipboard.writeText(url); setCopiedLink(m.key); setTimeout(() => setCopiedLink(null), 2000); } catch {}
                  }} style={{ ...btn, background: "#f1f5f9", color: "#334155" }}>{copiedLink === m.key ? "✓ הועתק" : "📋 העתקת קישור"}</button>
                  <a href={`https://wa.me/?text=${encodeURIComponent(m.msg + "\n" + url)}`} target="_blank" rel="noopener noreferrer" style={{ ...btn, background: "#dcfce7", color: "#166534" }}>💬 שליחה בווטסאפ</a>
                  {m.file && <a href={m.file} download="volleyball-promo.mp4" style={{ ...btn, background: "#f1f5f9", color: "#334155" }}>⬇️ הורדת הסרטון</a>}
                </div>
              </div>
            );
          })}
        </div>

        <a href="https://github.com/efil59-lab/volleyball-team-app/blob/main/ROADMAP.md" target="_blank" rel="noopener noreferrer"
          style={{ background: "white", borderRadius: 14, padding: "16px 18px", textDecoration: "none", color: pc, fontWeight: 700, fontSize: 14, boxShadow: "0 2px 8px rgba(0,0,0,0.06)", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 22 }}>🗺️</span> מפת הדרכים (ROADMAP)
        </a>

        {/* ── מי לחצה על באנר האפליקציות (CartFlow / המטבח שלי) — אפי, 30.11.26 ── */}
        <div style={{ background: "white", borderRadius: 14, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", border: "1px solid #e2e8f0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 20 }}>🔗</span>
            <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14 }}>לחיצות על הבאנר{promoClicks ? ` (${promoClicks.filter(c => !c.ghost).length})` : ""}</span>
            <button onClick={refreshPromoClicks} style={{ marginRight: "auto", background: "transparent", border: "none", color: pc, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>↻ רענן</button>
          </div>
          {promoClicks === null && <p style={{ fontSize: 12, color: "#94a3b8", margin: 0 }}>טוען…</p>}
          {promoClicks && promoClicks.length === 0 && <p style={{ fontSize: 12.5, color: "#94a3b8", margin: 0, fontWeight: 600 }}>עדיין אף אחת לא לחצה</p>}
          {promoClicks && promoClicks.map(c => (
            <div key={c.teamId + c.id} style={{ borderTop: "1px solid #f1f5f9", paddingTop: 7, marginTop: 7, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#1e293b" }}>{c.name || "—"}{c.ghost ? " 👻" : ""}</span>
              {c.cf > 0 && <span style={{ fontSize: 11.5, color: "#64748b" }}>🛒 באנר הקניות{c.cf > 1 ? ` ×${c.cf}` : ""}</span>}
              {c.mk > 0 && <span style={{ fontSize: 11.5, color: "#64748b" }}>🍳 באנר המתכונים{c.mk > 1 ? ` ×${c.mk}` : ""}</span>}
              <span style={{ fontSize: 11.5, color: "#94a3b8", marginRight: "auto" }}>{c.teamId} · {agoOf(c.last)}</span>
            </div>
          ))}
        </div>

        {/* ── מי פתחה את חלון היומן (לוח הקבוצה ביומן שלי). פתיחה ≠ הצלחה — את זה אי אפשר למדוד ── */}
        <div style={{ background: "white", borderRadius: 14, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", border: "1px solid #e2e8f0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 20 }}>📅</span>
            <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14 }}>מי פתחה את היומן{calOpens ? ` (${calOpens.filter(c => !c.ghost).length})` : ""}</span>
            <button onClick={refreshCalOpens} style={{ marginRight: "auto", background: "transparent", border: "none", color: pc, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>↻ רענן</button>
          </div>
          <p style={{ fontSize: 11.5, color: "#94a3b8", margin: "0 0 6px" }}>פתיחת החלון "לוח הקבוצה ביומן שלי". אם ההוספה הצליחה — אי אפשר לדעת מכאן.</p>
          {calOpens === null && <p style={{ fontSize: 12, color: "#94a3b8", margin: 0 }}>טוען…</p>}
          {calOpens && calOpens.length === 0 && <p style={{ fontSize: 12.5, color: "#94a3b8", margin: 0, fontWeight: 600 }}>עדיין אף אחת לא פתחה</p>}
          {calOpens && calOpens.map(c => (
            <div key={c.teamId + c.id} style={{ borderTop: "1px solid #f1f5f9", paddingTop: 7, marginTop: 7, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: "#1e293b" }}>{c.name || "—"}{c.ghost ? " 👻" : ""}</span>
              <span style={{ fontSize: 11.5, color: "#64748b" }}>{c.platform === "ios" ? "🍎 אייפון" : c.platform === "android" ? "🤖 אנדרואיד" : "💻 אחר"}</span>
              <span style={{ fontSize: 11.5, color: "#94a3b8", marginRight: "auto" }}>{c.teamId} · {c.count > 1 ? `${c.count} פעמים · ` : ""}{agoOf(c.last)}</span>
            </div>
          ))}
        </div>

        {/* ── משוב מהמשתמשות — נשלח מ"אודות", נקרא רק כאן ── */}
        <div style={{ background: "white", borderRadius: 14, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", border: "1px solid #e2e8f0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 20 }}>💬</span>
            <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14 }}>משוב מהמשתמשות{feedback ? ` (${feedback.length})` : ""}</span>
            <button onClick={refreshFeedback} style={{ marginRight: "auto", background: "transparent", border: "none", color: pc, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>↻ רענן</button>
          </div>
          {feedback === null && <p style={{ fontSize: 12, color: "#94a3b8", margin: 0 }}>טוען…</p>}
          {feedback && feedback.length === 0 && <p style={{ fontSize: 12.5, color: "#94a3b8", margin: 0, fontWeight: 600 }}>עוד לא התקבל משוב</p>}
          {feedback && feedback.map(f => (
            <div key={f.id} style={{ borderTop: "1px solid #f1f5f9", paddingTop: 9, marginTop: 9 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ color: "#f59e0b", fontSize: 15, letterSpacing: 1 }}>{"★".repeat(f.rating || 0)}<span style={{ color: "#cbd5e1" }}>{"☆".repeat(5 - (f.rating || 0))}</span></span>
                <span style={{ fontSize: 12.5, fontWeight: 700, color: "#1e293b" }}>{f.name || "בלי שם"}</span>
                <button onClick={() => setFbConfirm(f)} title="מחיקת המשוב" aria-label="מחיקת המשוב"
                  style={{ marginRight: "auto", background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 7, padding: "4px 9px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>🗑️</button>
              </div>
              {f.text && <div style={{ fontSize: 13, color: "#374151", lineHeight: 1.7, marginTop: 5, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{f.text}</div>}
              <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 4, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span>{f.teamId || "—"}</span>
                <span>· {deviceOf(f.ua)}</span>
                <span>· {agoOf(f.ts)}</span>
                {f.anon && <span style={{ color: "#cbd5e1" }}>· אורחת</span>}
              </div>
            </div>
          ))}
        </div>

        {/* אזהרה לפני מחיקה: משוב נמחק לתמיד ואין לו גיבוי */}
        {fbConfirm && (
          <div onClick={() => !fbBusy && setFbConfirm(null)} style={{ position: "fixed", inset: 0, zIndex: 400, background: "rgba(10,15,45,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 18 }}>
            <div onClick={e => e.stopPropagation()} style={{ background: "white", borderRadius: 18, padding: 20, width: "100%", maxWidth: 360, textAlign: "center", boxShadow: "0 12px 40px rgba(10,15,45,0.35)" }}>
              <div style={{ fontSize: 34 }}>🗑️</div>
              <div style={{ fontWeight: 800, fontSize: 16, color: "#1e293b", marginTop: 6 }}>למחוק את המשוב?</div>
              <div style={{ fontSize: 13, color: "#64748b", marginTop: 6, lineHeight: 1.6 }}>הפעולה אינה הפיכה — למשוב אין גיבוי, והוא לא יופיע כאן שוב.</div>
              <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                <button onClick={() => setFbConfirm(null)} disabled={fbBusy} style={{ flex: 1, padding: 11, borderRadius: 10, border: "1px solid #e2e8f0", background: "white", color: "#1e293b", fontWeight: 700, fontSize: 14, cursor: "pointer" }}>ביטול</button>
                <button onClick={deleteFeedback} disabled={fbBusy} style={{ flex: 1, padding: 11, borderRadius: 10, border: "none", background: "#ef4444", color: "white", fontWeight: 800, fontSize: 14, cursor: fbBusy ? "default" : "pointer", opacity: fbBusy ? 0.6 : 1 }}>{fbBusy ? "מוחק…" : "מחיקה"}</button>
              </div>
            </div>
          </div>
        )}

        {/* ── לוג שגיאות (ניטור) — רק הסופר-אדמין רואה ── */}
        <div style={{ background: "white", borderRadius: 14, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", border: errors && errors.length > 0 ? "2px solid #ef4444" : "1px solid #e2e8f0" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 20 }}>{errors && errors.length > 0 ? "🔴" : "🟢"}</span>
            <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14 }}>
              שגיאות באפליקציה{errors ? ` (${errors.length})` : ""}
            </span>
            <button onClick={refreshErrors} disabled={errBusy} style={{ marginRight: "auto", background: "transparent", border: "none", color: pc, cursor: errBusy ? "default" : "pointer", fontSize: 12, fontWeight: 600 }}>↻ רענן</button>
            {errors && errors.length > 0 && (
              <button onClick={clearErrors} disabled={errBusy} style={{ background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 7, padding: "4px 10px", cursor: errBusy ? "default" : "pointer", fontSize: 11, fontWeight: 700 }}>נקה הכל</button>
            )}
          </div>
          {errors === null && <p style={{ fontSize: 12, color: "#94a3b8", margin: 0 }}>טוען…</p>}
          {errors && errors.length === 0 && <p style={{ fontSize: 12.5, color: "#16a34a", margin: 0, fontWeight: 600 }}>אין שגיאות — הכל תקין ✓</p>}
          {errors && errors.map(e => (
            <div key={e.id} style={{ borderTop: "1px solid #f1f5f9", paddingTop: 9, marginTop: 9 }}>
              <div onClick={() => setExpandedErr(expandedErr === e.id ? null : e.id)} style={{ cursor: "pointer" }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#b91c1c", wordBreak: "break-word", lineHeight: 1.4 }}>{e.message}</div>
                <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2, display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <span>{e.source === "boundary" ? "קריסת מסך" : e.source === "promise" ? "שגיאה א-סינכרונית" : "שגיאה כללית"}</span>
                  <span>· {deviceOf(e.userAgent)}</span>
                  <span>· {e.teamId || "—"}</span>
                  <span>· {agoOf(e.ts)}</span>
                  {e.anon && <span style={{ color: "#cbd5e1" }}>· אורחת</span>}
                </div>
              </div>
              {expandedErr === e.id && e.stack && (
                <pre style={{ fontSize: 10, color: "#64748b", background: "#f8fafc", borderRadius: 8, padding: 8, marginTop: 6, overflowX: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 180 }}>{e.stack}</pre>
              )}
            </div>
          ))}
        </div>

        {/* בקשות הצטרפות ממתינות — מנהלות שנכנסו עם Google ומחכות לאישור */}
        {requests && requests.length > 0 && (
          <div style={{ background: "white", borderRadius: 14, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", border: "2px solid #f59e0b" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 20 }}>🔔</span>
              <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14 }}>בקשות הצטרפות ממתינות ({requests.length})</span>
            </div>
            <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 12px", lineHeight: 1.5 }}>מנהלות שנכנסו עם Google וממתינות לאישור. אישור יוצר להן קבוצה ריקה — בכניסה הבאה הן יקבלו אשף הקמה.</p>
            {requests.map(r => (
              <div key={r.email} style={{ borderTop: "1px solid #f1f5f9", paddingTop: 10, marginTop: 10 }}>
                <div style={{ fontWeight: 700, color: "#1e293b", fontSize: 14 }}>{r.name || "מנהלת חדשה"}</div>
                <div style={{ fontSize: 12.5, color: "#64748b", wordBreak: "break-all", marginBottom: 8 }}>{r.email}</div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => approveRequest(r.email)} disabled={reqBusy === r.email}
                    style={{ flex: 1, background: reqBusy === r.email ? "#94a3b8" : "#16a34a", color: "white", border: "none", borderRadius: 8, padding: "9px", cursor: reqBusy === r.email ? "default" : "pointer", fontWeight: 700, fontSize: 13 }}>
                    {reqBusy === r.email ? "מאשר…" : "✓ אשר וצור קבוצה"}
                  </button>
                  <button onClick={() => rejectRequest(r.email)} disabled={reqBusy === r.email}
                    style={{ background: "#fee2e2", color: "#b91c1c", border: "none", borderRadius: 8, padding: "9px 14px", cursor: "pointer", fontWeight: 700, fontSize: 13 }}>
                    דחה
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* כלי: יצירת קבוצה + הזמנה למנהלת חדשה */}
        <div style={{ background: "white", borderRadius: 14, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
            <span style={{ fontSize: 20 }}>➕</span>
            <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14 }}>פתיחת קבוצה למנהלת חדשה</span>
          </div>
          <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 10px", lineHeight: 1.5 }}>הקלידי את כתובת ה-Gmail של המנהלת. תיווצר קבוצה ריקה (ממתינה), והיא תוכל להיכנס איתה ולהקים אותה.</p>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} placeholder="gmail של המנהלת" type="email"
              style={{ ...S.input, flex: 1, margin: 0 }} />
            <button onClick={createTeamInvite} disabled={inviteBusy} style={{ background: inviteBusy ? "#94a3b8" : pc, color: "white", border: "none", borderRadius: 8, padding: "0 16px", cursor: inviteBusy ? "default" : "pointer", fontWeight: 700, fontSize: 13, whiteSpace: "nowrap" }}>
              {inviteBusy ? "יוצר…" : "צור הזמנה"}
            </button>
          </div>
          {inviteMsg && inviteMsg.error && <p style={{ color: "#ef4444", fontSize: 12.5, margin: "10px 0 0", fontWeight: 600 }}>⚠️ {inviteMsg.error}</p>}
          {inviteMsg && inviteMsg.teamId && (
            <div style={{ background: "#dcfce7", borderRadius: 10, padding: "10px 12px", marginTop: 10, fontSize: 12.5, color: "#166534", lineHeight: 1.6 }}>
              ✅ {inviteMsg.reused ? "כבר קיימת הזמנה" : "נוצרה קבוצה"} עבור <strong>{inviteMsg.email}</strong> (קוד: <strong>{inviteMsg.teamId}</strong>).<br />
              עכשיו המנהלת יכולה להיכנס עם אותו Gmail, והאשף ייפתח.
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, margin: "4px 2px 0" }}>
          <span style={{ fontSize: 18 }}>👥</span>
          <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 15 }}>קבוצות במערכת</span>
          <button onClick={refreshTeams} style={{ marginRight: "auto", background: "transparent", border: "none", color: pc, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>↻ רענן</button>
        </div>

        {teams === null && <div style={{ textAlign: "center", color: "#94a3b8", fontSize: 13, padding: 18 }}>טוען קבוצות…</div>}
        {teams && teams.length === 0 && <div style={{ background: "white", borderRadius: 14, padding: 18, textAlign: "center", color: "#94a3b8", fontSize: 13 }}>אין עדיין קבוצות באינדקס. קבוצה תופיע כאן אחרי שמנהל/ת מתחבר/ת בפעם הראשונה.</div>}

        {teams && teams.map(t => {
          const pending = (t.status || "active") === "pending";
          const isTrial = t.plan === "trial";
          const trialExpired = isTrial && t.trialEndsAt && new Date(t.trialEndsAt).getTime() < Date.now();
          const planChip = t.plan === "paid" ? { txt: "💰 שולם", bg: "#dcfce7", c: "#166534" }
            : trialExpired ? { txt: "⏰ ניסיון פג", bg: "#fee2e2", c: "#b91c1c" }
            : isTrial ? { txt: "🎁 ניסיון עד " + formatShort((t.trialEndsAt || "").split("T")[0]), bg: "#fef9c3", c: "#854d0e" }
            : null;
          return (
            <div key={t.teamId} style={{ background: "white", borderRadius: 14, padding: "14px 16px", boxShadow: "0 2px 8px rgba(0,0,0,0.06)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ fontWeight: 800, color: "#1e293b", fontSize: 14, overflowWrap: "anywhere" }}>{t.teamName || t.teamId}</div>
                <span style={{ marginRight: "auto", fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 8, background: pending ? "#fef3c7" : "#dcfce7", color: pending ? "#92400e" : "#166534" }}>
                  {pending ? "⏳ ממתינה" : "✅ פעילה"}
                </span>
                {planChip && <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 9px", borderRadius: 8, background: planChip.bg, color: planChip.c, whiteSpace: "nowrap" }}>{planChip.txt}</span>}
              </div>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 4, overflowWrap: "anywhere" }}>{t.ownerEmail || "—"}</div>
              <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>
                {t.playerCount || 0} שחקניות{t.createdAt ? ` · נוצרה ${formatShort(t.createdAt.split("T")[0])}` : ""} · <code style={{ fontSize: 10 }}>{t.teamId}</code>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                {pending ? (
                  <button disabled={busyId === t.teamId} onClick={() => act(t.teamId, "active")}
                    style={{ flex: 1, padding: "9px", background: "#22c55e", color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 700, opacity: busyId === t.teamId ? 0.6 : 1 }}>
                    {busyId === t.teamId ? "…" : "✅ אשר והפעל"}
                  </button>
                ) : (
                  <button disabled={busyId === t.teamId || t.teamId === DEFAULT_TEAM} onClick={() => act(t.teamId, "pending")}
                    style={{ flex: 1, padding: "9px", background: t.teamId === DEFAULT_TEAM ? "#e2e8f0" : "#fff", color: t.teamId === DEFAULT_TEAM ? "#94a3b8" : "#ef4444", border: `1px solid ${t.teamId === DEFAULT_TEAM ? "#e2e8f0" : "#fecaca"}`, borderRadius: 10, cursor: t.teamId === DEFAULT_TEAM ? "default" : "pointer", fontSize: 13, fontWeight: 700, opacity: busyId === t.teamId ? 0.6 : 1 }}>
                    {t.teamId === DEFAULT_TEAM ? "🔒 הבינלאומי (קבוע)" : (busyId === t.teamId ? "…" : "⏸️ השהה")}
                  </button>
                )}
                <button disabled={busyId === t.teamId}
                  title={t.hidePromoBanner ? "הפרסומת מוסתרת בקבוצה זו — לחצי להצגה" : "הפרסומת מוצגת לשחקניות — לחצי להשתקה"}
                  onClick={async () => { setBusyId(t.teamId); await setTeamPromoHidden(t.teamId, !t.hidePromoBanner); await refreshTeams(); setBusyId(null); }}
                  style={{ padding: "9px 12px", background: t.hidePromoBanner ? "#f1f5f9" : "#e0e7ff", color: t.hidePromoBanner ? "#94a3b8" : "#3730a3", border: "1px solid " + (t.hidePromoBanner ? "#e2e8f0" : "#c7d2fe"), borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 800, opacity: busyId === t.teamId ? 0.6 : 1 }}>
                  {t.hidePromoBanner ? "🔕 פרסומת" : "📣 פרסומת"}
                </button>
                {t.teamId !== DEFAULT_TEAM && t.plan !== "paid" && (
                  <button disabled={busyId === t.teamId} onClick={async () => { setBusyId(t.teamId); await setTeamPaid(t.teamId); await refreshTeams(); setBusyId(null); }}
                    style={{ padding: "9px 12px", background: "#dcfce7", color: "#166534", border: "1px solid #86efac", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 800, opacity: busyId === t.teamId ? 0.6 : 1 }}>💰 שולם</button>
                )}
                {t.teamId !== DEFAULT_TEAM && isTrial && (
                  <button disabled={busyId === t.teamId} onClick={async () => { setBusyId(t.teamId); await extendTrial(t.teamId, 14); await refreshTeams(); setBusyId(null); }}
                    style={{ padding: "9px 12px", background: "#fef9c3", color: "#854d0e", border: "1px solid #fde047", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 800, opacity: busyId === t.teamId ? 0.6 : 1 }}>➕14</button>
                )}
                <button disabled={busyId === t.teamId} onClick={() => openChat(t)}
                  title="צפייה בצ'אט הקבוצה ומחיקת הודעות — שחקנית יכולה למחוק רק את שלה"
                  style={{ padding: "9px 12px", background: "#f0f9ff", color: "#0369a1", border: "1px solid #bae6fd", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 800, opacity: busyId === t.teamId ? 0.6 : 1 }}>💬 צ׳אט</button>
                <button disabled={busyId === t.teamId} onClick={() => { setResetTarget(t); setResetErr(""); }}
                  title="איפוס נוכחות, ארכיון ותוצאות משחקים — השחקניות והאירועים נשארים"
                  style={{ padding: "9px 12px", background: "#fff7ed", color: "#c2410c", border: "1px solid #fed7aa", borderRadius: 10, cursor: busyId === t.teamId ? "default" : "pointer", fontSize: 13, fontWeight: 800, opacity: busyId === t.teamId ? 0.6 : 1 }}>♻️ איפוס</button>
                {t.teamId !== DEFAULT_TEAM && (
                  <button disabled={busyId === t.teamId} onClick={() => { setDeleteTarget(t); setConfirmText(""); setDelErr(""); }}
                    style={{ padding: "9px 12px", background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 10, cursor: busyId === t.teamId ? "default" : "pointer", fontSize: 13, fontWeight: 700, opacity: busyId === t.teamId ? 0.6 : 1 }}>🗑</button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── מודרציית צ'אט ─────────────────────────────────────────────────
          אישור בשתי לחיצות בתוך השורה עצמה, ולא מודל נוסף: המחיקה כאן היא
          פעולה נקודתית וחוזרת, וההודעה שמוחקים חייבת להישאר מול העיניים. */}
      {chatTeam && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, zIndex: 1000 }}
          onClick={() => { if (!chatBusy) { setChatTeam(null); setChatMsgs(null); } }}>
          <div onClick={e => e.stopPropagation()} style={{ background: "white", borderRadius: 18, width: "100%", maxWidth: 520, maxHeight: "82vh", display: "flex", flexDirection: "column", boxShadow: "0 10px 40px rgba(0,0,0,0.3)", overflow: "hidden" }}>
            <div style={{ padding: "16px 20px 12px", borderBottom: "1px solid #e2e8f0" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 22 }}>💬</span>
                <h3 style={{ fontSize: 16, fontWeight: 800, color: "#1e293b", margin: 0, overflowWrap: "anywhere" }}>צ׳אט — {chatTeam.teamName || chatTeam.teamId}</h3>
                <button onClick={() => { if (!chatBusy) { setChatTeam(null); setChatMsgs(null); } }}
                  style={{ marginRight: "auto", background: "none", border: "none", cursor: "pointer", fontSize: 20, color: "#94a3b8", padding: 0, lineHeight: 1 }} aria-label="סגירה">×</button>
              </div>
              <p style={{ fontSize: 12, color: "#64748b", margin: "6px 0 0", lineHeight: 1.6 }}>
                60 ההודעות האחרונות, החדשה למעלה. מחיקה מסירה את ההודעה מיד אצל כל השחקניות ואינה הפיכה.
              </p>
            </div>

            {chatErr && <div style={{ background: "#fef2f2", color: "#dc2626", fontSize: 12.5, fontWeight: 700, padding: "10px 20px" }}>{chatErr}</div>}

            <div style={{ overflowY: "auto", padding: "8px 12px 14px", flex: 1 }}>
              {chatMsgs === null && <p style={{ fontSize: 13, color: "#94a3b8", textAlign: "center", padding: 24 }}>טוען…</p>}
              {chatMsgs && chatMsgs.length === 0 && !chatErr && <p style={{ fontSize: 13, color: "#94a3b8", textAlign: "center", padding: 24 }}>אין הודעות בצ׳אט של הקבוצה הזו</p>}
              {chatMsgs && chatMsgs.map(m => {
                const asking = chatConfirm === m.docId;
                const busy = chatBusy === m.docId;
                return (
                  <div key={m.docId} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "9px 8px", borderBottom: "1px solid #f1f5f9", background: asking ? "#fef2f2" : "transparent", borderRadius: 8 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 800, color: "#1e293b" }}>{m.name}</span>
                        <span style={{ fontSize: 11, color: "#94a3b8" }}>{m.ts ? new Date(m.ts).toLocaleString("he-IL", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}</span>
                      </div>
                      <div style={{ fontSize: 13.5, color: "#475569", lineHeight: 1.55, overflowWrap: "anywhere", whiteSpace: "pre-wrap", marginTop: 2 }}>{m.text}</div>
                    </div>
                    {asking ? (
                      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                        <button disabled={busy} onClick={() => deleteChatMsg(m.docId)}
                          style={{ padding: "6px 12px", background: "#dc2626", color: "white", border: "none", borderRadius: 8, cursor: busy ? "default" : "pointer", fontSize: 12.5, fontWeight: 800, opacity: busy ? 0.6 : 1 }}>
                          {busy ? "מוחק…" : "כן, מחק"}
                        </button>
                        <button disabled={busy} onClick={() => setChatConfirm(null)}
                          style={{ padding: "6px 10px", background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12.5, fontWeight: 700 }}>ביטול</button>
                      </div>
                    ) : (
                      <button disabled={chatBusy !== null} onClick={() => setChatConfirm(m.docId)} title="מחיקת ההודעה"
                        style={{ flexShrink: 0, padding: "6px 10px", background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", borderRadius: 8, cursor: "pointer", fontSize: 13, fontWeight: 700, opacity: chatBusy !== null ? 0.5 : 1 }}>🗑</button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {resetTarget && (() => {
        const busy = busyId === resetTarget.teamId;
        const name = resetTarget.teamName || resetTarget.teamId;
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, zIndex: 1000 }}
            onClick={() => { if (!busy) { setResetTarget(null); setResetErr(""); } }}>
            <div onClick={e => e.stopPropagation()} style={{ background: "white", borderRadius: 18, padding: 22, width: "100%", maxWidth: 380, boxShadow: "0 10px 40px rgba(0,0,0,0.3)" }}>
              <div style={{ fontSize: 40, textAlign: "center" }}>♻️</div>
              <h3 style={{ color: "#c2410c", fontSize: 18, fontWeight: 800, textAlign: "center", margin: "8px 0 6px" }}>איפוס פעילות — «{name}»</h3>
              <p style={{ fontSize: 13, color: "#475569", margin: "0 0 10px", lineHeight: 1.7 }}>
                מתאים למעבר מבדיקות לשימוש אמיתי.
              </p>
              <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 10, padding: "10px 12px", marginBottom: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: "#c2410c", marginBottom: 4 }}>יימחק</div>
                <div style={{ fontSize: 13, color: "#7c2d12", lineHeight: 1.7 }}>
                  כל אישורי ההגעה · הארכיון והסטטיסטיקה · תוצאות המשחקים
                </div>
              </div>
              <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 10, padding: "10px 12px", marginBottom: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 800, color: "#166534", marginBottom: 4 }}>יישאר</div>
                <div style={{ fontSize: 13, color: "#14532d", lineHeight: 1.7 }}>
                  השחקניות וחשבונותיהן · הפרופילים · האירועים עצמם · ההגדרות · התמונות וההודעות
                </div>
              </div>
              <p style={{ fontSize: 11.5, color: "#64748b", margin: "0 0 12px", textAlign: "center" }}>
                הגיבוי הלילי שומר snapshot מלא — הפעולה הפיכה.
              </p>
              {resetErr && <p style={{ color: "#dc2626", fontSize: 12, margin: "0 0 8px", fontWeight: 600, textAlign: "center" }}>⚠️ {resetErr}</p>}
              <div style={{ display: "flex", gap: 8 }}>
                <button disabled={busy} onClick={() => { setResetTarget(null); setResetErr(""); }}
                  style={{ flex: 1, padding: 12, background: "#f1f5f9", color: "#475569", border: "none", borderRadius: 12, cursor: "pointer", fontSize: 14, fontWeight: 700 }}>ביטול</button>
                <button disabled={busy} onClick={doReset}
                  style={{ flex: 1, padding: 12, background: busy ? "#fdba74" : "#ea580c", color: "white", border: "none", borderRadius: 12, cursor: busy ? "default" : "pointer", fontSize: 14, fontWeight: 800 }}>
                  {busy ? "מאפס…" : "♻️ אפס"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {resetDone && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, zIndex: 1000 }}
          onClick={() => setResetDone(null)}>
          <div onClick={e => e.stopPropagation()} style={{ background: "white", borderRadius: 18, padding: 22, width: "100%", maxWidth: 340, textAlign: "center", boxShadow: "0 10px 40px rgba(0,0,0,0.3)" }}>
            <div style={{ fontSize: 40 }}>✅</div>
            <h3 style={{ fontSize: 17, fontWeight: 800, margin: "8px 0 10px" }}>«{resetDone.teamName}» אופסה</h3>
            <div style={{ fontSize: 13, color: "#475569", lineHeight: 2, textAlign: "start", background: "#f8fafc", borderRadius: 10, padding: "10px 14px" }}>
              נמחקו <b>{resetDone.attendanceDocs}</b> רשומות נוכחות<br />
              נמחקו <b>{resetDone.archived}</b> אירועים מהארכיון<br />
              נוקו <b>{resetDone.results}</b> תוצאות משחקים
            </div>
            <button onClick={() => { setResetDone(null); window.location.reload(); }}
              style={{ width: "100%", marginTop: 14, padding: 12, background: "#0f172a", color: "white", border: "none", borderRadius: 12, cursor: "pointer", fontSize: 14, fontWeight: 800 }}>סגור ורענן</button>
          </div>
        </div>
      )}

      {deleteTarget && (() => {
        const expected = deleteTarget.teamName || deleteTarget.teamId;
        const match = confirmText.trim() === expected;
        const busy = busyId === deleteTarget.teamId;
        return (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, zIndex: 1000 }}
            onClick={() => { if (!busy) { setDeleteTarget(null); setConfirmText(""); setDelErr(""); } }}>
            <div onClick={e => e.stopPropagation()} style={{ background: "white", borderRadius: 18, padding: 22, width: "100%", maxWidth: 380, boxShadow: "0 10px 40px rgba(0,0,0,0.3)" }}>
              <div style={{ fontSize: 40, textAlign: "center" }}>⚠️</div>
              <h3 style={{ color: "#dc2626", fontSize: 18, fontWeight: 800, textAlign: "center", margin: "8px 0 6px" }}>מחיקת קבוצה לצמיתות</h3>
              <p style={{ fontSize: 13, color: "#475569", textAlign: "center", margin: "0 0 6px", lineHeight: 1.6 }}>
                פעולה זו תמחק <b>לצמיתות</b> את הקבוצה «{expected}», כולל כל השחקניות, החשבונות, הנוכחות, התמונות וכל הנתונים. <b>לא ניתן לשחזר.</b>
              </p>
              <p style={{ fontSize: 12, color: "#64748b", textAlign: "center", margin: "10px 0 6px" }}>כדי לאשר, הקלידי את שם הקבוצה במדויק:</p>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#1e293b", textAlign: "center", background: "#f1f5f9", borderRadius: 8, padding: "6px", marginBottom: 8 }}>{expected}</div>
              <input value={confirmText} onChange={e => { setConfirmText(e.target.value); setDelErr(""); }} placeholder="הקלידי כאן את שם הקבוצה"
                style={{ ...S.input, textAlign: "center", border: `2px solid ${match ? "#22c55e" : "#e2e8f0"}` }} autoFocus />
              {delErr && <p style={{ color: "#dc2626", fontSize: 12, margin: "0 0 8px", fontWeight: 600, textAlign: "center" }}>⚠️ {delErr}</p>}
              <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
                <button disabled={busy} onClick={() => { setDeleteTarget(null); setConfirmText(""); setDelErr(""); }}
                  style={{ flex: 1, padding: 12, background: "#f1f5f9", color: "#475569", border: "none", borderRadius: 12, cursor: "pointer", fontSize: 14, fontWeight: 700 }}>ביטול</button>
                <button disabled={!match || busy} onClick={doDelete}
                  style={{ flex: 1, padding: 12, background: (!match || busy) ? "#fca5a5" : "#dc2626", color: "white", border: "none", borderRadius: 12, cursor: (!match || busy) ? "default" : "pointer", fontSize: 14, fontWeight: 800 }}>
                  {busy ? "מוחק…" : "🗑 מחק לצמיתות"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
export { SuperAdminScreen };
