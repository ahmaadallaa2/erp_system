import { useRef, useState, type ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { Actions, ConfirmDialog, Modal, Submit } from "./Dialog";
import { FormAlert, type useForm } from "./form";

interface Props<V extends object> {
  title: string;
  form: ReturnType<typeof useForm<V>>;
  /** Saves the values. It rejects when the server refuses. */
  onSave: (values: V) => Promise<void>;
  onClose: () => void;
  /** The user may look but not change: the fields are disabled and there is no save button. */
  readOnly?: boolean;
  size?: "sm" | "md" | "lg";
  children: ReactNode;
  saveLabel?: string;
}

/** The form of one record (a partner, a product, a branch) in a dialog. Closing it with unsaved changes asks first. */
export function RecordDialog<V extends object>({ title, form, onSave, onClose, readOnly, size, children, saveLabel }: Props<V>) {
  const { t } = useI18n();
  const [leaving, setLeaving] = useState(false);
  const close = () => (form.dirty && !readOnly ? setLeaving(true) : onClose());

  return (
    <Modal title={title} onClose={close} closable={!form.busy} size={size}>
      <form
        ref={form.formRef}
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          e.stopPropagation(); // React events reach the form that opened the dialog, too
          if (!readOnly && (await form.submit(onSave))) onClose();
        }}
      >
        <div className="modal__body">
          <FormAlert text={form.formError} />
          <fieldset className="form-grid" disabled={readOnly}>{children}</fieldset>
        </div>
        {readOnly ? (
          <Actions primary={<button type="button" className="btn btn--outline" onClick={onClose}>{t("ui.close")}</button>} />
        ) : (
          <Actions
            primary={<Submit label={saveLabel ?? t("ui.save")} busy={form.busy} />}
            secondary={<button type="button" className="btn btn--outline" onClick={close}>{t("ui.cancel")}</button>}
          />
        )}
      </form>
      {leaving && <LeaveDialog onStay={() => setLeaving(false)} onLeave={onClose} />}
    </Modal>
  );
}

/** "You have unsaved changes": leaving is the second choice. */
export function LeaveDialog({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const { t } = useI18n();
  const left = useRef(false); // the dialog also closes after leaving, and that is not staying
  return (
    <ConfirmDialog
      title={t("ui.leave.title")}
      body={t("ui.leave.body")}
      confirmLabel={t("ui.leave.go")}
      danger
      onConfirm={() => {
        left.current = true;
        onLeave();
      }}
      onClose={() => !left.current && onStay()}
    />
  );
}
