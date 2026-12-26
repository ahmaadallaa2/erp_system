import { DeltaPill } from "../../../components/charts/DeltaPill";
import { compactValue, figureText, formatValue } from "../../../components/charts/format";
import { Sparkline } from "../../../components/charts/Sparkline";
import type { Polarity } from "../../../components/charts/types";
import { COMPANY_SETTINGS } from "../../../lib/company";
import { currencyLabel, intText } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import type { ApiCount, ApiFigure } from "../viewsApi";
import type { Source } from "./Card";

export interface KpiItem {
  label: string;
  /** With the change against the period before, or a value alone. */
  figure: ApiFigure | ApiCount | { value: string | number };
  /** A number of things instead of an amount of money. */
  count?: boolean;
  polarity?: Polarity;
  /** The same figure month by month. */
  months?: { values: string[]; partial: boolean; names?: string[] };
  /** Said under a value that has no change, for example "today". */
  note?: string;
}

/** One figure: its name, its shape, its value and its change. `lead` leaves the shape to the card around it. */
export function KpiCell({ item: { label, figure, count, polarity = "neutral", months, note }, lead }: { item: KpiItem; lead?: boolean }) {
  const { t, lang } = useI18n();
  const rtl = lang === "ar";
  const { value } = figure;
  const text = value === null ? null : String(value);
  const previous = "previous" in figure ? figure.previous : undefined;
  const change = "change_percent" in figure ? figure.change_percent : null;
  const exact = text !== null && figureText({ value: text, format: count ? "integer" : "currency", unit: COMPANY_SETTINGS.currencyCode }, t);
  const before = previous === null || previous === undefined ? "" : count ? intText(Number(previous)) : compactValue(Number(previous), Number(previous), t, rtl);
  return (
    <div className="kpi-cell">
      <div className="kpi-cell__head">
        <h2 className="kpi-cell__label">{label}</h2>
        {months && !lead && <Sparkline values={months.values} rtl={rtl} partialEnd={months.partial} />}
      </div>
      <p className="kpi-cell__value" title={exact || undefined}>
        {text === null ? t("ui.blank") : <span className="num">{count ? formatValue(text, "integer") : intText(Number(text))}</span>}
        {text !== null && !count && <span className="cur">{currencyLabel(t)}</span>}
      </p>
      <div className="kpi-cell__foot">
        {change !== null ? (
          <DeltaPill delta={{ pct: change, polarity, label: t("dv.against", { v: before }) }} />
        ) : (
          <p className="kpi-cell__note">{note ?? (previous === null ? t("dv.noPrevious") : before ? t("dv.previous", { v: before }) : "")}</p>
        )}
      </div>
    </div>
  );
}

/** The figures a view starts with: value, change and shape, in one band. */
export function KpiBand({ source, items, cells, label }: { source: Source; items: KpiItem[]; /** Placeholders while loading. */ cells: number; label: string }) {
  const { t } = useI18n();
  if (source.status === "error")
    return (
      <section className="kpi-band kpi-band--state" aria-label={label}>
        <div className="dash-state" role="alert">
          <p>{t(source.forbidden ? "dv.denied" : "dv.failed")}</p>
          {!source.forbidden && <button type="button" className="btn btn--outline btn--row" onClick={source.reload}>{t("sales.err.retry")}<span className="sr-only">: {label}</span></button>}
        </div>
      </section>
    );
  if (source.status === "loading")
    return (
      <section className="kpi-band" aria-label={label} aria-busy="true">
        {Array.from({ length: cells }, (_, i) => (
          <div className="kpi-cell" key={i} aria-hidden="true">
            <div className="kpi-cell__head"><span className="skel" style={{ inlineSize: 90 }} /></div>
            <p className="kpi-cell__value"><span className="skel" style={{ inlineSize: 150 }} /></p>
            <div className="kpi-cell__foot"><span className="skel" style={{ inlineSize: 120 }} /></div>
          </div>
        ))}
      </section>
    );
  return (
    <section className={"kpi-band" + (source.updating ? " is-updating" : "")} aria-label={label} aria-busy={source.updating || undefined}>
      {items.map((item) => <KpiCell key={item.label} item={item} />)}
    </section>
  );
}
