import { useEffect, useLayoutEffect, useRef, useState } from "react";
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

// באנדרואיד הלחיצה מורידה את האפליקציה עצמה (APK שמתארח באתר שלה, אפי 10.12.26);
// באייפון APK לא רלוונטי, אז שם נשארת הכתובת באתר.
const IS_ANDROID = typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

const APPS = [
  { id: "mk", name: "המטבח שלי", pitch: "ראית מתכון? שמרת. המטבח מסדר, ואת מוצאת.", short: "המתכונים שלך במקום אחד",
    icon: "/promo/kitchen.png", url: IS_ANDROID ? "https://matkonli.app/matkonli.apk" : tag("https://matkonli.app/") },
  { id: "cf", name: "CartFlow", pitch: "רשימת קניות אחת לכל המשפחה — מתעדכנת אצל כולם בזמן אמת.", short: "רשימת הקניות של המשפחה",
    icon: "/promo/cartflow.png", url: IS_ANDROID ? "https://mycartflow.app/cartflow.apk" : tag("https://mycartflow.app/guest/") },
];
const TURN_KEY = "vb_promo_turn";
// מי שכבר לחצה על אפליקציה מקבלת אותה מהכניסה הבאה כפס צר (אפי, 9.12.26) — לפי
// אפליקציה ולפי מכשיר. המסך האישי לא מושפע: שם הבאנר בתחתית העמוד ולא מפריע.
const CLICKED_KEY = "vb_promo_clicked";
function clickedApps() {
  try { return JSON.parse(localStorage.getItem(CLICKED_KEY) || "[]") || []; } catch { return []; }
}
// נקרא פעם אחת לכל טעינה — לחיצה עכשיו משנה את הכניסה הבאה, לא את הבאנר שעל המסך
let slimAtLoad = null;
function slimNow(id) {
  if (slimAtLoad === null) slimAtLoad = clickedApps();
  return slimAtLoad.includes(id);
}
function rememberClick(id) {
  try {
    const c = clickedApps();
    if (!c.includes(id)) localStorage.setItem(CLICKED_KEY, JSON.stringify([...c, id]));
  } catch { /* private mode */ }
}
function onPromoClick(id, playerId) {
  rememberClick(id);
  promoClickRemote(id, playerId);
}
// בטלפון (אפי, 9.12.26, "כמו בגול־טיים"): הבאנר צף בתחתית המסך, עולה מלמטה רגע
// אחרי שהמסך נטען — ונשאר. ✕ מסתיר אותו לכניסה הזאת בלבד (שום דבר לא נשמר).
const RISE_AFTER = 1000;  // הכניסה הראשונה: קודם התוכן, אחר כך הבאנר (2.5 שנ׳ היה מאוחר מדי — אפי, 9.12.26)
const RISE_AGAIN = 600;   // מעבר בין מסכים באותה כניסה: עולה שוב, בלי לחכות
let risenOnce = false;
let dismissed = false;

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

// float: צף בתחתית המסך. aboveNav: יושב מעל סרגל הלשוניות התחתון (המסך האישי).
// במקום שבו הוא מורכב נשאר מרווח בגובה הבאנר, כדי שהשורה האחרונה לא תוסתר מאחוריו.
// reveal: נשאר במקומו בעמוד, ועולה מלמטה כשגוללים אליו (המסך האישי — אפי, 9.12.26:
// שם הבאנר הצף כיסה את מוני הנוכחות והכפתורים, כי המסך ארוך).
export default function AppPromo({ only, playerId, float, aboveNav, reveal }) {
  if (float) return <FloatingPromo playerId={playerId} aboveNav={aboveNav} />;
  if (reveal) return <RevealPromo playerId={playerId} />;
  return <PromoCard only={only} playerId={playerId} />;
}

// other: האפליקציה השנייה מזו של הכניסה הזאת. אפי, 9.12.26: במסך "בוקר טוב" באנר אחד,
// ובמסך האישי השני — כך שבאותה כניסה רואים את שניהם, והסדר מתחלף בכניסה הבאה.
function PromoCard({ only, playerId, other }) {
  const app = only ? APPS.find(a => a.id === only) : APPS[(currentPick() + (other ? 1 : 0)) % APPS.length];
  useEffect(loadFont, []);
  return (
    <div className={`apb apb-${app.id}`}>
      <a className="apb-link" href={app.url} target="_blank" rel="noopener" onClick={() => onPromoClick(app.id, playerId)}>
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

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function SlimStrip({ playerId }) {
  const app = APPS[currentPick()];
  useEffect(loadFont, []);
  return (
    <a className={`apb apb-${app.id} apb-slim`} href={app.url} target="_blank" rel="noopener" onClick={() => onPromoClick(app.id, playerId)}>
      <img src={app.icon} alt="" width="30" height="30" />
      <span className="apb-slim-nm">{app.name}</span>
      <span className="apb-slim-pt">{app.short}</span>
      <span className="apb-slim-go" aria-hidden="true">←</span>
    </a>
  );
}

function FloatingPromo({ playerId, aboveNav }) {
  const slim = slimNow(APPS[currentPick()].id);
  const [shown, setShown] = useState(false); // מורכב ברגע העלייה, כדי שהמדבקה והחותמת יתנגנו לעין
  const [up, setUp] = useState(false);
  const [gone, setGone] = useState(dismissed);
  const [nav, setNav] = useState(0);
  const [h, setH] = useState(0);
  const boxRef = useRef(null);
  const reduced = useRef(reducedMotion());

  useEffect(() => {
    if (gone) return;
    let t2;
    const t = setTimeout(() => {
      risenOnce = true;
      setShown(true);
      t2 = setTimeout(() => setUp(true), 30);
    }, reduced.current ? 0 : risenOnce ? RISE_AGAIN : RISE_AFTER);
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [gone]);

  // גובה הסרגל התחתון וגובה הבאנר — נמדדים, לא מנוחשים (התראות/גופן משנים אותם)
  useLayoutEffect(() => {
    if (!shown) return;
    const measure = () => {
      const n = aboveNav ? document.querySelector(".bottom-nav") : null;
      setNav(n && getComputedStyle(n).display !== "none" ? n.getBoundingClientRect().height : 0); // fixed → offsetParent תמיד null
      if (boxRef.current) setH(boxRef.current.offsetHeight);
    };
    measure();
    window.addEventListener("resize", measure);
    const f = setTimeout(measure, 800); // אחרי שגופן Rubik נטען
    return () => { window.removeEventListener("resize", measure); clearTimeout(f); };
  }, [shown, aboveNav]);

  if (gone) return null;
  const hide = () => { dismissed = true; setUp(false); setTimeout(() => setGone(true), 450); };

  return (
    <>
      {/* המקום שהבאנר תופס בגלילה — כדי שהתוכן האחרון לא יישאר מאחוריו */}
      <div aria-hidden="true" style={{ height: shown ? h : 0 }} />
      {shown && (
        <div
          className="apb-float"
          style={{
            position: "fixed",
            insetInline: 0,
            bottom: nav,
            zIndex: 220, // מתחת לסרגל התחתון (230) ולחלונות (300+), מעל התוכן
            transform: up ? "translateY(0)" : `translateY(calc(110% + ${nav}px))`,
            transition: reduced.current ? "none" : "transform .45s cubic-bezier(.22,.61,.36,1)",
            paddingBottom: nav ? 0 : "env(safe-area-inset-bottom, 0px)",
            pointerEvents: up ? "auto" : "none",
          }}
        >
          <div ref={boxRef} style={{ maxWidth: 560, margin: "0 auto", padding: "12px 12px 10px", position: "relative" }}>
            {slim ? <SlimStrip playerId={playerId} /> : <PromoCard playerId={playerId} />}
            {!slim && <button
              onClick={hide}
              aria-label="הסתר"
              title="הסתר עד הכניסה הבאה"
              className="apb-x"
            >✕</button>}
          </div>
        </div>
      )}
    </>
  );
}

function RevealPromo({ playerId }) {
  const ref = useRef(null);
  const [inView, setInView] = useState(() => reducedMotion() || typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (inView || !ref.current) return;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setInView(true); io.disconnect(); } },
      { threshold: 0.25 });
    io.observe(ref.current);
    // גיבוי: בדיקה ידנית בכל גלילה (גם של מכל פנימי — capture), למקרה שה-observer מאחר
    const check = () => {
      const r = ref.current && ref.current.getBoundingClientRect();
      if (r && r.top < window.innerHeight - 40 && r.bottom > 0) { setInView(true); io.disconnect(); }
    };
    window.addEventListener("scroll", check, { capture: true, passive: true });
    return () => { io.disconnect(); window.removeEventListener("scroll", check, { capture: true }); };
  }, [inView]);
  return (
    <div ref={ref} style={{
      transform: inView ? "translateY(0)" : "translateY(48px)",
      opacity: inView ? 1 : 0,
      transition: "transform .5s cubic-bezier(.22,.61,.36,1), opacity .35s ease",
    }}>
      {/* key: נבנה מחדש כשנכנס לעין, כדי שהמדבקה והחותמת יתנגנו מול העיניים */}
      <PromoCard key={inView ? "in" : "out"} playerId={playerId} other />
    </div>
  );
}
