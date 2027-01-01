import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { LineEditor } from "../../components/documents/LineEditor";
import { checkLines, emptyLine, inUnit, nothingSaved, saveDocument, savedFrom, toLines, withLots, type Line, type Saved } from "../../components/documents/lines";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { usePlaces } from "../../components/documents/usePlaces";
import { useStock } from "../../components/documents/useStock";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { FormAlert, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { serverDay } from "../dashboard/viewsApi";
import { useRemote } from "../../lib/useRemote";
import { REASONS, STOCK_LIST, STOCK_PATH, STOCK_TYPES, type StockDocument, type StockType } from "./stock";

/** Creates a receipt, an issue or a transfer (/inventory/transactions/new) or changes a draft. */
export function StockFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id } = useParams();
  const [params] = useSearchParams();
  const places = usePlaces(session);
  const remote = useRemote<StockDocument | null>(useCallback(() => (id ? api.get<StockDocument>(`${STOCK_PATH}${id}/`) : Promise.resolve(null)), [id]), null);
  // Kept from the first answer: a form must not start again while someone is writing in it.
  const [doc, setDoc] = useState<StockDocument | null>(null);
  useEffect(() => {
    if (remote.data) setDoc((d) => d ?? remote.data);
  }, [remote.data]);

  if (!can(session.user, `inventory.stock_transaction.${id ? "edit" : "create"}`)) return <NoAccessPage session={session} active="inventory" />;

  const type = STOCK_TYPES.find((x) => x === params.get("type")) ?? "IN";
  return (
    <PageShell session={session} active="inventory" title={doc ? t("doc.edit", { no: doc.code }) : t("stx.new")} back={id ? { to: "/inventory/transactions/" + id, label: t("doc.backTo", { no: doc?.code ?? "" }) } : { to: STOCK_LIST, label: t("inv.tab.moves") }}>
      {remote.status === "error" || places.status === "error" ? (
        <ErrorState forbidden={remote.forbidden || places.forbidden} missing={remote.missing} retry={() => { void remote.reload(); void places.reload(); }} />
      ) : places.status !== "ready" || (id && !doc) ? (
        <LoadingCard />
      ) : doc && doc.status !== "draft" ? (
        <ErrorState message="doc.notDraft" />
      ) : places.branches.length === 0 ? (
        <ErrorState message="doc.noBranch" />
      ) : (
        <StockForm session={session} doc={doc} type={type} places={places} />
      )}
    </PageShell>
  );
}

function StockForm({ session, doc, type, places }: { session: Session; doc: StockDocument | null; type: StockType; places: ReturnType<typeof usePlaces> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const [initial] = useState(() => ({
    transaction_type: doc?.transaction_type ?? type,
    source_warehouse: doc?.source_warehouse ?? places.defaultWarehouse(places.defaultBranch),
    destination_warehouse: doc?.destination_warehouse ?? "",
    date: doc?.date ?? serverDay(),
    reference: doc?.reference ?? "",
    reason: doc?.reason ?? "",
    notes: doc?.notes ?? "",
    lines: doc?.items.length ? toLines(doc.items, (i) => (Number(i.unit_cost) ? i.unit_cost : "")) : [emptyLine()],
  }));
  // Only a receipt brings a cost; what leaves goes at the average cost.
  const bodyFor = (kind: StockType) => (l: Line) => ({ product: l.product?.id, ...inUnit(kind === "IN" ? l : { ...l, price: "0" }, "unit_cost"), ...withLots(l) });
  const saved = useRef<Saved | null>(null);
  saved.current ??= doc ? savedFrom(doc.id, doc.items.length ? initial.lines : [], bodyFor(doc.transaction_type)) : nothingSaved();

  const form = useForm(initial, (v) => {
    const e: Errors = checkLines(t, v.lines, v.transaction_type === "IN" ? "optional" : "none");
    if (!v.source_warehouse) e.source_warehouse = t("doc.warehouse.required");
    if (v.transaction_type === "TRANSFER") {
      if (!v.destination_warehouse) e.destination_warehouse = t("doc.warehouse.required");
      else if (v.destination_warehouse === v.source_warehouse) e.destination_warehouse = t("srv.sameWarehouse");
    }
    if (!v.date) e.date = t("srv.date");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const guard = useLeaveGuard(form.dirty);
  const receipt = v.transaction_type === "IN";
  const stock = useStock(session, receipt ? "" : v.source_warehouse);
  const branchName = new Map(places.branches.map((b) => [b.id, b.name]));
  const options = places.warehouses.map((w) => ({ value: w.id, label: places.branches.length > 1 ? `${w.name} (${branchName.get(w.branch) ?? ""})` : w.name }));

  const submit = async (thenPost: boolean) => {
    const done = saved.current ?? nothingSaved();
    const ok = await form.submit(async ({ lines, ...header }) => {
      await saveDocument({
        path: STOCK_PATH,
        header: { ...header, destination_warehouse: header.transaction_type === "TRANSFER" ? header.destination_warehouse : null },
        linesPath: "/inventory/stock-movements/",
        parent: "transaction",
        lines,
        body: bodyFor(header.transaction_type),
        priceField: "unit_cost",
        saved: done,
      });
    });
    if (ok) {
      guard.allow();
      toast(t(doc ? "doc.saved" : "doc.created"));
      navigate("/inventory/transactions/" + done.id, { replace: true, state: thenPost ? { post: true } : null });
    } else if (!doc && done.id) form.setFormError(t("doc.partial"));
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        <div className="form-grid form-grid--3">
          {/* The number of the document names its type, so a saved one keeps it. */}
          <SelectField label={t("inv.c.type")} required disabled={doc !== null || saved.current?.id !== null} value={v.transaction_type} error={e.transaction_type} hint={t("stx.hint." + v.transaction_type)} options={STOCK_TYPES.map((x) => ({ value: x, label: t("stx.t." + x) }))} onChange={(x) => set({ transaction_type: x as StockType, reason: "" })} />
          <SelectField label={t("stx.source." + v.transaction_type)} required value={v.source_warehouse} error={e.source_warehouse} placeholder={v.source_warehouse ? undefined : t("ui.choose")} hint={options.length === 0 ? t("doc.warehouse.none") : undefined} options={options} onChange={(source_warehouse) => set({ source_warehouse })} />
          {v.transaction_type === "TRANSFER" && <SelectField label={t("stx.destination")} required value={v.destination_warehouse} error={e.destination_warehouse} placeholder={t("ui.choose")} options={options.filter((o) => o.value !== v.source_warehouse)} onChange={(destination_warehouse) => set({ destination_warehouse })} />}
          {REASONS[v.transaction_type].length > 0 && <SelectField label={t("stx.reason")} value={v.reason} error={e.reason} options={[{ value: "", label: t("stx.reason.none") }, ...REASONS[v.transaction_type].map((x) => ({ value: x, label: t("stx.r." + x) }))]} onChange={(reason) => set({ reason })} />}
          <TextField label={t("sales.c.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
          <TextField label={t("inv.c.ref")} maxLength={100} value={v.reference} error={e.reference} hint={t("stx.reference.hint")} onChange={(reference) => set({ reference })} />
        </div>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <LineEditor session={session} lines={v.lines} errors={e} units priceOfBase stockedOnly priceLabel={receipt ? t("stx.cost") : undefined} priceFrom={receipt ? "cost_price" : undefined} available={stock} moves={{ move: v.transaction_type, warehouse: v.source_warehouse }} onChange={(lines) => set({ lines })} />
        {receipt && <p className="fld__hint">{t("stx.cost.hint")}</p>}
        <div className="doc-foot"><div className="doc-foot__notes"><TextAreaField label={t("ui.notes")} rows={3} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} /></div></div>
      </div>
      <div className="action-bar">
        <Submit label={t("doc.saveDraft")} busy={form.busy} />
        {can(session.user, "inventory.stock_transaction.post") && <button type="button" className="btn btn--outline" aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("doc.savePost")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(doc ? "/inventory/transactions/" + doc.id : STOCK_LIST)}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
