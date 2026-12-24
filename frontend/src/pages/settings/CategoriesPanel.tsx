import { useCallback, useMemo, useState } from "react";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { CheckField, SelectField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { categoryChoices, categoryTree, type CategoryRow } from "../../lib/categories";
import { useI18n } from "../../lib/i18n";
import { forget, type Category } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";

const textOf = (r: CategoryRow) => r.category.name;
const every = () => true;

export function CategoriesPanel({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const data = useWholeList<CategoryRow>(useCallback(async () => categoryTree(await api.get<Category[]>("/inventory/categories/")), []), textOf, every, list);
  const all = useMemo(() => data.all.map((r) => r.category), [data.all]);
  const [open, setOpen] = useState<{ category: Category | null } | null>(null);
  const [removing, setRemoving] = useState<Category | null>(null);
  const canEdit = can(session.user, "inventory.category.edit");
  const canDelete = can(session.user, "inventory.category.delete");
  const changed = () => {
    forget("categories");
    void data.reload();
  };

  const columns: Column<CategoryRow>[] = [
    {
      key: "name",
      header: t("ui.name"),
      // The indent shows the parent; a search leaves parents out, so it is flat then.
      cell: ({ category: c, depth }) => (
        <span style={{ paddingInlineStart: list.query ? 0 : depth * 24 }}>
          {canEdit ? <button type="button" className="row-link" onClick={() => setOpen({ category: c })}><bdi>{c.name}</bdi></button> : <bdi>{c.name}</bdi>}
        </span>
      ),
    },
    { key: "parent", header: t("categories.parent"), width: 220, cell: ({ category: c }) => orBlank(all.find((x) => x.id === c.parent)?.name) },
    { key: "description", header: t("ui.description"), width: 280, text: ({ category: c }) => c.description ?? "", cell: ({ category: c }) => orBlank(c.description) },
    { key: "active", header: t("sales.c.status"), width: 130, cell: ({ category: c }) => <ActiveBadge active={c.is_active} /> },
  ];
  const add = can(session.user, "inventory.category.create") && (
    <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ category: null })}><PlusIcon />{t("categories.add")}</button>
  );

  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("categories.search")} />
        <span className="sales-filters__end">{add}</span>
      </div>
      <DataTable
        {...data}
        label={t("settings.tab.categories")}
        columns={columns}
        rowKey={(r) => r.category.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== ""}
        onClear={() => list.setQuery("")}
        empty={{ title: t("categories.empty.title"), body: t("categories.empty.body"), action: add }}
        actions={canEdit || canDelete ? ({ category: c }) => <RowActions name={c.name} onEdit={canEdit ? () => setOpen({ category: c }) : undefined} onDelete={canDelete ? () => setRemoving(c) : undefined} /> : undefined}
      />
      {open && <CategoryDialog category={open.category} all={all} onSaved={changed} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`/inventory/categories/${removing.id}/`} name={removing.name} body={t("categories.delete.body")} onDone={changed} onClose={() => setRemoving(null)} />}
    </>
  );
}

/** The category itself and everything under it: none of them can be its parent. */
function branchOf(id: string | undefined, all: Category[]): Set<string> {
  const ids = new Set<string>(id ? [id] : []);
  for (const { category } of categoryTree(all)) if (category.parent && ids.has(category.parent)) ids.add(category.id);
  return ids;
}

function CategoryDialog({ category, all, onSaved, onClose }: { category: Category | null; all: Category[]; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ name: category?.name ?? "", parent: category?.parent ?? "", description: category?.description ?? "", is_active: category?.is_active ?? true }, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  const own = branchOf(category?.id, all);
  return (
    <RecordDialog
      title={category ? category.name : t("categories.new")}
      form={form}
      size="sm"
      onSave={async (values) => {
        const body = { ...values, name: values.name.trim(), parent: values.parent || null };
        const saved = category ? await api.patch<Category>(`/inventory/categories/${category.id}/`, body) : await api.post<Category>("/inventory/categories/", body);
        toast(t(category ? "ui.saved" : "ui.created", { name: saved.name }));
        onSaved();
      }}
      onClose={onClose}
    >
      <TextField wide label={t("ui.name")} required maxLength={100} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <SelectField wide label={t("categories.parent")} value={v.parent} error={e.parent} placeholder={t("categories.top")} options={categoryChoices(all.filter((c) => !own.has(c.id)), v.parent)} onChange={(parent) => set({ parent })} />
      <TextAreaField wide label={t("ui.description")} value={v.description} error={e.description} onChange={(description) => set({ description })} />
      <CheckField wide label={t("ui.active")} hint={t("categories.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}
