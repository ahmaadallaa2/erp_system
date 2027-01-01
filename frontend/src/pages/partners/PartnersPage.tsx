import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Select } from "../../components/Select";
import { TabList, tabPanelId } from "../../components/TabList";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { NamesPanel } from "../../components/ui/NamesPanel";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { can } from "../../lib/access";
import { decimalText } from "../../lib/decimal";
import { useFilter } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { refList, type Named } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { ImportLink } from "../import/ImportLink";
import { useListState, usePagedList } from "../../lib/useList";
import { PlusIcon } from "../invoices/components/icons";
import { PartnerDialog } from "./PartnerDialog";
import type { Partner } from "./partner";

const TABS = ["all", "customers", "suppliers", "categories"] as const;
type Tab = (typeof TABS)[number];
type ListTab = Exclude<Tab, "categories">;
const PATHS: Record<ListTab, string> = {
  all: "/partners/partners/",
  customers: "/partners/partners/customers/",
  suppliers: "/partners/partners/suppliers/",
};

/** Customers and suppliers in one list: a partner can be both. */
export function PartnersPage({ session }: { session: Session }) {
  const { t } = useI18n();
  // The tab and a search are in the address, because the menu and the quick search link to them.
  const [tab, setTab] = useFilter<Tab>("tab", "all", TABS);
  const tabs = <div className="sales-tabs"><TabList id="partners" label={t("nav.partners")} tabs={TABS.map((id) => ({ id, label: t("partners.tab." + id) }))} value={tab} onChange={setTab} /></div>;
  return (
    <PageShell session={session} active="partners" title={t("nav.partners")}>
      {tab === "categories" ? (
        <>
          <div className="sales-intro"><p className="sales-intro__sub">{t("partners.sub")}</p></div>
          {tabs}
          <div role="tabpanel" id={tabPanelId("partners")} aria-labelledby="partners-tab-categories"><NamesPanel list="partnerCategories" edits={can(session.user, "partners.partner.edit")} /></div>
        </>
      ) : <Partners session={session} tab={tab} setTab={setTab} tabs={tabs} />}
    </PageShell>
  );
}

function Partners({ session, tab, setTab, tabs }: { session: Session; tab: ListTab; setTab: (tab: Tab) => void; tabs: ReactNode }) {
  const { t } = useI18n();
  const list = useListState();
  const [active, setActive] = useFilter("active");
  const [category, setCategory] = useFilter("category");
  const [stopped, setStopped] = useFilter("stopped");
  const { data: categories } = useRemote<Named[]>(useCallback(() => refList("partnerCategories"), []), []);
  const params = useMemo(() => ({ is_active: active || undefined, category: category || undefined, sales_stopped: (tab !== "suppliers" && stopped) || undefined }), [active, category, stopped, tab]);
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
    { key: "rep", header: t("rep.one"), extra: true, cell: (p) => p.sales_rep_name },
    { key: "category", header: t("products.category"), extra: true, cell: (p) => p.category_name },
    { key: "balance", header: `${t("partners.balance")} (${currencyLabel(t)})`, width: 170, end: true, cell: (p) => <span className="num">{decimalText(p.current_balance)}</span> },
    { key: "active", header: t("sales.c.status"), width: 130, out: (p) => t(p.sales_stopped ? "stop.short" : p.is_active ? "ui.active" : "ui.inactive"), cell: (p) => (p.is_active && p.sales_stopped ? <ActiveBadge active={false} offKey="stop.short" /> : <ActiveBadge active={p.is_active} />) },
  ];
  const add = canCreate && (
    <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ partner: null })}><PlusIcon />{t("partners.add")}</button>
  );

  return (
    <>
      <div className="sales-intro">
        <p className="sales-intro__sub">{t("partners.sub")}</p>
        {add && <div className="btn-pair"><ImportLink kind="partners" />{add}</div>}
      </div>
      {tabs}
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("partners.search")} />
        <Select value={active} label={t("inv.status")} options={[{ value: "", label: t("sales.all") }, { value: "true", label: t("ui.active") }, { value: "false", label: t("ui.inactive") }]} onChange={(x) => { setActive(x); }} />
        {categories.length > 0 && <Select value={category} label={t("products.category") + ":"} options={[{ value: "", label: t("sales.all") }, ...categories.map((c) => ({ value: c.id, label: c.name }))]} onChange={setCategory} />}
        {tab !== "suppliers" && <Select value={stopped} label={t("stop.filter")} options={[{ value: "", label: t("sales.all") }, { value: "true", label: t("stop.short") }, { value: "false", label: t("stop.not") }]} onChange={setStopped} />}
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
          filtered={list.query !== "" || active !== "" || category !== "" || stopped !== "" || tab !== "all"}
          onClear={() => { list.setQuery(""); setActive(""); setCategory(""); setStopped(""); setTab("all"); }}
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
    </>
  );
}
