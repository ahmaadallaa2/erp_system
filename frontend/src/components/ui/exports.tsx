import { useCallback, useState, type ReactNode, type RefObject } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { readTable } from "../../lib/cells";
import { loadContext } from "../../lib/context";
import { dayText } from "../../lib/dates";
import { intText, moneyText } from "../../lib/format";
import { LangProvider, useI18n } from "../../lib/i18n";
import { MAX_ROWS } from "../../lib/paged";
import { errorText } from "../../lib/serverText";
import type { Cell, Sheet } from "../../lib/xlsx";
import { usePrint } from "../documents/usePrint";
import { serverDay } from "../../pages/dashboard/viewsApi";
import { DownloadIcon, PrinterIcon } from "../../pages/invoices/components/icons";
import "../../pages/invoices/components/print.css";
import type { Column } from "./DataTable";
import { useToast } from "./Toast";
import "./ui.css";
import { SheetLogo } from "./pictures";

/** The rows of a list or a report, for a file and for paper. */
export type Table = Pick<Sheet, "header" | "rows" | "strong" | "money">;

interface Props {
  title: string;
  /** What the figures are about, the period first: it is in the name of the file too. */
  about?: string[];
  /** Reads all rows, not only those on the page. */
  load: (what: "excel" | "print") => Promise<Table>;
  /** False for a page with a printed form of its own. */
  prints?: boolean;
}

/** Characters that Windows does not take in the name of a file. */
const fileName = (name: string): string => name.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
const companyName = async () => (await loadContext()).company?.name ?? "";

/** "Export to Excel" and "Print", for a whole list or a report. */
export function TableTools({ title, about = [], load, prints = true }: Props) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState<"excel" | "print" | null>(null);
  const [paper, setPaper] = useState<{ company: string; table: Table } | null>(null);
  const done = useCallback(() => setPaper(null), []);
  const name = [title, ...about.slice(0, 1)].join(" ");

  const run = async (what: "excel" | "print") => {
    if (busy) return;
    setBusy(what);
    try {
      const [table, company] = await Promise.all([load(what), companyName()]);
      if (what === "print") setPaper({ company, table });
      else {
        const { workbook } = await import("../../lib/xlsx");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([workbook({ ...table, name: title, title: about.length ? [title, company, ...about] : undefined, rtl: lang === "ar" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
        link.download = fileName(name) + ".xlsx";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        toast(t("export.done", { n: intText(table.rows.length) }));
      }
    } catch (e) {
      toast(e instanceof RangeError ? t("export.tooMany", { n: intText(MAX_ROWS) }) : errorText(t, e), "error");
    }
    setBusy(null);
  };
  const button = (what: "excel" | "print", icon: ReactNode, label: string) => (
    <button type="button" className="tool-btn" aria-disabled={busy !== null || undefined} aria-busy={busy === what || undefined} onClick={() => void run(what)}>
      {icon}
      {busy === what ? t("export.working") : label}
    </button>
  );
  return (
    <>
      {button("excel", <DownloadIcon />, t("export.excel"))}
      {prints && button("print", <PrinterIcon />, t("print.button"))}
      {paper && <Paper name={name} title={title} about={about.length ? about : [dayText(serverDay(), lang)]} {...paper} onDone={done} />}
    </>
  );
}

/** Excel and print for a report: the tables inside `of`, as they are on the page. */
export function ReportTools({ of, ...props }: Omit<Props, "load"> & { of: RefObject<HTMLElement | null> }) {
  const load = async (): Promise<Table> => {
    const parts = [...(of.current?.querySelectorAll("table") ?? [])].map((table) => ({ caption: table.getAttribute("aria-label") ?? "", ...readTable(table) }));
    if (parts.length === 1) return parts[0];
    // Tables with the same columns follow one another, each under its own name.
    const rows: Cell[][] = [];
    const strong = new Set<number>();
    const money = new Set(parts.flatMap((part) => [...(part.money ?? [])]));
    for (const part of parts) {
      strong.add(rows.length);
      rows.push([part.caption, ...Array<null>(part.header.length - 1).fill(null)]);
      part.strong?.forEach((i) => strong.add(rows.length + i));
      rows.push(...part.rows);
    }
    return { header: parts[0].header, rows, strong, money };
  };
  return <div className="report-tools"><TableTools {...props} load={load} /></div>;
}

const CHUNK = 400;

/**
 * Rows as a table of the page shows them, words and formats alike: `draw` draws a part of them outside the page, and it is
 * read back. So a list needs nothing of its own to be exported.
 */
export async function drawnTable<T>(rows: T[], draw: (part: T[]) => ReactNode): Promise<Table> {
  const host = document.createElement("div");
  const root = createRoot(host);
  const money = new Set<number>();
  const table: Table = { header: [], rows: [], money };
  for (let i = 0; i < Math.max(rows.length, 1); i += CHUNK) {
    flushSync(() => root.render(<LangProvider><MemoryRouter>{draw(rows.slice(i, i + CHUNK))}</MemoryRouter></LangProvider>));
    const part = readTable(host.querySelector("table")!);
    table.header = part.header;
    table.rows.push(...part.rows);
    part.money?.forEach((c) => money.add(c));
    await new Promise((next) => setTimeout(next)); // the page stays alive between two parts
  }
  root.unmount();
  return table;
}

/** The rows of a DataTable. */
export function tableOf<T>(all: Column<T>[], rows: T[]): Promise<Table> {
  const columns = all.filter((c) => c.out !== null);
  const cell = (c: Column<T>, row: T) => {
    const value = c.out ? c.out(row) : c.cell(row);
    return <td key={c.key} className={c.end || typeof value === "number" ? "num-col" : undefined}>{typeof value === "number" ? moneyText(value) : value}</td>;
  };
  return drawnTable(rows, (part) => (
    <table>
      <thead><tr>{columns.map((c) => <th key={c.key}>{c.header}</th>)}</tr></thead>
      <tbody>{part.map((row, r) => <tr key={r}>{columns.map((c) => cell(c, row))}</tr>)}</tbody>
    </table>
  ));
}

const WIDE = 7;

/** A list or a report on paper: the company, the title, and the table. */
function Paper({ name, title, about, company, table: { header, rows, strong, money }, onDone }: { name: string; title: string; about: string[]; company: string; table: Table; onDone: () => void }) {
  const { lang } = useI18n();
  usePrint(fileName(name), onDone);
  const text = (cell: Cell | undefined, c: number): ReactNode => {
    if (typeof cell === "number") return <span className="num" dir="ltr">{money?.has(c) ? moneyText(cell) : cell.toLocaleString("en-US")}</span>;
    if (cell && typeof cell === "object") return dayText(cell.day, lang);
    return cell && <bdi>{cell}</bdi>;
  };
  const side = (c: number) => (rows.some((row) => typeof row[c] === "number") ? "num-col" : undefined);
  return createPortal(
    <article className={"print-sheet report-sheet" + (header.length > WIDE ? " is-wide" : "")} data-testid="print-sheet">
      <header className="sheet-head">
        <div><SheetLogo /><h1><bdi>{company}</bdi></h1></div>
        <div className="sheet-head__no"><h2>{title}</h2>{about.map((line) => <p key={line}>{line}</p>)}</div>
      </header>
      <table>
        <thead><tr>{header.map((h, c) => <th key={c} scope="col" className={side(c)}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((row, r) => <tr key={r} className={strong?.has(r) ? "is-strong" : undefined}>{header.map((_, c) => <td key={c} className={side(c)}>{text(row[c], c)}</td>)}</tr>)}</tbody>
      </table>
    </article>,
    document.body
  );
}
