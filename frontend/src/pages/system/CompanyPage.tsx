import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { TabList, tabPanelId } from "../../components/TabList";
import { ActiveBadge } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { Submit } from "../../components/ui/Dialog";
import { CheckField, FormAlert, NumberField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { RowActions } from "../../components/ui/RowActions";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { dayText, today } from "../../lib/dates";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../invoices/components/icons";
import { AdminsPanel } from "./AdminsPanel";
import { COMPANIES, CURRENCIES, type FiscalYear, type NextNumber, type SystemCompany } from "./system";

const TABS = ["details", "admins", "years", "numbers"] as const;
type Tab = (typeof TABS)[number];
const every = () => true;

/** One company, as the people who run the system see it: nothing of its documents or figures. */
export function CompanyPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const id = useParams().id!;
  const [url, setUrl] = useSearchParams();
  const tab: Tab = TABS.find((x) => x === url.get("tab")) ?? "details";
  const { status, data, forbidden, missing, reload } = useRemote<SystemCompany | null>(useCallback(() => api.get<SystemCompany>(COMPANIES + id + "/"), [id]), null, true);

  return (
    <PageShell session={session} active="system" title={data?.name ?? t("nav.system")} back={{ to: "/system/companies", label: t("sys.tab.companies") }}>
      {status === "error" ? (
        <ErrorState forbidden={forbidden} missing={missing} retry={reload} />
      ) : !data ? (
        <LoadingCard />
      ) : (
        <>
          <div className="sales-tabs sales-tabs--first">
            <TabList id="company" label={data.name} tabs={TABS.map((x) => ({ id: x, label: t("sys.co." + x) }))} value={tab} onChange={(x) => setUrl(x === "details" ? {} : { tab: x }, { replace: true })} />
          </div>
          <div role="tabpanel" id={tabPanelId("company")} aria-labelledby={"company-tab-" + tab}>
            {tab === "details" && <Details company={data} onSaved={reload} />}
            {tab === "admins" && <AdminsPanel session={session} company={id} />}
            {tab === "years" && <Years company={id} />}
            {tab === "numbers" && <Numbers company={id} />}
          </div>
        </>
      )}
    </PageShell>
  );
}

const FIELDS = ["name", "currency", "tax_number", "commercial_record", "phone", "email", "website", "address"] as const;
type DetailValues = Record<(typeof FIELDS)[number], string>;
const valuesOf = (company: SystemCompany) => Object.fromEntries(FIELDS.map((f) => [f, company[f] ?? ""])) as DetailValues;

function Details({ company, onSaved }: { company: SystemCompany; onSaved: () => Promise<void> }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm(valuesOf(company), (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e, reset } = form;
  useEffect(() => reset(valuesOf(company)), [company, reset]);
  const save = async (values: DetailValues) => {
    await api.patch(COMPANIES + company.id + "/", values);
    toast(t("company.saved"));
    await onSaved();
  };
  return (
    <form ref={form.formRef} className="panel" noValidate onSubmit={(ev) => { ev.preventDefault(); void form.submit(save); }}>
      <FormAlert text={form.formError} />
      <h2 className="panel__title">{t("company.legal")}</h2>
      <div className="form-grid">
        <TextField label={t("company.name")} required maxLength={255} value={v.name} error={e.name} onChange={(name) => set({ name })} />
        <SelectField label={t("sys.currency")} required disabled={company.currency_fixed} value={v.currency} error={e.currency} hint={t(company.currency_fixed ? "sys.currency.fixed" : "sys.currency.hint")} options={CURRENCIES.map((c) => ({ value: c, label: t("sys.cur." + c) }))} onChange={(currency) => set({ currency })} />
        <TextField label={t("partners.tax")} maxLength={50} value={v.tax_number} error={e.tax_number} onChange={(tax_number) => set({ tax_number })} />
        <TextField label={t("partners.cr")} maxLength={50} value={v.commercial_record} error={e.commercial_record} onChange={(commercial_record) => set({ commercial_record })} />
      </div>
      <h2 className="panel__title">{t("company.contact")}</h2>
      <div className="form-grid">
        <TextField label={t("ui.phone")} type="tel" maxLength={50} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
        <TextField label={t("ui.email")} type="email" value={v.email} error={e.email} onChange={(email) => set({ email })} />
        <TextField label={t("ui.website")} type="url" value={v.website} error={e.website} onChange={(website) => set({ website })} />
        <TextAreaField wide label={t("ui.address")} value={v.address} error={e.address} onChange={(address) => set({ address })} />
      </div>
      <div className="actions actions--panel"><Submit label={t("ui.save")} busy={form.busy} disabled={!form.dirty} /></div>
    </form>
  );
}

const yearText = (y: FiscalYear) => y.name;

function Years({ company }: { company: string }) {
  const { t, lang } = useI18n();
  const list = useListState();
  const path = COMPANIES + company + "/years/";
  const data = useWholeList<FiscalYear>(useCallback(() => api.get<FiscalYear[]>(path), [path]), yearText, every, list);
  const [open, setOpen] = useState<{ year: FiscalYear | null } | null>(null);
  const add = <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ year: null })}><PlusIcon />{t("sys.year.add")}</button>;
  const columns: Column<FiscalYear>[] = [
    { key: "name", header: t("ui.name"), cell: (y) => <button type="button" className="row-link" onClick={() => setOpen({ year: y })}><bdi>{y.name}</bdi></button> },
    { key: "from", header: t("sys.year.from"), width: 180, cell: (y) => dayText(y.start_date, lang) },
    { key: "to", header: t("sys.year.to"), width: 180, cell: (y) => dayText(y.end_date, lang) },
    { key: "closed", header: t("sales.c.status"), width: 130, cell: (y) => <ActiveBadge active={!y.is_closed} onKey="sys.year.open" offKey="sys.year.closed" /> },
  ];
  return (
    <>
      <p className="tab-note">{t("sys.year.hint")}</p>
      <div className="sales-filters"><span className="sales-filters__end">{add}</span></div>
      <DataTable
        {...data}
        label={t("sys.co.years")}
        columns={columns}
        rowKey={(y) => y.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={false}
        onClear={() => {}}
        empty={{ title: t("sys.year.empty.title"), body: t("sys.year.empty.body"), action: add }}
        actions={(y) => <RowActions name={y.name} onEdit={() => setOpen({ year: y })} />}
      />
      {open && <YearDialog year={open.year} path={path} onSaved={() => void data.reload()} onClose={() => setOpen(null)} />}
    </>
  );
}

function YearDialog({ year, path, onSaved, onClose }: { year: FiscalYear | null; path: string; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const now = today().slice(0, 4);
  const form = useForm({ name: year?.name ?? now, start_date: year?.start_date ?? now + "-01-01", end_date: year?.end_date ?? now + "-12-31", is_closed: year?.is_closed ?? false }, (v) => {
    const e: Errors = {};
    for (const key of ["name", "start_date", "end_date"] as const) if (!v[key].trim()) e[key] = t("srv.required");
    if (!e.start_date && !e.end_date && v.end_date < v.start_date) e.end_date = t("srv.year.order");
    return e;
  });
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={year ? year.name : t("sys.year.add")}
      form={form}
      onSave={async (values) => {
        if (year) await api.patch(`/system/years/${year.id}/`, values);
        else await api.post(path, values);
        toast(t(year ? "ui.saved" : "ui.created", { name: values.name }));
        onSaved();
      }}
      onClose={onClose}
    >
      <TextField wide label={t("ui.name")} required maxLength={100} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <TextField label={t("sys.year.from")} type="date" required value={v.start_date} error={e.start_date} onChange={(start_date) => set({ start_date })} />
      <TextField label={t("sys.year.to")} type="date" required value={v.end_date} error={e.end_date} onChange={(end_date) => set({ end_date })} />
      <CheckField wide label={t("sys.year.close")} hint={t("sys.year.close.hint")} checked={v.is_closed} onChange={(is_closed) => set({ is_closed })} />
    </RecordDialog>
  );
}

const numberText = (n: NextNumber) => n.branch_name + " " + n.text;

function Numbers({ company }: { company: string }) {
  const { t } = useI18n();
  const list = useListState();
  const path = COMPANIES + company + "/numbers/";
  const data = useWholeList<NextNumber>(useCallback(() => api.get<NextNumber[]>(path), [path]), numberText, every, list);
  const [open, setOpen] = useState<NextNumber | null>(null);
  const columns: Column<NextNumber>[] = [
    { key: "kind", header: t("sys.no.kind"), cell: (n) => <button type="button" className="row-link" onClick={() => setOpen(n)}>{t("sys.no.k." + n.kind)}</button> },
    { key: "branch", header: t("ui.branch"), text: (n) => n.branch_name, cell: (n) => n.branch_name },
    { key: "next", header: t("sys.no.next"), width: 200, cell: (n) => <span className="num">{n.text}</span> },
  ];
  return (
    <>
      <p className="tab-note">{t("sys.no.hint")}</p>
      <DataTable
        {...data}
        label={t("sys.co.numbers")}
        columns={columns}
        rowKey={(n) => n.branch + n.kind}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={false}
        onClear={() => {}}
        empty={{ title: t("branches.empty.title"), body: t("sys.no.empty") }}
        actions={(n) => <RowActions name={`${t("sys.no.k." + n.kind)}, ${n.branch_name}`} onEdit={() => setOpen(n)} />}
      />
      {open && <NumberDialog row={open} path={path} onSaved={() => void data.reload()} onClose={() => setOpen(null)} />}
    </>
  );
}

function NumberDialog({ row, path, onSaved, onClose }: { row: NextNumber; path: string; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ next: String(row.next) }, (v) => {
    const e: Errors = {};
    if (!/^\d{1,8}$/.test(v.next)) e.next = t("srv.number");
    else if (Number(v.next) < row.next) e.next = t("srv.number.taken", { 1: String(row.next) });
    return e;
  });
  return (
    <RecordDialog
      title={t("sys.no.k." + row.kind)}
      form={form}
      size="sm"
      onSave={async ({ next }) => {
        await api.put(path, { branch: row.branch, kind: row.kind, next: Number(next) });
        toast(t("sys.no.saved"));
        onSaved();
      }}
      onClose={onClose}
    >
      <p className="fld__hint fld--wide">{t("sys.no.now", { branch: row.branch_name, no: row.text })}</p>
      <NumberField wide label={t("sys.no.next")} required value={form.values.next} error={form.errors.next} hint={t("sys.no.next.hint")} onChange={(next) => form.set({ next })} />
    </RecordDialog>
  );
}
