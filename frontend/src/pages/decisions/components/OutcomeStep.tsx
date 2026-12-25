import { useCallback, type ReactNode } from "react";
import { ErrorState } from "../../../components/ui/states";
import { decimalText, quantityText } from "../../../lib/decimal";
import { currencyLabel } from "../../../lib/format";
import { momentText } from "../../../lib/dates";
import { useI18n } from "../../../lib/i18n";
import { useRemote } from "../../../lib/useRemote";
import { isoDateText } from "../../invoices/lib/data";
import type { Decision, Measure, Outcome } from "../contract";
import { Estimate, ProductName, Step } from "./parts";

/** Step 6: what was expected against what happened. It compares, and does not say that the decision caused it. */
export function OutcomeStep({ doc, load }: { doc: Decision; load: () => Promise<Outcome> }) {
  const { t, lang } = useI18n();
  const { status, data, forbidden, reload } = useRemote<Outcome | null>(useCallback(() => load(), [load]), null);
  const row = (label: string, m: Measure | null, money = false) => (
    <tr>
      <th scope="row">{label}</th>
      <td data-label={t("dec.o.expected")}>{m?.expected ? <Estimate range={m.expected} money={money} /> : <span className="est__range">{t("dec.unknown")}</span>}</td>
      <td data-label={t("dec.o.actual")}>
        {m?.actual == null ? <span className="est__range">{t("dec.o.notYet")}</span> : (
          <span className="est"><span className="est__value num">{money ? decimalText(m.actual) : quantityText(m.actual)}</span>{m.position && <span className="est__range">{t("dec.o." + m.position)}</span>}</span>
        )}
      </td>
    </tr>
  );
  const table = (rows: ReactNode, caption?: ReactNode) => (
    <table aria-label={caption ? undefined : t("dec.o.title")}>
      {caption && <caption>{caption}</caption>}
      <thead><tr><td /><th scope="col">{t("dec.o.expected")}</th><th scope="col">{t("dec.o.actual")}</th></tr></thead>
      <tbody>{rows}</tbody>
    </table>
  );
  return (
    <Step id="outcome" n={6} title={t("dec.o.title")}>
      {status === "error" ? <ErrorState forbidden={forbidden} retry={reload} /> : !data ? <p className="fld__hint" role="status">{t("ui.loading")}</p> : (
        <>
          <p className="fld__hint dec-lead">
            {data.state === "measured" && data.measured_at ? t("dec.o.measuredAt", { date: momentText(data.measured_at, lang) }) : t("dec.o.due", { date: isoDateText(data.measure_on, lang) })} {t("dec.o.basis." + data.basis)}
          </p>
          <div className="compare compare--two">
            {table(<>
              {row(t("dec.m.days"), data.days_out_of_stock)}
              {row(t("dec.m.stock"), data.stock_left)}
              {row(`${t("dec.m.cash")} (${currencyLabel(t)})`, data.cash_tied_up, true)}
            </>)}
            <details className="dec-more">
              <summary>{t("dec.byProduct")}</summary>
              {doc.lines.map((l) => {
                const x = data.lines.find((y) => y.line === l.id);
                return <div key={l.id}>{table(<>{row(t("dec.m.days"), x?.days_out_of_stock ?? null)}{row(t("dec.m.stock"), x?.stock_left ?? null)}</>, <ProductName line={l} />)}</div>;
              })}
            </details>
          </div>
          <p className="note">{t("dec.o.cause")}</p>
        </>
      )}
    </Step>
  );
}
