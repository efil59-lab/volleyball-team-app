// ── אייקון CartFlow כציור חי (אפי, 30.11.26) ────────────────────────────────
// אותו ציור כמו public/icon.svg של CartFlow (העגלה הקורצת), מפורק לחלקים כדי
// שהבאנר יוכל להזיז אותם: כל 5 שניות העגלה מזנקת עם קווי המהירות, המצרכים
// מקפצים בתוכה אחד אחרי השני, והיא קורצת בסוף. האנימציה ב-promo-banner.css.
// קבוצות שיש להן transform משלהן עטופות ב-<g> חיצוני — transform של CSS על
// אלמנט SVG דורס את התכונה transform שלו.
export default function CartFlowIcon() {
  return (
    <svg className="cfi" viewBox="0 0 512 512" aria-hidden="true">
      <rect width="512" height="512" fill="#FFF5EA" />
      <path d="M0 404 C120 366 392 366 512 404 V512 H0 Z" fill="#FF7048" />
      <ellipse cx="262" cy="414" rx="132" ry="16" fill="#D9532C" opacity=".55" />
      <g transform="translate(262 254) scale(1.1) translate(-262 -254)">
        <g className="cfi-cart">
          <g className="cfi-speed" stroke="#FF7048" strokeWidth="13" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d="M96 172 L134 194" /><path d="M118 118 L148 158" /><path d="M168 92 L180 138" />
          </g>
          <g className="cfi-g cfi-g1" stroke="#1F2333" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">
            <path d="M150 196 L176 160 H222 L248 196 V286 H150 Z" fill="#FFFFFF" />
            <path d="M150 196 H248 M176 160 L200 196" fill="none" />
            <path d="M150 228 H248 V262 H150 Z" fill="#A8D6F2" />
          </g>
          <g className="cfi-g cfi-g2">
            <g stroke="#1F2333" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" transform="translate(-18 -40) scale(1.12)">
              <path d="M226 226 C206 206 212 170 240 168 C240 140 276 128 294 150 C318 136 346 160 334 188 C350 204 340 230 320 232 Z" fill="#7CC35A" />
              <path d="M270 228 C268 206 272 188 282 172 M262 196 L276 204 M292 192 L282 200" fill="none" />
            </g>
          </g>
          <g className="cfi-g cfi-g3" stroke="#1F2333" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">
            <path d="M300 250 C296 196 318 120 352 100 C380 86 398 104 392 132 C384 174 360 222 336 256 Z" fill="#F4A54C" />
            <path d="M334 142 L356 154 M326 172 L348 184 M318 202 L338 214" fill="none" stroke="#9C5A1C" />
          </g>
          <g className="cfi-g cfi-g4" stroke="#1F2333" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="278" cy="252" r="48" fill="#F45B5B" />
            <path d="M278 210 L266 194 M278 210 L290 192 M278 210 L298 214 M278 210 L258 216" fill="none" stroke="#3E8E2E" />
            <path d="M250 238 C254 228 262 222 270 220" fill="none" stroke="#FFFFFF" strokeWidth="9" />
          </g>
          <g stroke="#1F2333" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round">
            <path d="M370 254 L392 196 H424" fill="none" stroke="#FF7048" strokeWidth="22" />
            <path d="M370 254 L392 196 H424" fill="none" />
            <path d="M128 250 H384 L356 358 H156 Z" fill="#FFD84A" />
            <path d="M150 272 L162 330" fill="none" stroke="#FFFFFF" strokeWidth="10" opacity=".8" />
            <circle cx="196" cy="390" r="27" fill="#FFD84A" /><circle cx="196" cy="390" r="8" fill="#1F2333" />
            <circle cx="320" cy="390" r="27" fill="#FFD84A" /><circle cx="320" cy="390" r="8" fill="#1F2333" />
          </g>
          <g stroke="#1F2333" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round">
            <circle className="cfi-eye" cx="214" cy="292" r="13" fill="#1F2333" stroke="none" />
            <path d="M282 296 C290 280 310 280 316 296" fill="none" />
            <path d="M232 318 C244 346 290 346 300 318 Z" fill="#F0605F" />
            <circle cx="194" cy="326" r="13" fill="#FF9AA8" stroke="none" />
            <circle cx="334" cy="326" r="13" fill="#FF9AA8" stroke="none" />
          </g>
          <g className="cfi-trail" stroke="#1F2333" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d="M392 314 C412 306 428 306 444 312" /><path d="M384 344 C402 338 418 338 432 342" />
          </g>
        </g>
      </g>
    </svg>
  );
}
