import { useCallback, useState } from "react";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { CheckField, TextAreaField, TextField, useForm, type Errors } from "../../components/ui/form";
import { RecordDialog } from "../../components/ui/RecordDialog";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { forget, type Branch } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, useWholeList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";

const textOf = (b: Branch) => b.name + " " + b.code;
const every = () => true;

/** Branches are closed, never deleted: their documents stay. */
export function BranchesPanel({ session }: { session: Session }) {
  const { t } = useI18n();
  const list = useListState();
  const data = useWholeList<Branch>(useCallback(() => api.get<Branch[]>("/branches/"), []), textOf, every, list);
  const [open, setOpen] = useState<{ branch: Branch | null } | null>(null);
  const canEdit = can(session.user, "core.branch.edit");

  const columns: Column<Branch>[] = [
    { key: "name", header: t("ui.name"), text: (b) => b.name, cell: (b) => (canEdit ? <button type="button" className="row-link" onClick={() => setOpen({ branch: b })}>{b.name}</button> : b.name) },
    { key: "code", header: t("ui.code"), width: 130, cell: (b) => <span className="num">{b.code}</span> },
    { key: "phone", header: t("ui.phone"), width: 170, cell: (b) => orBlank(b.phone && <span className="num">{b.phone}</span>) },
    { key: "address", header: t("ui.address"), width: 260, text: (b) => b.address ?? "", cell: (b) => orBlank(b.address) },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (b) => <ActiveBadge active={b.is_active} onKey="branches.open" offKey="branches.closed" /> },
  ];

  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("branches.search")} />
        <span className="sales-filters__end">
          {can(session.user, "core.branch.create") && <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ branch: null })}><PlusIcon />{t("branches.add")}</button>}
        </span>
      </div>
      <DataTable
        {...data}
        label={t("settings.tab.branches")}
        columns={columns}
        rowKey={(b) => b.id}
        page={list.page}
        onPage={list.setPage}
        retry={data.reload}
        filtered={list.query !== ""}
        onClear={() => list.setQuery("")}
        empty={{ title: t("branches.empty.title"), body: t("branches.empty.body") }}
        actions={canEdit ? (b) => <RowActions name={b.name} onEdit={() => setOpen({ branch: b })} /> : undefined}
      />
      {open && <BranchDialog branch={open.branch} onSaved={() => { forget("branches"); void data.reload(); }} onClose={() => setOpen(null)} />}
    </>
  );
}

function BranchDialog({ branch, onSaved, onClose }: { branch: Branch | null; onSaved: () => void; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const form = useForm({ name: branch?.name ?? "", phone: branch?.phone ?? "", address: branch?.address ?? "", is_active: branch?.is_active ?? true }, (v) => {
    const e: Errors = {};
    if (!v.name.trim()) e.name = t("srv.required");
    return e;
  });
  const { values: v, set, errors: e } = form;
  return (
    <RecordDialog
      title={branch ? branch.name : t("branches.new")}
      form={form}
      size="sm"
      onSave={async (values) => {
        const saved = branch ? await api.patch<Branch>(`/branches/${branch.id}/`, values) : await api.post<Branch>("/branches/", values);
        toast(t(branch ? "ui.saved" : "ui.created", { name: saved.name }));
        onSaved();
      }}
      onClose={onClose}
    >
      <TextField wide label={t("ui.name")} required maxLength={255} value={v.name} error={e.name} onChange={(name) => set({ name })} />
      <TextField wide label={t("ui.phone")} type="tel" maxLength={50} value={v.phone} error={e.phone} onChange={(phone) => set({ phone })} />
      <TextAreaField wide label={t("ui.address")} value={v.address} error={e.address} onChange={(address) => set({ address })} />
      <CheckField wide label={t("branches.open")} hint={t("branches.open.hint")} checked={v.is_active} onChange={(is_active) => set({ is_active })} />
    </RecordDialog>
  );
}
