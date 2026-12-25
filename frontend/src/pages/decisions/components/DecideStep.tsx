import { useState } from "react";
import { ConfirmDialog } from "../../../components/ui/Dialog";
import { TextAreaField, useForm } from "../../../components/ui/form";
import { RecordDialog } from "../../../components/ui/RecordDialog";
import { decimalText, inputText, quantityText } from "../../../lib/decimal";
import { currencyLabel } from "../../../lib/format";
import { momentText } from "../../../lib/dates";
import { useI18n } from "../../../lib/i18n";
import { errorText } from "../../../lib/serverText";
import type { Decide, Decision } from "../contract";
import { checkQuantities, Money, ProductName, QuantityTable, Step, toLineQuantities } from "./parts";

type Send = (body: Omit<Decide, "revision">) => Promise<void>;

/** Step 5: accept, edit or reject. Nothing here creates an invoice. */
export function DecideStep({ doc, stale, onDecide }: { doc: Decision; stale: boolean; onDecide: Send }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<"accept" | "edit" | "reject" | null>(null);
  const ask = (what: "accept" | "edit" | "reject") => () => !stale && setOpen(what);
  const close = () => setOpen(null);
  return (
    <Step id="decide" n={5} title={t("dec.do.title")}>
      <p className="fld__hint dec-lead">{t("dec.noInvoice")}</p>
      <div className="dec-actions">
        <button type="button" className="btn btn--primary" aria-disabled={stale || undefined} aria-describedby={stale ? "dec-stale" : undefined} onClick={ask("accept")}>{t("dec.accept")}</button>
        <button type="button" className="btn btn--outline" aria-disabled={stale || undefined} aria-describedby={stale ? "dec-stale" : undefined} onClick={ask("edit")}>{t("dec.edit")}</button>
        <button type="button" className="btn btn--outline btn--outline-danger" aria-disabled={stale || undefined} aria-describedby={stale ? "dec-stale" : undefined} onClick={ask("reject")}>{t("dec.reject")}</button>
        {stale && <p className="fld__hint" id="dec-stale">{t("dec.stale")}</p>}
      </div>
      {open === "accept" && (
        <ConfirmDialog title={t("dec.accept.title")} body={<><p>{t("dec.accept.body")}</p><p>{t("dec.noInvoice")}</p></>} confirmLabel={t("dec.accept")} errorOf={(e) => errorText(t, e)} onConfirm={() => onDecide({ action: "accept" })} onClose={close} />
      )}
      {(open === "edit" || open === "reject") && <ReasonDialog action={open} doc={doc} onDecide={onDecide} onClose={close} />}
    </Step>
  );
}

function ReasonDialog({ action, doc, onDecide, onClose }: { action: "edit" | "reject"; doc: Decision; onDecide: Send; onClose: () => void }) {
  const { t } = useI18n();
  const edit = action === "edit";
  const form = useForm({ quantities: Object.fromEntries((doc.proposal?.lines ?? []).map((l) => [l.line, inputText(l.quantity)])) as Record<string, string>, reason: "" }, (v) => ({
    ...(edit ? checkQuantities(t, doc.lines, v.quantities) : {}),
    ...(v.reason.trim() ? {} : { reason: t("dec.reason.required") }),
  }));
  return (
    <RecordDialog
      title={t(`dec.${action}.title`)}
      form={form}
      size={edit ? "lg" : "sm"}
      saveLabel={t(`dec.${action}.save`)}
      onSave={(v) => onDecide({ action, reason: v.reason.trim(), ...(edit ? { lines: toLineQuantities(doc, v.quantities) } : {}) })}
      onClose={onClose}
    >
      {edit ? <div className="fld--wide"><QuantityTable doc={doc} quantities={form.values.quantities} errors={form.errors} onChange={(quantities) => form.set({ quantities })} /></div> : <p className="modal__text fld--wide">{t("dec.reject.body")}</p>}
      <TextAreaField wide required label={t("dec.reason")} hint={t("dec.reason.hint")} value={form.values.reason} error={form.errors.reason} onChange={(reason) => form.set({ reason })} />
    </RecordDialog>
  );
}

/** Step 5, once it is taken: what was decided, by whom and why. */
export function DecidedStep({ doc, decision }: { doc: Decision; decision: NonNullable<Decision["decision"]> }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const lines = new Map(doc.lines.map((l) => [l.id, l]));
  return (
    <Step id="decide" n={5} title={t("dec.done.title")}>
      <dl className="detail">
        <div><dt>{t("dec.c.decision")}</dt><dd>{t("dec.s." + doc.status)}</dd></div>
        <div><dt>{t("dec.c.decidedBy")}</dt><dd><bdi>{decision.decided_by.name}</bdi></dd></div>
        <div><dt>{t("dec.c.decidedAt")}</dt><dd>{momentText(decision.decided_at, lang)}</dd></div>
        {decision.action !== "reject" && <div><dt>{t("dec.used")}</dt><dd><Money value={decision.total} /></dd></div>}
        {decision.action !== "reject" && <div><dt>{t("dec.left")}</dt><dd><Money value={decision.budget_left} /></dd></div>}
      </dl>
      {decision.reason && <><h3 className="fld__label detail__notes">{t("dec.reason")}</h3><p className="doc-notes" dir="auto">{decision.reason}</p></>}
      {decision.action === "edit" && (
        <div className="lines lines--read dec-gap">
          <table>
            <thead><tr><th scope="col">{t("dec.c.product")}</th><th scope="col" className="num-col dec-w-m">{t("dec.c.quantity")}</th><th scope="col" className="num-col dec-w-m">{t("dec.c.total")} ({cur})</th></tr></thead>
            <tbody>
              {decision.lines.map((d) => {
                const line = lines.get(d.line);
                return line && (
                  <tr key={d.line}>
                    <th scope="row"><ProductName line={line} /></th>
                    <td className="num-col" data-label={t("dec.c.quantity")}><span className="num">{quantityText(d.quantity)}</span> <bdi className="lines__unit">{line.product.unit}</bdi></td>
                    <td className="num-col" data-label={`${t("dec.c.total")} (${cur})`}><span className="num">{decimalText(d.total)}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {decision.action !== "reject" && <p className="note">{t("dec.noInvoice")}</p>}
    </Step>
  );
}
