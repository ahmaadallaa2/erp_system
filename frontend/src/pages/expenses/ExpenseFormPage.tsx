import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { CenterField, useCenters } from "../../components/documents/CenterField";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { usePlaces } from "../../components/documents/usePlaces";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { CheckField, FormAlert, NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { inputText, isDecimal, quantityText, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Account } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { useVat } from "../../lib/vat";
import { serverDay } from "../dashboard/viewsApi";
import { isMoney } from "../payments/payment";
import { EXPENSES, EXPENSES_PATH, type Expense } from "./expense";

/** Accounts that documents post to by themselves: the cost of goods, and the rounding of purchases. */
const NOT_SPENT = new Set(["5001", "5003"]);

interface Start {
  expense: Expense | null;
  accounts: Account[];
}

/** Records an expense (/expenses/new) or changes a draft (/expenses/:id/edit). */
export function ExpenseFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id } = useParams();
  const places = usePlaces(session, false);
  const [start, setStart] = useState<Start | null>(null);
  const remote = useRemote<Start | null>(
    useCallback(async () => {
      const [expense, accounts] = await Promise.all([id ? api.get<Expense>(`${EXPENSES_PATH}${id}/`) : null, refList("accounts")]);
      return { expense, accounts };
    }, [id]),
    null
  );
  useEffect(() => {
    if (remote.data) setStart((s) => s ?? remote.data);
  }, [remote.data]);
  if (!can(session.user, `accounting.expense.${id ? "edit" : "create"}`)) return <NoAccessPage session={session} active="expenses" />;
  const no = start?.expense?.number ?? "";
  return (
    <PageShell session={session} active="expenses" title={id ? t("doc.edit", { no }) : t("exp.new")} back={id ? { to: `${EXPENSES}/${id}`, label: t("doc.backTo", { no }) } : { to: EXPENSES, label: t("nav.expenses") }}>
      {remote.status === "error" || places.status === "error" ? (
        <ErrorState forbidden={remote.forbidden || places.forbidden} missing={remote.missing} retry={() => { void remote.reload(); void places.reload(); }} />
      ) : !start || places.status !== "ready" ? (
        <LoadingCard />
      ) : start.expense && start.expense.status !== "draft" ? (
        <ErrorState message="doc.notDraft" />
      ) : places.branches.length === 0 ? (
        <ErrorState message="doc.noBranch" />
      ) : (
        <ExpenseForm session={session} start={start} places={places} />
      )}
    </PageShell>
  );
}

function ExpenseForm({ session, start, places }: { session: Session; start: Start; places: ReturnType<typeof usePlaces> }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const { expense, accounts } = start;
  const kinds = accounts.filter((a) => a.account_type === "expense" && !NOT_SPENT.has(a.code));
  const money = accounts.filter(isMoney);
  const asksCenter = (id: string) => accounts.some((a) => a.id === id && a.requires_cost_center);
  const option = (a: Account) => ({ value: a.id, label: `${a.code} ${a.name}` });
  const form = useForm(
    {
      branch: expense?.branch ?? places.defaultBranch,
      account: expense?.account ?? (kinds.length === 1 ? kinds[0].id : ""),
      paid_from: expense?.paid_from ?? money.find((a) => a.code === "1002")?.id ?? "",
      amount: inputText(expense?.amount),
      date: expense?.date ?? serverDay(),
      payee: expense?.payee ?? "",
      reference: expense?.reference ?? "",
      cost_center: expense?.cost_center ?? "",
      has_vat: expense?.has_vat ?? false,
      notes: expense?.notes ?? "",
    },
    (v) => {
      const e: Errors = {};
      if (!v.branch) e.branch = t("srv.branchRequired");
      if (!v.account) e.account = t("srv.required");
      if (!v.paid_from) e.paid_from = t("srv.cashAccount");
      if (!isDecimal(v.amount) || toCents(v.amount) === 0n) e.amount = t("srv.amount");
      if (!v.date) e.date = t("srv.date");
      if (!v.cost_center && asksCenter(v.account)) e.cost_center = t("cc.needed");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const centers = useCenters(session);
  const vat = useVat();
  const guard = useLeaveGuard(form.dirty);
  const pickBranch = !expense && seesWholeCompany(session) && (places.branches.length > 1 || !v.branch);
  const choose = (value: string) => (value ? undefined : t("ui.choose"));

  const submit = async (thenPost: boolean) => {
    let id = expense?.id ?? "";
    const ok = await form.submit(async ({ branch, cost_center, ...rest }) => {
      const values = { ...rest, ...(centers.length ? { cost_center: cost_center || null } : {}) };
      id = (expense ? await api.patch<Expense>(`${EXPENSES_PATH}${id}/`, values) : await api.post<Expense>(EXPENSES_PATH, { ...values, branch })).id;
    });
    if (!ok) return;
    guard.allow();
    toast(t(expense ? "doc.saved" : "doc.created"));
    navigate(`${EXPENSES}/${id}`, { replace: true, state: thenPost ? { post: true } : null });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        <div className="form-grid">
          <SelectField label={t("exp.account")} required value={v.account} error={e.account} placeholder={choose(v.account)} hint={can(session.user, "accounting.account.create") ? t("exp.account.hint") : undefined} options={kinds.map(option)} onChange={(account) => set({ account })} />
          <NumberField label={t("pay.amount")} required suffix={currencyLabel(t)} value={v.amount} error={e.amount} onChange={(amount) => set({ amount })} />
          <SelectField label={t("exp.from")} required value={v.paid_from} error={e.paid_from} placeholder={choose(v.paid_from)} options={money.map(option)} onChange={(paid_from) => set({ paid_from })} />
          {pickBranch && <SelectField label={t("ui.branch")} required value={v.branch} error={e.branch} placeholder={choose(v.branch)} options={places.branches.map((b) => ({ value: b.id, label: b.name }))} onChange={(branch) => set({ branch })} />}
          <TextField label={t("sales.c.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
          <TextField label={t("exp.payee")} maxLength={255} value={v.payee} error={e.payee} onChange={(payee) => set({ payee })} />
          <TextField label={t("pay.reference")} maxLength={100} value={v.reference} error={e.reference} hint={t("exp.reference.hint")} onChange={(reference) => set({ reference })} />
          <CenterField centers={centers} required={asksCenter(v.account)} value={v.cost_center} error={e.cost_center} onChange={(cost_center) => set({ cost_center })} />
          {vat.registered && <CheckField wide label={t("vat.expense")} hint={t("vat.expense.hint", { rate: quantityText(vat.rate) })} checked={v.has_vat} onChange={(has_vat) => set({ has_vat })} />}
          <TextAreaField wide label={t("ui.notes")} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
        </div>
      </div>
      <div className="action-bar">
        <Submit label={t("doc.saveDraft")} busy={form.busy} />
        {can(session.user, "accounting.expense.post") && <button type="button" className="btn btn--outline" aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("doc.savePost")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(expense ? `${EXPENSES}/${expense.id}` : EXPENSES)}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
