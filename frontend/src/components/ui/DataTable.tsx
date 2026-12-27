import type { ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import type { LoadStatus } from "../../lib/useRemote";
import { StateCard } from "../../pages/invoices/components/InvoiceStates";
import { Pager, pageRange } from "../../pages/invoices/components/Pager";
import { ResultStatus } from "../../pages/invoices/components/ResultStatus";
import { AlertIcon, DocIcon, SearchIcon } from "../../pages/invoices/components/icons";
import { SortHeader, type SortState } from "../SortHeader";
import { TableTools, tableOf } from "./exports";
import "./ui.css";

export interface Column<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Width in px on a 1440 px screen; narrower screens shrink all columns alike. A column without one gets 260. */
  width?: number;
  /** An amount or a quantity: aligned to the end. */
  end?: boolean;
  /** The name the server sorts by; without one the header is plain text. */
  sort?: string;
  /** Free text: cut with "…" and laid out in its own direction. */
  text?: (row: T) => string;
  /** What a file says instead of the cell, when the cell shows more than one value: a text or an amount. Null leaves the column out. */
  out?: ((row: T) => string | number) | null;
  /** Too much for the page: only the file has it. */
  extra?: boolean;
}

interface Props<T> {
  label: string;
  columns: Column<T>[];
  /** Rows of the current page. */
  rows: T[];
  rowKey: (row: T) => string;
  /** Rows on all pages. */
  total: number;
  /** Reads the rows of all pages; with it the list can be exported to Excel. */
  every?: () => Promise<T[]>;
  page: number;
  onPage: (page: number) => void;
  status: LoadStatus;
  forbidden: boolean;
  updating?: boolean;
  retry: () => void;
  /** A search or a filter is on: an empty result then offers to clear it. */
  filtered: boolean;
  onClear: () => void;
  empty: { title: string; body: string; action?: ReactNode };
  sort?: SortState<string>;
  onSort?: (key: string) => void;
  /** Buttons at the end of each row. */
  actions?: (row: T) => ReactNode;
}

const SKELETON_ROWS = 8;
const FREE_WIDTH = 260;
const ACTIONS_WIDTH = 110;

/**
 * A list with its loading, empty, no-result, error and no-access states and its pager. The first column names the row.
 * On a phone each row becomes a card, with the column titles as labels.
 */
export function DataTable<T>(p: Props<T>) {
  const columns = p.columns.filter((c) => !c.extra);
  const { t } = useI18n();
  const { current, pages, from, to } = pageRange(p.total, p.page);
  const loading = p.status === "loading";

  if (p.status === "error")
    return (
      <div role="alert">
        <StateCard
          tone="danger"
          icon={<AlertIcon />}
          title={t(p.forbidden ? "access.noAccess.title" : "ui.err.title")}
          body={t(p.forbidden ? "access.noAccess.body" : "ui.err.body")}
          action={p.forbidden ? null : <button type="button" className="btn btn--primary" onClick={p.retry}>{t("sales.err.retry")}</button>}
        />
      </div>
    );

  if (!loading && p.total === 0)
    return p.filtered ? (
      <>
        <ResultStatus text={t("ui.none.title")} />
        <StateCard icon={<SearchIcon />} title={t("ui.none.title")} body={t("sales.none.body")} action={<button type="button" className="btn btn--outline" onClick={p.onClear}>{t("sales.none.clear")}</button>} />
      </>
    ) : (
      <StateCard icon={<DocIcon />} title={p.empty.title} body={p.empty.body} action={p.empty.action ?? null} />
    );

  const whole = columns.reduce((sum, c) => sum + (c.width ?? FREE_WIDTH), p.actions ? ACTIONS_WIDTH : 0);
  const share = (width: number) => `${(width / whole) * 100}%`;
  const showing = loading ? "" : t("ui.showing", { from, to, total: p.total });
  const cls = (c: Column<T>, i: number) => [i === 0 ? "cell-main" : "", c.end ? "num-col" : "", c.text ? "cell-bidi" : ""].filter(Boolean).join(" ") || undefined;

  return (
    <div className={"list-page" + (p.updating && !loading ? " is-loading" : "")}>
      <ResultStatus text={showing} />
      {p.every && !loading && <div className="list-tools"><TableTools title={p.label} load={async () => tableOf(p.columns, await p.every!())} /></div>}
      <div className="invoice-table data-table" aria-busy={loading || p.updating || undefined}>
        <table aria-label={p.label}>
          <colgroup>
            {columns.map((c) => <col key={c.key} style={{ inlineSize: share(c.width ?? FREE_WIDTH) }} />)}
            {p.actions && <col style={{ inlineSize: share(ACTIONS_WIDTH) }} />}
          </colgroup>
          <thead>
            <tr>
              {columns.map((c) =>
                c.sort && p.sort && p.onSort ? (
                  <SortHeader key={c.key} label={c.header} column={c.sort} sort={p.sort} onSort={p.onSort} className={c.end ? "num-col" : undefined} />
                ) : (
                  <th key={c.key} scope="col" className={c.end ? "num-col" : undefined}>{c.header}</th>
                )
              )}
              {p.actions && <th scope="col"><span className="sr-only">{t("sales.c.actions")}</span></th>}
            </tr>
          </thead>
          {loading ? (
            <tbody aria-hidden="true">
              {Array.from({ length: SKELETON_ROWS }, (_, r) => (
                <tr key={r}>
                  {columns.map((c, i) => <td key={c.key} className={c.end ? "num-col" : undefined}><span className="skel" style={{ inlineSize: i === 0 ? 150 : 80 }} /></td>)}
                  {p.actions && <td />}
                </tr>
              ))}
            </tbody>
          ) : (
            <tbody>
              {p.rows.map((row) => (
                <tr key={p.rowKey(row)}>
                  {columns.map((c, i) => {
                    const text = c.text?.(row);
                    const props = { className: cls(c, i), dir: text ? "auto" : undefined, title: text, "data-label": c.header };
                    return i === 0 ? <th key={c.key} scope="row" {...props}>{c.cell(row)}</th> : <td key={c.key} {...props}>{text ? <span className="cell-text">{c.cell(row)}</span> : c.cell(row)}</td>;
                  })}
                  {p.actions && <td className="cell-action">{p.actions(row)}</td>}
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      {loading ? <p className="sales-loading" role="status">{t("ui.loading")}</p> : <Pager info={showing} current={current} pages={pages} onGo={p.onPage} />}
    </div>
  );
}
