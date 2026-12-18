import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../../../lib/i18n";
import { moneyText, currencyLabel } from "../../../lib/format";
import { isoDateText, type Invoice } from "../lib/data";
import type { InvoiceLine } from "../lib/lines";
import { useKind } from "../lib/kind";

interface Props {
  /** The invoice to post, or null when the dialog is closed. */
  invoice: Invoice | null;
  /** Reads the invoice's lines. Without it (sample rows) the dialog shows the summary only. */
  loadLines?: (id: string) => Promise<InvoiceLine[]>;
  /** The post request is running: the dialog stays open and Post ignores clicks. */
  busy: boolean;
  /** Why the last post was refused, shown in the dialog. The draft is unchanged. */
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

type LinesState = { status: "loading" } | { status: "ready"; lines: InvoiceLine[] } | { status: "error" };
/** The state belongs to one invoice: a state left over from another invoice counts as loading. */
type Tagged = { id: string | null; state: LinesState };

const QTY = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 });

/**
 * Confirm dialog before posting an invoice (Figma frame H). Posting cannot be undone from this screen, so the dialog
 * shows the invoice's lines, and Post is offered only once they are on screen. Native <dialog>: focus stays inside,
 * Esc cancels.
 */
export function PostDialog({ invoice, loadLines, busy, error, onConfirm, onCancel }: Props) {
  const { t, lang } = useI18n();
  const { ns, parties } = useKind();
  const invoiceNo = invoice?.no ?? null;
  const invoiceId = invoice?.id ?? null;
  const party = invoice ? parties.find((x) => x.id === invoice.party)?.[lang] ?? t("sales.deletedParty") : "";
  const ref = useRef<HTMLDialogElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const [tagged, setTagged] = useState<Tagged>({ id: null, state: { status: "loading" } });
  const lines: LinesState = tagged.id === invoiceId ? tagged.state : { status: "loading" };
  const request = useRef(0);

  const fetchLines = useCallback(() => {
    if (!invoiceId || !loadLines) return;
    const id = ++request.current;
    setTagged({ id: invoiceId, state: { status: "loading" } });
    loadLines(invoiceId).then(
      (list) => id === request.current && setTagged({ id: invoiceId, state: { status: "ready", lines: list } }),
      () => id === request.current && setTagged({ id: invoiceId, state: { status: "error" } })
    );
  }, [invoiceId, loadLines]);

  useEffect(() => {
    fetchLines();
  }, [fetchLines]);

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

  const withLines = Boolean(invoiceId && loadLines);
  // Post only once the lines are on screen: never post what was not seen.
  const canPost = !withLines || lines.status === "ready";
  const cur = currencyLabel(t);

  const post = (
    <button
      type="button"
      className="btn btn--primary"
      aria-disabled={!canPost || busy || undefined}
      aria-busy={busy || undefined}
      onClick={() => {
        if (canPost && !busy) onConfirm();
      }}
    >
      {busy ? t("sales.dlg.posting") : t("sales.dlg.confirm")}
    </button>
  );

  const linesBlock = !withLines ? null : lines.status === "loading" ? (
    <p className="post-dialog__lines-note" role="status">{t("sales.dlg.linesLoading")}</p>
  ) : lines.status === "error" ? (
    <div className="post-dialog__lines-note post-dialog__lines-note--error" role="alert">
      <span>{t("sales.dlg.linesFailed")}</span>
      <button type="button" className="link-btn" onClick={fetchLines}>{t("sales.err.retry")}</button>
    </div>
  ) : lines.lines.length === 0 ? (
    <p className="post-dialog__lines-note">{t("sales.dlg.noLines")}</p>
  ) : (
    <div className="post-dialog__lines">
      <table>
        <caption className="sr-only">{t("sales.dlg.lines", { no: invoiceNo ?? "" })}</caption>
        <thead>
          <tr>
            <th scope="col">{t("sales.dlg.c.product")}</th>
            <th scope="col" className="num-col">{t("sales.dlg.c.qty")}</th>
            <th scope="col" className="num-col">{t("sales.dlg.c.price")}</th>
            <th scope="col" className="num-col">{t("sales.dlg.c.total")} ({cur})</th>
          </tr>
        </thead>
        <tbody>
          {lines.lines.map((l) => (
            <tr key={l.id}>
              <th scope="row" className="cell-bidi" dir="auto" title={l.product ?? undefined}>{l.product ?? t("sales.dlg.product")}</th>
              <td className="num-col">
                <span className="num">{QTY.format(l.quantity)}</span>
                {l.unit && <> <bdi>{l.unit}</bdi></>}
              </td>
              <td className="num-col"><span className="num">{moneyText(l.unitCents / 100)}</span></td>
              <td className="num-col"><span className="num">{moneyText(l.totalCents / 100)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <dialog
      ref={ref}
      className={"post-dialog" + (withLines ? " post-dialog--lines" : "")}
      aria-labelledby="post-dialog-title"
      aria-describedby="post-dialog-body"
      onCancel={(e) => {
        e.preventDefault(); // we close it ourselves, so the page state and the dialog never disagree
        if (!busy) onCancel();
      }}
      onClick={(e) => {
        // A click on the backdrop. The dialog's own padding and scrollbar also report the dialog as the target, so the
        // click must be outside its box.
        const box = ref.current?.getBoundingClientRect();
        const outside = box && (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom);
        if (e.target === ref.current && outside && !busy) onCancel();
      }}
    >
      {invoice && (
        <>
          <h2 id="post-dialog-title" className="post-dialog__title">{t("sales.dlg.title", { no: invoice.no })}</h2>
          {/* The modal covers the table, so the dialog repeats what is being posted. */}
          <dl className="post-dialog__summary">
            <div><dt>{t(`${ns}.c.customer`)}</dt><dd><bdi>{party}</bdi></dd></div>
            <div><dt>{t("sales.c.date")}</dt><dd>{isoDateText(invoice.date, lang)}</dd></div>
            <div><dt>{t("sales.c.total")}</dt><dd><span className="num">{moneyText(invoice.cents / 100)}</span> {cur}</dd></div>
          </dl>
          {linesBlock}
          <p id="post-dialog-body" className="post-dialog__body">{t(`${ns}.dlg.body`)} {t("sales.dlg.final")}</p>
          {error && <p className="post-dialog__error" role="alert">{error}</p>}
          <div className="post-dialog__actions">
            {lang === "ar" && post}
            <button ref={backRef} type="button" className="btn btn--outline" aria-disabled={busy || undefined} onClick={() => !busy && onCancel()}>{t("sales.dlg.back")}</button>
            {lang !== "ar" && post}
          </div>
        </>
      )}
    </dialog>
  );
}
