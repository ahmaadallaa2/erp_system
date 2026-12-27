import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePrint } from "../../components/documents/usePrint";
import { loadContext } from "../../lib/context";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { useRemote } from "../../lib/useRemote";
import { SheetLogo } from "../../components/ui/pictures";
import "../invoices/components/print.css";
import { monthText, PARTS, type Run, type RunLine } from "./payroll";

const loadCompany = async () => (await loadContext()).company?.name ?? "";

/** One payslip for each line, each on its own page. */
export function PayslipSheets({ month, branch, lines, onDone }: { month: string; branch: string; lines: RunLine[]; onDone: () => void }) {
  const { data: company, status } = useRemote<string>(loadCompany, "");
  return status === "loading" ? null : <Slips month={month} branch={branch} lines={lines} company={company} onDone={onDone} />;
}

function Slips({ month, branch, lines, company, onDone }: { month: string; branch: string; lines: RunLine[]; company: string; onDone: () => void }) {
  const { t, lang } = useI18n();
  usePrint(`${t("slip.title")} ${monthText(month, lang)}${lines.length === 1 ? " " + lines[0].employee_name : ""}`, onDone);
  const cur = currencyLabel(t);
  const row = (label: string, value: string, minus = false, note = "") =>
    toCents(value) > 0n && (
      <tr>
        <th scope="row">{label}{note && <span className="slip__note"> <bdi>{note}</bdi></span>}</th>
        <td className="num-col">{minus ? "" : <span className="num">{decimalText(value)}</span>}</td>
        <td className="num-col">{minus ? <span className="num">{decimalText(value)}</span> : ""}</td>
      </tr>
    );
  return createPortal(
    <article className="print-sheet slips" data-testid="print-sheet">
      {lines.map((l) => (
        <section key={l.id} className="slip">
          <header className="sheet-head">
            <div><SheetLogo /><h1><bdi>{company}</bdi></h1><p><bdi>{branch}</bdi></p></div>
            <div className="sheet-head__no"><h2>{t("slip.title")}</h2><p>{monthText(month, lang)}</p></div>
          </header>
          <section className="sheet-party"><h3>{t("adv.employee")}</h3><p className="sheet-party__name"><bdi>{l.employee_name}</bdi></p><p><span className="num">{l.employee_number}</span>{l.job_title && <> <bdi>{l.job_title}</bdi></>}</p></section>
          <table>
            <thead><tr><th scope="col">{t("slip.item")}</th><th scope="col" className="num-col">{t("slip.in")} ({cur})</th><th scope="col" className="num-col">{t("slip.out")} ({cur})</th></tr></thead>
            <tbody>
              {l.days === 30 ? PARTS.map((part) => <Fragmented key={part}>{row(t("sal." + part), l[part])}</Fragmented>) : row(t("slip.days", { n: l.days, salary: decimalText(l.salary) }), l.due)}
              {row(t("run.addition"), l.addition, false, l.addition_note)}
              {row(t("run.deduction"), l.deduction, true, l.deduction_note)}
              {row(t("run.advance"), l.advance, true)}
            </tbody>
            <tfoot><tr><th scope="row">{t("run.net")}</th><td className="num-col" colSpan={2}><b><span className="num">{decimalText(l.net)}</span> {cur}</b></td></tr></tfoot>
          </table>
          <footer className="slip__sign"><p>{t("slip.sign")}</p><p>{t("slip.date")}</p></footer>
        </section>
      ))}
    </article>,
    document.body
  );
}

const Fragmented = ({ children }: { children: ReactNode }) => <>{children}</>;

/** The whole payroll on one table, with a place for each signature. */
export function RunSheet({ run, onDone }: { run: Run; onDone: () => void }) {
  const { data: company, status } = useRemote<string>(loadCompany, "");
  return status === "loading" ? null : <WholeRun run={run} company={company} onDone={onDone} />;
}

function WholeRun({ run, company, onDone }: { run: Run; company: string; onDone: () => void }) {
  const { t, lang } = useI18n();
  usePrint(`${t("run.sheet")} ${monthText(run.month, lang)} ${run.branch_name}`, onDone);
  const fields = ["due", "addition", "deduction", "advance", "net"] as const;
  return createPortal(
    <article className="print-sheet run-sheet" data-testid="print-sheet">
      <header className="sheet-head">
        <div><SheetLogo /><h1><bdi>{company}</bdi></h1><p><bdi>{run.branch_name}</bdi></p></div>
        <div className="sheet-head__no"><h2>{t("run.sheet")}</h2><p>{monthText(run.month, lang)}</p><p className="num">{run.number}</p></div>
      </header>
      <table>
        <thead><tr><th scope="col">{t("adv.employee")}</th><th scope="col" className="num-col">{t("run.days")}</th>{fields.map((f) => <th key={f} scope="col" className="num-col">{t("run." + f)}</th>)}<th scope="col">{t("slip.sign")}</th></tr></thead>
        <tbody>{run.lines.map((l) => <tr key={l.id}><th scope="row"><bdi>{l.employee_name}</bdi></th><td className="num-col"><span className="num">{l.days}</span></td>{fields.map((f) => <td key={f} className="num-col"><span className="num">{decimalText(l[f])}</span></td>)}<td /></tr>)}</tbody>
        <tfoot><tr><th scope="row" colSpan={2}>{t("run.total")} ({currencyLabel(t)})</th>{fields.map((f) => <td key={f} className="num-col"><b className="num">{decimalText(run.totals[f])}</b></td>)}<td /></tr></tfoot>
      </table>
      <footer className="slip__sign">{["wrote", "approved", "paid"].map((who) => <p key={who}>{t("run.sign." + who)}</p>)}</footer>
    </article>,
    document.body
  );
}
