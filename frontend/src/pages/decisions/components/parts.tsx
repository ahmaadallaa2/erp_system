import type { ReactNode } from "react";
import { DocIcon } from "../../invoices/components/icons";
import { StateCard } from "../../invoices/components/InvoiceStates";
import { NumberInput, type Errors } from "../../../components/ui/form";
import { decimalText, isDecimal, lineCents, quantityText, toCents } from "../../../lib/decimal";
import { currencyLabel } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import type { Decision, DecisionLine, DecisionStatus, Range } from "../contract";

/** The endpoints are not on this server yet. */
export function NotAvailable({ retry }: { retry: () => void }) {
  const { t } = useI18n();
  return (
    <div role="status">
      <StateCard icon={<DocIcon />} title={t("dec.off.title")} body={t("dec.off.body")} action={<button type="button" className="btn btn--outline" onClick={retry}>{t("sales.err.retry")}</button>} />
    </div>
  );
}

export function PreviewNote() {
  const { t } = useI18n();
  return <p className="note note--in">{t("dec.preview")}</p>;
}

export function DecisionBadge({ status }: { status: DecisionStatus }) {
  const { t } = useI18n();
  return <span className={"status " + (status === "accepted" || status === "edited" ? "status--posted" : "status--draft")}>{t("dec.s." + status)}</span>;
}

/** One numbered step of the page. Its heading takes the focus when the step before it is done. */
export function Step({ id, n, title, children }: { id: string; n: number; title: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="panel step" aria-labelledby={"step-" + id}>
      <h2 className="panel__title step__title" id={"step-" + id} tabIndex={-1}>
        <span className="step__n" aria-hidden="true">{n}</span>
        <span className="sr-only">{t("dec.step", { n })} </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Money({ value }: { value: string }) {
  const { t } = useI18n();
  return <><span className="num">{decimalText(value)}</span> {currencyLabel(t)}</>;
}

/** Where the bars of one row end, so all of them are drawn to one scale. Only for drawing: no number on the page comes from it. */
export const scaleOf = (values: (string | null | undefined)[]) => Math.max(0, ...values.map(Number).filter(Number.isFinite));

/** A likely range on a line from 0, or one measured value. It repeats the numbers beside it, so a screen reader skips it. */
export function RangeBar({ range, actual, max }: { range?: Range; actual?: string; max: number }) {
  if (!(max > 0)) return null;
  const at = (v: string) => Math.min(100, Math.max(0, (Number(v) / max) * 100));
  return (
    <span className="range" aria-hidden="true">
      {range?.low && range.high && <span className="range__span" style={{ insetInlineStart: at(range.low) + "%", inlineSize: at(range.high) - at(range.low) + "%" }} />}
      {range && <span className="range__at" style={{ insetInlineStart: at(range.expected) + "%" }} />}
      {actual !== undefined && <span className="range__at range__at--actual" style={{ insetInlineStart: at(actual) + "%" }} />}
    </span>
  );
}

/** An estimate with its range. Without a range it says so, because the number alone would look certain. `max` draws the range too. */
export function Estimate({ range, money, max }: { range: Range | null | undefined; money?: boolean; max?: number }) {
  const { t } = useI18n();
  const show = (v: string) => (money ? decimalText(v) : quantityText(v));
  if (!range?.expected) return <span className="est__range">{t("dec.unknown")}</span>;
  return (
    <span className="est">
      <span className="est__value"><span className="sr-only">{t("dec.about")} </span><span className="num">{show(range.expected)}</span></span>
      {max !== undefined && <RangeBar range={range} max={max} />}
      <span className="est__range">{range.low && range.high ? t("dec.range", { low: show(range.low), high: show(range.high) }) : t("dec.noRange")}</span>
    </span>
  );
}

export function ProductName({ line }: { line: DecisionLine }) {
  return (
    <>
      <bdi className="lines__name">{line.product.name}</bdi>
      <span className="dec-code"><span className="num">{line.product.sku}</span></span>
    </>
  );
}

export function checkQuantities(t: (key: string) => string, lines: DecisionLine[], quantities: Record<string, string>): Errors {
  const e: Errors = {};
  for (const l of lines) if (!isDecimal(quantities[l.id] ?? "")) e["quantities." + l.id] = t("dec.qty.required");
  return e;
}

export const toLineQuantities = (doc: Decision, quantities: Record<string, string>) => doc.lines.map((l) => ({ line: l.id, quantity: quantities[l.id] }));

/** One quantity per product, with a preview of the cost while typing. The totals that count come back from the server. */
export function QuantityTable({ doc, quantities, errors, onChange }: { doc: Decision; quantities: Record<string, string>; errors: Errors; onChange: (quantities: Record<string, string>) => void }) {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const total = doc.lines.reduce((sum, l) => sum + (lineCents(quantities[l.id] ?? "", l.unit_cost) ?? 0n), 0n);
  return (
    <>
      <div className="lines lines--read">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("dec.c.product")}</th>
              <th scope="col" className="num-col dec-w-s">{t("dec.c.stockNow")}</th>
              <th scope="col" className="num-col dec-w-m">{t("dec.c.unitCost")} ({cur})</th>
              <th scope="col" className="dec-w-m">{t("dec.c.quantity")}</th>
            </tr>
          </thead>
          <tbody>
            {doc.lines.map((l) => {
              const error = errors["quantities." + l.id];
              return (
                <tr key={l.id}>
                  <th scope="row"><ProductName line={l} /></th>
                  <td className="num-col" data-label={t("dec.c.stockNow")}><span className="num">{quantityText(l.stock_now)}</span> <bdi className="lines__unit">{l.product.unit}</bdi></td>
                  <td className="num-col" data-label={`${t("dec.c.unitCost")} (${cur})`}><span className="num">{decimalText(l.unit_cost)}</span></td>
                  <td data-label={t("dec.c.quantity")}>
                    <NumberInput value={quantities[l.id] ?? ""} aria-label={t("dec.qty.of", { name: l.product.name })} aria-invalid={error ? true : undefined} aria-describedby={error ? "q-" + l.id : undefined} onChange={(q) => onChange({ ...quantities, [l.id]: q })} />
                    {error && <p className="fld__error" id={"q-" + l.id}>{error}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <dl className="facts dec-preview">
        <div><dt>{t("dec.preview.total")}</dt><dd><Money value={decimalText(total).replace(/,/g, "")} /></dd></div>
        <div><dt>{t("dec.c.budget")}</dt><dd><Money value={doc.budget} /></dd></div>
      </dl>
      <p className={total > toCents(doc.budget) ? "warn-text" : "fld__hint"} role="status">{t(total > toCents(doc.budget) ? "dec.preview.over" : "dec.preview.note")}</p>
    </>
  );
}
