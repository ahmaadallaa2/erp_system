import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { PartyField } from "../../components/documents/pickers";
import { CenterField, useCenters } from "../../components/documents/CenterField";
import { RepField, repBody, useReps, type RepChoice } from "../../components/documents/RepField";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { usePlaces } from "../../components/documents/usePlaces";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { FormAlert, NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Account } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { serverDay } from "../dashboard/viewsApi";
import { useRemote } from "../../lib/useRemote";
import { loadInvoice, type InvoiceDetail } from "../invoices/lib/invoice";
import type { Partner } from "../partners/partner";
import { isMoney, sideOf, titleKey, type Payment, type PaymentType } from "./payment";

/** Bank and cash in the standard chart (chart_of_accounts_seed.py), the first choice for each method. */
const USUAL = { cash: "1002", bank: "1001" } as const;

interface Start {
  payment: Payment | null;
  /** The invoice this payment is made for, when it was opened from one. */
  invoice: InvoiceDetail | null;
  /** Who gets a refund, when the page was opened for one. */
  partner: Partner | null;
  accounts: Account[];
}

/** Creates a receipt or a payment (/payments/new) or changes a draft (/payments/:id/edit). */
export function PaymentFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id } = useParams();
  const [params] = useSearchParams();
  const places = usePlaces(session, false);
  const [start, setStart] = useState<Start | null>(null);
  const invoiceId = params.get("invoice");
  const partnerId = params.get("partner");
  const kind = params.get("kind") === "purchases" ? "purchases" : "sales";
  const load = useCallback(async (): Promise<Start> => {
    const [payment, invoice, partner, accounts] = await Promise.all([
      id ? api.get<Payment>(`/accounting/payments/${id}/`) : null,
      invoiceId ? loadInvoice(kind, invoiceId) : null,
      partnerId ? api.get<Partner>(`/partners/partners/${partnerId}/`) : null,
      refList("accounts"),
    ]);
    // A receipt takes the rep of its invoice. Without one, or when they are closed by now, that of the customer.
    const customer = invoice && kind === "sales" ? await api.get<Partner>(`/partners/partners/${invoice.party.id}/`).catch(() => null) : partner;
    return { payment, invoice, partner: customer, accounts: accounts.filter(isMoney) };
  }, [id, invoiceId, partnerId, kind]);
  const remote = useRemote<Start | null>(load, null);
  // Kept from the first answer: a form must not start again while someone is writing in it.
  useEffect(() => {
    if (remote.data) setStart((s) => s ?? remote.data);
  }, [remote.data]);

  if (!can(session.user, `accounting.payment.${id ? "edit" : "create"}`)) return <NoAccessPage session={session} active="payments" />;

  const type: PaymentType = start?.payment?.payment_type ?? (invoiceId ? (kind === "sales" ? "inbound" : "outbound") : params.get("type") === "outbound" ? "outbound" : "inbound");
  const refund = start?.payment?.is_refund ?? params.get("refund") === "1";
  const title = start?.payment ? t("doc.edit", { no: start.payment.voucher_number }) : t(titleKey(type, refund));
  const back = id ? { to: "/payments/" + id, label: t("doc.backTo", { no: start?.payment?.voucher_number ?? "" }) } : { to: "/payments", label: t("nav.payments") };

  return (
    <PageShell session={session} active="payments" title={title} back={back}>
      {remote.status === "error" || places.status === "error" ? (
        <ErrorState forbidden={remote.forbidden || places.forbidden} missing={remote.missing} retry={() => { void remote.reload(); void places.reload(); }} />
      ) : !start || places.status !== "ready" ? (
        <LoadingCard />
      ) : start.payment && start.payment.status !== "draft" ? (
        <ErrorState message="doc.notDraft" />
      ) : places.branches.length === 0 ? (
        <ErrorState message="doc.noBranch" />
      ) : (
        <PaymentForm key={type} session={session} type={type} refund={refund} amount={params.get("amount") ?? ""} branch={params.get("branch") ?? ""} rep={params.get("rep") ?? undefined} start={start} places={places} />
      )}
    </PageShell>
  );
}

function PaymentForm({ session, type, refund, amount, branch, rep, start, places }: { session: Session; type: PaymentType; refund: boolean; amount: string; branch: string; rep?: string; start: Start; places: ReturnType<typeof usePlaces> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const { payment, invoice, accounts } = start;
  const side = sideOf(type, refund);
  const cur = currencyLabel(t);
  const reps = useReps(session, side === "customer");
  const centers = useCenters(session);
  const accountFor = (method: "cash" | "bank") => accounts.find((a) => a.code === USUAL[method])?.id ?? "";

  const form = useForm(
    {
      branch: payment?.branch ?? invoice?.branch.id ?? (branch || places.defaultBranch),
      partner: payment ? { id: payment.partner, name: payment.partner_name } : (invoice?.party ?? start.partner),
      cost_center: payment?.cost_center ?? "",
      ...({ sales_rep: payment ? (payment.sales_rep ?? "") : null, usual_rep: start.partner?.sales_rep, document_rep: invoice?.rep?.id ?? rep } as RepChoice),
      payment_method: payment?.payment_method ?? ("cash" as "cash" | "bank"),
      account: payment?.account ?? accountFor("cash"),
      amount: inputText(payment?.amount ?? invoice?.due ?? amount),
      date: payment?.date ?? serverDay(),
      reference: payment?.reference ?? "",
      notes: payment?.notes ?? "",
    },
    (v) => {
      const e: Errors = {};
      if (!v.branch) e.branch = t("srv.branchRequired");
      if (!v.partner) e.partner = t(`doc.${side}.required`);
      if (!v.account) e.account = t("srv.cashAccount");
      if (!isDecimal(v.amount) || toCents(v.amount) === 0n) e.amount = t("srv.amount");
      if (!v.date) e.date = t("srv.date");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const guard = useLeaveGuard(form.dirty);
  const pickBranch = !payment && seesWholeCompany(session) && (places.branches.length > 1 || !v.branch);

  const submit = async (thenPost: boolean) => {
    let id = payment?.id ?? "";
    const ok = await form.submit(async ({ branch, partner, sales_rep, usual_rep, document_rep, cost_center, ...values }) => {
      const body = { ...values, ...(side === "customer" ? repBody(reps, { sales_rep, usual_rep, document_rep }, branch, payment?.sales_rep) : {}), ...(centers.length ? { cost_center: cost_center || null } : {}), partner: partner?.id, payment_type: type, is_refund: refund, ...(payment ? {} : { branch }) };
      id = (payment ? await api.patch<Payment>(`/accounting/payments/${id}/`, body) : await api.post<Payment>("/accounting/payments/", body)).id;
    });
    if (!ok) return;
    guard.allow();
    toast(t(payment ? "doc.saved" : "doc.created"));
    navigate(`/payments/${id}${invoice ? "?invoice=" + invoice.id : ""}`, { replace: true, state: thenPost ? { post: true } : null });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        {refund && <p className="note note--in">{t("pay.refund.note." + type)}</p>}
        {invoice && <p className="note note--in">{t("pay.forInvoice", { no: invoice.number, due: decimalText(invoice.due), cur })}</p>}
        <div className="form-grid">
          <PartyField session={session} side={side} value={v.partner} error={e.partner} onPick={(p) => set({ partner: { id: p.id, name: p.name }, sales_rep: null, usual_rep: p.sales_rep, document_rep: undefined })} />
          <NumberField label={t("pay.amount")} required suffix={cur} value={v.amount} error={e.amount} onChange={(amount) => set({ amount })} />
          <SelectField
            label={t("pay.method")}
            required
            value={v.payment_method}
            error={e.payment_method}
            options={[{ value: "cash", label: t("pay.m.cash") }, { value: "bank", label: t("pay.m.bank") }]}
            onChange={(x) => {
              const method = x as "cash" | "bank";
              // The account follows the method, unless another one was chosen on purpose.
              set({ payment_method: method, ...(v.account === accountFor(v.payment_method) ? { account: accountFor(method) } : {}) });
            }}
          />
          <SelectField label={t(type === "inbound" ? "pay.account.in" : "pay.account.out")} required value={v.account} error={e.account} placeholder={v.account ? undefined : t("ui.choose")} options={accounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} onChange={(account) => set({ account })} />
          <CenterField centers={centers} value={v.cost_center} error={e.cost_center} onChange={(cost_center) => set({ cost_center })} />
          {side === "customer" && <RepField reps={reps} branch={v.branch} choice={v} before={payment?.sales_rep ? { id: payment.sales_rep, name: payment.sales_rep_name ?? "" } : null} error={e.sales_rep} onChange={(sales_rep) => set({ sales_rep })} />}
          {pickBranch && <SelectField label={t("ui.branch")} required value={v.branch} error={e.branch} placeholder={v.branch ? undefined : t("ui.choose")} options={places.branches.map((b) => ({ value: b.id, label: b.name }))} onChange={(branch) => set({ branch })} />}
          <TextField label={t("sales.c.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
          <TextField label={t("pay.reference")} maxLength={100} value={v.reference} error={e.reference} hint={t("pay.reference.hint")} onChange={(reference) => set({ reference })} />
          <TextAreaField wide label={t("ui.notes")} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
        </div>
      </div>
      <div className="action-bar">
        <Submit label={t("doc.saveDraft")} busy={form.busy} />
        {can(session.user, "accounting.payment.post") && <button type="button" className="btn btn--outline" aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("doc.savePost")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(payment ? "/payments/" + payment.id : "/payments")}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
