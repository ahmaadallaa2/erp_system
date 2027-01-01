import { useCallback, useMemo, useState, type ReactNode } from "react";
import { usePriceLevels } from "../../components/documents/prices";
import { Select } from "../../components/Select";
import { nextSort } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { ActiveBadge, orBlank } from "../../components/ui/badges";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DeleteDialog } from "../../components/ui/DeleteDialog";
import { Modal } from "../../components/ui/Dialog";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { ErrorState, LoadingCard } from "../../components/ui/states";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import { decimalText, quantityText } from "../../lib/decimal";
import { useFilter, useSort } from "../../lib/filters";
import { momentText } from "../../lib/dates";
import { currencyLabel, intText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { forget, type PriceLevel } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useListState, usePagedList } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { PlusIcon } from "../invoices/components/icons";
import { ChangeTab } from "./ChangeTab";
import { LevelDialog, PriceDialog } from "./PriceDialogs";
import { CHANGES_PATH, LEVELS_PATH, LISTS, type ChangeRow, type Owner, type PriceChange, type PriceRow } from "./price";

const TABS = ["levels", "prices", "customers", "change", "history"] as const;
type Tab = (typeof TABS)[number];

/** Price levels, the prices on them, prices agreed with one customer, and changing many prices at once. */
export function PricesPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const edits = can(session.user, "sales.price_list.create");
  const tabs = TABS.filter((id) => id !== "change" || edits);
  const [tab, setTab] = useFilter<Tab>("tab", "levels", tabs);
  const top = (text: string, action?: ReactNode) => (
    <>
      <div className="sales-intro"><p className="sales-intro__sub">{text}</p>{action}</div>
      <div className="sales-tabs"><TabList id="prices" label={t("nav.prices")} tabs={tabs.map((id) => ({ id, label: t("price.tab." + id) }))} value={tab} onChange={setTab} /></div>
    </>
  );
  return (
    <PageShell session={session} active="prices" title={t("nav.prices")}>
      {tab === "levels" && <Levels edits={edits} top={top} />}
      {tab === "prices" && <Prices key="level" session={session} owner="level" edits={edits} top={top} />}
      {tab === "customers" && <Prices key="customer" session={session} owner="customer" edits={edits} top={top} />}
      {tab === "change" && <>{top(t("price.change.sub"))}<Panel tab="change"><ChangeTab session={session} onApplied={() => setTab("history")} /></Panel></>}
      {tab === "history" && <History top={top} />}
    </PageShell>
  );
}

interface ViewProps {
  top: (text: string, action?: ReactNode) => ReactNode;
}

const Panel = ({ tab, children }: { tab: Tab; children: ReactNode }) => <div role="tabpanel" id={tabPanelId("prices")} aria-labelledby={"prices-tab-" + tab}>{children}</div>;

function Levels({ edits, top }: ViewProps & { edits: boolean }) {
  const { t } = useI18n();
  const list = useListState();
  const [sort, setSort] = useSort("name");
  const data = usePagedList<PriceLevel>(LEVELS_PATH, useMemo(() => ({ ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [sort]), list);
  const [open, setOpen] = useState<{ level: PriceLevel | null } | null>(null);
  const [removing, setRemoving] = useState<PriceLevel | null>(null);
  const changed = () => {
    forget("priceLevels");
    void data.reload();
  };
  const columns: Column<PriceLevel>[] = [
    { key: "name", header: t("ui.name"), sort: "name", text: (l) => l.name, cell: (l) => (edits ? <button type="button" className="row-link" onClick={() => setOpen({ level: l })}>{l.name}</button> : l.name) },
    { key: "prices", header: t("price.count"), width: 150, end: true, cell: (l) => <span className="num">{intText(l.price_count)}</span> },
    { key: "customers", header: t("partners.tab.customers"), width: 150, end: true, cell: (l) => <span className="num">{intText(l.customer_count)}</span> },
    { key: "active", header: t("sales.c.status"), width: 130, cell: (l) => <ActiveBadge active={l.is_active} /> },
  ];
  const add = edits && <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ level: null })}><PlusIcon />{t("price.level.new")}</button>;
  return (
    <>
      {top(t("price.levels.sub"), add)}
      <div className="sales-filters"><SearchBox value={list.query} onChange={list.setQuery} label={t("price.level.search")} /></div>
      <Panel tab="levels">
        <DataTable {...data} label={t("price.tab.levels")} columns={columns} rowKey={(l) => l.id} page={list.page} onPage={list.setPage} retry={data.reload} filtered={list.query !== ""} onClear={() => list.setQuery("")} sort={sort} onSort={(key) => setSort((s) => nextSort(s, key, "asc"))} empty={{ title: t("price.levels.empty.title"), body: t("price.levels.empty.body"), action: add }} actions={edits ? (l) => <RowActions name={l.name} onEdit={() => setOpen({ level: l })} onDelete={() => setRemoving(l)} /> : undefined} />
      </Panel>
      {open && <LevelDialog level={open.level} onSaved={changed} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`${LEVELS_PATH}${removing.id}/`} name={removing.name} body={t("price.level.delete.body")} onDone={changed} onClose={() => setRemoving(null)} />}
    </>
  );
}

function Prices({ session, owner, edits, top }: ViewProps & { session: Session; owner: Owner; edits: boolean }) {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const { path, tab } = LISTS[owner];
  const list = useListState();
  const levels = usePriceLevels(session);
  const [level, setLevel] = useFilter("level");
  const [sort, setSort] = useSort("product");
  const params = useMemo(() => ({ level: owner === "level" ? level || undefined : undefined, ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [owner, level, sort]);
  const data = usePagedList<PriceRow>(path, params, list);
  const [open, setOpen] = useState<{ row: PriceRow | null } | null>(null);
  const [removing, setRemoving] = useState<PriceRow | null>(null);
  const ownerOf = (r: PriceRow) => r.level_name ?? r.customer_name ?? "";
  const columns: Column<PriceRow>[] = [
    { key: "product", header: t("sales.dlg.c.product"), sort: "product", text: (r) => r.product_name, cell: (r) => (edits ? <button type="button" className="row-link" onClick={() => setOpen({ row: r })}><bdi>{r.product_name}</bdi></button> : r.product_name) },
    { key: "code", header: t("ui.code"), width: 140, extra: true, cell: (r) => <span className="num">{r.product_sku}</span> },
    { key: "unit", header: t("products.unit"), width: 130, cell: (r) => <bdi>{r.unit_name}</bdi> },
    { key: owner, header: t(owner === "level" ? "price.level" : "doc.customer"), width: 210, sort: owner, text: ownerOf, cell: ownerOf },
    { key: "price", header: `${t("sales.dlg.c.price")} (${cur})`, width: 150, end: true, sort: "price", cell: (r) => <strong className="num">{decimalText(r.price)}</strong> },
    { key: "usual", header: `${t("price.usual")} (${cur})`, width: 160, end: true, cell: (r) => <span className="num">{decimalText(r.usual_price)}</span> },
  ];
  const ready = owner === "customer" || levels.length > 0;
  const add = edits && ready && <button type="button" className="btn btn--primary btn--new" onClick={() => setOpen({ row: null })}><PlusIcon />{t("price.new")}</button>;
  return (
    <>
      {top(t(owner === "level" ? "price.prices.sub" : "price.customers.sub"), add)}
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t(owner === "level" ? "price.search" : "price.search.customers")} />
        {owner === "level" && levels.length > 0 && <Select value={level} label={t("price.level") + ":"} options={[{ value: "", label: t("sales.all") }, ...levels.map((l) => ({ value: l.id, label: l.name }))]} onChange={setLevel} />}
      </div>
      <Panel tab={tab}>
        <DataTable {...data} label={t("price.tab." + tab)} columns={columns} rowKey={(r) => r.id} page={list.page} onPage={list.setPage} retry={data.reload} filtered={list.query !== "" || (owner === "level" && level !== "")} onClear={() => { list.setQuery(""); setLevel(""); }} sort={sort} onSort={(key) => setSort((s) => nextSort(s, key, key === "price" ? "desc" : "asc"))} empty={{ title: t("price.none.title"), body: t(ready ? "price.none.body" : "price.none.level"), action: add }} actions={edits ? (r) => <RowActions name={`${r.product_name} ${ownerOf(r)}`} onEdit={() => setOpen({ row: r })} onDelete={() => setRemoving(r)} /> : undefined} />
      </Panel>
      {open && <PriceDialog session={session} owner={owner} row={open.row} start={level} onSaved={() => void data.reload()} onClose={() => setOpen(null)} />}
      {removing && <DeleteDialog path={`${path}${removing.id}/`} name={`${removing.product_name} / ${ownerOf(removing)}`} body={t("price.delete.body")} onDone={() => void data.reload()} onClose={() => setRemoving(null)} />}
    </>
  );
}

function History({ top }: ViewProps) {
  const { t, lang } = useI18n();
  const cur = currencyLabel(t);
  const list = useListState();
  const [sort, setSort] = useSort("date", "desc");
  const data = usePagedList<PriceChange>(CHANGES_PATH, useMemo(() => ({ ordering: (sort.dir === "desc" ? "-" : "") + sort.key }), [sort]), list);
  const [open, setOpen] = useState<PriceChange | null>(null);
  const what = (c: PriceChange) => `${Number(c.value) > 0 ? "+" : ""}${quantityText(c.value)}${c.method === "percent" ? "%" : " " + cur}`;
  const columns: Column<PriceChange>[] = [
    { key: "date", header: t("sales.c.date"), width: 200, sort: "date", text: (c) => momentText(c.created_at, lang), cell: (c) => <button type="button" className="row-link" onClick={() => setOpen(c)}>{momentText(c.created_at, lang)}</button> },
    { key: "what", header: t("price.change.short"), width: 130, cell: (c) => <span className="num" dir="ltr">{what(c)}</span> },
    { key: "of", header: t("price.change.of"), text: (c) => c.level_name || t("price.usual"), cell: (c) => c.level_name || t("price.usual") },
    { key: "category", header: t("products.category"), width: 170, cell: (c) => orBlank(c.category_name && <bdi>{c.category_name}</bdi>) },
    { key: "supplier", header: t("doc.supplier"), width: 170, cell: (c) => orBlank(c.supplier_name && <bdi>{c.supplier_name}</bdi>) },
    { key: "count", header: t("price.count"), width: 120, end: true, cell: (c) => <span className="num">{intText(c.count)}</span> },
    { key: "by", header: t("price.by"), width: 170, cell: (c) => orBlank(c.created_by_name && <bdi>{c.created_by_name}</bdi>) },
  ];
  return (
    <>
      {top(t("price.history.sub"))}
      <div className="sales-filters"><SearchBox value={list.query} onChange={list.setQuery} label={t("price.history.search")} /></div>
      <Panel tab="history">
        <DataTable {...data} label={t("price.tab.history")} columns={columns} rowKey={(c) => String(c.id)} page={list.page} onPage={list.setPage} retry={data.reload} filtered={list.query !== ""} onClear={() => list.setQuery("")} sort={sort} onSort={(key) => setSort((s) => nextSort(s, key, "desc"))} empty={{ title: t("price.history.empty.title"), body: t("price.history.empty.body") }} />
      </Panel>
      {open && <ChangeDialog change={open} title={`${t("price.change.short")} ${what(open)}`} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The prices of one change, before and after. */
function ChangeDialog({ change, title, onClose }: { change: PriceChange; title: string; onClose: () => void }) {
  const { t } = useI18n();
  const cur = currencyLabel(t);
  const remote = useRemote<ChangeRow[]>(useCallback(async () => (await api.get<{ lines: ChangeRow[] }>(`${CHANGES_PATH}${change.id}/`)).lines, [change.id]), []);
  return (
    <Modal title={title} onClose={onClose} size="lg">
      <div className="modal__body">
        {remote.status === "loading" ? <LoadingCard /> : remote.status === "error" ? <ErrorState forbidden={remote.forbidden} retry={remote.reload} /> : (
          <div className="lines lines--read">
            <table aria-label={title}>
              <thead><tr><th scope="col">{t("sales.dlg.c.product")}</th><th scope="col" className="lines__qty">{t("products.unit")}</th><th scope="col" className="num-col lines__price">{t("price.before")} ({cur})</th><th scope="col" className="num-col lines__price">{t("price.new.short")} ({cur})</th></tr></thead>
              <tbody>
                {remote.data.map((r, i) => (
                  <tr key={i}>
                    <th scope="row"><bdi className="lines__name">{r.product_name}</bdi> <span className="lines__code num">{r.product_sku}</span></th>
                    <td data-label={t("products.unit")}><bdi>{r.unit_name}</bdi></td>
                    <td data-label={t("price.before")} className="num-col">{orBlank(r.old_price && <span className="num">{decimalText(r.old_price)}</span>)}</td>
                    <td data-label={t("price.new.short")} className="num-col"><span className="num">{decimalText(r.new_price)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
}
