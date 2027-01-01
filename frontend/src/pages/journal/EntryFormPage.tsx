import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { centerOptions, useCenters } from "../../components/documents/CenterField";
import { useLeaveGuard } from "../../components/documents/useLeaveGuard";
import { NoAccessPage } from "../../components/NoAccessPage";
import { Submit } from "../../components/ui/Dialog";
import { FormAlert, NumberInput, SelectField, SelectInput, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { Picker } from "../../components/ui/Picker";
import { TrashIcon } from "../../components/ui/RowActions";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, inputText, isDecimal, toCents } from "../../lib/decimal";
import { currencyLabel, foldSearch } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { apiPage } from "../../lib/paged";
import { refList, type Account, type Branch } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { PlusIcon } from "../invoices/components/icons";
import type { Partner } from "../partners/partner";
import type { Entry } from "./entry";

/** Accounts of customers and suppliers: a line on one of them names the partner. */
const PARTY = new Set(["1003", "2001"]);

interface Line {
  key: string;
  account: Account | null;
  partner: { id: string; name: string } | null;
  center: string;
  debit: string;
  credit: string;
}
interface Start {
  entry: Entry | null;
  accounts: Account[];
  branches: Branch[];
}

let counter = 0;
const emptyLine = (): Line => ({ key: "line-" + ++counter, account: null, partner: null, center: "", debit: "", credit: "" });
const isEmpty = (l: Line) => !l.account && !l.debit && !l.credit;
const cents = (value: string) => (isDecimal(value) ? toCents(value) : 0n);

/** As on the server: a line that only takes an amount out of "without a center", and gives it to one on the same account. */
function movesToCenter(lines: Line[], line: Line): boolean {
  const net = (given: boolean) => lines.filter((l) => l.account?.id === line.account?.id && !!l.center === given).reduce((sum, l) => sum + cents(l.debit) - cents(l.credit), 0n);
  const [without, given] = [net(false), net(true)];
  return without * given < 0n && without * without <= given * given;
}

/** Writes a manual journal entry (/journal/new) or changes its draft (/journal/:id/edit). */
export function EntryFormPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const { id } = useParams();
  const [start, setStart] = useState<Start | null>(null);
  const remote = useRemote<Start | null>(
    useCallback(async () => {
      const [entry, accounts, branches] = await Promise.all([id ? api.get<Entry>(`/accounting/journal-entries/${id}/`) : null, refList("accounts"), refList("branches")]);
      return { entry, accounts, branches };
    }, [id]),
    null
  );
  useEffect(() => {
    if (remote.data) setStart((s) => s ?? remote.data);
  }, [remote.data]);
  if (!can(session.user, `accounting.journal_entry.${id ? "edit" : "create"}`)) return <NoAccessPage session={session} active="journal" />;
  const no = start?.entry?.entry_number ?? "";
  return (
    <PageShell session={session} active="journal" title={id ? t("doc.edit", { no }) : t("je.new")} back={id ? { to: "/journal/" + id, label: t("doc.backTo", { no }) } : { to: "/journal", label: t("nav.journal") }}>
      {remote.status === "error" ? (
        <ErrorState forbidden={remote.forbidden} missing={remote.missing} retry={remote.reload} />
      ) : !start ? (
        <LoadingCard />
      ) : start.entry && (start.entry.status !== "draft" || !start.entry.is_manual) ? (
        <ErrorState message="doc.notDraft" />
      ) : (
        <EntryForm session={session} start={start} />
      )}
    </PageShell>
  );
}

function EntryForm({ session, start }: { session: Session; start: Start }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const toast = useToast();
  const cur = currencyLabel(t);
  const { entry, accounts, branches } = start;
  const wide = seesWholeCompany(session);
  const centers = useCenters(session);
  const form = useForm(
    {
      date: entry?.date ?? serverDay(),
      branch: entry?.branch ?? "",
      reference: entry?.reference ?? "",
      description: entry?.description ?? "",
      lines: entry
        ? entry.items.map((i): Line => ({
            key: i.id,
            account: accounts.find((a) => a.code === i.account_code) ?? null,
            partner: i.partner_id ? { id: i.partner_id, name: i.partner_name ?? "" } : null,
            center: i.cost_center ?? "",
            debit: toCents(i.debit) ? inputText(i.debit) : "",
            credit: toCents(i.credit) ? inputText(i.credit) : "",
          }))
        : [emptyLine(), emptyLine()],
    },
    (v) => {
      const e: Errors = {};
      if (!v.date) e.date = t("srv.date");
      if (!v.description.trim()) e.description = t("srv.required");
      const used = v.lines.filter((l) => !isEmpty(l));
      if (used.length < 2) e["lines." + v.lines[0].key] = t("je.line.two");
      for (const l of used) {
        const at = "lines." + l.key;
        if (!l.account) e[at] = t("je.line.account");
        else if (PARTY.has(l.account.code) && !l.partner) e[at] = t("je.line.partner");
        else if (l.account.requires_cost_center && !l.center && !movesToCenter(used, l)) e[at] = t("cc.needed");
        else if ([l.debit, l.credit].some((x) => x && !isDecimal(x)) || cents(l.debit) > 0n === cents(l.credit) > 0n) e[at] = t("je.line.amount");
      }
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  const guard = useLeaveGuard(form.dirty);
  const change = (key: string, part: Partial<Line>) => set({ lines: v.lines.map((l) => (l.key === key ? { ...l, ...part } : l)) });
  const total = (side: "debit" | "credit") => v.lines.reduce((sum, l) => sum + cents(l[side]), 0n);
  const gap = total("debit") - total("credit");

  const findAccount = async (query: string) => {
    const q = foldSearch(query);
    return accounts.filter((a) => foldSearch(a.code + " " + a.name).includes(q)).map((a) => ({ id: a.id, label: a.name, hint: <span className="num">{a.code}</span>, data: a }));
  };
  const findPartner = async (query: string) => {
    const page = await apiPage<Partner>("/partners/partners/", "", { search: query, is_active: "true" }, 1);
    return page.results.map((p) => ({ id: p.id, label: p.name, hint: <span className="num">{p.code}</span>, data: p }));
  };

  const submit = async (thenPost: boolean) => {
    let id = entry?.id ?? "";
    const ok = await form.submit(async (x) => {
      const body = {
        date: x.date,
        branch: x.branch || null,
        reference: x.reference,
        description: x.description,
        items: x.lines.filter((l) => !isEmpty(l)).map((l) => ({ account: l.account?.id, partner: l.partner?.id ?? null, cost_center: l.center || null, debit: l.debit || "0", credit: l.credit || "0" })),
      };
      id = (entry ? await api.put<Entry>(`/accounting/journal-entries/${id}/`, body) : await api.post<Entry>("/accounting/journal-entries/", body)).id;
    });
    if (!ok) return;
    guard.allow();
    toast(t(entry ? "doc.saved" : "doc.created"));
    navigate("/journal/" + id, { replace: true, state: thenPost ? { post: true } : null });
  };

  return (
    <form ref={form.formRef} noValidate onSubmit={(ev) => { ev.preventDefault(); void submit(false); }}>
      <div className="panel">
        <FormAlert text={form.formError} />
        <div className="form-grid">
          <TextField label={t("acc.c.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
          {wide && <SelectField label={t("ui.branch")} value={v.branch} error={e.branch} options={[{ value: "", label: t("je.company") }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} onChange={(branch) => set({ branch })} />}
          <TextField label={t("acc.c.ref")} maxLength={100} value={v.reference} error={e.reference} onChange={(reference) => set({ reference })} />
          <TextAreaField wide required label={t("ui.description")} value={v.description} error={e.description} onChange={(description) => set({ description })} />
        </div>
      </div>
      <div className="panel">
        <h2 className="panel__title">{t("doc.lines")}</h2>
        <div className="lines lines--entry">
          <table aria-label={t("doc.lines")}>
            <thead>
              <tr>
                <th scope="col">{t("acc.c.account")}</th>
                <th scope="col">{t("acc.c.partner")}</th>
                {centers.length > 0 && <th scope="col">{t("cc.one")}</th>}
                <th scope="col" className="lines__price">{t("acc.c.debit")} ({cur})</th>
                <th scope="col" className="lines__price">{t("acc.c.credit")} ({cur})</th>
                <th scope="col" className="lines__del"><span className="sr-only">{t("sales.c.actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {v.lines.map((l, i) => {
                const n = i + 1;
                const error = e["lines." + l.key];
                const party = l.account !== null && PARTY.has(l.account.code);
                return (
                  <tr key={l.key}>
                    <td data-label={t("acc.c.account")} className="lines__product">
                      <Picker value={l.account ? `${l.account.code} ${l.account.name}` : ""} label={t("je.line.n.account", { n })} search={findAccount} invalid={Boolean(error)} placeholder={t("je.line.account.ph")} onPick={(o) => change(l.key, { account: o.data, partner: PARTY.has(o.data.code) ? l.partner : null })} />
                      {error && <p className="fld__error">{error}</p>}
                    </td>
                    <td data-label={t("acc.c.partner")}><Picker value={l.partner?.name ?? ""} label={t("je.line.n.partner", { n })} search={findPartner} disabled={!party} placeholder={party ? t("je.line.partner.ph") : undefined} onPick={(o) => change(l.key, { partner: { id: o.id, name: o.data.name } })} /></td>
                    {centers.length > 0 && <td data-label={t("cc.one")}><SelectInput aria-label={t("je.line.n.center", { n })} value={l.center} placeholder={t("cc.none")} options={centerOptions(centers, l.center, t("cc.closed"))} onChange={(center) => change(l.key, { center })} /></td>}
                    <td data-label={t("acc.c.debit")}><NumberInput aria-label={t("je.line.n.debit", { n })} aria-invalid={error ? true : undefined} value={l.debit} onChange={(debit) => change(l.key, { debit, ...(debit ? { credit: "" } : {}) })} /></td>
                    <td data-label={t("acc.c.credit")}><NumberInput aria-label={t("je.line.n.credit", { n })} aria-invalid={error ? true : undefined} value={l.credit} onChange={(credit) => change(l.key, { credit, ...(credit ? { debit: "" } : {}) })} /></td>
                    <td className="lines__del"><button type="button" className="icon-btn icon-btn--danger" aria-label={t("doc.line.remove", { n })} title={t("doc.line.remove", { n })} onClick={() => set({ lines: v.lines.length > 2 ? v.lines.filter((x) => x.key !== l.key) : v.lines.map((x) => (x.key === l.key ? emptyLine() : x)) })}><TrashIcon /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button type="button" className="btn btn--outline lines__add" onClick={() => set({ lines: [...v.lines, emptyLine()] })}><PlusIcon />{t("doc.line.add")}</button>
        </div>
        <dl className="facts facts--dialog" aria-live="polite">
          <div><dt>{t("acc.c.debit")}</dt><dd><span className="num">{decimalText(total("debit"))}</span> {cur}</dd></div>
          <div><dt>{t("acc.c.credit")}</dt><dd><span className="num">{decimalText(total("credit"))}</span> {cur}</dd></div>
          <div><dt>{t("je.gap")}</dt><dd className={gap === 0n ? undefined : "warn-text"}>{gap === 0n ? t("je.balanced") : <><span className="num">{decimalText(gap < 0n ? -gap : gap)}</span> {cur}</>}</dd></div>
        </dl>
      </div>
      <div className="action-bar">
        <Submit label={t("doc.saveDraft")} busy={form.busy} />
        {can(session.user, "accounting.journal_entry.post") && <button type="button" className="btn btn--outline" disabled={gap !== 0n || total("debit") === 0n} aria-disabled={form.busy || undefined} onClick={() => !form.busy && void submit(true)}>{t("doc.savePost")}</button>}
        <button type="button" className="btn btn--plain" onClick={() => navigate(entry ? "/journal/" + entry.id : "/journal")}>{t("ui.cancel")}</button>
      </div>
      {guard.dialog}
    </form>
  );
}
