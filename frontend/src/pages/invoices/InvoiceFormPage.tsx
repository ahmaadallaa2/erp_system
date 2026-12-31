import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { LineEditor } from "../../components/documents/LineEditor";
import { checkLines, emptyLine, inUnit, nothingSaved, saveDocument, savedFrom, toLines, withLots, type Line, type Saved } from "../../components/documents/lines";
import { invoiceMoney } from "../../components/documents/money";
import { usePricesFixed } from "../../components/documents/prices";
import { PartyField } from "../../components/documents/pickers";
import { CenterField, useCenters } from "../../components/documents/CenterField";
import { RepField, repBody, useReps, type RepChoice } from "../../components/documents/RepField";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { usePlaces } from "../../components/documents/usePlaces";
import { useStock } from "../../components/documents/useStock";
import { Submit } from "../../components/ui/Dialog";
import { CheckField, FormAlert, NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can, seesWholeCompany } from "../../lib/access";
import { ApiError } from "../../lib/api";
import { addDays } from "../../lib/dates";
import { decimalText, inputText, isDecimal, quantityText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useVat } from "../../lib/vat";
import { serverDay } from "../dashboard/viewsApi";
import { owes } from "../partners/partner";
import { NoAccessPage } from "../../components/NoAccessPage";
import { SIDE, loadInvoice, type InvoiceDetail } from "./lib/invoice";
import type { InvoiceKind } from "./lib/kind";

const takesStock = (lines: Line[]) => lines.some((l) => l.product?.stocked);
const lineBody = (l: Line) => ({ product: l.product?.id, ...inUnit(l, "unit_price"), discount_percent: l.discount || "0", ...withLots(l) });

/** Creates an invoice (/sales/new) or changes a draft (/sales/:id/edit). */
export function InvoiceFormPage({ session, kind }: { session: Session; kind: InvoiceKind }) {
  const { t } = useI18n();
  const { id } = useParams();
  const [invoice, setInvoice] = useState<InvoiceDetail | null>(null);
  const [error, setError] = useState<{ forbidden: boolean; missing: boolean } | null>(null);
  const places = usePlaces(session);

  // Read once: a form must not start again from the server while someone is writing in it.
  const read = useCallback(() => {
    if (!id) return;
    setError(null);
    loadInvoice(kind, id).then(setInvoice, (e: unknown) => {
      const status = e instanceof ApiError ? e.status : 0;
      setError({ forbidden: status === 403, missing: status === 404 });
    });
  }, [kind, id]);
  useEffect(read, [read]);

  if (!can(session.user, `${kind}.invoice.${id ? "edit" : "create"}`)) return <NoAccessPage session={session} active={kind} />;

  const title = id ? t("doc.edit", { no: invoice?.number ?? "" }) : t(`doc.new.${kind}`);
  const back = id ? { to: `${SIDE[kind].nav}/${id}`, label: t("doc.backTo", { no: invoice?.number ?? "" }) } : { to: SIDE[kind].nav, label: t(`${kind}page.title`) };
  const ready = places.status === "ready" && (!id || invoice);

  return (
    <PageShell session={session} active={kind} title={title} back={back}>
      {error || places.status === "error" ? (
        <ErrorState forbidden={error?.forbidden || places.forbidden} missing={error?.missing} retry={() => { read(); if (places.status === "error") void places.reload(); }} />
      ) : !ready ? (
        <LoadingCard />
      ) : invoice && invoice.status !== "draft" ? (
        <ErrorState message="doc.notDraft" />
      ) : places.branches.length === 0 ? (
        <ErrorState message="doc.noBranch" />
      ) : (
        <InvoiceForm session={session} kind={kind} invoice={invoice} places={places} />
      )}
    </PageShell>
  );
}

/** The customer or supplier of the form. What they owe and their terms are known only when they were picked here. */
interface Party {
  id: string;
  name: string;
  days?: number | null;
  limit?: string;
  owes?: string;
}

const dueFrom = (date: string, days: number | null | undefined) => (date && days != null ? addDays(date, days) : "");
const signedCents = (amount: string) => (amount.startsWith("-") ? -toCents(amount.slice(1)) : toCents(amount));

function InvoiceForm({ session, kind, invoice, places }: { session: Session; kind: InvoiceKind; invoice: InvoiceDetail | null; places: ReturnType<typeof usePlaces> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const { side, price, dateField, nav } = SIDE[kind];
  const buying = kind === "purchases";
  const cur = currencyLabel(t);
  const canPost = can(session.user, `${kind}.invoice.post`);

  const [initial] = useState(() => {
    const branch = invoice?.branch.id ?? places.defaultBranch;
    return {
      branch,
      party: (invoice?.party ?? null) as Party | null,
      ...({ sales_rep: invoice ? (invoice?.rep?.id ?? "") : null } as RepChoice),
      warehouse: invoice ? (invoice.warehouse?.id ?? "") : places.defaultWarehouse(branch),
      date: invoice?.date ?? serverDay(),
      due_date: invoice?.dueDate ?? "",
      vendor_bill_number: invoice?.supplierNumber ?? "",
      shipping_cost: inputText(invoice?.shipping ?? "0"),
      clearance_cost: inputText(invoice?.clearance ?? "0"),
      discount_amount: invoice && toCents(invoice.discount) ? inputText(invoice.discount) : "",
      cost_center: invoice?.center?.id ?? "",
      has_vat: invoice?.hasVat ?? true,
      notes: invoice?.notes ?? "",
      lines: invoice?.items.length ? toLines(invoice.items, (i) => i.unit_price) : [emptyLine()],
    };
  });
  const saved = useRef<Saved>(nothingSaved());
  const started = useRef(false);
  if (!started.current) {
    started.current = true;
    if (invoice) saved.current = savedFrom(invoice.id, invoice.items.length ? initial.lines : [], lineBody);
  }

  const form = useForm(initial, (v) => {
    const e: Errors = checkLines(t, v.lines, "required");
    if (!v.branch) e.branch = t("srv.branchRequired");
    if (!v.party) e.party = t(`doc.${side}.required`);
    if (!v.date) e.date = t("srv.date");
    if (v.due_date && v.date && v.due_date < v.date) e.due_date = t("credit.due.before");
    if (buying && !v.warehouse) e.warehouse = t("doc.warehouse.required");
    // Posting takes stock from a warehouse; services alone need none.
    if (!buying && !v.warehouse && takesStock(v.lines)) e.warehouse = t("doc.warehouse.required");
    for (const key of ["shipping_cost", "clearance_cost", "discount_amount"] as const) if (!isDecimal(v[key] || "0", 8)) e[key] = t("srv.number");
    if (toCents(isDecimal(v.discount_amount || "0") ? v.discount_amount || "0" : "0") > invoiceMoney(v.lines, "0", 0n, null).goods) e.discount_amount = t("vat.discount.over");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const reps = useReps(session, !buying);
  const centers = useCenters(session);
  const vat = useVat();
  const fixed = usePricesFixed(session) && !buying;
  const [discounts, setDiscounts] = useState(() => initial.discount_amount !== "" || initial.lines.some((l) => l.discount));
  const guard = useLeaveGuard(form.dirty);
  const stock = useStock(session, buying ? "" : v.warehouse);
  const warehouses = places.warehouses.filter((w) => w.branch === v.branch);
  const pickBranch = seesWholeCompany(session) && (places.branches.length > 1 || !v.branch);

  const save = async (values: typeof initial) => {
    const header = {
      ...(saved.current.id ? {} : { branch: values.branch }),
      [side]: values.party?.id,
      warehouse: values.warehouse || null,
      [dateField]: values.date,
      due_date: values.due_date || null,
      ...(buying ? {} : repBody(reps, values, values.branch, invoice?.rep?.id)),
      ...(centers.length ? { cost_center: values.cost_center || null } : {}),
      notes: values.notes,
      discount_amount: values.discount_amount || "0",
      ...(buying ? { vendor_bill_number: values.vendor_bill_number, shipping_cost: values.shipping_cost || "0", clearance_cost: values.clearance_cost || "0", ...(vat.registered ? { has_vat: values.has_vat } : {}) } : {}),
    };
    try {
      await saveDocument({ path: `/${kind}/invoices/`, header, linesPath: `/${kind}/invoice-items/`, parent: "invoice", lines: values.lines, body: lineBody, priceField: "unit_price", saved: saved.current });
    } catch (err) {
      // The API's names of the fields that this form calls otherwise.
      if (!(err instanceof ApiError)) throw err;
      const { [side]: party, [dateField]: date, ...rest } = err.fields;
      throw new ApiError(err.status, err.detail, { ...rest, ...(party ? { party } : {}), ...(date ? { date } : {}) });
    }
  };

  const submit = async (thenPost: boolean) => {
    if (await form.submit(save)) {
      const id = saved.current.id ?? "";
      guard.allow();
      toast(t(invoice ? "doc.saved" : "doc.created"));
      navigate(`${nav}/${id}`, { replace: true, state: thenPost ? { post: true } : null });
    } else if (!invoice && saved.current.id) form.setFormError(t("doc.partial"));
  };

  const limit = !buying && v.party?.limit ? toCents(v.party.limit) : 0n;
  const owed = signedCents(v.party?.owes ?? "0");
  const extras = ([v.shipping_cost, v.clearance_cost] as const).reduce((sum, x) => sum + (isDecimal(x) ? toCents(x) : 0n), 0n);
  const taxed = vat.registered && (!buying || v.has_vat);
  const money = invoiceMoney(v.lines, v.discount_amount, extras, taxed ? vat : null);
  const row = (label: string, value: bigint) => <div className="totals__row"><span>{label}</span><span><span className="num">{decimalText(value)}</span> {cur}</span></div>;

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        <div className="form-grid form-grid--3">
          <PartyField session={session} side={side} value={v.party} error={e.party} onPick={(p) => set({ ...(buying && !invoice ? { has_vat: Boolean(p.tax_number) } : {}), party: { id: p.id, name: p.name, days: p.payment_days, limit: p.credit_limit, owes: owes(p) }, sales_rep: null, usual_rep: p.sales_rep, due_date: dueFrom(v.date, p.payment_days) })} />
          {(pickBranch || invoice) && (
            <SelectField label={t("ui.branch")} required disabled={!pickBranch || saved.current.id !== null} value={v.branch} error={e.branch} placeholder={v.branch ? undefined : t("ui.choose")} hint={saved.current.id ? t("doc.branch.fixed") : undefined} options={invoice ? [{ value: invoice.branch.id, label: invoice.branch.name }] : places.branches.map((b) => ({ value: b.id, label: b.name }))} onChange={(branch) => set({ branch, warehouse: places.defaultWarehouse(branch) })} />
          )}
          <SelectField label={t(buying ? "doc.warehouse.in" : "doc.warehouse.out")} required={buying || takesStock(v.lines)} value={v.warehouse} error={e.warehouse} disabled={!v.branch} placeholder={v.branch ? t("ui.choose") : t("doc.warehouse.branchFirst")} hint={v.branch && warehouses.length === 0 ? t("doc.warehouse.none") : undefined} options={warehouses.map((w) => ({ value: w.id, label: w.name }))} onChange={(warehouse) => set({ warehouse })} />
          <TextField label={t("sales.c.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set(v.due_date === dueFrom(v.date, v.party?.days) ? { date, due_date: dueFrom(date, v.party?.days) } : { date })} />
          {!buying && <RepField reps={reps} branch={v.branch} choice={v} before={invoice?.rep} error={e.sales_rep} onChange={(sales_rep) => set({ sales_rep })} />}
          <TextField label={t("credit.due")} type="date" value={v.due_date} error={e.due_date} onChange={(due_date) => set({ due_date })} />
          <CenterField centers={centers} value={v.cost_center} error={e.cost_center} onChange={(cost_center) => set({ cost_center })} />
          {buying && <TextField label={t("doc.supplierNumber")} maxLength={100} value={v.vendor_bill_number} error={e.vendor_bill_number} onChange={(vendor_bill_number) => set({ vendor_bill_number })} />}
        </div>
      </div>

      {limit > 0n && (
        <p className={owed + money.total > limit ? "alert" : "note"} role="status">
          {t(owed + money.total > limit ? "credit.over" : "credit.within", { owed: decimalText(owed), limit: decimalText(limit), cur })}
        </p>
      )}

      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <LineEditor session={session} lines={v.lines} errors={e} priceLabel={t("sales.dlg.c.price")} priceFrom={price} units sale={buying ? undefined : { customer: v.party?.id ?? null }} discounts={discounts} available={buying ? null : stock} moves={{ bought: buying, move: buying ? "IN" : "OUT", warehouse: v.warehouse, freshOn: buying ? undefined : v.date }} belowCost={buying ? undefined : v.discount_amount} onChange={(lines) => set({ lines })} />
        <div className="doc-foot">
          <div className="doc-foot__notes">
            <TextAreaField label={t("ui.notes")} rows={3} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
          </div>
          <div className="totals">
            {(buying || discounts || taxed) && row(t("doc.goods"), money.goods)}
            {fixed && !discounts ? null : discounts ? (
              <NumberField label={t("vat.discount")} suffix={cur} value={v.discount_amount} error={e.discount_amount} onChange={(discount_amount) => set({ discount_amount })} />
            ) : (
              <button type="button" className="link-btn totals__add" onClick={() => setDiscounts(true)}>{t("vat.discount.add")}</button>
            )}
            {buying && (
              <>
                <NumberField label={t("doc.shipping")} suffix={cur} value={v.shipping_cost} error={e.shipping_cost} onChange={(shipping_cost) => set({ shipping_cost })} />
                <NumberField label={t("doc.clearance")} suffix={cur} value={v.clearance_cost} error={e.clearance_cost} onChange={(clearance_cost) => set({ clearance_cost })} />
                {extras > 0n && <p className="fld__hint">{t("doc.landed.hint")}</p>}
              </>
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
        {canPost && <button type="button" className="btn btn--outline" aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("doc.savePost")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(invoice ? `${nav}/${invoice.id}` : nav)}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}

