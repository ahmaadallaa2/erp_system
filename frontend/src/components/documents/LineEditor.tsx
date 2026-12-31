import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, quantityText, toCents, isDecimal } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { PlusIcon } from "../../pages/invoices/components/icons";
import type { Product } from "../../pages/products/product";
import { NumberInput, type Errors } from "../ui/form";
import { TrashIcon } from "../ui/RowActions";
import { emptyLine, type Line } from "./lines";
import { atOrBelowCost, lineValue } from "./money";
import { ProductPicker } from "./pickers";

interface Props {
  session: Session;
  lines: Line[];
  onChange: (lines: Line[]) => void;
  errors: Errors;
  /** Title of the price column; without one the document has no prices. */
  priceLabel?: string;
  /** The price a line takes from its product. */
  priceFrom?: "sale_price" | "cost_price";
  stockedOnly?: boolean;
  /** Shows the column for a discount in percent. */
  discounts?: boolean;
  /** What the warehouse holds; a line that takes more is marked. */
  available?: Map<string, string> | null;
  /** The discount on the whole document. With it, whoever may see cost is warned of a price at or below it. */
  belowCost?: string;
}

/** The lines of an invoice or a stock document. Enter goes to the next line and adds one after the last. */
export function LineEditor({ session, lines, onChange, errors, priceLabel, priceFrom, stockedOnly, discounts, available, belowCost }: Props) {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const table = useRef<HTMLDivElement>(null);
  const focusRow = useRef<string | null>(null);

  useEffect(() => {
    if (!focusRow.current) return;
    table.current?.querySelector<HTMLElement>(`[data-row="${focusRow.current}"] input`)?.focus();
    focusRow.current = null;
  }, [lines]);

  const change = (key: string, part: Partial<Line>) => onChange(lines.map((l) => (l.key === key ? { ...l, ...part } : l)));
  const add = () => {
    const line = emptyLine();
    focusRow.current = line.key;
    onChange([...lines, line]);
  };
  const remove = (key: string) => {
    const i = lines.findIndex((l) => l.key === key);
    const rest = lines.filter((l) => l.key !== key);
    const next = rest.length ? rest : [emptyLine()];
    focusRow.current = next[Math.min(i, next.length - 1)].key;
    onChange(next);
  };
  const pick = (line: Line, p: Product) => {
    const price = (priceFrom && p[priceFrom]) || "";
    change(line.key, {
      product: { id: p.id, name: p.name, stocked: p.product_type !== "service", tax: p.tax_category },
      quantity: line.quantity || "1",
      price: Number(price) ? price.replace(/\.?0+$/, "") : line.price,
    });
    window.setTimeout(() => table.current?.querySelector<HTMLInputElement>(`[data-row="${line.key}"] .line-qty`)?.focus(), 0);
  };
  const onKey = (e: KeyboardEvent, line: Line) => {
    if (e.key !== "Enter" || e.defaultPrevented) return;
    e.preventDefault();
    const next = lines[lines.indexOf(line) + 1];
    if (next) table.current?.querySelector<HTMLElement>(`[data-row="${next.key}"] input`)?.focus();
    else add();
  };

  const costs = useCosts(session, belowCost === undefined ? [] : lines);
  const loses = belowCost === undefined ? () => false : atOrBelowCost(lines, belowCost, costs);

  // The same product may be on several lines: what counts is their sum.
  const wanted = new Map<string, bigint>();
  if (available) for (const l of lines) if (l.product && isDecimal(l.quantity)) wanted.set(l.product.id, (wanted.get(l.product.id) ?? 0n) + toCents(l.quantity));

  return (
    <div className="lines" ref={table}>
      <table aria-label={t("doc.lines")}>
        <thead>
          <tr>
            <th scope="col">{t("sales.dlg.c.product")}</th>
            <th scope="col" className="lines__qty">{t("sales.dlg.c.qty")}</th>
            {priceLabel && <th scope="col" className="lines__price">{priceLabel} ({cur})</th>}
            {discounts && <th scope="col" className="lines__off">{t("vat.off")}</th>}
            {priceLabel && <th scope="col" className="lines__total num-col">{t("sales.dlg.c.total")} ({cur})</th>}
            <th scope="col" className="lines__del"><span className="sr-only">{t("sales.c.actions")}</span></th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l, i) => {
            const n = i + 1;
            const error = (field: string) => errors[`lines.${l.key}.${field}`];
            const total = priceLabel ? lineValue(l) : null;
            const held = l.product?.stocked && available ? (available.get(l.product.id) ?? "0") : null;
            const short = held !== null && l.product !== null && (wanted.get(l.product.id) ?? 0n) > toCents(held);
            return (
              <tr key={l.key} data-row={l.key} onKeyDown={(e) => onKey(e, l)}>
                <td data-label={t("sales.dlg.c.product")} className="lines__product">
                  <ProductPicker session={session} value={l.product?.name ?? ""} label={t("doc.line.product", { n })} invalid={Boolean(error("product"))} stockedOnly={stockedOnly} price={priceFrom} available={available} onPick={(p) => pick(l, p)} />
                  {error("product") && <p className="fld__error">{error("product")}</p>}
                </td>
                <td data-label={t("sales.dlg.c.qty")}>
                  <NumberInput className="line-qty" aria-label={t("doc.line.qty", { n })} aria-invalid={error("quantity") ? true : undefined} value={l.quantity} onChange={(quantity) => change(l.key, { quantity })} />
                  {held !== null && <p className={short ? "warn-text" : "fld__hint"}>{t("doc.available", { n: quantityText(held) })}</p>}
                  {error("quantity") && <p className="fld__error">{error("quantity")}</p>}
                </td>
                {priceLabel && (
                  <td data-label={priceLabel}>
                    <NumberInput aria-label={t("doc.line.price", { n })} aria-invalid={error("price") ? true : undefined} value={l.price} onChange={(price) => change(l.key, { price })} />
                    {error("price") && <p className="fld__error">{error("price")}</p>}
                    {!error("price") && loses(l) && <p className="warn-text" role="status">{t("cost.below", { cost: decimalText(costs.get(l.product?.id ?? "") ?? "0"), cur })}</p>}
                  </td>
                )}
                {discounts && (
                  <td data-label={t("vat.off")}>
                    <NumberInput aria-label={t("vat.off.line", { n })} aria-invalid={error("discount") ? true : undefined} value={l.discount ?? ""} onChange={(discount) => change(l.key, { discount })} />
                    {error("discount") && <p className="fld__error">{error("discount")}</p>}
                  </td>
                )}
                {priceLabel && <td data-label={t("sales.dlg.c.total")} className="num-col lines__sum"><span className="num">{total === null ? "—" : decimalText(total)}</span></td>}
                <td className="lines__del">
                  <button type="button" className="icon-btn icon-btn--danger" aria-label={t("doc.line.remove", { n })} title={t("doc.line.remove", { n })} onClick={() => remove(l.key)}><TrashIcon /></button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <button type="button" className="btn btn--outline lines__add" onClick={add}><PlusIcon />{t("doc.line.add")}</button>
    </div>
  );
}

/** The average cost of the goods on the lines, for whoever may see it. Read once for each product. */
function useCosts(session: Session, lines: Line[]): ReadonlyMap<string, string> {
  const sees = can(session.user, "inventory.cost.view") && can(session.user, "inventory.product.view");
  const [costs, setCosts] = useState<ReadonlyMap<string, string>>(new Map());
  const asked = useRef(new Set<string>());
  const wanted = sees ? lines.flatMap((l) => (l.product?.stocked ? [l.product.id] : [])).join() : "";
  useEffect(() => {
    for (const id of wanted.split(",")) {
      if (!id || asked.current.has(id)) continue;
      asked.current.add(id);
      // Only a warning: without an answer there is none.
      api.get<Product>(`/inventory/products/${id}/`).then((p) => setCosts((now) => new Map(now).set(id, p.average_cost ?? "0")), () => asked.current.delete(id));
    }
  }, [wanted]);
  return costs;
}
