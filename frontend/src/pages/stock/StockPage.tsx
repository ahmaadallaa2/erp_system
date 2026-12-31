import { useCallback, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { LinesTable } from "../../components/documents/LinesTable";
import { asWritten, inTypedOrder } from "../../components/documents/lines";
import { StatusBadge } from "../../components/documents/status";
import { ConfirmDialog } from "../../components/ui/Dialog";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { NoAccessPage } from "../../components/NoAccessPage";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { momentText } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import { refList, type Warehouse } from "../../lib/refData";
import { documentListHref } from "../../lib/routes";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { isoDateText } from "../invoices/lib/data";
import { STOCK_LIST, STOCK_PATH, type StockDocument } from "./stock";
import { DocumentFoot } from "../../components/documents/DocumentFoot";

interface Data {
  doc: StockDocument;
  warehouses: Map<string, Warehouse>;
}

/** One receipt, issue or transfer. */
export function StockPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id = "" } = useParams();
  const load = useCallback(async (): Promise<Data> => {
    const [doc, warehouses] = await Promise.all([api.get<StockDocument>(`${STOCK_PATH}${id}/`), refList("warehouses")]);
    return { doc, warehouses: new Map(warehouses.map((w) => [w.id, w])) };
  }, [id]);
  const { status, data, forbidden, missing, reload } = useRemote<Data | null>(load, null, true);
  if (!can(session.user, "inventory.stock_transaction.view")) return <NoAccessPage session={session} active="inventory" />;
  return (
    <PageShell session={session} active="inventory" title={data ? `${t("stx.t." + data.doc.transaction_type)} ${data.doc.code}` : t("inv.tab.moves")} back={{ to: STOCK_LIST, label: t("inv.tab.moves") }}>
      {status === "error" ? <ErrorState forbidden={forbidden} missing={missing} retry={reload} /> : data ? <StockView session={session} {...data} reload={reload} /> : <LoadingCard />}
    </PageShell>
  );
}

function StockView({ session, doc, warehouses, reload }: Data & { session: Session; reload: () => Promise<void> }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const location = useLocation();
  const may = (action: string) => can(session.user, "inventory.stock_transaction." + action);
  const draft = doc.status === "draft";
  const canPost = draft && may("post");
  const [open, setOpen] = useState<"post" | "delete" | "cancel" | null>(() => (canPost && (location.state as { post?: boolean } | null)?.post ? "post" : null));
  const path = `${STOCK_PATH}${doc.id}/`;
  const close = () => {
    setOpen(null);
    if (location.state) navigate(location.pathname, { replace: true, state: null });
  };
  const place = (id: string) => <bdi>{warehouses.get(id)?.name ?? t("stx.deletedWarehouse")}</bdi>;
  const receipt = doc.transaction_type === "IN";
  const href = documentListHref(doc.reference);

  return (
    <>
      <div className="doc-head">
        <div className="doc-head__badges"><StatusBadge voucher status={doc.status} /></div>
        <div className="doc-head__actions">
          {canPost && <button type="button" className="btn btn--primary" onClick={() => setOpen("post")}>{t("sales.post")}</button>}
          {draft && may("edit") && <Link className="btn btn--outline" to={`/inventory/transactions/${doc.id}/edit`}>{t("ui.edit")}</Link>}
          {draft && may("delete") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("delete")}>{t("ui.delete")}</button>}
          {doc.can_cancel && may("cancel") && <button type="button" className="btn btn--outline btn--outline-danger" onClick={() => setOpen("cancel")}>{t("stx.cancel")}</button>}
        </div>
      </div>
      {draft && !may("post") && <p className="note">{t("stx.awaitsPost")}</p>}
      {doc.reversed_by && <p className="note note--in">{t("stx.reversed")} <Link className="ref-link" to={"/inventory/transactions/" + doc.reversed_by}>{t("stx.reversal.view")}</Link></p>}
      {doc.reversal_of && <p className="note note--in">{t("stx.isReversal")} <Link className="ref-link" to={"/inventory/transactions/" + doc.reversal_of}>{t("stx.original.view")}</Link></p>}
      <div className="panel">
        <dl className="detail">
          <div><dt>{t("stx.source." + doc.transaction_type)}</dt><dd>{place(doc.source_warehouse)}</dd></div>
          {doc.destination_warehouse && <div><dt>{t("stx.destination")}</dt><dd>{place(doc.destination_warehouse)}</dd></div>}
          <div><dt>{t("sales.c.date")}</dt><dd>{isoDateText(doc.date, lang)}</dd></div>
          {doc.reference && <div><dt>{t("inv.c.ref")}</dt><dd>{href ? <Link className="ref-link" to={href}><span className="num">{doc.reference}</span></Link> : <bdi>{doc.reference}</bdi>}</dd></div>}
          {doc.reason && <div><dt>{t("stx.reason")}</dt><dd>{t("stx.r." + doc.reason)}</dd></div>}
          {doc.journal_entry && can(session.user, "accounting.journal_entry.view") && <div><dt>{t("je.entry")}</dt><dd><Link className="ref-link" to={"/journal/" + doc.journal_entry}>{t("sales.toast.entry")}</Link></dd></div>}
          {doc.posted_at && <div><dt>{t("doc.postedOn")}</dt><dd>{momentText(doc.posted_at, lang)}</dd></div>}
        </dl>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <LinesTable rows={inTypedOrder(doc.items).map((i) => ({ id: i.id, name: i.product_name, code: i.product_sku, ...asWritten(i), lots: i.lots, tracking: i.tracking, price: i.unit_cost, priceOf: i.unit ? i.unit_name : undefined }))} priceLabel={receipt ? t("stx.cost") : undefined} />
        {doc.notes && <><h3 className="fld__label detail__notes">{t("ui.notes")}</h3><p className="doc-notes" dir="auto">{doc.notes}</p></>}
      </div>
      <DocumentFoot on="stock_transaction" id={doc.id} canAdd={can(session.user, "inventory.stock_transaction.create")} />
      {open === "post" && (
        <ConfirmDialog
          title={t("stx.post.title", { no: doc.code })}
          body={<><p>{t("stx.post." + doc.transaction_type)}</p><p>{t("stx.post.final")}</p></>}
          confirmLabel={t("sales.post")}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async () => {
            await api.post(path + "post/");
            toast(t("stx.posted", { no: doc.code }));
            await reload();
          }}
          onClose={close}
        />
      )}
      {open === "cancel" && (
        <ConfirmDialog
          title={t("stx.cancel.title", { no: doc.code })}
          body={<p>{t("stx.cancel.body")}</p>}
          confirmLabel={t("stx.cancel")}
          danger
          reasonLabel={t("doc.cancel.reason")}
          errorOf={(e) => errorText(t, e)}
          onConfirm={async (reason) => {
            await api.post(path + "cancel/", { reason });
            toast(t("stx.cancelled", { no: doc.code }));
            await reload();
          }}
          onClose={close}
        />
      )}
      {open === "delete" && <DeleteDialog path={path} name={doc.code} body={t("doc.delete.body")} onDone={() => navigate(STOCK_LIST, { replace: true })} onClose={close} />}
    </>
  );
}
