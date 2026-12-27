import { useCallback } from "react";
import { Link, useParams } from "react-router";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { OwnDocument } from "./OwnDocument";
import { at, MOVES, OWNERS, type Movement } from "./owner";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

export function MovePage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const { id = "" } = useParams();
  const { status, data: doc, forbidden, missing, reload } = useRemote<Movement | null>(useCallback(() => api.get<Movement>(at(MOVES, id)), [id]), null, true);
  const amount = doc && <><span className="num">{decimalText(doc.amount)}</span> {currencyLabel(t)}</>;
  const person = (name: string | null, when?: string | null) => <>{when && momentText(when, lang)}{name && <> (<bdi>{name}</bdi>)</>}</>;
  return (
    <PageShell session={session} active="ownerMoves" title={doc ? t("own.move.title", { no: doc.number }) : t("nav.owners.moves")} back={{ to: MOVES, label: t("nav.owners.moves") }}>
      {status === "error" ? (
        <ErrorState forbidden={forbidden} missing={missing} retry={reload} />
      ) : !doc ? (
        <LoadingCard />
      ) : (
        <OwnDocument
          session={session} list={MOVES} kind="movement" doc={doc} reload={reload}
          facts={
            <dl className="facts facts--dialog">
              <div><dt>{t("own.owner")}</dt><dd><bdi>{doc.owner_name}</bdi></dd></div>
              <div><dt>{t("own.kind")}</dt><dd>{t("own.k." + doc.kind)}</dd></div>
              <div><dt>{t("pay.amount")}</dt><dd>{amount}</dd></div>
            </dl>
          }
        >
          <div className="panel">
            <p className="big-amount">{amount}</p>
            <dl className="detail">
              <div><dt>{t("own.kind")}</dt><dd>{t("own.k." + doc.kind)}</dd></div>
              <div><dt>{t("own.owner")}</dt><dd><Link className="ref-link" to={`${OWNERS}/${doc.owner}`}><bdi>{doc.owner_name}</bdi></Link></dd></div>
              <div><dt>{t(doc.kind === "capital_in" || doc.kind === "deposit" ? "own.move.into" : "own.move.from")}</dt><dd><bdi>{doc.account_name}</bdi></dd></div>
              <div><dt>{t("sales.c.date")}</dt><dd>{isoDateText(doc.date, lang)}</dd></div>
              {doc.created_by_name && <div><dt>{t("ord.by")}</dt><dd><bdi>{doc.created_by_name}</bdi></dd></div>}
              {doc.posted_at && <div><dt>{t("own.approvedOn")}</dt><dd>{person(doc.posted_by_name, doc.posted_at)}</dd></div>}
              {doc.journal_entry && can(session.user, "accounting.journal_entry.view") && <div><dt>{t("je.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + doc.journal_entry}>{t("sales.toast.entry")}</Link></dd></div>}
            </dl>
            {doc.notes && <><h2 className="fld__label detail__notes">{t("ui.notes")}</h2><p className="doc-notes" dir="auto">{doc.notes}</p></>}
          </div>
          <DocumentFoot on="owner_movement" id={doc.id} canAdd={can(session.user, "owners.movement.create")} />
        </OwnDocument>
      )}
    </PageShell>
  );
}
