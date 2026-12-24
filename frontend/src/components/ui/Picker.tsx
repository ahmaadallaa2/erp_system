import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import { PlusIcon } from "../../pages/invoices/components/icons";
import "./ui.css";

export interface PickerOption<T> {
  id: string;
  label: string;
  /** A second line: a code, a price, what is in stock. */
  hint?: ReactNode;
  data: T;
}

interface Props<T> {
  id?: string;
  /** What is shown for the chosen record; empty when none is chosen. */
  value: string;
  /** Finds records for what was typed. Called with "" when the list opens. */
  search: (query: string) => Promise<PickerOption<T>[]>;
  onPick: (option: PickerOption<T>) => void;
  placeholder?: string;
  label?: string;
  invalid?: boolean;
  describedBy?: string;
  required?: boolean;
  disabled?: boolean;
  /** Offers to create a record with the typed name, for users who may. */
  create?: { label: string; onCreate: (query: string) => void };
}

/** Chooses one record from a long list: type to search on the server, arrows and Enter to choose. */
export function Picker<T>({ id, value, search, onPick, placeholder, label, invalid, describedBy, required, disabled, create }: Props<T>) {
  const { t } = useI18n();
  const listId = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const request = useRef(0);
  const [open, setOpen] = useState(false);
  /** What was typed; null shows the chosen record. */
  const [query, setQuery] = useState<string | null>(null);
  const [found, setFound] = useState<{ status: "loading" | "ready" | "error"; options: PickerOption<T>[]; error?: string }>({ status: "loading", options: [] });
  const [at, setAt] = useState(0);
  const [place, setPlace] = useState<{ top?: number; bottom?: number; left: number; width: number; height: number }>({ left: 0, width: 0, height: 280 });

  useEffect(() => {
    if (!open) return;
    const text = query ?? "";
    const mine = ++request.current;
    const timer = window.setTimeout(() => {
      setFound((f) => ({ ...f, status: "loading" }));
      search(text.trim()).then(
        (options) => {
          if (mine !== request.current) return;
          setFound({ status: "ready", options });
          setAt(0);
        },
        (e: unknown) => mine === request.current && setFound({ status: "error", options: [], error: errorText(t, e) })
      );
    }, text ? 250 : 0);
    return () => window.clearTimeout(timer);
  }, [open, query, search, t]);

  // The list is fixed on the screen, so a scrolling table or dialog cannot cut it. It opens upwards when there is no room below.
  useEffect(() => {
    if (!open) return;
    const update = () => {
      const r = input.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(Math.max(r.width, 300), window.innerWidth - 16);
      const rtl = document.documentElement.dir === "rtl";
      const left = Math.min(Math.max(rtl ? r.right - width : r.left, 8), window.innerWidth - width - 8);
      const below = window.innerHeight - r.bottom - 12;
      const up = below < 200 && r.top > below;
      setPlace({ left, width, height: Math.min(320, up ? r.top - 12 : below), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open]);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at]);

  const close = () => {
    setOpen(false);
    setQuery(null);
    request.current++;
  };
  const pick = (option: PickerOption<T>) => {
    onPick(option);
    close();
  };
  // The create row counts as the last option.
  const count = found.options.length + (create ? 1 : 0);
  const choose = (i: number) => {
    if (i < found.options.length) pick(found.options[i]);
    else if (create) {
      const text = query ?? "";
      close();
      create.onCreate(text.trim());
    }
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) setOpen(true);
      else if (count) setAt((i) => (i + (e.key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (e.key === "Enter") {
      e.preventDefault(); // never sends the form from here
      if (open && found.status === "ready" && at < count) {
        e.stopPropagation();
        choose(at);
      }
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  return (
    <div className="picker" ref={box} onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) close(); }}>
      <input
        ref={input}
        id={id}
        className="inp"
        role="combobox"
        type="text"
        dir="auto"
        autoComplete="off"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && count ? `${listId}-${at}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        aria-required={required || undefined}
        disabled={disabled}
        placeholder={placeholder}
        value={query ?? value}
        onFocus={(e) => e.target.select()}
        onClick={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={onKey}
      />
      <svg className="picker__chev" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {open && (
        // Pressing in the list must not take the focus from the input.
        <div ref={list} id={listId} className="picker__list" role="listbox" aria-label={label ?? placeholder} onMouseDown={(e) => e.preventDefault()} style={{ insetBlockStart: place.top, insetBlockEnd: place.bottom, left: place.left, inlineSize: place.width, maxBlockSize: place.height }}>
          {found.options.map((o, i) => (
            <div key={o.id} id={`${listId}-${i}`} role="option" aria-selected={i === at} className="picker__opt" onMouseMove={() => setAt(i)} onClick={() => pick(o)}>
              <bdi className="picker__label">{o.label}</bdi>
              {o.hint && <span className="picker__hint">{o.hint}</span>}
            </div>
          ))}
          {found.status !== "ready" || found.options.length === 0 ? (
            <p className="picker__note" role="status">{found.status === "loading" ? t("ui.loading") : found.status === "error" ? found.error : t("ui.none.title")}</p>
          ) : null}
          {create && found.status === "ready" && (
            <div id={`${listId}-${found.options.length}`} role="option" aria-selected={at === found.options.length} className="picker__opt picker__opt--new" onMouseMove={() => setAt(found.options.length)} onClick={() => choose(found.options.length)}>
              <PlusIcon />{create.label}{query?.trim() && <bdi className="picker__typed">{query.trim()}</bdi>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
