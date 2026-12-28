import { useCallback, useEffect, useState } from "react";
import { Submit } from "../../components/ui/Dialog";
import { FormAlert, SelectField, useForm } from "../../components/ui/form";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { API_BASE } from "../../lib/config";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import { updateSession, type Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";

const CURRENCIES = ["SAR", "EGP", "AED", "USD"];
interface Settings {
  currency: string;
}
const NONE: Settings = { currency: "SAR" };
const load = () => api.get<Settings>("/system/settings/");

/** What holds for every company on this server. */
export function GeneralPanel({ session }: { session: Session }) {
  const { t } = useI18n();
  const toast = useToast();
  const remote = useRemote<Settings>(load, NONE);
  const form = useForm(NONE);
  const { values: v, set, errors: e, reset } = form;

  useEffect(() => {
    if (remote.status === "ready") reset(remote.data);
  }, [remote.status, remote.data, reset]);

  const save = useCallback(
    async (values: Settings) => {
      const saved = await api.patch<Settings>("/system/settings/", values);
      updateSession({ user: { ...session.user, currency: saved.currency } });
      toast(t("sys.settings.saved"));
    },
    [session.user, toast, t]
  );

  if (remote.status === "loading") return <LoadingCard />;
  if (remote.status === "error") return <ErrorState forbidden={remote.forbidden} retry={remote.reload} />;
  return (
    <>
      <form ref={form.formRef} className="panel" noValidate onSubmit={(ev) => { ev.preventDefault(); void form.submit(save); }}>
        <FormAlert text={form.formError} />
        <h2 className="panel__title">{t("sys.currency")}</h2>
        <div className="form-grid">
          <SelectField label={t("sys.currency.field")} required value={v.currency} error={e.currency} hint={t("sys.currency.hint")} options={CURRENCIES.map((c) => ({ value: c, label: t("sys.cur." + c) }))} onChange={(currency) => set({ currency })} />
        </div>
        <div className="actions actions--panel"><Submit label={t("ui.save")} busy={form.busy} disabled={!form.dirty} /></div>
      </form>
      <ApiReference />
    </>
  );
}

/** The reference of the API opens in a page of its own, with a link that works for an hour. */
function ApiReference() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const open = async () => {
    setError(undefined);
    setBusy(true);
    const page = window.open("", "_blank"); // now, while the browser knows that a press asked for it
    try {
      const { path } = await api.post<{ path: string | null }>("/system/docs/");
      if (!path) throw null;
      const address = new URL(path, API_BASE).href;
      if (page) {
        page.opener = null;
        page.location.replace(address);
      } else window.location.assign(address);
    } catch (e) {
      page?.close();
      setError(e === null ? t("sys.docs.off") : errorText(t, e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <h2 className="panel__title">{t("sys.docs")}</h2>
      <p className="fld__hint">{t("sys.docs.hint")}</p>
      {error && <p className="alert" role="alert">{error}</p>}
      <div className="actions actions--panel"><button type="button" className="btn btn--outline" disabled={busy} onClick={() => void open()}>{t("sys.docs.open")}</button></div>
    </section>
  );
}
