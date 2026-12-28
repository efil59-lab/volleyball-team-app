// צבעי הקבוצה נבחרים בהגדרות, ולכן אי אפשר להניח "ראשי כהה, משני בהיר".
// כאן נגזרים מהם הצבעים שהאתר באמת כותב איתם, לפי ניגודיות מחושבת (WCAG).
const parse = (h) => {
  let s = String(h || "").trim().replace("#", "");
  if (s.length === 3) s = s.split("").map((c) => c + c).join("");
  return /^[0-9a-f]{6}$/i.test(s) ? [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) : null;
};
const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((v, i) => v * (1 - t) + b[i] * t);
const lum = (c) => {
  const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const WHITE = [255, 255, 255], INK = [18, 22, 46], NIGHT_CARD = [27, 34, 58];
// מזיזים צבע לעבר לבן או כהה, רק כמה שצריך כדי להגיע לניגודיות
const until = (c, bg, toward, min) => {
  for (let t = 0; t <= 1.001; t += 0.05) { const m = mix(c, toward, Math.min(t, 1)); if (contrast(m, bg) >= min) return m; }
  return toward;
};

// ללילה: מבהירים באותו גוון (HSL). ערבוב עם לבן נתן כחול אפור ודהוי שנראה כבוי
const lighten = (c, bg, min) => {
  const [r, g, b] = c.map((v) => v / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0, l = (mx + mn) / 2;
  const s = d ? Math.min(d / (1 - Math.abs(2 * l - 1)), 0.9) : 0;
  if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  for (; l <= 1; l += 0.02) {
    const k = (n) => (n + h * 2) % 12, a = s * Math.min(l, 1 - l);
    const m = [0, 8, 4].map((n) => 255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
    if (contrast(m, bg) >= min) return m;
  }
  return WHITE;
};

export function teamVars(pc, sc) {
  const p = parse(pc) || [26, 35, 126], s = parse(sc) || [245, 200, 66];
  // רצפת המגרש. צבע קבוצה בהיר (צהוב, ורוד) נשאר כמו שהוא עם כיתוב כהה —
  // להכהות אותו עד שלבן נקרא עליו הופך צהוב לזית, וזה כבר לא צבע הקבוצה.
  const light = contrast(p, INK) >= 5.5;
  const ink = light ? INK : WHITE;
  const court = light ? p : until(p, WHITE, INK, 6);
  const accent = until(s, court, ink, 3);         // הרשת: תמיד בולטת מהרצפה
  const on = (c) => hex(contrast(c, WHITE) >= contrast(c, INK) ? WHITE : INK);
  return {
    "--st-pc": hex(p), "--st-sc": hex(s),
    "--st-court": hex(court), "--st-on-court": hex(ink), "--st-acc": hex(accent), "--st-on-acc": on(accent), "--st-on-sc": on(s),
    "--st-link-day": hex(until(p, [243, 244, 248], INK, 4.6)),
    "--st-link-night": hex(lighten(p, NIGHT_CARD, 6.5)),
    // מילוי של כפתורים ותגיות בלילה: נפרד מהכרטיס (3:1) ועדיין נושא את אותו כיתוב
    "--st-fill-night": hex(light ? p : until(lighten(court, NIGHT_CARD, 3), WHITE, INK, 4.6)),
  };
}
