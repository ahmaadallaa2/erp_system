import { useI18n } from "../../../lib/i18n";

interface Props {
  /** "Showing 1–10 of 86 items": the page decides the noun. */
  info: string;
  current: number;
  pages: number;
  onGo: (page: number) => void;
}

/** Pagination under a list (Figma "Pagination"): a window of three pages, with the first and last page kept reachable. */
export function Pager({ info, current, pages, onGo }: Props) {
  const { t } = useI18n();
  const firstShown = Math.min(Math.max(current - 1, 1), Math.max(pages - 2, 1));
  const windowPages = Array.from({ length: Math.min(3, pages) }, (_, i) => firstShown + i);
  const last = windowPages[windowPages.length - 1];
  // "…" marks the pages left out.
  const numbers: (number | "gap-start" | "gap-end")[] = [
    ...(firstShown > 1 ? [1, ...(firstShown > 2 ? ["gap-start" as const] : [])] : []),
    ...windowPages,
    ...(last < pages ? [...(last < pages - 1 ? ["gap-end" as const] : []), pages] : []),
  ];
  const go = (n: number) => onGo(Math.min(Math.max(n, 1), pages));

  return (
    <div className="sales-pager">
      <p className="sales-pager__info">{info}</p>
      {/* One page: the count is enough, the buttons would all be dead. */}
      {pages > 1 && (
      <nav className="sales-pager__nav" aria-label={t("sales.pager")}>
        <button type="button" className="pg pg--text" disabled={current <= 1} onClick={() => go(current - 1)}>{t("sales.prev")}</button>
        {numbers.map((n) =>
          typeof n === "string" ? (
            <span key={n} className="pg pg--gap" aria-hidden="true">…</span>
          ) : (
            <button
              key={n}
              type="button"
              className="pg"
              aria-label={t("sales.page", { n })}
              aria-current={n === current ? "page" : undefined}
              onClick={() => go(n)}
            >
              <span className="num">{n}</span>
            </button>
          )
        )}
        <button type="button" className="pg pg--text" disabled={current >= pages} onClick={() => go(current + 1)}>{t("sales.next")}</button>
      </nav>
      )}
    </div>
  );
}

/** The slice of `list` on page `page`, plus the numbers the pager needs. */
export function paginate<T>(list: T[], page: number, size = 25) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  const current = Math.min(page, pages);
  const from = list.length ? (current - 1) * size + 1 : 0;
  const to = Math.min(current * size, list.length);
  return { pages, current, from, to, rows: list.slice((current - 1) * size, current * size) };
}
