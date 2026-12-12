import { useEffect, useRef } from "react";
import { useI18n } from "../../../lib/i18n";
import { moneyText, currencyLabel } from "../../../lib/format";
import { isoDateText, type Invoice } from "../lib/data";
import { useKind } from "../lib/kind";

interface Props {
  /** The invoice to post, or null when the dialog is closed. */
  invoice: Invoice | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Confirm dialog before posting an invoice (Figma frame H). Native <dialog>: focus stays inside, Esc cancels. */
export function PostDialog({ invoice, onConfirm, onCancel }: Props) {
  const { t, lang } = useI18n();
  const { ns, parties } = useKind();
  const invoiceNo = invoice?.no ?? null;
  const party = invoice ? parties.find((x) => x.id === invoice.party)?.[lang] ?? t("sales.deletedParty") : "";
  const ref = useRef<HTMLDialogElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (invoiceNo && !dlg.open) {
      dlg.showModal();
      // The safe choice takes the focus. autoFocus runs before the dialog is open, so it cannot do this.
      backRef.current?.focus();
    }
    if (!invoiceNo && dlg.open) dlg.close();
  }, [invoiceNo]);

  const post = <button type="button" className="btn btn--primary" onClick={onConfirm}>{t("sales.dlg.confirm")}</button>;

  return (
    <dialog
      ref={ref}
      className="post-dialog"
      aria-labelledby="post-dialog-title"
      aria-describedby="post-dialog-body"
      onCancel={(e) => {
        e.preventDefault(); // we close it ourselves, so the page state and the dialog never disagree
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onCancel(); // a click on the backdrop
      }}
    >
      {invoice && (
        <>
          <h2 id="post-dialog-title" className="post-dialog__title">{t("sales.dlg.title", { no: invoice.no })}</h2>
          {/* The modal covers the table, so the dialog repeats what is being posted. */}
          <dl className="post-dialog__summary">
            <div><dt>{t(`${ns}.c.customer`)}</dt><dd>{party}</dd></div>
            <div><dt>{t("sales.c.date")}</dt><dd>{isoDateText(invoice.date, lang)}</dd></div>
            <div><dt>{t("sales.c.total")}</dt><dd><span className="num">{moneyText(invoice.cents / 100)}</span> {currencyLabel(t)}</dd></div>
          </dl>
          <p id="post-dialog-body" className="post-dialog__body">{t(`${ns}.dlg.body`)} {t("sales.dlg.final")}</p>
          <div className="post-dialog__actions">
            {lang === "ar" && post}
            <button ref={backRef} type="button" className="btn btn--outline" onClick={onCancel}>{t("sales.dlg.back")}</button>
            {lang !== "ar" && post}
          </div>
        </>
      )}
    </dialog>
  );
}
