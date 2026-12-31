import { useCallback, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useParams, useSearchParams } from "react-router";
import { usePrint } from "../../components/documents/usePrint";
import { NoAccessPage } from "../../components/NoAccessPage";
import { orBlank } from "../../components/ui/badges";
import { DateRange, type Range } from "../../components/ui/DateRange";
import { ReportTools } from "../../components/ui/exports";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { loadContext } from "../../lib/context";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { queryString } from "../../lib/paged";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import "../invoices/components/print.css";
import { isoDateText } from "../invoices/lib/data";
import { SOURCES } from "../journal/entry";
import type { Partner } from "../partners/partner";
import type { Statement } from "./statement";
import { SheetLogo } from "../../components/ui/pictures";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

/** A signed amount as the API sends it, with the minus before the number in both directions. */
const Signed = ({ value }: { value: string }) => <span className="num" dir="ltr">{decimalText(value)}</span>;

/** What a customer owes or a supplier is owed, movement by movement. It prints on A4 to be sent. */
export function StatementPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { id = "" } = useParams();
  const [url, setUrl] = useSearchParams();
  const range: Range = { from: url.get("from") ?? "", to: url.get("to") ?? "" };
  const { from, to } = range;
  const [printing, setPrinting] = useState(false);
  const done = useCallback(() => setPrinting(false), []);
  const report = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const [partner, statement, context] = await Promise.all([
      api.get<Partner>(`/partners/partners/${id}/`),
      api.get<Statement>(`/partners/partners/${id}/statement/` + queryString({ date_from: from, date_to: to })),
      loadContext(),
    ]);
    return { partner, statement, company: context.company?.name ?? "" };
  }, [id, from, to]);
  const { status, data, forbidden, missing, reload } = useRemote<Awaited<ReturnType<typeof load>> | null>(load, null, true);
  if (!can(session.user, "partners.statement.view")) return <NoAccessPage session={session} active="partners" />;
  const cur = currencyLabel(t);
  const amount = (value: string) => (toCents(value) === 0n ? orBlank("") : <span className="num">{decimalText(value)}</span>);
  const owed = data && t(data.partner.partner_type === "customer" || data.statement.sales_only ? "st.closing.customer" : "st.closing.supplier");

  return (
    <PageShell session={session} active="partners" title={data ? t("st.of", { name: data.partner.name }) : t("st.title")} back={{ to: "/partners", label: t("nav.partners") }}>
      {status === "error" ? (
        <ErrorState forbidden={forbidden} missing={missing} retry={reload} />
      ) : !data ? (
        <LoadingCard />
      ) : (
        <>
          <div className="sales-filters">
            <DateRange value={range} onChange={(r) => setUrl(Object.fromEntries(Object.entries(r).filter(([, v]) => v)), { replace: true })} />
            <button type="button" className="btn btn--outline" onClick={() => setPrinting(true)}>{t("print.button")}</button>
            {data.statement.rows.length > 0 && <ReportTools title={`${t("st.title")} ${data.partner.name}`} about={from || to ? [`${from ? isoDateText(from, lang) : "…"} – ${to ? isoDateText(to, lang) : "…"}`] : [t("st.whole")]} of={report} prints={false} />}
          </div>
          {data.statement.sales_only && data.partner.partner_type !== "customer" && <p className="note note--in">{t("st.salesOnly")}</p>}
          {data.statement.branch_only && <p className="note note--in">{t("st.branchOnly")}</p>}
            <dl className="facts facts--page">
              <div><dt>{t("st.opening")}</dt><dd><Signed value={data.statement.opening} /> {cur}</dd></div>
              <div><dt>{t("acc.c.debit")}</dt><dd><span className="num">{decimalText(data.statement.debit)}</span> {cur}</dd></div>
              <div><dt>{t("acc.c.credit")}</dt><dd><span className="num">{decimalText(data.statement.credit)}</span> {cur}</dd></div>
              <div><dt>{owed}</dt><dd><Signed value={data.statement.closing} /> {cur}</dd></div>
            </dl>
          <div className="panel">
            {data.statement.rows.length === 0 ? (
              <p className="fld__hint">{t("st.empty")}</p>
            ) : (
              <div className="lines lines--read" ref={report}>
                <table aria-label={t("st.title")}>
                  <thead>
                    <tr>
                      <th scope="col" className="lines__price">{t("acc.c.date")}</th>
                      <th scope="col">{t("st.document")}</th>
                      <th scope="col" className="num-col lines__price">{t("acc.c.debit")} ({cur})</th>
                      <th scope="col" className="num-col lines__price">{t("acc.c.credit")} ({cur})</th>
                      <th scope="col" className="num-col lines__price">{t("st.balance")} ({cur})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.statement.rows.map((r) => {
                      const source = r.source && SOURCES[r.source.type];
                      const href = source && r.source && can(session.user, source.needs) ? source.path + r.source.id : can(session.user, "accounting.journal_entry.view") ? "/journal/" + r.entry : null;
                      return (
                        <tr key={r.entry + r.debit + r.balance}>
                          <td data-label={t("acc.c.date")}>{isoDateText(r.date, lang)}</td>
                          <th scope="row">{href ? <Link className="ref-link" to={href}><span className="num">{r.reference}</span></Link> : <span className="num">{r.reference}</span>} <span className="lines__code">{t("st.k." + (r.source?.type ?? "entry"))}</span></th>
                          <td data-label={t("acc.c.debit")} className="num-col">{amount(r.debit)}</td>
                          <td data-label={t("acc.c.credit")} className="num-col">{amount(r.credit)}</td>
                          <td data-label={t("st.balance")} className="num-col"><Signed value={r.balance} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <DocumentFoot on="partner" id={data.partner.id} canAdd={can(session.user, "partners.partner.create")} />
          {printing && <PrintStatement {...data} range={range} owed={owed ?? ""} onDone={done} />}
        </>
      )}
    </PageShell>
  );
}

function PrintStatement({ partner, statement, company, range, owed, onDone }: { partner: Partner; statement: Statement; company: string; range: Range; owed: string; onDone: () => void }) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  usePrint(`${t("st.title")} ${partner.name}`, onDone);
  const day = (d: string) => (d ? isoDateText(d, lang) : "…");
  return createPortal(
    <article className="print-sheet" data-testid="print-sheet">
      <header className="sheet-head">
        <div><SheetLogo /><h1><bdi>{company}</bdi></h1></div>
        <div className="sheet-head__no">
          <h2>{t("st.title")}</h2>
          {(range.from || range.to) && <p>{day(range.from)} – {day(range.to)}</p>}
        </div>
      </header>
      <section className="sheet-party">
        <h3>{t(partner.partner_type === "customer" ? "doc.customer" : "doc.supplier")}</h3>
        <p className="sheet-party__name"><bdi>{partner.name}</bdi></p>
        {partner.phone && <p>{t("ui.phone")}: <span className="num">{partner.phone}</span></p>}
        {partner.tax_number && <p>{t("partners.tax")}: <span className="num">{partner.tax_number}</span></p>}
      </section>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("acc.c.date")}</th>
            <th scope="col">{t("st.document")}</th>
            <th scope="col" className="sheet-num">{t("acc.c.debit")}</th>
            <th scope="col" className="sheet-num">{t("acc.c.credit")}</th>
            <th scope="col" className="sheet-num">{t("st.balance")}</th>
          </tr>
        </thead>
        <tbody>
          <tr><td colSpan={4}>{t("st.opening")}</td><td className="sheet-num"><Signed value={statement.opening} /></td></tr>
          {statement.rows.map((r) => (
            <tr key={r.entry + r.debit + r.balance}>
              <td>{isoDateText(r.date, lang)}</td>
              <td>{t("st.k." + (r.source?.type ?? "entry"))} <span className="num">{r.reference}</span></td>
              <td className="sheet-num"><span className="num">{decimalText(r.debit)}</span></td>
              <td className="sheet-num"><span className="num">{decimalText(r.credit)}</span></td>
              <td className="sheet-num"><Signed value={r.balance} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="sheet-foot">
        <div />
        <dl>
          <div><dt>{t("acc.c.debit")}</dt><dd><span className="num">{decimalText(statement.debit)}</span> {cur}</dd></div>
          <div><dt>{t("acc.c.credit")}</dt><dd><span className="num">{decimalText(statement.credit)}</span> {cur}</dd></div>
          <div className="sheet-total"><dt>{owed}</dt><dd><Signed value={statement.closing} /> {cur}</dd></div>
        </dl>
      </div>
    </article>,
    document.body
  );
}
