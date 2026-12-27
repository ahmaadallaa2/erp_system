import { useCallback, useMemo, useState } from "react";
import { Select } from "../../components/Select";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { CheckField, SelectField, TextField, useForm, type Errors } from "../../components/ui/form";
import { PageShell } from "../../components/ui/PageShell";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { useToast } from "../../components/ui/Toast";
import { can, seesWholeCompany } from "../../lib/access";
import { api } from "../../lib/api";
import { useFilter } from "../../lib/filters";
import { useI18n } from "../../lib/i18n";
import { forget, refList, type Branch, type Warehouse } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../invoices/components/icons";
import { loadUsers, type AppUser } from "../settings/user";

const textOf = (w: Warehouse) => w.name + " " + w.code;

export function WarehousesPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const [branch, setBranch] = useFilter("branch");
  const keep = useCallback((w: Warehouse) => !branch || w.branch === branch, [branch]);
  const data = useWholeList<Warehouse>(useCallback(() => api.get<Warehouse[]>("/inventory/warehouses/"), []), textOf, keep, list);
  const { data: branches } = useRemote<Branch[]>(useCallback(() => refList("branches"), []), []);
  const branchName = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const [open, setOpen] = useState<{ warehouse: Warehouse | null } | null>(null);
  const [removing, setRemoving] = useState<Warehouse | null>(null);
  const whole = seesWholeCompany(session);
  // Everyone reads the names of all warehouses; writing needs access to the branch.
  const mine = (w: Warehouse) => whole || w.branch === session.user?.branch_id;
  const canEdit = can(session.user, "inventory.warehouse.edit");
  const canDelete = can(session.user, "inventory.warehouse.delete");
  const changed = () => {
    forget("warehouses");
    void data.reload();
  };

  const columns: Column<Warehouse>[] = [
    { key: "name", header: t("ui.name"), text: (w) => w.name, cell: (w) => <button type="button" className="row-link" onClick={() => setOpen({ warehouse: w })}>{w.name}</button> },
    { key: "code", header: t("ui.code"), width: 130, cell: (w) => <span className="num">{w.code}</span> },
    // A branch user reads only the name of the own branch.
    { key: "branch", header: t("ui.branch"), width: 200, text: (w) => branchName.get(w.branch) ?? "", cell: (w) => branchName.get(w.branch) ?? t("warehouses.otherBranch") },
    { key: "type", header: t("warehouses.type"), width: 160, cell: (w) => t("warehouses.t." + w.warehouse_type) },
    { key: "address", header: t("ui.address"), width: 200, text: (w) => w.address, cell: (w) => orBlank(w.address) },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (w) => <ActiveBadge active={w.is_active} /> },
  ];
  const add = can(session.user, "inventory.warehouse.create") && (
    <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ warehouse: null })}><PlusIcon />{t("warehouses.add")}</button>
  );

  return (
    <PageShell session={session} active="warehouses" title={t("nav.warehouses")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("warehouses.sub")}</p>
        {add}
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("warehouses.search")} />
        {branches.length > 1 && <Select value={branch} label={t("ui.branch") + ":"} options={[{ value: "", label: t("sales.all") }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} onChange={(b) => { setBranch(b); }} />}
      </div>
      <DataTable
        {...data}
        label={t("nav.warehouses")}
        columns={columns}
        rowKey={(w) => w.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== "" || branch !== ""}
        onClear={() => { list.setQuery(""); setBranch(""); }}
        empty={{ title: t("warehouses.empty.title"), body: t("warehouses.empty.body"), action: add }}
        actions={canEdit || canDelete ? (w) => mine(w) && <RowActions name={w.name} onEdit={canEdit ? () => setOpen({ warehouse: w }) : undefined} onDelete={canDelete ? () => setRemoving(w) : undefined} /> : undefined}
      />
      {open && <WarehouseDialog session={session} warehouse={open.warehouse} branches={branches} readOnly={open.warehouse !== null && !(canEdit && mine(open.warehouse))} onSaved={changed} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`/inventory/warehouses/${removing.id}/`} name={removing.name} body={t("warehouses.delete.body")} onDone={changed} onClose={() => setRemoving(null)} />}
    </PageShell>
  );
}

function WarehouseDialog({ session, warehouse, branches, readOnly, onSaved, onClose }: { session: Session; warehouse: Warehouse | null; branches: Branch[]; readOnly: boolean; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  // Only whoever manages users can read their names, so only they choose the keeper.
  const seesUsers = can(session.user, "users.user.manage");
  const { data: users } = useRemote<AppUser[]>(useCallback(() => (seesUsers ? loadUsers() : Promise.resolve([])), [seesUsers]), []);
  const choices = branches.filter((b) => b.is_active || b.id === warehouse?.branch);
  const form = useForm(
    {
      name: warehouse?.name ?? "",
      branch: warehouse?.branch ?? session.user?.branch_id ?? (choices.length === 1 ? choices[0].id : ""),
      warehouse_type: warehouse?.warehouse_type ?? "main",
      keeper: warehouse?.keeper ?? "",
      address: warehouse?.address ?? "",
      is_active: warehouse?.is_active ?? true,
    },
    (v) => {
      const e: Errors = {};
      if (!v.name.trim()) e.name = t("srv.required");
      if (!v.branch) e.branch = t("srv.branchRequired");
      return e;
    }
  );
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={warehouse ? warehouse.name : t("warehouses.new")}
      form={form}
      readOnly={readOnly}
      onSave={async ({ keeper, ...values }) => {
        const body = { ...values, ...(seesUsers ? { keeper: keeper || null } : {}) };
        const saved = warehouse ? await api.patch<Warehouse>(`/inventory/warehouses/${warehouse.id}/`, body) : await api.post<Warehouse>("/inventory/warehouses/", body);
        toast(t(warehouse ? "ui.saved" : "ui.created", { name: saved.name }));
        onSaved();
      }}
      onClose={onClose}
    >
      <TextField label={t("ui.name")} required maxLength={100} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <SelectField label={t("ui.branch")} required value={v.branch} error={e.branch} placeholder={v.branch ? undefined : t("ui.choose")} options={choices.length || !v.branch ? choices.map((b) => ({ value: b.id, label: b.name })) : []} onChange={(branch) => set({ branch })} />
      <SelectField label={t("warehouses.type")} required value={v.warehouse_type} options={(["main", "sub"] as const).map((x) => ({ value: x, label: t("warehouses.t." + x) }))} onChange={(x) => set({ warehouse_type: x as "main" | "sub" })} />
      {seesUsers && <SelectField label={t("warehouses.keeper")} value={v.keeper} error={e.keeper} placeholder={t("warehouses.keeper.none")} options={users.filter((u) => u.is_active || u.id === v.keeper).map((u) => ({ value: u.id, label: u.full_name || u.email }))} onChange={(keeper) => set({ keeper })} />}
      <TextField wide label={t("ui.address")} maxLength={255} value={v.address} error={e.address} onChange={(address) => set({ address })} />
      <CheckField wide label={t("ui.active")} hint={t("warehouses.active.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}
