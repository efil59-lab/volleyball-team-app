// שורה שקטה לאתר האפליקציות של אפי (29.12.26). אתר המחשב: בפוטר; טלפון: בתחתית "אודות".
// הכתובת מתויגת כי PWA מותקנת לא שולחת referrer.
const URL = "https://efiapps.com/?utm_source=volleyball&utm_medium=app-footer&utm_campaign=cross-promo&ref=volleyball";

export default function EfiLabLink() {
  return (
    <a className="efi-lab" href={URL} target="_blank" rel="noopener" aria-label="עוד אפליקציות: המעבדה של אפי (נפתח בחלון חדש)">
      עוד אפליקציות: <b>המעבדה של אפי</b> <span aria-hidden="true">‹</span>
    </a>
  );
}
