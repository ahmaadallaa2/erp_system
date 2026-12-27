import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { FormAlert, NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Account } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { isMoney } from "../payments/payment";
import { at, KINDS, MOVES, OWNERS, type Kind, type Movement, type OwnerRow, type OwnersSummary } from "./owner";

interface Start {
  move: Movement | null;
  owners: OwnerRow[];
  accounts: Account[];
}

/** Money that an owner pays in or takes out (/owners/movements/new, or a waiting one at /owners/movements/:id/edit). */
export function MoveFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id } = useParams();
  const [start, setStart] = useState<Start | null>(null);
  const remote = useRemote<Start | null>(
    useCallback(async () => {
      const [move, summary, accounts] = await Promise.all([id ? api.get<Movement>(at(MOVES, id)) : null, api.get<OwnersSummary>(at(OWNERS)), refList("accounts")]);
      return { move, owners: summary.owners, accounts: accounts.filter(isMoney) };
    }, [id]),
    null
  );
  useEffect(() => {
    if (remote.data) setStart((s) => s ?? remote.data);
  }, [remote.data]);
  if (!can(session.user, "owners.movement.create")) return <NoAccessPage session={session} active="ownerMoves" />;
  const no = start?.move?.number ?? "";
  return (
    <PageShell session={session} active="ownerMoves" title={id ? t("doc.edit", { no }) : t("own.move.new")} back={id ? { to: `${MOVES}/${id}`, label: t("doc.backTo", { no }) } : { to: MOVES, label: t("nav.owners.moves") }}>
      {remote.status === "error" ? <ErrorState forbidden={remote.forbidden} missing={remote.missing} retry={remote.reload} /> : !start ? <LoadingCard /> : start.move && start.move.status !== "draft" ? <ErrorState message="doc.notDraft" /> : <MoveForm session={session} start={start} />}
    </PageShell>
  );
}

function MoveForm({ session, start }: { session: Session; start: Start }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const [url] = useSearchParams();
  const { move, owners, accounts } = start;
  const cur = currencyLabel(t);
  const form = useForm(
    {
      owner: move?.owner ?? url.get("owner") ?? (owners.length === 1 ? owners[0].id : ""),
      kind: move?.kind ?? KINDS.find((k) => k === url.get("kind")) ?? ("capital_in" as Kind),
      amount: inputText(move?.amount ?? url.get("amount") ?? undefined),
      date: move?.date ?? serverDay(),
      account: move?.account ?? accounts.find((a) => a.code === "1001")?.id ?? "",
      notes: move?.notes ?? "",
    },
    (v) => {
      const e: Errors = {};
      if (!v.owner) e.owner = t("srv.required");
      if (!v.account) e.account = t("srv.cashAccount");
      if (!isDecimal(v.amount) || toCents(v.amount) === 0n) e.amount = t("srv.amount");
      if (!v.date) e.date = t("srv.date");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const guard = useLeaveGuard(form.dirty);
  const owner = owners.find((o) => o.id === v.owner);
  const choose = (value: string) => (value ? undefined : t("ui.choose"));
  const money = (value: string) => `${decimalText(value)} ${cur}`;

  /** What the owner has now, for the kind of movement that is written. */
  const now = owner && (v.kind === "capital_in" ? t("own.move.left", { n: money(owner.left) }) : v.kind === "capital_out" ? t("own.move.paid", { n: money(owner.paid) }) : t(toCents(owner.balance) < 0n ? "own.move.owes" : "own.move.owed", { n: money(owner.balance.replace("-", "")) }));
  const over = owner && v.kind === "withdrawal" && isDecimal(v.amount) && toCents(v.amount) > toCents(owner.balance);

  const submit = async (thenApprove: boolean) => {
    let id = move?.id ?? "";
    const ok = await form.submit(async (values) => {
      id = (move ? await api.patch<Movement>(at(MOVES, id), values) : await api.post<Movement>(at(MOVES), values)).id;
    });
    if (!ok) return;
    guard.allow();
    toast(t(move ? "doc.saved" : "own.move.sent"));
    navigate(`${MOVES}/${id}`, { replace: true, state: thenApprove ? { approve: true } : null });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        <div className="form-grid">
          <SelectField label={t("own.owner")} required value={v.owner} error={e.owner} placeholder={choose(v.owner)} options={owners.map((o) => ({ value: o.id, label: o.name }))} onChange={(value) => set({ owner: value })} />
          <SelectField label={t("own.kind")} required value={v.kind} hint={t("own.k." + v.kind + ".hint")} options={KINDS.map((k) => ({ value: k, label: t("own.k." + k) }))} onChange={(value) => set({ kind: value as Kind })} />
          <NumberField label={t("pay.amount")} required suffix={cur} value={v.amount} error={e.amount} hint={now} onChange={(amount) => set({ amount })} />
          <SelectField label={t(v.kind === "capital_in" || v.kind === "deposit" ? "own.move.into" : "own.move.from")} required value={v.account} error={e.account} placeholder={choose(v.account)} options={accounts.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))} onChange={(account) => set({ account })} />
          <TextField label={t("sales.c.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
          <TextAreaField wide label={t("ui.notes")} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
        </div>
        {over && <p className="note note--in">{t("own.move.over")}</p>}
      </div>
      <div className="action-bar">
        <Submit label={t("own.send")} busy={form.busy} />
        {can(session.user, "owners.movement.approve") && <button type="button" className="btn btn--outline" aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("own.sendApprove")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(move ? `${MOVES}/${move.id}` : MOVES)}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
