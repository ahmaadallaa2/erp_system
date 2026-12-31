import { UnitRows, checkUnits, saveUnits, unitRows } from "./UnitRows";
import { useCallback, useRef } from "react";
import { PictureField } from "../../components/ui/pictures";
import { CheckField, NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { categoryChoices } from "../../lib/categories";
import { decimalText, inputText, isDecimal } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { inSaudi } from "../../lib/session";
import { refList, type Category, type Unit } from "../../lib/refData";
import { useRemote } from "../../lib/useRemote";
import { TAX_CATEGORIES, TAX_REASONS, useVat } from "../../lib/vat";
import { PRODUCT_TYPES, type Product, type ProductType } from "./product";

interface Props {
  product: Product | null;
  startName?: string;
  readOnly?: boolean;
  onSaved: (product: Product) => void;
  onClose: () => void;
}

export function ProductDialog({ product, startName, readOnly, onSaved, onClose }: Props) {
  const { t } = useI18n();
  const toast = useToast();
  const cur = currencyLabel(t);
  const load = useCallback(async () => {
    const [units, categories] = await Promise.all([refList("units"), refList("categories")]);
    return { units, categories };
  }, []);
  const { data, status } = useRemote<{ units: Unit[]; categories: Category[] }>(load, { units: [], categories: [] });

  const vat = useVat();
  const hidesCost = product !== null && product !== undefined && product.cost_price === null;

  const initial = {
    name: product?.name ?? startName ?? "",
    unit: product?.unit ?? "",
    category: product?.category ?? "",
    product_type: product?.product_type ?? "storable",
    barcode: product?.barcode ?? "",
    sale_price: inputText(product?.sale_price ?? "0"),
    cost_price: inputText(product?.cost_price ?? "0"),
    minimum_price: product?.minimum_price == null ? "" : inputText(product.minimum_price),
    reorder_point: inputText(product?.reorder_point ?? "0"),
    units: unitRows(product?.units ?? []),
    tax_category: product?.tax_category ?? "S",
    tax_reason: product?.tax_reason ?? "",
    description: product?.description ?? "",
    is_active: product?.is_active ?? true,
    // A new file, null to remove the one there is, undefined for no change.
    file: undefined as File | null | undefined,
  };
  // A new product that was saved while its picture was refused: the next try changes it, and does not add it again.
  const made = useRef(product);
  const madeUnits = useRef(new Map<string, string>());
  const form = useForm(initial, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    if (!v.unit) e.unit = t("products.unit.required");
    if (v.minimum_price && !isDecimal(v.minimum_price)) e.minimum_price = t("srv.number");
    Object.assign(e, checkUnits(t, v.units, v.unit));
    for (const key of ["sale_price", "cost_price", "reorder_point"] as const) if (!isDecimal(v[key] || "0")) e[key] = t("srv.number");
    return e;
  });
  const { values: v, set, errors: e } = form;

  const save = async ({ file, units, ...values }: typeof initial) => {
    const body = {
      ...values,
      name: values.name.trim(),
      category: values.category || null,
      sale_price: values.sale_price || "0",
      // Unknown to a user who may not see cost: it is not sent back as zero.
      cost_price: hidesCost ? undefined : values.cost_price || "0",
      minimum_price: values.minimum_price || null,
      reorder_point: values.reorder_point || "0",
    };
    const path = "/inventory/products/";
    let saved = made.current ? await api.patch<Product>(`${path}${made.current.id}/`, body) : await api.post<Product>(path, body);
    made.current = saved;
    await saveUnits(saved, product?.units ?? [], units, madeUnits.current);
    if (units.length || product?.units.length) saved = await api.get<Product>(`${path}${saved.id}/`);
    if (file !== undefined) {
      const form = new FormData();
      if (file) form.append("file", file);
      await (file ? api.put(`${path}${saved.id}/picture/`, form) : api.del(`${path}${saved.id}/picture/`));
      saved = await api.get<Product>(`${path}${saved.id}/`);
    }
    toast(t(product ? "ui.saved" : "ui.created", { name: saved.name }));
    onSaved(saved);
  };

  const units = data.units.filter((u) => u.is_active || u.id === v.unit);
  const stocked = v.product_type !== "service";

  return (
    <RecordDialog title={product ? product.name : t("products.new")} form={form} onSave={save} onClose={onClose} readOnly={readOnly} size="lg">
      {product && (
        <dl className="facts fld--wide">
          <div><dt>{t("products.sku")}</dt><dd><span className="num">{product.sku}</span></dd></div>
          {product.product_type !== "service" && product.average_cost !== null && <div><dt>{t("products.average")}</dt><dd><span className="num">{decimalText(product.average_cost)}</span> {cur}</dd></div>}
        </dl>
      )}
      <PictureField label={t("products.picture")} path={product?.image} value={v.file} error={e.file} disabled={readOnly} onChange={(file) => set({ file })} />
      <TextField label={t("ui.name")} required maxLength={255} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <SelectField label={t("products.type")} required value={v.product_type} error={e.product_type} hint={t("products.type.hint." + v.product_type)} options={PRODUCT_TYPES.map((x) => ({ value: x, label: t("products.t." + x) }))} onChange={(x) => set({ product_type: x as ProductType })} />
      <SelectField label={t("products.unit")} required value={v.unit} error={e.unit} placeholder={status === "loading" ? t("ui.loading") : t("ui.choose")} hint={status === "ready" && units.length === 0 ? t("products.unit.none") : undefined} options={units.map((u) => ({ value: u.id, label: u.name }))} onChange={(unit) => set({ unit })} />
      <SelectField label={t("products.category")} value={v.category} error={e.category} placeholder={t("products.category.none")} options={categoryChoices(data.categories, v.category)} onChange={(category) => set({ category })} />
      <NumberField label={t("products.sale")} suffix={cur} value={v.sale_price} error={e.sale_price} hint={t("products.sale.hint")} onChange={(sale_price) => set({ sale_price })} />
      <NumberField label={t("price.minimum")} suffix={cur} value={v.minimum_price} error={e.minimum_price} hint={t("price.minimum.hint")} onChange={(minimum_price) => set({ minimum_price })} />
      {!hidesCost && <NumberField label={t("products.cost")} suffix={cur} value={v.cost_price} error={e.cost_price} hint={t("products.cost.hint")} onChange={(cost_price) => set({ cost_price })} />}
      <TextField label={t("products.barcode")} maxLength={100} value={v.barcode} error={e.barcode} onChange={(barcode) => set({ barcode })} />
      {stocked && <NumberField label={t("products.reorder")} value={v.reorder_point} error={e.reorder_point} hint={t("products.reorder.hint")} onChange={(reorder_point) => set({ reorder_point })} />}
      {vat.registered && <SelectField label={t("vat.category")} required value={v.tax_category} error={e.tax_category} options={TAX_CATEGORIES.map((x) => ({ value: x, label: t("vat.c." + x) }))} onChange={(tax_category) => set({ tax_category, tax_reason: "" })} />}
      {vat.registered && inSaudi() && (v.tax_category === "Z" || v.tax_category === "E") && <SelectField label={t("vat.why")} value={v.tax_reason} error={e.tax_reason} placeholder={v.tax_reason ? undefined : t("ui.choose")} hint={t("vat.why.hint")} options={TAX_REASONS[v.tax_category].map((x) => ({ value: x, label: t("vat.r." + x) }))} onChange={(tax_reason) => set({ tax_reason })} />}
      <TextAreaField wide label={t("ui.description")} value={v.description} error={e.description} onChange={(description) => set({ description })} />
      <CheckField wide label={t("ui.active")} hint={t("products.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
      {data.units.length > 1 && <UnitRows rows={v.units} units={data.units} own={v.unit} errors={e} onChange={(units) => set({ units })} />}
    </RecordDialog>
  );
}
