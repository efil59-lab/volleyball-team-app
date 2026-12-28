import { useState, useRef, useEffect } from "react";
import { updatePassword } from "firebase/auth";
import { auth } from "../firebase";
import { S } from "../styles/S";
import { getNextEvent, formatDate, formatShort, todayStr, monthDay, isBirthdayToday, eventPhase, eventStateLabel, attendanceWords, showGhosts, rosterOf, rememberOnly, greeting, notifExpired } from "../lib/utils";
import useNow from "../lib/useNow";
import { CURRENT_TEAM, bindPlayerMembership, notifyPlayerJoinedRemote, notifyPlayerActivityRemote } from "../lib/db";
import { playerEmail, emailAuth } from "../lib/auth";
import { uploadProfilePhoto } from "../lib/images";
import { NotifTicker, PurchaseBanner, Label, NOTIF_LOUD_FOR_ALL } from "../components/shared";
import { useIsDesktop } from "../site/Site";
import HomeSite from "../site/HomeSite";
import HolidayBanner from "../components/HolidayBanner";
import ThemeToggle from "../components/ThemeToggle";
import AppPromo from "../components/AppPromo";
import NextGameStrip, { nextGameOf, withoutLeagueLink } from "../components/NextGameStrip";
import { HALLS_FOR_ALL } from "../lib/halls";
import { liveViewVisible, liveActive } from "../lib/live";
import { LiveBanner, LiveSheet } from "../components/LiveStream";
import WhoLine from "../components/WhoLine";
import Icon from "../site/icons";
import { phoneNew } from "../lib/phoneNew";
import BirthdayInput from "../components/BirthdayInput";
import { TournamentCard, TournamentOurGames, tournamentFillsEmpty } from "../components/Tournament";
import { activeTournament, canSeeTournament, tournamentPhase } from "../lib/tournament";

// ── HOME SCREEN ───────────────────────────────────────────────────────────────
function HomeScreen({ players, events, archive, attendance, settings, notifications, playerProfiles, tournaments, upd, pc, sc, notify, onSelectPlayer, onAdmin, onHelp, onAbout, onSuperAdmin, onPurchase }) {
  const isDesktop = useIsDesktop();
  const lpRef = useRef();
  const gridRef = useRef();
  const [forceRoster, setForceRoster] = useState(false);
  // הערה לאישור ההגעה ישירות מכרטיס מסך הבית. עד היום היא הייתה רק במסך
  // האישי, ומי שמסמנת רק מכאן — רוב הבנות — לא נתקלה בה מעולם.
  const [noteOpen, setNoteOpen] = useState(false);
  const [liveOpen, setLiveOpen] = useState(null); // { ev, rec } — שידור חי (טסט, 21.12.26)
  const [noteInput, setNoteInput] = useState("");
  // שעון מתקתק — בלעדיו התווית לא תתחלף למי שהאפליקציה פתוחה בשעת האימון
  const now = useNow();
  // testOnly — הודעת ניסיון של אפי, רק לחשבון הבדיקה (29.11.26)
  const activeNotifs = notifications.filter(n => n.active && !n.testOnly && !notifExpired(n));
  const testNotifs = notifications.filter(n => n.active && n.testOnly && !notifExpired(n));
  const nextEvent = getNextEvent(events || []);
  const evPhase = eventPhase(nextEvent, now);
  const evState = eventStateLabel(nextEvent, evPhase);
  const tour = activeTournament(now);
  const tourState = tour ? (tournaments || {})[tour.id] || {} : null;
  // לחיצה על הכרטיס פותחת את המסך האישי ישר על לשונית הטורניר
  // כל עוד יש אימון/משחק עתידי לפני הטורניר — פס דק, כדי לא לדחוף אותו.
  // בלי אירוע קרוב, או בימי הטורניר עצמם, הכרטיס גדל לפי התאריך.
  const tourSize = tour && nextEvent && tournamentPhase(tour, now) === "before" ? "slim" : "auto";
  const openTour = (p) => { try { sessionStorage.setItem("openTab", "tournament"); } catch {} onSelectPlayer(p); };
  // שחקנית שהמכשיר "זוכר" — אם קיימת, מציגים דשבורד אישי (מצב א'); אחרת רשימת בחירה (מצב ב')
  // rememberPlayer נשמר רק לאחר כניסה מוצלחת — עדות מספקת בלי לדרוש setupDone שאולי טרם נטען.
  const me = !forceRoster ? players.find(p => localStorage.getItem("rememberPlayer_" + p.id) === "1") : null;
  // התראת "נכנסה לאפליקציה" למנהלת — גם מכאן, כי מ-9.12.26 רוב הכניסות נוחתות במסך הזה
  // ולא במסך האישי. רק עם חיבור מייל (כמו כל כתיבה של שחקנית); חלון הצינון בשרת מונע
  // התראה כפולה כשהיא ממשיכה מכאן למסך האישי.
  const meId = me ? me.id : null;
  const nu = phoneNew(me); // העיצוב החדש לטלפון, בטסט
  useEffect(() => {
    if (!meId || !auth.currentUser || auth.currentUser.isAnonymous) return;
    notifyPlayerActivityRemote(CURRENT_TEAM, meId, "login");
  }, [meId]);

  // כותרת דקה משותפת לשני המצבים (כולל לחיצה ארוכה על הלוגו → סופר-אדמין)
  const header = (
    <div style={{ background: pc, padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, borderRadius: "0 0 20px 20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0, flex: 1 }}>
        <span
          onPointerDown={() => { lpRef.current = setTimeout(() => { onSuperAdmin && onSuperAdmin(); }, 1000); }}
          onPointerUp={() => clearTimeout(lpRef.current)}
          onPointerLeave={() => clearTimeout(lpRef.current)}
          onContextMenu={(e) => e.preventDefault()}
          style={{ fontSize: 28, userSelect: "none", WebkitUserSelect: "none", flexShrink: 0 }}>🏐</span>
        <span style={{ color: "white", fontSize: 15, fontWeight: 800, lineHeight: 1.25, minWidth: 0, overflowWrap: "break-word" }}>{settings.teamName}</span>
      </div>
      <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
        <ThemeToggle />
        <button onClick={onAbout} style={{ flexShrink: 0, background: "rgba(255,255,255,0.15)", border: "1px solid rgba(255,255,255,0.3)", color: "white", borderRadius: 10, padding: "6px 12px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
          <span style={{ color: sc, fontWeight: 800 }}>ℹ</span> אודות
        </button>
      </div>
    </div>
  );

  // "כניסת מנהל" ירד מהמסך שהבנות רואות (28.9.26). מנהלת-שחקנית נכנסת מהמסך
  // האישי שלה (כפתור "פאנל ניהול"); מנהל עם Google — בקישור ישיר עם ?admin=1.
  const showAdminEntry = new URLSearchParams(window.location.search).has("admin");
  const adminLink = (
    <div style={{ padding: nu && me ? "8px 0 128px" : "8px 0 24px" }}>
      {/* באנר "רוצה אפליקציה כזו?" — המנהלת יכולה להשתיק אותו בהגדרות (hidePromoBanner) */}
      {!settings.hidePromoBanner && <div style={{ padding: "0 0 14px" }}><PurchaseBanner pc={pc} sc={sc} onClick={onPurchase} /></div>}
      {showAdminEntry && (
      <div style={{ textAlign: "center" }}>
        <button onClick={onAdmin} style={{ background: "transparent", border: "none", color: "#94a3b8", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>🔐 כניסת מנהל</button>
      </div>
      )}
    </div>
  );

  // חלון ההנעה להפעלת התראות הוסר (6.9.26). הוא קפץ פעם ביום עד ההפעלה,
  // וזו הטרדה שלא הזיזה את המספר: 7 מתוך 13 נשארו בלי התראות גם אחריו.
  // במקומו — מייל אישי לכל שחקנית שמפנה אותה לעריכת הפרופיל, ושם ההסבר
  // המלא לפי סוג המכשיר וכפתור הבדיקה.

  // אישור הגעה מדלת הכניסה — משותף לשני המצבים ולשתי הפריסות.
  // מוגדר כאן ולא בתוך if(me) כי גם שכבת הדסקטופ צריכה אותו.
  async function rsvpFor(player, status) {
    const authed = auth.currentUser && !auth.currentUser.isAnonymous;
    if (!authed || !nextEvent || !player) { onSelectPlayer(player); return; }
    const key = `${nextEvent.id}_${player.id}`;
    const cur = attendance[key] || {};
    if (cur.status === status) return;
    await upd.attendance({ ...attendance, [key]: { ...cur, status, note: cur.note || "", time: new Date().toISOString() } });
    // התראה למנהלת — כמו באישור מהמסך האישי (ראה quickRSVP)
    notifyPlayerActivityRemote(CURRENT_TEAM, player.id, "rsvp", { eventId: nextEvent.id, status });
  }

  // שמירת הערה — כמו rsvpFor, מוגדרת כאן כדי שגם שכבת הדסקטופ תשתמש בה
  async function saveNoteFor(player, text) {
    if (!nextEvent || !player) return;
    const key = `${nextEvent.id}_${player.id}`;
    const cur = attendance[key] || {};
    await upd.attendance({ ...attendance, [key]: { ...cur, note: text } });
  }

  // הפס הצהוב של המשחק הבא — אותו רכיב בטלפון ובמחשב (אפי, 21.11.26)
  const gameStrip = (m) => m ? (
    <NextGameStrip desk={isDesktop} phone={phoneNew(m)} events={events} archive={archive} current={nextEvent}
      halls={HALLS_FOR_ALL || !!m.ghost} live={liveViewVisible(m)}
      statusOf={(ev) => (attendance[`${ev.id}_${m.id}`] || {}).status || null}
      whoFor={(ev) => ({ coming: rosterOf(players).filter(p => (attendance[`${ev.id}_${p.id}`] || {}).status === "coming").map(p => p.name), notcoming: rosterOf(players).filter(p => (attendance[`${ev.id}_${p.id}`] || {}).status === "notcoming").map(p => p.name) })}
      onRsvp={!m.viewer ? async (ev, status) => {
        // אישור מוקדם מהפס — לכולן מגרסה 22 (אפי, 21.11.26)
        const authed = auth.currentUser && !auth.currentUser.isAnonymous;
        if (!authed) { onSelectPlayer(m); return; }
        const key = `${ev.id}_${m.id}`;
        const cur = attendance[key] || {};
        if (cur.status === status) return;
        await upd.attendance({ ...attendance, [key]: { ...cur, status, note: cur.note || "", time: new Date().toISOString() } });
        notifyPlayerActivityRemote(CURRENT_TEAM, m.id, "rsvp", { eventId: ev.id, status });
      } : undefined} />
  ) : null;

  // ── שכבת הדסקטופ ────────────────────────────────────────────────────────
  // כל מה שמתחת ל-1100×600 ממשיך בדיוק כפי שהיה — הפריסה הניידת לא נגעה בה.
  if (isDesktop) {
    const bdayOthers = rosterOf(players).filter(p => (!me || p.id !== me.id) && isBirthdayToday((playerProfiles[p.id] || {}).birthday));
    const lp = {
      onPointerDown: () => { lpRef.current = setTimeout(() => { onSuperAdmin && onSuperAdmin(); }, 1000); },
      onPointerUp: () => clearTimeout(lpRef.current),
      onPointerLeave: () => clearTimeout(lpRef.current),
      onContextMenu: (e) => e.preventDefault(),
    };
    return (
      <div className="app-shell st-app" style={{ minHeight: "100vh" }}>
        <div className="app-main">
          <HomeSite
            me={me} players={players} playerProfiles={playerProfiles} attendance={attendance}
            settings={settings} nextEvent={nextEvent}
            myStatus={me && nextEvent ? (attendance[`${nextEvent.id}_${me.id}`] || {}).status : null}
            activeNotifs={me && nextGameOf(events, nextEvent) ? withoutLeagueLink(activeNotifs) : activeNotifs} bdayOthers={bdayOthers}
            nextGameStrip={gameStrip(me)}
            onRSVP={(s) => rsvpFor(me, s)}
            onNote={me ? (t) => saveNoteFor(me, t) : null}
            myNote={me && nextEvent ? (attendance[`${nextEvent.id}_${me.id}`] || {}).note || "" : ""}
            onSelectPlayer={onSelectPlayer}
            onOpenMine={() => onSelectPlayer(me)}
            onOpenTab={(t) => { try { sessionStorage.setItem("openTab", t); } catch {} onSelectPlayer(me); }}
            onSwitchUser={() => setForceRoster(true)}
            onAdmin={showAdminEntry ? onAdmin : null} onAbout={onAbout} onPurchase={onPurchase} pc={pc} sc={sc}
            superAdminHandlers={lp}
            tourCard={me && tour && canSeeTournament(tourState, me) ? <TournamentCard t={tour} state={tourState} now={now} size={tourSize} onOpen={() => openTour(me)} /> : null}
          />
        </div>
      </div>
    );
  }

  // ── מצב א': דשבורד אישי (מכשיר זכור) ──
  if (me) {
    const myStatus = nextEvent ? (attendance[`${nextEvent.id}_${me.id}`] || {}).status : null;
    const bdayOthers = rosterOf(players).filter(p => p.id !== me.id && isBirthdayToday((playerProfiles[p.id] || {}).birthday));
    // אישור הגעה בלחיצה אחת מהמסך הראשי. דורש חיבור אמיתי (מייל) — אחרת עוברים דרך
    // מסך הסיסמה כרגיל (onSelectPlayer), כדי לא להיחסם בכללי ה-Firestore.
    async function quickRSVP(status) {
      const authed = auth.currentUser && !auth.currentUser.isAnonymous;
      if (!authed || !nextEvent) { onSelectPlayer(me); return; }
      const key = `${nextEvent.id}_${me.id}`;
      const cur = attendance[key] || {};
      if (cur.status === status) return; // כבר מסומן — אין מה לכתוב
      await upd.attendance({ ...attendance, [key]: { ...cur, status, note: cur.note || "", time: new Date().toISOString() } });
      // התראה למנהלת — כמו באישור מהמסך האישי. בלי זה אישור מהכרטיס הזה היה
      // שקט, והמנהלת קיבלה רק את "נכנסה לאפליקציה" (דווח 3.10.26). אחרי
      // הכתיבה ולא ב-await: הספירה בגוף ההתראה צריכה לכלול את האישור הזה.
      notifyPlayerActivityRemote(CURRENT_TEAM, me.id, "rsvp", { eventId: nextEvent.id, status });
      setNoteInput(cur.note || "");
      setNoteOpen(true);
    }
    const liveEv = liveViewVisible(me) ? events.find(e => e.type === "game" && liveActive(e, now)) : null;
    const myNote = nextEvent ? (attendance[`${nextEvent.id}_${me.id}`] || {}).note || "" : "";
    async function saveQuickNote() {
      const key = `${nextEvent.id}_${me.id}`;
      const cur = attendance[key] || {};
      await upd.attendance({ ...attendance, [key]: { ...cur, note: noteInput.trim() } });
      setNoteOpen(false);
    }
    return (
      <div style={{ minHeight: "100vh", background: "#f1f5f9", overflowX: "hidden", display: "flex", flexDirection: "column" }}>
        {header}

        <div style={{ padding: "14px 16px 0", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <span style={{ fontSize: 18, fontWeight: 800, color: "#1e293b", minWidth: 0, overflowWrap: "break-word" }}>{greeting()}, {me.name} 👋</span>
          <button onClick={() => setForceRoster(true)} style={{ flexShrink: 0, background: "transparent", border: "none", color: "#64748b", cursor: "pointer", fontSize: 12, textDecoration: "underline" }}>לא את? החליפי</button>
        </div>

        {(() => {
          // הפס הצהוב מחליף את הודעת לוח הליגה
          const base = me.ghost ? [...activeNotifs, ...testNotifs] : activeNotifs;
          const shown = nextGameOf(events, nextEvent) ? withoutLeagueLink(base) : base;
          return shown.length > 0 && <div style={{ padding: "10px 16px 0" }}><NotifTicker notifs={shown} pc={pc} sc={sc} loud={NOTIF_LOUD_FOR_ALL || !!me.ghost} /></div>;
        })()}

        <div style={{ padding: "12px 16px 0" }}>
          {/* ברכת החג בראש המסך, מעל כרטיס האימון (בקשת אפי 3.10.26) */}
          <HolidayBanner slim={bdayOthers.length > 0} />
          {liveEv && <LiveBanner ev={liveEv} onOpen={() => setLiveOpen({ ev: liveEv })} />}
          {/* המשחק הבא — תזכורת מעל כרטיס האירוע (לכולן מ-21.11.26) */}
          {gameStrip(me)}
          {nextEvent ? (
            <div style={{ background: pc, borderRadius: 18, padding: 16, marginBottom: 12, boxShadow: `0 6px 20px ${pc}40` }}>
              <button onClick={() => onSelectPlayer(me)} style={{ display: "block", width: "100%", textAlign: "right", background: "transparent", border: "none", padding: 0, cursor: "pointer" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                  <span style={{ background: "rgba(255,255,255,0.16)", color: "white", borderRadius: 20, padding: "4px 11px", fontSize: 13, fontWeight: 700 }}>{nextEvent.type === "training" ? (nu ? "אימון" : "🏋️ אימון") : nextEvent.opponent ? `${nu ? "" : "🏆 "}משחק מול ${String(nextEvent.opponent).replace(/\s*\([^)]*\)/g, "").trim() || nextEvent.opponent}` : nu ? "משחק" : "🏆 משחק"}</span>
                  <span style={{ background: evPhase === "live" ? "#22c55e" : evPhase === "done" ? "rgba(255,255,255,0.18)" : sc, color: evPhase === "before" ? pc : "white", borderRadius: 20, padding: "5px 12px", fontSize: 13, fontWeight: 800, transition: "background 0.35s" }}>{evState.pillShort}</span>
                </div>
                <div style={{ color: "white", fontSize: 18, fontWeight: 800, marginBottom: 4, lineHeight: 1.3 }}>{formatDate(nextEvent.date)} · {nextEvent.time}</div>
                <div style={{ color: "rgba(255,255,255,0.9)", fontSize: 14, marginBottom: 12 }}>{nu ? <span className="ph-ic"><Icon name="pin" size={17} /></span> : "📍 "}{nextEvent.location}</div>
              </button>
              {/* אחרי שהאירוע התחיל אין יותר אישור הגעה — רק מה שקורה עכשיו */}
              {evPhase !== "before" ? (
              <div style={{ background: "rgba(255,255,255,0.1)", borderRadius: 12, padding: 12, textAlign: "center", color: "rgba(255,255,255,0.9)", fontSize: 14, fontWeight: 700 }}>{evState.line}</div>
              ) : (<>
              {/* אישור הגעה בלחיצה אחת — נשמר מיד; הכפתור הפעיל מסומן במילוי מלא */}
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => quickRSVP("coming")}
                  style={{ flex: 1, padding: "13px 6px", borderRadius: 12, border: "none", cursor: "pointer", fontSize: 15, fontWeight: 800,
                    background: myStatus === "coming" ? "#22c55e" : "rgba(255,255,255,0.94)", color: myStatus === "coming" ? "white" : "#16a34a",
                    boxShadow: myStatus === "coming" ? "0 0 0 3px rgba(255,255,255,0.6)" : "none", transition: "all 0.15s" }}>
                  {myStatus === "coming" ? "✓ מגיעה" : nu ? "מגיעה" : "✅ מגיעה"}
                </button>
                <button onClick={() => quickRSVP("notcoming")}
                  style={{ flex: 1, padding: "13px 6px", borderRadius: 12, border: "none", cursor: "pointer", fontSize: 15, fontWeight: 800,
                    background: myStatus === "notcoming" ? "#ef4444" : "rgba(255,255,255,0.94)", color: myStatus === "notcoming" ? "white" : "#dc2626",
                    boxShadow: myStatus === "notcoming" ? "0 0 0 3px rgba(255,255,255,0.6)" : "none", transition: "all 0.15s" }}>
                  {myStatus === "notcoming" ? "✗ לא מגיעה" : nu ? "לא מגיעה" : "❌ לא מגיעה"}
                </button>
              </div>
              {myStatus && (noteOpen ? (
                <div style={{ marginTop: 10 }}>
                  {nu && <div style={{ color: "white", fontSize: 13.5, fontWeight: 700, marginBottom: 7 }}>✓ התשובה נשמרה. רוצה להוסיף הערה?</div>}
                  <input value={noteInput} onChange={e => setNoteInput(e.target.value)} autoFocus
                    placeholder={nu ? "למשל: מאחרת ב-15 דק'" : "הערה (אופציונלי) — למשל: מאחרת ב-15 דק'"}
                    style={{ width: "100%", boxSizing: "border-box", padding: "11px 12px", borderRadius: 10, border: "none", fontSize: 14, fontFamily: "inherit" }} />
                  <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                    <button onClick={saveQuickNote}
                      style={{ flex: 1, padding: 10, background: sc, color: pc, border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 800 }}>{nu ? "שמירת ההערה" : "שמור"}</button>
                    <button onClick={() => setNoteOpen(false)}
                      style={{ flex: 1, padding: 10, background: "rgba(255,255,255,0.15)", color: "white", border: "none", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 600 }}>{nu ? "בלי הערה" : "דלג"}</button>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: "center", marginTop: 10 }}>
                  {myNote && <div style={{ color: "rgba(255,255,255,0.85)", fontSize: 12.5, fontStyle: "italic", marginBottom: 3 }}>"{myNote}"</div>}
                  <button onClick={() => { setNoteInput(myNote); setNoteOpen(true); }}
                    style={{ background: "transparent", border: "none", color: "rgba(255,255,255,0.85)", fontSize: 12.5, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}>
                    {nu ? (myNote ? "עריכת הערה" : "התשובה נשמרה · הוספת הערה") : myNote ? "✏️ עריכת הערה" : "✏️ הוספת הערה"}
                  </button>
                </div>
              ))}
              </>)}
              {nu && <WhoLine roster={rosterOf(players)} attendance={attendance} eventId={nextEvent.id} profiles={playerProfiles} meId={me.id} words={attendanceWords(evPhase === "before" ? "before" : "done")} />}
              {liveEv && String(liveEv.id) === String(nextEvent.id) && (
                <button onClick={() => setLiveOpen({ ev: liveEv })}
                  style={{ width: "100%", marginTop: 10, padding: 12, background: "#dc2626", color: "white", border: "none", borderRadius: 12, cursor: "pointer", fontSize: 15, fontWeight: 800, fontFamily: "inherit" }}>🔴 צפייה בשידור החי</button>
              )}
              {/* היה כאן קישור "מי עוד מגיעה?" — כפול לכרטיס "המסך האישי שלי"
                  שמופיע ממש מתחת, ולראש הכרטיס שהוא ממילא לחיץ. */}
            </div>
          ) : null}
          {tour && canSeeTournament(tourState, me) && <TournamentCard t={tour} state={tourState} now={now} size={tourSize} onOpen={() => openTour(me)} />}
          {/* בתקופת הטורניר "אין אירועים קרובים" מטעה — מציגים את המשחקים שלנו */}
          {!nextEvent && (tour && canSeeTournament(tourState, me) && tournamentFillsEmpty(tour, now)
            ? <TournamentOurGames t={tour} state={tourState} now={now} onOpen={() => openTour(me)} />
            : <div style={{ background: "white", borderRadius: 16, padding: 22, textAlign: "center", color: "#94a3b8", fontSize: 14, fontWeight: 600 }}>😴 אין אירועים קרובים כרגע</div>
          )}
        </div>

        {bdayOthers.length > 0 && (
          <div style={{ padding: "12px 16px 0" }}>
            <button onClick={() => onSelectPlayer(me)} style={{ width: "100%", textAlign: "right", background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 12, padding: "11px 14px", cursor: "pointer", display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: 22, flexShrink: 0 }}>🎂</span>
              <span style={{ fontSize: 13, color: "#92400e", fontWeight: 700 }}>היום יום ההולדת של {bdayOthers.map(p => p.name).join(", ")} — שלחי ברכה!</span>
            </button>
          </div>
        )}

        <div style={{ padding: "12px 16px 0" }}>
          <button onClick={() => onSelectPlayer(me)} style={{ width: "100%", display: "flex", alignItems: "center", gap: 12, background: "white", border: `2px solid ${pc}20`, borderRadius: 14, padding: "14px 16px", cursor: "pointer", textAlign: "right", boxShadow: "0 3px 12px rgba(26,35,126,0.10)" }}>
            <div style={{ width: 44, height: 44, borderRadius: "50%", background: sc, color: pc, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>👤</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 16, fontWeight: 800, color: pc }}>המסך האישי שלי</div>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>תמונות מהמשחק · סטטיסטיקה · סקרים ועוד</div>
            </div>
            <div style={{ fontSize: 22, color: pc, flexShrink: 0 }}>←</div>
          </button>
        </div>

        {/* הזמנה ל"המטבח שלי". לא תלויה ב-hidePromoBanner: המתג ההוא משתיק את
            הצעת המכירה של האפליקציה עצמה, וזו הזמנה אחרת. */}
        {/* בתחתית המסך (אפי, 21.11.26): margin-top:auto דוחף אותו למטה כשיש מקום */}
        {adminLink}
        {/* צף בתחתית המסך ועולה מלמטה (אפי, 9.12.26) — ראה AppPromo */}
        <AppPromo float playerId={me && me.id} />
        {liveOpen && <LiveSheet ev={liveOpen.ev} rec={!!liveOpen.rec} onClose={() => setLiveOpen(null)} />}
      </div>
    );
  }

  // ── מצב ב': רשימת בחירה (כניסה ראשונה / החלפת שחקנית) ──
  return (
    <div style={{ minHeight: "100vh", background: "#f1f5f9", overflowX: "hidden" }}>
      {header}

      <div style={{ padding: "12px 16px 0", textAlign: "center" }}>
        <span style={{ fontSize: 13, color: "#64748b", fontWeight: 600 }}>בחרי את שמך כדי להיכנס</span>
      </div>

      {/* מסך הבחירה באותה שפה כמו דף הבית (אפי, 30.11.26): הודעות, הפס הצהוב
          של המשחק הבא בתור (בלי אישור — עוד לא ידוע מי השחקנית), וכרטיס האירוע
          הגדול שבמקום כפתורי ההגעה מוביל לרשימת השמות. */}
      {(() => {
        const shown = nextGameOf(events, nextEvent) ? withoutLeagueLink(activeNotifs) : activeNotifs;
        return shown.length > 0 && <div style={{ padding: "10px 16px 0" }}><NotifTicker notifs={shown} pc={pc} sc={sc} loud={NOTIF_LOUD_FOR_ALL} /></div>;
      })()}
      {nextGameOf(events, nextEvent) && (
        <div style={{ padding: "10px 16px 0" }}>
          <NextGameStrip phone={nu} events={events} archive={archive} current={nextEvent} halls={HALLS_FOR_ALL} />
        </div>
      )}

      {nextEvent && (
        <div style={{ padding: "0 16px" }}>
          <div style={{ background: pc, borderRadius: 18, padding: 16, marginTop: nextGameOf(events, nextEvent) ? 0 : 10, boxShadow: `0 6px 20px ${pc}40` }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
              <span style={{ background: "rgba(255,255,255,0.16)", color: "white", borderRadius: 20, padding: "4px 11px", fontSize: 13, fontWeight: 700 }}>{nextEvent.type === "training" ? "🏋️ אימון" : nextEvent.opponent ? `🏆 משחק מול ${String(nextEvent.opponent).replace(/\s*\([^)]*\)/g, "").trim() || nextEvent.opponent}` : "🏆 משחק"}</span>
              <span style={{ flexShrink: 0, background: evPhase === "live" ? "#22c55e" : evPhase === "done" ? "rgba(255,255,255,0.18)" : sc, color: evPhase === "before" ? pc : "white", borderRadius: 20, padding: "5px 12px", fontSize: 13, fontWeight: 800 }}>{evState.pillShort}</span>
            </div>
            <div style={{ color: "white", fontSize: 18, fontWeight: 800, marginBottom: 4, lineHeight: 1.3 }}>{formatDate(nextEvent.date)} · {nextEvent.time}</div>
            {nextEvent.location && <div style={{ color: "rgba(255,255,255,0.9)", fontSize: 14, marginBottom: 12 }}>📍 {nextEvent.location}</div>}
            {evPhase !== "before" ? (
              <div style={{ background: "rgba(255,255,255,0.1)", borderRadius: 12, padding: 12, textAlign: "center", color: "rgba(255,255,255,0.9)", fontSize: 14, fontWeight: 700 }}>{evState.line}</div>
            ) : (
              <button onClick={() => gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
                style={{ width: "100%", padding: "13px 8px", borderRadius: 12, border: "none", cursor: "pointer", fontSize: 15, fontWeight: 800, background: sc, color: pc, fontFamily: "inherit" }}>
                👇 בחרי את שמך כדי לאשר הגעה
              </button>
            )}
          </div>
        </div>
      )}

      <div style={{ padding: "12px 16px 0" }}>
        <div ref={gridRef} style={{ background: "white", borderRadius: 18, padding: 16, boxShadow: "0 4px 18px rgba(26,35,126,0.10)" }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
            {players.filter(p => !p.ghost || showGhosts()).map(p => {
              const prof = playerProfiles[p.id] || {};
              return (
                <button key={p.id} onClick={() => onSelectPlayer(p)}
                  style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 7, padding: "13px 6px", background: `${pc}0d`, border: `2px solid ${pc}25`, borderRadius: 14, cursor: "pointer", transition: "all 0.15s" }}
                  onMouseEnter={e => { e.currentTarget.style.background = `${pc}20`; e.currentTarget.style.borderColor = pc; }}
                  onMouseLeave={e => { e.currentTarget.style.background = `${pc}0d`; e.currentTarget.style.borderColor = `${pc}25`; }}>
                  {prof.photo
                    ? <img src={prof.photo} style={{ width: 50, height: 50, borderRadius: "50%", objectFit: "cover", border: `2px solid ${sc}` }} />
                    : <div style={{ width: 50, height: 50, borderRadius: "50%", background: `linear-gradient(135deg, ${pc}, ${pc}99)`, color: sc, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, fontWeight: 800, border: `2px solid ${sc}` }}>{p.name[0]}</div>
                  }
                  <span style={{ fontSize: 12, fontWeight: 700, color: pc, textAlign: "center", overflowWrap: "anywhere", maxWidth: "100%" }}>
                    {p.viewer && <span title="צופה — אינה מסמנת נוכחות">👁️ </span>}{p.name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {adminLink}
    </div>
  );
}

// ── ONBOARD SCREEN ────────────────────────────────────────────────────────────
function OnboardScreen({ player, playerProfiles, upd, pc, sc, onDone, onBack, notify }) {
  const prof = playerProfiles[player.id] || {};
  const isReturning = !!prof.setupDone;
  const [pass, setPass] = useState("");
  const [passError, setPassError] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [phoneError, setPhoneError] = useState("");
  const [loginError, setLoginError] = useState(false);
  const [remember, setRemember] = useState(true);
  const [photo, setPhoto] = useState(prof.photo || null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [phone, setPhone] = useState(prof.phone || "");
  const [whatsapp, setWhatsapp] = useState(prof.whatsapp || "");
  const [email, setEmail] = useState(prof.email || "");
  const [birthday, setBirthday] = useState(prof.birthday || "");
  const photoRef = useRef();
  const [forceChange, setForceChange] = useState(false); // אחרי איפוס: חובה לבחור סיסמה חדשה
  const [newPass, setNewPass] = useState("");
  const [newPassErr, setNewPassErr] = useState("");

  // כניסה: אימות מול Firebase (חשבון אמיתי). אין יותר השוואת סיסמה בצד-לקוח.
  async function tryLogin() {
    if (!pass.trim()) { setLoginError(true); setTimeout(() => setLoginError(false), 1500); return; }
    const res = await emailAuth(playerEmail(CURRENT_TEAM, player.id), pass);
    if (res.ok) {
      rememberOnly(remember ? player.id : null);
      await bindPlayerMembership(CURRENT_TEAM, auth.currentUser?.uid, player); // כריכת uid אמיתי ↔ playerId
      // נכנסה עם סיסמה זמנית אחרי איפוס → חובה לבחור סיסמה חדשה
      if ((playerProfiles[player.id] || {}).mustChangePassword) { setForceChange(true); return; }
      onDone();
    }
    else { setLoginError(true); setTimeout(() => setLoginError(false), 1500); }
  }

  // החלפת סיסמה מאולצת אחרי איפוס (השחקנית כבר מחוברת — updatePassword מותר).
  async function submitNewPass() {
    if (newPass.trim().length < 6) { setNewPassErr("הסיסמה חייבת להכיל לפחות 6 תווים"); return; }
    try {
      await updatePassword(auth.currentUser, newPass.trim());
    } catch (e) {
      setNewPassErr("שגיאה בעדכון הסיסמה — נסי להיכנס מחדש"); return;
    }
    const cur = playerProfiles[player.id] || {};
    await upd.playerProfiles({ ...playerProfiles, [player.id]: { ...cur, mustChangePassword: false, setupDone: true } });
    onDone();
  }

  async function handlePhotoUpload(e) {
    const file = e.target.files[0]; if (!file) return;
    setPhotoUploading(true);
    try {
      const url = await uploadProfilePhoto(file, player.id);
      setPhoto(url);
    } catch (err) {
      console.error("profile photo upload:", err);
      notify("העלאת התמונה נכשלה. נסי שוב או בחרי תמונה אחרת.");
    }
    setPhotoUploading(false);
  }

  function handlePhoneChange(val) {
    setPhone(val);
    // Auto-fill whatsapp: convert Israeli format to international
    const digits = val.replace(/\D/g, "");
    const wa = digits.startsWith("0") ? "972" + digits.slice(1) : digits;
    setWhatsapp(wa);
  }

  async function completeSetup() {
    let valid = true;
    if (!pass.trim()) { setPassError("יש להזין סיסמה"); valid = false; }
    else if (pass.trim().length < 6) { setPassError("הסיסמה חייבת להכיל לפחות 6 תווים"); valid = false; }
    else setPassError("");
    if (!phone.trim()) { setPhoneError("יש להזין מספר טלפון"); valid = false; } else setPhoneError("");
    if (!valid) return;
    // יצירת חשבון Firebase אמיתי (או כניסה אם כבר קיים) — הסיסמה נשמרת ב-Firebase, לא בפרופיל.
    const res = await emailAuth(playerEmail(CURRENT_TEAM, player.id), pass.trim());
    if (!res.ok) {
      setPassError(res.error === "weak" ? "הסיסמה חלשה מדי (לפחות 6 תווים)" : "החשבון כבר קיים — נסי להיכנס עם הסיסמה הקיימת, או בקשי איפוס מהמנהלת");
      return;
    }
    // כריכת חברות עם ה-uid האמיתי לפני כתיבת הפרופיל (כדי שכללי שלב 5 יתירו את הכתיבה)
    await bindPlayerMembership(CURRENT_TEAM, auth.currentUser?.uid, player);
    rememberOnly(null); // המכשיר עבר לשחקנית הזו — דגל של אחרת הוא שריד מטעה
    const updated = {
      ...playerProfiles,
      [player.id]: { ...prof, photo, phone, whatsapp, email, birthday: monthDay(birthday), setupDone: true }
    };
    await upd.playerProfiles(updated);
    // Tell the team's admins that someone joined. After the profile write, so
    // the notification never arrives before the name it mentions exists — and
    // not awaited, because a push that fails must not leave a player staring
    // at a stuck signup screen.
    notifyPlayerJoinedRemote(CURRENT_TEAM, player.id);
    onDone();
  }

  if (forceChange) {
    return (
      <div style={{ minHeight: "100vh", background: "#f1f5f9" }}>
        <div style={{ background: `linear-gradient(160deg, ${pc}, ${pc}cc)`, padding: "40px 20px", textAlign: "center" }}>
          <div style={{ fontSize: 44 }}>🔑</div>
          <h2 style={{ color: "white", fontSize: 20, fontWeight: 800, margin: "8px 0 0" }}>בחירת סיסמה חדשה</h2>
          <p style={{ color: "rgba(255,255,255,0.85)", fontSize: 13, margin: "6px 0 0" }}>הסיסמה שלך אופסה. בחרי סיסמה חדשה כדי להמשיך.</p>
        </div>
        <div style={{ padding: 28, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ position: "relative", width: "100%", maxWidth: 300 }}>
            <input type={showPass ? "text" : "password"} value={newPass} onChange={e => { setNewPass(e.target.value); setNewPassErr(""); }}
              placeholder="סיסמה חדשה (לפחות 6 תווים)" autoFocus onKeyDown={e => e.key === "Enter" && submitNewPass()}
              style={{ ...S.input, width: "100%", boxSizing: "border-box", marginBottom: 0, paddingLeft: 44, border: `2px solid ${newPassErr ? "#ef4444" : "#e2e8f0"}` }} />
            <button type="button" onClick={() => setShowPass(v => !v)} aria-label="הצג/הסתר סיסמה"
              style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", fontSize: 18, padding: 4, lineHeight: 1 }}>{showPass ? "🙈" : "👁️"}</button>
          </div>
          {newPassErr && <p style={{ color: "#ef4444", fontSize: 13, margin: "8px 0 0", fontWeight: 600 }}>⚠️ {newPassErr}</p>}
          <button onClick={submitNewPass} style={{ width: "100%", maxWidth: 300, marginTop: 18, padding: 14, background: pc, color: "white", border: "none", borderRadius: 12, cursor: "pointer", fontSize: 16, fontWeight: 800 }}>שמרי והמשיכי ✓</button>
        </div>
      </div>
    );
  }

  if (isReturning) {
    return (
      <div style={{ minHeight: "100vh", background: "#f1f5f9" }}>
        <div style={{ background: `linear-gradient(160deg, ${pc}, ${pc}cc)`, padding: "36px 20px 44px", textAlign: "center", position: "relative" }}>
          <button onClick={onBack} style={{ position: "absolute", right: 14, top: 14, background: "rgba(255,255,255,0.2)", border: "none", color: "white", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13 }}>← חזור</button>
          {prof.photo
            ? <img src={prof.photo} style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover", border: `3px solid ${sc}`, marginBottom: 10 }} />
            : <div style={{ width: 72, height: 72, borderRadius: "50%", background: sc, color: pc, fontSize: 28, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 10px", border: "3px solid white" }}>{player.name[0]}</div>
          }
          <h2 style={{ color: "white", fontSize: 20, fontWeight: 800, margin: 0 }}>שלום, {player.name}! 👋</h2>
          <p style={{ color: "rgba(255,255,255,0.8)", fontSize: 13, margin: "4px 0 0" }}>נשמח לראות אותך</p>
        </div>
        <div style={{ padding: 28, display: "flex", flexDirection: "column", alignItems: "center" }}>
          <p style={{ color: "#64748b", fontSize: 14, marginBottom: 16, textAlign: "center" }}>הכנסי את הסיסמה שלך להמשך</p>
          <div style={{ position: "relative", width: "100%", maxWidth: 260, marginBottom: 10 }}>
            <input type={showPass ? "text" : "password"} value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => e.key === "Enter" && tryLogin()}
              placeholder="סיסמה אישית" autoFocus
              style={{ ...S.input, width: "100%", maxWidth: "none", marginBottom: 0, boxSizing: "border-box", textAlign: "center", fontSize: 20, letterSpacing: 6, paddingLeft: 44, border: `2px solid ${loginError ? "#ef4444" : "#e2e8f0"}` }} />
            <button type="button" onClick={() => setShowPass(v => !v)} aria-label="הצג/הסתר סיסמה"
              style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", fontSize: 18, padding: 4, lineHeight: 1 }}>{showPass ? "🙈" : "👁️"}</button>
          </div>
          {loginError && <p style={{ color: "#ef4444", margin: "0 0 12px", fontSize: 13 }}>{!pass.trim() ? "יש להזין סיסמה ❌" : "סיסמה שגויה ❌"}</p>}
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#64748b", cursor: "pointer", marginTop: 10, maxWidth: 280 }}>
            <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} style={{ width: 18, height: 18, accentColor: pc, cursor: "pointer", flexShrink: 0 }} />
            זכרי אותי במכשיר הזה (כניסה מהירה בפעם הבאה)
          </label>
          <button onClick={tryLogin} style={{ padding: "13px 48px", background: pc, color: "white", border: "none", borderRadius: 12, cursor: "pointer", fontSize: 15, fontWeight: 700, marginTop: 14 }}>כניסה ✓</button>
          <p style={{ color: "#94a3b8", fontSize: 12, marginTop: 20, textAlign: "center" }}>שכחת סיסמה? פני למנהל הקבוצה</p>
        </div>
      </div>
    );
  }

  // First time setup
  return (
    <div style={{ minHeight: "100vh", background: "#f1f5f9" }}>
      <div style={{ background: `linear-gradient(160deg, ${pc}, ${pc}cc)`, padding: "28px 20px 36px", textAlign: "center", position: "relative" }}>
        <button onClick={onBack} style={{ position: "absolute", right: 14, top: 14, background: "rgba(255,255,255,0.2)", border: "none", color: "white", borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13 }}>← חזור</button>
        <div style={{ fontSize: 48 }}>👋</div>
        <h2 style={{ color: "white", fontSize: 20, fontWeight: 800, margin: "8px 0 4px" }}>שלום, {player.name}!</h2>
        <p style={{ color: "rgba(255,255,255,0.85)", fontSize: 13, margin: 0 }}>כניסה ראשונה — בואי נגדיר את הפרופיל שלך</p>
      </div>

      <div style={{ padding: "20px 20px 32px" }}>
        {/* Photo */}
        <div style={{ textAlign: "center", marginBottom: 24 }}>
          <div style={{ position: "relative", display: "inline-block" }}>
            {photo
              ? <img src={photo} style={{ width: 90, height: 90, borderRadius: "50%", objectFit: "cover", border: `3px solid ${sc}` }} />
              : <div style={{ width: 90, height: 90, borderRadius: "50%", background: `linear-gradient(135deg, ${pc}, ${pc}99)`, color: sc, fontSize: 34, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", border: `3px solid ${sc}`, margin: "0 auto" }}>{player.name[0]}</div>
            }
            <button onClick={() => !photoUploading && photoRef.current.click()}
              style={{ position: "absolute", bottom: 0, left: 0, background: sc, border: "2px solid white", borderRadius: "50%", width: 30, height: 30, cursor: photoUploading ? "default" : "pointer", fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}>{photoUploading ? "⏳" : "📷"}</button>
            <input ref={photoRef} type="file" accept="image/*" onChange={handlePhotoUpload} style={{ display: "none" }} />
          </div>
          <p style={{ color: "#64748b", fontSize: 12, marginTop: 6 }}>{photoUploading ? "מעלה תמונה…" : "לחצי להוספת תמונה"}</p>
        </div>

        <div style={S.card}>
          <Label>סיסמה אישית <span style={{ color: "#ef4444" }}>*</span></Label>
          <div style={{ position: "relative", marginBottom: 10 }}>
            <input type={showPass ? "text" : "password"} value={pass} onChange={e => { setPass(e.target.value); setPassError(""); }} placeholder="בחרי סיסמה לכניסות הבאות (לפחות 6 תווים)" style={{ ...S.input, marginBottom: 0, boxSizing: "border-box", paddingLeft: 44, border: `2px solid ${passError ? "#ef4444" : "#e2e8f0"}` }} />
            <button type="button" onClick={() => setShowPass(v => !v)} aria-label="הצג/הסתר סיסמה"
              style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", fontSize: 18, padding: 4, lineHeight: 1 }}>{showPass ? "🙈" : "👁️"}</button>
          </div>
          {passError && <p style={{ color: "#ef4444", fontSize: 12, margin: "-6px 0 8px", fontWeight: 600 }}>⚠️ {passError}</p>}

          <Label>טלפון <span style={{ color: "#ef4444" }}>*</span></Label>
          <input type="tel" value={phone} onChange={e => { handlePhoneChange(e.target.value); setPhoneError(""); }} placeholder="050-0000000" style={{ ...S.input, border: `2px solid ${phoneError ? "#ef4444" : "#e2e8f0"}` }} />
          {phoneError && <p style={{ color: "#ef4444", fontSize: 12, margin: "-6px 0 8px", fontWeight: 600 }}>⚠️ {phoneError}</p>}

          <Label>וואטסאפ <span style={{ color: "#94a3b8", fontSize: 11, fontWeight: 400 }}>(ממולא אוטומטית)</span></Label>
          <input type="tel" value={whatsapp} onChange={e => setWhatsapp(e.target.value)} placeholder="972501234567" style={S.input} />

          <Label>מייל <span style={{ color: "#94a3b8", fontSize: 11, fontWeight: 400 }}>(אופציונלי)</span></Label>
          <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="example@email.com" style={S.input} />

          <Label>🎂 יום הולדת <span style={{ color: "#94a3b8", fontSize: 11, fontWeight: 400 }}>(אופציונלי)</span></Label>
          <BirthdayInput value={birthday} onChange={setBirthday} />
        </div>

        <button onClick={completeSetup}
          style={{ width: "100%", padding: 14, background: pc, color: "white", border: "none", borderRadius: 12, cursor: "pointer", fontSize: 15, fontWeight: 700, marginTop: 4 }}>
          ✅ סיום הגדרה — כניסה
        </button>
      </div>
    </div>
  );
}
export { HomeScreen, OnboardScreen };
