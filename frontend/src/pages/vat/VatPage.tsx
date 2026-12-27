import { useCallback, useRef, useState } from "react";
import { DateRange, type Range } from "../../components/ui/DateRange";
import { ReportTools } from "../../components/ui/exports";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { queryString } from "../../lib/paged";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { useVat, type TaxCategory } from "../../lib/vat";
import { isoDateText } from "../invoices/lib/data";
import { serverDay } from "../dashboard/viewsApi";

interface Amounts {
  taxable: string;
  tax: string;
}
interface Report {
  sales: (Amounts & { category: TaxCategory })[];
  sales_returns: (Amounts & { category: TaxCategory })[];
  purchase_returns: (Amounts & { category: TaxCategory })[];
  purchases: (Amounts & { category: TaxCategory })[];
  expenses: Amounts;
  output_tax: string;
  input_tax: string;
  /** To pay; negative when the company gets VAT back. */
  net_tax: string;
  ledger_net_tax: string;
  matches_ledger: boolean;
}

const iso = (year: number, month: number, day: number) => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);

/** The last whole quarter before the day: the one a return is usually written for. */
function lastQuarter(day: string): Range {
  const year = Number(day.slice(0, 4));
  const first = Math.floor((Number(day.slice(5, 7)) - 1) / 3) * 3 - 3;
  return { from: iso(year, first, 1), to: iso(year, first + 3, 0) };
}

/** The figures of the VAT return. */
export function VatPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const report = useRef<HTMLDivElement>(null);
  const vat = useVat();
  const [range, setRange] = useState(() => lastQuarter(serverDay()));
  const { from, to } = range;
  const load = useCallback(async () => (from && to ? api.get<Report>("/accounting/reports/vat/" + queryString({ start_date: from, end_date: to })) : null), [from, to]);
  const { status, data, forbidden, reload } = useRemote<Report | null>(load, null, true);
  const cur = currencyLabel(t);
  const amount = (value: string) => <span className="num" dir="ltr">{decimalText(value)}</span>;
  const back = data !== null && toCents(data.net_tax) < 0n;

  const rows = (title: string, key: string, list: (Amounts & { label: string })[], total: string) => (
    <div className="panel" key={key}>
      <h2 className="panel__title">{title}</h2>
      <div className="lines lines--read">
        <table aria-label={title}>
          <thead>
            <tr>
              <th scope="col">{t("vat.category")}</th>
              <th scope="col" className="num-col lines__total">{t("vat.taxable")} ({cur})</th>
              <th scope="col" className="num-col lines__total">{t("vat.tax")} ({cur})</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td data-label={t("vat.taxable")} className="num-col">{amount(r.taxable)}</td>
                <td data-label={t("vat.tax")} className="num-col">{amount(r.tax)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={2}>{t("vat.tax")}</th>
              <td data-label={t("vat.tax")} className="num-col">{amount(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
  /** Returns are taken off; a category without any is left out. */
  const less = (list: Report["sales"]) => list.filter((r) => toCents(r.taxable) !== 0n).map((r) => ({ taxable: "-" + r.taxable, tax: "-" + r.tax, label: t("ret.returned") + ": " + t("vat.c." + r.category) }));
  const named = (list: Report["sales"]) => list.map((r) => ({ ...r, label: t("vat.c." + r.category) }));

  return (
    <PageShell session={session} active="vat" title={t("nav.vat")}>
      <p className="sales-intro__sub">{t("vat.report.sub")}</p>
      {!vat.registered && <p className="note">{t("vat.off.company")}</p>}
      <div className="sales-filters">
        <DateRange value={range} onChange={setRange} />
        {data && from && to && status !== "error" && <ReportTools title={t("nav.vat")} about={[t("own.span", { from: isoDateText(from, lang), to: isoDateText(to, lang) }), `${t(back ? "vat.back" : "vat.toPay")} ${decimalText(data.net_tax.replace("-", ""))} ${cur}`]} of={report} />}
      </div>
      {status === "error" ? (
        <ErrorState forbidden={forbidden} retry={reload} />
      ) : !from || !to ? (
        <p className="note">{t("vat.period")}</p>
      ) : !data ? (
        <LoadingCard />
      ) : (
        <>
          <div className="panel">
            <p className="fld__hint">{t(back ? "vat.back" : "vat.toPay")}</p>
            <p className="big-amount"><span className="num">{decimalText(data.net_tax.replace("-", ""))}</span> {cur}</p>
            <dl className="detail">
              <div><dt>{t("vat.output")}</dt><dd>{amount(data.output_tax)} {cur}</dd></div>
              <div><dt>{t("vat.input")}</dt><dd>{amount(data.input_tax)} {cur}</dd></div>
              <div><dt>{t("vat.ledger")}</dt><dd>{amount(data.ledger_net_tax)} {cur}</dd></div>
            </dl>
            {!data.matches_ledger && <p className="alert" role="status">{t("vat.mismatch")}</p>}
          </div>
          <div ref={report}>
          {rows(t("nav.sales"), "sales", [...named(data.sales), ...less(data.sales_returns)], data.output_tax)}
          {rows(t("vat.purchases"), "purchases", [...named(data.purchases), ...less(data.purchase_returns), { ...data.expenses, label: t("vat.expenses") }], data.input_tax)}
          </div>
        </>
      )}
    </PageShell>
  );
}
