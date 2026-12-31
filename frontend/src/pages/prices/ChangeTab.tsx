import { useCallback, useState } from "react";
import { PartyField } from "../../components/documents/pickers";
import { usePriceLevels } from "../../components/documents/prices";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { ConfirmDialog, Submit } from "../../components/ui/Dialog";
import { CheckField, FormAlert, NumberField, SelectField, useForm, type Errors } from "../../components/ui/form";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { decimalText, isDecimal } from "../../lib/decimal";
import { currencyLabel, intText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { PAGE_SIZE } from "../../lib/paged";
import { refList, type Category } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { categoryChoices } from "../../lib/categories";
import { errorText } from "../../lib/serverText";
import { CHANGES_PATH, ROUNDINGS, type ChangeRow, type PriceChange } from "./price";

interface Preview {
  token: string;
  rows: ChangeRow[];
  /** What was asked, to send the same when it is applied. */
  body: object;
}
const NONE: Category[] = [];

/** Changes many prices at once: choose, look at the new prices, then apply them. */
export function ChangeTab({ session, onApplied }: { session: Session; onApplied: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const cur = currencyLabel(t);
  const levels = usePriceLevels(session);
  const categories = useRemote<Category[]>(useCallback(() => refList("categories"), []), NONE).data;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [page, setPage] = useState(1);
  const [asking, setAsking] = useState(false);
  const form = useForm({ level: "", category: "", supplier: null as { id: string; name: string } | null, from_sale_price: false, direction: "up", method: "percent", value: "", rounding: "0.01" }, (v) => {
    const e: Errors = {};
    if (!isDecimal(v.value, 8) || Number(v.value) === 0) e.value = t("price.change.value.required");
    else if (v.direction === "down" && v.method === "percent" && Number(v.value) >= 100) e.value = t("srv.price.cut");
    return e;
  });
  const { values: v, errors: e } = form;
  // Another choice is another list of prices: the old one goes away.
  const set = (part: Partial<typeof v>) => { setPreview(null); form.set(part); };

  const look = () =>
    form.submit(async (values) => {
      const body = {
        level: values.level || null,
        category: values.category || null,
        supplier: values.supplier?.id ?? null,
        from_sale_price: values.level !== "" && values.from_sale_price,
        method: values.method,
        value: (values.direction === "down" ? "-" : "") + values.value,
        rounding: values.rounding,
      };
      setPreview({ ...(await api.post<{ token: string; rows: ChangeRow[] }>(`${CHANGES_PATH}preview/`, body)), body });
      setPage(1);
    });
  const apply = async () => {
    try {
      const made = await api.post<PriceChange>(CHANGES_PATH, { ...preview?.body, token: preview?.token });
      toast(t("price.change.done", { n: intText(made.count) }));
      onApplied();
    } catch (err) {
      setPreview(null);
      form.setFormError(errorText(t, err));
    }
  };

  const rows = preview?.rows ?? [];
  const change = (r: ChangeRow) => (r.old_price && Number(r.old_price) ? ((Number(r.new_price) / Number(r.old_price) - 1) * 100).toFixed(1) + "%" : "");
  const columns: Column<ChangeRow>[] = [
    { key: "product", header: t("sales.dlg.c.product"), text: (r) => r.product_name, cell: (r) => <bdi>{r.product_name}</bdi> },
    { key: "code", header: t("ui.code"), width: 140, cell: (r) => <span className="num">{r.product_sku}</span> },
    { key: "unit", header: t("products.unit"), width: 130, cell: (r) => <bdi>{r.unit_name}</bdi> },
    { key: "old", header: `${t("price.old")} (${cur})`, width: 140, end: true, cell: (r) => orBlank(r.old_price && <span className="num">{decimalText(r.old_price)}</span>) },
    { key: "new", header: `${t("price.new.short")} (${cur})`, width: 140, end: true, cell: (r) => <strong className="num">{decimalText(r.new_price)}</strong> },
    { key: "change", header: t("price.change.short"), width: 110, end: true, cell: (r) => orBlank(change(r) && <span className="num" dir="ltr">{change(r)}</span>) },
  ];

  return (
    <>
      <form ref={form.formRef} className="panel" noValidate onSubmit={(ev) => { ev.preventDefault(); void look(); }}>
        <FormAlert text={form.formError} />
        <div className="form-grid form-grid--3">
          <SelectField label={t("price.change.of")} required value={v.level} error={e.level} options={[{ value: "", label: t("price.usual") }, ...levels.filter((l) => l.is_active).map((l) => ({ value: l.id, label: l.name }))]} onChange={(level) => set({ level })} />
          <SelectField label={t("products.category")} value={v.category} error={e.category} placeholder={t("sales.all")} options={categoryChoices(categories, v.category)} onChange={(category) => set({ category })} />
          <PartyField session={session} side="supplier" value={v.supplier} error={e.supplier} onPick={(p) => set({ supplier: { id: p.id, name: p.name } })} onClear={() => set({ supplier: null })} />
          <SelectField label={t("price.change.direction")} required value={v.direction} options={[{ value: "up", label: t("price.up") }, { value: "down", label: t("price.down") }]} onChange={(direction) => set({ direction })} />
          <SelectField label={t("price.change.method")} required value={v.method} options={[{ value: "percent", label: t("price.percent") }, { value: "amount", label: t("price.amount") }]} onChange={(method) => set({ method })} />
          <NumberField label={t("price.change.value")} required suffix={v.method === "percent" ? "%" : cur} value={v.value} error={e.value} onChange={(value) => set({ value })} />
          <SelectField label={t("price.rounding")} required value={v.rounding} hint={t("price.rounding.hint")} options={ROUNDINGS.map((r) => ({ value: r, label: r }))} onChange={(rounding) => set({ rounding })} />
          {v.level !== "" && <CheckField wide label={t("price.fromUsual")} hint={t("price.fromUsual.hint")} checked={v.from_sale_price} onChange={(from_sale_price) => set({ from_sale_price })} />}
        </div>
        <div className="actions actions--panel"><Submit label={t("price.preview")} busy={form.busy} /></div>
      </form>
      {preview && (
        <section className="panel">
          <h2 className="panel__title">{t("price.preview.title", { n: intText(rows.length) })}</h2>
          <p className="note">{t(rows.length ? "price.preview.note" : "price.preview.none")}</p>
          {rows.some((r) => r.under_minimum) && <p className="alert" role="status">{t("price.preview.under", { n: intText(rows.filter((r) => r.under_minimum).length) })}</p>}
          {rows.length > 0 && (
            <>
              <DataTable status="ready" forbidden={false} rows={rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)} total={rows.length} every={() => Promise.resolve(rows)} label={t("price.preview")} columns={columns} rowKey={(r) => r.product + r.unit_name} page={page} onPage={setPage} retry={() => undefined} filtered={false} onClear={() => undefined} empty={{ title: t("price.preview.none"), body: "" }} />
              <div className="action-bar"><button type="button" className="btn btn--primary" onClick={() => setAsking(true)}>{t("price.apply", { n: intText(rows.length) })}</button></div>
            </>
          )}
        </section>
      )}
      {asking && <ConfirmDialog title={t("price.apply.title")} body={t("price.apply.body", { n: intText(rows.length) })} confirmLabel={t("price.apply.go")} onConfirm={apply} onClose={() => setAsking(false)} />}
    </>
  );
}
