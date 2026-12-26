import { currencyLabel, intText } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import type { Source } from "./Card";
import { KpiCell, type KpiItem } from "./KpiBand";

/**
 * The first figure of the overview, on the ink of the menu and the login page. Its months stand as columns under it,
 * and the newest one is gold: the last thing that happened. The exact months are in the chart below and in its table.
 */
export function LeadFigure({ source, item, label }: { source: Source; item: KpiItem | undefined; label: string }) {
  const { t } = useI18n();
  if (source.status === "error")
    return (
      <section className="dash-lead" aria-label={label}>
        <div className="dash-state" role="alert">
          <p>{t(source.forbidden ? "dv.denied" : "dv.failed")}</p>
          {!source.forbidden && <button type="button" className="btn btn--outline btn--row" onClick={source.reload}>{t("sales.err.retry")}<span className="sr-only">: {label}</span></button>}
        </div>
      </section>
    );
  if (!item) return <section className="dash-lead" aria-label={label} aria-busy="true" />;

  const { values = [], names = [], partial = false } = item.months ?? {};
  const numbers = values.map(Number);
  const top = Math.max(...numbers, 0);
  // Columns stand on zero. A figure that fell below it is told by the chart, not here.
  const columns = numbers.length > 1 && top > 0 && numbers.every((n) => n >= 0);
  return (
    <section className={"dash-lead" + (source.updating ? " is-updating" : "")} aria-label={label} aria-busy={source.updating || undefined}>
      <KpiCell item={item} lead />
      {columns && (
        <div className="dash-lead__months" aria-hidden="true">
          {numbers.map((n, i) => (
            <span
              key={names[i] ?? i}
              title={names[i] + ": " + intText(n) + " " + currencyLabel(t)}
              data-partial={(partial && i === numbers.length - 1) || undefined}
              style={{ blockSize: `max(2px, ${(100 * n) / top}%)` }}
            />
          ))}
        </div>
      )}
    </section>
  );
}
