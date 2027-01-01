import { useEffect, useRef, type KeyboardEvent } from "react";
import { decimalText, inputText, isDecimal, lineCents, quantityText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { PlusIcon } from "../../pages/invoices/components/icons";
import type { Product, ProductUnit } from "../../pages/products/product";
import { NumberInput, type Errors } from "../ui/form";
import { TrashIcon } from "../ui/RowActions";
import { baseQuantity, emptyLine, type Line } from "./lines";
import { atOrBelowCost, lineValue } from "./money";
import { isTracked, type Move } from "./lots";
import { LotsField } from "./LotsField";
import { ProductPicker } from "./pickers";
import { centsText, usePricesFixed, useProducts, useSuggestions } from "./prices";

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
  /** Lets a line be in another unit of its product. */
  units?: boolean;
  /** The price stays for the unit of the product, as the cost on a stock document does. */
  priceOfBase?: boolean;
  /** A sale: its prices come from the price lists, for this customer. */
  sale?: { customer: string | null };
  /** How the goods move, for the serial numbers and batches of tracked products. */
  moves?: { move: Move; warehouse: string; freshOn?: string; /** From a supplier: what gets its number when it leaves has none yet. */ bought?: boolean };
}

/** The lines of an invoice or a stock document. Enter goes to the next line and adds one after the last. */
export function LineEditor({ session, lines, onChange, errors, priceLabel, priceFrom, stockedOnly, discounts, available, belowCost, units, priceOfBase, sale, moves }: Props) {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const table = useRef<HTMLDivElement>(null);
  const focusRow = useRef<string | null>(null);

  useEffect(() => {
    if (!focusRow.current) return;
    table.current?.querySelector<HTMLElement>(`[data-row="${focusRow.current}"] input`)?.focus();
    focusRow.current = null;
  }, [lines]);

  // An answer of the server may come after the lines have changed.
  const now = useRef(lines);
  now.current = lines;
  const change = (key: string, part: Partial<Line>) => {
    now.current = now.current.map((l) => (l.key === key ? { ...l, ...part } : l));
    onChange(now.current);
  };
  // The numbers that were chosen are in the warehouse of before. One that is only written on leaving is in none.
  const place = useRef(moves?.warehouse);
  useEffect(() => {
    const gone = (l: Line) => Boolean(l.lots?.length) && l.product?.tracked_on !== "out";
    if (place.current && moves && moves.move !== "IN" && moves.warehouse !== place.current && now.current.some(gone)) onChange(now.current.map((l) => (gone(l) ? { ...l, lots: [] } : l)));
    place.current = moves?.warehouse;
  }, [moves?.warehouse]); // eslint-disable-line react-hooks/exhaustive-deps
  const { products, keep } = useProducts(session, lines, Boolean(units) || belowCost !== undefined);
  const fixed = usePricesFixed(session) && sale !== undefined;
  const suggested = useSuggestions(lines, sale, fixed, (key, price) => change(key, { price }));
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
  const pick = (line: Line, p: Product, scanned?: ProductUnit) => {
    const unit = units ? scanned : undefined;
    const own = (priceFrom && p[priceFrom]) || "";
    const cents = toCents(unit ? (priceFrom === "sale_price" && unit.sale_price) || own || "0" : own || "0");
    const each = unit && !priceOfBase && !(priceFrom === "sale_price" && unit.sale_price) ? (cents * toCents(unit.factor) + 50n) / 100n : cents;
    // The price of another product does not stay on the row, unless somebody typed it and this product has none.
    const price = each ? centsText(each) : suggested.isGiven(line) ? "" : line.price;
    suggested.give(line.key, price);
    if (units) keep(p);
    change(line.key, {
      unit: unit ? { id: unit.id, name: unit.unit_name, factor: unit.factor } : null,
      product: { id: p.id, name: p.name, stocked: p.product_type !== "service", tax: p.tax_category, tracking: p.tracking, tracked_on: p.tracked_on },
      lots: p.id === line.product?.id ? line.lots : [],
      // A document in the unit of the product takes a scanned carton as its pieces.
      quantity: scanned && !units ? inputText(scanned.factor) : line.quantity || "1",
      price,
    });
    window.setTimeout(() => table.current?.querySelector<HTMLInputElement>(`[data-row="${line.key}"] .line-qty`)?.focus(), 0);
  };
  const onKey = (e: KeyboardEvent, line: Line) => {
    // On a button, Enter presses the button.
    if (e.key !== "Enter" || e.defaultPrevented || (e.target as HTMLElement).tagName === "BUTTON") return;
    e.preventDefault();
    const next = lines[lines.indexOf(line) + 1];
    if (next) table.current?.querySelector<HTMLElement>(`[data-row="${next.key}"] input`)?.focus();
    else add();
  };

  /** The price of each row in the unit it was typed in, for going back to that unit. */
  const typed = useRef(new Map<string, { product?: string; unit: string; price: string; shown: string }>());
  /** Another unit of the same product: the price goes with it. One that was not typed then becomes that of the price lists. */
  const pickUnit = (line: Line, id: string) => {
    const found = products.get(line.product?.id ?? "")?.units.find((u) => u.id === id);
    const unit = line.saved?.id === id ? line.saved : found && { id: found.id, name: found.unit_name, factor: found.factor };
    const [from, to] = [toCents(line.unit?.factor ?? "1"), toCents(unit?.factor ?? "1")];
    // Going back to the unit it was typed in gives the typed price again, and not one that was rounded twice.
    const now = line.unit?.id ?? "";
    const before = typed.current.get(line.key);
    const origin = before && before.shown === line.price && before.product === line.product?.id ? before : { product: line.product?.id, unit: now, price: line.price, shown: line.price };
    const price = priceOfBase || !line.price || !isDecimal(line.price) ? line.price : origin.unit === id ? origin.price : centsText((toCents(line.price) * to + from / 2n) / from);
    typed.current.set(line.key, { ...origin, shown: price });
    if (fixed || suggested.isGiven(line)) suggested.give(line.key, price);
    change(line.key, { unit: unit ?? null, price });
  };

  const costs = new Map([...products].map(([id, p]) => [id, p.average_cost ?? "0"]));
  const loses = belowCost === undefined ? () => false : atOrBelowCost(lines, belowCost, costs);

  // The same product may be on several lines: what counts is their sum.
  const wanted = new Map<string, bigint>();
  if (available) for (const l of lines) if (l.product) wanted.set(l.product.id, (wanted.get(l.product.id) ?? 0n) + (baseQuantity(l) ?? 0n));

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
            const product = products.get(l.product?.id ?? "");
            const others = units ? (product?.units.filter((u) => u.is_active || u.id === l.unit?.id) ?? []) : [];
            const base = l.unit ? baseQuantity(l) : null;
            const least = suggested.of(l)?.minimum;
            // What was agreed with the customer may be under it.
            const agreed = suggested.of(l)?.source !== "product" && suggested.isGiven(l) && !Number(l.discount || "0");
            const under = !agreed && least && isDecimal(l.price) && total !== null && l.quantity && total < (lineCents(l.quantity, least) ?? 0n);
            const short = held !== null && l.product !== null && (wanted.get(l.product.id) ?? 0n) > toCents(held);
            return (
              <tr key={l.key} data-row={l.key} onKeyDown={(e) => onKey(e, l)}>
                <td data-label={t("sales.dlg.c.product")} className="lines__product">
                  <ProductPicker session={session} value={l.product?.name ?? ""} label={t("doc.line.product", { n })} invalid={Boolean(error("product"))} stockedOnly={stockedOnly} price={priceFrom} available={available} onPick={(p, unit) => pick(l, p, unit)} />
                  {error("product") && <p className="fld__error">{error("product")}</p>}
                </td>
                <td data-label={t("sales.dlg.c.qty")}>
                  <NumberInput className="line-qty" aria-label={t("doc.line.qty", { n })} aria-invalid={error("quantity") ? true : undefined} value={l.quantity} onChange={(quantity) => change(l.key, { quantity })} />
                  {(others.length > 0 || l.unit) && (
                    <select className="inp lines__pick" aria-label={t("unit.of.line", { n })} value={l.unit?.id ?? ""} onChange={(ev) => pickUnit(l, ev.target.value)}>
                      <option value="">{product?.unit_name ?? t("unit.own")}</option>
                      {l.unit && !others.some((u) => u.id === l.unit?.id) && <option value={l.unit.id}>{l.unit.name}</option>}
                      {others.map((u) => <option key={u.id} value={u.id}>{u.unit_name}</option>)}
                    </select>
                  )}
                  {base !== null && <p className="fld__hint">{t("unit.equals", { n: quantityText(decimalText(base).replace(/,/g, "")), unit: product?.unit_name ?? "" })}</p>}
                  {held !== null && <p className={short ? "warn-text" : "fld__hint"}>{t("doc.available", { n: quantityText(held) })}</p>}
                  {moves && l.product && isTracked(l.product) && (!moves.bought || l.product.tracked_on !== "out" || Boolean(l.lots?.length)) && <LotsField product={l.product} move={moves.move} warehouse={moves.warehouse} freshOn={moves.freshOn} needed={baseQuantity(l) ?? 0n} lots={l.lots ?? []} onChange={(lots) => change(l.key, { lots })} />}
                  {error("lots") && <p className="fld__error">{error("lots")}</p>}
                  {error("quantity") && <p className="fld__error">{error("quantity")}</p>}
                </td>
                {priceLabel && (
                  <td data-label={priceLabel}>
                    <NumberInput aria-label={t("doc.line.price", { n })} aria-invalid={error("price") ? true : undefined} value={l.price} readOnly={fixed} onChange={(price) => change(l.key, { price })} />
                    {priceOfBase && l.unit && product && <p className="fld__hint">{t("unit.costOf", { unit: product.unit_name })}</p>}
                    {error("price") && <p className="fld__error">{error("price")}</p>}
                    {!error("price") && under && <p className="warn-text" role="status">{t("price.under", { price: decimalText(least), cur })}</p>}
                    {!error("price") && !under && loses(l) && <p className="warn-text" role="status">{t("cost.below", { cost: decimalText((toCents(costs.get(l.product?.id ?? "") ?? "0") * toCents(l.unit?.factor ?? "1")) / 100n), cur })}</p>}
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
