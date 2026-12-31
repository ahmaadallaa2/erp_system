import { useCallback, useState, type ReactNode } from "react";
import { can } from "../../lib/access";
import { decimalText, quantityText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { apiPage } from "../../lib/paged";
import type { Session } from "../../lib/session";
import { PartnerDialog } from "../../pages/partners/PartnerDialog";
import type { Partner } from "../../pages/partners/partner";
import { ProductDialog } from "../../pages/products/ProductDialog";
import type { Product, ProductUnit } from "../../pages/products/product";
import { Field } from "../ui/form";
import { Picker, type PickerOption } from "../ui/Picker";

export type Side = "customer" | "supplier";

interface PartyProps {
  session: Session;
  side: Side;
  value: { id: string; name: string } | null;
  error?: string;
  /** Instead of "Customer" or "Supplier". */
  label?: string;
  onPick: (partner: Partner) => void;
  /** The field may stay empty; with a value it can be cleared. */
  onClear?: () => void;
}

/** Chooses a customer or a supplier by name, code or phone. Whoever may create partners can add one on the way. */
export function PartyField({ session, side, value, error, label, onPick, onClear }: PartyProps) {
  const { t } = useI18n();
  const [adding, setAdding] = useState<string | null>(null);
  const search = useCallback(
    async (query: string): Promise<PickerOption<Partner>[]> => {
      const page = await apiPage<Partner>(`/partners/partners/${side}s/`, "", { search: query, is_active: "true" }, 1);
      return page.results.map((p) => ({ id: p.id, label: p.name, hint: <><span className="num">{[p.code, p.phone].filter(Boolean).join("  ")}</span>{side === "customer" && p.sales_stopped && <span>{t("stop.short")}</span>}</>, data: p }));
    },
    [side, t]
  );
  return (
    <>
      <Field label={label ?? t(`doc.${side}`)} required={!onClear} error={error}>
        {(a) => (
          <Picker
            id={a.id}
            value={value?.name ?? ""}
            search={search}
            onPick={(o) => onPick(o.data)}
            placeholder={t(`doc.${side}.ph`)}
            invalid={a.invalid}
            describedBy={a.describedBy}
            required={!onClear}
            create={can(session.user, "partners.partner.create") ? { label: t(`partners.new.${side}`), onCreate: setAdding } : undefined}
          />
        )}
      </Field>
      {onClear && value && <button type="button" className="link-btn" onClick={onClear}>{t("ui.clear")}</button>}
      {adding !== null && <PartnerDialog partner={null} start={{ partner_type: side, name: adding }} onSaved={onPick} onClose={() => setAdding(null)} />}
    </>
  );
}

interface ProductProps {
  session: Session;
  value: string;
  label: string;
  invalid?: boolean;
  /** Services have no stock, so stock documents leave them out. */
  stockedOnly?: boolean;
  /** The price that the document takes from the product. */
  price?: "sale_price" | "cost_price";
  /** What the chosen warehouse holds of each product, when it is known. */
  available?: Map<string, string> | null;
  /** `unit`: the unit whose barcode was scanned. */
  onPick: (product: Product, unit?: ProductUnit) => void;
}

/** Chooses a product by name, code or barcode, and shows its price and stock while choosing. */
export function ProductPicker({ session, value, label, invalid, stockedOnly, price, available, onPick }: ProductProps) {
  const { t } = useI18n();
  const [adding, setAdding] = useState<string | null>(null);
  const search = useCallback(
    async (query: string): Promise<PickerOption<{ product: Product; unit?: ProductUnit }>[]> => {
      const page = await apiPage<Product>("/inventory/products/", "", { search: query, is_active: "true" }, 1);
      return page.results
        .filter((p) => !stockedOnly || p.product_type !== "service")
        .map((p) => {
          const hints: ReactNode[] = [<span className="num" key="sku">{p.sku}</span>];
          const amount = (price && p[price]) || "";
          if (Number(amount)) hints.push(<span key="price"><span className="num">{decimalText(amount)}</span> {currencyLabel(t)}</span>);
          if (available && p.product_type !== "service") hints.push(<span key="stock">{t("doc.available", { n: quantityText(available.get(p.id) ?? "0") })}</span>);
          const unit = p.units.find((u) => u.is_active && u.barcode !== "" && u.barcode === query);
          if (unit) hints.push(<bdi key="unit">{unit.unit_name}</bdi>);
          return { id: p.id, label: p.name, hint: hints, data: { product: p, unit } };
        });
    },
    [stockedOnly, price, available, t]
  );
  return (
    <>
      <Picker value={value} label={label} search={search} onPick={(o) => onPick(o.data.product, o.data.unit)} placeholder={t("doc.product.ph")} invalid={invalid} create={can(session.user, "inventory.product.create") ? { label: t("products.new"), onCreate: setAdding } : undefined} />
      {adding !== null && <ProductDialog product={null} startName={adding} onSaved={onPick} onClose={() => setAdding(null)} />}
    </>
  );
}
