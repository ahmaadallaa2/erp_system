import { useCallback, useId, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { compactValue, formatValue } from "../../../components/charts/format";
import { currencyLabel, intText } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import type { Session } from "../../../lib/session";
import { useMedia } from "../../../lib/useMedia";
import { useRemote } from "../../../lib/useRemote";
import type { Source } from "../components/Card";
import { KpiCell, type KpiItem } from "../components/KpiBand";
import type { DashboardFilters } from "../filters";
import { invoiceLinks } from "../views/links";
import { loadDays, type DaysView, type InvoiceMonth, type Measure, type ViewBase } from "../viewsApi";
import { layDays, layMonths } from "./calendar";
import { Field } from "./Field";
import "./stage.css";

/** The API gives at most this many days; a longer period stands by month. */
const MAX_DAYS = 400;

export interface StageMeasure {
  id: Measure;
  item: KpiItem;
  monthly: InvoiceMonth[];
}

interface Props {
  session: Session;
  filters: DashboardFilters;
  source: Source;
  base: ViewBase | null;
  /** What the field can show; with more than one the reader chooses. */
  measures: StageMeasure[];
  /** Figures under the field. */
  cells: KpiItem[];
  /** Places for them while they load. */
  expect: number;
  label: string;
}

const DAY_AR = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const DAY_EN = new Intl.DateTimeFormat("en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const MONTH_AR = new Intl.DateTimeFormat("ar-EG-u-nu-latn", { month: "long", year: "numeric", timeZone: "UTC" });
const MONTH_EN = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

function Pair({ name, className = "", options, value, onChange }: { name: string; className?: string; options: { id: string; label: string }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className={"pair " + className} role="group" aria-label={name} style={{ "--at": options.findIndex((o) => o.id === value), "--of": options.length } as React.CSSProperties}>
      {options.map((o) => <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  );
}

/** The first thing on a dashboard: the figure that matters most over its days, on the ink of the frame. */
export function YearStage({ session, filters, source, base, measures, cells, expect, label }: Props) {
  const { t, lang } = useI18n();
  const rtl = lang === "ar";
  const navigate = useNavigate();
  const [chosen, setChosen] = useState<Measure>("sales");
  const [flat, setFlat] = useState(false);
  const narrow = useMedia("(max-width: 700px)");
  const measure = measures.find((m) => m.id === chosen) ?? measures[0];
  const id = measure?.id;
  const span = base ? (Date.parse(base.end_date) - Date.parse(base.start_date)) / 864e5 + 1 : 0;
  const byDay = span > 0 && span <= MAX_DAYS;
  const { query } = filters;
  const load = useCallback(async () => (id && byDay ? loadDays(id, session.access, query) : null), [id, byDay, session.access, query]);
  const { data: days, status } = useRemote<DaysView | null>(load, null, true);

  const say = lang === "ar" ? DAY_AR : DAY_EN;
  const sayMonth = lang === "ar" ? MONTH_AR : MONTH_EN;
  const cur = currencyLabel(t);
  const link = invoiceLinks(id ?? "sales", filters, session, base);

  /** The columns: days, or the months of a long period and of a server that has no days yet. */
  const columns = useMemo(() => {
    if (days) return days.days.map((d) => ({ date: d.date, end: d.date, total: d.total, count: d.count, name: say.format(new Date(d.date)) }));
    if (!measure || (byDay && status !== "error")) return [];
    return measure.monthly.map((m) => ({ date: m.start_date, end: m.end_date, total: m.total, count: m.count, name: sayMonth.format(new Date(m.month)) }));
  }, [days, measure, byDay, status, say, sayMonth]);
  const floor = useMemo(() => (days ? layDays(columns.map((c) => c.date), lang, narrow) : layMonths(columns.map((c) => c.date.slice(0, 8) + "01"), lang)), [days, columns, lang, narrow]);
  const values = useMemo(() => columns.map((c) => Math.max(0, Number(c.total))), [columns]);
  const best = days?.best ? days.days.findIndex((d) => d.date === days.best!.date) : -1;
  const compact = (v: string) => compactValue(Number(v), Number(v), t, rtl);
  const headId = useId();

  if (source.status === "error")
    return (
      <section className="stage" aria-label={label}>
        <div className="dash-state" role="alert">
          <p>{t(source.forbidden ? "dv.denied" : "dv.failed")}</p>
          {!source.forbidden && <button type="button" className="btn btn--on-ink" onClick={source.reload}>{t("sales.err.retry")}</button>}
        </div>
      </section>
    );

  const loading = source.status === "loading";
  const anything = values.some((v) => v > 0);
  return (
    <section className={"stage" + (source.updating && !loading ? " is-updating" : "")} aria-label={label} aria-busy={source.updating || undefined}>
      <div className="stage__head">
        {measure ? <div className="stage__lead" id={headId}><KpiCell item={measure.item} lead /></div> : <div className="stage__lead" aria-hidden="true"><span className="skel" style={{ inlineSize: 110 }} /><span className="skel stage__skel" /></div>}
        <div className="stage__tools">
          {measures.length > 1 && <Pair name={t("dv.stage.what")} options={measures.map((m) => ({ id: m.id, label: t("dv." + m.id) }))} value={measure.id} onChange={(m) => setChosen(m as Measure)} />}
          {anything && <Pair className="pair--view" name={t("dv.stage.view")} options={[{ id: "up", label: t("dv.stage.up") }, { id: "flat", label: t("dv.stage.flat") }]} value={flat ? "flat" : "up"} onChange={(v) => setFlat(v === "flat")} />}
        </div>
      </div>
      {anything ? (
        <Field
          floor={floor}
          values={values}
          rtl={rtl}
          flat={flat}
          label={t("dv.stage.aria", { what: measure ? t("dv." + measure.id) : "" })}
          best={best >= 0 ? { i: best, note: <><b>{compact(days!.best!.total)}</b> {t("dv.stage.best")}</> } : null}
          onPick={link.month ? (i) => navigate(link.month!({ month: "", start_date: columns[i].date, end_date: columns[i].end, partial: false })) : undefined}
          card={(i) => (
            <>
              <p className="field3d__day">{columns[i].name}</p>
              <p className="field3d__total"><span className="num">{formatValue(columns[i].total, "currency")}</span> {cur}</p>
              <p className="field3d__day">{t("dv.stage.count", { n: intText(columns[i].count) })}</p>
            </>
          )}
          fallback={<Months values={(measure?.monthly ?? []).map((m) => Number(m.total))} />}
        />
      ) : (
        <div className="field3d field3d--empty">{!loading && (status !== "loading" || !byDay) && <p>{t(id === "purchases" ? "dv.empty.purchases" : "dv.empty.sales")}</p>}</div>
      )}
      {days && anything && (
        <p className="stage__facts">
          <span>{t("dv.stage.average")} <b><span className="num">{formatValue(days.average ?? "0", "currency")}</span> {cur}</b></span>
          <span className="stage__hint">{t(link.month ? "dv.stage.hint" : "dv.stage.hintRead")}</span>
        </p>
      )}
      {(cells.length > 0 || loading) && (
        <div className="stage__cells">
          {loading
            ? Array.from({ length: expect }, (_, i) => <div className="kpi-cell" key={i} aria-hidden="true"><span className="skel" style={{ inlineSize: 90 }} /><span className="skel stage__skel" /></div>)
            : cells.map((item) => <KpiCell key={item.label} item={item} />)}
        </div>
      )}
    </section>
  );
}

/** Without 3D the months stand as plain columns. */
function Months({ values }: { values: number[] }) {
  const top = Math.max(...values, 1);
  return (
    <div className="stage__months" aria-hidden="true">
      {values.map((v, i) => <span key={i} style={{ blockSize: `max(2px, ${(100 * v) / top}%)` }} />)}
    </div>
  );
}
