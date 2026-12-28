import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/heebo"; // פונט עברי — קובץ אחד לכל המשקלים, ללא רשת חיצונית
import "./styles/tokens.css";
import "./styles/index.css";
import "./styles/dark.css";
import "./styles/phone.css";
import "./styles/dark-site.css"; // מצב לילה — פעיל רק כש-<html data-theme="dark">
import { getThemePref, resolveMode } from "./lib/theme";

// המצב נקבע לפני הרינדור הראשון — אחרת בלילה המסך מהבהב לבן לרגע
document.documentElement.dataset.theme = resolveMode(getThemePref());
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import { logError } from "./lib/errorLog";
import { initAnalytics } from "./lib/analytics";

// לכידת שגיאות גלובליות שנופלות מחוץ ל-React (Promise שנדחה, שגיאה בטיפול אירוע).
// מדווח ל-console + ל-ניטור (errorLogs ב-Firestore, נצפה בסופר-אדמין).
initAnalytics(); // ללא GA_MEASUREMENT_ID — no-op מוחלט (בלי סקריפט, בלי עוגיות)

window.addEventListener("unhandledrejection", (e) => {
  const r = e.reason;
  console.error("🔴 Unhandled promise rejection:", r);
  logError("promise", (r && r.message) || r, r && r.stack);
});
window.addEventListener("error", (e) => {
  logError("window", e.message, e.error && e.error.stack);
});

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);

// PWA — שלב 4: Service Worker דחיפה-בלבד (sw.js). אין בו fetch/cache בכלל,
// כך שהקוד תמיד מגיע עדכני מהשרת (הסיבה שה-SW הקודם בוטל). הרישום באותו scope
// מחליף אוטומטית כל SW ישן שנשאר ממכשירים מתקופת CRA.
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch((e) => console.error("SW register:", e));
}

// אנדרואיד/כרום: לוכדים את אירוע ההתקנה כדי שמסך ההתקנה יוכל להציע
// כפתור "התקיני עכשיו" אמיתי (לחיצה אחת) במקום הוראות ידניות.
window.__installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  window.__installPrompt = e;
});
window.addEventListener("appinstalled", () => { window.__installPrompt = null; });
