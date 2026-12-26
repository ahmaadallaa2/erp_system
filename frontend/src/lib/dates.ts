/** Today on this computer as YYYY-MM-DD. */
export function today(): string {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}

/** A YYYY-MM-DD date some days later. */
export function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const TIME_EN = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const TIME_AR = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });

/** A moment the API sends ("2026-12-24T19:46:39Z") in the time of this computer. */
export function momentText(iso: string, lang: "ar" | "en"): string {
  return (lang === "ar" ? TIME_AR : TIME_EN).format(new Date(iso));
}

const DAY_EN = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const DAY_AR = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" });

/** Only the day of such a moment, for a list. */
export function dayText(iso: string, lang: "ar" | "en"): string {
  return (lang === "ar" ? DAY_AR : DAY_EN).format(new Date(iso));
}
