import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { ProductPicker } from "../../components/documents/pickers";
import { LotsField } from "../../components/documents/LotsField";
import { isTracked, type LotEntry, type Tracked } from "../../components/documents/lots";
import { Select } from "../../components/Select";
import { nextSort } from "../../components/SortHeader";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { Actions, Modal, Submit } from "../../components/ui/Dialog";
import { Field, FormAlert, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { SearchBox } from "../../components/ui/SearchBox";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { quantityText, toCents } from "../../lib/decimal";
import { useFilter, useSort } from "../../lib/filters";
import { useI18n } from "../../lib/i18n";
import { queryString } from "../../lib/paged";
import { refList, type Warehouse } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { isoDateText } from "../invoices/lib/data";

const PATH = "/inventory/lots/";
const STATES = ["in_stock", "expiring", "expired", "gone"] as const;

interface Lot {
  id: string;
  product: string;
  product_name: string;
  product_sku: string;
  unit_name: string;
  number: string;
  is_serial: boolean;
  made_on: string | null;
  expires_on: string | null;
  /** In the warehouses this user sees. */
  quantity: string;
  places: { warehouse: string; warehouse_name: string; quantity: string }[];
}
interface Step {
  date: string;
  kind: "IN" | "OUT" | "TRANSFER";
  quantity: string;
  warehouse_name: string;
  destination_name: string | null;
  source: { type: "sales_invoice" | "purchase_invoice" | "return" | "stock_transaction"; id: string; number: string; partner_name: string | null };
}
const HREF = { sales_invoice: "/sales/", purchase_invoice: "/purchases/", return: "/returns/", stock_transaction: "/inventory/transactions/" } as const;

/** Serial numbers and batches: where each is, when it expires, and every document that moved it. */
export function SerialsPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const list = useListState();
  const [state, setState] = useFilter<"" | (typeof STATES)[number]>("state", "", STATES);
  const [warehouse, setWarehouse] = useFilter("warehouse");
  const [sort, setSort] = useSort("number");
  const { data: warehouses } = useRemote<Warehouse[]>(useCallback(() => refList("warehouses"), []), []);
  const data = usePagedList<Lot>(PATH, useMemo(() => ({ state: state || undefined, warehouse: warehouse || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [state, warehouse, sort]), list);
  const [open, setOpen] = useState<Lot | null>(null);
  const [naming, setNaming] = useState(false);
  const edits = can(session.user, "inventory.stock_balance.edit");
  const today = serverDay();
  const columns: Column<Lot>[] = [
    { key: "number", header: t("lot.number"), width: 190, sort: "number", cell: (l) => <button type="button" className="row-link" onClick={() => setOpen(l)}><span className="num" dir="ltr">{l.number}</span></button> },
    { key: "product", header: t("sales.dlg.c.product"), sort: "product", text: (l) => l.product_name, cell: (l) => l.product_name },
    { key: "code", header: t("ui.code"), extra: true, cell: (l) => l.product_sku },
    { key: "kind", header: t("inv.c.type"), width: 120, cell: (l) => t(l.is_serial ? "lot.serial" : "lot.batch") },
    { key: "place", header: t("inv.c.branch"), width: 190, cell: (l) => orBlank(l.places.map((p) => p.warehouse_name).join(t("ui.comma"))) },
    { key: "quantity", header: t("inv.c.qty"), width: 130, end: true, sort: "quantity", out: (l) => quantityText(l.quantity), cell: (l) => <span><span className="num">{quantityText(l.quantity)}</span> <bdi>{l.unit_name}</bdi></span> },
    { key: "made", header: t("lot.made"), extra: true, cell: (l) => (l.made_on ? isoDateText(l.made_on, lang) : "") },
    { key: "expires", header: t("lot.expires"), width: 160, sort: "expires_on", cell: (l) => orBlank(l.expires_on && <span className={"cell-date" + (toCents(l.quantity) && l.expires_on < today ? " warn-text" : "")}>{isoDateText(l.expires_on, lang)}</span>) },
  ];
  return (
    <PageShell session={session} active="serials" title={t("lot.page")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("lot.sub")}</p>
        {edits && <button type="button" className="btn btn--outline" onClick={() => setNaming(true)}>{t("lot.nameStock")}</button>}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("lot.search")} />
        <Select value={state} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, ...STATES.map((s) => ({ value: s, label: t("lot.s." + s) }))]} onChange={(s) => setState(s as typeof state)} />
        {warehouses.length > 1 && <Select value={warehouse} label={t("inv.branch")} options={[{ value: "", label: t("sales.all") }, ...warehouses.map((w) => ({ value: w.id, label: w.name }))]} onChange={setWarehouse} />}
      </div>
      <DataTable {...data} label={t("lot.page")} columns={columns} rowKey={(l) => l.id} page={list.page} onPage={list.setPage} retry={data.reload} filtered={list.query !== "" || state !== "" || warehouse !== ""} onClear={() => { list.setQuery(""); setState(""); setWarehouse(""); }} sort={sort} onSort={(key) => setSort((s) => nextSort(s, key, key === "quantity" ? "desc" : "asc"))} empty={{ title: t("lot.empty.title"), body: t("lot.empty.body") }} />
      {open && <LotDialog session={session} lot={open} edits={edits && !open.is_serial} onSaved={() => void data.reload()} onClose={() => setOpen(null)} />}
      {naming && <NameStockDialog session={session} warehouses={warehouses} onSaved={() => void data.reload()} onClose={() => setNaming(false)} />}
    </PageShell>
  );
}

function LotDialog({ session, lot, edits, onSaved, onClose }: { session: Session; lot: Lot; edits: boolean; onSaved: () => void; onClose: () => void }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const { data, status, forbidden, reload } = useRemote<(Lot & { history: Step[]; history_cut: boolean }) | null>(useCallback(() => api.get(`${PATH}${lot.id}/`), [lot.id]), null);
  const [dating, setDating] = useState(false);
  const opens = { sales_invoice: "sales.invoice.view", purchase_invoice: "purchases.invoice.view", stock_transaction: "inventory.stock_transaction.view", return: "" } as const;
  const form = useForm({ made_on: lot.made_on ?? "", expires_on: lot.expires_on ?? "" }, (v): Errors => (v.made_on && v.expires_on && v.expires_on < v.made_on ? { expires_on: t("lot.order") } : {}));
  if (dating)
    return (
      <RecordDialog title={t("lot.dates")} form={form} size="sm" onSave={async (v) => { await api.patch(`${PATH}${lot.id}/`, { made_on: v.made_on || null, expires_on: v.expires_on || null }); toast(t("ui.saved", { name: lot.number })); onSaved(); }} onClose={onClose}>
        <TextField wide type="date" label={t("lot.made")} value={form.values.made_on} error={form.errors.made_on} onChange={(made_on) => form.set({ made_on })} />
        <TextField wide type="date" label={t("lot.expires")} value={form.values.expires_on} error={form.errors.expires_on} onChange={(expires_on) => form.set({ expires_on })} />
      </RecordDialog>
    );
  return (
    <Modal title={lot.number} onClose={onClose} size="lg">
      <div className="modal__body">
        {status === "loading" ? <LoadingCard /> : status === "error" || !data ? <ErrorState forbidden={forbidden} retry={reload} /> : (
          <>
            <dl className="facts">
              <div><dt>{t("sales.dlg.c.product")}</dt><dd><bdi>{data.product_name}</bdi></dd></div>
              <div><dt>{t("lot.where")}</dt><dd>{data.places.length ? data.places.map((p) => <span key={p.warehouse} className="lots-place"><bdi>{p.warehouse_name}</bdi>{!data.is_serial && <> <span className="num">{quantityText(p.quantity)}</span></>}</span>) : t("lot.s.gone")}</dd></div>
              {data.made_on && <div><dt>{t("lot.made")}</dt><dd>{isoDateText(data.made_on, lang)}</dd></div>}
              {data.expires_on && <div><dt>{t("lot.expires")}</dt><dd>{isoDateText(data.expires_on, lang)}</dd></div>}
            </dl>
            <h3 className="panel__title">{t("lot.history")}</h3>
            {data.history_cut && <p className="fld__hint">{t("lot.history.cut", { n: data.history.length })}</p>}
            {data.history.length === 0 ? <p className="fld__hint">{t("lot.history.none")}</p> : (
              <div className="lines lines--read">
                <table aria-label={t("lot.history")}>
                  <thead><tr><th scope="col">{t("st.document")}</th><th scope="col" className="lines__price">{t("sales.c.date")}</th><th scope="col">{t("inv.c.branch")}</th><th scope="col">{t("lot.partner")}</th>{!data.is_serial && <th scope="col" className="num-col lines__qty">{t("sales.dlg.c.qty")}</th>}</tr></thead>
                  <tbody>
                    {data.history.map((s, i) => {
                      const need = opens[s.source.type];
                      const label = <>{t("lot.k." + s.kind)} <span className="num">{s.source.number}</span></>;
                      return (
                        <tr key={i}>
                          <th scope="row">{!need || can(session.user, need) ? <Link className="ref-link" to={HREF[s.source.type] + s.source.id}>{label}</Link> : label}</th>
                          <td data-label={t("sales.c.date")}>{isoDateText(s.date, lang)}</td>
                          <td data-label={t("inv.c.branch")}><bdi>{s.warehouse_name}</bdi>{s.destination_name && <> {lang === "ar" ? "←" : "→"} <bdi>{s.destination_name}</bdi></>}</td>
                          <td data-label={t("lot.partner")}>{orBlank(s.source.partner_name && <bdi>{s.source.partner_name}</bdi>)}</td>
                          {!data.is_serial && <td data-label={t("sales.dlg.c.qty")} className="num-col"><span className="num">{quantityText(s.quantity)}</span></td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
      <Actions primary={<button type="button" className="btn btn--outline" onClick={onClose}>{t("ui.close")}</button>} secondary={edits && <button type="button" className="btn btn--outline" onClick={() => setDating(true)}>{t("lot.dates")}</button>} />
    </Modal>
  );
}

/** Goods that were in stock before the product was tracked get their numbers here. Nothing moves. */
function NameStockDialog({ session, warehouses, onSaved, onClose }: { session: Session; warehouses: Warehouse[]; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ product: null as ({ id: string; name: string } & Tracked) | null, warehouse: warehouses.length === 1 ? warehouses[0].id : "", lots: [] as LotEntry[] }, (v): Errors => ({ ...(v.product ? {} : { product: t("doc.product.required") }), ...(v.warehouse ? {} : { warehouse: t("doc.warehouse.required") }), ...(v.lots.length || !v.product ? {} : { lots: t("srv.required") }) }));
  const { values: v, set, errors: e } = form;
  const ready = v.product && isTracked(v.product) && v.product.tracked_on !== "out" && v.warehouse;
  const product = v.product?.id;
  const { data: left } = useRemote<string | null>(useCallback(async () => (ready ? (await api.get<{ quantity: string }>(`${PATH}unnamed/` + queryString({ product, warehouse: v.warehouse }))).quantity : null), [ready, product, v.warehouse]), null, true);
  return (
    <Modal title={t("lot.nameStock")} onClose={onClose} closable={!form.busy}>
      <form ref={form.formRef} noValidate onSubmit={async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (await form.submit(async (x) => { await api.post(PATH + "name-stock/", { product: x.product?.id, warehouse: x.warehouse, lots: x.lots }); toast(t("lot.nameStock.done")); onSaved(); })) onClose();
      }}>
        <div className="modal__body">
          <FormAlert text={form.formError} />
          <p className="fld__hint">{t("lot.nameStock.hint")}</p>
          <div className="form-grid">
            <Field wide label={t("sales.dlg.c.product")} required error={e.product}>{(a) => <ProductPicker session={session} value={v.product?.name ?? ""} label={t("sales.dlg.c.product")} invalid={a.invalid} stockedOnly onPick={(p) => set({ product: p, lots: [] })} />}</Field>
            <SelectField wide label={t("inv.c.branch")} required value={v.warehouse} error={e.warehouse} placeholder={v.warehouse ? undefined : t("ui.choose")} options={warehouses.map((w) => ({ value: w.id, label: w.name }))} onChange={(warehouse) => set({ warehouse, lots: [] })} />
          </div>
          {v.product && !ready && v.warehouse && <p className="note">{t("lot.nameStock.not")}</p>}
          {ready && left !== null && (toCents(left) === 0n ? <p className="note">{t("lot.nameStock.all")}</p> : v.product && <LotsField product={v.product} move="IN" warehouse={v.warehouse} needed={toCents(left)} lots={v.lots} onChange={(lots) => set({ lots })} />)}
          {e.lots && <p className="fld__error">{e.lots}</p>}
        </div>
        <Actions primary={<Submit label={t("ui.save")} busy={form.busy} />} secondary={<button type="button" className="btn btn--outline" onClick={onClose}>{t("ui.cancel")}</button>} />
      </form>
    </Modal>
  );
}
