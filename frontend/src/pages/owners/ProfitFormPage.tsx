import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { FormAlert, NumberField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { queryString, useSettled } from "../../lib/paged";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { ProfitSplit } from "./ProfitSplit";
import { at, PROFITS, type Distribution, type Proposal } from "./owner";
import "../../components/ui/stage.css";
import "./owners.css";

/** Divides the profit of a period (/owners/distributions/new), or changes one that waits. */
export function ProfitFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id } = useParams();
  const remote = useRemote<Distribution | null>(useCallback(async () => (id ? api.get<Distribution>(at(PROFITS, id)) : null), [id]), null);
  if (!can(session.user, "owners.distribution.create")) return <NoAccessPage session={session} active="profitSplit" />;
  const no = remote.data?.number ?? "";
  return (
    <PageShell session={session} active="profitSplit" title={id ? t("doc.edit", { no }) : t("own.divide")} back={id ? { to: `${PROFITS}/${id}`, label: t("doc.backTo", { no }) } : { to: PROFITS, label: t("nav.owners.profits") }}>
      {remote.status === "error" ? <ErrorState forbidden={remote.forbidden} missing={remote.missing} retry={remote.reload} /> : remote.status === "loading" ? <LoadingCard /> : remote.data && remote.data.status !== "draft" ? <ErrorState message="doc.notDraft" /> : <ProfitForm session={session} doc={remote.data} />}
    </PageShell>
  );
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

/** Periods people divide by, up to today. */
function periods(today: string): { key: string; start: string; end: string }[] {
  const [y, m] = today.split("-").map(Number);
  const quarter = Math.floor((m - 1) / 3) * 3;
  return [
    { key: "lastMonth", start: iso(y, m - 2, 1), end: iso(y, m - 1, 0) },
    { key: "lastQuarter", start: iso(y, quarter - 3, 1), end: iso(y, quarter, 0) },
    { key: "thisYear", start: iso(y, 0, 1), end: today },
    { key: "lastYear", start: iso(y - 1, 0, 1), end: iso(y, 0, 0) },
  ];
}

function ProfitForm({ session, doc }: { session: Session; doc: Distribution | null }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const today = serverDay();
  const choices = periods(today);
  const cur = currencyLabel(t);
  const form = useForm(
    { period_start: doc?.period_start ?? choices[2].start, period_end: doc?.period_end ?? choices[2].end, amount: inputText(doc?.amount), date: doc?.date ?? today, notes: doc?.notes ?? "" },
    (v) => {
      const e: Errors = {};
      for (const field of ["period_start", "period_end", "date"] as const) if (!v[field]) e[field] = t("srv.date");
      if (!isDecimal(v.amount) || toCents(v.amount) === 0n) e.amount = t("srv.amount");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const guard = useLeaveGuard(form.dirty);
  const [plan, setPlan] = useState<Proposal | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const { period_start: start, period_end: end } = v;
  const amount = useSettled(v.amount, 250);

  // The server divides, so that what is shown is what will be saved.
  useEffect(() => {
    if (!start || !end) return;
    let left = false;
    const asked = isDecimal(amount) && amount && toCents(amount) > 0n ? amount : undefined;
    api
      .get<Proposal>(at(PROFITS) + "preview/" + queryString({ period_start: start, period_end: end, amount: asked }))
      .then((p) => {
        if (left) return;
        setPlan(p);
        setWhy(null);
      })
      .catch((error: unknown) => {
        if (left) return;
        setPlan(null);
        setWhy(errorText(t, error));
      });
    return () => {
      left = true;
    };
  }, [start, end, amount, t]);

  const over = plan && isDecimal(v.amount) && toCents(v.amount) > toCents(plan.available);
  const nothing = plan && toCents(plan.available) <= 0n;

  const submit = async (thenApprove: boolean) => {
    let id = doc?.id ?? "";
    const ok = await form.submit(async (values) => {
      id = (doc ? await api.put<Distribution>(at(PROFITS, id), values) : await api.post<Distribution>(at(PROFITS), values)).id;
    });
    if (!ok) return;
    guard.allow();
    toast(t(doc ? "doc.saved" : "own.move.sent"));
    navigate(`${PROFITS}/${id}`, { replace: true, state: thenApprove ? { approve: true } : null });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        <h2 className="panel__title">{t("own.period")}</h2>
        <div className="chips-row">
          {choices.map((c) => <button key={c.key} type="button" className="chip" aria-pressed={c.start === start && c.end === end} onClick={() => set({ period_start: c.start, period_end: c.end, amount: "" })}>{t("own.p." + c.key)}</button>)}
        </div>
        <div className="form-grid">
          <TextField label={t("ui.from")} type="date" required value={start} error={e.period_start} onChange={(period_start) => set({ period_start })} />
          <TextField label={t("ui.to")} type="date" required value={end} error={e.period_end} onChange={(period_end) => set({ period_end })} />
        </div>
      </div>
      {why ? (
        <p className="note note--in" role="status">{why}</p>
      ) : (
        plan && (
          <div className="panel profit-plan">
            <dl className="facts">
              <div><dt>{t("own.netProfit")}</dt><dd><span className="num">{decimalText(plan.net_profit)}</span> {cur}</dd></div>
              {toCents(plan.earlier) > 0n && <div><dt>{t("own.earlier")}</dt><dd><span className="num">{decimalText(plan.earlier)}</span> {cur}</dd></div>}
              <div><dt>{t("own.available")}</dt><dd className={nothing ? "warn-text" : undefined}><span className="num">{decimalText(plan.available)}</span> {cur}</dd></div>
            </dl>
            {nothing ? (
              <p className="note note--in">{t("own.nothing")}</p>
            ) : (
              <>
                <div className="form-grid">
                  <NumberField label={t("own.amount")} required suffix={cur} value={v.amount} error={e.amount ?? (over ? t("srv.own.available", { 1: decimalText(plan.available) }) : undefined)} hint={toCents(plan.available) < toCents(plan.net_profit) ? t("own.available.less") : t("own.amount.hint")} onChange={(value) => set({ amount: value })} />
                  <div className="fld fld--end"><button type="button" className="btn btn--outline" onClick={() => set({ amount: inputText(minimum(plan.available, plan.net_profit)) })}>{t("own.all")}</button></div>
                </div>
                {!over && (
                  <>
                    <h2 className="panel__title">{t(v.amount ? "own.parts" : "own.parts.all")}</h2>
                    <ProfitSplit lines={plan.lines} />
                  </>
                )}
              </>
            )}
          </div>
        )
      )}
      <div className="panel">
        <div className="form-grid">
          <TextField label={t("own.day")} type="date" required value={v.date} error={e.date} hint={t("own.day.hint")} onChange={(date) => set({ date })} />
          <TextAreaField wide label={t("ui.notes")} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
        </div>
      </div>
      <div className="action-bar">
        <Submit label={t("own.send")} busy={form.busy} disabled={!plan || !!nothing} />
        {can(session.user, "owners.distribution.approve") && plan && !nothing && <button type="button" className="btn btn--outline" aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("own.sendApprove")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(doc ? `${PROFITS}/${doc.id}` : PROFITS)}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}

const minimum = (a: string, b: string): string => (toCents(a) < toCents(b) ? a : b);
