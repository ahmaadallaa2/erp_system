import { useCallback } from "react";
import { Link, useParams } from "react-router";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { decimalText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { OwnDocument } from "./OwnDocument";
import { ProfitSplit } from "./ProfitSplit";
import { at, newMove, PROFITS, type Distribution } from "./owner";
import "../../components/ui/stage.css";
import "./owners.css";

export function ProfitPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { id = "" } = useParams();
  const { status, data: doc, forbidden, missing, reload } = useRemote<Distribution | null>(useCallback(() => api.get<Distribution>(at(PROFITS, id)), [id]), null, true);
  const cur = currencyLabel(t);
  const amount = (value: string) => <><span className="num">{decimalText(value)}</span> {cur}</>;
  const period = doc && t("own.span", { from: isoDateText(doc.period_start, lang), to: isoDateText(doc.period_end, lang) });
  const pays = doc?.status === "approved" && can(session.user, "owners.movement.create");
  return (
    <PageShell session={session} active="profitSplit" title={doc ? t("own.profit.title", { no: doc.number }) : t("nav.owners.profits")} back={{ to: PROFITS, label: t("nav.owners.profits") }}>
      {status === "error" ? (
        <ErrorState forbidden={forbidden} missing={missing} retry={reload} />
      ) : !doc ? (
        <LoadingCard />
      ) : (
        <OwnDocument
          session={session} list={PROFITS} kind="distribution" doc={doc} reload={reload}
          facts={
            <dl className="facts facts--dialog">
              <div><dt>{t("own.period")}</dt><dd>{period}</dd></div>
              <div><dt>{t("own.amount")}</dt><dd>{amount(doc.amount)}</dd></div>
              {doc.lines.map((l) => <div key={l.owner}><dt><bdi>{l.owner_name}</bdi></dt><dd>{amount(l.amount)}</dd></div>)}
            </dl>
          }
        >
          <div className="panel">
            <p className="big-amount">{amount(doc.amount)}</p>
            <dl className="detail">
              <div><dt>{t("own.period")}</dt><dd>{period}</dd></div>
              <div><dt>{t("own.netProfit")}</dt><dd>{amount(doc.net_profit)}</dd></div>
              <div><dt>{t("own.day")}</dt><dd>{isoDateText(doc.date, lang)}</dd></div>
              <div><dt>{t("own.sharesUsed")}</dt><dd>{t("own.shares.since", { date: isoDateText(doc.shares_from, lang) })}</dd></div>
              {doc.created_by_name && <div><dt>{t("ord.by")}</dt><dd><bdi>{doc.created_by_name}</bdi></dd></div>}
              {doc.approved_at && <div><dt>{t("own.approvedOn")}</dt><dd>{momentText(doc.approved_at, lang)}{doc.approved_by_name && <> (<bdi>{doc.approved_by_name}</bdi>)</>}</dd></div>}
              {doc.journal_entry && can(session.user, "accounting.journal_entry.view") && <div><dt>{t("je.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + doc.journal_entry}>{t("sales.toast.entry")}</Link></dd></div>}
            </dl>
            {doc.notes && <><h2 className="fld__label detail__notes">{t("ui.notes")}</h2><p className="doc-notes" dir="auto">{doc.notes}</p></>}
          </div>
          <div className="panel">
            <h2 className="panel__title">{t("own.parts")}</h2>
            {pays && <p className="panel__sub">{t("own.parts.pay")}</p>}
            <ProfitSplit lines={doc.lines} action={(part) => pays && toCents(part.amount) > 0n && <Link className="btn btn--outline btn--small" to={newMove(part.owner, "withdrawal", part.amount)} aria-label={t("own.pay.to", { name: part.owner_name })}>{t("own.pay")}</Link>} />
          </div>
        </OwnDocument>
      )}
    </PageShell>
  );
}
