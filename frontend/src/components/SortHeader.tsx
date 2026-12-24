import { useI18n } from "../lib/i18n";

export type SortDir = "asc" | "desc";
export interface SortState<K extends string> {
  key: K;
  dir: SortDir;
}

/** The next state after a click on column `key`: the same column flips, a new one starts in its own natural order. */
export function nextSort<K extends string>(current: SortState<K>, key: K, firstDir: SortDir = "asc"): SortState<K> {
  if (current.key === key) return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  return { key, dir: firstDir };
}

/** Sorts a copy of `rows` by the value `get` returns for the sort key. Text compares in the page language. */
export function sortRows<T, K extends string>(rows: readonly T[], sort: SortState<K>, get: (row: T, key: K) => string | number, lang: string): T[] {
  const collator = new Intl.Collator(lang, { numeric: true, sensitivity: "base" });
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = get(a, sort.key);
    const y = get(b, sort.key);
    const c = typeof x === "number" && typeof y === "number" ? x - y : collator.compare(String(x), String(y));
    return c * sign;
  });
}

interface Props<K extends string> {
  label: string;
  column: K;
  sort: SortState<K>;
  onSort: (key: K) => void;
  className?: string;
}

/**
 * A sortable column header: a button inside the <th>, with aria-sort on the <th> so screen readers say the order.
 * The arrow is decoration; the state is in aria-sort.
 */
export function SortHeader<K extends string>({ label, column, sort, onSort, className }: Props<K>) {
  const { t } = useI18n();
  const active = sort.key === column;
  return (
    <th scope="col" className={className} aria-sort={active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
      <button type="button" className="th-sort" onClick={() => onSort(column)} title={t("sort.by", { col: label })}>
        <span>{label}</span>
        <svg className={"th-sort__icon" + (active ? " is-active" : "")} width="10" height="12" viewBox="0 0 10 12" aria-hidden="true">
          <path d="M5 1 9 5H1z" opacity={active && sort.dir === "desc" ? 0.3 : 1} />
          <path d="M5 11 1 7h8z" opacity={active && sort.dir === "asc" ? 0.3 : 1} />
        </svg>
      </button>
    </th>
  );
}
