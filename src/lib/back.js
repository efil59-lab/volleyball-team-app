// כפתור/מחוות "חזור" של הטלפון (אפי, 18.12.26). האפליקציה היא דף אחד, ולכן
// "חזור" יצא ממנה מכל מסך. כאן כל "שכבה" פתוחה (מסך שאינו הראשי, לשונית שאינה
// הראשונה, חלונית) נרשמת עם פונקציית סגירה, ומחזיקים בהיסטוריה רשומה אחת
// עודפת ("מלכודת") כל עוד יש שכבה פתוחה. "חזור" צורך את המלכודת, סוגר את
// השכבה העליונה, ואם נשארו שכבות — מניח מלכודת חדשה. כשאין שכבות, "חזור" יוצא.
//
// סגירה מתוך האפליקציה (לחיצה על כפתור) מוחקת את המלכודת ב-history.back();
// עד שה-popstate שלה מגיע (pending) לא מניחים מלכודת חדשה, אחרת ה-back הממתין
// היה בולע אותה.
import { useEffect, useRef } from "react";

const layers = [];
let trap = false;
let pending = false;

function sync() {
  if (pending) return;
  const need = layers.length > 0;
  if (need && !trap) {
    try { window.history.pushState({ vbBack: 1 }, ""); trap = true; } catch {}
  } else if (!need && trap) {
    trap = false; pending = true;
    try { window.history.back(); } catch { pending = false; }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (pending) { pending = false; sync(); return; }
    trap = false; // "חזור" אמיתי — המלכודת נצרכה
    const top = layers[layers.length - 1];
    if (top) { try { top.fn(); } catch {} }
    // אחרי ש-React החיל את הסגירה (ה-cleanup של השכבה כבר הוציא אותה)
    setTimeout(sync, 0);
  });
}

// active — האם השכבה פתוחה עכשיו; onBack — מה עושה "חזור" כשהיא העליונה.
export function useBack(active, onBack) {
  const ref = useRef(onBack);
  ref.current = onBack;
  useEffect(() => {
    if (!active) return;
    const entry = { fn: () => ref.current && ref.current() };
    layers.push(entry);
    sync();
    return () => {
      const i = layers.indexOf(entry);
      if (i >= 0) layers.splice(i, 1);
      setTimeout(sync, 0);
    };
  }, [active]);
}
