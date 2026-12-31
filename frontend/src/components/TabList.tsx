import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";
import { useSlidingMark } from "../lib/useSlidingMark";

export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
}

interface Props<T extends string> {
  /** Prefix for the element ids: `${id}-tab-<tab>` and `${id}-panel`. */
  id: string;
  label: string;
  tabs: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  inert?: boolean;
}

/** Id of the panel a TabList controls, for the element that holds the selected tab's content. */
export const tabPanelId = (id: string) => `${id}-panel`;

/**
 * Tabs that switch between views of the page (not filters): tablist pattern with one tab stop, arrow keys, Home and End.
 * Arrows follow the reading direction, so in Arabic the right arrow goes to the previous tab.
 */
export function TabList<T extends string>({ id, label, tabs, value, onChange, inert }: Props<T>) {
  const list = useRef<HTMLDivElement>(null);
  useSlidingMark(id, list, '[aria-selected="true"]', ["::after"], value);
  // The open tab may be off the screen of a phone.
  useEffect(() => {
    const tab = list.current?.querySelector('[aria-selected="true"]');
    if (list.current && list.current.scrollWidth > list.current.clientWidth) tab?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [value]);
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const rtl = document.documentElement.dir === "rtl";
    const step = e.key === "ArrowRight" ? (rtl ? -1 : 1) : e.key === "ArrowLeft" ? (rtl ? 1 : -1) : 0;
    let next = -1;
    if (step) next = (i + step + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].id);
    document.getElementById(`${id}-tab-${tabs[next].id}`)?.focus();
  };

  return (
    <div ref={list} className="sales-tabs__list" role="tablist" aria-label={label} inert={inert}>
      {tabs.map((tab, i) => {
        const selected = tab.id === value;
        return (
          <button
            key={tab.id}
            id={`${id}-tab-${tab.id}`}
            type="button"
            role="tab"
            className="sales-tab"
            aria-selected={selected}
            aria-controls={tabPanelId(id)}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
