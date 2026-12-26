import { useLeaveGuard } from "../../../components/documents/useLeaveGuard";
import { Submit } from "../../../components/ui/Dialog";
import { FormAlert, NumberInput, useForm, type Errors } from "../../../components/ui/form";
import { decimalText, inputText, isDecimal, quantityText } from "../../../lib/decimal";
import { currencyLabel } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import type { Decision, Proposal } from "../contract";
import { Estimate, Money, ProductName, Step } from "./parts";

const REASONS = ["covers_forecast", "minimum_order", "budget_limited", "enough_stock", "rarely_sold", "minimum_too_large", "arrives_too_late", "little_history"];

/** Step 3: what the server proposes. While the decision is open, the owner can change a forecast and ask for it again. */
export function ProposalStep({ doc, proposal, open, onRecalculate, onDirty }: { doc: Decision; proposal: Proposal; open: boolean; onRecalculate: (forecasts: { line: string; value: string }[]) => Promise<void>; onDirty: (dirty: boolean) => void }) {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const start = Object.fromEntries(proposal.lines.map((l) => [l.line, inputText(l.forecast.expected)]));
  const changed = (forecasts: Record<string, string>) => proposal.lines.filter((l) => forecasts[l.line] !== start[l.line]).map((l) => ({ line: l.line, value: forecasts[l.line] }));
  const form = useForm({ forecasts: start }, (v) => {
    const e: Errors = {};
    for (const l of proposal.lines) if (!isDecimal(v.forecasts[l.line])) e["forecasts." + l.line] = t("dec.fc.required");
    return e;
  });
  const { forecasts } = form.values;
  const dirty = open && changed(forecasts).length > 0;
  const guard = useLeaveGuard(dirty);
  const lines = new Map(doc.lines.map((l) => [l.id, l]));
  const update = (next: Record<string, string>) => {
    form.set({ forecasts: next });
    onDirty(changed(next).length > 0);
  };

  return (
    <Step id="proposal" n={3} title={t("dec.prop.title")}>
      <p className="fld__hint dec-lead">{proposal.range_percent ? t("dec.prop.leadPercent", { n: proposal.range_percent }) : t("dec.prop.lead")}</p>
      <form ref={form.formRef} noValidate onSubmit={(e) => { e.preventDefault(); if (dirty) void form.submit((v) => onRecalculate(changed(v.forecasts))); }}>
        <FormAlert text={form.formError ?? form.errors.forecasts ?? null} />
        <div className={"lines lines--read" + (dirty ? " is-stale" : "")}>
          <table>
            <thead>
              <tr>
                <th scope="col">{t("dec.c.product")}</th>
                <th scope="col" className="dec-w-m">{t("dec.c.forecast")}</th>
                <th scope="col" className="num-col dec-w-s">{t("dec.c.quantity")}</th>
                <th scope="col" className="num-col dec-w-s">{t("dec.c.unitCost")} ({cur})</th>
                <th scope="col" className="num-col dec-w-s">{t("dec.c.total")} ({cur})</th>
                <th scope="col" className="dec-w-l dec-reason">{t("dec.c.reason")}</th>
              </tr>
            </thead>
            <tbody>
              {proposal.lines.map((p) => {
                const line = lines.get(p.line);
                if (!line) return null;
                const error = form.errors["forecasts." + p.line];
                const mine = doc.own_plan?.lines.find((x) => x.line === p.line);
                const known = p.reasons.filter((x) => REASONS.includes(x));
                return (
                  <tr key={p.line}>
                    <th scope="row"><ProductName line={line} /></th>
                    <td data-label={t("dec.c.forecast")}>
                      {open ? (
                        <>
                          <NumberInput value={forecasts[p.line]} aria-label={t("dec.fc.of", { name: line.product.name })} aria-invalid={error ? true : undefined} aria-describedby={"f-" + p.line} onChange={(x) => update({ ...forecasts, [p.line]: x })} />
                          <p className={error ? "fld__error" : "fld__hint"} id={"f-" + p.line}>{error ?? (forecasts[p.line] !== start[p.line] ? t("dec.fc.changed") : t("dec.range", { low: quantityText(p.forecast.low), high: quantityText(p.forecast.high) }))}</p>
                        </>
                      ) : (
                        <Estimate range={p.forecast} />
                      )}
                      {p.forecast_source === "owner" && <p className="fld__hint">{t("dec.fc.yours", { n: quantityText(p.system_forecast) })}</p>}
                    </td>
                    <td className="num-col dec-out" data-label={t("dec.c.quantity")}><strong className="num">{quantityText(p.quantity)}</strong> <bdi className="lines__unit">{line.product.unit}</bdi>{mine && <p className="fld__hint">{t("dec.own.yours", { n: quantityText(mine.quantity) })}</p>}</td>
                    <td className="num-col dec-out" data-label={`${t("dec.c.unitCost")} (${cur})`}><span className="num">{decimalText(line.unit_cost)}</span></td>
                    <td className="num-col dec-out" data-label={`${t("dec.c.total")} (${cur})`}><span className="num">{decimalText(p.total)}</span></td>
                    <td className="dec-reason dec-out" data-label={t("dec.c.reason")}>{known.length ? known.map((x) => <span key={x}>{t("dec.r." + x)}</span>) : t("dec.r.other")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <dl className={"facts dec-preview" + (dirty ? " is-stale" : "")}>
          <div><dt>{t("dec.c.budget")}</dt><dd><Money value={doc.budget} /></dd></div>
          <div><dt>{t("dec.used")}</dt><dd><Money value={proposal.budget_used} /></dd></div>
          <div><dt>{t("dec.left")}</dt><dd><Money value={proposal.budget_left} /></dd></div>
        </dl>
        {open && (
          <div className="dec-actions">
            {dirty && <Submit label={t("dec.recalc")} busy={form.busy} />}
            {dirty && <button type="button" className="btn btn--outline" onClick={() => !form.busy && update(start)}>{t("dec.undo")}</button>}
            <p className="fld__hint" role="status">{t(dirty ? "dec.stale" : "dec.fc.hint")}</p>
          </div>
        )}
      </form>
      {guard.dialog}
    </Step>
  );
}
