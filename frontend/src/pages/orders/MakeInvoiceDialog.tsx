import { useNavigate } from "react-router";
import { usePlaces } from "../../components/documents/usePlaces";
import { NumberInput, SelectField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { inputText, isDecimal, quantityText, toCents } from "../../lib/decimal";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { SIDE } from "../invoices/lib/invoice";
import { ORDERS_PATH, type Order } from "./order";

/** What the customer takes now, or what arrived now. The server makes a draft invoice of it, which opens next. */
export function MakeInvoiceDialog({ session, order, onClose }: { session: Session; order: Order; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const places = usePlaces(session);
  const { kind } = order;
  const lines = order.lines.filter((l) => toCents(l.left) > 0n);
  const form = useForm({ warehouse: order.warehouse ?? "", quantities: Object.fromEntries(lines.map((l) => [l.id, inputText(l.left)])) as Record<string, string> }, (v) => {
    const e: Errors = {};
    if (!v.warehouse && (kind === "purchases" || lines.some((l) => l.product_type !== "service"))) e.warehouse = t("doc.warehouse.required");
    let some = false;
    for (const l of lines) {
      const q = v.quantities[l.id] || "0";
      if (!isDecimal(q, 8) || toCents(q) > toCents(l.left)) e["q." + l.id] = t("ord.tooMany", { n: quantityText(l.left) });
      else if (toCents(q) > 0n) some = true;
    }
    if (!some && !Object.keys(e).some((k) => k.startsWith("q."))) e["q." + lines[0].id] = t("ord.none");
    return e;
  });
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={t("ord.make." + kind)}
      form={form}
      size="lg"
      saveLabel={t("ord.make.go")}
      onClose={onClose}
      onSave={async (x) => {
        const made = await api.post<{ invoice: string; number: string }>(`${ORDERS_PATH}${order.id}/invoice/`, {
          warehouse: x.warehouse || null,
          lines: lines.filter((l) => toCents(x.quantities[l.id] || "0") > 0n).map((l) => ({ line: l.id, quantity: x.quantities[l.id] })),
        });
        toast(t("ord.made", { no: made.number }));
        navigate(`${SIDE[kind].nav}/${made.invoice}`);
      }}
    >
      <p className="fld__hint fld--wide">{t("ord.make.hint." + kind)}</p>
      <SelectField label={t(kind === "sales" ? "doc.warehouse.out" : "doc.warehouse.in")} required={kind === "purchases"} value={v.warehouse} error={e.warehouse} placeholder={t("ui.choose")} options={places.warehouses.filter((w) => w.branch === order.branch).map((w) => ({ value: w.id, label: w.name }))} onChange={(warehouse) => set({ warehouse })} />
      <div className="lines lines--read fld--wide">
        <table aria-label={t("doc.lines")}>
          <thead>
            <tr>
              <th scope="col">{t("sales.dlg.c.product")}</th>
              <th scope="col" className="num-col lines__qty">{t("ord.left")}</th>
              <th scope="col" className="lines__price">{t("ord.now." + kind)}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <th scope="row"><bdi className="lines__name">{l.product_name}</bdi> <span className="lines__code num">{l.product_sku}</span></th>
                <td data-label={t("ord.left")} className="num-col"><span><span className="num">{quantityText(l.left)}</span> <bdi className="lines__unit">{l.unit_name}</bdi></span></td>
                <td data-label={t("ord.now." + kind)}>
                  <NumberInput className="line-qty" aria-label={t("ord.now.of", { name: l.product_name })} aria-invalid={e["q." + l.id] ? true : undefined} value={v.quantities[l.id]} onChange={(q) => set({ quantities: { ...v.quantities, [l.id]: q } })} />
                  {e["q." + l.id] && <p className="fld__error">{e["q." + l.id]}</p>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </RecordDialog>
  );
}
