import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface SelectOption {
  value: string;
  label: string;
}

interface Props {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label?: string;
  ariaLabel?: string;
  icon?: ReactNode;
  /** One value only: shown but not interactive. */
  disabled?: boolean;
}

/** On-brand select. Button + listbox with full keyboard support: arrows, Home/End, Enter/Space, Esc, Tab. */
export function Select({ value, options, onChange, label, ariaLabel, icon, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const focusSelected = useRef(false);
  const typed = useRef({ text: "", timer: 0 });

  // Close when the user clicks anywhere outside this field.
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // After a keyboard open, put focus on the selected option.
  useEffect(() => {
    if (open && focusSelected.current) {
      focusSelected.current = false;
      menuRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    }
  }, [open]);

  const current = options.find((o) => o.value === value);

  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      focusSelected.current = true;
      setOpen(true);
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  /** Type-ahead: letters typed in a row jump to the next option that starts with them. */
  const typeAhead = (key: string, items: HTMLElement[]) => {
    window.clearTimeout(typed.current.timer);
    typed.current.text += key.toLowerCase();
    typed.current.timer = window.setTimeout(() => (typed.current.text = ""), 700);
    const text = typed.current.text;
    const from = items.indexOf(document.activeElement as HTMLElement) + (text.length === 1 ? 1 : 0);
    const ordered = [...items.slice(Math.max(from, 0)), ...items.slice(0, Math.max(from, 0))];
    return ordered.find((el) => (el.textContent ?? "").trim().toLowerCase().startsWith(text));
  };

  const onMenuKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>(".field__opt") ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (e.key === "ArrowDown") next = items[Math.min(i + 1, items.length - 1)];
    else if (e.key === "ArrowUp") next = items[Math.max(i - 1, 0)];
    else if (e.key === "Home") next = items[0];
    else if (e.key === "End") next = items[items.length - 1];
    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey && !e.altKey) next = typeAhead(e.key, items);
    else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      btnRef.current?.focus();
      return;
    } else if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  return (
    <div className={"field" + (disabled ? " field--disabled" : "") + (options.length > 1 && value !== options[0].value ? " field--changed" : "")} ref={rootRef}>
      {icon}
      {label && <span className="field__label">{label}</span>}
      <button
        ref={btnRef}
        type="button"
        className="field__btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        aria-label={(ariaLabel ?? label) && current ? `${ariaLabel ?? label} ${current.label}` : (ariaLabel ?? label)}
        onClick={() => {
          if (!open) focusSelected.current = true; // every way of opening puts focus in the list, so Escape and arrows work
          setOpen((o) => !o);
        }}
        onKeyDown={onButtonKey}
      >
        {current?.label ?? ""}
      </button>
      {open && (
        <ul ref={menuRef} className="field__menu" role="listbox" aria-label={ariaLabel ?? label} onKeyDown={onMenuKey}>
          {options.map((o) => (
            <li
              key={o.value}
              className="field__opt"
              role="option"
              tabIndex={-1}
              aria-selected={o.value === value}
              onClick={() => choose(o.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  choose(o.value);
                }
              }}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
      <svg className="field__chev" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}
