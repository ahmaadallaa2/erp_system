import type { Lang } from "../../../lib/types";

/** Where each day stands on the floor of the field, and the words around it. */
export interface Floor {
  places: { col: number; row: number }[];
  /** Under the front edge. */
  ticks: { col: number; text: string }[];
  /** Beside each row, at the side the text begins. */
  rows: string[];
}

const locale = (lang: Lang) => (lang === "ar" ? "ar-EG-u-nu-latn" : "en-US");
const at = (iso: string) => new Date(iso + "T00:00:00Z");
const month = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();

/**
 * Up to a month and a half the days stand in one row; up to four months a row for each month; then a row for each day of
 * the week. On a narrow screen a week is too thin a column, so a year stands by month too.
 */
const ONE_ROW = 45;
const BY_MONTH = 124;

export function layDays(dates: string[], lang: Lang, narrow: boolean): Floor {
  const days = dates.map(at);
  if (!days.length) return { places: [], ticks: [], rows: [] };
  const say = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(lang), { ...options, timeZone: "UTC" });
  const first = days[0];

  if (days.length <= ONE_ROW) {
    const every = days.length > 20 ? 5 : days.length > 10 ? 2 : 1;
    const name = say({ day: "numeric", month: "short" });
    return {
      places: days.map((_, col) => ({ col, row: 0 })),
      ticks: days.flatMap((d, col) => (col % every === 0 && (col === 0 || col < days.length - every / 2) ? [{ col, text: col === 0 || d.getUTCDate() <= every ? name.format(d) : String(d.getUTCDate()) }] : [])),
      rows: [],
    };
  }
  if (narrow || days.length <= BY_MONTH) {
    const name = say({ month: "short" });
    const names: string[] = [];
    const places = days.map((d) => {
      const row = month(d) - month(first);
      names[row] ??= name.format(d);
      return { col: d.getUTCDate() - 1, row };
    });
    // Many rows stand close, so every second one is named, back from the newest.
    const rows = names.length > 7 ? names.map((n, i) => ((names.length - 1 - i) % 2 ? "" : n)) : names;
    return { places, ticks: [1, 5, 10, 15, 20, 25, 30].map((day) => ({ col: day - 1, text: String(day) })), rows };
  }
  const name = say({ month: "short" });
  const weekday = say({ weekday: "short" });
  const shift = first.getUTCDay();
  const places = days.map((_, i) => ({ col: Math.floor((i + shift) / 7), row: (i + shift) % 7 }));
  const ticks: Floor["ticks"] = [];
  days.forEach((d, i) => {
    // The first week that a month begins in, and the first week of all when its month is not nearly over.
    if (d.getUTCDate() === 1 || (i === 0 && d.getUTCDate() < 20)) ticks.push({ col: places[i].col, text: name.format(d) });
  });
  return { places, ticks, rows: Array.from({ length: 7 }, (_, i) => weekday.format(new Date(Date.UTC(2023, 0, 1 + i)))) };
}

/** By month: one row up to a year and a half, then a row for each year. `months` are first days of months. */
export function layMonths(months: string[], lang: Lang): Floor {
  const all = months.map(at);
  const first = all[0]?.getUTCFullYear() ?? 0;
  const name = new Intl.DateTimeFormat(locale(lang), { month: "short", timeZone: "UTC" });
  if (all.length <= 18) return { places: all.map((_, col) => ({ col, row: 0 })), ticks: all.map((d, col) => ({ col, text: name.format(d) })), rows: [] };
  return {
    places: all.map((d) => ({ col: d.getUTCMonth(), row: d.getUTCFullYear() - first })),
    ticks: Array.from({ length: 6 }, (_, i) => ({ col: 2 * i, text: name.format(new Date(Date.UTC(2023, 2 * i, 1))) })),
    rows: [...new Set(all.map((d) => String(d.getUTCFullYear())))],
  };
}
