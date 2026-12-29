import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { SearchBox } from "../../components/ui/SearchBox";
import { useToast } from "../../components/ui/Toast";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { useListState, useWholeList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { COMPANIES, CURRENCIES, type Currency, type SystemCompany } from "./system";

const textOf = (c: SystemCompany) => [c.name, c.tax_number, c.commercial_record].join(" ");
const every = () => true;
const load = () => api.get<SystemCompany[]>(COMPANIES);

/** Every company on this server. */
export function CompaniesPanel() {
  const { t } = useI18n();
  const list = useListState();
  const data = useWholeList<SystemCompany>(load, textOf, every, list);
  const [adding, setAdding] = useState(false);
  const add = <button type="button" className="btn btn--primary btn--new" onClick={() => setAdding(true)}><PlusIcon />{t("sys.company.add")}</button>;

  const columns: Column<SystemCompany>[] = [
    { key: "name", header: t("ui.name"), text: (c) => c.name, cell: (c) => <Link className="row-link" to={"/system/companies/" + c.id}>{c.name}</Link> },
    { key: "tax", header: t("partners.tax"), width: 190, cell: (c) => orBlank(c.tax_number && <span className="num">{c.tax_number}</span>) },
    { key: "cr", header: t("partners.cr"), width: 160, cell: (c) => orBlank(c.commercial_record && <span className="num">{c.commercial_record}</span>) },
    { key: "currency", header: t("sys.currency"), width: 100, cell: (c) => <span className="num">{c.currency}</span> },
    { key: "branches", header: t("settings.tab.branches"), width: 110, end: true, cell: (c) => <span className="num">{c.branches}</span>, out: (c) => c.branches },
    { key: "users", header: t("sys.c.users"), width: 160, end: true, cell: (c) => <span className="num">{c.users}</span>, out: (c) => c.users },
  ];

  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("sys.company.search")} />
        <span className="sales-filters__end">{add}</span>
      </div>
      <DataTable
        {...data}
        label={t("sys.tab.companies")}
        columns={columns}
        rowKey={(c) => c.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== ""}
        onClear={() => list.setQuery("")}
        empty={{ title: t("sys.company.empty.title"), body: t("sys.company.empty.body"), action: add }}
      />
      {adding && <NewCompanyDialog onClose={() => setAdding(false)} />}
    </>
  );
}

/** A company with its first branch and the person who runs it, so it can start at once. */
function NewCompanyDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const form = useForm({ name: "", tax_number: "", commercial_record: "", currency: "SAR" as Currency, branch_name: t("sys.branch.main"), admin_name: "", admin_email: "", admin_password: "" }, (v) => {
    const e: Errors = {};
    for (const key of ["name", "branch_name", "admin_name", "admin_email", "admin_password"] as const) if (!v[key].trim()) e[key] = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const save = useCallback(
    async (values: typeof v) => {
      const company = await api.post<SystemCompany>(COMPANIES, values);
      toast(t("ui.created", { name: company.name }));
      navigate("/system/companies/" + company.id);
    },
    [navigate, toast, t]
  );
  return (
    <RecordDialog title={t("sys.company.new")} form={form} onSave={save} onClose={onClose} size="lg">
      <TextField wide label={t("company.name")} required maxLength={255} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <SelectField wide label={t("sys.currency")} required value={v.currency} error={e.currency} hint={t("sys.currency.hint")} options={CURRENCIES.map((c) => ({ value: c, label: t("sys.cur." + c) }))} onChange={(c) => set({ currency: c as Currency })} />
      <TextField label={t("partners.tax")} maxLength={50} value={v.tax_number} error={e.tax_number} onChange={(tax_number) => set({ tax_number })} />
      <TextField label={t("partners.cr")} maxLength={50} value={v.commercial_record} error={e.commercial_record} onChange={(commercial_record) => set({ commercial_record })} />
      <TextField wide label={t("sys.branch.first")} required maxLength={255} value={v.branch_name} error={e.branch_name} hint={t("sys.branch.first.hint")} onChange={(branch_name) => set({ branch_name })} />
      <h3 className="panel__title fld--wide">{t("sys.admin.first")}</h3>
      <TextField wide label={t("users.fullName")} required maxLength={255} value={v.admin_name} error={e.admin_name} onChange={(admin_name) => set({ admin_name })} />
      <TextField label={t("ui.email")} type="email" required value={v.admin_email} error={e.admin_email} hint={t("users.email.hint")} onChange={(admin_email) => set({ admin_email })} />
      <TextField label={t("login.password")} type="password" autoComplete="new-password" required value={v.admin_password} error={e.admin_password} hint={t("users.password.hint")} onChange={(admin_password) => set({ admin_password })} />
    </RecordDialog>
  );
}
