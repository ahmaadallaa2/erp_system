import type { ReactNode } from "react";
import { Chart, useSummary } from "../../../components/charts/Chart";
import { RankList } from "../../../components/charts/RankList";
import type { ChartView, TableView, Tone } from "../../../components/charts/types";
import { COMPANY_SETTINGS } from "../../../lib/company";
import { useI18n } from "../../../lib/i18n";
import type { Lang } from "../../../lib/types";
import { isoDateText } from "../../invoices/lib/data";
import type { Month } from "../viewsApi";
import { Card, type Source } from "./Card";

const locale = (lang: Lang) => (lang === "ar" ? "ar-EG-u-nu-latn" : "en-US");
const FORMATS = new Map<string, Intl.DateTimeFormat>();
export function monthName(iso: string, lang: Lang, long: boolean): string {
  const key = lang + long;
  let f = FORMATS.get(key);
  if (!f) FORMATS.set(key, (f = new Intl.DateTimeFormat(locale(lang), { month: long ? "long" : "short", ...(long && { year: "numeric" }), timeZone: "UTC" })));
  return f.format(new Date(iso));
}

export interface MonthSeries<M> {
  label: string;
  tone: Tone;
  value: (month: M) => string | null;
  line?: boolean;
}

interface Props<M extends Month> {
  source: Source;
  title: string;
  sub?: string;
  /** Undefined while there is no answer, null when the server left the part out. */
  months: M[] | null | undefined;
  series: MonthSeries<M>[];
  /** How the months are drawn; a line for each series when nothing is said. */
  mark?: Exclude<ChartView["mark"], "bar">;
  signed?: boolean;
  /** Quantities instead of money. */
  quantity?: boolean;
  height?: number;
  /** One more column of the table. */
  extra?: { title: string; value: (month: M) => string };
  /** The documents of a month, when their list can be filtered to it. */
  href?: (month: M) => string;
  empty: string;
  notes?: (string | false | null | undefined)[];
  action?: ReactNode;
}

/** Figures by month. One month alone has no line, so it is compared as bars. */
export function TrendCard<M extends Month>({ source, title, sub, months, series, mark = "line", signed, quantity, height = 300, extra, href, empty, notes = [], action }: Props<M>) {
  const { t, lang } = useI18n();
  const rtl = lang === "ar";
  const rows = months ?? [];
  const whole = (m: M) => (m.partial ? t("dv.fromTo", { from: isoDateText(m.start_date, lang), to: isoDateText(m.end_date, lang) }) : monthName(m.month, lang, true));
  const format = quantity ? "quantity" : "currency";
  const unit = quantity ? undefined : COMPANY_SETTINGS.currencyCode;
  const chart: ChartView = {
    mark,
    xTitle: t("dv.month"),
    yTitle: title,
    format,
    unit,
    signed,
    series: series.map(({ label, tone, line }) => ({ label, tone, line })),
    points: rows.map((m, i) => ({
      label: monthName(m.month, lang, false),
      sub: i === 0 || m.month.slice(5, 7) === "01" ? m.month.slice(0, 4) : undefined,
      full: whole(m),
      values: series.map((s) => s.value(m)),
      partial: m.partial,
    })),
  };
  const table: TableView = {
    columns: [
      { key: "month", title: t("dv.month"), numeric: false },
      ...series.map((s, i) => ({ key: "s" + i, title: s.label, format, unit, numeric: true })),
      ...(extra ? [{ key: "extra", title: extra.title, format: "integer", numeric: true }] : []),
    ],
    rows: rows.map((m) => ({ month: whole(m), ...Object.fromEntries(series.map((s, i) => ["s" + i, s.value(m)])), ...(extra && { extra: extra.value(m) }) })),
    links: href && rows.map(href),
  };
  const summary = useSummary(rows.length > 1 ? chart : null, rtl);
  const nothing = rows.every((m) => series.every((s) => !Number(s.value(m) ?? 0)));
  return (
    <Card
      source={source} title={title} sub={sub} height={height} denied={months === null} empty={nothing && empty} table={table} summary={summary} action={action}
      notes={[rows.length > 1 && rows.some((m) => m.partial) && t("dv.partial"), ...notes]}
    >
      {rows.length === 1 ? (
        <RankList rows={series.map((s) => ({ id: s.label, name: s.label, value: s.value(rows[0]) ?? "0", tone: s.tone }))} rtl={rtl} label={title} />
      ) : (
        <Chart chart={chart} rtl={rtl} label={t("dv.chart.aria", { title })} height={height} fallback={<div className="dash-skel" style={{ blockSize: height }} />} untitled />
      )}
    </Card>
  );
}
