// העיצוב החדש למסך הבית ולפאנל הנוכחות בטלפון (28.12.26): כבוי לכולם, אפי בחר להישאר
// עם הקודם. PHONE_NEW_TEST = true מחזיר אותו לחשבון
// הבדיקה (ghost) ולאפי. אחרי אישור: PHONE_NEW_FOR_ALL = true, ואז למחוק את הענפים הישנים.
import { isOwner } from "./live";

export const PHONE_NEW_FOR_ALL = false;
export const PHONE_NEW_TEST = false;

export const phoneNew = (me) => PHONE_NEW_FOR_ALL || (PHONE_NEW_TEST && (!!(me && me.ghost) || isOwner()));

// בפאנל אין "אני": מכשיר שזוכר את חשבון הבדיקה נחשב של אפי
export const phoneNewAdmin = (players) => phoneNew((players || []).find(p => {
  try { return p.ghost && localStorage.getItem("rememberPlayer_" + p.id) === "1"; } catch { return false; }
}));
