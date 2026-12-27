import { lazy, Suspense, useEffect, useState } from "react";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";

const Palette = lazy(() => import("./Palette"));
const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** Opens the quick search, also with Ctrl K, or ⌘ K on a Mac. Its code comes when it is first opened. */
export function PaletteButton({ session }: { session: Session }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // By its place on the keyboard: with an Arabic layout the key writes another letter.
      if (e.code !== "KeyK" || !(MAC ? e.metaKey : e.ctrlKey) || e.shiftKey || e.altKey) return;
      e.preventDefault();
      // A form or a question that is open stays in front.
      setOpen((on) => !on && !document.querySelector("dialog[open]"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button type="button" className="palette-btn" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-keyshortcuts={MAC ? "Meta+K" : "Control+K"}>
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.3 3.3" /></svg>
        <span className="palette-btn__text">{t("pal.open")}</span>
        <kbd dir="ltr">{MAC ? "⌘ K" : "Ctrl K"}</kbd>
      </button>
      {open && <Suspense fallback={null}><Palette session={session} onClose={() => setOpen(false)} /></Suspense>}
    </>
  );
}
