import { useI18n } from "../../../lib/i18n";
import { moneyText, currencyLabel } from "../../../lib/format";
import { isoDateText, rowKey, type Invoice } from "../lib/data";
import { useKind } from "../lib/kind";
import { CheckIcon, ChevronIcon, PencilIcon } from "./icons";

interface Props {
  rows: Invoice[];
  /** Called with the row's key (see `rowKey`), not its number: numbers repeat across branches. */
  onPost: (key: string) => void;
  /** Keys of the invoices being posted right now. */
  posting?: ReadonlySet<string>;
  /** More than one page: keep the full height so the pager does not move. */
  fill?: boolean;
}

/** The invoices table (Figma "Invoices table"): drafts have a Post button, posted ones an arrow to the invoice. */
export function InvoiceTable({ rows, onPost, posting, fill }: Props) {
  const { t, lang } = useI18n();
  const { ns, parties } = useKind();
  const name = (id: string) => {
    const c = parties.find((x) => x.id === id);
    return c ? c[lang] : t("sales.deletedParty");
  };

  return (
    <div className={"invoice-table" + (fill ? " invoice-table--fill" : "")}>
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
            <th scope="col">{t("sales.c.no")}</th>
            <th scope="col">{t("sales.c.date")}</th>
            <th scope="col">{t(`${ns}.c.customer`)}</th>
            <th scope="col">{t("sales.c.status")}</th>
            <th scope="col" className="num-col">{t("sales.c.total")} ({currencyLabel(t)})</th>
            <th scope="col"><span className="sr-only">{t("sales.c.actions")}</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)}>
              <th scope="row" className="cell-no"><span className="num">{r.no}</span></th>
              <td className="cell-date">{isoDateText(r.date, lang)}</td>
              <td>{name(r.party)}</td>
              <td>
                {r.status === "posted" ? (
                  <span className="status status--posted"><CheckIcon />{t("sales.s.posted")}</span>
                ) : (
                  <span className="status status--draft"><PencilIcon />{t("sales.s.draft")}</span>
                )}
              </td>
              <td className="num-col"><span className="num">{moneyText(r.cents / 100)}</span></td>
              <td className="cell-action">
                {r.status === "draft" ? (
                  <button
                    type="button"
                    className="btn btn--outline btn--row"
                    aria-label={t("sales.postRow", { no: r.no })}
                    aria-disabled={posting?.has(rowKey(r)) || undefined}
                    aria-busy={posting?.has(rowKey(r)) || undefined}
                    onClick={() => { if (!posting?.has(rowKey(r))) onPost(rowKey(r)); }}
                  >
                    {t("sales.post")}
                  </button>
                ) : (
                  /* The invoice page is not designed yet, so the arrow is labelled but unavailable. */
                  <button
                    type="button"
                    className="row-arrow"
                    data-view={rowKey(r)}
                    aria-label={t("sales.view", { no: r.no })}
                    aria-disabled="true"
                    tabIndex={-1}
                    title={t("nav.soon")}
                    onClick={(e) => e.preventDefault()}
                  >
                    <ChevronIcon />
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
