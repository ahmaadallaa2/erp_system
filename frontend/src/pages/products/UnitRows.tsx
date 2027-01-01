import { PlusIcon } from "../invoices/components/icons";
import { NumberInput, type Errors } from "../../components/ui/form";
import { TrashIcon } from "../../components/ui/RowActions";
import { api, ApiError } from "../../lib/api";
import { inputText, isDecimal, toCents } from "../../lib/decimal";
import { useI18n } from "../../lib/i18n";
import type { Unit } from "../../lib/refData";
import type { TFn } from "../../lib/types";
import type { Product, ProductUnit } from "./product";

const PATH = "/inventory/product-units/";

/** Another unit of the product while it is being written. */
export interface UnitRow {
  key: string;
  unit: string;
  factor: string;
  barcode: string;
  sale_price: string;
  is_active: boolean;
}

let counter = 0;
export const newUnitRow = (): UnitRow => ({ key: "new-" + ++counter, unit: "", factor: "", barcode: "", sale_price: "", is_active: true });
export const unitRows = (units: ProductUnit[]): UnitRow[] => units.map((u) => ({ key: u.id, unit: u.unit, factor: inputText(u.factor), barcode: u.barcode, sale_price: u.sale_price === null ? "" : inputText(u.sale_price), is_active: u.is_active }));

export function checkUnits(t: TFn, rows: UnitRow[], own: string): Errors {
  const errors: Errors = {};
  rows.forEach((row, i) => {
    if (!row.unit) errors[`units.${row.key}.unit`] = t("products.unit.required");
    else if (row.unit === own) errors[`units.${row.key}.unit`] = t("srv.unit.itself");
    else if (rows.findIndex((r) => r.unit === row.unit) < i) errors[`units.${row.key}.unit`] = t("srv.unit.twice");
    if (!isDecimal(row.factor, 8) || toCents(row.factor) === 0n) errors[`units.${row.key}.factor`] = t("unit.factor.wrong");
    if (row.sale_price && !isDecimal(row.sale_price, 8)) errors[`units.${row.key}.sale_price`] = t("srv.number");
  });
  return errors;
}

/** Saves what changed. `ids` remembers the rows the server has made, so a second try does not make them again. */
export async function saveUnits(product: Product, before: ProductUnit[], rows: UnitRow[], ids: Map<string, string>): Promise<void> {
  for (const old of before) if (!rows.some((r) => r.key === old.id)) await api.del(`${PATH}${old.id}/`).catch((e: unknown) => { if (!(e instanceof ApiError && e.status === 404)) throw e; });
  for (const row of rows) {
    const body = { unit: row.unit, factor: row.factor, barcode: row.barcode.trim(), sale_price: row.sale_price || null, is_active: row.is_active };
    const id = before.find((u) => u.id === row.key)?.id ?? ids.get(row.key);
    try {
      const saved = id ? await api.patch<ProductUnit>(`${PATH}${id}/`, body) : await api.post<ProductUnit>(PATH, { ...body, product: product.id });
      ids.set(row.key, saved.id);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 400) throw e;
      throw new ApiError(400, e.detail, Object.fromEntries(Object.entries(e.fields).map(([name, m]) => [`units.${row.key}.${name}`, m])));
    }
  }
}

/** The other units of a product: a carton of 12 pieces, with a barcode and a price of its own. */
export function UnitRows({ rows, units, own, errors, onChange }: { rows: UnitRow[]; units: Unit[]; own: string; errors: Errors; onChange: (rows: UnitRow[]) => void }) {
  const { t } = useI18n();
  const base = units.find((u) => u.id === own)?.name ?? t("unit.own");
  const set = (key: string, part: Partial<UnitRow>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...part } : r)));
  return (
    <div className="fld--wide">
      <h3 className="panel__title">{t("unit.others")}</h3>
      <p className="fld__hint">{t("unit.others.hint")}</p>
      {rows.length > 0 && (
        <div className="lines">
          <table aria-label={t("unit.others")}>
            <thead>
              <tr>
                <th scope="col">{t("products.unit")}</th>
                <th scope="col">{t("unit.factor", { unit: base })}</th>
                <th scope="col">{t("products.barcode")}</th>
                <th scope="col">{t("products.sale")}</th>
                <th scope="col" className="lines__off">{t("ui.active")}</th>
                <th scope="col" className="lines__del"><span className="sr-only">{t("sales.c.actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const n = i + 1;
                const error = (field: string) => errors[`units.${r.key}.${field}`];
                const text = (field: string) => error(field) && <p className="fld__error">{error(field)}</p>;
                return (
                  <tr key={r.key}>
                    <td data-label={t("products.unit")} className="lines__product">
                      <select className="inp" aria-label={t("unit.row", { n })} aria-invalid={error("unit") ? true : undefined} value={r.unit} disabled={!r.key.startsWith("new-")} onChange={(e) => set(r.key, { unit: e.target.value })}>
                        <option value="">{t("ui.choose")}</option>
                        {units.filter((u) => u.id !== own && (u.is_active || u.id === r.unit)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                      {text("unit")}
                    </td>
                    <td data-label={t("unit.factor", { unit: base })}><NumberInput aria-label={`${t("unit.factor", { unit: base })} ${n}`} aria-invalid={error("factor") ? true : undefined} value={r.factor} onChange={(factor) => set(r.key, { factor })} />{text("factor")}</td>
                    <td data-label={t("products.barcode")}><input className="inp" dir="ltr" maxLength={100} aria-label={`${t("products.barcode")} ${n}`} aria-invalid={error("barcode") ? true : undefined} value={r.barcode} onChange={(e) => set(r.key, { barcode: e.target.value })} />{text("barcode")}</td>
                    <td data-label={t("products.sale")}><NumberInput aria-label={`${t("products.sale")} ${n}`} aria-invalid={error("sale_price") ? true : undefined} placeholder={t("unit.price.auto")} value={r.sale_price} onChange={(sale_price) => set(r.key, { sale_price })} />{text("sale_price")}</td>
                    <td data-label={t("ui.active")}><input type="checkbox" aria-label={`${t("ui.active")} ${n}`} checked={r.is_active} onChange={(e) => set(r.key, { is_active: e.target.checked })} /></td>
                    <td className="lines__del"><button type="button" className="icon-btn icon-btn--danger" aria-label={t("unit.remove", { n })} title={t("unit.remove", { n })} onClick={() => onChange(rows.filter((x) => x.key !== r.key))}><TrashIcon /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <button type="button" className="btn btn--outline lines__add" onClick={() => onChange([...rows, newUnitRow()])}><PlusIcon />{t("unit.add")}</button>
    </div>
  );
}
