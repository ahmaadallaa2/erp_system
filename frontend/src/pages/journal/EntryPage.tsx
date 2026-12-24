import { useCallback } from "react";
import { Link, useParams } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { orBlank } from "../../components/ui/badges";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Branch } from "../../lib/refData";
import { documentListHref } from "../../lib/routes";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { SOURCES, type Entry } from "./entry";

/** One journal entry with its lines, and a link to the document it came from. */
export function EntryPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { id = "" } = useParams();
  const load = useCallback(async () => {
    const [entry, branches] = await Promise.all([api.get<Entry>(`/accounting/journal-entries/${id}/`), refList("branches")]);
    return { entry, branches };
  }, [id]);
  const { status, data, forbidden, missing, reload } = useRemote<{ entry: Entry; branches: Branch[] } | null>(load, null, true);
  const cur = currencyLabel(t);

  const body = () => {
    if (status === "error") return <ErrorState forbidden={forbidden} missing={missing} retry={reload} />;
    if (!data) return <LoadingCard />;
    const { entry, branches } = data;
    const source = entry.source && SOURCES[entry.source.type];
    // The document itself when the entry names it, else the list searched for the reference (a reversal).
    const href = source && entry.source ? (can(session.user, source.needs) ? source.path + entry.source.id : null) : documentListHref(entry.reference);
    const amount = (value: string) => (toCents(value) === 0n ? orBlank("") : <span className="num">{decimalText(value)}</span>);
    return (
      <>
        <div className="doc-head"><div className="doc-head__badges"><StatusBadge voucher status={entry.status} /></div></div>
        <div className="panel">
          <dl className="detail">
            <div><dt>{t("acc.c.date")}</dt><dd>{isoDateText(entry.date, lang)}</dd></div>
            <div><dt>{t("je.journal")}</dt><dd>{t("je.type." + entry.journal.type)}</dd></div>
            <div><dt>{t("acc.c.ref")}</dt><dd>{href ? <Link className="ref-link" to={href}><span className="num">{entry.reference || t("je.source")}</span></Link> : orBlank(entry.reference && <bdi>{entry.reference}</bdi>)}</dd></div>
            <div><dt>{t("ui.branch")}</dt><dd>{entry.branch ? <bdi>{branches.find((b) => b.id === entry.branch)?.name ?? ""}</bdi> : t("je.company")}</dd></div>
          </dl>
          {entry.description && <><h2 className="fld__label detail__notes">{t("ui.description")}</h2><p className="doc-notes" dir="auto">{entry.description}</p></>}
        </div>
        <div className="panel">
          <h2 className="panel__title">{t("doc.lines")}</h2>
          <div className="lines lines--read lines--entry">
            <table aria-label={t("doc.lines")}>
              <thead>
                <tr>
                  <th scope="col">{t("acc.c.account")}</th>
                  <th scope="col">{t("acc.c.partner")}</th>
                  <th scope="col" className="num-col lines__price">{t("acc.c.debit")} ({cur})</th>
                  <th scope="col" className="num-col lines__price">{t("acc.c.credit")} ({cur})</th>
                </tr>
              </thead>
              <tbody>
                {entry.items.map((i) => (
                  <tr key={i.id}>
                    <th scope="row"><span className="num lines__code">{i.account_code}</span> <bdi className="lines__name">{i.account_name}</bdi></th>
                    <td data-label={t("acc.c.partner")}>{orBlank(i.partner_name && <bdi>{i.partner_name}</bdi>)}</td>
                    <td data-label={t("acc.c.debit")} className="num-col">{amount(i.debit)}</td>
                    <td data-label={t("acc.c.credit")} className="num-col">{amount(i.credit)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row" colSpan={2}>{t("acc.total")}</th>
                  <td data-label={t("acc.c.debit")} className="num-col"><span className="num">{decimalText(entry.total_debit)}</span></td>
                  <td data-label={t("acc.c.credit")} className="num-col"><span className="num">{decimalText(entry.total_credit)}</span></td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </>
    );
  };

  return (
    <PageShell session={session} active="journal" title={data ? t("je.title", { no: data.entry.entry_number }) : t("nav.journal")} back={{ to: "/journal", label: t("nav.journal") }}>
      {body()}
    </PageShell>
  );
}
