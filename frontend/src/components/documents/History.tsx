import { useState } from "react";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { mayReadActivity } from "../../lib/records";
import { errorText } from "../../lib/serverText";
import { useSession } from "../../lib/session";
import { Steps, type Activity, type Step } from "../../pages/activity/steps";
import type { AttachTo } from "./Attachments";

/** Who wrote and changed this document. It is read when it is opened, each time again. */
export function History({ on, id }: { on: AttachTo; id: string }) {
  const { t } = useI18n();
  const user = useSession()?.user;
  const [rows, setRows] = useState<Step[] | null>(null);
  const [error, setError] = useState("");
  if (!mayReadActivity(user)) return null;

  const read = () => {
    setError("");
    api.get<Activity>(`/activity/?on=${on}&id=${id}`).then((a) => setRows(a.rows), (e: unknown) => setError(errorText(t, e)));
  };
  return (
    <details className="panel history" onToggle={(e) => e.currentTarget.open && read()}>
      <summary>
        {t("act.history")}
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6.5l4 4 4-4" /></svg>
      </summary>
      {error ? <p className="alert" role="alert">{error}</p> : rows === null ? <p className="panel__sub">{t("ui.loading")}</p> : rows.length === 0 ? <p className="panel__sub">{t("act.history.none")}</p> : <Steps rows={rows} user={user} bare />}
    </details>
  );
}
