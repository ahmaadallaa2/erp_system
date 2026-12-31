import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { LineEditor } from "../../components/documents/LineEditor";
import { checkLines, emptyLine, inUnit, toLines } from "../../components/documents/lines";
import { invoiceMoney } from "../../components/documents/money";
import { PartyField } from "../../components/documents/pickers";
import { RepField, repBody, useReps, type RepChoice } from "../../components/documents/RepField";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { usePricesFixed } from "../../components/documents/prices";
import { usePlaces } from "../../components/documents/usePlaces";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { CheckField, FormAlert, NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { addDays } from "../../lib/dates";
import { decimalText, inputText, isDecimal, quantityText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { useVat } from "../../lib/vat";
import { serverDay } from "../dashboard/viewsApi";
import { SIDE } from "../invoices/lib/invoice";
import type { InvoiceKind } from "../invoices/lib/kind";
import { linesOf, ORDERS_PATH, ordersHref, type Order } from "./order";

/** Writes a quotation or a purchase order (/orders/new?kind=sales) or changes its draft (/orders/:id/edit). */
export function OrderFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id } = useParams();
  const [url] = useSearchParams();
  const places = usePlaces(session);
  const [order, setOrder] = useState<Order | null>(null);
  const remote = useRemote<Order | null>(useCallback(async () => (id ? api.get<Order>(`${ORDERS_PATH}${id}/`) : null), [id]), null);
  // Read once: a form must not start again from the server while someone is writing in it.
  useEffect(() => {
    if (remote.data) setOrder((o) => o ?? remote.data);
  }, [remote.data]);
  const kind: InvoiceKind = order?.kind ?? (url.get("kind") === "purchases" ? "purchases" : "sales");
  if ((!id || order) && !can(session.user, `${kind}.order.create`)) return <NoAccessPage session={session} active="orders" />;
  return (
    <PageShell session={session} active="orders" title={id ? t("doc.edit", { no: order?.number ?? "" }) : t("ord.new." + kind)} back={order ? { to: "/orders/" + order.id, label: t("doc.backTo", { no: order.number }) } : { to: ordersHref(kind), label: t("nav.orders." + kind) }}>
      {remote.status === "error" || places.status === "error" ? (
        <ErrorState forbidden={remote.forbidden || places.forbidden} missing={remote.missing} retry={() => { void remote.reload(); void places.reload(); }} />
      ) : places.status !== "ready" || (id && !order) ? (
        <LoadingCard />
      ) : order && order.status !== "draft" ? (
        <ErrorState message="doc.notDraft" />
      ) : places.branches.length === 0 ? (
        <ErrorState message="doc.noBranch" />
      ) : (
        <OrderForm session={session} kind={kind} order={order} places={places} />
      )}
    </PageShell>
  );
}

function OrderForm({ session, kind, order, places }: { session: Session; kind: InvoiceKind; order: Order | null; places: ReturnType<typeof usePlaces> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const vat = useVat();
  const buying = kind === "purchases";
  const { side, price } = SIDE[kind];
  const cur = currencyLabel(t);
  const [initial] = useState(() => {
    const branch = order?.branch ?? places.defaultBranch;
    return {
      branch,
      ...({ sales_rep: order ? (order?.sales_rep ?? "") : null } as RepChoice),
      party: order ? { id: order.partner, name: order.partner_name } : (null as { id: string; name: string } | null),
      warehouse: order ? (order.warehouse ?? "") : places.defaultWarehouse(branch),
      date: order?.date ?? serverDay(),
      // Two weeks is the usual life of a quotation; a delivery date is for the user to write.
      until: order ? (order.until ?? "") : buying ? "" : addDays(serverDay(), 14),
      has_vat: order?.has_vat ?? true,
      discount_amount: order && toCents(order.discount_amount) ? inputText(order.discount_amount) : "",
      notes: order?.notes ?? "",
      lines: order ? toLines(linesOf(order), (l) => l.unit_price) : [emptyLine()],
    };
  });
  const form = useForm(initial, (v) => {
    const e: Errors = checkLines(t, v.lines, "required");
    if (!v.branch) e.branch = t("srv.branchRequired");
    if (!v.party) e.party = t(`doc.${side}.required`);
    if (!v.date) e.date = t("srv.date");
    if (v.until && v.date && v.until < v.date) e.until = t("ord.until.before");
    const seen = new Set<string>();
    for (const l of v.lines) {
      if (l.product && seen.has(l.product.id)) e[`lines.${l.key}.product`] = t("ord.twice");
      if (l.product) seen.add(l.product.id);
    }
    if (!isDecimal(v.discount_amount || "0", 8)) e.discount_amount = t("srv.number");
    else if (toCents(v.discount_amount || "0") > invoiceMoney(v.lines, "0", 0n, null).goods) e.discount_amount = t("vat.discount.over");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const reps = useReps(session, !buying);
  const fixed = usePricesFixed(session) && !buying;
  const [discounts, setDiscounts] = useState(() => initial.discount_amount !== "" || initial.lines.some((l) => l.discount));
  const guard = useLeaveGuard(form.dirty);
  const warehouses = places.warehouses.filter((w) => w.branch === v.branch);
  const pickBranch = !order && seesWholeCompany(session) && (places.branches.length > 1 || !v.branch);
  const taxed = vat.registered && (!buying || v.has_vat);
  const money = invoiceMoney(v.lines, v.discount_amount, 0n, taxed ? vat : null);
  const row = (label: string, value: bigint) => <div className="totals__row"><span>{label}</span><span><span className="num">{decimalText(value)}</span> {cur}</span></div>;

  const submit = async (thenOpen: boolean) => {
    let id = order?.id ?? "";
    const ok = await form.submit(async (x) => {
      const body = {
        kind,
        ...(order ? {} : { branch: x.branch }),
        partner: x.party?.id,
        ...(buying ? {} : repBody(reps, x, x.branch, order?.sales_rep)),
        warehouse: x.warehouse || null,
        date: x.date,
        until: x.until || null,
        has_vat: x.has_vat,
        discount_amount: x.discount_amount || "0",
        notes: x.notes,
        lines: x.lines.filter((l) => l.product).map((l) => ({ product: l.product?.id, ...inUnit(l, "unit_price"), discount_percent: l.discount || "0" })),
      };
      id = (order ? await api.put<Order>(`${ORDERS_PATH}${id}/`, body) : await api.post<Order>(ORDERS_PATH, body)).id;
    });
    if (!ok) return;
    guard.allow();
    toast(t(order ? "doc.saved" : "doc.created"));
    navigate("/orders/" + id, { replace: true, state: thenOpen ? { open: true } : null });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        <div className="form-grid form-grid--3">
          <PartyField session={session} side={side} value={v.party} error={e.party ?? e.partner} onPick={(p) => set({ party: { id: p.id, name: p.name }, sales_rep: null, usual_rep: p.sales_rep, ...(buying && !order ? { has_vat: Boolean(p.tax_number) } : {}) })} />
          {(pickBranch || order) && <SelectField label={t("ui.branch")} required disabled={!pickBranch} value={v.branch} error={e.branch} placeholder={v.branch ? undefined : t("ui.choose")} options={order ? [{ value: order.branch, label: order.branch_name }] : places.branches.map((b) => ({ value: b.id, label: b.name }))} onChange={(branch) => set({ branch, warehouse: places.defaultWarehouse(branch) })} />}
          <SelectField label={t(buying ? "doc.warehouse.in" : "doc.warehouse.out")} value={v.warehouse} error={e.warehouse} disabled={!v.branch} placeholder={t("ui.choose")} options={warehouses.map((w) => ({ value: w.id, label: w.name }))} onChange={(warehouse) => set({ warehouse })} />
          <TextField label={t("sales.c.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
          {!buying && <RepField reps={reps} branch={v.branch} choice={v} before={order?.sales_rep ? { id: order.sales_rep, name: order.sales_rep_name ?? "" } : null} error={e.sales_rep} onChange={(sales_rep) => set({ sales_rep })} />}
          <TextField label={t("ord.until." + kind)} type="date" value={v.until} error={e.until} onChange={(until) => set({ until })} />
        </div>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <LineEditor session={session} lines={v.lines} errors={e} priceLabel={t("sales.dlg.c.price")} priceFrom={price} units sale={buying ? undefined : { customer: v.party?.id ?? null }} discounts={discounts} belowCost={buying ? undefined : v.discount_amount} onChange={(lines) => set({ lines })} />
        <div className="doc-foot">
          <div className="doc-foot__notes"><TextAreaField label={t("ord.notes." + kind)} hint={t("ord.notes.hint")} rows={3} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} /></div>
          <div className="totals">
            {(discounts || taxed) && row(t("doc.goods"), money.goods)}
            {fixed && !discounts ? null : discounts ? (
              <NumberField label={t("vat.discount")} suffix={cur} value={v.discount_amount} error={e.discount_amount} onChange={(discount_amount) => set({ discount_amount })} />
            ) : (
              <button type="button" className="link-btn totals__add" onClick={() => setDiscounts(true)}>{t("vat.discount.add")}</button>
            )}
            {buying && vat.registered && <CheckField label={t("vat.supplier")} hint={t("vat.supplier.hint")} checked={v.has_vat} onChange={(has_vat) => set({ has_vat })} />}
            {taxed && row(t("vat.net"), money.net)}
            {taxed && row(t("vat.tax.rate", { rate: quantityText(vat.rate) }), money.tax)}
            <div className="totals__row totals__row--sum" aria-live="polite"><span>{t(taxed ? "vat.total" : "sales.c.total")}</span><span><span className="num">{decimalText(money.total)}</span> {cur}</span></div>
          </div>
        </div>
      </div>
      <div className="action-bar">
        <Submit label={t("doc.saveDraft")} busy={form.busy} />
        {can(session.user, `${kind}.order.approve`) && <button type="button" className="btn btn--outline" aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("ord.saveOpen." + kind)}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(order ? "/orders/" + order.id : ordersHref(kind))}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
