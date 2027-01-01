import { useCallback, useState } from "react";
import { Link, useParams } from "react-router";
import { LotsField } from "../../components/documents/LotsField";
import { isTracked, type LotEntry } from "../../components/documents/lots";
import { ConfirmDialog } from "../../components/ui/Dialog";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { quantityText, toCents } from "../../lib/decimal";
import { useI18n } from "../../lib/i18n";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { TRANSFERS, TRANSFERS_PATH, type TransferLine, type TransferRequest } from "./transfer";
import { TransferBadge } from "./TransferBadge";

export function TransferPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const { status, data, forbidden, missing, reload } = useRemote<TransferRequest | null>(useCallback(() => api.get<TransferRequest>(`${TRANSFERS_PATH}${id}/`), [id]), null, true);
  return (
    <PageShell session={session} active="transfers" title={data ? t("trq.title", { no: data.number }) : t("nav.transfers")} back={{ to: TRANSFERS, label: t("nav.transfers") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <TransferView session={session} doc={data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

function TransferView({ session, doc, reload }: { session: Session; doc: TransferRequest; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const [open, setOpen] = useState<"approve" | "reject" | "withdraw" | null>(null);
  /** The numbers that go, from whoever takes the goods off the shelf. */
  const [named, setNamed] = useState<Record<number, LotEntry[]>>({});
  const lotsOf = (l: TransferLine) => named[l.id] ?? l.lots;
  const short = doc.lines.some((l) => l.available !== null && toCents(l.quantity) > toCents(l.available));
  const act = (step: "approve" | "reject" | "withdraw") => async (reason?: string) => {
    await api.post(`${TRANSFERS_PATH}${doc.id}/${step}/`, step === "reject" ? { reason } : step === "approve" ? { lines: doc.lines.filter(isTracked).map((l) => ({ line: l.id, lots: lotsOf(l) })) } : {});
    toast(t("trq.toast." + step, { no: doc.number }));
    await reload();
  };
  const place = (p: TransferRequest["source_warehouse"]) => <><bdi>{p.name}</bdi> <span className="lines__code"><bdi>{p.branch_name}</bdi></span></>;
  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><TransferBadge status={doc.status} /></div>
        <div className="doc-head__actions">
          {doc.can_decide && <button type="button" className="btn btn--primary" onClick={() => setOpen("approve")}>{t("trq.approve")}</button>}
          {doc.can_decide && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("reject")}>{t("trq.reject")}</button>}
          {doc.can_withdraw && <button type="button" className="btn btn--outline" onClick={() => setOpen("withdraw")}>{t("trq.withdraw")}</button>}
        </div>
      </div>
      {doc.status === "pending" && !doc.can_decide && <p className="note">{doc.keeper_name ? t("trq.waitsFor", { name: "\u2068" + doc.keeper_name + "\u2069" }) : t("trq.waits")}</p>}
      {doc.can_decide && short && <p className="alert" role="status">{t("trq.short")}</p>}
      <div className="panel">
        <dl className="detail">
          <div><dt>{t("stx.source.TRANSFER")}</dt><dd>{place(doc.source_warehouse)}</dd></div>
          <div><dt>{t("stx.destination")}</dt><dd>{place(doc.destination_warehouse)}</dd></div>
          <div><dt>{t("trq.by")}</dt><dd><bdi>{doc.requested_by_name}</bdi></dd></div>
          <div><dt>{t("trq.at")}</dt><dd>{momentText(doc.created_at, lang)}</dd></div>
          {doc.decided_at && doc.status !== "withdrawn" && <div><dt>{t("trq.decidedBy")}</dt><dd><bdi>{doc.decided_by_name}</bdi></dd></div>}
          {doc.decided_at && <div><dt>{t("trq.decidedAt")}</dt><dd>{momentText(doc.decided_at, lang)}</dd></div>}
          {doc.transfer && <div><dt>{t("stx.t.TRANSFER")}</dt><dd>{can(session.user, "inventory.stock_transaction.view") ? <Link className="ref-link" to={"/inventory/transactions/" + doc.transfer}><span className="num">{doc.transfer_code}</span></Link> : <span className="num">{doc.transfer_code}</span>}</dd></div>}
        </dl>
        {doc.reason && <><h3 className="fld__label detail__notes">{t("trq.reason")}</h3><p className="doc-notes" dir="auto">{doc.reason}</p></>}
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <div className="lines lines--read">
          <table aria-label={t("doc.lines")}>
            <thead>
              <tr>
                <th scope="col">{t("sales.dlg.c.product")}</th>
                <th scope="col" className="num-col lines__qty">{t("trq.wanted")}</th>
                {doc.can_decide && <th scope="col" className="num-col lines__qty">{t("trq.available")}</th>}
              </tr>
            </thead>
            <tbody>
              {doc.lines.map((l) => (
                <tr key={l.id}>
                  <th scope="row"><bdi className="lines__name">{l.product_name}</bdi> <span className="lines__code num">{l.product_sku}</span>{!doc.can_decide && l.lots.length > 0 && <p className="fld__hint"><bdi>{l.lots.map((x) => x.number).join("، ")}</bdi></p>}</th>
                  <td data-label={t("trq.wanted")} className="num-col"><span><span className="num">{quantityText(l.quantity)}</span> <bdi className="lines__unit">{l.unit_name}</bdi></span>{doc.can_decide && isTracked(l) && <LotsField product={{ ...l, id: l.product, name: l.product_name }} move="TRANSFER" warehouse={doc.source_warehouse.id} needed={toCents(l.quantity)} lots={lotsOf(l)} onChange={(lots) => setNamed((now) => ({ ...now, [l.id]: lots }))} />}</td>
                  {doc.can_decide && <td data-label={t("trq.available")} className="num-col"><span className={"num" + (l.available !== null && toCents(l.quantity) > toCents(l.available) ? " warn-text" : "")}>{quantityText(l.available ?? "0")}</span></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {doc.notes && <><h3 className="fld__label detail__notes">{t("ui.notes")}</h3><p className="doc-notes" dir="auto">{doc.notes}</p></>}
      </div>
      {open && (
        <ConfirmDialog
          title={t(`trq.${open}.title`, { no: doc.number })}
          body={<p>{t(`trq.${open}.body`)}</p>}
          confirmLabel={t("trq." + open)}
          danger={open === "reject"}
          reasonLabel={open === "reject" ? t("trq.reason") : undefined}
          reasonRequired
          errorOf={(e) => errorText(t, e)}
          onConfirm={act(open)}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
