import { useState, useEffect, useRef } from "react";
import { storage, auth } from "../firebase";
import { ref, deleteObject, uploadBytes, getDownloadURL } from "firebase/storage";
import { S } from "../styles/S";
import { KEYS, DEFAULT_TEAM, SUPER_ADMIN_EMAIL } from "../lib/constants";
import { makeupVisible, cameRec, isMakeup, MAKEUP_TEAM } from "../lib/makeup";
import { useBack } from "../lib/back";
import { splitLink } from "../components/NotifLink";
// הודעה + פוש חד-פעמי: עד שאפי מאשר, רק אפי רואה את האפשרות (29.11.26)
const NOTIF_PUSH_FOR_ALL = true; // פתוח למירי מ-29.11.26 (אפי אישר)
import {
  formatDate, formatShort, getNextEvent, todayStr, monthDay, birthdayLabel, isWeekStart, DEFAULT_INVITE, buildInvite,
  isBirthdayToday, isBirthdayTomorrow, attendanceWords, eventPhase, eventStateLabel, rosterOf, notifExpired, expiryLabel,
} from "../lib/utils";
import { CURRENT_TEAM, load, save, adminResetPlayer, adminDeletePlayerRemote, adminResetPlayerToSetupRemote, notifyTeamPushRemote, adminPushStatusRemote, setPlayerManagerRemote } from "../lib/db";
import ReminderCard from "../components/ReminderCard";
import ThemeToggle from "../components/ThemeToggle";
import { useTabCarousel, usePhoneLayout } from "../lib/useTabCarousel";
import { holidayLabel } from "../lib/holidays";
import { TournamentAdmin, TourDayRows } from "../components/Tournament";
import { calendarTournament, tournamentDay } from "../lib/tournament";
import PaymentCard from "../components/PaymentCard";
import AdminGuide from "./adminGuide";
import { loadExcelJS, compressImage } from "../lib/images";
import { AttModal, CalEventRow, Empty, Label, LegendEventsModal, OutcomeBadge, BottomNav, SideRail } from "../components/shared";
import useNow from "../lib/useNow";
import { useIsDesktop, SiteChrome, AdminStrip } from "../site/Site";
import PlayersDesktop from "../site/PlayersDesktop";
import { nextGameOf } from "../components/NextGameStrip";
import { phoneNewAdmin } from "../lib/phoneNew";
import { ytId, liveActive, liveAdminVisible, needsUnlisted } from "../lib/live";

// ── ADMIN GALLERY (מחיקה גורפת למנהל) ─────────────────────────────────────────
function AdminGallery({ gallery, upd, pc, sc, askConfirm }) {
  const [selected, setSelected] = useState(null);
  useBack(!!selected, () => setSelected(null));
  async function deletePhoto(item) {
    try { if (item.storagePath) await deleteObject(ref(storage, item.storagePath)); }
    catch (err) { console.error("שגיאה במחיקת קובץ מ-Storage:", err); }
    await upd.gallery(gallery.filter(g => g.id !== item.id));
    setSelected(null);
  }
  if (!gallery || gallery.length === 0) return <Empty icon="📸" text="אין תמונות מהמשחק" />;
  return (
    <div>
      <p style={{ fontSize: 12, color: "#94a3b8", marginBottom: 12 }}>כמנהל ניתן למחוק כל תמונה.</p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8 }}>
        {[...gallery].reverse().map(item => (
          <div key={item.id} style={{ borderRadius: 12, overflow: "hidden", position: "relative" }}>
            <img src={item.photo} onClick={() => setSelected(item)} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", cursor: "pointer" }} />
            <button onClick={() => askConfirm(`למחוק את התמונה של ${item.playerName}?`, () => deletePhoto(item))}
              style={{ position: "absolute", top: 6, left: 6, background: "rgba(239,68,68,0.92)", color: "white", border: "none", borderRadius: 8, width: 30, height: 30, fontSize: 14, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
              🗑️
            </button>
            <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, background: "linear-gradient(transparent, rgba(0,0,0,0.65))", padding: "16px 8px 6px" }}>
              <div style={{ color: "white", fontSize: 11, fontWeight: 600 }}>{item.playerName}</div>
              <div style={{ color: "rgba(255,255,255,0.75)", fontSize: 10 }}>{item.eventTitle || new Date(item.date).toLocaleDateString("he-IL")}</div>
            </div>
          </div>
        ))}
      </div>
      {selected && (
        <div onClick={() => setSelected(null)} style={{ position: "fixed", top: 0, left: 0, right: 0, bottom: 0, background: "rgba(0,0,0,0.92)", zIndex: 1000, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <img src={selected.photo} style={{ maxWidth: "100%", maxHeight: "75vh", borderRadius: 12, objectFit: "contain" }} />
          <div style={{ color: "white", fontSize: 13, fontWeight: 600, marginTop: 12 }}>{selected.playerName}</div>
          <button onClick={(e) => { e.stopPropagation(); askConfirm(`למחוק את התמונה של ${selected.playerName}?`, () => deletePhoto(selected)); }}
            style={{ marginTop: 16, background: "#ef4444", color: "white", border: "none", borderRadius: 10, padding: "9px 22px", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>
            🗑️ מחק תמונה
          </button>
          <div style={{ color: "rgba(255,255,255,0.45)", fontSize: 12, marginTop: 16 }}>לחץ לסגירה</div>
        </div>
      )}
    </div>
  );
}

// ── ADMIN ONBOARDING (אשף הקמת קבוצה למנהלת חדשה) ─────────────────────────────
function AdminOnboarding({ settings, players, upd, pc, sc, isPending, onFinish }) {
  const [step, setStep] = useState(1);
  const [teamName, setTeamName] = useState(settings?.teamName && settings.teamName !== "הקבוצה שלי" ? settings.teamName : "");
  const [newPlayer, setNewPlayer] = useState("");
  const [copied, setCopied] = useState(false);

  const inviteLink = `${window.location.origin}/?team=${CURRENT_TEAM}`;

  async function saveName() {
    const t = teamName.trim();
    if (!t) return;
    await upd.settings({ ...settings, teamName: t });
    setStep(2);
  }
  async function addPlayer() {
    const n = newPlayer.trim();
    if (!n) return;
    await upd.players([...players, { id: Date.now(), name: n, phone: "", email: "", address: "", whatsapp: "" }]);
    setNewPlayer("");
  }
  async function finish() { await completeWizard(); }
  async function skipWizard() {
    // יציאה מהאשף לפאנל הניהול בלי להשלים — שומר את מה שכבר הוקלד ומסמן שלא להציג שוב.
    await completeWizard();
  }
  // שומר onboardingDone+teamName מבלי לדרוס שדות אחרים (צבעים וכו') שאולי נשמרו במקביל.
  // קורא את ה-settings הטרי מהדיסק ומאחה עליו, במקום להסתמך על ה-prop שאולי התיישן.
  async function completeWizard() {
    let base = settings || {};
    try { const fresh = await load(KEYS.settings, null); if (fresh) base = fresh; } catch {}
    await upd.settings({ ...base, teamName: teamName.trim() || base.teamName, onboardingDone: true });
    onFinish();
  }
  function copyLink() {
    try { navigator.clipboard.writeText(inviteLink); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch {}
  }
  function shareWhatsapp() {
    const msg = buildInvite(settings && settings.inviteMessage, teamName, inviteLink);
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
  }

  const btn = { background: pc, color: "white", border: "none", borderRadius: 12, padding: "14px", fontSize: 16, fontWeight: 800, cursor: "pointer", width: "100%" };
  const btnGhost = { background: "transparent", color: "#94a3b8", border: "none", padding: "10px", fontSize: 13, cursor: "pointer", width: "100%" };

  return (
    <div style={{ minHeight: "100vh", background: `linear-gradient(160deg, ${pc}, ${pc}cc)`, display: "flex", flexDirection: "column" }}>
      {/* מד התקדמות */}
      <div style={{ padding: "20px 20px 0" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <span style={{ width: 60 }} />
          <span style={{ color: "rgba(255,255,255,0.9)", fontSize: 13, fontWeight: 700 }}>צעד {step} מתוך 3</span>
          <button onClick={skipWizard} style={{ width: 60, background: "transparent", border: "none", color: "rgba(255,255,255,0.7)", fontSize: 12, cursor: "pointer", textAlign: "left" }}>דלגי ✕</button>
        </div>
        <div style={{ height: 6, background: "rgba(255,255,255,0.25)", borderRadius: 99, overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${(step / 3) * 100}%`, background: sc, borderRadius: 99, transition: "width 0.4s ease" }} />
        </div>
      </div>

      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", padding: "24px 22px" }}>
        <div style={{ background: "white", borderRadius: 20, padding: "28px 22px", boxShadow: "0 12px 40px rgba(0,0,0,0.2)" }}>

          {/* צעד 1 — שם הקבוצה */}
          {step === 1 && (
            <>
              <div style={{ fontSize: 44, textAlign: "center" }}>🏐</div>
              <h2 style={{ fontSize: 22, fontWeight: 800, color: pc, textAlign: "center", margin: "8px 0 4px" }}>ברוכה הבאה!</h2>
              <p style={{ fontSize: 14, color: "#64748b", textAlign: "center", margin: "0 0 22px" }}>בואי נקים את הקבוצה שלך בכמה צעדים פשוטים. איך קוראים לקבוצה?</p>
              <input value={teamName} onChange={e => setTeamName(e.target.value)} onKeyDown={e => e.key === "Enter" && saveName()}
                placeholder="לדוגמה: קבוצת הכדורשת של הבינלאומי" autoFocus
                style={{ ...S.input, fontSize: 16, textAlign: "center", margin: "0 0 18px" }} />
              <button onClick={saveName} disabled={!teamName.trim()} style={{ ...btn, opacity: teamName.trim() ? 1 : 0.5 }}>המשך ←</button>
            </>
          )}

          {/* צעד 2 — הוספת שחקניות */}
          {step === 2 && (
            <>
              <div style={{ fontSize: 44, textAlign: "center" }}>👥</div>
              <h2 style={{ fontSize: 21, fontWeight: 800, color: pc, textAlign: "center", margin: "8px 0 4px" }}>מי השחקניות?</h2>
              <p style={{ fontSize: 13.5, color: "#64748b", textAlign: "center", margin: "0 0 18px" }}>הוסיפי את שמות השחקניות (אפשר גם אחר כך).</p>
              <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
                <input value={newPlayer} onChange={e => setNewPlayer(e.target.value)} onKeyDown={e => e.key === "Enter" && addPlayer()}
                  placeholder="שם שחקנית" autoFocus style={{ ...S.input, flex: 1, margin: 0 }} />
                <button onClick={addPlayer} disabled={!newPlayer.trim()} style={{ background: pc, color: "white", border: "none", borderRadius: 10, padding: "0 18px", cursor: "pointer", fontWeight: 800, fontSize: 22, opacity: newPlayer.trim() ? 1 : 0.5 }}>+</button>
              </div>
              {players.length > 0 ? (
                <div style={{ maxHeight: 200, overflowY: "auto", marginBottom: 18 }}>
                  {players.map((p, i) => (
                    <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 12px", background: "#f8fafc", borderRadius: 10, marginBottom: 6 }}>
                      <span style={{ width: 24, height: 24, borderRadius: "50%", background: sc, color: pc, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, fontWeight: 800, flexShrink: 0 }}>{i + 1}</span>
                      <span style={{ fontSize: 15, fontWeight: 600, color: "#1e293b", flex: 1 }}>{p.name}</span>
                      <button onClick={() => upd.players(players.filter(x => x.id !== p.id))} style={{ background: "transparent", border: "none", color: "#cbd5e1", cursor: "pointer", fontSize: 15 }}>🗑</button>
                    </div>
                  ))}
                </div>
              ) : (
                <p style={{ fontSize: 12.5, color: "#94a3b8", textAlign: "center", margin: "0 0 18px" }}>עדיין לא הוספת שחקניות</p>
              )}
              <button onClick={() => setStep(3)} style={btn}>{players.length > 0 ? `המשך עם ${players.length} שחקניות ←` : "המשך ←"}</button>
              {players.length === 0 && <button onClick={() => setStep(3)} style={btnGhost}>דלגי ואוסיף אחר כך</button>}
            </>
          )}

          {/* צעד 3 — סיום + שיתוף קישור */}
          {step === 3 && (
            <>
              <div style={{ fontSize: 48, textAlign: "center" }}>🎉</div>
              <h2 style={{ fontSize: 21, fontWeight: 800, color: pc, textAlign: "center", margin: "8px 0 4px" }}>{teamName.trim() || "הקבוצה"} מוכנה!</h2>
              <p style={{ fontSize: 13.5, color: "#64748b", textAlign: "center", margin: "0 0 18px" }}>
                {players.length > 0 ? `${players.length} שחקניות נוספו. ` : ""}עכשיו שתפי את הקישור — כל שחקנית תיכנס, תבחר את שמה ותקבע סיסמה.
              </p>
              <div style={{ background: "#f1f5f9", borderRadius: 12, padding: "12px 14px", marginBottom: 14, fontSize: 13, color: pc, fontWeight: 700, wordBreak: "break-all", textAlign: "center" }}>{inviteLink}</div>
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                <button onClick={copyLink} style={{ flex: 1, background: "#e2e8f0", color: "#1e293b", border: "none", borderRadius: 10, padding: "12px", cursor: "pointer", fontSize: 14, fontWeight: 700 }}>{copied ? "✓ הועתק" : "📋 העתקי קישור"}</button>
                <button onClick={shareWhatsapp} style={{ flex: 1, background: "#25D366", color: "white", border: "none", borderRadius: 10, padding: "12px", cursor: "pointer", fontSize: 14, fontWeight: 700 }}>📱 וואטסאפ</button>
              </div>
              {isPending && (
                <div style={{ background: "#fef9c3", borderRadius: 10, padding: "10px 12px", margin: "6px 0 14px", fontSize: 12, color: "#854d0e", textAlign: "center", lineHeight: 1.5 }}>
                  ⏳ הקבוצה תיפתח לשחקניות זמן קצר לאחר אישור. בינתיים אפשר להגדיר הכל.
                </div>
              )}
              <button onClick={finish} style={btn}>סיום — לפאנל הניהול</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── ADMIN PANEL ───────────────────────────────────────────────────────────────
// רצועת ההחלקה בטלפון: הלשוניות של הסרגל התחתון ואחריהן אלה שב"עוד", באותו
// סדר (חייב להתאים ל-navItems + navMore שבתוך AdminPanel). קבוע ברמת המודול
// כי ה-hook של הקרוסלה נקרא מעל ה-early return של אשף ההקמה.
const ADMIN_SWIPE_TABS = ["attendance", "events", "notifications", "archive", "tournament", "polls", "players", "gallery", "settings"];

function AdminPanel(props) {
  // ראשון בפונקציה: יש כאן early return על אשף ההקמה, ו-useState אחריו הוא
  // "Rendered more hooks than during the previous render" ומסך לבן.
  const isDesk = useIsDesktop();
  // לשונית פתיחה מבחוץ (תזכורת הארכוב → "events"), פעם אחת
  const [tab, setTab] = useState(() => {
    try { const t = sessionStorage.getItem("adminTab"); if (t) { sessionStorage.removeItem("adminTab"); return t; } } catch {}
    return "attendance";
  });
  // המטריצה אינה בניווט התחתון. אם המסך הצטמצם בזמן שהיא פתוחה, נשארת לשונית
  // בלי כפתור שמוביל אליה — מחזירים לסטטיסטיקה, שהיא המקבילה הניידת שלה.
  useEffect(() => { if (!isDesk && tab === "matrix") setTab("archive"); }, [isDesk, tab]);
  // "חזור" בלשונית אחרת מחזיר קודם ללשונית הנוכחות, ורק אחריה יוצא מהפאנל
  useBack(tab !== "attendance", () => setTab("attendance"));
  // קרוסלת הלשוניות (טלפון בלבד) — ראה lib/useTabCarousel. מעל ה-early return.
  const isPhone = usePhoneLayout() && !isDesk;
  const car = useTabCarousel({ enabled: isPhone, tab, setTab, tabs: ADMIN_SWIPE_TABS });
  const { pc, sc, onBack, onLogout, teamMeta, askConfirm, settings, players, upd } = props;
  const isPending = (teamMeta?.status || "active") === "pending";
  // שלב 5 — ניסיון: ספירה לאחור ותשלום. המנהלת לא ננעלת; הבנות כן (נאכף ב-App).
  const isTrial = (teamMeta?.plan || "free") === "trial";
  const trialEnd = teamMeta?.trialEndsAt ? new Date(teamMeta.trialEndsAt).getTime() : null;
  const trialDaysLeft = isTrial && trialEnd ? Math.max(0, Math.ceil((trialEnd - Date.now()) / 86400000)) : null;
  const trialExpired = !!(isTrial && trialEnd && trialEnd < Date.now());
  const [showPayment, setShowPayment] = useState(trialExpired); // פג — נפתח מיד
  useBack(showPayment, () => setShowPayment(false));
  // אשף הקמה למנהלת חדשה: קבוצה שאינה הבינלאומי, טרם הושלם onboarding, ואין עדיין שחקניות.
  // אשף הקמה למנהלת חדשה: מותנה אך ורק בדגל onboardingDone (יציב — לא תלוי במספר שחקניות).
  // הבינלאומי מוחרגת (היא ותיקה ואין לה את הדגל). מנהלת שטרם השלימה רואה אשף; שהשלימה — לא.
  const [showWizard, setShowWizard] = useState(
    CURRENT_TEAM !== DEFAULT_TEAM && !settings?.onboardingDone
  );
  if (showWizard) {
    return <AdminOnboarding settings={settings} players={players} upd={upd} pc={pc} sc={sc} isPending={isPending} onFinish={() => setShowWizard(false)} />;
  }
  // ניווט תחתון: 4 ראשיים + "עוד". סטטיסטיקה עלתה לשורה הראשית ושחקניות
  // ירדה ל"עוד" — ניהול הרשימה הוא משימת הקמה, הסטטיסטיקה נצפית שוב ושוב.
  const navItems = [
    { key: "attendance", icon: "📋", label: "נוכחות" },
    { key: "events", icon: "📅", label: "אירועים" },
    { key: "notifications", icon: "💬", label: "הודעות" },
    { key: "archive", icon: "📊", label: "סטטיסטיקה" },
  ];
  const navMore = [
    { key: "tournament", icon: "🏆", label: "ספורטיאדה" },
    { key: "polls", icon: "🗳️", label: "סקר" },
    { key: "players", icon: "👥", label: "שחקניות" },
    { key: "gallery", icon: "📸", label: "תמונות מהמשחק" },
    { key: "settings", icon: "⚙️", label: "הגדרות" },
  ];

  const siteProps = {
    ctx: { players: props.players || [], events: props.events || [], archive: props.archive || [], playerProfiles: props.playerProfiles || {}, attendance: props.attendance || {} },
    tab, setTab,
    // המטריצה קיימת רק בדסקטופ: היא הסיבה לפתוח מחשב, ובטלפון היא ממילא
    // רצועה שנגררת לרוחב. בניווט התחתון היא לא מופיעה.
    items: [...navItems, ...navMore, { key: "matrix", icon: "▦", label: "מטריצה" }],
    teamName: settings && settings.teamName,
    who: "מנהלת",
    onHome: onBack,
    pc, sc,
    onLogout: () => (askConfirm ? askConfirm("להתנתק מחשבון המנהל?", onLogout) : onLogout && onLogout()),
    searchPlaceholder: "חיפוש שחקנית, אימון או משחק…",
    // לא hero שיווקי — זו קונסולת ניהול. המספרים שמנהלת רוצה בלי ללחוץ.
    hero: <AdminStrip ctx={{ players: props.players || [], attendance: props.attendance || {}, events: props.events || [], archive: props.archive || [] }}
            nextEvent={getNextEvent(props.events || [])} onGo={setTab}
            title={([...navItems, ...navMore, { key: "matrix", label: "מטריצה" }].find(i => i.key === tab) || {}).label} />,
    footerExtra: (<>
      <button onClick={() => setTab("settings")}>הגדרות</button>
      <button onClick={() => setTab("archive")}>סטטיסטיקה</button>
      <button onClick={() => setTab("gallery")}>תמונות</button>
    </>),
  };
  // preview = לשונית שכנה שחונה מחוץ למסך. הרכיב נבנה כרגיל, אבל מה שפונה
  // לשרת ברגע הטעינה (סטטוס ההתראות במסך השחקניות) מדלג כשהוא רק שכן.
  const renderTabBody = (tab, preview = false) => (
        <div className={"tab-body" + (["matrix","players","attendance","archive"].includes(tab) ? " tab-wide" : "")} style={{ padding: "16px", paddingBottom: "calc(80px + env(safe-area-inset-bottom))" }}>
          {tab === "attendance" && <AdminAttendance {...props} />}
          {tab === "events" && <AdminEvents {...props} />}
          {tab === "players" && <AdminPlayers {...props} preview={preview} />}
          {tab === "notifications" && <AdminNotifications {...props} players={props.players} playerProfiles={props.playerProfiles} />}
          {tab === "tournament" && <TournamentAdmin {...props} />}
          {tab === "polls" && <AdminPolls {...props} />}
          {tab === "gallery" && <AdminGallery {...props} />}
          {tab === "archive" && <ArchiveStats {...props} />}
          {tab === "matrix" && <AttendanceMatrix {...props} />}
          {tab === "settings" && <AdminSettings {...props} />}
        </div>
  );
  const tabBody = renderTabBody(tab);

  // הכותרת הכחולה ובאנרי הסטטוס. בקרוסלה הם חלק מכל מסך (גם מהשכנות), כדי
  // שלא יישארו במקום בזמן שהתוכן מתחתם זז.
  const nu = !isDesk && phoneNewAdmin(players); // העיצוב החדש לטלפון, בטסט
  const headerBlock = (
    <>
      {nu && (
      <div className="ph ph-top" style={{ background: `linear-gradient(160deg, ${pc}, ${pc}dd)` }}>
        <button onClick={onBack} style={{ background: "rgba(255,255,255,0.2)", border: "none", color: "white", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13 }}>← חזור</button>
        <h2>פאנל ניהול</h2>
        <ThemeToggle />
        {onLogout && <button onClick={() => askConfirm ? askConfirm("להתנתק מחשבון המנהל?", onLogout) : onLogout()} style={{ background: "rgba(255,255,255,0.2)", border: "none", color: "white", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13 }}>התנתק</button>}
      </div>
      )}
      {!isDesk && !nu && (
      <div style={{ background: `linear-gradient(160deg, ${pc}, ${pc}bb)`, padding: "18px 16px 14px", textAlign: "center", position: "relative" }}>
        <button onClick={onBack} style={{ position: "absolute", right: 14, top: 14, background: "rgba(255,255,255,0.2)", border: "none", color: "white", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13 }}>← חזור</button>
        {onLogout && <button onClick={() => askConfirm ? askConfirm("להתנתק מחשבון המנהל?", onLogout) : onLogout()} style={{ position: "absolute", left: 14, top: 14, background: "rgba(255,255,255,0.2)", border: "none", color: "white", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13 }}>🔓 התנתק</button>}
        <ThemeToggle style={{ position: "absolute", left: 14, top: onLogout ? 54 : 14 }} />
        <div style={{ fontSize: 32 }}>🔐</div>
        <h2 style={{ color: "white", fontSize: 16, fontWeight: 700, margin: "4px 0 0" }}>פאנל מנהל</h2>
      </div>
      )}
      {isPending && (
        <div style={{ background: "linear-gradient(135deg, #fef3c7, #fde68a)", borderBottom: "1px solid #fcd34d", padding: "10px 16px", display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 22 }}>⏳</span>
          <div style={{ fontSize: 12.5, color: "#92400e", fontWeight: 600, lineHeight: 1.45 }}>
            הקבוצה ממתינה לאישור — את/ה יכול/ה להקים הכול, אך <strong>השחקניות עדיין לא רואות אותה</strong>. לאחר ההפעלה — היא תיפתח לכולן.
          </div>
        </div>
      )}
      {/* שלב 5 — באנר ניסיון: ספירה לאחור (צהוב) או פג-תוקף (אדום). לחיצה פותחת את מסך התשלום. */}
      {isTrial && !trialExpired && (
        <button onClick={() => setShowPayment(true)}
          style={{ width: "100%", background: "linear-gradient(135deg, #fef9c3, #fde68a)", border: "none", borderBottom: "1px solid #fcd34d", padding: "10px 16px", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", textAlign: "right" }}>
          <span style={{ fontSize: 20 }}>🎁</span>
          <span style={{ fontSize: 12.5, color: "#92400e", fontWeight: 700, flex: 1 }}>
            תקופת ניסיון — נותרו {trialDaysLeft} ימים. להמשך שימוש ללא הפרעה ←
          </span>
        </button>
      )}
      {trialExpired && (
        <button onClick={() => setShowPayment(true)}
          style={{ width: "100%", background: "linear-gradient(135deg, #fee2e2, #fecaca)", border: "none", borderBottom: "1px solid #fca5a5", padding: "10px 16px", display: "flex", alignItems: "center", gap: 10, cursor: "pointer", textAlign: "right" }}>
          <span style={{ fontSize: 20 }}>⏰</span>
          <span style={{ fontSize: 12.5, color: "#b91c1c", fontWeight: 800, flex: 1 }}>
            תקופת הניסיון הסתיימה — השחקניות נעולות. לחידוש ←
          </span>
        </button>
      )}
    </>
  );

  return (
    <div className={"app-shell" + (isDesk ? " st-app" : "") + (isPhone ? " vb-shell" : "")} style={isPhone ? undefined : { minHeight: "100vh" }} ref={car.shellRef} {...car.shellSwipe}>
      {/* דסקטופ בלבד (≥900px): הניווט התחתון הופך לסרגל צד ימני.
          ילד ראשון + פריסת שורה ב-RTL = הסרגל יושב מימין. במובייל הוא מוסתר. */}
      {!isDesk && <SideRail items={navItems} moreItems={navMore} active={tab} onChange={setTab}
        pc={pc} teamName={settings && settings.teamName} onHome={onBack} />}
      {/* מתחת ל-900px display:contents — הפריסה במובייל זהה לחלוטין לקודמתה */}
      <div className="app-main">
      {!isPhone && headerBlock}
      {showPayment && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 950, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }} onClick={() => setShowPayment(false)}>
          <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 380 }}>
            <PaymentCard pc={pc} sc={sc} expired={trialExpired} daysLeft={trialDaysLeft} onClose={() => setShowPayment(false)} />
          </div>
        </div>
      )}
      {!isDesk && <BottomNav items={navItems} moreItems={navMore} active={tab} onChange={setTab} pc={pc} />}
      {isDesk ? <SiteChrome {...siteProps}>{tabBody}</SiteChrome> : isPhone ? (
        <div className="vb-pager">
          <div className="vb-pane" ref={car.paneRef}>{headerBlock}{tabBody}</div>
          {car.nextTab && (
            <div className="vb-pane vb-incoming" ref={car.nextRef} data-dir="1" data-tab={car.nextTab} aria-hidden="true">
              {headerBlock}{renderTabBody(car.nextTab, true)}
            </div>
          )}
          {car.prevTab && (
            <div className="vb-pane vb-incoming" ref={car.prevRef} data-dir="-1" data-tab={car.prevTab} aria-hidden="true">
              {headerBlock}{renderTabBody(car.prevTab, true)}
            </div>
          )}
        </div>
      ) : tabBody}
      </div>
    </div>
  );
}

// ── ADMIN ATTENDANCE ──────────────────────────────────────────────────────────
function AdminAttendance({ players, events, archive, attendance, playerProfiles, upd, pc, sc, askConfirm, settings, notify }) {
  const isDesk = useIsDesktop();
  const nu = !isDesk && phoneNewAdmin(players);
  const [attModal, setAttModal] = useState(null);
  // תזכורת אישית בוואטסאפ: רשימה שנפתחת, ולכל שחקנית כפתור משלה. למי כבר
  // נשלח נשמר במכשיר (localStorage) — יציאה לוואטסאפ וחזרה לא מאפסת את הסימון.
  const [waOpen, setWaOpen] = useState(false);
  const [waSent, setWaSent] = useState(() => {
    try { return JSON.parse(localStorage.getItem("waSent") || "{}"); } catch { return {}; }
  });
  const [viewId, setViewId] = useState(null);     // אירוע שנבחר לצפייה במקום הקרוב

  // ── איזה אירוע מוצג כאן ──────────────────────────────────────────────────
  // getNextEvent מחזיר רק אירוע עם date >= today. כלומר בחצות של יום האירוע
  // הוא נעלם מהמסך הזה — בדיוק בבוקר שאחריו, כשהמנהלת ניגשת לארכב ורוצה
  // לתקן את מי שאישרה ולא הגיעה. האירוע עדיין קיים ב-events עד הארכוב, אז
  // מאפשרים לחזור אליו במפורש.
  const isPastEv = (e) => {
    const td = todayStr();
    if (e.date < td) return true;
    if (e.date > td) return false;
    const d = new Date();
    return (e.time || "00:00") <= `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  };
  const upcoming = getNextEvent(events);
  const shortOpp = (o) => String(o).replace(/\s*\([^)]*\)/g, "").trim() || o;
  const pastPending = [...events]
    .filter(e => e.open !== false && !e.cancelled && isPastEv(e))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0] || null;
  // שתי לשוניות (אפי, 23.11.26): האירוע הקרוב + המשחק הבא בתור — אותו משחק שבפס
  // הצהוב אצל הבנות. כל לשונית = אותו מסך בדיוק (ריבועים, תזכורות, רשימה) לאירוע שלה.
  const secondGame = upcoming ? nextGameOf(events, upcoming) : null;
  const nextEvent = (viewId && events.find(e => String(e.id) === String(viewId))) || upcoming || pastPending;
  const onTabs = !!secondGame && (!viewId || String(viewId) === String(upcoming.id) || String(viewId) === String(secondGame.id));
  const showSwitch = pastPending && nextEvent && String(pastPending.id) !== String(nextEvent.id);

  // ── תיקון סימון אחרי שהאירוע חלף ─────────────────────────────────────────
  // רק אחרי שהזמן עבר: לפני האירוע "מי שאמרה שתגיע" היא כוונה, לא נוכחות,
  // ותיקון מראש הוא ניחוש. דיאלוג הארכוב מבקש מהמנהלת לאמת את הנתונים —
  // עד היום לא הייתה לה שום דרך לתקן את מה שגילתה באימות (הרשימה הייתה
  // לקריאה בלבד), וזה היה חצי פיצ'ר.
  const evNow = useNow();
  const evPhase = eventPhase(nextEvent, evNow);
  const eventPassed = !!nextEvent && isPastEv(nextEvent);
  // אחרי שהאירוע קרה המספרים הם דיווח, לא תחזית
  const evWords = attendanceWords(eventPassed ? "done" : "before");

  const evLabel = nextEvent ? `${nextEvent.type === "training" ? "אימון" : "משחק"} ${formatShort(nextEvent.date)}` : "";

  // Birthday reminders for admin
  const birthdaysToday = rosterOf(players).filter(p => isBirthdayToday((playerProfiles[p.id] || {}).birthday));
  const birthdaysTomorrow = rosterOf(players).filter(p => isBirthdayTomorrow((playerProfiles[p.id] || {}).birthday));

  const BirthdayBanners = () => (
    <>
      {birthdaysTomorrow.length > 0 && (
        <div className="bday-ban" style={{ background: "linear-gradient(135deg, #fef3c7, #fde68a)", border: "1px solid #fcd34d", borderRadius: 12, padding: "12px 16px", marginBottom: 12, display: "flex", alignItems: "center", gap: 10 }}>
          {!isDesk && <span style={{ fontSize: 28 }}>🎂</span>}
          <div>
            <div style={{ fontWeight: 800, color: "#92400e", fontSize: 14 }}>תזכורת: יום הולדת מחר!</div>
            <div style={{ fontSize: 13, color: "#a16207", fontWeight: 600 }}>{birthdaysTomorrow.map(p => p.name).join(", ")} — אל תשכחי לברך 🎉</div>
          </div>
        </div>
      )}
      {birthdaysToday.length > 0 && (
        <div className="bday-ban" style={{ background: "linear-gradient(135deg, #fce7f3, #fbcfe8)", border: "1px solid #f9a8d4", borderRadius: 12, padding: "12px 16px", marginBottom: 12, display: "flex", alignItems: "center", gap: 10 }}>
          {!isDesk && <span style={{ fontSize: 28 }}>🎉</span>}
          <div>
            <div style={{ fontWeight: 800, color: "#9d174d", fontSize: 14 }}>יום הולדת היום!</div>
            <div style={{ fontSize: 13, color: "#be185d", fontWeight: 600 }}>{birthdaysToday.map(p => p.name).join(", ")} חוגגת היום 🥳</div>
          </div>
        </div>
      )}
    </>
  );

  if (!nextEvent) return (
    <div>
      <BirthdayBanners />
      <Empty icon="📅" text="אין אירוע פתוח כרגע" />
    </div>
  );

  // צופה (מאמנת) אינה מסמנת נוכחות, ולכן היא מחוץ לכל ספירה — אחרת היא הייתה
  // נצברת לנצח ב"טרם ענו" ומעוותת גם את מספר המגיעות.
  const roster = rosterOf(players);
  const countAtt = s => s === "pending"
    ? roster.filter(p => !attendance[`${nextEvent.id}_${p.id}`]?.status).length
    : roster.filter(p => attendance[`${nextEvent.id}_${p.id}`]?.status === s).length;
  const getList = s => s === "pending"
    ? roster.filter(p => !attendance[`${nextEvent.id}_${p.id}`]?.status)
    : roster.filter(p => attendance[`${nextEvent.id}_${p.id}`]?.status === s);

  // תזכורת אישית — שחקנית אחת בכל לחיצה. קודם הכפתור פתח חלון וואטסאפ לכל
  // מי שלא ענתה בלולאה אחת; הדפדפן מתיר חלון אחד ללחיצה וחוסם את השאר, ולכן
  // בפועל נשלח רק לראשונה (דווח 4.10.26).
  const waKey = (p, ev = nextEvent) => `${ev.id}_${p.id}`;
  const waNumber = (p) => String((playerProfiles[p.id] || {}).whatsapp || "").replace(/\D/g, "");
  function sendWAOne(p, ev = nextEvent) {
    const wa = waNumber(p);
    if (!wa) return;
    const label = ev === nextEvent ? evLabel : `משחק ${formatShort(ev.date)}${ev.opponent ? " מול " + ev.opponent : ""}`;
    const msg = `היי ${p.name}, ${isWeekStart() ? "שבוע טוב! " : ""}ראיתי שלא סימנת הגעה ל${label}. את מתכוונת להגיע?`;
    window.open(`https://wa.me/${wa}?text=${encodeURIComponent(msg)}`, "_blank");
    setWaSent(prev => {
      const next = { ...prev, [waKey(p, ev)]: Date.now() };
      // שומרים רק את השבועיים האחרונים, שהרשימה לא תתנפח
      const cut = Date.now() - 14 * 86400000;
      for (const k of Object.keys(next)) if (next[k] < cut) delete next[k];
      try { localStorage.setItem("waSent", JSON.stringify(next)); } catch {}
      return next;
    });
  }
  function sendWAReminder() {
    const pending = getList("pending");
    if (!pending.some(p => waNumber(p))) { notify("אין מספרי וואטסאפ לשחקניות שטרם ענו. הוסיפי אותם בלשונית שחקניות."); return; }
    setWaOpen(v => !v);
  }

  // תזכורת קבוצתית: הודעה אחת עם שמות החוסרים, לשיתוף לקבוצת הוואטסאפ.
  // (קישור chat.whatsapp.com הוא קישור הצטרפות בלבד — לא ניתן לשלוח אליו טקסט מוכן,
  //  לכן: שיתוף נייטיב אם נתמך, אחרת העתקה ללוח + פתיחת הקבוצה.)
  async function shareGroupReminder(ev = nextEvent) {
    const pending = ev === nextEvent ? getList("pending") : roster.filter(p => !attendance[`${ev.id}_${p.id}`]?.status);
    if (pending.length === 0) return;
    const names = pending.map(p => p.name).join(", ");
    const kind = ev.type === "training" ? "לאימון" : `למשחק${ev.opponent ? " מול " + ev.opponent : ""}`;
    const text = `🏐 ${isWeekStart() ? "שבוע טוב! " : ""}טרם סימנו הגעה ${kind} ב-${formatShort(ev.date)}: ${names}.\nאנא סמנו באפליקציה 🙏`;
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
    } catch (e) { if (e && e.name === "AbortError") return; } // המשתמשת ביטלה — לא ליפול להעתקה
    try {
      await navigator.clipboard.writeText(text);
      const grp = (settings && settings.whatsappGroup) || "";
      notify("✅ רשימת החוסרים הועתקה. " + (grp ? "פותחת את קבוצת הוואטסאפ — הדביקי שם." : "הדביקי בקבוצת הוואטסאפ."));
      if (grp) window.open(grp, "_blank");
    } catch {
      notify("לא ניתן להעתיק אוטומטית. הרשימה:\n\n" + text);
    }
  }

  // ── סיכום ופעולות ────────────────────────────────────────────────────────
  // במובייל זה יושב מעל הרשימה; בדסקטופ זה עובר לעמודה צדית, כדי שהרשימה
  // תקבל את הרוחב ושהמנהלת תראה את המספרים ואת הרשימה באותו מבט.
  const tabsBlock = onTabs && (() => {
    const cur = viewId && String(viewId) === String(secondGame.id) ? secondGame : upcoming;
    const tab = (ev) => {
      const on = String(ev.id) === String(cur.id);
      const days = Math.round((new Date(ev.date + "T00:00:00") - new Date(todayStr() + "T00:00:00")) / 86400000);
      const when = days === 0 ? "היום" : days === 1 ? "מחר" : formatShort(ev.date);
      const st = (p) => (attendance[`${ev.id}_${p.id}`] || {}).status;
      const yes = roster.filter(p => st(p) === "coming").length, no = roster.filter(p => st(p) === "notcoming").length;
      return (
        <button key={ev.id} className={"vb-evtab" + (on ? " on" : "")} aria-pressed={on}
          onClick={() => { setViewId(ev.id === upcoming.id ? null : ev.id); setWaOpen(false); setAttModal(null); }}
          style={{ flex: 1, minWidth: 0, textAlign: "center", cursor: "pointer", fontFamily: "inherit", borderRadius: 12, padding: "9px 6px",
            border: on ? `2px solid ${isDesk ? "var(--st-fill)" : pc}` : "1px solid #e2e8f0", background: on ? (isDesk ? "var(--st-fill)" : pc) : "#f8fafc", color: on ? (isDesk ? "var(--st-on-court)" : "#fff") : "#475569" }}>
          <div style={{ fontSize: 13.5, fontWeight: 800 }}>{(isDesk || nu ? ["אימון", "משחק"] : ["🏋️ אימון", "🏆 משחק"])[ev.type === "training" ? 0 : 1]} · {when}</div>
          {ev.type === "game" && ev.opponent && <div style={{ fontSize: 12.5, fontWeight: 700, opacity: on ? 0.95 : 0.85, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>מול {shortOpp(ev.opponent)}</div>}
          <div style={{ fontSize: isDesk ? 12.5 : 11.5, fontWeight: 700, opacity: on ? 0.9 : 0.75, marginTop: 1 }}>{isDesk || nu ? (on ? "מוצג למטה" : `${yes} מגיעות · ${no} לא`) : `✅ ${yes} · ❌ ${no}`}</div>
        </button>
      );
    };
    return <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>{tab(upcoming)}{tab(secondGame)}</div>;
  })();

  const summaryBlock = (
    <>
      {!isDesk && tabsBlock}
      <BirthdayBanners />
      {nu ? (
        <div className="ph ph-sum">
          <b>{nextEvent.type === "training" ? "אימון" : nextEvent.opponent ? `משחק מול ${shortOpp(nextEvent.opponent)}` : "משחק"} · {formatDate(nextEvent.date)}</b>
          <small>{nextEvent.time} · {nextEvent.location}{evPhase !== "before" ? ` · ${eventStateLabel(nextEvent, evPhase).pill}` : ""}</small>
          <div className="ph-cnt">
            {["pending", "coming", "notcoming"].map(s => (
              <button key={s} data-att onClick={() => setAttModal(s)}><b>{countAtt(s)}</b>{evWords[s]}</button>
            ))}
          </div>
        </div>
      ) : (
      <div style={S.card}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ fontWeight: 700, color: isDesk ? "var(--st-link)" : pc, fontSize: 13 }}>{isDesk ? "" : nextEvent.type === "training" ? "🏋️ " : "🏆 "}{nextEvent.type === "training" ? "אימון" : nextEvent.opponent ? `משחק מול ${shortOpp(nextEvent.opponent)}` : "משחק"}</div>
          {evPhase !== "before" && (
            <span style={{ flexShrink: 0, borderRadius: 20, padding: "3px 11px", fontSize: 12, fontWeight: 800, whiteSpace: "nowrap",
              background: evPhase === "live" ? "#dcfce7" : "#f1f5f9", color: evPhase === "live" ? "#166534" : "#64748b" }}>
              {eventStateLabel(nextEvent, evPhase).pill}
            </span>
          )}
        </div>
        <div style={{ fontWeight: 800, fontSize: 15, margin: "3px 0" }}>{formatDate(nextEvent.date)} • {nextEvent.time}</div>
        <div style={{ color: "#64748b", fontSize: 13 }}>{isDesk ? "" : "📍 "}{nextEvent.location}</div>
      </div>
      )}
      <LiveUnlistedReminders events={events} archive={archive} upd={upd} notify={notify} />
      {nextEvent.type === "game" && liveAdminVisible() && <LiveAdmin key={nextEvent.id} ev={nextEvent} events={events} upd={upd} askConfirm={askConfirm} notify={notify} pc={pc} />}

      {/* במחשב הספירה כבר ברצועה שלמעלה ובכותרות הרשימה */}
      {!isDesk && !nu && <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
        {[["coming",evWords.coming,"#22c55e"],["notcoming",evWords.notcoming,"#ef4444"],["pending",evWords.pending,"#f5a623"]].map(([s,label,color]) => (
          <button key={s} data-att onClick={() => setAttModal(s)}
            style={{ flex: 1, background: "white", border: `2px solid ${color}30`, borderRadius: 12, padding: "10px 4px", cursor: "pointer", textAlign: "center" }}>
            <div style={{ fontSize: 24, fontWeight: 800, color }}>{countAtt(s)}</div>
            <div style={{ fontSize: 10, color: "#94a3b8" }}>{label}</div>
          </button>
        ))}
      </div>}

      {/* במחשב כפתור התזכורת האישית יושב על השורה של כל שחקנית ברשימה */}
      {!isDesk && !nu && !eventPassed && countAtt("pending") > 0 && (
        <button onClick={sendWAReminder}
          style={{ width: "100%", padding: "10px", background: "#25D366", color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
          💬 תזכורת אישית בוואטסאפ למי שלא סימנה ({countAtt("pending")}) {waOpen ? "▴" : "▾"}
        </button>
      )}
      {!isDesk && !nu && !eventPassed && waOpen && countAtt("pending") > 0 && (() => {
        const list = getList("pending");
        const left = list.filter(p => waNumber(p) && !waSent[waKey(p)]).length;
        return (
          <div style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 12, padding: "10px 12px", marginBottom: 8 }}>
            <div style={{ fontSize: 12, color: "#64748b", marginBottom: 6, lineHeight: 1.5 }}>
              לחיצה פותחת וואטסאפ עם הודעה מוכנה לאותה שחקנית. חזרי לכאן ועברי לבאה{left > 0 ? ` — נשארו ${left}` : " — נשלח לכולן ✓"}.
            </div>
            {list.map(p => {
              const has = !!waNumber(p);
              const done = !!waSent[waKey(p)];
              return (
                <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "7px 0", borderTop: "1px solid #f1f5f9" }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 14, fontWeight: 700, color: "#1e293b" }}>{p.name}</span>
                  {!has ? (
                    <span style={{ fontSize: 11.5, color: "#94a3b8" }}>אין מספר וואטסאפ</span>
                  ) : (
                    <button onClick={() => sendWAOne(p)}
                      style={{ flexShrink: 0, border: done ? "1px solid #bbf7d0" : "none", borderRadius: 9, padding: "7px 12px", cursor: "pointer", fontSize: 12.5, fontWeight: 800,
                        background: done ? "#f0fdf4" : "#25D366", color: done ? "#166534" : "white" }}>
                      {done ? "נשלח ✓ · שוב" : "💬 שלחי"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        );
      })()}
      {!nu && !eventPassed && countAtt("pending") > 0 && (
        <button onClick={() => shareGroupReminder()}
          style={{ width: "100%", padding: "10px", background: isDesk ? "#137a3a" : "white", color: isDesk ? "#fff" : "#16a34a", border: isDesk ? "2px solid #137a3a" : "2px solid #25D366", borderRadius: 10, cursor: "pointer", fontWeight: 700, fontSize: 13, marginBottom: 6 }}>
          {isDesk ? "" : "📢 "}תזכורת קבוצתית עם שמות החוסרות ({countAtt("pending")})
        </button>
      )}
      {!nu && !eventPassed && countAtt("pending") > 0 && (
        <div style={isDesk ? { fontSize: 12.5, color: "var(--st-mu)", lineHeight: 1.5, marginBottom: 14 } : { fontSize: 11, color: "#94a3b8", textAlign: "center", marginBottom: 14, fontStyle: "italic" }}>
          {isDesk ? "התזכורת האישית" : "הטקסט"}: "היי, ראיתי שלא סימנת הגעה לאימון/משחק למחר. את מתכוונת להגיע?"
        </div>
      )}
    </>
  );

  const listBlock = (
    <>
      {/* הרשימה: לקריאה עד שהאירוע חלף, ומאותו רגע — לחיצה על שורה מתקנת סימון */}
      {/* מעבר לאירוע שעבר וטרם אורכב — אחרת הוא בלתי-נגיש מחצות ועד הארכוב */}
      {showSwitch && (
        <div style={{ background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 10, padding: "10px 12px", marginBottom: 10, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 12.5, color: "#1e40af", flex: 1, minWidth: 160, lineHeight: 1.5 }}>
            ⏳ {pastPending.type === "training" ? "אימון" : "משחק"} {formatShort(pastPending.date)} כבר עבר וטרם אורכב.
          </span>
          <button onClick={() => setViewId(pastPending.id)}
            style={{ background: "#1d4ed8", color: "white", border: "none", borderRadius: 8, padding: "7px 12px", cursor: "pointer", fontSize: 12.5, fontWeight: 800 }}>הצג אותו</button>
        </div>
      )}
      {viewId && upcoming && String(viewId) !== String(upcoming.id) && !onTabs && (
        <button onClick={() => setViewId(null)}
          style={{ background: "#f1f5f9", color: "#475569", border: "none", borderRadius: 8, padding: "7px 12px", cursor: "pointer", fontSize: 12.5, fontWeight: 700, marginBottom: 10 }}>
          ← חזרה לאירוע הקרוב
        </button>
      )}
      {/* טלפון: מקובץ לפי מצב, מי שטרם ענתה ראשונה עם תזכורת על השורה */}
      {nu && ["pending", "coming", "notcoming"].map(k => {
        const list = getList(k);
        if (!list.length) return null;
        const remind = k === "pending" && !eventPassed;
        return (
          <section key={k} className={"ph ph-roll ph-" + k} style={{ "--ph-hi": pc }}>
            <h3>{evWords[k]} <b>{list.length}</b></h3>
            {remind && <button className="ph-all" onClick={() => shareGroupReminder()}>תזכורת לקבוצה עם השמות</button>}
            {list.map(p => {
              const prof = playerProfiles[p.id] || {};
              const rec = attendance[`${nextEvent.id}_${p.id}`];
              const edited = rec?.adminEdit;
              const sent = !!waSent[waKey(p)];
              return (
                <div key={p.id} className="ph-row">
                  {prof.photo ? <img className="ph-av" src={prof.photo} alt="" /> : <i className="ph-av" aria-hidden>{String(p.name).trim().slice(0, 2)}</i>}
                  <span>
                    <b>{p.name}</b>
                    {rec?.note && <small>"{rec.note}"</small>}
                    {edited && <small title={`שונה על ידי ${edited.by} ב-${new Date(edited.at).toLocaleString("he-IL")}`}>
                      {edited.from === "coming" ? "אישרה הגעה — סומנה על ידך כמי שלא הגיעה" : "לא סימנה — סומנה על ידך כמי שהגיעה"}</small>}
                  </span>
                  {remind && (waNumber(p)
                    ? <button className={"ph-wa" + (sent ? " sent" : "")} onClick={() => sendWAOne(p)} aria-label={`תזכורת בוואטסאפ ל${p.name}`}>{sent ? "נשלח ✓" : "תזכורת"}</button>
                    : <small>אין מספר וואטסאפ</small>)}
                </div>
              );
            })}
          </section>
        );
      })}
      {!isDesk && !nu && roster.map(p => {
        const prof = playerProfiles[p.id] || {};
        const rec = attendance[`${nextEvent.id}_${p.id}`];
        const status = rec?.status;
        const edited = rec?.adminEdit;
        return (
          <div key={p.id} style={{ background: "white", borderRadius: 10, padding: "10px 12px", marginBottom: 8, border: "1px solid #e2e8f0" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {prof.photo ? <img src={prof.photo} style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover" }} />
                : <div style={{ width: 36, height: 36, borderRadius: "50%", background: pc, color: sc, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700, fontSize: 14 }}>{p.name[0]}</div>}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</div>
                {rec?.note && <div style={{ fontSize: 11, color: "#6b7280", fontStyle: "italic" }}>"{rec.note}"</div>}
                {edited && (
                  <div style={{ fontSize: 10.5, color: "#b45309", fontWeight: 600 }}
                    title={`שונה על ידי ${edited.by} ב-${new Date(edited.at).toLocaleString("he-IL")}`}>
                    {edited.from === "coming"
                      ? "✏️ אישרה הגעה — סומנה על ידך כמי שלא הגיעה"
                      : "✏️ לא סימנה — סומנה על ידך כמי שהגיעה"}
                  </div>
                )}
              </div>
              <div style={{ fontSize: 18 }}>
                {status === "coming" ? "✅" : status === "notcoming" ? "❌" : <span style={{ color: "#94a3b8", fontSize: 13 }}>{eventPassed ? "לא סימנה" : "טרם ענתה"}</span>}
              </div>
            </div>
          </div>
        );
      })}


    </>
  );

  const modals = (
    <>
      {attModal && (
        <AttModal
          title={attModal === "coming" ? `✅ ${evWords.coming}` : attModal === "notcoming" ? `❌ ${evWords.notcoming}` : `⏳ ${evWords.pending}`}
          list={getList(attModal)} players={players.map(p => ({ ...p, ...(playerProfiles[p.id] || {}) }))}
          attendance={attendance} eventId={nextEvent.id}
          onClose={() => setAttModal(null)} pc={pc} sc={sc} />
      )}
    </>
  );

  // בדסקטופ: הרשימה מקובצת לפי מצב, ומי שטרם ענתה ראשונה — היא זו שדורשת
  // פעולה, ולכן כפתור התזכורת יושב על השורה שלה. הסיכום עובר לצד.
  if (isDesk) {
    const group = (k, label) => {
      const list = roster.filter(p => (attendance[`${nextEvent.id}_${p.id}`]?.status || "pending") === k);
      if (!list.length) return null;
      return (
        <section key={k} className={"st-roll st-" + k}>
          <h3>{label} <b className="st-num">{list.length}</b></h3>
          <div className="st-roll-g">
            {list.map(p => {
              const prof = playerProfiles[p.id] || {};
              const rec = attendance[`${nextEvent.id}_${p.id}`];
              const edited = rec?.adminEdit;
              const sent = !!waSent[waKey(p)];
              return (
                <div key={p.id} className="st-roll-r">
                  {prof.photo ? <img src={prof.photo} alt="" /> : <i aria-hidden>{String(p.name).trim().slice(0, 2)}</i>}
                  <span className="st-roll-n">
                    <b>{p.name}</b>
                    {rec?.note && <small>"{rec.note}"</small>}
                    {edited && <small className="st-ed" title={`שונה על ידי ${edited.by} ב-${new Date(edited.at).toLocaleString("he-IL")}`}>
                      {edited.from === "coming" ? "אישרה הגעה — סומנה על ידך כמי שלא הגיעה" : "לא סימנה — סומנה על ידך כמי שהגיעה"}</small>}
                  </span>
                  {k === "pending" && !eventPassed && !waNumber(p) && <span className="st-roll-x">אין מספר וואטסאפ</span>}
                  {k === "pending" && !eventPassed && waNumber(p) && (
                    <button onClick={() => sendWAOne(p)} title={`תזכורת בוואטסאפ ל${p.name}`}>{sent ? "נשלח ✓" : "תזכורת"}</button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      );
    };
    return (
      <div className="st-dash">
        <div className="st-dash-main">{tabsBlock}{listBlock}
          {group("pending", evWords.pending)}{group("coming", evWords.coming)}{group("notcoming", evWords.notcoming)}
        </div>
        <aside className="st-dash-side">{summaryBlock}</aside>
        {modals}
      </div>
    );
  }

  return (
    <div>
      {summaryBlock}
      {listBlock}
      {modals}
    </div>
  );
}

// ── ADMIN EVENTS ──────────────────────────────────────────────────────────────
function AdminEvents({ events, settings, attendance, archive, notifications, players, playerProfiles, tournaments, upd, pc, sc, askConfirm, notify }) {
  // ימי הטורניר בלוח — המנהלת רואה אותם גם כשהטורניר עדיין בטיוטה, וגם
  // אחרי שירד מהמסכים של הבנות (לוח השנה מתעד אותו)
  const tour = calendarTournament();
  const tourState = tour ? (tournaments || {})[tour.id] || {} : null;
  const [adding, setAdding] = useState(false);
  const [newEv, setNewEv] = useState({ type: "training", date: "", time: "16:30", location: settings.defaultTrainingLocation, note: "", open: true });
  const [calView, setCalView] = useState("list"); // "list" | "calendar"
  const [evTab, setEvTab] = useState("training"); // לשונית סוג אירוע ברשימה: "training" | "game"
  const [calMonth, setCalMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [calSelected, setCalSelected] = useState(null);
  const [legendKind, setLegendKind] = useState(null); // סוג אירוע שנבחר במקרא הלוח
  const [evResult, setEvResult] = useState({});
  const [evOutcome, setEvOutcome] = useState({});
  const [evSavedId, setEvSavedId] = useState(null);
  const [editId, setEditId] = useState(null);   // id האירוע שבעריכה (מנהל)
  const [editEv, setEditEv] = useState(null);   // טיוטת השדות הנערכים

  function startEdit(ev) {
    setEditId(ev.id);
    setEditEv({ type: ev.type, opponent: ev.opponent || "", date: ev.date, time: ev.time || "16:30", location: ev.location || "", note: ev.note || "" });
  }
  async function saveEdit() {
    if (!editEv.date) { notify("יש לבחור תאריך."); return; }
    const fields = { ...editEv };
    if (fields.type !== "game") fields.opponent = ""; // אימון — בלי קבוצה יריבה
    await upd.events(events.map(e => e.id === editId ? { ...e, ...fields } : e));
    setEditId(null); setEditEv(null);
    notify("האירוע עודכן ✔");
  }

  async function addEvent() {
    if (!newEv.date) return;
    // חסימת תאריך עבר: אירוע נקבע מהיום והלאה בלבד (מגן גם מהקלדה ידנית).
    if (newEv.date < todayStr()) { notify("לא ניתן לקבוע אירוע בתאריך שעבר. בחרי תאריך מהיום והלאה."); return; }
    await upd.events([...events, { ...newEv, id: Date.now() }]);
    setAdding(false);
    setNewEv({ type: "training", date: "", time: "16:30", location: settings.defaultTrainingLocation, note: "", open: true });
  }

  const [archiveDialog, setArchiveDialog] = useState(null); // האירוע שממתין לאישור ארכוב
  useBack(!!archiveDialog, () => setArchiveDialog(null));

  async function lockToArchive(ev, attMap) {
    const att = attMap || attendance;
    const attData = Object.entries(att).filter(([k]) => k.startsWith(`${ev.id}_`)).map(([k, v]) => ({ playerId: parseInt(k.split("_")[1]), ...v }));
    await upd.archive([...archive, { ...ev, archivedAt: new Date().toISOString(), verified: true, verifiedBy: auth.currentUser?.email || "מנהל/ת", attendanceData: attData }]);
    await upd.events(events.filter(e => e.id !== ev.id));
  }

  // התיקונים נשמרים מקומית עד לחיצה על "ארכב", ולא בכל הקשה. שתי סיבות:
  // כתיבה לכל הקשה דורסת את הקודמת (upd.attendance כותב את המפה כולה, וה-prop
  // עוד לא התרענן בין שתי הקשות מהירות), ו"ביטול" צריך באמת לבטל.
  // צופה (מאמנת) אינה מסמנת נוכחות ואינה נספרת
  const roster = rosterOf(players);
  const [archEdits, setArchEdits] = useState({}); // playerId -> "coming" | "notcoming"
  const [archNotes, setArchNotes] = useState({}); // playerId -> סיבת התיקון (רשות)
  function openArchiveDialog(ev) { setArchEdits({}); setArchNotes({}); setArchiveDialog(ev); }
  // הגעה מתזכורת הארכוב (?open=archive, ראה App.jsx): חלון הארכוב נפתח מיד על
  // האירוע הוותיק שמחכה. משחק בלי תוצאה לא נפתח — שם הלשונית מבקשת תוצאה קודם.
  useEffect(() => {
    let want = false;
    try { want = sessionStorage.getItem("adminOpenArchive") === "1"; if (want) sessionStorage.removeItem("adminOpenArchive"); } catch {}
    if (!want) return;
    const d = new Date(), today = todayStr();
    const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const due = (events || [])
      .filter(e => !e.cancelled && (e.date < today || (e.date === today && (e.time || "00:00") <= hm)) && (e.type !== "game" || e.outcome))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
    if (due) openArchiveDialog(due);
  }, []);
  const archStatus = (ev, p) => (p.id in archEdits)
    ? archEdits[p.id]
    : ((attendance[`${ev.id}_${p.id}`] || {}).status || null);

  // כמה זמן עבר מתחילת האירוע — רק לאירוע של היום. אין לנו שעת סיום, רק שעת
  // התחלה, ולכן אי אפשר לדעת אם האירוע נגמר. אבל אפשר להגיד כמה זמן עבר,
  // ולתת למנהלת להחליט: ארכוב אינו הפיך, ואירוע שנסגר תוך כדי משאיר את מי
  // שהגיעה באיחור בלי סימון.
  function minutesSinceStart(ev) {
    if (!ev || ev.date !== todayStr()) return null;
    const [h, m] = String(ev.time || "00:00").split(":").map(Number);
    const start = new Date(); start.setHours(h || 0, m || 0, 0, 0);
    const diff = Math.floor((Date.now() - start.getTime()) / 60000);
    return diff >= 0 ? diff : null;
  }
  function sinceLabel(mins) {
    if (mins < 2) return "ממש עכשיו";
    if (mins < 60) return `לפני ${mins} דקות`;
    const h = Math.floor(mins / 60), r = mins % 60;
    // צורת הזוגי בעברית: "שעתיים", לא "2 שעות"
    const hw = h === 1 ? "שעה" : h === 2 ? "שעתיים" : `${h} שעות`;
    if (!r) return `לפני ${hw}`;
    // המקף ב-"ו-" משמש לפני ספרה בלבד; לפני מילה הוא נכתב מחובר ("ודקה")
    return `לפני ${hw} ${r === 1 ? "ודקה" : `ו-${r} דקות`}`;
  }
  function editTextFor(lbl, from, to) {
    if (to === "coming") {
      return from === "notcoming"
        ? `סימנת שלא תגיעי ל${lbl}, והמנהלת עדכנה שהגעת.`
        : `המנהלת עדכנה שהגעת ל${lbl}. לא סימנת מראש, וזה נרשם לך כהגעה.`;
    }
    return from === "coming"
      ? `המנהלת עדכנה שלא הגעת ל${lbl}, למרות שאישרת הגעה.`
      : `המנהלת עדכנה שלא הגעת ל${lbl}.`;
  }

  async function confirmArchiveDialog() {
    const ev = archiveDialog;
    if (!ev) return;
    setArchiveDialog(null);
    const lbl = `${ev.type === "training" ? "אימון" : "משחק"} ${formatShort(ev.date)}`;
    const by = (auth.currentUser && auth.currentUser.email) || "מנהל/ת";
    // מפה אחת עם כל התיקונים — כתיבה אחת, ובלי סיכון לדריסה בין הקשות
    const next = { ...attendance };
    const changed = [];
    for (const p of roster) {
      if (!(p.id in archEdits)) continue;
      const key = `${ev.id}_${p.id}`;
      const cur = next[key] || {};
      const from = cur.status || null;
      const to = archEdits[p.id];
      if (from === to) continue;
      const why = String(archNotes[p.id] || "").trim().slice(0, 300);
      next[key] = { ...cur, status: to, adminEdit: { by, at: new Date().toISOString(), from, ...(why ? { note: why } : {}) } };
      changed.push({ p, from, to });
    }
    if (changed.length) await upd.attendance(next);
    // ההודעות אחרי הכתיבה — שחקנית שסימונה שונה צריכה לדעת, גם אם היא
    // תראה את זה רק בכניסה הבאה.
    for (const { p, from, to } of changed) {
      const body = editTextFor(lbl, from, to);
      try {
        await upd.personalNotifAdd(p.id, {
          id: `att_${ev.id}_${p.id}_${Date.now()}`, type: "attendance",
          text: body, seen: false, date: todayStr(),
        });
      } catch (err) { console.error("attendance notif:", err); }
      notifyTeamPushRemote("📋 עדכון נוכחות", body, p.id);
    }
    await lockToArchive(ev, next);
    if (changed.length) notify(`${changed.length === 1 ? "תיקון אחד נשמר" : `${changed.length} תיקונים נשמרו`} · האירוע אורכב 🔒`, { icon: "✅" });
    else notify("האירוע אורכב 🔒", { icon: "✅" });
  }

  // ── ביטול אימון/משחק ──
  const [cancelDialog, setCancelDialog] = useState(null); // האירוע שממתין לאישור ביטול
  useBack(!!cancelDialog, () => setCancelDialog(null));
  const [cancelNote, setCancelNote] = useState("");
  const [waShare, setWaShare] = useState(null); // טקסט הביטול לשיתוף בוואטסאפ
  useBack(!!waShare, () => setWaShare(null));
  const [waCopied, setWaCopied] = useState(false);

  const cancelText = (ev, note) => `❌ בוטל: ${ev.type === "training" ? "אימון" : "משחק"} · ${formatDate(ev.date)} · ${ev.time}${note && note.trim() ? `\n${note.trim()}` : ""}`;

  function openCancelDialog(ev) { setCancelNote(""); setCancelDialog(ev); }

  async function confirmCancel() {
    const ev = cancelDialog;
    setCancelDialog(null);
    if (!ev) return;
    const txt = cancelText(ev, cancelNote);
    // 1) סימון האירוע כבוטל (יורד מהבאנר בדף הבית כי open:false)
    await upd.events(events.map(e => e.id === ev.id ? { ...e, cancelled: true } : e));
    // 2) הודעת ביטול בדף הבית (קדימות אדומה, תוקף עד סוף יום האירוע)
    const notif = { id: Date.now(), type: "cancel", text: txt, active: true, createdAt: new Date().toISOString(), expiresOn: ev.date, eventId: ev.id };
    await upd.notifications([...(notifications || []), notif]);
    // 2.5) התראת דחיפה מיידית לכל מי שהפעילה תזכורות (גם כשהאפליקציה סגורה)
    notifyTeamPushRemote("❌ " + (ev.type === "training" ? "האימון" : "המשחק") + " בוטל", txt.split("\n").join(" · "));
    // 3) שיתוף ידני לוואטסאפ
    setWaCopied(false);
    setWaShare(txt);
  }

  async function undoCancel(ev) {
    await upd.events(events.map(e => e.id === ev.id ? { ...e, cancelled: false } : e));
    await upd.notifications((notifications || []).filter(n => !(n.type === "cancel" && n.eventId === ev.id)));
  }

  async function shareCancelWA(txt) {
    try { await navigator.clipboard.writeText(txt); setWaCopied(true); } catch (e) { setWaCopied(false); }
    const link = settings && settings.whatsappGroup ? settings.whatsappGroup : "";
    if (link) setTimeout(() => window.open(link, "_blank"), 300);
    else notify("לא הוגדר קישור לקבוצת וואטסאפ. אפשר להוסיף בהגדרות.");
  }

  // ניתן לארכב אירוע שעבר רק אם אינו משחק, או שהוא משחק שכבר יש לו תוצאה (זהה לכלל הארכוב הבודד)
  const canArchiveEv = e => e.date < todayStr() && (e.type !== "game" || e.outcome);
  const pastArchivable = [...events].filter(canArchiveEv).sort((a, b) => a.date.localeCompare(b.date));
  const pastPendingResult = [...events].filter(e => e.date < todayStr() && e.type === "game" && !e.outcome);

  // "ארכב הכל" הוסר (6.9.26): הוא ארכב אירועים בלי להציג את רשימת ההגעה,
  // כלומר עקף בדיוק את האימות שדיאלוג הארכוב קיים בשבילו. ארכוב נעשה מהכרטיס
  // של כל אירוע, אחד-אחד, כשמי שהגיעה מוצגת לפני האישור.

  return (
    <div>
      {archiveDialog && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.5)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 20 }}>
          <div style={{ background: "white", borderRadius: 16, padding: 18, maxWidth: 400, width: "100%", maxHeight: "88vh", overflowY: "auto", boxSizing: "border-box", boxShadow: "0 8px 30px rgba(0,0,0,0.2)" }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: "#1e293b", marginBottom: 4 }}>ארכוב אירוע</div>
            <div style={{ fontSize: 14, color: "#64748b", marginBottom: 12 }}>{archiveDialog.type === "training" ? "🏋️ אימון" : "🏆 משחק"} · {formatDate(archiveDialog.date)} · {archiveDialog.time}</div>
            {(() => {
              const mins = minutesSinceStart(archiveDialog);
              if (mins === null) return null;
              return (
                <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 10, padding: "10px 12px", marginBottom: 12, fontSize: 12.5, color: "#9a3412", lineHeight: 1.55 }}>
                  ⏱️ ה{archiveDialog.type === "training" ? "אימון" : "משחק"} התחיל <b>{sinceLabel(mins)}</b> — בטוחה שהסתיים?
                  <div style={{ color: "#c2410c", marginTop: 4 }}>אחרי ארכוב אי אפשר להחזיר את האירוע, ומי שתגיע באיחור לא תסומן.</div>
                </div>
              );
            })()}
            {(() => {
              // סדר קבוע: מי שלא ענתה ראשונה — היא הסיכון האמיתי, כי בלי סימון
              // היא נכנסת לסטטיסטיקה כמי שלא הגיעה. הסדר נגזר מ-attendance
              // בלבד ולא מהתיקונים, כדי שהשורה לא תקפוץ מתחת לאצבע בזמן תיקון.
              const order = [...roster].sort((a, b) => {
                const sa = (attendance[`${archiveDialog.id}_${a.id}`] || {}).status || null;
                const sb = (attendance[`${archiveDialog.id}_${b.id}`] || {}).status || null;
                return (sa === null ? 0 : 1) - (sb === null ? 0 : 1);
              });
              const came = roster.filter(p => archStatus(archiveDialog, p) === "coming").length;
              const pend = roster.filter(p => archStatus(archiveDialog, p) === null).length;
              return (
                <>
                  <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
                    <span style={{ fontSize: 13, fontWeight: 800, color: "#1e293b" }}>מי הגיעה?</span>
                    <span style={{ fontSize: 12, color: "#64748b", fontWeight: 700 }}>{came} מתוך {roster.length}</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: "#94a3b8", marginBottom: 8, lineHeight: 1.5 }}>
                    {pend > 0
                      ? `${pend === 1 ? "שחקנית אחת לא סימנה" : `${pend} שחקניות לא סימנו`} — הן ייכנסו כמי שלא הגיעו. תקני מה שצריך ולחצי ארכב. מי שתיקנת תקבל הודעה.`
                      : "עברי על הרשימה, תקני מה שצריך ולחצי ארכב. מי שתיקנת תקבל הודעה."}
                  </div>
                  <div style={{ maxHeight: "42vh", overflowY: "auto", margin: "0 -4px 12px", padding: "0 4px" }}>
                    {order.map(p => {
                      const st = archStatus(archiveDialog, p);
                      const orig = (attendance[`${archiveDialog.id}_${p.id}`] || {}).status || null;
                      const touched = p.id in archEdits && archEdits[p.id] !== orig;
                      return (
                        <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", borderRadius: 9, marginBottom: 4, background: st === null ? "#fffbeb" : "transparent", border: st === null ? "1px solid #fde68a" : "1px solid transparent" }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: 13.5, fontWeight: 700, color: "#1e293b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                            {st === null && <div style={{ fontSize: 10.5, color: "#b45309", fontWeight: 700 }}>לא סימנה</div>}
                            {touched && <div style={{ fontSize: 10.5, color: "#2563eb", fontWeight: 700 }}>✏️ תוקן</div>}
                            {touched && (
                              <input value={archNotes[p.id] || ""} maxLength={300}
                                onChange={e => setArchNotes(n => ({ ...n, [p.id]: e.target.value }))}
                                placeholder="סיבה (לא חובה) — למשל: הודיעה בווטסאפ"
                                style={{ width: "100%", boxSizing: "border-box", marginTop: 4, padding: "6px 8px", borderRadius: 7, border: "1px solid #cbd5e1", fontSize: 12, fontFamily: "inherit" }} />
                            )}
                          </div>
                          <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
                            <button onClick={() => setArchEdits(e => ({ ...e, [p.id]: "coming" }))}
                              style={{ width: 40, padding: "7px 0", borderRadius: 8, cursor: "pointer", fontSize: 14, fontWeight: 800, border: st === "coming" ? "2px solid #16a34a" : "1px solid #e2e8f0", background: st === "coming" ? "#dcfce7" : "white", color: st === "coming" ? "#166534" : "#cbd5e1" }}>✓</button>
                            <button onClick={() => setArchEdits(e => ({ ...e, [p.id]: "notcoming" }))}
                              style={{ width: 40, padding: "7px 0", borderRadius: 8, cursor: "pointer", fontSize: 14, fontWeight: 800, border: st === "notcoming" ? "2px solid #ef4444" : "1px solid #e2e8f0", background: st === "notcoming" ? "#fee2e2" : "white", color: st === "notcoming" ? "#b91c1c" : "#cbd5e1" }}>✗</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div style={{ display: "flex", gap: 10 }}>
                    <button onClick={confirmArchiveDialog}
                      style={{ flex: 1.4, padding: 12, background: pc, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 800 }}>🔒 ארכב · {came} הגיעו</button>
                    <button onClick={() => setArchiveDialog(null)}
                      style={{ flex: 1, padding: 12, background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14 }}>ביטול</button>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* דיאלוג אישור ביטול אימון/משחק */}
      {cancelDialog && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ background: "white", borderRadius: 20, padding: 24, maxWidth: 340, width: "100%", boxSizing: "border-box", textAlign: "center", boxShadow: "0 20px 60px rgba(0,0,0,0.3)" }}>
            <div style={{ fontSize: 44, marginBottom: 8 }}>⚠️</div>
            <p style={{ fontSize: 17, fontWeight: 800, color: "#1e293b", margin: "0 0 6px" }}>לבטל את ה{cancelDialog.type === "training" ? "אימון" : "משחק"}?</p>
            <p style={{ fontSize: 14, color: "#64748b", margin: "0 0 16px" }}>{formatDate(cancelDialog.date)} · {cancelDialog.time}</p>
            <textarea value={cancelNote} onChange={e => setCancelNote(e.target.value)} rows={2} placeholder="סיבה / הערה (אופציונלי) — למשל: בגלל גשם"
              style={{ ...S.input, resize: "none", textAlign: "right", marginBottom: 16 }} />
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setCancelDialog(null)} style={{ flex: 1, padding: 12, background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 600 }}>חזרה</button>
              <button onClick={confirmCancel} style={{ flex: 1.3, padding: 12, background: "#ef4444", color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 800 }}>❌ כן, בטלי</button>
            </div>
          </div>
        </div>
      )}

      {/* שיתוף ידני לוואטסאפ אחרי ביטול */}
      {waShare && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ background: "white", borderRadius: 20, padding: 24, maxWidth: 340, width: "100%", boxSizing: "border-box", textAlign: "center", boxShadow: "0 20px 60px rgba(0,0,0,0.3)" }}>
            <div style={{ fontSize: 40, marginBottom: 10 }}>📲</div>
            <p style={{ fontSize: 15, fontWeight: 800, color: "#1e293b", margin: "0 0 6px" }}>שליחת הביטול לקבוצת הוואטסאפ</p>
            <p style={{ fontSize: 13, color: "#64748b", margin: "0 0 8px" }}>הטקסט יועתק ותיפתח הקבוצה. הדביקי (הקשה ארוכה ← הדבק) ושלחי.</p>
            <div style={{ background: "#f1f5f9", borderRadius: 10, padding: "8px 12px", margin: "0 0 14px", fontSize: 13, color: "#1e293b", fontWeight: 600, whiteSpace: "pre-wrap", textAlign: "right" }}>{waShare}</div>
            {waCopied && <p style={{ fontSize: 12, color: "#16a34a", fontWeight: 700, margin: "0 0 12px" }}>✓ הטקסט הועתק</p>}
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setWaShare(null)} style={{ flex: 1, padding: 12, background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 600 }}>סגור</button>
              <button onClick={() => shareCancelWA(waShare)} style={{ flex: 1.4, padding: 12, background: "#25D366", color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 800 }}>📋 העתק ופתח קבוצה</button>
            </div>
          </div>
        </div>
      )}

      {(pastArchivable.length > 0 || pastPendingResult.length > 0) && (
        <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 12, padding: 14, marginBottom: 14 }}>
          {pastArchivable.length > 0 && <>
            <div style={{ fontSize: 14, fontWeight: 800, color: "#92400e", marginBottom: 4 }}>⚠️ {pastArchivable.length === 1 ? "אירוע שעבר וטרם אורכב" : `${pastArchivable.length} אירועים שעברו וטרם אורכבו`}</div>
            <div style={{ fontSize: 12, color: "#b45309" }}>נוכחות נכנסת לסטטיסטיקה רק אחרי ארכוב. ארכבי כל אירוע מהכרטיס שלו למטה — הרשימה של מי שהגיעה מוצגת לפני האישור.</div>
          </>}
          {pastPendingResult.length > 0 && (
            <div style={{ fontSize: 12, color: "#b45309", fontWeight: 700, marginTop: pastArchivable.length > 0 ? 12 : 0, paddingTop: pastArchivable.length > 0 ? 10 : 0, borderTop: pastArchivable.length > 0 ? "1px solid #fed7aa" : "none" }}>🏆 {pastPendingResult.length === 1 ? "משחק שעבר ממתין לתוצאה" : `${pastPendingResult.length} משחקים שעברו ממתינים לתוצאה`} — מלאי את התוצאה בכרטיס המשחק כדי שניתן יהיה לארכב אותו.</div>
          )}
        </div>
      )}
      {adding && (
        <div style={{ ...S.card, marginBottom: 14 }}>
          <Label>סוג אירוע</Label>
          <select value={newEv.type} onChange={e => { const t = e.target.value; setNewEv({ ...newEv, type: t, location: t === "training" ? settings.defaultTrainingLocation : settings.defaultGameLocation }); }} style={S.select}>
            <option value="training">🏋️ אימון</option>
            <option value="game">🏆 משחק</option>
          </select>
          {newEv.type === "game" && (<>
            <Label>מול מי (קבוצה יריבה)</Label>
            <input value={newEv.opponent || ""} onChange={e => setNewEv({ ...newEv, opponent: e.target.value })} placeholder="שם הקבוצה היריבה" style={S.input} />
          </>)}
          <Label>תאריך</Label>
          <input type="date" value={newEv.date} min={todayStr()} onChange={e => setNewEv({ ...newEv, date: e.target.value })} style={S.input} />
          <Label>שעה</Label>
          <input type="time" value={newEv.time} onChange={e => setNewEv({ ...newEv, time: e.target.value })} style={S.input} />
          <Label>מיקום</Label>
          <input value={newEv.location} onChange={e => setNewEv({ ...newEv, location: e.target.value })} placeholder="מיקום" style={S.input} />
          <Label>הערה (אופציונלי)</Label>
          <input value={newEv.note} onChange={e => setNewEv({ ...newEv, note: e.target.value })} placeholder="הערה (אופציונלי)" style={S.input} />
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={addEvent} style={{ flex: 1, padding: 10, background: pc, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 700 }}>הוסף</button>
            <button onClick={() => setAdding(false)} style={{ flex: 1, padding: 10, background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 8, cursor: "pointer" }}>ביטול</button>
          </div>
        </div>
      )}

      {!adding && <>
      {/* מתג רשימה / לוח */}
      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        {[["list", "📋 רשימה"], ["calendar", "🗓️ לוח"]].map(([v, lbl]) => (
          <button key={v} onClick={() => { setCalView(v); setCalSelected(null); }}
            style={{ flex: 1, padding: "9px 0", borderRadius: 10, border: calView === v ? `2px solid ${pc}` : "2px solid #e2e8f0", background: calView === v ? `${pc}12` : "white", color: calView === v ? pc : "#94a3b8", cursor: "pointer", fontSize: 13, fontWeight: calView === v ? 800 : 600 }}>{lbl}</button>
        ))}
      </div>

      {calView === "calendar" && (() => {
        const monthNames = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];
        const dayHeaders = ["א", "ב", "ג", "ד", "ה", "ו", "ש"];
        const { y, m } = calMonth;
        const firstDay = new Date(y, m, 1).getDay();
        const daysInMonth = new Date(y, m + 1, 0).getDate();
        const today = todayStr();
        const pad = n => String(n).padStart(2, "0");
        const dateStr = d => `${y}-${pad(m + 1)}-${pad(d)}`;
        const cells = [];
        for (let i = 0; i < firstDay; i++) cells.push(null);
        for (let d = 1; d <= daysInMonth; d++) cells.push(d);
        const prevMonth = () => { setCalSelected(null); setCalMonth(m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }); };
        const nextMonth = () => { setCalSelected(null); setCalMonth(m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }); };
        // חזרה להיום — מופיע רק כשלא רואים את החודש הנוכחי (ראה מסך השחקנית)
        const nowD = new Date();
        const onThisMonth = y === nowD.getFullYear() && m === nowD.getMonth();
        const goToday = () => { setCalMonth({ y: nowD.getFullYear(), m: nowD.getMonth() }); setCalSelected(todayStr()); };
        const calEvents = (() => { const seen = new Set(); return [...(events || []), ...(archive || [])].filter(e => { if (seen.has(e.id)) return false; seen.add(e.id); return true; }); })();
        const dayEvents = ds => calEvents.filter(e => e.date === ds);
        const dayBdays = ds => (players || []).filter(p => { const b = (playerProfiles[p.id] || {}).birthday; return b && monthDay(b) === ds.slice(5); });
        const startAdd = ds => { setNewEv({ type: "training", date: ds, time: "16:30", location: settings.defaultTrainingLocation, note: "", open: true }); setAdding(true); (document.querySelector(".vb-pane:not(.vb-incoming)") || window).scrollTo({ top: 0, behavior: "smooth" }); };

        return (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <button onClick={prevMonth} style={{ background: `${pc}12`, border: "none", borderRadius: 10, width: 38, height: 38, cursor: "pointer", fontSize: 18, color: pc, fontWeight: 800 }}>▶</button>
              <div style={{ textAlign: "center" }}>
                <div style={{ fontSize: 17, fontWeight: 800, color: pc }}>{monthNames[m]} {y}</div>
                {!onThisMonth && (
                  <button onClick={goToday} style={{ background: "none", border: "none", padding: "2px 4px", cursor: "pointer", fontSize: 12, fontWeight: 700, color: pc, textDecoration: "underline", textUnderlineOffset: 3 }}>↩︎ חזרה להיום</button>
                )}
              </div>
              <button onClick={nextMonth} style={{ background: `${pc}12`, border: "none", borderRadius: 10, width: 38, height: 38, cursor: "pointer", fontSize: 18, color: pc, fontWeight: 800 }}>◀</button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4, marginBottom: 4 }}>
              {dayHeaders.map((h, i) => <div key={i} style={{ textAlign: "center", fontSize: 11, fontWeight: 700, color: "#94a3b8" }}>{h}</div>)}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 4 }}>
              {cells.map((d, i) => {
                if (!d) return <div key={i} />;
                const ds = dateStr(d);
                const evs = dayEvents(ds);
                const isToday = ds === today;
                const isSel = ds === calSelected;
                const hol = holidayLabel(new Date(ds + "T12:00:00"));
                const td = tour ? tournamentDay(tour, tourState, ds) : null;
                const marks = [];
                if (evs.some(e => e.type === "training" && !e.cancelled)) marks.push("🏋️");
                if (evs.some(e => e.type === "game" && !e.cancelled)) marks.push("🏆");
                if (dayBdays(ds).length > 0) marks.push("🎂");
                if (evs.some(e => e.cancelled) && marks.length === 0) marks.push("❌");
                return (
                  <button key={i} onClick={() => setCalSelected(isSel ? null : ds)}
                    style={{ aspectRatio: "1", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 1, border: isSel ? `2px solid ${pc}` : td ? "1px solid #fbcfe8" : hol && hol.kind !== "moed" ? "1px solid #bbf7d0" : "1px solid #eef2f7", borderRadius: 10, background: isToday ? pc : td ? "#fff1f3" : hol ? (hol.kind === "moed" ? "#f8fafc" : "#f0fdf4") : (marks.length ? `${pc}0a` : "white"), cursor: "pointer", padding: 0, overflow: "hidden" }}>
                    <span style={{ fontSize: 13, fontWeight: isToday ? 800 : 600, color: isToday ? "white" : "#1e293b" }}>{d}</span>
                    {hol && <span style={{ fontSize: 8.5, fontWeight: 700, lineHeight: 1.1, color: isToday ? "white" : hol.kind === "moed" ? "#64748b" : "#15803d", maxWidth: "100%", padding: "0 2px", boxSizing: "border-box", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{hol.short}</span>}
                    {(marks.length > 0 || td) && <span style={{ fontSize: 9, lineHeight: 1 }}>{marks.join("")}{td ? (td.trophy ? "🏆" : td.games.length ? "🏐" : "☀️") : ""}</span>}
                  </button>
                );
              })}
            </div>

            {calSelected && (() => {
              const evs = dayEvents(calSelected);
              const bdays = dayBdays(calSelected);
              return (
                <div style={{ marginTop: 14, background: "#f8fafc", borderRadius: 14, padding: 14 }}>
                  <div style={{ fontSize: 14, fontWeight: 800, color: pc, marginBottom: 10 }}>{formatDate(calSelected)}</div>
                  {tour && <TourDayRows td={tournamentDay(tour, tourState, calSelected)} />}
                  {(() => { const hol = holidayLabel(new Date(calSelected + "T12:00:00")); return hol ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 10, background: hol.kind === "moed" ? "#f8fafc" : "#f0fdf4", border: `1px solid ${hol.kind === "moed" ? "#e2e8f0" : "#bbf7d0"}`, borderRadius: 10, padding: "10px 12px", marginBottom: 8 }}>
                        <span style={{ fontSize: 20 }}>{hol.kind === "moed" ? "🕯️" : "✡️"}</span>
                        <div style={{ fontSize: 14, fontWeight: 700, color: hol.kind === "moed" ? "#475569" : "#166534" }}>{hol.name}</div>
                      </div>) : null; })()}
                  {evs.map(ev => (
                    <CalEventRow key={ev.id} ev={ev} players={players} pc={pc} bg="white" />
                  ))}
                  {bdays.map(p => (
                    <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 10, background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "10px 12px", marginBottom: 8 }}>
                      <span style={{ fontSize: 22 }}>🎂</span>
                      <div style={{ fontSize: 14, fontWeight: 700, color: "#92400e" }}>יום ההולדת של {p.name}</div>
                    </div>
                  ))}
                  {calSelected >= todayStr() ? (
                    <button onClick={() => startAdd(calSelected)} style={{ width: "100%", padding: 11, background: pc, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 13, fontWeight: 800, marginTop: 4 }}>➕ אירוע חדש ביום זה</button>
                  ) : (
                    <div style={{ fontSize: 12, color: "#94a3b8", textAlign: "center", marginTop: 4, lineHeight: 1.5 }}>
                      היום הזה כבר עבר — אירוע חדש נקבע מהיום והלאה.
                    </div>
                  )}
                </div>
              );
            })()}

            <div style={{ marginTop: 14, display: "flex", justifyContent: "center", gap: 8, flexWrap: "wrap" }}>
              {[["training", "🏋️ אימון"], ["game", "🏆 משחק"], ["birthday", "🎂 יום הולדת"], ["cancelled", "❌ בוטל"]].map(([k, lbl]) => (
                <button key={k} onClick={() => setLegendKind(k)}
                  style={{ fontSize: 12, color: "#64748b", background: "#f1f5f9", border: "1px solid #e2e8f0", borderRadius: 20, padding: "5px 11px", cursor: "pointer", fontWeight: 600 }}>{lbl}</button>
              ))}
            </div>
            <p style={{ fontSize: 12, color: "#94a3b8", textAlign: "center", marginTop: 10 }}>טיפ: לחצי על יום כדי לראות פרטים או להוסיף אירוע · לחצי על סוג במקרא כדי לראות את כל האירועים מאותו סוג.</p>

            {legendKind && (
              <LegendEventsModal kind={legendKind} events={events} archive={archive} players={players} playerProfiles={playerProfiles} pc={pc} onClose={() => setLegendKind(null)} />
            )}
          </div>
        );
      })()}

      {calView === "list" && <>
      <div style={{ display: "flex", gap: 8, justifyContent: "center", marginBottom: 14 }}>
        {[["training", "🏋️ אימונים"], ["game", "🏆 משחקים"]].map(([t, lbl]) => (
          <button key={t} onClick={() => setEvTab(t)}
            style={{ border: "none", borderRadius: 999, padding: "7px 16px", fontSize: 13, fontWeight: 700, cursor: "pointer", background: evTab === t ? pc : "#f1f5f9", color: evTab === t ? "white" : "#64748b" }}>{lbl}</button>
        ))}
      </div>
      {(() => {
        const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
        const renderEvent = (ev) => {
        // "עבר" = תאריך מוקדם מהיום, או היום אך השעה כבר חלפה (אפשר לארכב אחרי המשחק, לא רק אחרי חצות).
        const nowHM = `${String(new Date().getHours()).padStart(2,"0")}:${String(new Date().getMinutes()).padStart(2,"0")}`;
        const isPast = ev.date < todayStr() || (ev.date === todayStr() && (ev.time || "00:00") <= nowHM);
        return (
        <div key={ev.id} style={{ ...S.card, marginBottom: 10, ...(isPast ? { borderColor: "#fdba74", background: "#fffbeb" } : {}) }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, color: pc, fontSize: 13 }}>{ev.type === "training" ? "🏋️ אימון" : (ev.opponent ? `🏆 משחק מול ${ev.opponent}` : "🏆 משחק")}</div>
              {isPast && <div style={{ fontSize: 11, fontWeight: 800, color: "#b45309", marginTop: 2 }}>⚠️ עבר — ממתין לארכוב</div>}
              <div style={{ fontWeight: 700, fontSize: 14 }}>{formatDate(ev.date)} • {ev.time}</div>
              <div style={{ color: "#64748b", fontSize: 13 }}>📍 {ev.location}</div>
              {ev.note && <div style={{ color: sc, fontSize: 12, fontWeight: 600 }}>📝 {ev.note}</div>}
              {ev.outcome && <div style={{ marginTop: 4 }}><OutcomeBadge outcome={ev.outcome} result={ev.result} /></div>}
              {ev.cancelled && <div style={{ display: "inline-block", background: "#fee2e2", color: "#ef4444", borderRadius: 8, padding: "2px 10px", fontSize: 12, fontWeight: 800, marginTop: 4 }}>❌ בוטל</div>}
            </div>
            {!isPast && <div style={{ display: "flex", flexDirection: "column", gap: 6, flexShrink: 0 }}>
              {ev.cancelled
                ? <button onClick={() => undoCancel(ev)}
                    style={{ background: "#dcfce7", color: "#166534", border: "none", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>↩️ ביטול הביטול</button>
                : <button onClick={() => openCancelDialog(ev)}
                    style={{ background: "#fee2e2", color: "#ef4444", border: "none", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>❌ ביטול</button>}
              {isPast && (ev.type !== "game" || ev.outcome) && <button onClick={() => openArchiveDialog(ev)}
                style={{ background: "#fef3c7", color: "#92400e", border: "none", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>🔒 ארכיון</button>}
              <button onClick={() => (editId === ev.id ? (setEditId(null), setEditEv(null)) : startEdit(ev))}
                style={{ background: "#eff6ff", color: "#2563eb", border: "none", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontSize: 11, fontWeight: 700 }}>✏️ עריכה</button>
              <button onClick={() => askConfirm("למחוק אירוע זה?", () => upd.events(events.filter(e => e.id !== ev.id)))}
                style={{ background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 8, padding: "5px 10px", cursor: "pointer", fontSize: 11 }}>🗑 מחק</button>
            </div>}
          </div>

          {isPast && (
            <div style={{ marginTop: 12 }}>
              {ev.cancelled ? (
                <button onClick={() => undoCancel(ev)}
                  style={{ width: "100%", padding: 12, background: "#dcfce7", color: "#166534", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 800 }}>↩️ ביטול הביטול</button>
              ) : (ev.type !== "game" || ev.outcome) ? (
                <button onClick={() => openArchiveDialog(ev)}
                  style={{ width: "100%", padding: 13, background: "#f59e0b", color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 15, fontWeight: 800 }}>🔒 ארכוב האירוע</button>
              ) : (
                // משחק שעבר בלי תוצאה: כפתור הארכוב לא קיים, ועד היום שום דבר
                // לא אמר למה. הכרטיס צעק "ממתין לארכוב" בלי שום פעולה בתוכו.
                <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 10, padding: "11px 12px", textAlign: "center", fontSize: 13, fontWeight: 700, color: "#9a3412" }}>
                  📊 הזיני תוצאה למטה כדי לארכב
                </div>
              )}
              <div style={{ textAlign: "center", marginTop: 8 }}>
                <button onClick={() => askConfirm("למחוק אירוע זה?", () => upd.events(events.filter(e => e.id !== ev.id)))}
                  style={{ background: "transparent", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: 12, textDecoration: "underline" }}>🗑 מחיקת האירוע</button>
              </div>
            </div>
          )}
          {editId === ev.id && editEv && (
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #e2e8f0" }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: pc, marginBottom: 8 }}>✏️ עריכת אירוע</div>
              <Label>סוג אירוע</Label>
              <select value={editEv.type} onChange={e => setEditEv({ ...editEv, type: e.target.value })} style={S.select}>
                <option value="training">🏋️ אימון</option>
                <option value="game">🏆 משחק</option>
              </select>
              {editEv.type === "game" && (<>
                <Label>מול מי (קבוצה יריבה)</Label>
                <input value={editEv.opponent} onChange={e => setEditEv({ ...editEv, opponent: e.target.value })} placeholder="שם הקבוצה היריבה" style={S.input} />
              </>)}
              <Label>תאריך</Label>
              <input type="date" value={editEv.date} onChange={e => setEditEv({ ...editEv, date: e.target.value })} style={S.input} />
              <Label>שעה</Label>
              <input type="time" value={editEv.time} onChange={e => setEditEv({ ...editEv, time: e.target.value })} style={S.input} />
              <Label>מיקום</Label>
              <input value={editEv.location} onChange={e => setEditEv({ ...editEv, location: e.target.value })} placeholder="מיקום" style={S.input} />
              <Label>הערה (אופציונלי)</Label>
              <input value={editEv.note} onChange={e => setEditEv({ ...editEv, note: e.target.value })} placeholder="הערה (אופציונלי)" style={S.input} />
              <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                <button onClick={saveEdit} style={{ flex: 1, padding: 10, background: pc, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 700 }}>שמור שינויים</button>
                <button onClick={() => { setEditId(null); setEditEv(null); }} style={{ flex: 1, padding: 10, background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 8, cursor: "pointer" }}>ביטול</button>
              </div>
            </div>
          )}
          {ev.type === "game" && !ev.cancelled && isPast && (
            <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #fde68a" }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: pc, marginBottom: 8 }}>📊 תוצאת המשחק</div>
              <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                {[["win", "🟢 ניצחנו", "#16a34a"], ["loss", "🔴 הפסדנו", "#ef4444"], ["draw", "⚪ תיקו", "#64748b"]].map(([val, lbl, c]) => {
                  const sel = (evOutcome[ev.id] ?? ev.outcome) === val;
                  return <button key={val} onClick={() => setEvOutcome({ ...evOutcome, [ev.id]: val })}
                    style={{ flex: 1, padding: "7px 4px", borderRadius: 8, border: sel ? `2px solid ${c}` : "2px solid #e2e8f0", background: sel ? `${c}15` : "white", color: sel ? c : "#94a3b8", cursor: "pointer", fontSize: 12, fontWeight: sel ? 800 : 600 }}>{lbl}</button>;
                })}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input value={evResult[ev.id] ?? (ev.result || "")} onChange={e => setEvResult({ ...evResult, [ev.id]: e.target.value })}
                  placeholder="תוצאה (3-1)" style={{ ...S.input, margin: 0, flex: 1 }} />
                <button onClick={async () => {
                  await upd.events(events.map(x => x.id === ev.id ? { ...x, result: evResult[ev.id] ?? x.result, outcome: evOutcome[ev.id] ?? x.outcome } : x));
                  setEvResult(e => { const n = { ...e }; delete n[ev.id]; return n; });
                  setEvOutcome(e => { const n = { ...e }; delete n[ev.id]; return n; });
                  setEvSavedId(ev.id); setTimeout(() => setEvSavedId(s => s === ev.id ? null : s), 2000);
                }} style={{ background: pc, color: "white", border: "none", borderRadius: 8, padding: "0 14px", cursor: "pointer", fontWeight: 700 }}>שמור</button>
              </div>
              {evSavedId === ev.id && <div style={{ color: "#16a34a", fontSize: 13, fontWeight: 700, marginTop: 8, textAlign: "center" }}>✓ נשמר</div>}
            </div>
          )}
        </div>
        );
        }; // סוף renderEvent
        const list = sorted.filter(e => e.type === evTab);
        return (
          <>
            {evTab === "game" && <p style={{ fontSize: 11.5, color: "#94a3b8", margin: "0 0 8px", lineHeight: 1.4 }}>יש למלא את תוצאת המשחק לאחר סיומו. רק לאחר מילוי התוצאה ניתן יהיה לארכב את המשחק.</p>}
            {list.length === 0
              ? <Empty icon={evTab === "training" ? "🏋️" : "🏆"} text={evTab === "training" ? "אין אימונים פתוחים" : "אין משחקים פתוחים"} />
              : list.map(renderEvent)}
          </>
        );
      })()}
      </>}
      </>}
    </div>
  );
}

// ── ADMIN PLAYERS ─────────────────────────────────────────────────────────────
function AdminPlayers({ players, playerProfiles, archive = [], upd, pc, sc, askConfirm, notify, preview = false }) {
  const isDesk = useIsDesktop();
  const [newName, setNewName] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [editData, setEditData] = useState({});
  const [resetMsg, setResetMsg] = useState(null);
  const fileRefs = useRef({});
  // מי הפעילה התראות. נקרא מהשרת (הלקוח לא רואה טוקנים) פעם אחת בפתיחת הלשונית.
  // null = עדיין נטען; אז לא מציגים "בלי התראות" כדי לא להאשים בטעות.
  const [pushBy, setPushBy] = useState(null);
  // preview = הלשונית בנויה כשכנה בקרוסלה ולא מוצגת: בלי קריאה לשרת
  useEffect(() => { if (preview) return; adminPushStatusRemote().then(r => setPushBy(r ? (r.byPlayer || {}) : {})); }, []);
  const noPush = pushBy ? rosterOf(players).filter(p => !pushBy[String(p.id)]) : [];

  async function handlePhoto(id, e) {
    const file = e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      const updated = { ...playerProfiles, [id]: { ...(playerProfiles[id] || {}), photo: ev.target.result } };
      await upd.playerProfiles(updated);
    };
    reader.readAsDataURL(file);
  }

  async function resetPassword(p) {
    setResetMsg({ name: p.name, loading: true });
    try {
      const res = await adminResetPlayer(CURRENT_TEAM, p.id);
      if (res && res.ok) {
        // מסמנים שחובה להחליף סיסמה — כך השחקנית תיאלץ לבחור סיסמה חדשה בכניסה עם הזמנית.
        const cur = playerProfiles[p.id] || {};
        await upd.playerProfiles({ ...playerProfiles, [p.id]: { ...cur, mustChangePassword: true } });
        setResetMsg({ name: p.name, temp: res.tempPassword, whatsapp: (playerProfiles[p.id] || {}).whatsapp || "" });
      }
      else setResetMsg({ name: p.name, error: "האיפוס נכשל" });
    } catch (e) {
      setResetMsg({ name: p.name, error: e.message || "שגיאה באיפוס" });
    }
  }

  // מחזיר שחקנית למסלול של חדשה: השרת מוחק את חשבון ה-Firebase ואת הפרופיל,
  // ולכן גם ה-state המקומי חייב לאבד את הפרופיל — אחרת setupDone הישן נשאר
  // בזיכרון והיא עדיין תראה מסך כניסה במקום מסך ההרשמה.
  async function resetToSetup(p) {
    try {
      await adminResetPlayerToSetupRemote(CURRENT_TEAM, p.id);
    } catch (e) {
      notify("האיפוס נכשל: " + (e.message || "שגיאה"));
      return;
    }
    const rest = { ...playerProfiles };
    delete rest[p.id];
    await upd.playerProfiles(rest);
    notify(p.name + " הוחזרה לכניסה ראשונה — שלחי לה את הקישור של הקבוצה");
  }

  async function deletePlayerFull(p) {
    try {
      await adminDeletePlayerRemote(CURRENT_TEAM, p.id);
    } catch (e) {
      notify("המחיקה נכשלה: " + (e.message || "שגיאה"));
      return;
    }
    // ה-Function מחקה הכל בשרת (חשבון + מסמכים + רשימה). מעדכנים גם את ה-state המקומי.
    upd.players(players.filter(x => x.id !== p.id));
  }

  const cardRefs = useRef({});
  // גלילה אל הפאנל שנפתח: מספיק כדי לחשוף את תחתיתו מעל סרגל הניווט, אבל
  // אף פעם לא מעבר לראש הכרטיס — בכרטיס גבוה מהמסך זה היה מסתיר את השם.
  useEffect(() => {
    if (!expanded) return;
    const el = cardRefs.current[expanded];
    if (!el) return;
    const NAV = 92; // סרגל תחתון + נשימה
    const r = el.getBoundingClientRect();
    const need = r.bottom - (window.innerHeight - NAV);
    if (need <= 0) return;
    const maxUp = Math.max(0, r.top - 12);
    // בקרוסלה (טלפון) החלון לא נגלל — גוללים את המסך הפנימי
    (document.querySelector(".vb-pane:not(.vb-incoming)") || window).scrollBy({ top: Math.min(need, maxUp), behavior: "smooth" });
  }, [expanded]);

  function startEdit(p) {
    const prof = playerProfiles[p.id] || {};
    setExpanded(p.id);
    setEditData({ phone: prof.phone||p.phone||"", email: prof.email||p.email||"", address: prof.address||p.address||"", whatsapp: prof.whatsapp||p.whatsapp||"" });
  }

  async function saveEdit(id) {
    const updated = { ...playerProfiles, [id]: { ...(playerProfiles[id]||{}), ...editData } };
    await upd.playerProfiles(updated);
    setExpanded(null);
  }

  // הדגל יושב על אובייקט השחקנית ולא על הפרופיל, כי גם הפונקציות בענן קוראות
  // את data/players — התזכורת "טרם אישרת" חייבת לדעת לדלג עליה.
  async function toggleViewer(p) {
    await upd.players(players.map(x => x.id === p.id ? { ...x, viewer: !x.viewer } : x));
  }

  // משתתפת רפאים: חשבון בדיקה שמתנהג כמו שחקנית לכל דבר — מסמנת הגעה,
  // מקבלת התראות, כותבת בצ׳אט — אבל אינה נספרת בשום מספר או סטטיסטיקה
  // ואינה מופיעה ברשימת הבחירה. בלי זה כל בדיקה מזייפת את נתוני הקבוצה.
  async function toggleGhost(p) {
    await upd.players(players.map(x => x.id === p.id ? { ...x, ghost: !x.ghost } : x));
  }

  // מנהלת מתוך חשבון השחקנית. עובר דרך השרת (adminSetPlayerManager): הוא מוסיף
  // את החשבון שלה ל-adminUids ומסמן manager על השחקנית, בטרנזקציה אחת. אחרי
  // ההצלחה מעדכנים גם את המצב המקומי, כי רשימת השחקניות לא מאזינה לשינויים.
  const [managerBusy, setManagerBusy] = useState(null);
  async function toggleManager(p) {
    const on = !p.manager;
    const go = async () => {
      setManagerBusy(p.id);
      const res = await setPlayerManagerRemote(p.id, on);
      setManagerBusy(null);
      if (!res.ok) { notify(`לא הצלחתי לעדכן: ${res.error}`); return; }
      await upd.players(players.map(x => x.id === p.id ? { ...x, manager: on } : x));
      notify(on ? `${p.name} מנהלת עכשיו. בכניסה הבאה למסך האישי שלה יופיע הכפתור "פאנל ניהול".` : `ההרשאה של ${p.name} הוסרה.`, { icon: "🔐" });
    };
    if (on) go();
    else askConfirm(`להסיר את הרשאת הניהול של ${p.name}?`, go);
  }

  return (
    <div>
      {resetMsg && (
        <div style={{ background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: 10, padding: "12px 14px", marginBottom: 12, fontSize: 13, color: "#9a3412", position: "relative" }}>
          <button onClick={() => setResetMsg(null)} style={{ position: "absolute", left: 8, top: 8, background: "transparent", border: "none", cursor: "pointer", fontSize: 16, color: "#9a3412" }}>✕</button>
          {resetMsg.loading ? (
            <span style={{ fontWeight: 600 }}>🔑 מאפס סיסמה ל{resetMsg.name}…</span>
          ) : resetMsg.error ? (
            <span style={{ fontWeight: 600, color: "#dc2626" }}>⚠️ {resetMsg.name}: {resetMsg.error}</span>
          ) : (
            <>
              <div style={{ fontWeight: 700, marginBottom: 4 }}>🔑 סיסמה זמנית ל{resetMsg.name}:</div>
              <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: 3, color: "#ea580c", background: "white", borderRadius: 8, padding: "8px 12px", textAlign: "center", margin: "6px 0", fontFamily: "monospace" }}>{resetMsg.temp}</div>
              <div style={{ fontSize: 12, marginBottom: 8 }}>העבירי לה אותה. בכניסה הבאה היא תתבקש לבחור סיסמה חדשה.</div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => { try { navigator.clipboard.writeText(resetMsg.temp); } catch {} }}
                  style={{ flex: 1, background: "#fde68a", color: "#92400e", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>📋 העתק</button>
                {resetMsg.whatsapp && (
                  <button onClick={() => window.open(`https://wa.me/${resetMsg.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`היי ${resetMsg.name}, הסיסמה הזמנית שלך לאפליקציה: ${resetMsg.temp}\nבכניסה הבאה תתבקשי לבחור סיסמה חדשה.`)}`, "_blank")}
                    style={{ flex: 1, background: "#25D366", color: "white", border: "none", borderRadius: 8, padding: "8px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>📱 שלח בוואטסאפ</button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginBottom: 14 }}>
        <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="שם שחקנית חדשה"
          onKeyDown={e => e.key === "Enter" && newName.trim() && (upd.players([...players, { id: Date.now(), name: newName.trim(), phone:"", email:"", address:"", whatsapp:"" }]), setNewName(""))}
          style={{ ...S.input, flex: 1, margin: 0 }} />
        <button onClick={() => { if (newName.trim()) { upd.players([...players, { id: Date.now(), name: newName.trim(), phone:"", email:"", address:"", whatsapp:"" }]); setNewName(""); } }}
          style={{ background: pc, color: "white", border: "none", borderRadius: 8, padding: "0 16px", cursor: "pointer", fontWeight: 700, fontSize: 18 }}>+</button>
      </div>
      {/* מי עדיין בלי התראות — הן לא יקבלו תזכורת לפני אימון ולא עדכון נוכחות.
          מוצג רק כשיש כאלה, כדי שהכרטיס ייעלם מעצמו כשהכל מסודר. */}
      {/* בדסקטופ: רשימה מימין ופרופיל משמאל, במקום כרטיסים שנפתחים ודוחפים
          את כל השאר למטה. אותה לוגיקה בדיוק — רק פריסה אחרת. */}
      {isDesk ? (
        <PlayersDesktop
          players={players} playerProfiles={playerProfiles} archive={archive} pushBy={pushBy}
          selectedId={expanded} onSelect={id => { const p = players.find(x => String(x.id) === String(id)); if (p) startEdit(p); }}
          editData={editData} setEditData={setEditData} onSaveEdit={saveEdit} onStartEdit={startEdit}
          onPhoto={handlePhoto} fileRefs={fileRefs}
          onResetPassword={p => askConfirm(`לאפס את הסיסמה של ${p.name}? תיווצר סיסמה זמנית שתעבירי לה, והיא תבחר סיסמה חדשה בכניסה הבאה.`, () => resetPassword(p))}
          onResetToSetup={p => askConfirm(`להחזיר את ${p.name} לכניסה ראשונה? הסיסמה והפרטים שלה יימחקו, והיא תיכנס עם הקישור של הקבוצה כמו שחקנית חדשה — תבחר סיסמה ותמלא פרטים. השם שלה נשאר ברשימה.`, () => resetToSetup(p))}
          onDelete={p => askConfirm(`למחוק לצמיתות את ${p.name}? הפעולה תמחק את חשבונה, הפרופיל וכל הנתונים שלה — לא ניתן לשחזר.`, () => deletePlayerFull(p))}
          onToggleViewer={toggleViewer}
          onToggleGhost={toggleGhost}
          onToggleManager={toggleManager} managerBusy={managerBusy}
          pc={pc}
        />
      ) : null}

      {noPush.length > 0 && (
        <div style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 12, padding: "12px 14px", marginBottom: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={{ fontSize: 18 }}>🔕</span>
            <span style={{ fontWeight: 800, color: "#92400e", fontSize: 13.5 }}>
              {noPush.length === 1 ? "שחקנית אחת עדיין בלי התראות" : `${noPush.length} שחקניות עדיין בלי התראות`}
            </span>
          </div>
          <div style={{ fontSize: 12.5, color: "#a16207", lineHeight: 1.6 }}>
            {noPush.map(p => p.name).join(" · ")}
          </div>
          <div style={{ fontSize: 11.5, color: "#b45309", marginTop: 6, lineHeight: 1.5 }}>
            הן לא יקבלו תזכורת לפני אימון ולא עדכון נוכחות. שיפעילו מהאפליקציה: 📋 נוכחות ← הכרטיס "🔔 תזכורות".
          </div>
        </div>
      )}
      {!isDesk && players.map(p => {
        const prof = playerProfiles[p.id] || {};
        const hasPush = pushBy ? !!pushBy[String(p.id)] : null;
        return (
          <div key={p.id} ref={el => { cardRefs.current[p.id] = el; }} style={{ ...S.card, marginBottom: 8 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ position: "relative", cursor: "pointer", flexShrink: 0 }} onClick={() => fileRefs.current[p.id]?.click()}>
                {prof.photo ? <img src={prof.photo} style={{ width: 44, height: 44, borderRadius: "50%", objectFit: "cover", border: `2px solid ${sc}` }} />
                  : <div style={{ width: 44, height: 44, borderRadius: "50%", background: pc, color: sc, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 16, border: `2px solid ${sc}` }}>{p.name[0]}</div>}
                <div style={{ position: "absolute", bottom: -1, left: -1, background: sc, borderRadius: "50%", width: 17, height: 17, fontSize: 9, display: "flex", alignItems: "center", justifyContent: "center" }}>📷</div>
                <input ref={el => fileRefs.current[p.id] = el} type="file" accept="image/*" onChange={e => handlePhoto(p.id, e)} style={{ display: "none" }} />
              </div>
              {/* minWidth:0 חובה: ברירת המחדל של פריט flex היא min-width:auto,
                  כלומר הוא מסרב להצטמצם מתחת לתוכן — והעמודה האמצעית דחפה את
                  כפתורי הפעולה אל מחוץ לכרטיס (דווח 5.9.26). */}
              <div style={{ flex: 1, minWidth: 0 }}>
                {/* השם לבדו בשורה הראשונה. בטלפון של 375px התמונה וארבעת
                    כפתורי הפעולה מותירים לעמודה הזו כ-80px בלבד — כל תווית
                    נוספת כאן חתכה את השם ל"ש..". כל השאר יורד לשורת הצ'יפים
                    שמתחת, שיודעת לעטוף ולכן אינה יכולה לשבור את הכרטיס. */}
                <div style={{ fontWeight: 700, color: "#1e293b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.name}</div>
                <div style={{ display: "flex", gap: 5, marginTop: 3, flexWrap: "wrap" }}>
                  {prof.device && <span style={{ fontSize: 11, fontWeight: 600, color: "#64748b", background: "#f1f5f9", borderRadius: 6, padding: "2px 7px", whiteSpace: "nowrap" }}>{prof.device}</span>}
                  {p.viewer && <span title="צופה בלבד — אינה מסמנת נוכחות" style={{ fontSize: 11, fontWeight: 800, color: "#3730a3", background: "#e0e7ff", borderRadius: 6, padding: "2px 7px", whiteSpace: "nowrap" }}>👁️ צופה</span>}
                  {p.ghost && <span title="חשבון בדיקה — אינו נספר בשום מספר" style={{ fontSize: 11, fontWeight: 800, color: "#6b21a8", background: "#f3e8ff", borderRadius: 6, padding: "2px 7px", whiteSpace: "nowrap" }}>👻 בדיקה</span>}
                  {hasPush === false && <span title="לא הפעילה התראות" style={{ fontSize: 11, fontWeight: 700, color: "#b45309", background: "#fef3c7", borderRadius: 6, padding: "2px 7px", whiteSpace: "nowrap" }}>🔕</span>}
                  {prof.whatsapp && <button onClick={() => window.open(`https://wa.me/${prof.whatsapp.replace(/\D/g,"")}`, "_blank")} style={{ fontSize: 11, background: "#25D366", color: "white", borderRadius: 6, padding: "2px 7px", border: "none", cursor: "pointer", fontWeight: 600 }}>💬 WA</button>}
                  {prof.email && <button onClick={() => window.open(`mailto:${prof.email}`, "_blank")} style={{ fontSize: 11, background: `${pc}20`, color: pc, borderRadius: 6, padding: "2px 7px", border: "none", cursor: "pointer", fontWeight: 600 }}>✉️ מייל</button>}
                  {prof.phone && <button onClick={() => window.open(`tel:${prof.phone}`, "_blank")} style={{ fontSize: 11, background: "#f1f5f9", color: "#374151", borderRadius: 6, padding: "2px 7px", border: "none", cursor: "pointer", fontWeight: 600 }}>📞 {prof.phone}</button>}
                </div>
              </div>
              {/* רק שתי הפעולות היומיומיות. איפוס סיסמה והחזרה לכניסה ראשונה
                  עברו לתוך לוח העריכה — הן קורות פעם בכמה חודשים, ובטלפון של
                  375px ארבעה כפתורים השאירו לעמודה האמצעית 84px בלבד, כך שכל
                  צ'יפ ירד לשורה משלו והכרטיס תפח ל-176px. עם שניים: 170px
                  לעמודה, 92px לכרטיס (נמדד).
                  flexShrink:0 — בלעדיו הקבוצה נדחסת ונדחפת מחוץ לכרטיס. */}
              <div style={{ display: "flex", gap: 5, flexShrink: 0 }}>
                <button onClick={() => expanded === p.id ? setExpanded(null) : startEdit(p)}
                  style={{ background: `${pc}15`, color: pc, border: "none", borderRadius: 7, padding: "6px 10px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>✏️</button>
                <button onClick={() => askConfirm(`למחוק לצמיתות את ${p.name}? הפעולה תמחק את חשבונה, הפרופיל וכל הנתונים שלה — לא ניתן לשחזר.`, () => deletePlayerFull(p))}
                  style={{ background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 7, padding: "6px 10px", cursor: "pointer", fontSize: 12 }}>🗑</button>
              </div>
            </div>
            {expanded === p.id && (
              <div style={{ marginTop: 12, borderTop: "1px solid #f1f5f9", paddingTop: 12 }}>
                <Label>📞 טלפון</Label>
                <input value={editData.phone||""} onChange={e => {
                  const val = e.target.value;
                  const digits = val.replace(/\D/g, "");
                  const wa = digits.startsWith("0") ? "972" + digits.slice(1) : digits;
                  setEditData({ ...editData, phone: val, whatsapp: wa });
                }} style={{ ...S.input, marginBottom: 8 }} />
                <Label>💬 וואטסאפ (קוד מדינה) - ממולא אוטומטית</Label>
                <input value={editData.whatsapp||""} onChange={e => setEditData({...editData, whatsapp: e.target.value})} style={{ ...S.input, marginBottom: 8 }} />
                <Label>✉️ מייל</Label>
                <input value={editData.email||""} onChange={e => setEditData({...editData, email: e.target.value})} style={{ ...S.input, marginBottom: 8 }} />
                <Label>🏠 כתובת</Label>
                <input value={editData.address||""} onChange={e => setEditData({...editData, address: e.target.value})} style={{ ...S.input, marginBottom: 8 }} />
                {prof.birthday && (
                  <div style={{ fontSize: 12, color: "#64748b", marginBottom: 8 }}>🎂 יום הולדת: {birthdayLabel(prof.birthday)}</div>
                )}
                {/* מנהלת מתוך חשבון השחקנית — כפתור "פאנל ניהול" במסך האישי שלה */}
                <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", marginBottom: 10 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "#1e293b" }}>🔐 מנהלת</div>
                    <div style={{ fontSize: 11.5, color: "#94a3b8", lineHeight: 1.5 }}>
                      במסך האישי שלה יופיע כפתור "פאנל ניהול" שפותח את הפאנל ישירות — בלי כניסה עם Google. הסיסמה שלה כשחקנית היא גם המפתח לפאנל.
                    </div>
                  </div>
                  <button onClick={() => toggleManager(p)} disabled={managerBusy === p.id}
                    style={{ flexShrink: 0, border: "none", borderRadius: 20, padding: "7px 14px", cursor: "pointer", fontSize: 12.5, fontWeight: 800, opacity: managerBusy === p.id ? 0.6 : 1,
                      background: p.manager ? "#fef3c7" : "#f1f5f9", color: p.manager ? "#92400e" : "#64748b" }}>
                    {managerBusy === p.id ? "…" : p.manager ? "🔐 מנהלת" : "רגילה"}
                  </button>
                </div>
                {/* מאמנת / צופה — מי שלא אמורה לסמן נוכחות */}
                <div style={{ display: "flex", alignItems: "center", gap: 10, background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", marginBottom: 10 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: "#1e293b" }}>👁️ צופה בלבד</div>
                    <div style={{ fontSize: 11.5, color: "#94a3b8", lineHeight: 1.5 }}>
                      מאמנת או כל מי שלא מסמנת נוכחות. רואה מי מגיעה, את הלוח והתוצאות — בלי אישור הגעה, בלי צ׳אט ובלי העלאת תמונות. לא נספרת בנוכחות ובסטטיסטיקה.
                    </div>
                  </div>
                  <button onClick={() => toggleViewer(p)}
                    style={{ flexShrink: 0, border: "none", borderRadius: 20, padding: "7px 14px", cursor: "pointer", fontSize: 12.5, fontWeight: 800,
                      background: p.viewer ? "#e0e7ff" : "#f1f5f9", color: p.viewer ? "#3730a3" : "#64748b" }}>
                    {p.viewer ? "👁️ צופה" : "🏐 שחקנית"}
                  </button>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 10 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: "#1e293b" }}>👻 חשבון בדיקה</div>
                    <div style={{ fontSize: 11.5, color: "#94a3b8", lineHeight: 1.5 }}>
                      מתנהגת כמו שחקנית לכל דבר — מסמנת הגעה, מקבלת התראות, כותבת בצ׳אט — אבל אינה נספרת בשום מספר או סטטיסטיקה, ואינה מופיעה ברשימת הבחירה. להגיע אליה: הוסיפי <b style={{ direction: "ltr", unicodeBidi: "embed" }}>?test=1</b> לכתובת.
                    </div>
                  </div>
                  <button onClick={() => toggleGhost(p)}
                    style={{ flexShrink: 0, border: "none", borderRadius: 20, padding: "7px 14px", cursor: "pointer", fontSize: 12.5, fontWeight: 800,
                      background: p.ghost ? "#f3e8ff" : "#f1f5f9", color: p.ghost ? "#6b21a8" : "#64748b" }}>
                    {p.ghost ? "👻 בדיקה" : "רגילה"}
                  </button>
                </div>
                {/* פעולות החשבון — נדירות, ולכן כאן ולא בשורה. כאן גם יש מקום
                    לכתוב מה הן עושות, במקום אימוג'י שצריך לזכור מה משמעותו. */}
                <div style={{ borderTop: "1px solid #f1f5f9", paddingTop: 10, marginBottom: 10, display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button onClick={() => askConfirm(`לאפס את הסיסמה של ${p.name}? תיווצר סיסמה זמנית שתעבירי לה, והיא תבחר סיסמה חדשה בכניסה הבאה.`, () => resetPassword(p))}
                    style={{ flex: "1 1 140px", background: "#fff7ed", color: "#ea580c", border: "1px solid #fed7aa", borderRadius: 8, padding: "9px 10px", cursor: "pointer", fontSize: 12.5, fontWeight: 700 }}>🔑 איפוס סיסמה</button>
                  <button onClick={() => askConfirm(`להחזיר את ${p.name} לכניסה ראשונה? הסיסמה והפרטים שלה יימחקו, והיא תיכנס עם הקישור של הקבוצה כמו שחקנית חדשה — תבחר סיסמה ותמלא פרטים. השם שלה נשאר ברשימה.`, () => resetToSetup(p))}
                    style={{ flex: "1 1 140px", background: "#eef2ff", color: "#4338ca", border: "1px solid #c7d2fe", borderRadius: 8, padding: "9px 10px", cursor: "pointer", fontSize: 12.5, fontWeight: 700 }}>↩️ כניסה ראשונה</button>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => saveEdit(p.id)} style={{ flex: 1, padding: 10, background: pc, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 700 }}>שמור</button>
                  <button onClick={() => setExpanded(null)} style={{ flex: 1, padding: 10, background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 8, cursor: "pointer" }}>ביטול</button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ── ADMIN NOTIFICATIONS ───────────────────────────────────────────────────────
function AdminNotifications({ notifications, players, playerProfiles, events, settings, upd, pc, sc, askConfirm, notify }) {
  const [type, setType] = useState("general");
  const [text, setText] = useState("");
  const [showWAConfirm, setShowWAConfirm] = useState(null);
  useBack(!!showWAConfirm, () => setShowWAConfirm(null));
  const [copied, setCopied] = useState(false);
  // שלב הניסיון (אפי, 29.11.26): רק אפי רואה את שתי התיבות; הודעת ניסיון מוצגת
  // רק לחשבון הבדיקה, והפוש נשלח רק אליו. NOTIF_PUSH_FOR_ALL פותח למירי.
  const isOwner = (auth.currentUser?.email || "").toLowerCase() === SUPER_ADMIN_EMAIL;
  const ghost = (players || []).find(p => p.ghost);
  const [testOnly, setTestOnly] = useState(false);
  const [withPush, setWithPush] = useState(false);
  // תוקף (אפי, 29.11.26): ברירת מחדל = תחילת האירוע הקרוב; אפשר לשנות או לבטל
  const defaultExp = () => { const ev = getNextEvent(events || []); return ev ? `${ev.date}T${ev.time || "23:59"}` : ""; };
  const [expAt, setExpAt] = useState(defaultExp);
  const [noExp, setNoExp] = useState(false);

  async function addNotif() {
    if (!text.trim()) return;
    const notif = { id: Date.now(), type, text: text.trim(), active: true, createdAt: new Date().toISOString() };
    const trial = isOwner && testOnly; // הודעת ניסיון של אפי — מוצגת ונשלחת רק לחשבון הבדיקה
    if (trial && testOnly) notif.testOnly = true;
    if (!noExp && expAt) notif.expiresAt = expAt;
    // ביטול: שומר את תאריך האירוע הקרוב כדי שההודעה תיעלם בסוף יום האירוע
    if (type === "cancel") {
      const ev = getNextEvent(events || []);
      notif.expiresOn = ev ? ev.date : todayStr();
    }
    await upd.notifications([...notifications, notif]);
    setText("");
    setExpAt(defaultExp()); setNoExp(false);
    // פוש חד-פעמי ברגע הפרסום — עריכה מאוחרת לא שולחת שוב
    if (withPush && (NOTIF_PUSH_FOR_ALL || isOwner)) {
      const title = type === "cancel" ? "❌ הודעת ביטול" : type === "coach" ? "📢 הודעה מהמאמן/ת" : "📢 הודעה חדשה";
      const body = splitLink(notif.text).text || notif.text;
      if (trial) { if (ghost) notifyTeamPushRemote(title, body, ghost.id); }
      else notifyTeamPushRemote(title, body);
      setWithPush(false);
    }
    // ביטול → דיאלוג שיתוף לקבוצת הוואטסאפ
    if (type === "cancel") { setCopied(false); setShowWAConfirm(notif.text); }
  }

  async function shareCancelWA(msgText) {
    const fullMsg = `❌ הודעת ביטול 🏐\n${msgText}`;
    try { await navigator.clipboard.writeText(fullMsg); setCopied(true); } catch (e) { setCopied(false); }
    const link = (settings && settings.whatsappGroup) ? settings.whatsappGroup : "";
    if (link) setTimeout(() => window.open(link, "_blank"), 300);
    else notify("לא הוגדר קישור לקבוצת וואטסאפ. אפשר להוסיף בהגדרות.");
  }

  async function toggleNotif(id) {
    await upd.notifications(notifications.map(n => n.id === id ? { ...n, active: !n.active } : n));
  }

  async function editNotif(id, newText, expiresAt) {
    await upd.notifications(notifications.map(n => {
      if (n.id !== id) return n;
      const next = { ...n, text: newText };
      if (expiresAt) next.expiresAt = expiresAt; else delete next.expiresAt;
      return next;
    }));
  }

  const typeLabel = { coach: "📢 הודעת מאמן", cancel: "❌ ביטול", general: "💬 עדכון כללי" };
  const typeColor = { coach: sc, cancel: "#ef4444", general: pc };

  return (
    <div>
      {/* WhatsApp share after cancel notification — copy text + open group, manual send */}
      {showWAConfirm && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 900, display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
          <div style={{ background: "white", borderRadius: 20, padding: 24, maxWidth: 320, width: "100%", textAlign: "center" }}>
            <div style={{ fontSize: 40, marginBottom: 10 }}>📲</div>
            <p style={{ fontSize: 15, fontWeight: 800, color: "#1e293b", marginBottom: 6 }}>שליחת הודעת הביטול לקבוצה</p>
            <p style={{ fontSize: 13, color: "#64748b", marginBottom: 4 }}>הטקסט יועתק ותיפתח קבוצת הוואטסאפ. הדביקי (הקשה ארוכה ← הדבק) ושלחי.</p>
            <div style={{ background: "#f1f5f9", borderRadius: 10, padding: "8px 12px", margin: "8px 0 16px", fontSize: 13, color: "#1e293b", fontWeight: 600 }}>❌ הודעת ביטול 🏐<br />{showWAConfirm}</div>
            {copied && <p style={{ fontSize: 12, color: "#16a34a", fontWeight: 700, margin: "0 0 12px" }}>✓ הטקסט הועתק</p>}
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setShowWAConfirm(null)} style={{ flex: 1, padding: 12, background: "#f1f5f9", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 600, color: "#64748b" }}>סגור</button>
              <button onClick={() => shareCancelWA(showWAConfirm)} style={{ flex: 1.4, padding: 12, background: "#25D366", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 800, color: "white" }}>📋 העתק ופתח קבוצה</button>
            </div>
          </div>
        </div>
      )}

      <div style={S.card}>
        <Label>סוג הודעה</Label>
        <select value={type} onChange={e => setType(e.target.value)} style={S.select}>
          <option value="general">💬 עדכון כללי</option>
          <option value="coach">📢 הודעת מאמן</option>
        </select>
        <Label>תוכן ההודעה</Label>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={3} placeholder="כתבי את ההודעה כאן..."
          style={{ ...S.input, resize: "none" }} />
        <Label>בתוקף עד</Label>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
          <input type="datetime-local" value={expAt} disabled={noExp} onChange={e => setExpAt(e.target.value)}
            style={{ ...S.input, marginBottom: 0, flex: "1 1 190px", opacity: noExp ? 0.45 : 1 }} />
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5, fontWeight: 700, color: "#334155", cursor: "pointer" }}>
            <input type="checkbox" checked={noExp} onChange={e => setNoExp(e.target.checked)} style={{ width: 18, height: 18 }} />
            בלי תפוגה
          </label>
        </div>
        {(NOTIF_PUSH_FOR_ALL || isOwner) && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 700, color: "#334155", margin: "2px 0 10px", cursor: "pointer" }}>
            <input type="checkbox" checked={withPush} onChange={e => setWithPush(e.target.checked)} style={{ width: 18, height: 18 }} />
            📲 לשלוח גם כהתראה לטלפון (פעם אחת){isOwner && testOnly ? " — רק לחשבון הבדיקה" : ""}
          </label>
        )}
        {isOwner && (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 700, color: "#b45309", margin: "0 0 10px", cursor: "pointer" }}>
            <input type="checkbox" checked={testOnly} onChange={e => setTestOnly(e.target.checked)} style={{ width: 18, height: 18 }} />
            🧪 הודעת ניסיון — מוצגת רק לחשבון הבדיקה
          </label>
        )}
        <button onClick={addNotif} style={{ width: "100%", padding: 12, background: pc, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 700 }}>
          📤 פרסם הודעה
        </button>
      </div>

      <h3 style={{ fontSize: 14, fontWeight: 700, color: pc, marginBottom: 10 }}>הודעות פעילות</h3>
      {notifications.length === 0 && <Empty icon="📭" text="אין הודעות עדיין" />}
      {[...notifications].reverse().map(n => (
        <NotifCard key={n.id} notif={n} defaultExp={defaultExp()} typeLabel={typeLabel} typeColor={typeColor} onToggle={() => toggleNotif(n.id)}
          onEdit={(newText, exp) => editNotif(n.id, newText, exp)}
          onDelete={() => askConfirm("למחוק הודעה זו?", () => upd.notifications(notifications.filter(x => x.id !== n.id)))}
          pc={pc} sc={sc} />
      ))}
    </div>
  );
}

function NotifCard({ notif, defaultExp, typeLabel, typeColor, onToggle, onEdit, onDelete, pc }) {
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(notif.text);
  const [editExp, setEditExp] = useState(notif.expiresAt || defaultExp || "");
  const [editNoExp, setEditNoExp] = useState(!notif.expiresAt);
  const color = typeColor[notif.type] || pc;
  const expired = notifExpired(notif);

  return (
    <div style={{ ...S.card, marginBottom: 10, borderRight: `4px solid ${color}`, opacity: notif.active && !expired ? 1 : 0.5 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color }}>{typeLabel[notif.type]}{notif.testOnly ? " · 🧪 ניסיון (רק לחשבון הבדיקה)" : ""}</div>
        <div style={{ fontSize: 11, color: "#94a3b8" }}>{new Date(notif.createdAt).toLocaleDateString("he-IL")}</div>
      </div>
      {editing ? (
        <div>
          <textarea value={editText} onChange={e => setEditText(e.target.value)} rows={2} style={{ ...S.input, resize: "none", marginBottom: 8 }} />
          <div style={{ fontSize: 12, fontWeight: 700, color: "#64748b", marginBottom: 4 }}>תאריך תפוגה</div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8, flexWrap: "wrap" }}>
            <input type="datetime-local" value={editExp} disabled={editNoExp} onChange={e => setEditExp(e.target.value)}
              style={{ ...S.input, marginBottom: 0, flex: "1 1 170px", padding: "6px 8px", opacity: editNoExp ? 0.45 : 1 }} />
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, fontWeight: 700, color: "#334155", cursor: "pointer" }}>
              <input type="checkbox" checked={editNoExp} onChange={e => setEditNoExp(e.target.checked)} style={{ width: 17, height: 17 }} />
              בלי תפוגה
            </label>
          </div>
          <div style={{ display: "flex", gap: 6, marginBottom: 0 }}>
            <button onClick={() => { onEdit(editText, editNoExp ? "" : editExp); setEditing(false); }} style={{ flex: 1, padding: 8, background: pc, color: "white", border: "none", borderRadius: 7, cursor: "pointer", fontWeight: 700, fontSize: 12 }}>שמור</button>
            <button onClick={() => setEditing(false)} style={{ flex: 1, padding: 8, background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 7, cursor: "pointer", fontSize: 12 }}>ביטול</button>
          </div>
        </div>
      ) : (
        <>
          <div style={{ fontSize: 13, color: "#1e293b", lineHeight: 1.5, marginBottom: 4 }}>{notif.text}</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: expired ? "#dc2626" : "#64748b", marginBottom: 10 }}>
            {notif.type === "cancel" && notif.expiresOn && !notif.expiresAt
              ? `📅 תאריך תפוגה: ${expiryLabel(notif.expiresOn + (notif.createdAt && new Date(notif.createdAt) >= new Date(notif.expiresOn + "T10:00") ? "T23:59" : "T10:00"))}`
              : notif.expiresAt ? `📅 תאריך תפוגה: ${expiryLabel(notif.expiresAt)}${expired ? " · פג תוקף" : ""}` : "📅 תאריך תפוגה: ללא"}
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={onToggle} style={{ padding: "5px 10px", background: notif.active ? "#fef3c7" : "#f0fdf4", color: notif.active ? "#92400e" : "#16a34a", border: "none", borderRadius: 7, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
              {notif.active ? "🔇 השהה" : "🔔 הפעל"}
            </button>
            <button onClick={() => setEditing(true)} style={{ padding: "5px 10px", background: `${pc}15`, color: pc, border: "none", borderRadius: 7, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>✏️ ערוך</button>
            <button onClick={onDelete} style={{ padding: "5px 10px", background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 7, cursor: "pointer", fontSize: 11 }}>🗑 מחק</button>
          </div>
        </>
      )}
    </div>
  );
}

// ── ADMIN POLLS ───────────────────────────────────────────────────────────────
function AdminPolls({ polls, players, playerProfiles, upd, pc, sc, askConfirm }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [showVoters, setShowVoters] = useState({}); // pollId -> bool: הצגת שמות המצביעות
  const nameOf = id => (players.find(p => String(p.id) === String(id)) || {}).name || "—";

  function setOpt(i, val) {
    setOptions(opts => opts.map((o, idx) => idx === i ? val : o));
  }
  function addOpt() { if (options.length < 4) setOptions([...options, ""]); }
  function removeOpt(i) { if (options.length > 2) setOptions(options.filter((_, idx) => idx !== i)); }

  async function createPoll() {
    const clean = options.map(o => o.trim()).filter(Boolean);
    if (!question.trim() || clean.length < 2) return;
    const poll = { id: Date.now(), question: question.trim(), options: clean, votes: {}, active: true, createdAt: new Date().toISOString() };
    await upd.pollUpsert(poll); // מסמך נפרד polls/{id} — לא דורס סקרים אחרים
    setQuestion(""); setOptions(["", ""]);
  }

  async function toggleActive(id) {
    const cur = (polls || []).find(p => p.id === id);
    await upd.pollSetActive(id, cur?.active === false ? true : false);
  }

  const sorted = [...(polls || [])].reverse();

  return (
    <div>
      {/* Create poll */}
      <div style={S.card}>
        <Label>שאלת הסקר</Label>
        <input value={question} onChange={e => setQuestion(e.target.value)} placeholder='למשל: "איפה נחגוג סוף עונה?"' style={S.input} />
        <Label>אפשרויות (2-4)</Label>
        {options.map((opt, i) => (
          <div key={i} style={{ display: "flex", gap: 6, marginBottom: 8 }}>
            <input value={opt} onChange={e => setOpt(i, e.target.value)} placeholder={`אפשרות ${i + 1}`} style={{ ...S.input, margin: 0, flex: 1 }} />
            {options.length > 2 && (
              <button onClick={() => removeOpt(i)} style={{ background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 8, padding: "0 12px", cursor: "pointer", fontSize: 16 }}>×</button>
            )}
          </div>
        ))}
        {options.length < 4 && (
          <button onClick={addOpt} style={{ background: `${pc}12`, color: pc, border: `1px dashed ${pc}55`, borderRadius: 8, padding: "8px", cursor: "pointer", fontSize: 13, fontWeight: 600, width: "100%", marginBottom: 10 }}>+ הוסף אפשרות</button>
        )}
        <button onClick={createPoll} style={{ width: "100%", padding: 12, background: pc, color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 700 }}>
          🗳️ צור סקר
        </button>
      </div>

      <h3 style={{ fontSize: 14, fontWeight: 700, color: pc, marginBottom: 10 }}>סקרים קיימים</h3>
      {sorted.length === 0 && <Empty icon="🗳️" text="עדיין לא יצרת סקרים" />}
      {sorted.map(poll => {
        const votes = poll.votes || {};
        const total = Object.keys(votes).length;
        const counts = poll.options.map((_, i) => Object.values(votes).filter(v => v === i).length);
        const maxCount = Math.max(0, ...counts);
        return (
          <div key={poll.id} style={{ ...S.card, marginBottom: 10, opacity: poll.active === false ? 0.6 : 1 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, marginBottom: 8 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: "#1e293b" }}>{poll.question}</div>
              <div style={{ fontSize: 11, color: "#94a3b8", whiteSpace: "nowrap" }}>{total} הצביעו</div>
            </div>
            {poll.options.map((opt, i) => {
              const pct = total > 0 ? Math.round((counts[i] / total) * 100) : 0;
              const isWinner = total > 0 && counts[i] === maxCount;
              const voters = Object.entries(votes).filter(([, idx]) => idx === i).map(([pid]) => nameOf(pid));
              return (
                <div key={i} style={{ marginBottom: 6 }}>
                  <div style={{ position: "relative", border: "1px solid #e2e8f0", borderRadius: 8, padding: "9px 12px", overflow: "hidden" }}>
                    <div style={{ position: "absolute", top: 0, right: 0, bottom: 0, width: `${pct}%`, background: isWinner ? `${sc}55` : "#f1f5f9", zIndex: 0 }} />
                    <div style={{ position: "relative", zIndex: 1, display: "flex", justifyContent: "space-between" }}>
                      <span style={{ fontSize: 13, fontWeight: isWinner ? 800 : 600, color: "#1e293b" }}>{isWinner && total > 0 ? "🏆 " : ""}{opt}</span>
                      <span style={{ fontSize: 12, fontWeight: 700, color: pc }}>{pct}% ({counts[i]})</span>
                    </div>
                  </div>
                  {showVoters[poll.id] && (
                    <div style={{ fontSize: 11, color: "#64748b", padding: "4px 10px 0", lineHeight: 1.6 }}>
                      {counts[i] > 0 ? `👤 ${voters.join(" · ")}` : <span style={{ color: "#cbd5e1" }}>— אין מצביעות —</span>}
                    </div>
                  )}
                </div>
              );
            })}
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              <button onClick={() => setShowVoters(s => ({ ...s, [poll.id]: !s[poll.id] }))} disabled={total === 0}
                style={{ padding: "5px 10px", background: showVoters[poll.id] ? `${pc}15` : "#f1f5f9", color: total === 0 ? "#cbd5e1" : pc, border: "none", borderRadius: 7, cursor: total === 0 ? "default" : "pointer", fontSize: 11, fontWeight: 600 }}>
                {showVoters[poll.id] ? "🙈 הסתר מצביעות" : "👁️ מי הצביעה"}
              </button>
              <button onClick={() => toggleActive(poll.id)} style={{ padding: "5px 10px", background: poll.active === false ? "#f0fdf4" : "#fef3c7", color: poll.active === false ? "#16a34a" : "#92400e", border: "none", borderRadius: 7, cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                {poll.active === false ? "🔔 הפעל" : "🔇 סגור סקר"}
              </button>
              <button onClick={() => askConfirm("למחוק סקר זה?", () => upd.pollDelete(poll.id))} style={{ padding: "5px 10px", background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 7, cursor: "pointer", fontSize: 11 }}>🗑 מחק</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── ATTENDANCE MATRIX (דסקטופ בלבד) ──────────────────────────────────────────
// שורות שחקניות מול עמודות אירועים: עונה שלמה במבט אחד. מה שהוא לא רק תצוגה —
// לחיצה על תא מתקנת סימון בארכיון (הגיעה → לא הגיעה → לא ענתה). זה מה שאי אפשר
// לעשות בטלפון, ולכן זה נמצא רק כאן.
//
// הכתיבה היא read-modify-write על מערך הארכיון כולו — כמו כל שאר הכתיבות
// לארכיון בקובץ הזה. מנהלת אחת לקבוצה, ולכן אין כאן מרוץ אמיתי; אם יום אחד
// יהיו שתי מנהלות, זה המקום להעביר לכתיבת שדה ממוקדת.
function AttendanceMatrix({ archive, players, upd, pc, sc }) {
  const [busy, setBusy] = useState(null); // "evId_pid" — התא שנכתב כרגע
  const evs = [...(archive || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const statusOf = (ev, pid) =>
    ((ev.attendanceData || []).find(a => String(a.playerId) === String(pid)) || {}).status || null;

  // סדר הרשימה כמו בכל שאר המסכים ובכוונה לא לפי אחוזים: מיון לפי אחוז הגעה
  // משנה את סדר השורות בכל תיקון, והשורה בורחת מתחת לסמן באמצע העבודה.
  // הדירוג לפי אחוזים נמצא בלשונית "סטטיסטיקה", שם הוא לא מתנגש בעריכה.
  const roster = rosterOf(players);
  const mk = makeupVisible();
  const recOf = (ev, pid) => (ev.attendanceData || []).find(a => String(a.playerId) === String(pid));
  const rows = roster.map(p => {
    const came = evs.filter(ev => cameRec(recOf(ev, p.id), mk)).length;
    return { ...p, came, pct: evs.length ? Math.round((came / evs.length) * 100) : 0 };
  });

  const colTotals = evs.map(ev => roster.filter(p => statusOf(ev, p.id) === "coming").length);
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.pct, 0) / rows.length) : 0;

  // הגיעה → לא הגיעה → לא ענתה → הגיעה. שומר את ההערה שהשחקנית כתבה, אם יש.
  async function cycle(ev, p) {
    const key = `${ev.id}_${p.id}`;
    if (busy) return;
    setBusy(key);
    try {
      const cur = (ev.attendanceData || []).find(a => String(a.playerId) === String(p.id));
      const next = cur?.status === "coming" ? "notcoming" : cur?.status === "notcoming" ? null : "coming";
      const data = (ev.attendanceData || []).filter(a => String(a.playerId) !== String(p.id));
      // אסמכתא: מה היה הסימון לפני התיקון הראשון, מי תיקן ומתי. חזרה לסימון
      // המקורי מוחקת את הרישום — אין מה לתעד כשלא השתנה כלום.
      const orig = cur?.adminEdit ? cur.adminEdit.from : (cur?.status || null);
      const { adminEdit: _old, ...rest } = cur || {};
      if (next !== orig) {
        data.push({ ...rest, playerId: p.id, status: next,
          adminEdit: { by: (auth.currentUser && auth.currentUser.email) || "מנהל/ת", at: new Date().toISOString(), from: orig, ...(_old && _old.note ? { note: _old.note } : {}), ...(_old && _old.proof ? { proof: _old.proof } : {}) } });
      } else if (next) data.push({ ...rest, playerId: p.id, status: next });
      await upd.archive(archive.map(a =>
        a.id === ev.id ? { ...a, attendanceData: data, editedAt: new Date().toISOString() } : a
      ));
    } finally { setBusy(null); }
  }

  if (evs.length === 0) return <Empty icon="▦" text="אין אירועים בארכיון — המטריצה תתמלא אחרי הארכוב הראשון" />;

  return (
    <div className="st-mx" style={{ "--st-pc": pc, "--st-sc": sc }}>
      <div className="st-mx-head">
        <h2>נוכחות העונה</h2>
        <span className="st-mx-sub">{evs.length} אירועים · {roster.length} שחקניות · לחיצה על תא משנה את הסימון</span>
      </div>
      <div className="st-mx-card">
        <div className="st-mx-wrap">
          <table className="st-mx-t">
            <thead>
              <tr>
                <th className="st-mx-corner">שחקנית</th>
                {evs.map(ev => (
                  <th key={ev.id} title={`${ev.type === "training" ? "אימון" : ev.opponent ? "משחק מול " + ev.opponent : "משחק"} · ${formatShort(ev.date)}`}>
                    <span className="st-mx-kind">{ev.type === "training" ? "🏋️" : "🏆"}</span>
                    <span className="st-mx-dt">{formatShort(ev.date)}</span>
                  </th>
                ))}
                <th className="st-mx-sum">סה״כ</th>
                <th className="st-mx-sum">%</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(p => (
                <tr key={p.id}>
                  <th className="st-mx-name">{p.name}</th>
                  {evs.map(ev => {
                    const s = statusOf(ev, p.id);
                    const key = `${ev.id}_${p.id}`;
                    return (
                      <td key={ev.id}>
                        <button
                          className={"st-mx-cell " + (s === "coming" ? "st-ok" : s === "notcoming" ? "st-no" : "st-w")}
                          style={isMakeup(recOf(ev, p.id), mk) ? { background: "#f3e8ff", color: "#7c3aed" } : undefined}
                          title={isMakeup(recOf(ev, p.id), mk) ? `השלימה ב${MAKEUP_TEAM} · ${formatShort(recOf(ev, p.id).makeup.date)} (משנים בלשונית סטטיסטיקה)` : undefined}
                          onClick={() => cycle(ev, p)}
                          disabled={busy !== null}
                          aria-label={`${p.name}, ${formatShort(ev.date)}, ${s === "coming" ? "הגיעה" : s === "notcoming" ? "לא הגיעה" : "לא ענתה"}`}
                        >{busy === key ? "…" : s === "coming" ? "✓" : isMakeup(recOf(ev, p.id), mk) ? "🔄" : s === "notcoming" ? "✗" : "–"}</button>
                      </td>
                    );
                  })}
                  <td className="st-mx-sum st-num">{p.came}</td>
                  <td className={"st-mx-sum st-num " + (p.pct >= 80 ? "st-hi" : p.pct >= 50 ? "st-mid" : "st-lo")}>{p.pct}%</td>
                </tr>
              ))}
              <tr className="st-mx-tot">
                <th className="st-mx-name">סה״כ מגיעות</th>
                {colTotals.map((n, i) => <td key={i} className="st-num">{n}</td>)}
                <td className="st-mx-sum st-num">{rows.reduce((s, r) => s + r.came, 0)}</td>
                <td className="st-mx-sum st-num">{avg}%</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="st-mx-foot">
          <span className="st-mx-lg"><i className="st-ok" />הגיעה</span>
          <span className="st-mx-lg"><i className="st-no" />לא הגיעה</span>
          <span className="st-mx-lg"><i className="st-w" />לא ענתה</span>
          <span className="st-mx-lg st-mx-end">🏋️ אימון · 🏆 משחק · תיקון כאן נשמר בארכיון ומשנה את הסטטיסטיקה</span>
        </div>
      </div>
    </div>
  );
}

// ── ARCHIVE & STATS ───────────────────────────────────────────────────────────
function ArchiveStats({ archive, players, playerProfiles, upd, askConfirm, pc, sc, notify }) {
  const isDesk = useIsDesktop();
  const [view, setView] = useState("stats"); // "stats" | "table"
  const [exporting, setExporting] = useState(false);
  // השלמה בקבוצה א׳ — ראה lib/makeup.js
  const mk = makeupVisible();
  const [mkDlg, setMkDlg] = useState(null); // { ev, p, rec }
  const [mkDate, setMkDate] = useState("");
  const [mkBusy, setMkBusy] = useState(false);
  const [mkList, setMkList] = useState(null); // השחקנית שרשימת ההחסרות שלה פתוחה
  useBack(!!mkList, () => setMkList(null));
  useBack(!!mkDlg, () => { if (!mkBusy) setMkDlg(null); });
  function openMk(ev, p, rec) { setMkList(null); setMkDlg({ ev, p, rec }); setMkDate(rec?.makeup?.date || todayStr()); }
  async function writeMk(makeup) {
    if (!mkDlg || mkBusy) return;
    const { ev, p } = mkDlg;
    setMkBusy(true);
    try {
      const data = (ev.attendanceData || []).map(a => {
        if (String(a.playerId) !== String(p.id)) return a;
        const { makeup: _m, ...rest } = a;
        return makeup ? { ...rest, makeup } : rest;
      });
      await upd.archive(archive.map(a => a.id === ev.id ? { ...a, attendanceData: data, editedAt: new Date().toISOString() } : a));
      setMkDlg(null);
      notify && notify(makeup ? "🔄 ההשלמה נשמרה" : "ההשלמה בוטלה");
    } finally { setMkBusy(false); }
  }
  function saveMk() {
    if (!mkDate) return;
    writeMk({ date: mkDate, team: MAKEUP_TEAM, by: (auth.currentUser && auth.currentUser.email) || "מנהל/ת", at: new Date().toISOString() });
  }
  function cancelMk() {
    const name = mkDlg?.p?.name || "";
    const run = () => writeMk(null);
    askConfirm ? askConfirm(`לבטל את ההשלמה של ${name}? האימון יחזור להיספר כ"לא הגיעה".`, run) : run();
  }
  // מיון הטבלה בדסקטופ. ברירת המחדל זהה לכרטיסים במובייל — אחוז הגעה יורד —
  // כך שהמעבר בין המכשירים לא מפתיע. לחיצה חוזרת על אותה כותרת הופכת כיוון.
  const [sortKey, setSortKey] = useState("pct");
  const [sortDir, setSortDir] = useState(-1);
  function setSort(k) {
    if (k === sortKey) { setSortDir(d => -d); return; }
    setSortKey(k);
    setSortDir(k === "name" ? 1 : -1); // שם עולה (א׳→ת׳), מספרים יורדים
  }
  const total = archive.length;
  const roster = rosterOf(players);
  const stats = roster.map(p => {
    const recOf = ev => ev.attendanceData?.find(a => a.playerId === p.id);
    const attended = archive.filter(ev => cameRec(recOf(ev), mk)).length;
    const made = archive.filter(ev => isMakeup(recOf(ev), mk)).length;
    return { ...p, ...(playerProfiles[p.id]||{}), attended, made, pct: total > 0 ? Math.round((attended / total) * 100) : 0 };
  }).sort((a, b) => b.pct - a.pct);
  const avg = stats.length ? Math.round(stats.reduce((s, p) => s + p.pct, 0) / stats.length) : 0;
  // שובר-שוויון קבוע לפי שם: בלעדיו שחקניות עם אותו אחוז מחליפות מקום בכל
  // רינדור, והטבלה "רועדת" בלי סיבה.
  const sortedStats = [...stats].sort((a, b) => {
    const val = p => sortKey === "name" ? p.name : sortKey === "missed" ? total - p.attended : p[sortKey];
    const av = val(a), bv = val(b);
    const cmp = typeof av === "string" ? av.localeCompare(bv, "he") : av - bv;
    return cmp !== 0 ? cmp * sortDir : String(a.name).localeCompare(String(b.name), "he");
  });

  // Column totals - how many came per event
  const colTotals = archive.map(ev =>
    ev.attendanceData?.filter(a => a.status === "coming").length || 0
  );

  // ייצוא לאקסל — שני גיליונות (נוכחות + סיכום) מעוצבים, RTL, עם נוסחאות אמיתיות. ExcelJS נטען רק בלחיצה.
  async function exportToExcel() {
    if (archive.length === 0) return;
    setExporting(true);
    try {
      const ExcelJS = await loadExcelJS();
      const evs = [...archive].sort((a, b) => a.date.localeCompare(b.date));
      const N = evs.length, P = roster.length;
      const dm = d => { const x = new Date(d + "T12:00:00"); return x.getDate() + "/" + (x.getMonth() + 1); };
      const cameSet = evs.map(e => new Set((e.attendanceData || []).filter(a => a.status === "coming").map(a => a.playerId)));
      // השלמות בקבוצה א׳ — 🔄 בתא של האימון שהחסירה, נספר בסה"כ של השחקנית (לא בסה"כ של האימון: היא לא הייתה שם)
      const mkSet = evs.map(e => new Set((e.attendanceData || []).filter(a => isMakeup(a, mk)).map(a => a.playerId)));
      const colLetter = n => { let s = ""; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

      const TH = { style: "thin", color: { argb: "FFBFBFBF" } };
      const BORDER = { top: TH, left: TH, right: TH, bottom: TH };
      const pfill = argb => ({ type: "pattern", pattern: "solid", fgColor: { argb } });
      const HEAD = { font: { name: "Arial", size: 11, bold: true, color: { argb: "FFFFFFFF" } }, fill: pfill("FF2F5496"), alignment: { horizontal: "center", vertical: "center" }, border: BORDER };
      const TYPE = { font: { name: "Arial", size: 9, bold: true, color: { argb: "FF1F4E78" } }, fill: pfill("FFDDEBF7"), alignment: { horizontal: "center", vertical: "center" }, border: BORDER };
      const NAME = { font: { name: "Arial", size: 11, bold: true }, fill: pfill("FFF2F2F2"), alignment: { horizontal: "right", vertical: "center" }, border: BORDER };
      const CHECK = { font: { name: "Arial", size: 11, bold: true, color: { argb: "FF006100" } }, fill: pfill("FFC6EFCE"), alignment: { horizontal: "center", vertical: "center" }, border: BORDER };
      const EMPTY = { font: { name: "Arial", size: 11 }, alignment: { horizontal: "center", vertical: "center" }, border: BORDER };
      const MKUP = { font: { name: "Arial", size: 11, bold: true, color: { argb: "FF6D28D9" } }, fill: pfill("FFEDE4FF"), alignment: { horizontal: "center", vertical: "center" }, border: BORDER };
      const TOTAL = { font: { name: "Arial", size: 11, bold: true }, fill: pfill("FFE2EFDA"), alignment: { horizontal: "center", vertical: "center" }, border: BORDER };
      const apply = (cell, st) => Object.assign(cell, st);

      const wb = new ExcelJS.Workbook();

      // גיליון 1 — נוכחות
      const ws = wb.addWorksheet("נוכחות", { views: [{ rightToLeft: true, state: "frozen", xSplit: 1, ySplit: 2 }] });
      const totalCol = N + 2, pctCol = N + 3;
      const r1 = ws.getRow(1); r1.height = 18;
      apply(r1.getCell(1), HEAD); r1.getCell(1).value = "סוג";
      evs.forEach((e, i) => { const c = r1.getCell(2 + i); c.value = e.type === "training" ? "אימון" : "משחק"; apply(c, TYPE); });
      const r2 = ws.getRow(2); r2.height = 19.5;
      apply(r2.getCell(1), HEAD); r2.getCell(1).value = "שחקנית \\ תאריך";
      evs.forEach((e, i) => { const c = r2.getCell(2 + i); c.value = dm(e.date); apply(c, HEAD); });
      apply(r2.getCell(totalCol), HEAD); r2.getCell(totalCol).value = 'סה"כ';
      apply(r2.getCell(pctCol), HEAD); r2.getCell(pctCol).value = "אחוז";
      roster.forEach((p, pi) => {
        const rr = 3 + pi, row = ws.getRow(rr);
        apply(row.getCell(1), NAME); row.getCell(1).value = p.name;
        evs.forEach((e, i) => { const c = row.getCell(2 + i); if (cameSet[i].has(p.id)) { c.value = "✓"; apply(c, CHECK); } else if (mkSet[i].has(p.id)) { c.value = "🔄"; apply(c, MKUP); } else apply(c, EMPTY); });
        const rng = `${colLetter(1)}${rr}:${colLetter(N)}${rr}`;
        const tc = row.getCell(totalCol); tc.value = { formula: `COUNTIF(${rng},"✓")+COUNTIF(${rng},"🔄")` }; apply(tc, TOTAL);
        const pc2 = row.getCell(pctCol); pc2.value = { formula: `${colLetter(totalCol - 1)}${rr}/${N}` }; apply(pc2, TOTAL); pc2.numFmt = "0%";
      });
      const trr = 3 + P, trow = ws.getRow(trr);
      apply(trow.getCell(1), HEAD); trow.getCell(1).value = 'סה"כ נוכחות';
      for (let i = 0; i < N; i++) { const c = trow.getCell(2 + i), cl = colLetter(1 + i); c.value = { formula: `COUNTIF(${cl}3:${cl}${2 + P},"✓")` }; apply(c, TOTAL); }
      const gc = trow.getCell(totalCol); gc.value = { formula: `SUM(${colLetter(totalCol - 1)}3:${colLetter(totalCol - 1)}${2 + P})` }; apply(gc, TOTAL);
      if (mkSet.some(x => x.size)) { const nc = ws.getRow(trr + 2).getCell(1); nc.value = "🔄 = השלימה בקבוצה א׳ (נספר בסה\"כ של השחקנית)"; nc.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF6D28D9" } }; }
      ws.getColumn(1).width = 16;
      for (let i = 0; i < N; i++) ws.getColumn(2 + i).width = 6.6;
      ws.getColumn(totalCol).width = 7; ws.getColumn(pctCol).width = 7;

      // גיליון 2 — סיכום
      const ws2 = wb.addWorksheet("סיכום", { views: [{ rightToLeft: true }] });
      const summary = roster.map(p => { let t = 0, g = 0, m = 0; evs.forEach((e, i) => { if (cameSet[i].has(p.id)) { e.type === "training" ? t++ : g++; } else if (mkSet[i].has(p.id)) { t++; m++; } }); return { name: p.name, total: t + g, training: t, game: g, made: m }; }).sort((a, b) => b.total - a.total);
      const trainCount = evs.filter(e => e.type === "training").length, gameCount = N - trainCount;
      const h = ws2.getRow(1);
      ["שחקנית", 'סה"כ מפגשים', "אחוז כללי", "מתוכם אימונים", "מתוכם משחקים", "🔄 מזה השלמות בקבוצה א׳"].forEach((t, i) => { const c = h.getCell(1 + i); c.value = t; apply(c, HEAD); });
      summary.forEach((s, i) => {
        const rr = 2 + i, row = ws2.getRow(rr);
        apply(row.getCell(1), NAME); row.getCell(1).value = s.name;
        const b = row.getCell(2); b.value = s.total; apply(b, TOTAL);
        const c = row.getCell(3); c.value = { formula: `B${rr}/${N}` }; apply(c, TOTAL); c.numFmt = "0%";
        const d = row.getCell(4); d.value = s.training; apply(d, TOTAL);
        const e = row.getCell(5); e.value = s.game; apply(e, TOTAL);
        const m = row.getCell(6); m.value = s.made || ""; apply(m, s.made ? MKUP : TOTAL);
      });
      const fc = ws2.getRow(2 + summary.length + 1).getCell(1);
      fc.value = `סה"כ מפגשים: ${N}  |  אימונים: ${trainCount}  |  משחקים: ${gameCount}`;
      fc.font = { name: "Arial", size: 11, bold: true };
      ws2.getColumn(1).width = 14; ws2.getColumn(2).width = 12; ws2.getColumn(3).width = 12; ws2.getColumn(4).width = 16; ws2.getColumn(5).width = 16; ws2.getColumn(6).width = 22;

      const buf = await wb.xlsx.writeBuffer();
      const blob = new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `נוכחות_שחקניות_${todayStr()}.xlsx`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error("Excel export error:", e);
      notify("שגיאה בייצוא הקובץ. נסה שוב.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div>
      {/* Summary cards */}
      <div style={{ display: "flex", gap: 10, marginBottom: 14 }}>
        <div style={{ flex: 1, ...S.card, textAlign: "center", margin: 0 }}>
          <div style={{ fontSize: 30, fontWeight: 800, color: pc }}>{total}</div>
          <div style={{ fontSize: 11, color: "#94a3b8" }}>אירועים</div>
        </div>
        <div style={{ flex: 1, ...S.card, textAlign: "center", margin: 0 }}>
          <div style={{ fontSize: 30, fontWeight: 800, color: "#22c55e" }}>{avg}%</div>
          <div style={{ fontSize: 11, color: "#94a3b8" }}>הגעה ממוצעת</div>
        </div>
      </div>

      {/* Export to Excel */}
      <button onClick={exportToExcel} disabled={exporting || archive.length === 0}
        style={{ width: "100%", padding: "11px", marginBottom: 12, background: archive.length === 0 ? "#cbd5e1" : "#16a34a", color: "white", border: "none", borderRadius: 10, cursor: (exporting || archive.length === 0) ? "default" : "pointer", fontWeight: 700, fontSize: 13 }}>
        {exporting ? "מייצא..." : "📥 ייצוא לאקסל"}
      </button>

      {/* View toggle */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button onClick={() => setView("stats")}
          style={{ flex: 1, padding: "9px", background: view === "stats" ? pc : "white", color: view === "stats" ? "white" : pc, border: `2px solid ${pc}`, borderRadius: 10, cursor: "pointer", fontWeight: 700, fontSize: 13 }}>
          📊 דירוג שחקניות
        </button>
        <button onClick={() => setView("table")}
          style={{ flex: 1, padding: "9px", background: view === "table" ? pc : "white", color: view === "table" ? "white" : pc, border: `2px solid ${pc}`, borderRadius: 10, cursor: "pointer", fontWeight: 700, fontSize: 13 }}>
          📅 טבלת נוכחות
        </button>
      </div>


      {/* Stats view */}
      {/* בדסקטופ: טבלה ממוינת. הכרטיסים במובייל נותנים שורה אחת לכל שחקנית,
          כלומר להשוות שתיים אומר לגלול ביניהן. טבלה מציגה את כולן במבט אחד,
          ולחיצה על כותרת עמודה משנה את סדר ההשוואה. */}
      {view === "stats" && isDesk && (
        <div className="st-stt-card">
          <table className="st-stt">
            <thead>
              <tr>
                <th className="st-stt-rank">#</th>
                {[["name", "שחקנית"], ["pct", "אחוז הגעה"], ["attended", "הגיעה"], ["missed", "החמיצה"]].map(([k, label]) => (
                  <th key={k} className={sortKey === k ? "st-on" : ""}>
                    <button onClick={() => setSort(k)}>{label}{sortKey === k ? (sortDir === 1 ? " ↑" : " ↓") : ""}</button>
                  </th>
                ))}
                <th className="st-stt-bar">התפלגות</th>
              </tr>
            </thead>
            <tbody>
              {sortedStats.map((p, i) => (
                <tr key={p.id}>
                  <td className="st-stt-rank">{i + 1}</td>
                  <td className="st-stt-name">
                    {p.photo ? <img src={p.photo} alt="" /> : <span className="st-stt-av">{String(p.name).slice(0, 2)}</span>}
                    {p.name}
                  </td>
                  <td className={"st-num st-stt-pct " + (p.pct >= 80 ? "st-hi" : p.pct >= 50 ? "st-mid" : "st-lo")}>{p.pct}%</td>
                  <td className="st-num">{p.attended}</td>
                  <td className="st-num">{total - p.attended}</td>
                  <td className="st-stt-bar">
                    <span className="st-stt-track"><i style={{ width: p.pct + "%", background: p.pct >= 80 ? "#16a34a" : p.pct >= 50 ? sc : "#ef4444" }} /></span>
                  </td>
                </tr>
              ))}
              <tr className="st-stt-tot">
                <td className="st-stt-rank" />
                <td className="st-stt-name">ממוצע הקבוצה</td>
                <td className="st-num">{avg}%</td>
                <td className="st-num">{stats.reduce((s, p) => s + p.attended, 0)}</td>
                <td className="st-num">{stats.length * total - stats.reduce((s, p) => s + p.attended, 0)}</td>
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {view === "stats" && !isDesk && (
        <div>
          {stats.map((p, i) => (
            <div key={p.id} style={{ ...S.card, display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
              <div style={{ width: 26, height: 26, borderRadius: "50%", background: i < 3 ? sc : "#f1f5f9", color: i < 3 ? pc : "#64748b", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 12, flexShrink: 0 }}>{i + 1}</div>
              {p.photo ? <img src={p.photo} style={{ width: 36, height: 36, borderRadius: "50%", objectFit: "cover" }} />
                : <div style={{ width: 36, height: 36, borderRadius: "50%", background: pc, color: sc, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 700 }}>{p.name[0]}</div>}
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{p.name}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 3 }}>
                  <div style={{ flex: 1, height: 7, background: "#e2e8f0", borderRadius: 4 }}>
                    <div style={{ width: `${p.pct}%`, height: "100%", background: p.pct >= 80 ? "#22c55e" : p.pct >= 50 ? sc : "#ef4444", borderRadius: 4 }} />
                  </div>
                  <span style={{ fontSize: 13, fontWeight: 800, color: pc, minWidth: 38 }}>{p.pct}%</span>
                </div>
                <div style={{ fontSize: 11, color: "#94a3b8" }}>{p.attended} מתוך {total} אירועים</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Table view */}
      {view === "table" && mk && archive.length > 0 && (
        <div style={{ background: "#f3e8ff", color: "#6d28d9", borderRadius: 12, padding: "8px 12px", fontSize: 12, fontWeight: 700, marginBottom: 10 }}>
          🔄 השלמה ב{MAKEUP_TEAM}: לחיצה על שם שחקנית מראה את כל האימונים שהחסירה, או לחיצה על ❌ בטבלה.
        </div>
      )}
      {mkList && (() => {
        const p = mkList;
        const missed = archive
          .filter(ev => ev.type === "training" && ev.attendanceData?.find(a => a.playerId === p.id)?.status === "notcoming")
          .sort((a, b) => String(b.date).localeCompare(String(a.date)));
        return (
          <div onClick={() => setMkList(null)} role="dialog" aria-label="אימונים שהחסירה"
            style={{ position: "fixed", inset: 0, zIndex: 850, background: "rgba(8,10,30,0.55)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={e => e.stopPropagation()} dir="rtl"
              style={{ background: "white", width: "100%", maxWidth: 460, maxHeight: "80vh", overflowY: "auto", borderRadius: "20px 20px 0 0", padding: "18px 16px calc(18px + env(safe-area-inset-bottom, 0px))", boxShadow: "0 -8px 30px rgba(0,0,0,0.2)" }}>
              <div style={{ fontSize: 17, fontWeight: 800, color: "#1e293b", marginBottom: 4 }}>האימונים ש{p.name} החסירה</div>
              <div style={{ fontSize: 13, color: "#64748b", marginBottom: 12 }}>
                {missed.length ? `לחיצה על אימון = השלמה ב${MAKEUP_TEAM}` : "לא החסירה אף אימון 🎉"}
              </div>
              {missed.map(ev => {
                const rec = ev.attendanceData.find(a => a.playerId === p.id);
                const made = !!rec.makeup;
                return (
                  <button key={ev.id} onClick={() => openMk(ev, p, rec)}
                    style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "12px", marginBottom: 6, borderRadius: 12, border: "1.5px solid " + (made ? "#c4b5fd" : "#fecaca"), background: made ? "#f3e8ff" : "#fef2f2", fontSize: 14, fontWeight: 700, color: "#1e293b", cursor: "pointer", fontFamily: "inherit", textAlign: "right" }}>
                    <span>🏋️ {formatDate(ev.date)}</span>
                    <span style={{ color: made ? "#7c3aed" : "#ef4444", fontSize: 13 }}>{made ? `🔄 השלימה ${formatShort(rec.makeup.date)}` : "❌ לא הגיעה"}</span>
                  </button>
                );
              })}
              <button onClick={() => setMkList(null)}
                style={{ width: "100%", marginTop: 6, padding: 11, background: "#f1f5f9", color: "#475569", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>סגור</button>
            </div>
          </div>
        );
      })()}
      {mkDlg && (() => {
        const has = !!mkDlg.rec?.makeup;
        return (
          <div onClick={() => !mkBusy && setMkDlg(null)} role="dialog" aria-label="השלמת אימון"
            style={{ position: "fixed", inset: 0, zIndex: 850, background: "rgba(8,10,30,0.55)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
            <div onClick={e => e.stopPropagation()} dir="rtl"
              style={{ background: "white", width: "100%", maxWidth: 460, borderRadius: "20px 20px 0 0", padding: "18px 16px calc(18px + env(safe-area-inset-bottom, 0px))", boxShadow: "0 -8px 30px rgba(0,0,0,0.2)" }}>
              <div style={{ fontSize: 17, fontWeight: 800, color: "#1e293b", marginBottom: 4 }}>
                🔄 {has ? `${mkDlg.p.name} השלימה ב${mkDlg.rec.makeup.team || MAKEUP_TEAM}` : `השלמה ב${MAKEUP_TEAM}`}
              </div>
              <div style={{ fontSize: 14, color: "#64748b", marginBottom: 14 }}>
                {has
                  ? `את האימון של ${formatShort(mkDlg.ev.date)}, ב-${formatShort(mkDlg.rec.makeup.date)}.`
                  : `${mkDlg.p.name} לא הגיעה לאימון ${formatShort(mkDlg.ev.date)}. השלימה ב${MAKEUP_TEAM}?`}
              </div>
              <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#475569", marginBottom: 6 }}>מתי התאמנה ב{MAKEUP_TEAM}</label>
              <input type="date" value={mkDate} onChange={e => setMkDate(e.target.value)}
                style={{ width: "100%", padding: "11px 12px", fontSize: 16, border: "1.5px solid #e2e8f0", borderRadius: 12, marginBottom: 14, fontFamily: "inherit" }} />
              <button onClick={saveMk} disabled={mkBusy || !mkDate}
                style={{ width: "100%", padding: 13, background: "#7c3aed", color: "white", border: "none", borderRadius: 12, fontSize: 15, fontWeight: 800, cursor: "pointer", opacity: mkBusy ? 0.6 : 1 }}>
                {mkBusy ? "שומר…" : has ? "🔄 עדכן תאריך" : "🔄 שמור השלמה"}
              </button>
              <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                {has && <button onClick={cancelMk} disabled={mkBusy}
                  style={{ flex: 1, padding: 11, background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 800, cursor: "pointer" }}>בטל השלמה</button>}
                <button onClick={() => setMkDlg(null)} disabled={mkBusy}
                  style={{ flex: 1, padding: 11, background: "#f1f5f9", color: "#475569", border: "none", borderRadius: 12, fontSize: 14, fontWeight: 700, cursor: "pointer" }}>סגור</button>
              </div>
            </div>
          </div>
        );
      })()}
      {view === "table" && (
        archive.length === 0
          ? <Empty icon="📁" text="אין אירועים בארכיון עדיין" />
          : (
            <div style={{ background: "white", borderRadius: 16, overflow: "hidden", boxShadow: "0 4px 16px rgba(26,35,126,0.12)", border: `2px solid ${pc}20` }}>
              {/* data-noswipe: בלעדיו החלקה הצידה על הטבלה מעבירה לשונית במקום לגלול (אפי, 13.12.26) */}
              <div data-noswipe style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
                <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 12, direction: "rtl" }}>
                  <thead>
                    {/* Header row - dates */}
                    <tr>
                      <th style={{ padding: "10px 12px", background: pc, color: "white", textAlign: "right", whiteSpace: "nowrap", position: "sticky", right: 0, zIndex: 2, fontSize: 13, fontWeight: 800, minWidth: 80 }}>
                        שחקנית
                      </th>
                      {archive.map(ev => (
                        <th key={ev.id} style={{ padding: "8px 6px", background: pc, color: sc, textAlign: "center", whiteSpace: "nowrap", minWidth: 52, fontWeight: 700 }}>
                          <div style={{ fontSize: 14 }}>{ev.type === "training" ? "🏋️" : "🏆"}</div>
                          <div style={{ fontSize: 10, color: "white", marginTop: 2 }}>{formatShort(ev.date)}</div>
                        </th>
                      ))}
                      <th style={{ padding: "8px 10px", background: pc, color: sc, textAlign: "center", whiteSpace: "nowrap", fontWeight: 800, fontSize: 13 }}>
                        סה״כ
                      </th>
                      <th style={{ padding: "8px 10px", background: pc, color: sc, textAlign: "center", whiteSpace: "nowrap", fontWeight: 800, fontSize: 13 }}>
                        %
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Player rows - sorted by attendance */}
                    {stats.map((p, ri) => (
                      <tr key={p.id} style={{ background: ri % 2 === 0 ? "white" : "#f8fafc" }}>
                        <td onClick={mk ? () => setMkList(p) : undefined}
                          style={{ padding: "9px 12px", fontWeight: 700, whiteSpace: "nowrap", position: "sticky", right: 0, background: ri % 2 === 0 ? "white" : "#f8fafc", borderLeft: `2px solid ${pc}20`, fontSize: 13, color: mk ? "#6d28d9" : "#1e293b", cursor: mk ? "pointer" : "default", textDecoration: mk ? "underline dotted" : "none" }}>
                          {p.name}
                        </td>
                        {archive.map(ev => {
                          const rec = ev.attendanceData?.find(a => a.playerId === p.id);
                          const came = rec?.status === "coming";
                          const made = isMakeup(rec, mk);
                          const notCame = rec?.status === "notcoming" && !made;
                          const tap = mk && ev.type === "training" && rec?.status === "notcoming";
                          return (
                            <td key={ev.id} onClick={tap ? () => openMk(ev, p, rec) : undefined}
                              title={made ? `השלימה ב${rec.makeup.team || MAKEUP_TEAM} · ${formatShort(rec.makeup.date)}` : undefined}
                              style={{ textAlign: "center", padding: "7px 4px", cursor: tap ? "pointer" : "default", background: came ? "#f0fdf4" : made ? "#f3e8ff" : notCame ? "#fef2f2" : "transparent" }}>
                              <span style={{ fontSize: 15 }}>{came ? "✅" : made ? "🔄" : notCame ? "❌" : <span style={{ color: "#cbd5e1", fontSize: 16 }}>—</span>}</span>
                              {rec?.adminEdit && <span title="תוקן על ידי המנהלת" style={{ fontSize: 9, marginRight: 1, verticalAlign: "top" }}>✏️</span>}
                            </td>
                          );
                        })}
                        {/* Row totals */}
                        <td style={{ textAlign: "center", fontWeight: 800, color: pc, background: `${pc}08`, padding: "7px 8px", fontSize: 13 }}>
                          {p.attended}
                          {p.made > 0 && <div style={{ fontSize: 10, color: "#7c3aed", fontWeight: 800, whiteSpace: "nowrap" }}>🔄 {p.made}</div>}
                        </td>
                        <td style={{ textAlign: "center", fontWeight: 800, padding: "7px 8px", fontSize: 13, color: p.pct >= 80 ? "#22c55e" : p.pct >= 50 ? "#f59e0b" : "#ef4444", background: p.pct >= 80 ? "#f0fdf4" : p.pct >= 50 ? "#fffbeb" : "#fef2f2" }}>
                          {p.pct}%
                        </td>
                      </tr>
                    ))}
                    {/* Column totals row */}
                    <tr style={{ background: `${pc}10`, borderTop: `2px solid ${pc}30` }}>
                      <td style={{ padding: "9px 12px", fontWeight: 800, position: "sticky", right: 0, background: `${pc}10`, color: pc, fontSize: 12, borderLeft: `2px solid ${pc}20` }}>
                        סה״כ מגיעות
                      </td>
                      {colTotals.map((n, i) => (
                        <td key={i} style={{ textAlign: "center", fontWeight: 800, color: pc, padding: "7px 4px", fontSize: 13 }}>
                          {n}
                        </td>
                      ))}
                      <td style={{ textAlign: "center", fontWeight: 800, color: pc, background: `${pc}15`, padding: "7px 8px", fontSize: 13 }}>
                        {stats.reduce((s, p) => s + p.attended, 0)}
                      </td>
                      <td style={{ textAlign: "center", fontWeight: 800, color: "#22c55e", background: "#f0fdf4", padding: "7px 8px", fontSize: 13 }}>
                        {avg}%
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )
      )}

      {/* יומן התיקונים — בשתי התצוגות, מתחת לדירוג ומתחת לטבלה */}
      <AttendanceEditLog archive={archive} players={players} upd={upd} askConfirm={askConfirm} notify={notify} pc={pc} />
    </div>
  );
}

// ── יומן תיקוני נוכחות ───────────────────────────────────────────────────────
// כל סימון שהמנהלת שינתה — בחלון הארכוב או במטריצה אחריו — נשמר על הרשומה
// עצמה (adminEdit: מה היה קודם, מי, מתי). כאן הוא מוצג, כדי שתהיה אסמכתא
// כששחקנית שואלת למה נרשם לה אחרת ממה שסימנה.
function AttendanceEditLog({ archive, players, upd, askConfirm, notify, pc }) {
  const [editKey, setEditKey] = useState(null);  // השורה שההערה שלה בעריכה
  const [draft, setDraft] = useState("");
  const [busyKey, setBusyKey] = useState(null);
  // כתיבה של שדות לתוך adminEdit של רשומה אחת בארכיון
  async function patchEdit(r, fields) {
    await upd.archive(archive.map(a => a.id !== r.ev.id ? a : {
      ...a,
      attendanceData: (a.attendanceData || []).map(x =>
        String(x.playerId) === String(r.pid) && x.adminEdit ? { ...x, adminEdit: { ...x.adminEdit, ...fields } } : x),
    }));
  }
  async function saveNote(r) {
    setBusyKey(r.key);
    try { await patchEdit(r, { note: draft.trim().slice(0, 300) }); setEditKey(null); }
    catch { notify && notify("השמירה נכשלה, נסי שוב."); }
    setBusyKey(null);
  }
  async function attach(r, file) {
    if (!file) return;
    if (!String(file.type || "").startsWith("image/")) { notify && notify("אפשר לצרף רק תמונה (למשל צילום מסך)."); return; }
    setBusyKey(r.key);
    try {
      const img = await compressImage(file);
      const path = `teams/${CURRENT_TEAM}/gallery/proof_${r.ev.id}_${r.pid}_${Date.now()}.jpg`;
      const sref = ref(storage, path);
      await uploadBytes(sref, img);
      const url = await getDownloadURL(sref);
      // אסמכתא קודמת מוחלפת — מוחקים את הקובץ הישן כדי שלא יישאר יתום
      if (r.proof && r.proof.path) { try { await deleteObject(ref(storage, r.proof.path)); } catch {} }
      await patchEdit(r, { proof: { url, path } });
    } catch (e) { console.error("proof upload:", e); notify && notify("צירוף התמונה נכשל, נסי שוב."); }
    setBusyKey(null);
  }
  async function removeProof(r) {
    setBusyKey(r.key);
    try {
      if (r.proof && r.proof.path) { try { await deleteObject(ref(storage, r.proof.path)); } catch {} }
      await patchEdit(r, { proof: null });
    } catch { notify && notify("המחיקה נכשלה, נסי שוב."); }
    setBusyKey(null);
  }
  const word = (st) => st === "coming" ? "הגיעה" : st === "notcoming" ? "לא הגיעה" : "לא סימנה";
  const said = (st) => st === "coming" ? "אישרה הגעה" : st === "notcoming" ? "סימנה שלא תגיע" : "לא סימנה";
  const rows = [];
  for (const ev of archive || []) {
    for (const a of ev.attendanceData || []) {
      if (!a.adminEdit) continue;
      const p = (players || []).find(x => String(x.id) === String(a.playerId));
      rows.push({ key: ev.id + "_" + a.playerId, pid: a.playerId, note: a.adminEdit.note || "", proof: a.adminEdit.proof || null, name: p ? p.name : "שחקנית שהוסרה", ev, from: a.adminEdit.from || null, to: a.status || null, at: a.adminEdit.at });
    }
  }
  if (!rows.length) return null;
  rows.sort((x, y) => String(y.at || "").localeCompare(String(x.at || "")));
  const when = (iso) => {
    const d = new Date(iso);
    if (isNaN(d)) return "";
    return d.toLocaleDateString("he-IL", { day: "numeric", month: "numeric" }) + " · " + d.toLocaleTimeString("he-IL", { hour: "2-digit", minute: "2-digit" });
  };
  return (
    <div style={{ ...S.card, marginTop: 12 }}>
      <div style={{ fontWeight: 800, color: "#1e293b", fontSize: 14, marginBottom: 2 }}>✏️ תיקוני נוכחות ({rows.length})</div>
      <div style={{ fontSize: 12, color: "#64748b", marginBottom: 8 }}>סימונים שהמנהלת שינתה, עם מה שהיה רשום קודם. לכל תיקון אפשר להוסיף הערה ולצרף תמונה (למשל צילום מסך של ההודעה).</div>
      {rows.map(r => (
        <div key={r.key} style={{ borderTop: "1px solid #f1f5f9", padding: "8px 0" }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, color: "#1e293b" }}>
            {r.name} <span style={{ fontWeight: 600, color: "#64748b" }}>· {r.ev.type === "training" ? "אימון" : "משחק"} {formatShort(r.ev.date)}</span>
          </div>
          <div style={{ fontSize: 12.5, color: "#374151", marginTop: 2 }}>
            {said(r.from)} ← <b style={{ color: r.to === "coming" ? "#16a34a" : r.to === "notcoming" ? "#dc2626" : "#64748b" }}>נרשם: {word(r.to)}</b>
          </div>
          <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 2 }}>תוקן {when(r.at)}</div>

          {editKey === r.key ? (
            <div style={{ marginTop: 6 }}>
              <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={2} maxLength={300} autoFocus
                placeholder="למשל: הודיעה בווטסאפ בבוקר שלא תגיע"
                style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px", borderRadius: 9, border: "1px solid #cbd5e1", fontSize: 13, fontFamily: "inherit", resize: "vertical" }} />
              <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                <button onClick={() => saveNote(r)} disabled={busyKey === r.key}
                  style={{ padding: "7px 16px", background: pc, color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12.5, fontWeight: 800 }}>שמירה</button>
                <button onClick={() => setEditKey(null)}
                  style={{ padding: "7px 14px", background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 8, cursor: "pointer", fontSize: 12.5 }}>ביטול</button>
              </div>
            </div>
          ) : (
            <>
              {r.note && <div style={{ fontSize: 12.5, color: "#1e293b", background: "#f8fafc", borderRadius: 8, padding: "6px 9px", marginTop: 6, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>📝 {r.note}</div>}
              {r.proof && r.proof.url && (
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 6 }}>
                  <a href={r.proof.url} target="_blank" rel="noopener">
                    <img src={r.proof.url} alt="אסמכתא" style={{ width: 64, height: 64, objectFit: "cover", borderRadius: 8, border: "1px solid #e2e8f0", display: "block" }} />
                  </a>
                  <button onClick={() => askConfirm("למחוק את התמונה שצורפה לתיקון?", () => removeProof(r))} disabled={busyKey === r.key}
                    style={{ background: "#fef2f2", color: "#ef4444", border: "none", borderRadius: 7, padding: "5px 10px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>🗑️ הסרה</button>
                </div>
              )}
              <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                <button onClick={() => { setDraft(r.note); setEditKey(r.key); }}
                  style={{ background: "#f1f5f9", color: "#334155", border: "none", borderRadius: 7, padding: "5px 10px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
                  {r.note ? "✏️ עריכת הערה" : "📝 הוספת הערה"}
                </button>
                <label style={{ background: "#f1f5f9", color: "#334155", borderRadius: 7, padding: "5px 10px", cursor: busyKey === r.key ? "default" : "pointer", fontSize: 12, fontWeight: 700, opacity: busyKey === r.key ? 0.6 : 1 }}>
                  {busyKey === r.key ? "שומר…" : r.proof ? "📎 החלפת תמונה" : "📎 צירוף תמונה"}
                  <input type="file" accept="image/*" disabled={busyKey === r.key} style={{ display: "none" }}
                    onChange={e => { const fl = e.target.files && e.target.files[0]; e.target.value = ""; attach(r, fl); }} />
                </label>
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}

// ── ADMIN SETTINGS ────────────────────────────────────────────────────────────
function AdminSettings({ settings, upd, pc, sc, notify }) {
  const [s, setS] = useState({ ...settings });
  const [linkCopied, setLinkCopied] = useState(false);
  const [editInvite, setEditInvite] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  const teamLink = `${window.location.origin}/?team=${CURRENT_TEAM}`;
  function copyTeamLink() {
    try { navigator.clipboard.writeText(teamLink); setLinkCopied(true); setTimeout(() => setLinkCopied(false), 2000); } catch {}
  }
  function shareTeamLink() {
    const msg = buildInvite(s.inviteMessage, s.teamName, teamLink);
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, "_blank");
  }

  // Sync if settings change from outside
  useEffect(() => { setS({ ...settings }); }, [settings.primaryColor, settings.secondaryColor]);

  async function handleChange(field, value) {
    const updated = { ...s, [field]: value };
    setS(updated);
    await upd.settings(updated);
  }
  return (
    <div>
      {/* 📖 המדריך למנהלת — מסך מלא + הורדת PDF למסירה */}
      {showGuide && <AdminGuide pc={pc} sc={sc} onClose={() => setShowGuide(false)} />}
      <div style={{ ...S.card, display: "flex", alignItems: "center", gap: 12 }}>
        <span style={{ fontSize: 26, flexShrink: 0 }}>📖</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: "#1e293b" }}>המדריך למנהלת</div>
          <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>כל הפונקציות, מסך-מסך + שאלות נפוצות</div>
        </div>
        <button onClick={() => setShowGuide(true)} style={{ flexShrink: 0, padding: "9px 14px", borderRadius: 10, border: "none", cursor: "pointer", fontSize: 13, fontWeight: 800, background: pc, color: "white" }}>פתחי</button>
        <a href="/admin-guide.pdf" target="_blank" rel="noopener noreferrer" style={{ flexShrink: 0, padding: "9px 12px", borderRadius: 10, fontSize: 13, fontWeight: 800, background: "#f1f5f9", color: "#475569", textDecoration: "none" }}>PDF ⬇</a>
      </div>

      {/* 🔔 תזכורות למנהלת: סיכום הגעה בבוקר כל אירוע */}
      <ReminderCard role="admin" playerId={null} pc={pc} notify={notify} />

      {/* ⏰ שליטה בתזכורות האוטומטיות של הקבוצה (ברירת מחדל: פעיל, 19:00 ערב-לפני, 10:00 בוקר-האירוע) */}
      <div style={S.card}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          <span style={{ fontSize: 20 }}>⏰</span>
          <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14, flex: 1 }}>תזכורות אוטומטיות לקבוצה</span>
          <button onClick={() => handleChange("remindersEnabled", s.remindersEnabled === false ? true : false)}
            style={{ border: "none", borderRadius: 20, padding: "6px 14px", cursor: "pointer", fontSize: 12.5, fontWeight: 800,
              background: s.remindersEnabled === false ? "#f1f5f9" : "#dcfce7", color: s.remindersEnabled === false ? "#64748b" : "#16a34a" }}>
            {s.remindersEnabled === false ? "🔕 כבוי" : "🔔 פעיל"}
          </button>
        </div>
        <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 12px", lineHeight: 1.5 }}>
          תזכורת נשלחת רק למי שהפעילה התראות וטרם אישרה הגעה. את מקבלת סיכום הגעה בתזכורת הבוקר.
        </p>
        {s.remindersEnabled !== false && (
          <div style={{ display: "flex", gap: 12 }}>
            <div style={{ flex: 1 }}>
              <Label>ערב לפני האירוע</Label>
              <select value={Number.isFinite(Number(s.reminderEveningHour)) ? Number(s.reminderEveningHour) : 19}
                onChange={e => handleChange("reminderEveningHour", Number(e.target.value))} style={{ ...S.select, marginBottom: 0 }}>
                {[16, 17, 18, 19, 20, 21, 22].map(h => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
              </select>
            </div>
            <div style={{ flex: 1 }}>
              <Label>בבוקר האירוע</Label>
              <select value={Number.isFinite(Number(s.reminderMorningHour)) ? Number(s.reminderMorningHour) : 10}
                onChange={e => handleChange("reminderMorningHour", Number(e.target.value))} style={{ ...S.select, marginBottom: 0 }}>
                {[6, 7, 8, 9, 10, 11, 12, 13, 14].map(h => <option key={h} value={h}>{String(h).padStart(2, "0")}:00</option>)}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* 📣 התראות בזמן אמת על פעילות שחקניות — נשלחות רק למכשירים של המנהלת.
          מופרד מהתזכורות האוטומטיות: אלה יוצאות לשחקניות, אלה מגיעות אלייך. */}
      <div style={S.card}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
          <span style={{ fontSize: 20 }}>📣</span>
          <span style={{ fontWeight: 800, color: "#1e293b", fontSize: 14, flex: 1 }}>התראות אלייך על פעילות</span>
        </div>
        <p style={{ fontSize: 12, color: "#64748b", margin: "0 0 12px", lineHeight: 1.5 }}>
          מגיעות רק למכשירים שלך, ורק אם הפעלת התראות למעלה. שימי לב שאלה ההתראות התכופות ביותר — קבוצה של 13 שחקניות יכולה לייצר עשרות ביום.
        </p>
        {[
          { field: "pingLogins", icon: "👤", label: "כשמישהי נכנסת לאפליקציה", hint: "כניסה חוזרת של אותה שחקנית בתוך 3 דקות לא נספרת פעמיים" },
          { field: "pingRsvp", icon: "✅", label: "כשמישהי מאשרת או דוחה הגעה", hint: "כולל ספירה מעודכנת: כמה מגיעות, כמה לא, כמה טרם ענו" },
        ].map(row => (
          <div key={row.field} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderTop: "1px solid #f1f5f9" }}>
            <span style={{ fontSize: 17, flexShrink: 0 }}>{row.icon}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: "#1e293b" }}>{row.label}</div>
              <div style={{ fontSize: 11.5, color: "#94a3b8", marginTop: 1, lineHeight: 1.4 }}>{row.hint}</div>
            </div>
            <button onClick={() => handleChange(row.field, s[row.field] === false)}
              style={{ flexShrink: 0, border: "none", borderRadius: 20, padding: "6px 14px", cursor: "pointer", fontSize: 12.5, fontWeight: 800,
                background: s[row.field] === false ? "#f1f5f9" : "#dcfce7", color: s[row.field] === false ? "#64748b" : "#16a34a" }}>
              {s[row.field] === false ? "🔕 כבוי" : "🔔 פעיל"}
            </button>
          </div>
        ))}
      </div>

      <div style={{ ...S.card, border: `2px solid ${pc}`, background: `${pc}08` }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
          <span style={{ fontSize: 20 }}>🔗</span>
          <span style={{ fontWeight: 800, color: pc, fontSize: 15 }}>הקישור של הקבוצה שלך</span>
        </div>
        <p style={{ fontSize: 12.5, color: "#64748b", margin: "0 0 10px", lineHeight: 1.5 }}>
          שלחי את הקישור הזה לשחקניות. הן ייכנסו, יבחרו את שמן ויקבעו סיסמה. כדאי לשמור אותו במסך הבית של הטלפון.
        </p>
        <div style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", marginBottom: 10, fontSize: 12.5, color: pc, fontWeight: 700, wordBreak: "break-all", textAlign: "center" }}>{teamLink}</div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={copyTeamLink} style={{ flex: 1, background: "#e2e8f0", color: "#1e293b", border: "none", borderRadius: 10, padding: "11px", cursor: "pointer", fontSize: 14, fontWeight: 700 }}>{linkCopied ? "✓ הועתק" : "📋 העתקי קישור"}</button>
          <button onClick={shareTeamLink} style={{ flex: 1, background: "#25D366", color: "white", border: "none", borderRadius: 10, padding: "11px", cursor: "pointer", fontSize: 14, fontWeight: 700 }}>📱 וואטסאפ</button>
        </div>

        {/* נוסח ההזמנה — ניתן לעריכה. שמור בתוך כרטיס הקישור כי זו אותה פעולה:
            מה נשלח לשחקנית כשלוחצים על "וואטסאפ" ממש למעלה. */}
        <button onClick={() => setEditInvite(v => !v)}
          style={{ marginTop: 10, background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: 12.5, fontWeight: 700, color: pc, textDecoration: "underline", textUnderlineOffset: 3 }}>
          {editInvite ? "סגירת עריכת הנוסח" : "✏️ עריכת נוסח ההזמנה"}
        </button>
        {editInvite && (
          <div style={{ marginTop: 10 }}>
            <textarea
              value={s.inviteMessage ?? DEFAULT_INVITE}
              onChange={e => handleChange("inviteMessage", e.target.value)}
              rows={5}
              style={{ ...S.input, marginBottom: 6, fontSize: 14, lineHeight: 1.6, resize: "vertical" }} />
            <p style={{ fontSize: 11.5, color: "#94a3b8", margin: "0 0 8px", lineHeight: 1.6 }}>
              <code>{"{קבוצה}"}</code> יוחלף בשם הקבוצה, <code>{"{קישור}"}</code> בקישור ההצטרפות.
              אם תמחקי את <code>{"{קישור}"}</code> — הקישור יתווסף בסוף בכל מקרה.
            </p>
            <div style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 10, padding: "10px 12px", marginBottom: 8 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: "#94a3b8", marginBottom: 4 }}>כך זה ייראה</div>
              <div style={{ fontSize: 13, color: "#334155", whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.6 }}>
                {buildInvite(s.inviteMessage, s.teamName, teamLink)}
              </div>
            </div>
            <button onClick={() => handleChange("inviteMessage", DEFAULT_INVITE)}
              style={{ background: "#f1f5f9", color: "#64748b", border: "none", borderRadius: 8, padding: "7px 12px", cursor: "pointer", fontSize: 12, fontWeight: 700 }}>
              ↺ החזרת נוסח ברירת המחדל
            </button>
          </div>
        )}
      </div>
      <div style={S.card}>
        <Label>שם הקבוצה</Label>
        <input value={s.teamName} onChange={e => handleChange("teamName", e.target.value)} style={S.input} />
        <Label>טקסט כפתור ברוכות הבאות (הכפתור הצהוב)</Label>
        <input value={s.welcomeText || "ברוכות הבאות לקבוצת הכדורשת שלנו!"} onChange={e => handleChange("welcomeText", e.target.value)} placeholder="ברוכות הבאות לקבוצת הכדורשת שלנו!" style={S.input} />
        <Label>מיקום ברירת מחדל — אימון</Label>
        <input value={s.defaultTrainingLocation} onChange={e => handleChange("defaultTrainingLocation", e.target.value)} style={S.input} />
        <Label>מיקום ברירת מחדל — משחק</Label>
        <input value={s.defaultGameLocation} onChange={e => handleChange("defaultGameLocation", e.target.value)} style={S.input} />
        <Label>קישור קבוצת וואטסאפ (לשליחת הודעות ביטול)</Label>
        <input value={s.whatsappGroup || ""} onChange={e => handleChange("whatsappGroup", e.target.value)} placeholder="https://chat.whatsapp.com/..." style={S.input} />
        <p style={{ fontSize: 11, color: "#94a3b8", margin: "-4px 0 10px" }}>כשתשלחי הודעת "ביטול", הטקסט יועתק ותיפתח הקבוצה — הדביקי ושלחי.</p>
        <div style={{ display: "flex", gap: 12, marginBottom: 6 }}>
          <div style={{ flex: 1 }}>
            <Label>צבע ראשי</Label>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="color" value={s.primaryColor} onChange={e => handleChange("primaryColor", e.target.value)} style={{ width: 42, height: 36, border: "none", borderRadius: 8, cursor: "pointer", padding: 2 }} />
              <input value={s.primaryColor} onChange={e => handleChange("primaryColor", e.target.value)} style={{ ...S.input, margin: 0, flex: 1, fontSize: 12 }} />
            </div>
          </div>
          <div style={{ flex: 1 }}>
            <Label>צבע משני</Label>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="color" value={s.secondaryColor} onChange={e => handleChange("secondaryColor", e.target.value)} style={{ width: 42, height: 36, border: "none", borderRadius: 8, cursor: "pointer", padding: 2 }} />
              <input value={s.secondaryColor} onChange={e => handleChange("secondaryColor", e.target.value)} style={{ ...S.input, margin: 0, flex: 1, fontSize: 12 }} />
            </div>
          </div>
        </div>

        {/* Color presets */}
        <Label>צבעים מהירים</Label>
        <div style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
          {[
            { label: "🔵 ברירת מחדל", primary: "#1a237e", secondary: "#f5c842" },
            { label: "🟢 ירוק", primary: "#1b5e20", secondary: "#ffeb3b" },
            { label: "🔴 אדום", primary: "#b71c1c", secondary: "#ffd54f" },
            { label: "🟣 סגול", primary: "#4a148c", secondary: "#f5c842" },
            { label: "⚫ שחור", primary: "#212121", secondary: "#f5c842" },
          ].map(preset => (
            <button key={preset.label} onClick={() => { handleChange("primaryColor", preset.primary); handleChange("secondaryColor", preset.secondary); setS(prev => ({ ...prev, primaryColor: preset.primary, secondaryColor: preset.secondary })); }}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 12px", borderRadius: 20, border: `2px solid ${s.primaryColor === preset.primary ? preset.primary : "#e2e8f0"}`, background: s.primaryColor === preset.primary ? `${preset.primary}15` : "white", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
              <div style={{ display: "flex", gap: 3 }}>
                <div style={{ width: 14, height: 14, borderRadius: "50%", background: preset.primary }} />
                <div style={{ width: 14, height: 14, borderRadius: "50%", background: preset.secondary }} />
              </div>
              {preset.label}
            </button>
          ))}
        </div>
        <Label>מסך פתיחה להתקנה</Label>
        <button onClick={async () => {
          const newVer = (s.installVersion || 1) + 1;
          await handleChange("installVersion", newVer);
          await save(KEYS.installVersion, newVer);
        }} style={{ width: "100%", padding: "11px", background: "#1a237e", color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 700, fontSize: 13, marginBottom: 10 }}>
          📲 הצג מסך התקנה לכולם מחדש
        </button>
        <button onClick={() => { localStorage.removeItem("whatsNewSeenVer"); notify("מסך 'מה חדש' יוצג לך שוב בכניסה הבאה. לכל שחקנית הוא יוצג פעם אחת אוטומטית כשמשתחררת גרסה חדשה."); }}
          style={{ width: "100%", padding: "11px", background: "#7c3aed", color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontWeight: 700, fontSize: 13, marginBottom: 10 }}>
          ✨ הצג שוב את מסך "מה חדש"
        </button>
        <div style={{ background: "#f0fdf4", borderRadius: 10, padding: "10px 14px", fontSize: 13, color: "#16a34a", fontWeight: 600 }}>✅ הגדרות נשמרות אוטומטית</div>
      </div>
    </div>
  );
}
export { AdminPanel };

// ── שידור חי (אפי, 21.12.26) — בכרטיס המשחק בלשונית "האירוע הקרוב" ─────────
// ראה lib/live.js. בטסט: רק אפי רואה את זה, ואין התראה לקבוצה.
function LiveAdmin({ ev, events, upd, askConfirm, notify, pc }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const now = useNow();
  const l = ev.live || null;
  const active = liveActive(ev, now);
  const setLive = async (live) => {
    setBusy(true);
    try { await upd.events(events.map(e => String(e.id) === String(ev.id) ? (live ? { ...e, live } : (({ live: _x, ...rest }) => rest)(e)) : e)); }
    catch (err) { console.error("live save:", err); notify("השמירה נכשלה. נסו שוב."); }
    setBusy(false);
  };
  const box = { background: "white", border: "1px solid #fecaca", borderRadius: 14, padding: 12, marginBottom: 12 };
  const btn = (bg, fg) => ({ width: "100%", padding: 11, background: bg, color: fg, border: "none", borderRadius: 10, cursor: busy ? "default" : "pointer", fontSize: 14, fontWeight: 800, fontFamily: "inherit", marginTop: 8, opacity: busy ? 0.6 : 1 });
  if (!l) {
    const ok = !!ytId(url);
    return (
      <div style={box}>
        <div style={{ fontWeight: 800, color: "#b91c1c", fontSize: 14 }}>🔴 שידור חי <span style={{ fontSize: 11, fontWeight: 700, color: "#7c3aed" }}>· טסט</span></div>
        <input value={url} onChange={e => setUrl(e.target.value)} dir="ltr" inputMode="url" placeholder="https://youtube.com/live/…"
          style={{ width: "100%", boxSizing: "border-box", marginTop: 8, padding: "10px 11px", borderRadius: 10, border: `1.5px solid ${url && !ok ? "#ef4444" : "#cbd5e1"}`, fontSize: 14, fontFamily: "inherit", textAlign: "left" }} />
        <div style={{ fontSize: 12, color: url && !ok ? "#dc2626" : "#64748b", marginTop: 5, lineHeight: 1.5 }}>
          {url && !ok ? "זה לא נראה כמו קישור של יוטיוב." : "מדביקים את הקישור מכפתור השיתוף ביוטיוב. לבדוק שהשידור \"לא רשום\"."}
        </div>
        <button disabled={!ok || busy} onClick={() => setLive({ url: url.trim(), startedAt: new Date().toISOString(), by: auth.currentUser?.email || "" }).then(() => setUrl(""))}
          style={{ ...btn(ok ? "#dc2626" : "#e2e8f0", ok ? "white" : "#94a3b8"), cursor: ok && !busy ? "pointer" : "default" }}>התחלת שידור</button>
        <div style={{ fontSize: 11.5, color: "#7c3aed", marginTop: 5 }}>בטסט: בלי התראה לקבוצה. רואים את זה רק אתה וחשבון הטסט.</div>
      </div>
    );
  }
  if (active) return (
    <div style={{ ...box, background: "#fef2f2" }}>
      <div style={{ fontWeight: 800, color: "#b91c1c", fontSize: 14 }}>🔴 משדרים עכשיו</div>
      <a href={l.url} target="_blank" rel="noopener noreferrer" dir="ltr" style={{ display: "block", fontSize: 12.5, color: "#1d4ed8", marginTop: 4, overflowWrap: "anywhere", textAlign: "left" }}>{l.url}</a>
      <button disabled={busy} onClick={() => askConfirm("לסיים את השידור? הפס האדום ייעלם אצל כולן.", () => setLive({ ...l, endedAt: new Date().toISOString() }))} style={btn("#1e293b", "white")}>סיום שידור</button>
    </div>
  );
  // השידור הסתיים — התזכורת ל"לא רשום" מוצגת למעלה (LiveUnlistedReminders)
  return (
    <div style={box}>
      <div style={{ fontWeight: 800, color: "#475569", fontSize: 14 }}>{l.unlistedOk ? "✅ השידור הסתיים · ההקלטה בארכיון" : "השידור הסתיים"}</div>
      <button disabled={busy} onClick={() => askConfirm("להסיר את קישור השידור מהמשחק? גם ההקלטה לא תופיע בארכיון.", () => setLive(null))}
        style={{ ...btn("transparent", "#94a3b8"), fontSize: 12.5, fontWeight: 700, textDecoration: "underline", padding: 4 }}>הסרת הקישור</button>
    </div>
  );
}

// תזכורת: יוטיוב שומר את ההקלטה כ"פרטית". עד שמסמנים ✓ היא לא מוצגת בארכיון.
function LiveUnlistedReminders({ events, archive, upd, notify }) {
  const now = useNow();
  if (!liveAdminVisible()) return null;
  const seen = new Set();
  const list = [...(events || []), ...(archive || [])].filter(e => e && !seen.has(String(e.id)) && seen.add(String(e.id)) && needsUnlisted(e, now));
  if (!list.length) return null;
  const mark = async (ev) => {
    const fix = (arr) => arr.map(e => String(e.id) === String(ev.id) ? { ...e, live: { ...e.live, unlistedOk: true } } : e);
    try {
      if ((events || []).some(e => String(e.id) === String(ev.id))) await upd.events(fix(events));
      if ((archive || []).some(e => String(e.id) === String(ev.id))) await upd.archive(fix(archive));
    } catch (err) { console.error("live unlisted:", err); notify("השמירה נכשלה. נסו שוב."); }
  };
  return list.map(ev => (
    <div key={ev.id} style={{ background: "#fff7e6", border: "1px solid #fcd34d", borderRadius: 14, padding: 12, marginBottom: 12 }}>
      <div style={{ fontWeight: 800, color: "#78350f", fontSize: 14 }}>🎬 עוד צעד אחד כדי שההקלטה תעבוד{ev.opponent ? ` · מול ${String(ev.opponent).replace(/\s*\([^)]*\)/g, "").trim()}` : ""}</div>
      <div style={{ fontSize: 12.5, color: "#78350f", marginTop: 4, lineHeight: 1.55 }}>
        יוטיוב שמר את ההקלטה כ"פרטית", ולכן השחקניות יראו "סרטון פרטי".<br />
        ב-YouTube Studio: התוכן ← שידורים חיים ← ההקלטה ← חשיפה: <b>לא רשום</b>.
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 9 }}>
        <a href="https://studio.youtube.com/" target="_blank" rel="noopener noreferrer"
          style={{ flex: 1, textAlign: "center", padding: 10, background: "#1a237e", color: "white", borderRadius: 10, fontSize: 13.5, fontWeight: 800, textDecoration: "none" }}>פתיחת YouTube Studio ↗</a>
        <button onClick={() => mark(ev)}
          style={{ flex: 1, padding: 10, background: "white", color: "#166534", border: "1.5px solid #86efac", borderRadius: 10, fontSize: 13.5, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>✓ שיניתי ל"לא רשום"</button>
      </div>
      <div style={{ fontSize: 11.5, color: "#a16207", marginTop: 6 }}>עד שמסמנים ✓, ההקלטה לא מוצגת בארכיון.</div>
    </div>
  ));
}
