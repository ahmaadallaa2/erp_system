import { useState } from "react";
import { PartyField, ProductPicker } from "../../components/documents/pickers";
import { usePriceLevels } from "../../components/documents/prices";
import { CheckField, Field, NumberField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { forget, type PriceLevel } from "../../lib/refData";
import type { Session } from "../../lib/session";
import type { Product } from "../products/product";
import { LEVELS_PATH, LISTS, type Owner, type PriceRow } from "./price";

export function LevelDialog({ level, onSaved, onClose }: { level: PriceLevel | null; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ name: level?.name ?? "", is_active: level?.is_active ?? true }, (v) => (v.name.trim() ? {} : { name: t("srv.required") }) as Errors);
  const { values: v, set, errors: e } = form;
  const save = async (values: typeof v) => {
    const body = { ...values, name: values.name.trim() };
    const saved = level ? await api.patch<PriceLevel>(`${LEVELS_PATH}${level.id}/`, body) : await api.post<PriceLevel>(LEVELS_PATH, body);
    forget("priceLevels");
    toast(t(level ? "ui.saved" : "ui.created", { name: saved.name }));
    onSaved();
  };
  return (
    <RecordDialog title={level ? level.name : t("price.level.new")} form={form} onSave={save} onClose={onClose} size="sm">
      <TextField wide label={t("ui.name")} required maxLength={80} value={v.name} error={e.name} hint={t("price.level.name.hint")} onChange={(name) => set({ name })} />
      <CheckField wide label={t("ui.active")} hint={t("price.level.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}

/** One price of a product, for a level or for a customer. */
export function PriceDialog({ session, owner, row, start, onSaved, onClose }: { session: Session; owner: Owner; row: PriceRow | null; start: string; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const levels = usePriceLevels(session);
  const [product, setProduct] = useState<Product | null>(null);
  const form = useForm(
    {
      product: row ? { id: row.product, name: row.product_name } : null,
      unit: row?.unit ?? "",
      level: row?.level ?? start,
      customer: row?.customer ? { id: row.customer, name: row.customer_name ?? "" } : null,
      price: row ? inputText(row.price) : "",
    },
    (v) => {
      const e: Errors = {};
      if (!v.product) e.product = t("doc.product.required");
      if (owner === "level" && !v.level) e.level = t("price.level.required");
      if (owner === "customer" && !v.customer) e.customer = t("doc.customer.required");
      if (!isDecimal(v.price, 8)) e.price = t("doc.price.required");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const save = async (values: typeof v) => {
    const { path } = LISTS[owner];
    const body = row ? { price: values.price } : { product: values.product?.id, unit: values.unit || null, price: values.price, [owner]: owner === "level" ? values.level : values.customer?.id };
    if (row) await api.patch(`${path}${row.id}/`, body);
    else await api.post(path, body);
    toast(t("price.saved"));
    onSaved();
  };
  const units = product?.units.filter((u) => u.is_active) ?? [];
  const usual = row?.usual_price ?? product?.sale_price;
  return (
    <RecordDialog title={t(row ? "price.edit" : "price.new")} form={form} onSave={save} onClose={onClose}>
      {row ? (
        <dl className="facts fld--wide">
          <div><dt>{t("sales.dlg.c.product")}</dt><dd><bdi>{row.product_name}</bdi></dd></div>
          <div><dt>{t("products.unit")}</dt><dd><bdi>{row.unit_name}</bdi></dd></div>
          <div><dt>{t(owner === "level" ? "price.level" : "doc.customer")}</dt><dd><bdi>{row.level_name ?? row.customer_name}</bdi></dd></div>
        </dl>
      ) : (
        <>
          {owner === "level" ? (
            <SelectField label={t("price.level")} required value={v.level} error={e.level} placeholder={t("ui.choose")} options={levels.filter((l) => l.is_active).map((l) => ({ value: l.id, label: l.name }))} onChange={(level) => set({ level })} />
          ) : (
            <PartyField session={session} side="customer" value={v.customer} error={e.customer} onPick={(p) => set({ customer: { id: p.id, name: p.name } })} />
          )}
          <Field label={t("sales.dlg.c.product")} required error={e.product}>
            {(a) => <ProductPicker session={session} value={v.product?.name ?? ""} label={t("sales.dlg.c.product")} invalid={a.invalid} price="sale_price" onPick={(p, unit) => { setProduct(p); set({ product: { id: p.id, name: p.name }, unit: unit?.id ?? "" }); }} />}
          </Field>
          {units.length > 0 && <SelectField label={t("products.unit")} value={v.unit} error={e.unit} options={[{ value: "", label: product?.unit_name ?? "" }, ...units.map((u) => ({ value: u.id, label: u.unit_name }))]} onChange={(unit) => set({ unit })} />}
        </>
      )}
      <NumberField label={t("sales.dlg.c.price")} required suffix={currencyLabel(t)} value={v.price} error={e.price} hint={usual && !v.unit ? t("price.usual.is", { price: decimalText(usual) }) : undefined} onChange={(price) => set({ price })} />
    </RecordDialog>
  );
}
