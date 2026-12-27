import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { AlertIcon, CheckIcon, CloseIcon } from "../../pages/invoices/components/icons";

const AUTO_CLOSE_MS = 6000;

const ToastContext = createContext<(text: string, tone?: "error") => void>(() => {});

/** Says that something was done, or with "error" that it was not ("Customer saved"). Kept above the routes, so it survives the page that sent it. */
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [toast, setToast] = useState<{ id: number; text: string; tone?: "error" } | null>(null);
  const [held, setHeld] = useState(false);
  const show = useCallback((text: string, tone?: "error") => setToast((last) => ({ id: (last?.id ?? 0) + 1, text, tone })), []);

  useEffect(() => {
    if (!toast || held) return;
    const timer = window.setTimeout(() => setToast(null), AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [toast, held]);

  return (
    <ToastContext.Provider value={show}>
      {children}
      {/* Always there, so screen readers hear a message that appears in it. */}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div key={toast.id} className={"post-toast" + (toast.tone ? " is-error" : "")} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
            <span className="post-toast__tick">{toast.tone ? <AlertIcon /> : <CheckIcon size={18} />}</span>
            <span className="post-toast__text">{toast.text}</span>
            <button type="button" className="post-toast__close" aria-label={t("ui.close")} onClick={() => { setToast(null); setHeld(false); }}>
              <CloseIcon />
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  );
}
