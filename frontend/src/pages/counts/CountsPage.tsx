import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { usePlaces } from "../../components/documents/usePlaces";
import { Select } from "../../components/Select";
import { nextSort, type SortState } from "../../components/SortHeader";
import { orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { categoryChoices } from "../../lib/categories";
import { useI18n } from "../../lib/i18n";
import { refList, type Category } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { serverDay } from "../dashboard/viewsApi";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { COUNTS, COUNTS_PATH, type CountRow, type StockCount } from "./count";

export function CountsPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const list = useListState();
  const [status, setStatus] = useState("");
  const [adding, setAdding] = useState(false);
  const [sort, setSort] = useState<SortState<string>>({ key: "date", dir: "desc" });
  const params = useMemo(() => ({ status: status || undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [status, sort]);
  const data = usePagedList<CountRow>(COUNTS_PATH, params, list);

  const columns: Column<CountRow>[] = [
    { key: "no", header: t("cnt.no"), width: 140, sort: "number", cell: (c) => <Link className="row-link" to={`${COUNTS}/${c.id}`}><span className="num">{c.number}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 160, sort: "date", cell: (c) => isoDateText(c.date, lang) },
    { key: "warehouse", header: t("inv.c.branch"), text: (c) => c.warehouse_name, cell: (c) => c.warehouse_name },
    { key: "category", header: t("cnt.category"), cell: (c) => (c.category_name ? <bdi>{c.category_name}</bdi> : t("cnt.everything")) },
    { key: "by", header: t("cnt.by"), cell: (c) => orBlank(c.created_by_name && <bdi>{c.created_by_name}</bdi>) },
    { key: "status", header: t("sales.c.status"), width: 130, cell: (c) => <StatusBadge voucher status={c.status} /> },
  ];
  const add = can(session.user, "inventory.stock_count.create") && <button type="button" className="btn btn--primary btn--new" onClick={() => setAdding(true)}><PlusIcon />{t("cnt.new")}</button>;

  return (
    <PageShell session={session} active="counts" title={t("nav.counts")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("cnt.sub")}</p>
        {add}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("cnt.search")} />
        <Select value={status} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, { value: "draft", label: t("sales.tab.draft") }, { value: "posted", label: t("status.v.posted") }]} onChange={(x) => { setStatus(x); list.setPage(1); }} />
      </div>
      <DataTable
        {...data}
        label={t("nav.counts")}
        columns={columns}
        rowKey={(c) => c.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || status !== ""}
        onClear={() => { list.setQuery(""); setStatus(""); }}
        empty={{ title: t("cnt.empty.title"), body: t("cnt.empty.body"), action: add }}
        sort={sort}
        onSort={(key) => { setSort((s) => nextSort(s, key, "desc")); list.setPage(1); }}
      />
      {adding && <NewCount session={session} onClose={() => setAdding(false)} />}
    </PageShell>
  );
}

function NewCount({ session, onClose }: { session: Session; onClose: () => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const places = usePlaces(session);
  const { data: categories } = useRemote<Category[]>(useCallback(() => refList("categories"), []), []);
  const form = useForm({ warehouse: "", category: "", date: serverDay(), notes: "" }, (v) => {
    const e: Errors = {};
    if (!v.warehouse && !places.defaultWarehouse(places.defaultBranch)) e.warehouse = t("doc.warehouse.required");
    if (!v.date) e.date = t("srv.date");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const warehouse = v.warehouse || places.defaultWarehouse(places.defaultBranch);
  const several = places.branches.length > 1;
  return (
    <RecordDialog
      title={t("cnt.new")}
      form={form}
      saveLabel={t("cnt.begin")}
      onClose={onClose}
      onSave={async (values) => {
        const made = await api.post<StockCount>(COUNTS_PATH, { ...values, warehouse, category: values.category || null });
        navigate(`${COUNTS}/${made.id}`);
      }}
    >
      <SelectField label={t("inv.c.branch")} required value={warehouse} error={e.warehouse} placeholder={warehouse ? undefined : t("ui.choose")} options={places.warehouses.map((w) => ({ value: w.id, label: several ? `${w.name} (${w.branch_name})` : w.name }))} onChange={(x) => set({ warehouse: x })} />
      <SelectField label={t("cnt.category")} value={v.category} error={e.category} options={[{ value: "", label: t("cnt.everything") }, ...categoryChoices(categories)]} onChange={(category) => set({ category })} />
      <TextField label={t("cnt.date")} type="date" required value={v.date} error={e.date} onChange={(date) => set({ date })} />
      <TextAreaField wide label={t("ui.notes")} value={v.notes} error={e.notes} onChange={(notes) => set({ notes })} />
    </RecordDialog>
  );
}
