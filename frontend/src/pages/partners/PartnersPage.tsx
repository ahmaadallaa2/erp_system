import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { Select } from "../../components/Select";
import { TabList, tabPanelId } from "../../components/TabList";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { ImportLink } from "../import/ImportLink";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { PartnerDialog } from "./PartnerDialog";
import type { Partner } from "./partner";

const TABS = ["all", "customers", "suppliers"] as const;
type Tab = (typeof TABS)[number];
const PATHS: Record<Tab, string> = {
  all: "/partners/partners/",
  customers: "/partners/partners/customers/",
  suppliers: "/partners/partners/suppliers/",
};

/** Customers and suppliers in one list: a partner can be both. */
export function PartnersPage({ session }: { session: Session }) {
  const { t } = useI18n();
  // The tab and a search are in the address, because the menu and the quick search link to them.
  const [url, setUrl] = useSearchParams();
  const list = useListState(url.get("q") ?? "");
  const tab = TABS.find((x) => x === url.get("tab")) ?? "all";
  const [listed, setListed] = useState(tab);
  if (listed !== tab) {
    setListed(tab);
    list.setPage(1);
  }
  const [active, setActive] = useState("");
  const params = useMemo(() => ({ is_active: active || undefined }), [active]);
  const data = usePagedList<Partner>(PATHS[tab], params, list);
  /** The open form: a partner, or null for a new one. */
  const [open, setOpen] = useState<{ partner: Partner | null } | null>(null);
  const [removing, setRemoving] = useState<Partner | null>(null);
  const canCreate = can(session.user, "partners.partner.create");
  const canEdit = can(session.user, "partners.partner.edit");
  const canDelete = can(session.user, "partners.partner.delete");

  const columns: Column<Partner>[] = [
    { key: "name", header: t("ui.name"), text: (p) => p.name, cell: (p) => <button type="button" className="row-link" onClick={() => setOpen({ partner: p })}>{p.name}</button> },
    { key: "code", header: t("ui.code"), width: 130, cell: (p) => <span className="num">{p.code}</span> },
    { key: "type", header: t("partners.type"), width: 130, cell: (p) => t("partners.t." + p.partner_type) },
    { key: "phone", header: t("ui.phone"), width: 150, cell: (p) => orBlank((p.phone || p.mobile) && <span className="num">{p.phone || p.mobile}</span>) },
    { key: "mobile", header: t("partners.mobile"), extra: true, cell: (p) => p.mobile },
    { key: "email", header: t("ui.email"), extra: true, cell: (p) => p.email },
    { key: "tax", header: t("partners.tax"), extra: true, cell: (p) => p.tax_number },
    { key: "city", header: t("partners.city"), extra: true, cell: (p) => p.city },
    { key: "address", header: t("ui.address"), extra: true, cell: (p) => p.address },
    { key: "balance", header: `${t("partners.balance")} (${currencyLabel(t)})`, width: 170, end: true, cell: (p) => <span className="num">{decimalText(p.current_balance)}</span> },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (p) => <ActiveBadge active={p.is_active} /> },
  ];
  const add = canCreate && (
    <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ partner: null })}><PlusIcon />{t("partners.add")}</button>
  );

  return (
    <PageShell session={session} active="partners" title={t("nav.partners")}>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("partners.sub")}</p>
        {add && <div className="btn-pair"><ImportLink kind="partners" />{add}</div>}
      </div>
      <div className="sales-tabs">
        <TabList id="partners" label={t("nav.partners")} tabs={TABS.map((id) => ({ id, label: t("partners.tab." + id) }))} value={tab} onChange={(id) => setUrl(id === "all" ? {} : { tab: id }, { replace: true })} />
      </div>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("partners.search")} />
        <Select value={active} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, { value: "true", label: t("ui.active") }, { value: "false", label: t("ui.inactive") }]} onChange={(x) => { setActive(x); list.setPage(1); }} />
      </div>
      <div role="tabpanel" id={tabPanelId("partners")} aria-labelledby={"partners-tab-" + tab}>
        <DataTable
          {...data}
          label={t("nav.partners")}
          columns={columns}
          rowKey={(p) => p.id}
          page={list.page}
          onPage={list.setPage}
          retry={data.reload}
          filtered={list.query !== "" || active !== "" || tab !== "all"}
          onClear={() => { list.setQuery(""); setActive(""); setUrl({}, { replace: true }); }}
          empty={{ title: t("partners.empty.title"), body: t("partners.empty.body"), action: add }}
          actions={canEdit || canDelete ? (p) => <RowActions name={p.name} onEdit={canEdit ? () => setOpen({ partner: p }) : undefined} onDelete={canDelete ? () => setRemoving(p) : undefined} /> : undefined}
        />
      </div>
      {open && (
        <PartnerDialog
          partner={open.partner}
          start={{ partner_type: tab === "suppliers" ? "supplier" : "customer" }}
          readOnly={open.partner !== null && !canEdit}
          onSaved={() => void data.reload()}
          onClose={() => setOpen(null)}
        />
      )}
      {removing && <DeleteDialog path={`/partners/partners/${removing.id}/`} name={removing.name} body={t("partners.delete.body")} onDone={() => void data.reload()} onClose={() => setRemoving(null)} />}
    </PageShell>
  );
}
