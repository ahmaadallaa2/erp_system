import { useCallback, useState } from "react";
import { api } from "../../lib/api";
import { intText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { forget, type Named } from "../../lib/refData";
import { useListState, useWholeList } from "../../lib/useList";
import { PlusIcon } from "../../pages/invoices/components/icons";
import { ActiveBadge } from "./badges";
import { DataTable, type Column } from "./DataTable";
import { DeleteDialog } from "./DeleteDialog";
import { CheckField, TextField, useForm, type Errors } from "./form";
import { RecordDialog } from "./RecordDialog";
import { RowActions } from "./RowActions";
import { SearchBox } from "./SearchBox";
import { useToast } from "./Toast";

const LISTS = {
  productDetails: { path: "/inventory/product-attributes/", texts: "detail", count: (r: Named) => r.product_count },
  partnerCategories: { path: "/partners/categories/", texts: "pcat", count: (r: Named) => r.partner_count },
} as const;
const textOf = (r: Named) => r.name;
const every = () => true;

/** A short list of names that the company writes itself. Its texts start with `texts` in the dictionary. */
export function NamesPanel({ list: name, edits }: { list: keyof typeof LISTS; edits: boolean }) {
  const { t } = useI18n();
  const { path, texts, count } = LISTS[name];
  const list = useListState();
  const data = useWholeList<Named>(useCallback(() => api.get<Named[]>(path), [path]), textOf, every, list);
  const [open, setOpen] = useState<{ row: Named | null } | null>(null);
  const [removing, setRemoving] = useState<Named | null>(null);
  const changed = () => {
    forget(name);
    void data.reload();
  };
  const columns: Column<Named>[] = [
    { key: "name", header: t("ui.name"), text: (r) => r.name, cell: (r) => (edits ? <button type="button" className="row-link" onClick={() => setOpen({ row: r })}>{r.name}</button> : r.name) },
    { key: "count", header: t(texts + ".count"), width: 180, end: true, cell: (r) => <span className="num">{intText(count(r) ?? 0)}</span> },
    { key: "active", header: t("sales.c.status"), width: 150, cell: (r) => <ActiveBadge active={r.is_active} /> },
  ];
  const add = edits && <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ row: null })}><PlusIcon />{t(texts + ".new")}</button>;
  return (
    <>
      <p className="tab-note">{t(texts + ".sub")}</p>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t(texts + ".search")} />
        <span className="sales-filters__end">{add}</span>
      </div>
      <DataTable
        {...data}
        label={t(texts + ".many")}
        columns={columns}
        rowKey={(r) => r.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== ""}
        onClear={() => list.setQuery("")}
        empty={{ title: t(texts + ".empty.title"), body: t(texts + ".empty.body"), action: add }}
        actions={edits ? (r) => <RowActions name={r.name} onEdit={() => setOpen({ row: r })} onDelete={() => setRemoving(r)} /> : undefined}
      />
      {open && <NameDialog row={open.row} path={path} title={t(texts + ".new")} onSaved={changed} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`${path}${removing.id}/`} name={removing.name} body={t(texts + ".delete.body")} onDone={changed} onClose={() => setRemoving(null)} />}
    </>
  );
}

function NameDialog({ row, path, title, onSaved, onClose }: { row: Named | null; path: string; title: string; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ name: row?.name ?? "", is_active: row?.is_active ?? true }, (v): Errors => (v.name.trim() ? {} : { name: t("srv.required") }));
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={row?.name ?? title}
      form={form}
      size="sm"
      onSave={async (values) => {
        const saved = row ? await api.patch<Named>(`${path}${row.id}/`, values) : await api.post<Named>(path, values);
        toast(t(row ? "ui.saved" : "ui.created", { name: saved.name }));
        onSaved();
      }}
      onClose={onClose}
    >
      <TextField wide label={t("ui.name")} required maxLength={80} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <CheckField wide label={t("ui.active")} hint={t("names.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}
