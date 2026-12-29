import { useState } from "react";
import { api } from "../../lib/api";
import { API_BASE } from "../../lib/config";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";

/** The reference of the API opens in a page of its own, with a link that works for an hour. */
export function ApiPanel() {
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
