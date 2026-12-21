// שידור חי ממשחקים (אפי, 21.12.26) — סקיצה: https://claude.ai/artifact/RFnxVKdD2oM7zeDUnCWzYh
// משדרים ביוטיוב מהטלפון כ"לא רשום"; האפליקציה רק מחזיקה את הקישור על האירוע:
//   ev.live = { url, startedAt, by, endedAt?, unlistedOk? }
// הארכוב מעתיק את כל שדות האירוע, ולכן הקישור עובר לארכיון לבד.
// יוטיוב שומר את ההקלטה כ"פרטית" — היא מוצגת בארכיון רק אחרי שהמנהלת סימנה
// שהחליפה ל"לא רשום" (unlistedOk), אחרת השחקניות היו רואות "סרטון פרטי".
import { auth } from "../firebase";
import { SUPER_ADMIN_EMAIL } from "./constants";

// בטסט: מסך הניהול רק לאפי, הצפייה רק לחשבון הטסט (ghost) ולאפי. בלי התראה לקבוצה.
export const LIVE_FOR_ALL = false;

export const isOwner = () => (auth.currentUser?.email || "").toLowerCase() === SUPER_ADMIN_EMAIL;
export const liveAdminVisible = () => LIVE_FOR_ALL || isOwner();
export const liveViewVisible = (me) => LIVE_FOR_ALL || !!(me && me.ghost) || isOwner();

// youtube.com/live/ID · youtube.com/watch?v=ID · youtu.be/ID · /embed/ID · /shorts/ID
export function ytId(url) {
  const m = String(url || "").trim().match(/(?:youtu\.be\/|youtube\.com\/(?:live\/|embed\/|shorts\/|watch\?(?:[^#]*&)?v=))([\w-]{11})/);
  return m ? m[1] : null;
}

const H3 = 3 * 3600 * 1000;
// בשידור עכשיו: יש קישור, לא נלחץ "סיום", ולא עברו 3 שעות מתחילת המשחק
// (או מתחילת השידור, המאוחר מביניהם) — כדי שהפס לא יישאר תקוע אם שכחו.
export function liveActive(ev, now = Date.now()) {
  const l = ev && ev.live;
  if (!l || !l.url || l.endedAt) return false;
  const start = new Date(`${ev.date}T${ev.time || "00:00"}`).getTime();
  const began = new Date(l.startedAt || 0).getTime();
  return now < Math.max(isNaN(start) ? 0 : start, isNaN(began) ? 0 : began) + H3;
}
export const recReady = (ev) => !!(ev && ev.live && ev.live.url && ev.live.unlistedOk);
export const needsUnlisted = (ev, now = Date.now()) => !!(ev && ev.live && ev.live.url && !ev.live.unlistedOk && !liveActive(ev, now));
