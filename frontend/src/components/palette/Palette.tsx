import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { can, canOpen } from "../../lib/access";
import { foldSearch } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { useSettled } from "../../lib/paged";
import type { Session } from "../../lib/session";
import { modulesFor } from "../nav";
import { NavIcon } from "../NavIcon";
import { findRecords, type Found } from "./records";
import "./palette.css";

/** Documents that can be started from anywhere, with the permission of each. */
const NEW = [
  ["sales", "doc.new.sales", "/sales/new", "sales.invoice.create"],
  ["purchases", "doc.new.purchases", "/purchases/new", "purchases.invoice.create"],
  ["orders", "ord.new.sales", "/orders/new?kind=sales", "sales.order.create"],
  ["orders", "ord.new.purchases", "/orders/new?kind=purchases", "purchases.order.create"],
  ["payments", "pay.new.inbound", "/payments/new?type=inbound", "accounting.payment.create"],
  ["payments", "pay.new.outbound", "/payments/new?type=outbound", "accounting.payment.create"],
  ["expenses", "exp.new", "/expenses/new", "accounting.expense.create"],
  ["transfers", "trq.new", "/transfers/new", "inventory.transfer_request.create"],
  ["decisions", "dec.new", "/decisions/new", "purchases.invoice.create"],
  ["advances", "adv.new", "/advances?new", "payroll.advance.create"],
  ["ownerMoves", "own.move.new", "/owners/movements/new", "owners.movement.create"],
  ["profitSplit", "own.divide", "/owners/distributions/new", "owners.distribution.create"],
  ["journal", "je.new", "/journal/new", "accounting.journal_entry.create"],
] as const;

const MAX_PAGES = 6;
const MIN_LETTERS = 2;

/**
 * Goes anywhere from the keyboard: a page, a new document, a record of the company, or a question to Ask Wethaq. It shows
 * what the permissions of the user open. The focus stays in the field; the arrows move the chosen line.
 */
export default function Palette({ session, onClose }: { session: Session; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const listId = useId();
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [records, setRecords] = useState<{ for: string; found: Found[]; failed: boolean } | null>(null);
  const { user } = session;
  const asked = text.trim();
  const settled = useSettled(asked, 220);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    if (settled.length < MIN_LETTERS) return setRecords(null);
    let left = false;
    void findRecords(user, settled).then((r) => !left && setRecords({ for: settled, ...r }));
    return () => {
      left = true;
    };
  }, [settled, user]);

  const pages = useMemo<Found[]>(
    () => modulesFor(user).flatMap((m) => m.items.map((l) => ({ id: "page" + l.href, icon: m.items.length > 1 && l.page in { sales: 1, purchases: 1, inventory: 1 } ? m.id : l.page, label: t(l.labelKey), hint: m.items.length > 1 ? t(m.labelKey) : undefined, href: l.href }))),
    [user, t]
  );
  const started = useMemo<Found[]>(() => NEW.filter(([, , , need]) => can(user, need)).map(([icon, key, href]) => ({ id: "new" + href, icon, label: t(key), href })), [user, t]);

  const words = foldSearch(asked).split(/\s+/).filter(Boolean);
  const fits = (f: Found) => words.every((w) => foldSearch(f.label + " " + (f.hint ?? "")).includes(w));
  const groups = [
    { name: t("pal.pages"), lines: pages.filter(fits).slice(0, asked ? MAX_PAGES : undefined) },
    { name: t("pal.new"), lines: started.filter(fits) },
    { name: t("pal.records"), lines: asked.length >= MIN_LETTERS ? (records?.found ?? []) : [] },
    { name: t("nav.assistant"), lines: asked && canOpen(user, "assistant") ? [{ id: "ask", icon: "assistant", label: t("pal.ask", { q: asked }), href: "/ask", state: { question: asked } }] : [] },
  ].filter((g) => g.lines.length);
  // Before anything is typed, what can be started comes first.
  if (!asked) groups.reverse();
  const lines: Found[] = groups.flatMap((g) => g.lines);
  const chosen = Math.min(at, lines.length - 1);
  const searching = asked.length >= MIN_LETTERS && records?.for !== asked;

  useEffect(() => {
    dialog.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  const go = (f: Found | undefined) => {
    if (!f) return;
    onClose();
    navigate(f.href, { state: f.state });
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && lines.length) setAt((chosen + step + lines.length) % lines.length);
    else if (e.key === "Enter") go(lines[chosen]);
    else return;
    e.preventDefault();
  };

  return createPortal(
    <dialog ref={dialog} className="palette" aria-label={t("pal.title")} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.target === dialog.current && onClose()}>
      <div className="palette__box">
        <div className="palette__field">
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="9" cy="9" r="5.5" /><path d="m13.2 13.2 3.3 3.3" /></svg>
          <input
            type="text" role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={lines[chosen] && listId + chosen} aria-label={t("pal.title")} autoFocus autoComplete="off" spellCheck={false} dir="auto"
            placeholder={t("pal.placeholder")} value={text} onKeyDown={onKey} onChange={(e) => { setText(e.target.value); setAt(0); }}
          />
          <button type="button" className="palette__esc" onClick={onClose} aria-label={t("ui.close")}><kbd>Esc</kbd></button>
        </div>
        <div className="palette__list" id={listId} role="listbox" aria-label={t("pal.title")} aria-busy={searching || undefined}>
          {groups.map((g) => (
            <div key={g.name} role="group" aria-label={g.name}>
              <p className="palette__group" aria-hidden="true">{g.name}</p>
              {g.lines.map((f) => {
                const i = lines.indexOf(f);
                return (
                  <div key={f.id} id={listId + i} role="option" aria-selected={i === chosen} className="palette__line" onPointerMove={() => i !== chosen && setAt(i)} onClick={() => go(f)}>
                    <NavIcon id={f.icon} />
                    <bdi className="palette__name">{f.label}</bdi>
                    {f.hint && <bdi className="palette__hint">{f.hint}</bdi>}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <p className="palette__foot" role="status">{t(searching ? "pal.searching" : records?.failed && asked ? "pal.failed" : "pal.keys")}</p>
      </div>
    </dialog>,
    document.body
  );
}
