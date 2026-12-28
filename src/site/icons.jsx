// אייקוני הקו של אתר המחשב. אימוג'י נראה אחרת בכל מערכת ומביא צבעים משלו;
// כאן הכול בצבע הטקסט שלידו, ולכן מתאים לכל קבוצה וגם ללילה.
const P = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  pin: <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0113 0c0 5.400-6.500 11-6.500 11z" /><circle cx="12" cy="10" r="2.300" /></>,
  check: <path d="M5 12.500l4.500 4.500L19 7.500" />,
  x: <path d="M6.500 6.500l11 11M17.500 6.500l-11 11" />,
  calendar: <><rect x="4" y="5.500" width="16" height="14.500" rx="2.500" /><path d="M4 10h16M8.500 3.500v4M15.500 3.500v4" /></>,
  chart: <path d="M5 20V11M12 20V4.500M19 20v-6" />,
  chat: <path d="M4.500 6.500a2 2 0 012-2h11a2 2 0 012 2v7a2 2 0 01-2 2H11l-4.500 4v-4a2 2 0 01-2-2z" />,
  user: <><circle cx="12" cy="8.500" r="3.500" /><path d="M5 20c.6-4 3.400-6 7-6s6.400 2 7 6" /></>,
  ball: <><circle cx="12" cy="12" r="8.500" /><path d="M12 12c0-4 1.500-7 4.500-7.500M12 12c3.500 2 6.800 2.200 8.400.5M12 12c-3.500 2-5 5-4 8M12 12c-3-2-6.500-2.500-8.400-.8" /></>,
  trophy: <path d="M8 4.500h8v5a4 4 0 01-8 0zM8 6H4.800c0 3 1.200 4.500 3.400 4.700M16 6h3.200c0 3-1.200 4.500-3.400 4.700M12 13.500V17M8.500 19.500h7M12 17l-2 2.500M12 17l2 2.500" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M18.400 5.600L17 7M7 17l-1.400 1.400" /></>,
  moon: <path d="M19.500 14.500A8 8 0 019.500 4.500a8 8 0 1010 10z" />,
  auto: <><circle cx="12" cy="12" r="8" /><path d="M12 4a8 8 0 010 16z" fill="currentColor" /></>,
};
export default function Icon({ name, size = 18 }) {
  return (
    <svg className="st-ic" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{P[name]}</svg>
  );
}
