import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../../lib/i18n";
import { CloseIcon } from "../../pages/invoices/components/icons";
import "../../pages/invoices/invoices.css";
import "./ui.css";

interface ModalProps {
  title: string;
  onClose: () => void;
  /** False while a request runs: Escape and the close button do nothing. */
  closable?: boolean;
  size?: "sm" | "md" | "lg";
  children: ReactNode;
  /** Id of the text that explains the dialog. */
  describedBy?: string;
  role?: "dialog" | "alertdialog";
}

/** A native modal dialog: focus stays inside, Escape closes, and focus returns to what opened it. Render it only while it is open. */
export function Modal({ title, onClose, closable = true, size = "md", children, describedBy, role }: ModalProps) {
  const { t } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dlg = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    if (dlg && !dlg.open) dlg.showModal();
    (dlg?.querySelector<HTMLElement>("[data-autofocus]") ?? dlg?.querySelector<HTMLElement>("input:not(:disabled), select:not(:disabled), textarea:not(:disabled)"))?.focus();
    return () => {
      dlg?.close();
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  // Outside the page's own forms: a form inside another form is not valid HTML.
  return createPortal(
    <dialog
      ref={ref}
      role={role}
      className={"modal modal--" + size}
      aria-labelledby={titleId}
      aria-describedby={describedBy}
      onCancel={(e) => {
        if (e.target !== ref.current) return;
        e.preventDefault(); // the page closes it, so its state and the dialog never disagree
        if (closable) onClose();
      }}
    >
      <header className="modal__head">
        <h2 id={titleId} className="modal__title">{title}</h2>
        <button type="button" className="modal__close" aria-label={t("ui.close")} disabled={!closable} onClick={onClose}>
          <CloseIcon />
        </button>
      </header>
      {children}
    </dialog>,
    document.body
  );
}

/** Primary and secondary button of a dialog or a form, primary at the outer edge in both languages (as in the Figma dialogs). */
export function Actions({ primary, secondary, extra }: { primary: ReactNode; secondary?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="actions">
      {primary}
      {secondary}
      {extra && <div className="actions__extra">{extra}</div>}
    </div>
  );
}

export function Submit({ label, busy, danger, disabled, onClick }: { label: string; busy: boolean; danger?: boolean; disabled?: boolean; onClick?: () => void }) {
  const { t } = useI18n();
  const off = busy || disabled;
  return (
    <button
      type={onClick ? "button" : "submit"}
      className={"btn btn--primary" + (danger ? " btn--danger" : "")}
      aria-disabled={off || undefined}
      aria-busy={busy || undefined}
      onClick={(e) => {
        if (off) e.preventDefault();
        else onClick?.();
      }}
    >
      {busy ? t("ui.working") : label}
    </button>
  );
}

interface ConfirmProps {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  /** Asks for a reason, which `onConfirm` receives. */
  reasonLabel?: string;
  reasonRequired?: boolean;
  /** Rejects when the server refuses: the dialog stays open and shows the message `errorOf` returns. */
  onConfirm: (reason: string) => Promise<void> | void;
  errorOf?: (e: unknown) => string;
  onClose: () => void;
  children?: ReactNode;
}

/** Asks before something that cannot be taken back. It stays open while the request runs, and shows why it was refused. */
export function ConfirmDialog({ title, body, confirmLabel, danger, reasonLabel, reasonRequired, onConfirm, errorOf, onClose, children }: ConfirmProps) {
  const { t } = useI18n();
  const bodyId = useId();
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // React events reach the form that opened the dialog, too
    if (busy) return;
    if (reasonLabel && reasonRequired && !reason.trim()) return setError(t("dec.reason.required"));
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (err) {
      setError(errorOf ? errorOf(err) : t("srv.failed"));
      setBusy(false);
    }
  };

  return (
    <Modal title={title} onClose={onClose} closable={!busy} size="sm" describedBy={bodyId} role="alertdialog">
      <form onSubmit={submit}>
        <div className="modal__body">
          <div id={bodyId} className="modal__text">{body}</div>
          {children}
          {reasonLabel && (
            <div className="fld">
              <label className="fld__label" htmlFor={reasonId}>{reasonLabel}</label>
              <textarea id={reasonId} className="inp inp--area" rows={2} dir="auto" value={reason} onChange={(e) => setReason(e.target.value)} />
            </div>
          )}
          {error && <p className="alert" role="alert">{error}</p>}
        </div>
        <Actions
          primary={<Submit label={confirmLabel} busy={busy} danger={danger} />}
          secondary={<button type="button" className="btn btn--outline" data-autofocus aria-disabled={busy || undefined} onClick={() => !busy && onClose()}>{t("ui.back")}</button>}
        />
      </form>
    </Modal>
  );
}
