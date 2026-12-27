import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { ConfirmDialog } from "../../components/ui/Dialog";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { OwnBadge } from "./OwnBadge";
import { at, type Status } from "./owner";

interface Props {
  session: Session;
  /** The list it is in: MOVES or PROFITS. */
  list: string;
  /** "movement" or "distribution": the permissions, and the words `own.<kind>.…`. */
  kind: "movement" | "distribution";
  doc: { id: string; number: string; status: Status; notes: string; cancelled_at: string | null; cancellation_reason: string; journal_entry: string | null };
  /** What the person who approves reads once more. */
  facts: ReactNode;
  /** More buttons beside approve, edit, delete and cancel. */
  extra?: ReactNode;
  reload: () => Promise<void>;
  children: ReactNode;
}

/** A document of the owners with its steps: it waits, someone approves it, and it may be cancelled with a reason. */
export function OwnDocument({ session, list, kind, doc, facts, extra, reload, children }: Props) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const may = (action: string) => can(session.user, `owners.${kind}.${action}`);
  const waits = doc.status === "draft";
  const [open, setOpen] = useState<"approve" | "cancel" | "delete" | null>(() => (waits && may("approve") && (location.state as { approve?: boolean } | null)?.approve ? "approve" : null));
  const no = doc.number;
  const close = () => {
    setOpen(null);
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  };
  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><OwnBadge status={doc.status} /></div>
        <div className="doc-head__actions">
          {waits && may("approve") && <button type="button" className="btn btn--primary" onClick={() => setOpen("approve")}>{t("own.approve")}</button>}
          {extra}
          {waits && may("edit") && <Link className="btn btn--outline" to={`${list}/${doc.id}/edit`}>{t("ui.edit")}</Link>}
          {waits && may("delete") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
          {!waits && doc.status !== "cancelled" && may("approve") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("cancel")}>{t("own.cancel")}</button>}
        </div>
      </div>
      {waits && !may("approve") && <p className="note">{t("own.waits.admin")}</p>}
      {doc.status === "cancelled" && (
        <p className="note">
          {t("doc.cancelledOn", { when: doc.cancelled_at ? momentText(doc.cancelled_at, lang) : "" })}
          {doc.cancellation_reason && <> {t("doc.reason")} <bdi>{doc.cancellation_reason}</bdi></>}
        </p>
      )}
      {children}
      {(open === "approve" || open === "cancel") && (
        <ConfirmDialog
          title={t(`own.${open}.title`, { no })}
          body={<p>{t(`own.${kind}.${open}.body`)}</p>}
          confirmLabel={t(open === "approve" ? "own.approve" : "own.cancel")}
          danger={open === "cancel"}
          reasonLabel={open === "cancel" ? t("doc.cancel.reason") : undefined}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async (reason) => {
            await api.post(`${at(list, doc.id)}${open}/`, open === "cancel" ? { reason: reason ?? "" } : undefined);
            toast(t(`own.${open}.done`, { no }));
            await reload();
          }}
          onClose={close}
        >
          {open === "approve" && facts}
        </ConfirmDialog>
      )}
      {open === "delete" && <DeleteDialog path={at(list, doc.id)} name={no} body={t("own.delete.body")} onDone={() => navigate(list, { replace: true })} onClose={close} />}
    </>
  );
}
