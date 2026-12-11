import { useEffect, useState } from "react";
import { useI18n } from "../../../lib/i18n";
import { CheckIcon, CloseIcon } from "./icons";

const AUTO_CLOSE_MS = 8000;

/** "Invoice posted" notice (Figma frame I). It announces itself and closes by itself after a few seconds. */
export function PostToast({ invoiceNo, onClose }: { invoiceNo: string; onClose: () => void }) {
  const { t } = useI18n();
  // While the pointer or keyboard focus is on the notice it stays; it closes a few seconds after they leave.
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (held) return;
    const id = window.setTimeout(onClose, AUTO_CLOSE_MS);
    return () => window.clearTimeout(id);
  }, [invoiceNo, onClose, held]);

  return (
    <div
      className="post-toast"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <span className="post-toast__tick"><CheckIcon size={18} /></span>
      <span className="post-toast__text">{t("sales.toast", { no: invoiceNo })}</span>
      {/* The accounting page does not exist yet, so the link is shown as unavailable. */}
      <button type="button" className="post-toast__link" aria-disabled="true" tabIndex={-1} title={t("nav.soon")} onClick={(e) => e.preventDefault()}>
        {t("sales.toast.entry")}
        <span className="sr-only"> ({t("nav.soon")})</span>
      </button>
      <button type="button" className="post-toast__close" aria-label={t("sales.toast.close")} onClick={onClose}>
        <CloseIcon />
      </button>
    </div>
  );
}
