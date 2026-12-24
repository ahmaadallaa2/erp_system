import { useCallback, useState } from "react";
import { ActiveBadge } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { CheckField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { forget, type Unit } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";

const textOf = (u: Unit) => u.name + " " + u.short_name;
const every = () => true;

/** Units of measure. All companies on the server share them, so only a system administrator deletes one. */
export function UnitsPanel({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const data = useWholeList<Unit>(useCallback(() => api.get<Unit[]>("/inventory/units/"), []), textOf, every, list);
  const [open, setOpen] = useState<{ unit: Unit | null } | null>(null);
  const [removing, setRemoving] = useState<Unit | null>(null);
  const canEdit = can(session.user, "inventory.unit.edit");
  const canDelete = can(session.user, "inventory.unit.delete");
  const changed = () => {
    forget("units");
    void data.reload();
  };

  const columns: Column<Unit>[] = [
    { key: "name", header: t("ui.name"), text: (u) => u.name, cell: (u) => (canEdit ? <button type="button" className="row-link" onClick={() => setOpen({ unit: u })}>{u.name}</button> : u.name) },
    { key: "short", header: t("units.short"), width: 200, cell: (u) => <bdi>{u.short_name}</bdi> },
    { key: "active", header: t("sales.c.status"), width: 160, cell: (u) => <ActiveBadge active={u.is_active} /> },
  ];
  const add = can(session.user, "inventory.unit.create") && (
    <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ unit: null })}><PlusIcon />{t("units.add")}</button>
  );

  return (
    <>
      {canEdit && <p className="acc-note">{t("units.shared")}</p>}
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("units.search")} />
        <span className="sales-filters__end">{add}</span>
      </div>
      <DataTable
        {...data}
        label={t("products.tab.units")}
        columns={columns}
        rowKey={(u) => u.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== ""}
        onClear={() => list.setQuery("")}
        empty={{ title: t("units.empty.title"), body: t("units.empty.body"), action: add }}
        actions={canEdit || canDelete ? (u) => <RowActions name={u.name} onEdit={canEdit ? () => setOpen({ unit: u }) : undefined} onDelete={canDelete ? () => setRemoving(u) : undefined} /> : undefined}
      />
      {open && <UnitDialog unit={open.unit} onSaved={changed} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`/inventory/units/${removing.id}/`} name={removing.name} body={t("units.delete.body")} onDone={changed} onClose={() => setRemoving(null)} />}
    </>
  );
}

function UnitDialog({ unit, onSaved, onClose }: { unit: Unit | null; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ name: unit?.name ?? "", short_name: unit?.short_name ?? "", is_active: unit?.is_active ?? true }, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    if (!v.short_name.trim()) e.short_name = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={unit ? unit.name : t("units.new")}
      form={form}
      size="sm"
      onSave={async (values) => {
        const saved = unit ? await api.patch<Unit>(`/inventory/units/${unit.id}/`, values) : await api.post<Unit>("/inventory/units/", values);
        toast(t(unit ? "ui.saved" : "ui.created", { name: saved.name }));
        onSaved();
      }}
      onClose={onClose}
    >
      <TextField wide label={t("ui.name")} required maxLength={50} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <TextField wide label={t("units.short")} required maxLength={10} value={v.short_name} error={e.short_name} hint={t("units.short.hint")} onChange={(short_name) => set({ short_name })} />
      <CheckField wide label={t("ui.active")} hint={t("units.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}
