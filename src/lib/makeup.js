// השלמת אימון בקבוצה א׳ (אפי, 13.12.26). שחקנית שהחסירה אימון והשלימה אותו
// בקבוצה א׳ של הבנק: המנהלת לוחצת על ה-❌ בטבלת הסטטיסטיקה ורושמת השלמה.
// הרישום נשמר על רשומת הנוכחות בארכיון — status נשאר "notcoming" (האמת: היא
// לא הייתה באימון הזה), ועליו makeup = { date, team, by, at }. בספירה הוא נחשב
// הגעה. בטסט (MAKEUP_LIVE=false) רק אפי רואה את הסימון ואת הספירה; מירי
// והשחקניות רואות את הטבלה כמו קודם.
import { auth } from "../firebase";
import { SUPER_ADMIN_EMAIL } from "./constants";

export const MAKEUP_LIVE = true; // פתוח לכולם מ-13.12.26 (אפי)
export const MAKEUP_TEAM = "קבוצה א׳";

export function makeupVisible() {
  return MAKEUP_LIVE || (auth.currentUser?.email || "").toLowerCase() === SUPER_ADMIN_EMAIL;
}

// האם הרשומה נספרת כהגעה. mk = האם ההשלמות גלויות למי שצופה.
export function cameRec(rec, mk) {
  return !!rec && (rec.status === "coming" || (!!mk && rec.status === "notcoming" && !!rec.makeup));
}
export function isMakeup(rec, mk) {
  return !!mk && !!rec && rec.status === "notcoming" && !!rec.makeup;
}
