import { useCallback, useState } from "react";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { useI18n } from "../../lib/i18n";
import { errorText, serverText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { SendBadge } from "./SendBadge";
import { loadQr, NO_CODE, sendOne, type QrCode } from "./zatca";

/** What ZATCA said about this invoice, on its page. Nothing for a company that is not linked. */
export function EInvoiceNote({ session, kind, id }: { session: Session; kind: "invoice" | "return"; id: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const { data, reload } = useRemote<QrCode>(useCallback(() => loadQr(kind, id), [kind, id]), NO_CODE, true);
  const [busy, setBusy] = useState(false);
  const issued = data.document;
  if (!issued) return null;
  const send = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const answer = await sendOne(issued.id);
      toast(t("zatca.answer." + answer.status));
      await reload();
    } catch (e) {
      toast(errorText(t, e));
    }
    setBusy(false);
  };
  return (
    <div className="panel">
      <div className="doc-head">
        <div className="doc-head__badges"><h2 className="panel__title panel__title--inline">{t("zatca.title")}</h2><SendBadge status={issued.status} /></div>
        {issued.status === "waiting" && can(session.user, "zatca.document.send") && <div className="doc-head__actions"><button type="button" className="btn btn--outline" aria-disabled={busy || undefined} onClick={() => void send()}>{t(busy ? "ui.working" : "zatca.send")}</button></div>}
      </div>
      <p className="fld__hint">{t(`zatca.k.${issued.subtype}`)}</p>
      {issued.messages.length > 0 && <ul className="note">{issued.messages.map((m) => <li key={m}><bdi>{serverText(t, m)}</bdi></li>)}</ul>}
    </div>
  );
}
