/**
 * Cloud Functions — ניהול חשבונות שחקניות (איפוס סיסמה, מחיקה).
 * כל פעולה מאמתת שהקוראת היא מנהלת מורשית של הקבוצה (לפי meta.adminUids),
 * או בעל המוצר (super-admin). שימוש ב-Admin SDK — פעולות שאסור לבצע מצד-לקוח.
 */

const { onCall, HttpsError } = require("firebase-functions/https");
const { setGlobalOptions } = require("firebase-functions");
const admin = require("firebase-admin");

admin.initializeApp();
setGlobalOptions({ maxInstances: 10 });

const db = admin.firestore();
const SUPER_ADMIN_EMAIL = "efil59@gmail.com";

// חייב להיות זהה ל-playerEmail באפליקציה (App.jsx).
function playerEmail(teamId, playerId) {
  const t = String(teamId).toLowerCase().replace(/[^a-z0-9]/g, "");
  return `${t}-p${playerId}@players.bibleumi.app`;
}

// סיסמה זמנית אקראית (8 תווים, ללא תווים מבלבלים כמו O/0/I/l).
function randomPassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789abcdefghijkmnpqrstuvwxyz";
  let s = "";
  for (let i = 0; i < 8; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

// אימות: הקוראת היא בעל המוצר, או uid שלה ב-adminUids של הקבוצה.
async function assertAdmin(auth, teamId) {
  if (!auth) throw new HttpsError("unauthenticated", "נדרשת התחברות");
  const email = ((auth.token && auth.token.email) || "").toLowerCase();
  if (email === SUPER_ADMIN_EMAIL) return;
  const metaSnap = await db.doc(`teams/${teamId}/data/meta`).get();
  const meta = metaSnap.exists ? (metaSnap.data().value || {}) : {};
  const admins = meta.adminUids || [];
  if (!admins.includes(auth.uid)) {
    throw new HttpsError("permission-denied", "אין הרשאת ניהול לקבוצה זו");
  }
}

// ── איפוס סיסמה: מגדיר סיסמה זמנית, מסמן שחובה להחליפה, ומחזיר אותה למנהלת ──
exports.adminResetPlayerPassword = onCall(async (request) => {
  const { teamId, playerId } = request.data || {};
  if (!teamId || playerId === undefined || playerId === null) {
    throw new HttpsError("invalid-argument", "חסר teamId או playerId");
  }
  await assertAdmin(request.auth, teamId);

  const email = playerEmail(teamId, playerId);
  const tempPassword = randomPassword();

  try {
    const user = await admin.auth().getUserByEmail(email);
    await admin.auth().updateUser(user.uid, { password: tempPassword });
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      await admin.auth().createUser({ email, password: tempPassword });
    } else {
      throw new HttpsError("internal", "שגיאה בעדכון החשבון: " + e.message);
    }
  }

  // השחקנית נשארת "setupDone" (רואה מסך כניסה), אך תיאלץ להחליף סיסמה אחרי הכניסה.
  await db.doc(`teams/${teamId}/profiles/${playerId}`)
    .set({ mustChangePassword: true }, { merge: true });

  return { ok: true, tempPassword };
});

// ── מנהלת מתוך חשבון השחקנית ────────────────────────────────────────────────
// מירי נכנסת לאפליקציה כשחקנית, והטלפון מחובר לחשבון אחד בכל רגע. כדי שכפתור
// "פאנל ניהול" במסך האישי שלה יעבוד בלי מעבר ל-Google (ובלי להקליד שוב סיסמה
// כשחוזרים), ה-uid של חשבון השחקנית שלה נכנס ל-adminUids. הכללים והפונקציות
// כבר בודקים את adminUids, ולכן אין שום שינוי בצד ההרשאות.
// שני השינויים (adminUids + הדגל manager על השחקנית) בטרנזקציה אחת.
exports.adminSetPlayerManager = onCall(async (request) => {
  const { teamId, playerId, on } = request.data || {};
  if (!teamId || playerId === undefined || playerId === null) {
    throw new HttpsError("invalid-argument", "חסר teamId או playerId");
  }
  await assertAdmin(request.auth, teamId);

  let uid;
  try {
    uid = (await admin.auth().getUserByEmail(playerEmail(teamId, playerId))).uid;
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      throw new HttpsError("failed-precondition", "לשחקנית עוד אין חשבון — היא צריכה להיכנס פעם אחת לאפליקציה");
    }
    throw new HttpsError("internal", e.message);
  }
  if (!on && uid === request.auth.uid) {
    throw new HttpsError("failed-precondition", "אי אפשר להסיר הרשאת ניהול מהחשבון שדרכו את מחוברת עכשיו");
  }

  const metaRef = db.doc(`teams/${teamId}/data/meta`);
  const playersRef = db.doc(`teams/${teamId}/data/players`);
  await db.runTransaction(async (tx) => {
    const [m, p] = await Promise.all([tx.get(metaRef), tx.get(playersRef)]);
    const meta = m.exists ? (m.data().value || {}) : {};
    const uids = new Set(meta.adminUids || []);
    if (on) uids.add(uid); else uids.delete(uid);
    tx.set(metaRef, { value: { ...meta, adminUids: [...uids] } });
    const list = p.exists ? (p.data().value || []) : [];
    tx.set(playersRef, { value: list.map((x) => (String(x.id) === String(playerId) ? { ...x, manager: !!on } : x)) });
  });
  return { ok: true };
});

// ── החזרת שחקנית למצב "כניסה ראשונה" ────────────────────────────────────────
// היא נשארת ברשימת השחקניות; מה שנמחק הוא כל מה שהופך אותה ל"חוזרת", כך
// שבפעם הבאה היא תעבור את אותו מסלול כמו כל אחת חדשה: בחירת סיסמה ומילוי פרטים.
//
// חשבון ה-Firebase חייב להימחק, לא רק setupDone. emailAuth מנסה קודם ליצור
// חשבון, ואם הוא כבר קיים היא מנסה להתחבר עם מה שהוקלד — כלומר שחקנית שתקליד
// סיסמה חדשה תיחסם בהודעה "החשבון כבר קיים" ולא תוכל להיכנס בכלל.
//
// שונה מ-adminResetPlayerPassword, שמייצר סיסמה זמנית ומשאיר אותה "חוזרת".
exports.adminResetPlayerToSetup = onCall(async (request) => {
  const { teamId, playerId } = request.data || {};
  if (!teamId || playerId === undefined || playerId === null) {
    throw new HttpsError("invalid-argument", "חסר teamId או playerId");
  }
  await assertAdmin(request.auth, teamId);

  const pid = String(playerId);
  const pidNum = Number(playerId);
  let hadAccount = false;

  try {
    const user = await admin.auth().getUserByEmail(playerEmail(teamId, pid));
    await admin.auth().deleteUser(user.uid);
    hadAccount = true;
  } catch (e) {
    if (e.code !== "auth/user-not-found") {
      throw new HttpsError("internal", "שגיאה במחיקת החשבון: " + e.message);
    }
  }

  await Promise.all([
    // הפרופיל נמחק ולא מתעדכן: setupDone הוא רק המתג, והפרטים עצמם (טלפון,
    // מייל, תמונה) הם מה שהיא אמורה למלא מחדש.
    db.doc(`teams/${teamId}/profiles/${pid}`).delete().catch(() => {}),
    db.doc(`teams/${teamId}/secrets/${pid}`).delete().catch(() => {}),
    // הסימון שכבר הודענו עליה — כדי שהכניסה הבאה תקפיץ push כמו של כל חדשה
    db.doc(`teams/${teamId}/data/joinNotified_${pid}`).delete().catch(() => {}),
  ]);

  // כריכת ה-uid הישן חייבת לרדת, אחרת מסמך חברות מצביע על חשבון שכבר לא קיים
  const memSnap = await db.collection(`teams/${teamId}/members`)
    .where("playerId", "==", pidNum).get();
  await Promise.all(memSnap.docs.map((d) => d.ref.delete().catch(() => {})));

  console.log("adminResetPlayerToSetup:", teamId, pid, "hadAccount=" + hadAccount);
  return { ok: true, hadAccount };
});

// ── מחיקת שחקנית נקייה: חשבון Firebase + פרופיל/סוד/נוכחות + חברות + רשימה ──
exports.adminDeletePlayer = onCall(async (request) => {
  const { teamId, playerId } = request.data || {};
  if (!teamId || playerId === undefined || playerId === null) {
    throw new HttpsError("invalid-argument", "חסר teamId או playerId");
  }
  await assertAdmin(request.auth, teamId);

  const email = playerEmail(teamId, playerId);
  const pid = String(playerId);
  const pidNum = Number(playerId);

  // 1) מחיקת חשבון Firebase (אם קיים)
  try {
    const user = await admin.auth().getUserByEmail(email);
    await admin.auth().deleteUser(user.uid);
  } catch (e) {
    if (e.code !== "auth/user-not-found") {
      throw new HttpsError("internal", "שגיאה במחיקת החשבון: " + e.message);
    }
  }

  // 2) מחיקת מסמכי השחקנית
  await Promise.all([
    db.doc(`teams/${teamId}/profiles/${pid}`).delete().catch(() => {}),
    db.doc(`teams/${teamId}/secrets/${pid}`).delete().catch(() => {}),
    db.doc(`teams/${teamId}/attendance/${pid}`).delete().catch(() => {}),
  ]);

  // 3) מחיקת מסמכי חברות שמצביעים ל-playerId הזה
  const memSnap = await db.collection(`teams/${teamId}/members`)
    .where("playerId", "==", pidNum).get();
  await Promise.all(memSnap.docs.map((d) => d.ref.delete().catch(() => {})));

  // 4) הסרה מרשימת השחקניות (data/players, עטוף ב-value)
  const playersRef = db.doc(`teams/${teamId}/data/players`);
  const playersSnap = await playersRef.get();
  if (playersSnap.exists) {
    const list = (playersSnap.data().value || []).filter((p) => Number(p.id) !== pidNum);
    await playersRef.set({ value: list });
  }

  return { ok: true };
});

// ── מחיקת קבוצה מלאה — סופר-אדמין בלבד, הבינלאומי מוגנת ─────────────────────
exports.adminDeleteTeam = onCall(async (request) => {
  const { teamId } = request.data || {};
  if (!teamId) throw new HttpsError("invalid-argument", "חסר teamId");

  // סופר-אדמין בלבד (לא כל מנהל)
  const email = ((request.auth && request.auth.token && request.auth.token.email) || "").toLowerCase();
  if (email !== SUPER_ADMIN_EMAIL) {
    throw new HttpsError("permission-denied", "מחיקת קבוצה מותרת לבעל המוצר בלבד");
  }
  // הגנה על הקבוצה הראשית
  if (teamId === "bibleumi") {
    throw new HttpsError("failed-precondition", "לא ניתן למחוק את קבוצת הבינלאומי הראשית");
  }

  // 1) מחיקת חשבונות Firebase של כל השחקניות
  let deletedAccounts = 0;
  try {
    const playersSnap = await db.doc(`teams/${teamId}/data/players`).get();
    const players = playersSnap.exists ? (playersSnap.data().value || []) : [];
    for (const p of players) {
      try {
        const u = await admin.auth().getUserByEmail(playerEmail(teamId, p.id));
        await admin.auth().deleteUser(u.uid);
        deletedAccounts++;
      } catch (e) { /* user-not-found — שחקנית שלא נכנסה מעולם */ }
    }
  } catch (e) { /* אין מסמך players */ }

  // 2) מחיקת כל מסמכי הקבוצה כולל תת-האוספים (data/members/attendance/profiles/secrets)
  await admin.firestore().recursiveDelete(db.doc(`teams/${teamId}`));

  // 3) מחיקת רשומת האינדקס
  await db.doc(`teamIndex/${teamId}`).delete().catch(() => {});

  // 4) מחיקת מסמכי users הממופים לקבוצה
  const usersSnap = await db.collection("users").where("teamId", "==", teamId).get();
  await Promise.all(usersSnap.docs.map((d) => d.ref.delete().catch(() => {})));

  // 5) מחיקת הזמנות (invites) הממופות לקבוצה — אחרת מייל שאושר ונמחק "ייכנס" שוב לקבוצת-רפאים
  const invitesSnap = await db.collection("invites").where("teamId", "==", teamId).get();
  await Promise.all(invitesSnap.docs.map((d) => d.ref.delete().catch(() => {})));

  return { ok: true, deletedAccounts };
});

// ── מודרציית צ'אט לבעל המוצר ──────────────────────────────────────────────────
// שחקנית מוחקת רק את ההודעות של עצמה, ולכן להודעה פוגענית לא הייתה עד היום שום
// דרך לרדת. הפעולה עוברת דרך פונקציה ולא דרך הלקוח בכוונה: ה-admin SDK עוקף את
// כללי ה-Firestore, וכך אין צורך לגעת בכללים (שמוחלים ידנית בקונסולה) כדי לתת
// לבעל המוצר גישה לצ'אט של קבוצה שהוא לא חבר בה. אותה סיבה בדיוק ל-list.
const CHAT_PAGE = 60;
const SAFE_ID = /^[^/]+$/; // מזהה שאינו מכיל "/" — אחרת הוא מרכיב נתיב אחר לגמרי

exports.superAdminChat = onCall(async (request) => {
  const email = ((request.auth && request.auth.token && request.auth.token.email) || "").toLowerCase();
  if (email !== SUPER_ADMIN_EMAIL) throw new HttpsError("permission-denied", "מותר לבעל המוצר בלבד");

  const { teamId, op, messageId } = request.data || {};
  if (!teamId || !SAFE_ID.test(String(teamId))) throw new HttpsError("invalid-argument", "teamId לא חוקי");

  if (op === "list") {
    const col = db.collection(`teams/${teamId}/chat`);
    let snap = await col.orderBy("ts", "desc").limit(CHAT_PAGE).get();
    // הודעה בלי שדה ts כלל לא מוחזרת ממיון — עדיף להציג לא-ממוין מאשר ריק
    if (snap.empty) snap = await col.limit(CHAT_PAGE).get();
    const messages = snap.docs
      .map((d) => {
        const v = d.data() || {};
        return { docId: d.id, name: v.name || "—", playerId: v.playerId ?? null, text: v.text || "", ts: v.ts || 0 };
      })
      .sort((a, b) => (b.ts || 0) - (a.ts || 0));
    return { ok: true, messages };
  }

  if (op === "delete") {
    if (!messageId || !SAFE_ID.test(String(messageId))) throw new HttpsError("invalid-argument", "messageId לא חוקי");
    const ref = db.doc(`teams/${teamId}/chat/${messageId}`);
    const cur = await ref.get();
    if (!cur.exists) return { ok: true, deleted: 0 };
    const v = cur.data() || {};
    await ref.delete();
    // לוג מכוון: מחיקה על-ידי מי שאינו הכותב היא פעולה שצריך שיישאר ממנה עקבות
    console.log(`superAdminChat delete team=${teamId} msg=${messageId} by=${email} author=${v.name || "?"}`);
    return { ok: true, deleted: 1 };
  }

  throw new HttpsError("invalid-argument", "op לא חוקי");
});
// ── משוב מהמשתמשות ───────────────────────────────────────────────────────────
// נשלח מכרטיס המשוב שב"אודות". נשמר באוסף גלובלי feedback שרק ה-Admin SDK נוגע
// בו (אין לו כלל Firestore, כלומר חסום מהלקוח), ונקרא רק בפאנל של בעל המוצר.
// הפונקציה פתוחה גם למי שלא התחברה (אודות נגיש ממסך הבית), ולכן שני שומרים:
// אורכים מוגבלים ותקרה יומית.
const FEEDBACK_CAP = 40; // ליום, לכל הקבוצות יחד

exports.sendFeedback = onCall(async (request) => {
  const d = request.data || {};
  const rating = Math.round(Number(d.rating));
  if (!(rating >= 1 && rating <= 5)) throw new HttpsError("invalid-argument", "חסר דירוג");
  const text = String(d.text || "").trim().slice(0, 1000);
  const name = String(d.name || "").trim().slice(0, 60);
  const teamId = SAFE_ID.test(String(d.teamId || "")) ? String(d.teamId).slice(0, 40) : "";
  const ua = String(d.ua || "").slice(0, 200);

  const day = ilDate(0);
  const capRef = db.doc("feedbackMeta/cap");
  const over = await db.runTransaction(async (tx) => {
    const cur = (await tx.get(capRef)).data() || {};
    const used = cur.day === day ? Number(cur.count || 0) : 0;
    if (used >= FEEDBACK_CAP) return true;
    tx.set(capRef, { day, count: used + 1 });
    return false;
  });
  if (over) throw new HttpsError("resource-exhausted", "יותר מדי משובים היום");

  const ts = Date.now();
  await db.collection("feedback").add({ rating, text, name, teamId, ua, ts, anon: !request.auth || !request.auth.token.email });

  // מייל לבעל המוצר — אחרי שהמשוב כבר שמור, כך שמייל שנכשל לא מבליע אותו
  try {
    const key = process.env.RESEND_API_KEY;
    if (key) {
      const stars = "★".repeat(rating) + "☆".repeat(5 - rating);
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          from: "Volleyball App <onboarding@resend.dev>",
          to: [SUPER_ADMIN_EMAIL],
          subject: `💬 משוב חדש ${stars}`,
          html: `<div dir="rtl" style="font-family:Arial"><h2>${stars}</h2><p style="white-space:pre-wrap">${escapeHtml(text) || "(בלי טקסט)"}</p><p>${escapeHtml(name) || "בלי שם"} · ${escapeHtml(teamId) || "—"}</p></div>`,
        }),
      });
    }
  } catch (e) { console.error("sendFeedback mail:", e); }
  console.log("sendFeedback:", teamId || "-", rating);
  return { ok: true };
});

// קריאה ומחיקה של משוב — בעל המוצר בלבד
exports.superAdminFeedback = onCall(async (request) => {
  const email = ((request.auth && request.auth.token && request.auth.token.email) || "").toLowerCase();
  if (email !== SUPER_ADMIN_EMAIL) throw new HttpsError("permission-denied", "מותר לבעל המוצר בלבד");
  const { op, id } = request.data || {};
  if (op === "list") {
    const snap = await db.collection("feedback").orderBy("ts", "desc").limit(100).get();
    return { ok: true, items: snap.docs.map((x) => ({ id: x.id, ...x.data() })) };
  }
  if (op === "calendarOpens") {
    // בלי orderBy: שאילתת collectionGroup ממוינת דורשת אינדקס; ממיינים כאן
    const snap = await db.collectionGroup("calendarOpens").get();
    const items = snap.docs.map((x) => ({ id: x.id, teamId: x.ref.parent.parent.id, ...x.data() }))
      .sort((a, b) => (b.last || 0) - (a.last || 0)).slice(0, 300);
    return { ok: true, items };
  }
  if (op === "promoClicks") {
    const snap = await db.collectionGroup("promoClicks").get();
    const items = snap.docs.map((x) => ({ id: x.id, teamId: x.ref.parent.parent.id, ...x.data() }))
      .filter((x) => !x.ghost)
      .sort((a, b) => (b.last || 0) - (a.last || 0)).slice(0, 300);
    return { ok: true, items };
  }
  if (op === "delete") {
    if (!id || !SAFE_ID.test(String(id))) throw new HttpsError("invalid-argument", "id לא חוקי");
    await db.doc(`feedback/${id}`).delete();
    return { ok: true };
  }
  throw new HttpsError("invalid-argument", "op לא חוקי");
});

// ═══════════════════════════════════════════════════════════════════════════════
// שלב 4 — תזכורות אמיתיות (Web Push) + מייל תקציר שגיאות
// ═══════════════════════════════════════════════════════════════════════════════

const { onSchedule } = require("firebase-functions/scheduler");

const TZ = "Asia/Jerusalem";

// תאריך YYYY-MM-DD בשעון ישראל, עם היסט ימים אופציונלי
function ilDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toLocaleDateString("en-CA", { timeZone: TZ });
}

async function getTeamValue(teamId, key, fallback) {
  const snap = await db.doc(`teams/${teamId}/data/${key}`).get();
  return snap.exists ? (snap.data().value ?? fallback) : fallback;
}

// כל טוקני הדחיפה של קבוצה: [{token, roles[], playerId, ref}]
async function getTeamPushTokens(teamId) {
  const snap = await db.collection(`teams/${teamId}/pushTokens`).get();
  return snap.docs.map((d) => ({ ...d.data(), token: d.id, ref: d.ref }));
}

// מכשיר אחד יכול לשמש גם כמנהלת וגם כשחקנית — מסמך הטוקן מוחזק לפי טוקן ה-FCM,
// שהוא פר-מכשיר ולא פר-תפקיד. לכן `roles` הוא מערך. `role` הבודד נקרא רק
// כ-fallback, לטוקנים שנרשמו לפני 5.9.26.
function hasRole(t, r) {
  return Array.isArray(t.roles) ? t.roles.includes(r) : t.role === r;
}
const rolesOf = (t) => (Array.isArray(t.roles) ? t.roles : (t.role ? [t.role] : []));

// שליחת push לרשימת טוקנים + ניקוי טוקנים מתים (מכשיר שהוחלף/הרשאה שבוטלה).
async function sendPush(tokenDocs, { title, body, url, tag, dryRun }) {
  if (!tokenDocs.length) return { sent: 0 };
  const messages = tokenDocs.map((t) => ({
    token: t.token,
    webpush: {
      notification: { title, body, icon: "/logo192.png", badge: "/badge-96.png", dir: "rtl", lang: "he", tag: tag || undefined },
      fcmOptions: url ? { link: url } : undefined,
      headers: { TTL: "86400", Urgency: "high" },
    },
  }));
  // dryRun: FCM מאמת את הטוקן ומחזיר את אותן שגיאות בדיוק, בלי למסור כלום
  // למכשיר. זה מה שמאפשר לבדוק אם טוקן של מישהי עדיין חי בלי להקפיץ לה התראה.
  const res = await admin.messaging().sendEach(messages, !!dryRun);
  let sent = 0;
  const failures = [];
  await Promise.all(res.responses.map(async (r, i) => {
    if (r.success) { sent++; return; }
    const code = (r.error && r.error.code) || "unknown";
    failures.push({ playerId: tokenDocs[i].playerId ?? null, code });
    if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-argument") {
      await tokenDocs[i].ref.delete().catch(() => {}); // טוקן מת — מנקים
    }
  }));
  return { sent, failed: failures.length, failures };
}

// אירועים פתוחים (לא מבוטלים) של קבוצה בתאריך נתון
async function eventsOn(teamId, dateStr) {
  const events = await getTeamValue(teamId, "events", []);
  return (Array.isArray(events) ? events : []).filter((e) => e.date === dateStr && e.open !== false && !e.cancelled);
}

// שחקניות שטרם ענו לאירוע (אין להן status ב-attendance/{pid}[eventId])
async function nonResponders(teamId, eventId) {
  // צופה (מאמנת) אינה מסמנת נוכחות — בלי הסינון היא "טרם ענתה" לנצח,
  // ותקבל תזכורת לפני כל אימון על משהו שהיא לא אמורה לעשות.
  const players = (await getTeamValue(teamId, "players", [])).filter(p => !p.viewer && !p.ghost);
  const att = await db.collection(`teams/${teamId}/attendance`).get();
  const answered = new Set();
  att.forEach((d) => {
    const rec = (d.data() || {})[String(eventId)];
    if (rec && rec.status) answered.add(String(d.id));
  });
  return { players, missing: players.filter((p) => !answered.has(String(p.id))), answeredCount: answered.size };
}

function evLabel(ev) {
  return ev.type === "training" ? "אימון" : (ev.opponent ? `משחק מול ${ev.opponent}` : "משחק");
}

// רשימת הקבוצות הפעילות (מתוך teamIndex)
async function activeTeams() {
  const snap = await db.collection("teamIndex").get();
  return snap.docs.map((d) => d.data())
    .filter((t) => (t.status || "active") === "active")
    .filter((t) => !(t.plan === "trial" && t.trialEndsAt && new Date(t.trialEndsAt).getTime() < Date.now())) // ניסיון שפג — בלי תזכורות
    .map((t) => t.teamId);
}

// גרעין התזכורות לקבוצה אחת. when: "evening" (אירועי מחר) | "morning" (אירועי היום).
async function remindTeam(teamId, when) {
  const dateStr = when === "evening" ? ilDate(1) : ilDate(0);
  const dayWord = when === "evening" ? "מחר" : "היום";
  const events = await eventsOn(teamId, dateStr);
  const tokens = await getTeamPushTokens(teamId);
  console.log("remindTeam " + teamId + " " + when + " date=" + dateStr + " events=" + events.length + " tokens=" + tokens.length +
    " roles=[" + tokens.map((t) => rolesOf(t).join("|") + ":" + t.playerId).join(",") + "]");
  if (!events.length) return 0;
  if (!tokens.length) return 0;
  const url = "/?team=" + teamId;
  let total = 0;
  for (const ev of events) {
    const { players, missing, answeredCount } = await nonResponders(teamId, ev.id);
    // תזכורת לשחקניות שטרם ענו — לכל אחת לפי הטוקנים שלה
    const missingIds = new Set(missing.map((p) => String(p.id)));
    const playerTokens = tokens.filter((t) => hasRole(t, "player") && missingIds.has(String(t.playerId)));
    const r1 = await sendPush(playerTokens, {
      title: "🏐 " + dayWord + " " + evLabel(ev) + " ב-" + ev.time,
      body: "טרם אישרת הגעה — לחצי לאישור מהיר ✅",
      url, tag: "reminder_" + teamId + "_" + ev.id + "_" + when,
    });
    total += r1.sent;
    // בבוקר האירוע — גם סיכום למנהלת
    if (when === "morning") {
      const adminTokens = tokens.filter((t) => hasRole(t, "admin"));
      const r2 = await sendPush(adminTokens, {
        title: "📋 " + evLabel(ev) + " " + dayWord + " ב-" + ev.time,
        body: answeredCount + " ענו · " + missing.length + " טרם ענו (מתוך " + players.length + ")",
        url, tag: "summary_" + teamId + "_" + ev.id,
      });
      total += r2.sent;
    }
  }
  return total;
}

// השעה הנוכחית בישראל (0-23)
function ilHour() {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false }).format(new Date()));
}

// ── תזכורת ארכוב למנהלת ──────────────────────────────────────────────────────
// אפי, 25.10.26: אחרי שאימון או משחק נגמרים, המנהלת מקבלת תזכורת לארכב — וכל
// שעה מחדש, עד שהאירוע אורכב (ארכוב = האירוע יוצא מרשימת events). התזכורת
// הראשונה חצי שעה אחרי הסיום (אפי, 28.12.26). אין לנו שעת סיום: מניחים שעה וחצי,
// כמו EVENT_MINUTES ב-src/lib/utils.js. לא בלילה (23:00–08:00), ולא על
// אירועים בני יותר משבועיים. tag קבוע לקבוצה: כל תזכורת מחליפה את הקודמת
// בטלפון במקום להיערם.
const ARCHIVE_AFTER_MIN = 90 + 30;
// בדיקה כל רבע שעה: ברבעים שבאמצע נשלחת רק תזכורת ראשונה, ובשעה העגולה גם
// החזרות — אבל לא פחות מ-45 דקות אחרי הראשונה. sinceMin = דקות מאז שהגיע זמנה.
const archiveFires = (sinceMin, onHour) => sinceMin >= 0 && (sinceMin < 15 || (onHour && sinceMin >= 45));
function archiveSince(e, today, nowMin) {
  if (e.date < today) return Infinity;
  const [h, m] = String(e.time || "00:00").split(":").map(Number);
  return nowMin - ((h || 0) * 60 + (m || 0) + ARCHIVE_AFTER_MIN);
}
const ARCHIVE_QUIET = (h) => h >= 23 || h < 8;
function ilMinutesNow() {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const get = (t) => Number((p.find((x) => x.type === t) || {}).value || 0);
  return get("hour") * 60 + get("minute");
}
async function remindArchive(teamId, onHour = true) {
  const events = await getTeamValue(teamId, "events", []);
  const today = ilDate(0), oldest = ilDate(-14), nowMin = Math.floor(ilMinutesNow() / 15) * 15;
  const due = (Array.isArray(events) ? events : []).filter((e) => {
    if (!e || e.cancelled || !e.date || e.date < oldest || e.date > today) return false;
    return archiveSince(e, today, nowMin) >= 0;
  });
  if (!due.some((e) => archiveFires(archiveSince(e, today, nowMin), onHour))) return 0;
  const admins = (await getTeamPushTokens(teamId)).filter((t) => hasRole(t, "admin"));
  if (!admins.length) return 0;
  const dm = (d) => { const [, mm, dd] = d.split("-"); return `${Number(dd)}.${Number(mm)}`; };
  const needsResult = (e) => e.type === "game" && !e.outcome;
  let title, body;
  if (due.length === 1) {
    const e = due[0];
    title = `🔒 ${evLabel(e)} ${dm(e.date)} מחכה לארכוב`;
    body = needsResult(e)
      ? "המשחק הסתיים — הזיני תוצאה וארכבי, כדי שהנוכחות תיכנס לסטטיסטיקה."
      : "האימון הסתיים — ארכבי אותו, כדי שהנוכחות תיכנס לסטטיסטיקה.";
  } else {
    title = `🔒 ${due.length} אירועים מחכים לארכוב`;
    body = due.map((e) => `${evLabel(e)} ${dm(e.date)}`).join(" · ") + " — ארכבי כדי שהנוכחות תיכנס לסטטיסטיקה.";
  }
  // ?open=archive — לחיצה פותחת ישר את לשונית האירועים בפאנל, שם כפתור הארכוב
  const r = await sendPush(admins, { title, body, url: "/?team=" + teamId + "&open=archive", tag: "archive_" + teamId });
  console.log("remindArchive " + teamId + " due=" + due.length + " admins=" + admins.length + " sent=" + r.sent);
  return r.sent;
}

// ── תזכורת מוקדמת למשחק: שבוע ו-3 ימים לפני (אפי, 21.11.26) ─────────────────
// משחק צריך זמן התארגנות — יום אחד לפני לא מספיק. בשעת תזכורת הערב של הקבוצה,
// למי שעוד לא ענתה על משחק שמתקיים בעוד 7 או 3 ימים. בשלב בדיקה — רק לחשבונות
// הבדיקה (player.ghost); EARLY_GAME_TEST_ONLY=false פותח לכולן.
const EARLY_GAME_TEST_ONLY = false; // נפתח לכולן עם גרסה 22 (21.11.26)
const EARLY_GAME_DAYS = [7, 3];
async function remindGamesEarly(teamId) {
  const events = await getTeamValue(teamId, "events", []);
  const players = (await getTeamValue(teamId, "players", [])).filter((p) => !p.viewer && (EARLY_GAME_TEST_ONLY ? p.ghost : !p.ghost));
  if (!players.length) return 0;
  let tokens = null, total = 0;
  for (const days of EARLY_GAME_DAYS) {
    const day = ilDate(days);
    const games = (Array.isArray(events) ? events : []).filter((e) => e && e.type === "game" && e.date === day && e.open !== false && !e.cancelled);
    for (const ev of games) {
      const att = await db.collection(`teams/${teamId}/attendance`).get();
      const answered = new Set();
      att.forEach((d) => { const rec = (d.data() || {})[String(ev.id)]; if (rec && rec.status) answered.add(String(d.id)); });
      const missing = new Set(players.filter((p) => !answered.has(String(p.id))).map((p) => String(p.id)));
      if (!missing.size) continue;
      if (!tokens) tokens = await getTeamPushTokens(teamId);
      const target = tokens.filter((t) => hasRole(t, "player") && missing.has(String(t.playerId)));
      const [, mm, dd] = ev.date.split("-");
      const when = days === 7 ? "בעוד שבוע" : `בעוד ${days} ימים`;
      const r = await sendPush(target, {
        title: `🏆 ${when} ${evLabel(ev)}`,
        body: `${Number(dd)}.${Number(mm)} · ${ev.time}${ev.location ? " · " + ev.location : ""} — מגיעה? לחצי לאישור ✅`,
        url: "/?team=" + teamId, tag: `early_${teamId}_${ev.id}_${days}`,
      });
      console.log(`remindGamesEarly ${teamId} ev=${ev.id} days=${days} missing=${missing.size} sent=${r.sent}`);
      total += r.sent;
    }
  }
  return total;
}

// רץ כל רבע שעה: ברבעים שבאמצע רק תזכורת הארכוב, ובשעה העגולה הכול.
// (לוח זמנים אחד ולא שניים — מעל 3 כאלה בחשבון עולים כסף.) בשעה העגולה בודק לכל קבוצה אם זו שעת התזכורת שלה (לפי ההגדרות שלה).
// ברירות מחדל: ערב-לפני 19:00 · בוקר-האירוע 10:00 · פעיל. המנהלת שולטת בטאב ההגדרות.
exports.eventRemindersHourly = onSchedule({ schedule: "0,15,30,45 * * * *", timeZone: TZ }, async (event) => {
  const hour = ilHour();
  // לפי השעה המתוכננת ולא השעון, כדי שעיכוב בהפעלה לא יכפיל או ידלג על תזכורות
  const planned = new Date((event && event.scheduleTime) || Date.now());
  const onHour = (Number.isNaN(planned.getTime()) ? new Date() : planned).getUTCMinutes() < 15;
  if (!onHour && ARCHIVE_QUIET(hour)) return;
  const teams = await activeTeams();
  let total = 0;
  for (const teamId of teams) {
    try {
      const st = (await getTeamValue(teamId, "settings", {})) || {};
      // תזכורת הארכוב למנהלת — לא תלויה בתזכורות לשחקניות
      if (!ARCHIVE_QUIET(hour) && st.archiveReminders !== false) {
        try { total += await remindArchive(teamId, onHour); } catch (e) { console.error("remindArchive team=" + teamId + ":", e); }
      }
      if (!onHour) continue;
      try { await syncTeamGcal(teamId); } catch (e) { console.error("syncTeamGcal hourly team=" + teamId + ":", e); }
      if (st.remindersEnabled === false) continue; // המנהלת כיבתה — מדלגים
      const eveningHour = Number.isFinite(Number(st.reminderEveningHour)) ? Number(st.reminderEveningHour) : 19;
      const morningHour = Number.isFinite(Number(st.reminderMorningHour)) ? Number(st.reminderMorningHour) : 10;
      if (hour === eveningHour) total += await remindTeam(teamId, "evening");
      if (hour === eveningHour) { try { total += await remindGamesEarly(teamId); } catch (e) { console.error("remindGamesEarly team=" + teamId + ":", e); } }
      if (hour === morningHour) total += await remindTeam(teamId, "morning");
    } catch (e) { console.error("remindersHourly team=" + teamId + ":", e); }
  }
  if (onHour || total) console.log("remindersHourly hour=" + hour + " sent=" + total);
});

// ── התראת דחיפה מיידית מהמנהלת ──────────────────────────────────────────────
// בלי playerId — לכל הקבוצה (ביטול אימון/משחק). עם playerId — רק למכשירים של
// אותה שחקנית, לעדכון אישי כמו תיקון סימון הגעה. הסינון בשרת ולא בלקוח:
// הלקוח לא רואה את הטוקנים בכלל, וזה גם לא היה נכון שיראה.
exports.notifyTeamPush = onCall(async (request) => {
  const { teamId, title, body, url, playerId } = request.data || {};
  if (!teamId || !title) throw new HttpsError("invalid-argument", "חסר teamId או title");
  await assertAdmin(request.auth, teamId);
  const all = await getTeamPushTokens(teamId);
  const tokens = playerId === undefined || playerId === null
    ? all
    : all.filter((t) => hasRole(t, "player") && String(t.playerId) === String(playerId));
  console.log(`notifyTeamPush team=${teamId} pid=${playerId ?? "all"} tokens=${tokens.length}/${all.length} title=${String(title).slice(0, 40)}`);
  const { sent } = await sendPush(tokens, {
    title: String(title).slice(0, 100),
    body: String(body || "").slice(0, 300),
    url: url || `/?team=${teamId}`,
    tag: `notify_${teamId}_${Date.now()}`,
  });
  return { ok: true, sent, targeted: tokens.length };
});

// ── התראת בדיקה שהשחקנית שולחת לעצמה ────────────────────────────────────────
// למה דרך השרת ולא showNotification מקומי: התראה מקומית מוכיחה רק שההרשאה
// ניתנה. המקרה שנשבר בשטח (5.9.26) היה טוקן שנדרס בשרת — הכרטיס הציג
// "פעיל", אף התראה לא הגיעה, ובדיקה מקומית הייתה עוברת בהצלחה ומטעה.
// כאן נבדק כל הצינור: טוקן רשום, FCM מוסר, ה-SW מציג.
exports.testPush = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "נדרשת התחברות");
  const { teamId, playerId } = request.data || {};
  if (!teamId || playerId === undefined) throw new HttpsError("invalid-argument", "חסר teamId/playerId");
  const pid = Number(playerId);
  // רק לעצמה — אחרת כל משתמשת מחוברת יכולה להקפיץ התראות לאחרות
  const mem = await db.doc(`teams/${teamId}/members/${request.auth.uid}`).get();
  if (!mem.exists || Number(mem.data().playerId) !== pid)
    throw new HttpsError("permission-denied", "לא השחקנית הזו");
  const all = await getTeamPushTokens(teamId);
  const tokens = all.filter((t) => hasRole(t, "player") && String(t.playerId) === String(pid));
  console.log(`testPush team=${teamId} pid=${pid} tokens=${tokens.length}/${all.length}`);
  if (!tokens.length) return { ok: false, reason: "no-tokens" };
  const { sent } = await sendPush(tokens, {
    title: "🏐 בדיקה — ההתראות עובדות!",
    body: "מעכשיו תקבלי תזכורת לפני כל אימון ומשחק.",
    url: `/?team=${teamId}`,
    tag: `test_${teamId}_${pid}_${Date.now()}`,
  });
  return { ok: true, sent, targeted: tokens.length };
});

// ── מי הפעילה התראות ומי לא (מנהלת בלבד) ────────────────────────────────────
// מחזיר ספירות בלבד, לא טוקנים: ללקוח אין שום סיבה לראות טוקן דחיפה של מישהי
// אחרת, וקריאה דרך פונקציה חוסכת גם פתיחה של pushTokens בכללי ה-Firestore.
exports.adminPushStatus = onCall(async (request) => {
  const { teamId } = request.data || {};
  if (!teamId) throw new HttpsError("invalid-argument", "חסר teamId");
  await assertAdmin(request.auth, teamId);

  const tokens = await getTeamPushTokens(teamId);
  const byPlayer = {};
  for (const t of tokens) {
    if (!hasRole(t, "player")) continue;
    if (t.playerId === undefined || t.playerId === null) continue;
    const k = String(t.playerId);
    const at = t.updatedAt || "";
    const prev = byPlayer[k];
    byPlayer[k] = {
      devices: (prev ? prev.devices : 0) + 1,
      updatedAt: prev && prev.updatedAt > at ? prev.updatedAt : at,
    };
  }
  return { ok: true, byPlayer, adminDevices: tokens.filter((t) => hasRole(t, "admin")).length };
});

// ── מייל תקציר שגיאות לבעל המוצר — כל שעה, רק אם יש שגיאות חדשות ──
// דורש RESEND_API_KEY ב-functions/.env (לא ב-git). בלעדיו — יוצא בשקט.
exports.errorDigest = onSchedule({ schedule: "0 * * * *", timeZone: TZ }, async () => {
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.log("errorDigest: RESEND_API_KEY not set - skipping"); return; }
  // סמן התקדמות: קוראים רק שגיאות חדשות מאז הריצה הקודמת
  const cursorRef = db.doc("system/errorDigest");
  const cursorSnap = await cursorRef.get();
  const lastTs = cursorSnap.exists ? (cursorSnap.data().lastTs || 0) : 0;
  const snap = await db.collection("errorLogs").where("ts", ">", lastTs).orderBy("ts", "desc").limit(200).get();
  if (snap.empty) return;
  const rows = snap.docs.map((d) => d.data());
  // קיבוץ לפי הודעה — באג אחד שקרה 50 פעם = שורה אחת עם מונה
  const groups = new Map();
  for (const r of rows) {
    const k = `${r.source}|${r.message}`;
    const g = groups.get(k) || { ...r, count: 0, teams: new Set() };
    g.count++; g.teams.add(r.teamId || "?");
    groups.set(k, g);
  }
  const srcLabel = { boundary: "קריסת מסך", promise: "א-סינכרונית", window: "כללית", probe: "בדיקה" };
  const items = [...groups.values()].sort((a, b) => b.count - a.count).map((g) =>
    `<li style="margin-bottom:10px"><b style="color:#b91c1c">${escapeHtml(g.message)}</b><br/>` +
    `<span style="color:#64748b;font-size:13px">${srcLabel[g.source] || g.source} · ${g.count} פעמים · קבוצות: ${[...g.teams].join(", ")}</span></li>`
  ).join("");
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif">` +
    `<h2>🏐 ${rows.length} שגיאות חדשות באפליקציית הכדורשת</h2><ul>${items}</ul>` +
    `<p style="color:#94a3b8;font-size:12px">פירוט מלא: לחיצה ארוכה על הלוגו ← סופר-אדמין ← שגיאות באפליקציה</p></div>`;
  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      from: "Volleyball App <onboarding@resend.dev>",
      to: [SUPER_ADMIN_EMAIL],
      subject: `🔴 ${rows.length} שגיאות חדשות — אפליקציית כדורשת`,
      html,
    }),
  });
  if (!resp.ok) { console.error("errorDigest resend failed:", resp.status, await resp.text()); return; }
  await cursorRef.set({ lastTs: rows[0].ts, updatedAt: new Date().toISOString() });
  console.log(`errorDigest: emailed ${rows.length} errors (${groups.size} groups)`);
});

function escapeHtml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ── זמני: אבחון push (יוסר אחרי ייצוב) ──
const { onRequest } = require("firebase-functions/https");
exports.debugPush = onRequest(async (req, res) => {
  // המפתח ב-functions/.env (לא ב-git — הריפו ציבורי). בלי מפתח מוגדר — חסום תמיד.
  if (!process.env.DEBUG_PUSH_KEY || req.query.key !== process.env.DEBUG_PUSH_KEY) { res.status(403).send("no"); return; }
  const teamId = req.query.team || "bibleumi";
  const tokens = await getTeamPushTokens(teamId);
  const evs = await eventsOn(teamId, ilDate(1));
  const out = { now_il_hour: ilHour(), tokens: tokens.map((t) => ({ roles: rolesOf(t), playerId: t.playerId, ua: (t.ua || "").slice(0, 60), updatedAt: t.updatedAt })), tomorrowEvents: evs.map((e) => ({ id: e.id, type: e.type, date: e.date, time: e.time, open: e.open, cancelled: !!e.cancelled })) };
  if (evs.length) {
    const { players, missing } = await nonResponders(teamId, evs[0].id);
    out.playersTotal = players.length;
    out.missing = missing.map((p) => ({ id: p.id, name: p.name }));
  }
  if (req.query.backup === "1") {
    out.backup = await runDailyBackup();
  }
  // ?pid=N מצמצם לשחקנית אחת — בלי זה כל בדיקה מקפיצה התראה לכל הקבוצה,
  // וזה מחיר גבוה מדי כדי לברר למה טלפון אחד לא מקבל.
  // ?dry=1 מאמת מול FCM בלי למסור כלום: אומר אם הטוקן חי, ומנקה אותו אם לא.
  if (req.query.send === "1" || req.query.dry === "1") {
    const pid = req.query.pid;
    const target = pid === undefined ? tokens : tokens.filter((t) => String(t.playerId) === String(pid));
    out.targeted = { pid: pid ?? "all", tokens: target.length };
    if (target.length) {
      out.testSend = await sendPush(target, {
        title: "🏐 בדיקת התראות",
        body: "אם את רואה את זה — התזכורות עובדות! 🎉",
        url: "/?team=" + teamId,
        tag: "test_" + Date.now(),
        dryRun: req.query.dry === "1",
      });
      out.testSend.dryRun = req.query.dry === "1";
    }
  }
  res.json(out);
});

// ── שלב 5: התראה לבעל המוצר על קבוצת ניסיון חדשה (הרשמה עצמית) ──────────────
// נקרא מהקליינט מיד אחרי יצירת קבוצת trial. מאמת שהקוראת היא בעלת הקבוצה,
// ושולח push לבעל המוצר (הטוקנים שלו רשומים כ-admin בקבוצת הבית) + מייל (אם Resend מוגדר).
exports.notifyNewTeam = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "נדרשת התחברות");
  const { teamId } = request.data || {};
  if (!teamId) throw new HttpsError("invalid-argument", "חסר teamId");
  const metaSnap = await db.doc(`teams/${teamId}/data/meta`).get();
  const meta = metaSnap.exists ? (metaSnap.data().value || {}) : {};
  if (meta.ownerUid !== request.auth.uid) throw new HttpsError("permission-denied", "לא בעלת הקבוצה");
  const st = await getTeamValue(teamId, "settings", {});
  const title = "🆕 קבוצת ניסיון חדשה נרשמה!";
  const body = `${(st && st.teamName) || teamId} · ${meta.ownerEmail || "?"} · קוד ${teamId}`;
  // push לכל טוקני ה-admin של קבוצת הבית (המכשירים של בעל המוצר)
  try {
    const homeTokens = (await getTeamPushTokens("bibleumi")).filter((t) => hasRole(t, "admin"));
    await sendPush(homeTokens, { title, body, url: "/?team=bibleumi", tag: "signup_" + teamId });
  } catch (e) { console.error("notifyNewTeam push:", e); }
  // מייל (אם RESEND_API_KEY מוגדר)
  try {
    const key = process.env.RESEND_API_KEY;
    if (key) {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({
          from: "Volleyball App <onboarding@resend.dev>",
          to: [SUPER_ADMIN_EMAIL],
          subject: title,
          html: `<div dir="rtl" style="font-family:Arial"><h2>${title}</h2><p>${body}</p><p>ניסיון עד: ${meta.trialEndsAt || "?"}</p></div>`,
        }),
      });
    }
  } catch (e) { console.error("notifyNewTeam mail:", e); }
  console.log("notifyNewTeam:", teamId, meta.ownerEmail);
  return { ok: true };
});

// ── איפוס פעילות קבוצה: נוכחות + ארכיון + תוצאות משחקים ─────────────────────
// למעבר מבדיקות לשימוש אמיתי. מוחק את מה שנצבר, ומשאיר את מה שבנית: שחקניות,
// חשבונותיהן, פרופילים, אירועים עתידיים, הגדרות, תמונות והודעות.
//
// שלושה מקומות, כי הנוכחות חיה בשלושה:
//   attendance/{playerId}  — אישורי ההגעה החיים
//   data/archive           — אירועים שאורכבו, ובתוכם צילום הנוכחות שמזין את הסטטיסטיקה
//   data/events            — outcome+result על משחקים שעדיין לא אורכבו
//
// הגיבוי היומי (dailyBackup) שומר snapshot מלא כל לילה ל-Cloud Storage, כך
// שהפעולה הזו הפיכה — בניגוד למחיקת קבוצה. מחזיר ספירה של מה שנמחק בפועל.
exports.adminResetTeamActivity = onCall(async (request) => {
  const { teamId } = request.data || {};
  if (!teamId) throw new HttpsError("invalid-argument", "חסר teamId");
  const email = ((request.auth && request.auth.token && request.auth.token.email) || "").toLowerCase();
  if (email !== SUPER_ADMIN_EMAIL) throw new HttpsError("permission-denied", "פעולה לבעל המוצר בלבד");

  const archive = await getTeamValue(teamId, "archive", []);
  const events = await getTeamValue(teamId, "events", []);
  const attSnap = await db.collection(`teams/${teamId}/attendance`).get();

  const cleared = {
    archived: archive.length,
    attendanceDocs: attSnap.size,
    results: events.filter((e) => e.outcome || e.result).length,
  };

  await Promise.all(attSnap.docs.map((d) => d.ref.delete()));
  await db.doc(`teams/${teamId}/data/archive`).set({ value: [] });
  // strip the result off the events, keep the events themselves
  const stripped = events.map(({ outcome, result, ...rest }) => rest);
  await db.doc(`teams/${teamId}/data/events`).set({ value: stripped });

  // the join-notification markers too, so a re-run of the test notifies again
  const markers = await db.collection(`teams/${teamId}/data`).get();
  await Promise.all(
    markers.docs.filter((d) => d.id.startsWith("joinNotified_")).map((d) => d.ref.delete())
  );

  console.log("adminResetTeamActivity:", teamId, JSON.stringify(cleared));
  return { ok: true, ...cleared };
});

// ── שחקנית סיימה הרשמה ונכנסה בפעם הראשונה → push למנהלת הקבוצה ─────────────
// נקרא פעם אחת, מיד אחרי completeSetup בצד הלקוח. השרת הוא זה שמחליט למי
// לשלוח (מנהלות הקבוצה) ואיזה שם להציג — הלקוח לא יכול לזייף אף אחד מהם.
//
// ההגנה מפני קריאה חוזרת יושבת כאן ולא בלקוח: מסמך-סימון פר-שחקנית. בלי זה
// כל רענון בזמן ההרשמה, או שחקנית שנכנסת מחדש אחרי מחיקת האפליקציה, היו
// מקפיצים התראה נוספת.
exports.notifyPlayerJoined = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "נדרשת התחברות");
  const { teamId, playerId } = request.data || {};
  if (!teamId || playerId === undefined) throw new HttpsError("invalid-argument", "חסר teamId/playerId");
  const pid = Number(playerId);

  // הקוראת חייבת להיות אותה שחקנית — נבדק מול מסמך החברות שנכתב בכניסה.
  const mem = await db.doc(`teams/${teamId}/members/${request.auth.uid}`).get();
  if (!mem.exists || Number(mem.data().playerId) !== pid)
    throw new HttpsError("permission-denied", "לא השחקנית הזו");

  const marker = db.doc(`teams/${teamId}/data/joinNotified_${pid}`);
  if ((await marker.get()).exists) return { ok: true, skipped: "already-sent" };
  await marker.set({ value: { at: new Date().toISOString() } });

  const players = await getTeamValue(teamId, "players", []);
  const name = (players.find((p) => Number(p.id) === pid) || {}).name || "שחקנית";
  const st = await getTeamValue(teamId, "settings", {});
  const total = players.length;

  const title = "👋 שחקנית חדשה נכנסה לראשונה";
  const body = `${name} השלימה הרשמה ל${(st && st.teamName) || teamId} · ${total} שחקניות בקבוצה`;
  try {
    const admins = (await getTeamPushTokens(teamId)).filter((t) => hasRole(t, "admin"));
    const r = await sendPush(admins, { title, body, url: `/?team=${teamId}`, tag: "join_" + pid });
    console.log("notifyPlayerJoined:", teamId, pid, name, "sent=" + r.sent, "admins=" + admins.length);
    return { ok: true, sent: r.sent };
  } catch (e) {
    console.error("notifyPlayerJoined push:", e);
    return { ok: true, sent: 0 };
  }
});

// ── התראות למנהלת על פעילות שחקניות: כניסה + אישור/דחיית הגעה ────────────────
// המנהלת רוצה לדעת בזמן אמת מי נכנסה ומי ענתה, בלי לפתוח את האפליקציה.
// שתי בקרות מונעות הצפה, כי אלה ההתראות התכופות ביותר במערכת:
//   1. מתגים ב-settings (pingLogins / pingRsvp) — כל מנהלת יכולה להשתיק.
//   2. חלון צינון בשרת — רענון דף, mount כפול של React או לחיצה כפולה על
//      "אני מגיעה" לא הופכים לשתי התראות.
// שינוי דעה (מגיעה → לא מגיעה) עובר את הצינון בכוונה: זה מידע חדש למנהלת.
const PING_COOLDOWN_MS = { login: 3 * 60 * 1000, rsvp: 20 * 1000 };

// ספירת מגיעות/לא/טרם ענו לאירוע — נשלחת בגוף ההתראה כדי שהמנהלת תדע איפה
// הדברים עומדים בלי לפתוח את האפליקציה.
async function attendanceTally(teamId, eventId) {
  const players = (await getTeamValue(teamId, "players", [])).filter(p => !p.viewer && !p.ghost);
  const att = await db.collection(`teams/${teamId}/attendance`).get();
  const byPid = new Map();
  att.forEach((d) => {
    const rec = (d.data() || {})[String(eventId)];
    if (rec && rec.status) byPid.set(String(d.id), rec.status);
  });
  let coming = 0, notcoming = 0;
  for (const p of players) {
    const s = byPid.get(String(p.id));
    if (s === "coming") coming++;
    else if (s === "notcoming") notcoming++;
  }
  return { coming, notcoming, pending: players.length - coming - notcoming };
}

exports.notifyPlayerActivity = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "נדרשת התחברות");
  const { teamId, playerId, kind, eventId, status } = request.data || {};
  if (!teamId || playerId === undefined) throw new HttpsError("invalid-argument", "חסר teamId/playerId");
  if (kind !== "login" && kind !== "rsvp") throw new HttpsError("invalid-argument", "kind לא חוקי");
  const pid = Number(playerId);

  // הקוראת חייבת להיות אותה שחקנית — אותה בדיקה כמו ב-notifyPlayerJoined.
  // בלעדיה כל משתמשת מחוברת יכולה לזייף התראות בשם אחרת.
  const mem = await db.doc(`teams/${teamId}/members/${request.auth.uid}`).get();
  if (!mem.exists || Number(mem.data().playerId) !== pid)
    throw new HttpsError("permission-denied", "לא השחקנית הזו");

  // חשבון בדיקה (ghost) לא מקפיץ התראות למנהלת — לא על כניסה ולא על אישור
  // הגעה. בדיקות חוזרות היו ממלאות את המגש בהתראות שאין מאחוריהן שחקנית.
  const players = await getTeamValue(teamId, "players", []);
  const me = players.find((p) => Number(p.id) === pid) || {};
  if (me.ghost) return { ok: true, skipped: "ghost" };
  // מנהלת שנכנסת לחשבון השחקנית שלה (מירי) — בלי התראת כניסה: היא עצמה בין
  // מקבלות ההתראה, ואין למי לבשר שהמנהלת פתחה את האפליקציה. אישור הגעה שלה
  // כן נשלח, כמו של כל שחקנית.
  if (kind === "login" && me.manager) return { ok: true, skipped: "manager" };

  const st = await getTeamValue(teamId, "settings", {});
  const on = kind === "login" ? st.pingLogins !== false : st.pingRsvp !== false;
  if (!on) return { ok: true, skipped: "off" };

  // צינון: אותה חתימה בתוך החלון = אותה פעולה, לא שולחים שוב.
  const sig = kind === "rsvp" ? `${eventId}:${status}` : "login";
  const marker = db.doc(`teams/${teamId}/data/ping_${kind}_${pid}`);
  const prev = await marker.get();
  const prevVal = prev.exists ? (prev.data().value || {}) : {};
  const age = prevVal.at ? Date.now() - new Date(prevVal.at).getTime() : Infinity;
  if (prevVal.sig === sig && age < PING_COOLDOWN_MS[kind]) return { ok: true, skipped: "cooldown" };
  await marker.set({ value: { at: new Date().toISOString(), sig } });

  const name = me.name || "שחקנית";
  const teamName = (st && st.teamName) || teamId;

  let title, body, tag;
  if (kind === "login") {
    const hm = new Date().toLocaleTimeString("he-IL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
    title = `👤 ${name} נכנסה לאפליקציה`;
    body = `${teamName} · ${hm}`;
    tag = `login_${pid}`; // כניסה חוזרת של אותה שחקנית מחליפה את הקודמת במגש
  } else {
    const events = await getTeamValue(teamId, "events", []);
    const ev = (Array.isArray(events) ? events : []).find((e) => String(e.id) === String(eventId));
    const yes = status === "coming";
    title = yes ? `✅ ${name} אישרה הגעה` : `❌ ${name} לא מגיעה`;
    const when = ev && ev.date ? ev.date.split("-").reverse().slice(0, 2).join(".") : "";
    const where = ev ? `${evLabel(ev)} ${when}${ev.time ? " " + ev.time : ""}` : "האירוע הקרוב";
    const t = await attendanceTally(teamId, eventId);
    body = `${where} · ${t.coming} מגיעות, ${t.notcoming} לא, ${t.pending} טרם ענו`;
    tag = `rsvp_${eventId}_${pid}`; // שחקנית ששינתה דעה מחליפה את השורה שלה, לא מוסיפה
  }

  try {
    const admins = (await getTeamPushTokens(teamId)).filter((t) => hasRole(t, "admin"));
    const r = await sendPush(admins, { title, body, url: `/?team=${teamId}`, tag });
    console.log(`notifyPlayerActivity ${kind} team=${teamId} pid=${pid} sent=${r.sent} admins=${admins.length}`);
    return { ok: true, sent: r.sent };
  } catch (e) {
    console.error("notifyPlayerActivity push:", e);
    return { ok: true, sent: 0 };
  }
});

// ── שלב 5: גיבוי יומי — snapshot JSON מלא של כל קבוצה ל-Cloud Storage ─────────
// נשמר תחת backups/YYYY-MM-DD/{teamId}.json בדלי ברירת-המחדל של הפרויקט (פרטי —
// נגיש רק לבעלי הפרויקט). שחזור = הורדת הקובץ מהקונסולה וכתיבה חזרה. שמירה: 30 יום.
const BACKUP_SUBS = ["attendance", "profiles", "secrets", "members", "polls", "applause", "personalNotifs", "pushTokens"];

async function runDailyBackup() {
  const bucket = admin.storage().bucket();
  const date = ilDate(0);
  const teamsSnap = await db.collection("teamIndex").get();
  const teamIds = teamsSnap.docs.map((d) => d.id);
  let teams = 0;
  for (const teamId of teamIds) {
    try {
      const dump = { teamId, backedUpAt: new Date().toISOString(), data: {}, sub: {} };
      const dataSnap = await db.collection(`teams/${teamId}/data`).get();
      dataSnap.forEach((d) => { dump.data[d.id] = d.data(); });
      for (const c of BACKUP_SUBS) {
        const s = await db.collection(`teams/${teamId}/${c}`).get();
        dump.sub[c] = {};
        s.forEach((d) => { dump.sub[c][d.id] = d.data(); });
      }
      // צ'אט: 300 ההודעות האחרונות מספיקות לגיבוי
      const chat = await db.collection(`teams/${teamId}/chat`).orderBy("ts", "desc").limit(300).get();
      dump.sub.chat = {};
      chat.forEach((d) => { dump.sub.chat[d.id] = d.data(); });
      await bucket.file(`backups/${date}/${teamId}.json`).save(JSON.stringify(dump), { contentType: "application/json" });
      teams++;
    } catch (e) { console.error("backup team " + teamId + ":", e); }
  }
  // אוספים גלובליים
  try {
    const g = { backedUpAt: new Date().toISOString() };
    for (const coll of ["users", "invites", "teamIndex", "joinRequests", "errorLogs"]) {
      const s = await db.collection(coll).limit(500).get();
      g[coll] = {};
      s.forEach((d) => { g[coll][d.id] = d.data(); });
    }
    await bucket.file(`backups/${date}/_global.json`).save(JSON.stringify(g), { contentType: "application/json" });
  } catch (e) { console.error("backup globals:", e); }
  // שמירת 30 יום — מוחקים תיקיות ישנות
  let pruned = 0;
  try {
    const cutoff = ilDate(-30);
    const [files] = await bucket.getFiles({ prefix: "backups/" });
    for (const f of files) {
      const m = f.name.match(/^backups\/(\d{4}-\d{2}-\d{2})\//);
      if (m && m[1] < cutoff) { await f.delete().catch(() => {}); pruned++; }
    }
  } catch (e) { console.error("backup prune:", e); }
  console.log(`dailyBackup date=${date} teams=${teams} pruned=${pruned}`);
  return { date, teams, pruned };
}

// 03:00 לפנות בוקר שעון ישראל, כל יום
exports.dailyBackup = onSchedule({ schedule: "0 3 * * *", timeZone: TZ, memory: "512MiB", timeoutSeconds: 300 }, runDailyBackup);


// ═══════════════════════════════════════════════════════════════════════════════
// לוח השנה של הטלפון — מנוי ICS (אפי, 21.11.26)
// ═══════════════════════════════════════════════════════════════════════════════
// שחקנית לוחצת פעם אחת "הוספה ללוח השנה", והיומן של הטלפון נרשם כמנוי לכתובת
// הזו: כל האימונים והמשחקים, גם אלה שייקבעו בעתיד, וביטול/שינוי מתעדכנים לבד
// (גוגל מרעננת מנויים פעם בכמה שעות; אייפון לפי ההגדרה שלו).
// בפיד אין שום פרט אישי — רק מועד, סוג, יריבה ואולם. הכתובת מוגנת בטוקן אקראי
// לקבוצה (teams/{t}/data/calendarFeed), שרק חברה בקבוצה מקבלת (calendarLink).
const CAL_FN_URL = "https://us-central1-volleyball-team-app-e1a2f.cloudfunctions.net/calendarFeed";
const APP_URL = "https://volleyball-team-app-green.vercel.app";

async function calendarToken(teamId) {
  const ref = db.doc(`teams/${teamId}/data/calendarFeed`);
  const snap = await ref.get();
  const cur = snap.exists ? (snap.data().value || {}) : {};
  if (cur.token) return cur.token;
  const token = require("crypto").randomBytes(18).toString("base64url");
  await ref.set({ value: { token, createdAt: new Date().toISOString() } });
  return token;
}

// ── לחיצה על באנר האפליקציות (אפי, 30.11.26) ──────────────────────────────
// אפי רוצה לדעת מי לחצה: נרשם ב-teams/{t}/promoClicks/{מי} (נקרא רק בפאנל
// הבעלים) ונשלח push למכשיר של אפי — המכשיר שמחובר לחשבון הבדיקה (ghost),
// כי לטוקנים אין מייל ואין דרך אחרת לזהות את הטלפון שלו. מירי לא מקבלת.
// השם נקבע בשרת לפי members/{uid} — לא לפי מה שהלקוח שולח.
const PROMO_APPS = { cf: "CartFlow", mk: "המטבח שלי" };
const PROMO_BANNER = { cf: "באנר הקניות", mk: "באנר המתכונים" }; // אפי: שיהיה ברור על איזה באנר
const PROMO_ICON = { cf: "🛒", mk: "🍳" };
exports.promoClick = onCall(async (request) => {
  const { teamId, app } = request.data || {};
  if (!teamId || !SAFE_ID.test(String(teamId)) || !PROMO_APPS[app]) throw new HttpsError("invalid-argument", "בקשה לא חוקית");
  const uid = request.auth ? request.auth.uid : null;
  // מי לחצה: קודם לפי החשבון המחובר (members/{uid}); אם אין כזה — לפי השחקנית
  // שהמכשיר זוכר. נחוץ כי במכשיר של אפי (וכל מנהלת) מחובר חשבון Google של
  // המנהל, בלי members, ואז גם חשבון הבדיקה נרשם כ"מישהי שלא בחרה שם".
  let pl = null;
  const players = await getTeamValue(teamId, "players", []);
  const byId = (pid) => players.find((p) => Number(p.id) === Number(pid)) || null;
  if (uid) {
    const mem = await db.doc(`teams/${teamId}/members/${uid}`).get();
    if (mem.exists) pl = byId(mem.data().playerId);
  }
  const claimed = request.data && request.data.playerId;
  if (!pl && claimed !== null && claimed !== undefined && claimed !== "") pl = byId(claimed);
  // חשבון הבדיקה (של אפי) לא נספר ולא מקפיץ התראה (אפי, 30.11.26)
  if (pl && pl.ghost) return { ok: true, skipped: "ghost" };
  const key = pl ? `p${pl.id}` : `anon_${uid || "x"}`;
  const name = pl ? pl.name : "מישהי שעוד לא בחרה שם";
  const ref = db.doc(`teams/${teamId}/promoClicks/${key}`);
  const now = Date.now();
  let fresh = true;
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    const prev = cur.exists ? cur.data() : {};
    // לחיצה כפולה / חזרה מהירה לאותו באנר בתוך דקה = לחיצה אחת
    if (prev.lastApp === app && prev.last && now - prev.last < 60000) { fresh = false; return; }
    tx.set(ref, { playerId: pl ? pl.id : null, name, ghost: !!(pl && pl.ghost),
      first: prev.first || now, last: now, lastApp: app,
      cf: (prev.cf || 0) + (app === "cf" ? 1 : 0), mk: (prev.mk || 0) + (app === "mk" ? 1 : 0) });
  });
  if (!fresh) return { ok: true, skipped: "repeat" };
  try {
    const players = await getTeamValue(teamId, "players", []);
    const ghostIds = new Set(players.filter((p) => p.ghost).map((p) => String(p.id)));
    const owner = (await getTeamPushTokens(teamId)).filter((t) => hasRole(t, "player") && ghostIds.has(String(t.playerId)));
    const hm = new Date().toLocaleTimeString("he-IL", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
    const r = await sendPush(owner, {
      title: `${PROMO_ICON[app]} ${name}${pl && pl.ghost ? " (בדיקה)" : ""} לחצה על ${PROMO_BANNER[app]}`,
      body: `${PROMO_APPS[app]} · ${hm}`,
      url: `/?team=${teamId}`,
      tag: `promo_${key}`,
    });
    console.log(`promoClick team=${teamId} who=${key} app=${app} sent=${r.sent}/${owner.length}`);
  } catch (e) { console.error("promoClick push:", e); }
  return { ok: true };
});

exports.calendarLink = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "נדרשת התחברות");
  const { teamId } = request.data || {};
  if (!teamId || !/^[^/]+$/.test(String(teamId))) throw new HttpsError("invalid-argument", "teamId לא חוקי");
  const mem = await db.doc(`teams/${teamId}/members/${request.auth.uid}`).get();
  if (!mem.exists) await assertAdmin(request.auth, teamId); // לא חברה — רק מנהלת עוברת
  // מי פתחה את חלון היומן (אפי, 21.11.26) — מסמך לכל משתמשת, נקרא רק בפאנל הבעלים.
  // הצלחה עצמה לא ניתנת למדידה (גוגל לא מגלה מי הצטרפה ליומן ציבורי).
  try {
    const pid = mem.exists ? mem.data().playerId : null;
    const pl = pid != null ? (await getTeamValue(teamId, "players", [])).find((p) => Number(p.id) === Number(pid)) : null;
    const platform = ["ios", "android"].includes(String((request.data || {}).platform)) ? String(request.data.platform) : "other";
    const ref = db.doc(`teams/${teamId}/calendarOpens/${request.auth.uid}`);
    const now = Date.now();
    await db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      const prev = cur.exists ? cur.data() : {};
      // חשבון מנהל (Google) אין לו שחקנית — מציגים "מנהל/ת" עם המייל, כדי שיהיה ברור מי זה
      const email = (request.auth.token && request.auth.token.email) || "";
      const label = pl ? pl.name : `מנהל/ת${email ? " · " + email : ""}`;
      tx.set(ref, { playerId: pid ?? null, name: label, ghost: !!(pl && pl.ghost), platform,
        first: prev.first || now, last: now, count: (prev.count || 0) + 1 });
    });
  } catch (e) { console.error("calendarOpens log:", e); }
  const token = await calendarToken(teamId);
  const https = `${CAL_FN_URL}?team=${encodeURIComponent(teamId)}&k=${token}`;
  // יומן Google של הקבוצה (לאנדרואיד) — נוצר בבקשה הראשונה ומסונכרן מיד
  let google = null;
  try {
    const calId = await teamGcal(teamId, true);
    google = gcalCid(calId);
    await syncTeamGcal(teamId).catch((e) => console.error("calendarLink first sync:", e));
  } catch (e) { console.error("calendarLink gcal:", e); }
  return { https, webcal: https.replace(/^https:/, "webcal:"), google };
});

// שעה מקומית בישראל → UTC (נכון גם במעברי שעון קיץ/חורף)
function ilToUtc(dateStr, timeStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = String(timeStr || "00:00").split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh || 0, mm || 0);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date(guess)).reduce((o, p) => (o[p.type] = p.value, o), {});
  const asIl = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return new Date(guess - (asIl - guess));
}
const icsDate = (dt) => dt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
// שורות ICS מוגבלות ל-75 בתים; עברית היא 2 בתים לתו, אז קופלים לפי בתים
function fold(line) {
  const out = []; let cur = ""; let bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

exports.calendarFeed = require("firebase-functions/https").onRequest(async (req, res) => {
  const teamId = String(req.query.team || "");
  const k = String(req.query.k || "");
  if (!teamId || !/^[^/]+$/.test(teamId) || !k) { res.status(400).send("bad request"); return; }
  const tokSnap = await db.doc(`teams/${teamId}/data/calendarFeed`).get();
  const tok = tokSnap.exists ? (tokSnap.data().value || {}).token : null;
  if (!tok || tok !== k) { res.status(403).send("forbidden"); return; }

  const [events, archive, settings] = await Promise.all([
    getTeamValue(teamId, "events", []), getTeamValue(teamId, "archive", []), getTeamValue(teamId, "settings", {}),
  ]);
  const teamName = (settings && settings.teamName) || "הקבוצה";
  const since = ilDate(-60);
  const all = [...(Array.isArray(archive) ? archive : []), ...(Array.isArray(events) ? events : [])]
    .filter((e) => e && e.date && e.date >= since);
  // ?event=<id> — אירוע בודד כקובץ, לכפתור "הוספה ליומן" (אייפון פותח אותו כ"הוסף אירוע")
  const one = req.query.event ? String(req.query.event) : null;
  const list = one ? all.filter((e) => String(e.id) === one) : all;
  if (one && !list.length) { res.status(404).send("not found"); return; }
  const seen = new Set();
  const stamp = icsDate(new Date());
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//volleyball-team-app//calendar//HE", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText("🏐 " + teamName)}`, "X-WR-TIMEZONE:Asia/Jerusalem",
    "REFRESH-INTERVAL;VALUE=DURATION:PT3H", "X-PUBLISHED-TTL:PT3H",
  ];
  for (const e of list) {
    const uid = `${teamId}-${e.id}@volleyball-team-app`;
    if (seen.has(uid)) continue; // אירוע שאורכב ועדיין ברשימה — פעם אחת
    seen.add(uid);
    const start = ilToUtc(e.date, e.time);
    const end = new Date(start.getTime() + 2 * 3600 * 1000);
    const isGame = e.type === "game";
    const title = (e.cancelled ? "❌ בוטל: " : "") + (isGame ? `🏆 משחק${e.opponent ? " מול " + e.opponent : ""}` : "🏐 אימון כדורשת");
    const desc = [e.note, `${teamName}`, `אישור הגעה באפליקציה: ${APP_URL}/?team=${teamId}`].filter(Boolean).join("\n");
    lines.push("BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${stamp}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`,
      `SUMMARY:${icsText(title)}`, e.location ? `LOCATION:${icsText(e.location)}` : null, `DESCRIPTION:${icsText(desc)}`,
      `STATUS:${e.cancelled ? "CANCELLED" : "CONFIRMED"}`, "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  res.set("Content-Type", "text/calendar; charset=utf-8");
  if (one) res.set("Content-Disposition", `inline; filename="event-${one}.ics"`);
  res.set("Cache-Control", "public, max-age=900");
  res.send(lines.filter(Boolean).map(fold).join("\r\n") + "\r\n");
});

// ═══════════════════════════════════════════════════════════════════════════════
// יומן Google של הקבוצה (אפי, 21.11.26)
// ═══════════════════════════════════════════════════════════════════════════════
// באנדרואיד, מנוי ICS לא נוסף מהטלפון (יומן Google מוסיף כתובת URL רק באתר
// המחשב) ומתרענן לאט. במקומו: יומן אמיתי אצל גוגל, בבעלות חשבון השירות של
// הפונקציות, ציבורי לקריאה (אפי אישר: מועד, סוג, יריבה ואולם — בלי שחקניות ובלי
// הערות). קישור ?cid= פותח באפליקציית יומן Google חלון "לצרף לחשבון" — נבדק
// בטלפון של אפי, כולל יומן סמסונג. כל שינוי ב-events/archive/settings מסונכרן
// מיד (onDocumentWritten), ועוד מעבר פעם בשעה ליתר ביטחון.
// היומן נוצר רק כשמישהי מבקשת את הקישור (calendarLink); עד אז אין סנכרון.
const GCAL_API = "https://www.googleapis.com/calendar/v3";
async function gcalHeaders() {
  const r = await fetch("http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token?scopes=https://www.googleapis.com/auth/calendar", { headers: { "Metadata-Flavor": "Google" } });
  if (!r.ok) throw new Error("gcal token " + r.status);
  const t = (await r.json()).access_token;
  return { authorization: "Bearer " + t, "content-type": "application/json" };
}
async function gcalFetch(H, path, opts = {}) {
  const r = await fetch(GCAL_API + path, { ...opts, headers: H });
  const text = await r.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: r.status, ok: r.ok, body };
}
const gcalCid = (id) => "https://calendar.google.com/calendar/u/0?cid=" + Buffer.from(id).toString("base64").replace(/=+$/, "");
// מזהה אירוע יציב: base32hex (a-v, 0-9) — hex של מזהה האירוע באפליקציה
const gcalEventId = (ev) => "vb" + Buffer.from(String(ev.id)).toString("hex");

// היומן של הקבוצה; create=true יוצר אותו אם אין. נעילה ב-create() כדי שלא ייווצרו שניים.
async function teamGcal(teamId, create) {
  const ref = db.doc(`teams/${teamId}/data/googleCalendar`);
  for (let i = 0; i < 6; i++) {
    const snap = await ref.get(); // שגיאת קריאה נזרקת — לא יוצרים כלום
    const cur = snap.exists ? (snap.data().value || {}) : null;
    if (cur && cur.id) return cur.id;
    if (!create) return null;
    if (!snap.exists) {
      try { await ref.create({ value: { creating: new Date().toISOString() } }); }
      catch { continue; } // מישהו אחר התחיל ממש עכשיו
      try {
        const settings = await getTeamValue(teamId, "settings", {});
        const H = await gcalHeaders();
        const cal = await gcalFetch(H, "/calendars", { method: "POST", body: JSON.stringify({ summary: "🏐 " + ((settings && settings.teamName) || "הקבוצה"), timeZone: TZ }) });
        if (!cal.ok || !cal.body.id) throw new Error("create calendar " + cal.status + " " + JSON.stringify(cal.body).slice(0, 200));
        const acl = await gcalFetch(H, "/calendars/" + encodeURIComponent(cal.body.id) + "/acl", { method: "POST", body: JSON.stringify({ role: "reader", scope: { type: "default" } }) });
        if (!acl.ok) throw new Error("acl " + acl.status);
        await ref.set({ value: { id: cal.body.id, createdAt: new Date().toISOString() } });
        return cal.body.id;
      } catch (e) { await ref.delete().catch(() => {}); throw e; }
    }
    await new Promise((r) => setTimeout(r, 1500)); // בתהליך יצירה אצל מישהו אחר
  }
  throw new Error("team calendar busy");
}

async function syncTeamGcal(teamId) {
  const calId = await teamGcal(teamId, false);
  if (!calId) return { skipped: true };
  // קריאה מלאה ומוצלחת לפני כל כתיבה; מסמך אירועים שלא קיים = לא נוגעים ביומן
  const [evSnap, arSnap, settings] = await Promise.all([
    db.doc(`teams/${teamId}/data/events`).get(), db.doc(`teams/${teamId}/data/archive`).get(), getTeamValue(teamId, "settings", {}),
  ]);
  if (!evSnap.exists) return { skipped: "no events doc" };
  const events = evSnap.data().value, archive = arSnap.exists ? arSnap.data().value : [];
  if (!Array.isArray(events)) return { skipped: "events not array" };
  const teamName = (settings && settings.teamName) || "הקבוצה";
  // כתובת האולם באירוע — כפתור ניווט מתוך היומן (אפי, 22.11.26). אותה רשימה כמו src/lib/halls.js
  const HALLS = [["צבי שפירא", "הצבי 5, תל אביב"], ["בליך", "המאה ואחד 24, רמת גן"], ["ברנר", "אליעזר פרידמן 10, פתח תקווה"], ["בגין", "רפאל איתן 33, רמת גן"], ["טבע", "הרצל 155, תל אביב"]];
  const withAddress = (loc) => { const s = String(loc || ""); const h = s && HALLS.find(([k]) => s.includes(k)); return h ? `${s}, ${h[1]}` : s; };
  const since = ilDate(-60), today = ilDate(0);
  const want = new Map();
  for (const e of [...(Array.isArray(archive) ? archive : []), ...events]) {
    if (!e || !e.date || !e.id || e.date < since) continue;
    const start = ilToUtc(e.date, e.time);
    const end = new Date(start.getTime() + 2 * 3600 * 1000);
    const isGame = e.type === "game";
    want.set(gcalEventId(e), {
      summary: (e.cancelled ? "❌ בוטל: " : "") + (isGame ? `🏆 משחק${e.opponent ? " מול " + e.opponent : ""}` : "🏐 אימון כדורשת"),
      location: withAddress(e.location),
      description: `${teamName}\nאישור הגעה באפליקציה: ${APP_URL}/?team=${teamId}`,
      start: { dateTime: start.toISOString(), timeZone: TZ }, end: { dateTime: end.toISOString(), timeZone: TZ },
      status: "confirmed", transparency: "opaque",
    });
  }
  const H = await gcalHeaders();
  const enc = encodeURIComponent(calId);
  const have = new Map();
  let pageToken = "";
  do {
    const r = await gcalFetch(H, `/calendars/${enc}/events?maxResults=2500&showDeleted=false${pageToken ? "&pageToken=" + pageToken : ""}`);
    if (!r.ok) throw new Error("list " + r.status); // בלי רשימה תקינה — לא כותבים ולא מוחקים
    for (const it of r.body.items || []) have.set(it.id, it);
    pageToken = r.body.nextPageToken || "";
  } while (pageToken);

  const same = (a, b) => a && (a.summary || "") === b.summary && (a.location || "") === b.location && (a.description || "") === b.description
    && new Date(a.start && a.start.dateTime).getTime() === new Date(b.start.dateTime).getTime()
    && new Date(a.end && a.end.dateTime).getTime() === new Date(b.end.dateTime).getTime();
  let ins = 0, upd = 0, del = 0;
  for (const [id, body] of want) {
    const cur = have.get(id);
    if (same(cur, body)) continue;
    if (cur) {
      const r = await gcalFetch(H, `/calendars/${enc}/events/${id}`, { method: "PUT", body: JSON.stringify(body) });
      if (!r.ok) console.error("gcal update", id, r.status); else upd++;
    } else {
      let r = await gcalFetch(H, `/calendars/${enc}/events`, { method: "POST", body: JSON.stringify({ id, ...body }) });
      if (r.status === 409) r = await gcalFetch(H, `/calendars/${enc}/events/${id}`, { method: "PUT", body: JSON.stringify(body) }); // נמחק בעבר — משחזרים
      if (!r.ok) console.error("gcal insert", id, r.status, JSON.stringify(r.body).slice(0, 200)); else ins++;
    }
  }
  // אירוע עתידי שנמחק מהאפליקציה יורד מהיומן; עבר נשאר לתיעוד
  for (const [id, it] of have) {
    if (want.has(id) || !id.startsWith("vb")) continue;
    const d = String((it.start && (it.start.dateTime || it.start.date)) || "").slice(0, 10);
    if (d && d < today) continue;
    const r = await gcalFetch(H, `/calendars/${enc}/events/${id}`, { method: "DELETE" });
    if (r.ok || r.status === 410) del++; else console.error("gcal delete", id, r.status);
  }
  console.log(`syncTeamGcal ${teamId} want=${want.size} have=${have.size} ins=${ins} upd=${upd} del=${del}`);
  return { ins, upd, del };
}

exports.gcalOnTeamData = require("firebase-functions/firestore").onDocumentWritten("teams/{teamId}/data/{key}", async (event) => {
  const { teamId, key } = event.params;
  if (!["events", "archive", "settings"].includes(key)) return;
  try { await syncTeamGcal(teamId); } catch (e) { console.error("gcalOnTeamData " + teamId + ":", e); }
});
