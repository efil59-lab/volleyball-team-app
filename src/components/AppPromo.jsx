import { useEffect } from "react";
import "../styles/promo-banner.css";
import CartFlowIcon from "./CartFlowIcon";
import { promoClickRemote } from "../lib/db";

// ── באנר לאפליקציות של אפי — בתחלופה ─────────────────────────────────────────
// אפי, 12.11.26: "המטבח שלי" ו-CartFlow, אחד בכל כניסה ("כניסה" = טעינה של
// האפליקציה; בתוך אותה כניסה הבאנר לא מתחלף, וזהה בדף הבית ובמסך האישי).
//
// 30.11.26: עיצוב חדש בשפה של שתי האפליקציות (ניאו-ברוטליזם משחקי: נייר,
// קו מתאר דיו, צל קשה, מדבקות) עם האייקונים החדשים שלהן, ואנימציה: המדבקה
// נדבקת והשם נחתם בכניסה, ואחר כך תנועה קטנה כל כמה שניות (העגלה קופצת,
// מהסיר עולים אדים). הפחתת תנועה = סטטי.
//
// הקישורים מתויגים (PWA מותקנת לא שולחת referrer). utm_medium=app-banner היה
// מפעיל בצד השני את סרטון הפרומו; מ-30.11.26 app-link — ישר לאפליקציה.
const SRC = "volleyball";
const tag = (url) => `${url}?utm_source=${SRC}&utm_medium=app-link&utm_campaign=cross-promo&ref=${SRC}`;

const APPS = [
  { id: "mk", name: "המטבח שלי", pitch: "ראית מתכון? שמרת. המטבח מסדר, ואת מוצאת.",
    icon: "/promo/kitchen.png", url: tag("https://hamitbach.vercel.app/") },
  { id: "cf", name: "CartFlow", pitch: "רשימת קניות אחת לכל המשפחה — מתעדכנת אצל כולם בזמן אמת.",
    icon: "/promo/cartflow.png", url: tag("https://mycartflow.app/guest/") },
];
const TURN_KEY = "vb_promo_turn";

// נקבע פעם אחת לכל טעינה של האפליקציה, ומתקדם בטעינה הבאה
let pick = null;
function currentPick() {
  if (pick !== null) return pick;
  let n = 0;
  try { n = Number(localStorage.getItem(TURN_KEY) || 0) || 0; localStorage.setItem(TURN_KEY, String(n + 1)); } catch { /* private mode */ }
  pick = n % APPS.length;
  return pick;
}

// Rubik — הגופן של שתי האפליקציות; נטען רק כשהבאנר מוצג
function loadFont() {
  if (document.getElementById("apb-font")) return;
  const l = document.createElement("link");
  l.id = "apb-font";
  l.rel = "stylesheet";
  l.href = "https://fonts.googleapis.com/css2?family=Rubik:wght@600;800;900&display=swap";
  document.head.appendChild(l);
}

export default function AppPromo({ only, playerId }) {
  const app = only ? APPS.find(a => a.id === only) : APPS[currentPick()];
  useEffect(loadFont, []);
  return (
    <div className={`apb apb-${app.id}`}>
      <a className="apb-link" href={app.url} target="_blank" rel="noopener" onClick={() => promoClickRemote(app.id, playerId)}>
        <span className="apb-stk" aria-hidden="true">
          {app.id === "cf" ? <CartFlowIcon /> : <img src={app.icon} alt="" width="58" height="58" />}
          {/* אדים: קווים גליים כמו בקומיקס (עיגולים נראו כמו "Zzz" — אפי, 30.11.26) */}
          {app.id === "mk" && (
            <svg className="apb-steam" viewBox="0 0 34 24" aria-hidden="true">
              <path d="M8 23 C3 18 12 15 7 10 C3 6 10 4 7 1" />
              <path d="M17 23 C12 18 21 15 16 10 C12 6 19 4 16 1" />
              <path d="M26 23 C21 18 30 15 25 10 C21 6 28 4 25 1" />
            </svg>
          )}
        </span>
        <span className="apb-tx">
          <span className="apb-nm">{app.name}</span>
          <span className="apb-pt">{app.pitch}</span>
        </span>
        <span className="apb-go">לאפליקציה ←</span>
      </a>
    </div>
  );
}
