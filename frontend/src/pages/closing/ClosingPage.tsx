import { useCallback, useState } from "react";
import { ConfirmDialog, Submit } from "../../components/ui/Dialog";
import { TextField } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { dayText } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";

const PATH = "/accounting/closing/";
const DRAFTS = ["sales", "purchases", "payments", "expenses", "stock_transactions", "journal_entries", "owners", "payroll"] as const;

interface Closing {
  closed_until: string | null;
  drafts: Record<(typeof DRAFTS)[number], number> | null;
}

/** The last day of the month before the given day: the month that is usually closed. */
const lastMonthEnd = (day: string) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, 0)).toISOString().slice(0, 10);

/** The day up to which the books are closed. Nothing is posted on that day or before it. */
export function ClosingPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const { status, data, forbidden, reload } = useRemote<Closing | null>(useCallback(() => api.get<Closing>(PATH), []), null, true);
  const [day, setDay] = useState(() => lastMonthEnd(serverDay()));
  const [asked, setAsked] = useState<{ day: string | null; drafts: Closing["drafts"] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const closed = data?.closed_until ?? null;
  const reopens = can(session.user, "accounting.period.reopen");

  const ask = async () => {
    if (!day) return setError(t("srv.required"));
    if (closed && day < closed && !reopens) return setError(t("close.admin"));
    setBusy(true);
    setError(undefined);
    try {
      setAsked({ day, drafts: (await api.get<Closing>(PATH + "?until=" + day)).drafts });
    } catch (e) {
      setError(errorText(t, e));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    await api.post(PATH, { closed_until: asked?.day ?? null });
    toast(asked?.day ? t("close.toast.closed", { date: dayText(asked.day, lang) }) : t("close.toast.open"));
    await reload();
  };
  const left = asked?.drafts ? DRAFTS.filter((k) => asked.drafts![k] > 0) : [];
  const opens = asked !== null && closed !== null && (asked.day === null || asked.day < closed);

  return (
    <PageShell session={session} active="closing" title={t("nav.closing")}>
      {status === "error" ? (
        <ErrorState forbidden={forbidden} retry={reload} />
      ) : !data ? (
        <LoadingCard />
      ) : (
        <form className="panel" noValidate onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          <h2 className="panel__title">{closed ? t("close.until", { date: dayText(closed, lang) }) : t("close.none")}</h2>
          <p className="fld__hint">{t("close.hint")}</p>
          <div className="form-grid">
            <TextField label={t("close.day")} type="date" required value={day} error={error} onChange={(v) => { setDay(v); setError(undefined); }} />
          </div>
          <div className="actions actions--panel">
            <Submit label={t("close.do")} busy={busy} disabled={day === closed} />
            {closed && reopens && <button type="button" className="btn btn--outline" onClick={() => setAsked({ day: null, drafts: null })}>{t("close.open")}</button>}
          </div>
        </form>
      )}
      {asked && (
        <ConfirmDialog
          title={asked.day ? t("close.ask.title", { date: dayText(asked.day, lang) }) : t("close.open.title")}
          body={<p>{t(opens ? "close.open.body" : "close.ask.body")}</p>}
          confirmLabel={t(asked.day ? "close.do" : "close.open")}
          danger={opens}
          errorOf={(e) => errorText(t, e)}
          onConfirm={save}
          onClose={() => setAsked(null)}
        >
          {left.length > 0 && (
            <p className="note">
              {t("close.drafts")} {left.map((k) => t("close.d." + k) + ` (${asked.drafts![k]})`).join(lang === "ar" ? "، " : ", ")}.
            </p>
          )}
        </ConfirmDialog>
      )}
    </PageShell>
  );
}
