import { useI18n } from "../../../lib/i18n";
import { moneyText, currencyLabel } from "../../../lib/format";
import { isoDateText, type Invoice } from "../lib/data";
import type { InvoiceSortKey } from "../lib/invoicesApi";
import { useKind } from "../lib/kind";
import { CheckIcon, PencilIcon } from "./icons";
import { SortHeader, type SortState } from "../../../components/SortHeader";

interface Props {
  rows: Invoice[];
  onPost: (invoice: Invoice) => void;
  /** False hides the Post button: the user's roles do not post (the server refuses it too). */
  canPost: boolean;
  /** Ids of the invoices being posted right now. */
  posting?: ReadonlySet<string>;
  sort: SortState<InvoiceSortKey>;
  onSort: (key: InvoiceSortKey) => void;
}

/** The invoices table (Figma "Invoices table"): drafts have a Post button, posted ones an arrow to the invoice. */
export function InvoiceTable({ rows, onPost, canPost, posting, sort, onSort }: Props) {
  const { t, lang } = useI18n();
  const ns = useKind();

  return (
    <div className="invoice-table">
      <table aria-label={t(`${ns}page.title`)}>
        <colgroup>
          <col className="col-no" />
          <col className="col-date" />
          <col />
          <col className="col-status" />
          <col className="col-total" />
          <col className="col-action" />
        </colgroup>
        <thead>
          <tr>
            <SortHeader label={t("sales.c.no")} column="no" sort={sort} onSort={onSort} />
            <SortHeader label={t("sales.c.date")} column="date" sort={sort} onSort={onSort} />
            <SortHeader label={t(`${ns}.c.customer`)} column="party" sort={sort} onSort={onSort} />
            <th scope="col">{t("sales.c.status")}</th>
            <SortHeader label={`${t("sales.c.total")} (${currencyLabel(t)})`} column="total" sort={sort} onSort={onSort} className="num-col" />
            <th scope="col"><span className="sr-only">{t("sales.c.actions")}</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row" className="cell-no"><span className="num">{r.no}</span></th>
              <td className="cell-date">{isoDateText(r.date, lang)}</td>
              {/* dir="auto": a Latin name is laid out and cut ("…") at its own end, not at its start. */}
              <td className="cell-bidi" dir="auto" title={r.partyName}>{r.partyName}</td>
              <td>
                {r.status === "posted" ? (
                  <span className="status status--posted"><CheckIcon />{t("sales.s.posted")}</span>
                ) : (
                  <span className="status status--draft"><PencilIcon />{t("sales.s.draft")}</span>
                )}
              </td>
              <td className="num-col"><span className="num">{moneyText(r.total)}</span></td>
              <td className="cell-action">
                {r.status === "draft" && canPost ? (
                  <button
                    type="button"
                    className="btn btn--outline btn--row"
                    aria-label={t("sales.postRow", { no: r.no })}
                    aria-disabled={posting?.has(r.id) || undefined}
                    aria-busy={posting?.has(r.id) || undefined}
                    onClick={() => { if (!posting?.has(r.id)) onPost(r); }}
                  >
                    {t("sales.post")}
                  </button>
                ) : (
                  /* No arrow until the invoice page exists: it would look clickable and do nothing. */
                  null
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
