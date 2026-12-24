import type { ReactNode } from "react";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import { ConfirmDialog } from "./Dialog";
import { useToast } from "./Toast";

/** Asks, deletes the record, and says so. `body` tells what deleting means for this kind of record. */
export function DeleteDialog({ path, name, body, title, confirmLabel, doneText, onDone, onClose }: { path: string; name: string; body: ReactNode; title?: string; confirmLabel?: string; doneText?: string; onDone: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  return (
    <ConfirmDialog
      title={title ?? t("ui.delete.title", { name })}
      body={body}
      confirmLabel={confirmLabel ?? t("ui.delete")}
      danger
      errorOf={(e) => errorText(t, e)}
      onConfirm={async () => {
        await api.del(path);
        toast(doneText ?? t("ui.deleted", { name }));
        onDone();
      }}
      onClose={onClose}
    />
  );
}
