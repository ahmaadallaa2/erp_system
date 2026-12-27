import { useState } from "react";
import { useLocation } from "react-router";
import { useI18n } from "../../lib/i18n";
import type { Column } from "./DataTable";
import { usePopover } from "./usePopover";

const KEY = "wethaq.columns:";

function saved(id: string): Record<string, boolean> {
  try {
    return (JSON.parse(localStorage.getItem(KEY + id) ?? "null") as Record<string, boolean> | null) ?? {};
  } catch {
    return {};
  }
}

/**
 * Which columns of a list this user of this device wants to see. The first one names the row and always stays. A column
 * marked `extra` is hidden until it is chosen. Only what differs from that is kept, so a new column shows by itself.
 */
export function useColumns<T>(all: Column<T>[]) {
  const id = useLocation().pathname + ":" + (all[0]?.key ?? "");
  const [choice, setChoice] = useState<{ id: string; on: Record<string, boolean> }>(() => ({ id, on: saved(id) }));
  const on = choice.id === id ? choice.on : saved(id);
  const shown = (c: Column<T>, i: number) => i === 0 || (on[c.key] ?? !c.extra);
  const keep = (next: Record<string, boolean>) => {
    setChoice({ id, on: next });
    try {
      if (Object.keys(next).length) localStorage.setItem(KEY + id, JSON.stringify(next));
      else localStorage.removeItem(KEY + id);
    } catch {
      /* storage unavailable: it lasts until the page is left */
    }
  };
  const toggle = (c: Column<T>) => {
    const { [c.key]: was, ...rest } = on;
    const want = !(was ?? !c.extra);
    keep(want === !c.extra ? rest : { ...rest, [c.key]: want });
  };
  return { visible: all.filter(shown), shown, toggle, reset: Object.keys(on).length ? () => keep({}) : null };
}

export function ColumnMenu<T>({ all, shown, toggle, reset }: { all: Column<T>[] } & Omit<ReturnType<typeof useColumns<T>>, "visible">) {
  const { t } = useI18n();
  const { open, box, button, toggle: press } = usePopover();
  return (
    <div className="pop" ref={box}>
      <button ref={button} type="button" className="tool-btn" aria-expanded={open} onClick={press}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M6 3v10M10 3v10" /></svg>
        {t("cols.title")}
      </button>
      {open && (
        <section className="pop__panel" aria-label={t("cols.title")}>
          <ul className="pop__checks">
            {all.map((c, i) => (
              <li key={c.key}><label><input type="checkbox" checked={shown(c, i)} disabled={i === 0} onChange={() => toggle(c)} />{c.header}</label></li>
            ))}
          </ul>
          {reset && <button type="button" className="btn btn--plain btn--small pop__reset" onClick={reset}>{t("cols.reset")}</button>}
        </section>
      )}
    </div>
  );
}
