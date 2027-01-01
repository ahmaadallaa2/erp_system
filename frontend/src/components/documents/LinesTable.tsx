import { decimalText, quantityText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { isoDateText } from "../../pages/invoices/lib/data";
import { lotsText, type LotEntry, type Tracking } from "./lots";

export interface LineRow {
  id: string;
  name: string;
  code: string;
  unit: string;
  quantity: string;
  price?: string;
  /** The unit the price is for, when it is not that of the quantity. */
  priceOf?: string;
  /** Percent off. */
  off?: string;
  total?: string;
  /** The serial numbers or batches of a tracked product. */
  lots?: LotEntry[];
  tracking?: Tracking;
}

/** The saved lines of a document. */
export function LinesTable({ rows, priceLabel }: { rows: LineRow[]; priceLabel?: string }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const totals = rows.some((r) => r.total !== undefined);
  const offs = rows.some((r) => Number(r.off ?? "0") > 0);
  if (rows.length === 0) return <p className="empty">{t("doc.lines.none")}</p>;
  return (
    <div className="lines lines--read">
      <table aria-label={t("doc.lines")}>
        <thead>
          <tr>
            <th scope="col">{t("sales.dlg.c.product")}</th>
            <th scope="col" className="num-col lines__qty">{t("sales.dlg.c.qty")}</th>
            {priceLabel && <th scope="col" className="num-col lines__price">{priceLabel} ({cur})</th>}
            {offs && <th scope="col" className="num-col lines__off">{t("vat.off")}</th>}
            {totals && <th scope="col" className="num-col lines__total">{t("sales.dlg.c.total")} ({cur})</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row"><bdi className="lines__name">{r.name}</bdi> <span className="lines__code num">{r.code}</span>{r.lots && r.lots.length > 0 && <p className="fld__hint lots-text">{t(r.tracking === "serial" ? "lot.serials" : "lot.batches")}: <bdi>{lotsText(r.lots, r.tracking === "serial", quantityText, (day) => isoDateText(day, lang), t("ui.comma"))}</bdi></p>}</th>
              <td data-label={t("sales.dlg.c.qty")} className="num-col"><span><span className="num">{quantityText(r.quantity)}</span> <bdi className="lines__unit">{r.unit}</bdi></span></td>
              {priceLabel && <td data-label={priceLabel} className="num-col"><span className="num">{decimalText(r.price ?? "0")}</span>{r.priceOf && <p className="fld__hint">{t("unit.costOf", { unit: r.priceOf })}</p>}</td>}
              {offs && <td data-label={t("vat.off")} className="num-col"><span className="num">{Number(r.off ?? "0") ? quantityText(r.off ?? "0") + "%" : "—"}</span></td>}
              {totals && <td data-label={t("sales.dlg.c.total")} className="num-col"><span className="num">{decimalText(r.total ?? "0")}</span></td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
