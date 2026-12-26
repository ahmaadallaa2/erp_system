import type { ReactNode } from "react";
import { quantityText } from "../../../lib/decimal";
import { currencyLabel } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import type { Decision, Scenario, ScenarioKey } from "../contract";
import { Estimate, ProductName, scaleOf, Step } from "./parts";

const ORDER: ScenarioKey[] = ["proposal", "own", "nothing"];

/** Step 4: the proposal, the owner's quantities and buying nothing, measure by measure. None of them is marked as the best. */
export function Scenarios({ doc, scenarios, stale }: { doc: Decision; scenarios: Scenario[]; stale: boolean }) {
  const { t } = useI18n();
  const shown = ORDER.map((key) => scenarios.find((s) => s.key === key)).filter((s) => s !== undefined);
  const scale = (key: "days_out_of_stock" | "stock_left" | "cash_tied_up") => scaleOf(shown.map((s) => s[key]?.high ?? s[key]?.expected));
  const head = (
    <thead>
      <tr>
        <td />
        {shown.map((s) => <th key={s.key} scope="col">{t("dec.sc." + s.key)}</th>)}
      </tr>
    </thead>
  );
  const row = (label: string, hint: string | null, cell: (s: Scenario) => ReactNode) => (
    <tr>
      <th scope="row">{label}{hint && <span className="fld__hint">{hint}</span>}</th>
      {shown.map((s) => <td key={s.key}>{cell(s)}</td>)}
    </tr>
  );
  return (
    <Step id="scenarios" n={4} title={t("dec.sc.title")}>
      <p className="fld__hint dec-lead">{t("dec.sc.lead")}</p>
      <div className={"compare" + (stale ? " is-stale" : "")}>
        <table aria-label={t("dec.sc.title")}>
          {head}
          <tbody>
            {row(t("dec.m.days"), t("dec.m.days.hint"), (s) => <Estimate range={s.days_out_of_stock} max={scale("days_out_of_stock")} />)}
            {row(t("dec.m.stock"), t("dec.m.stock.hint"), (s) => (s.stock_left ? <Estimate range={s.stock_left} max={scale("stock_left")} /> : <span className="est__range">{t("dec.m.units")}</span>))}
            {row(`${t("dec.m.cash")} (${currencyLabel(t)})`, t("dec.m.cash.hint"), (s) => <Estimate range={s.cash_tied_up} max={scale("cash_tied_up")} money />)}
          </tbody>
        </table>
        <details className="dec-more">
          <summary>{t("dec.byProduct")}</summary>
          {doc.lines.map((l) => {
            const of = (s: Scenario) => s.lines.find((x) => x.line === l.id);
            return (
              <table key={l.id}>
                <caption><ProductName line={l} /></caption>
                {head}
                <tbody>
                  {row(t("dec.m.bought"), null, (s) => { const x = of(s); return x ? <span className="num">{quantityText(x.quantity)}</span> : t("dec.unknown"); })}
                  {row(t("dec.m.days"), null, (s) => <Estimate range={of(s)?.days_out_of_stock} />)}
                  {row(t("dec.m.stock"), null, (s) => <Estimate range={of(s)?.stock_left} />)}
                </tbody>
              </table>
            );
          })}
        </details>
      </div>
    </Step>
  );
}
