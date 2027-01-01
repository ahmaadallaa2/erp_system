import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { StatusBadge } from "../../components/documents/status";
import { Money } from "../../components/Money";
import { Select } from "../../components/Select";
import { nextSort, sortRows } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { orBlank } from "../../components/ui/badges";
import { draftBulk } from "../../components/ui/bulk";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { PageShell } from "../../components/ui/PageShell";
import { RowActions } from "../../components/ui/RowActions";
import { SearchBox } from "../../components/ui/SearchBox";
import { can, seesWholeCompany } from "../../lib/access";
import { useFilter, useSort } from "../../lib/filters";
import { inputText } from "../../lib/decimal";
import { currencyLabel, foldSearch, moneyText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { PAGE_SIZE, useSettled } from "../../lib/paged";
import { documentListHref } from "../../lib/routes";
import type { Session } from "../../lib/session";
import { useListState } from "../../lib/useList";
import { useRemote } from "../../lib/useRemote";
import { ImportLink } from "../import/ImportLink";
import { PlusIcon } from "../invoices/components/icons";
import { isoDateText } from "../invoices/lib/data";
import { StockBadge, TypeBadge } from "./components/badges";
import { ReorderDialog } from "./components/ReorderDialog";
import { loadEveryMove, loadInventory, loadMoves, MOVES_PATH, type InventoryData, type MovesPage, type MovesQuery, type MoveSort } from "./inventoryApi";
import { isLowStock, type Balance, type Movement, type Place } from "./inventoryData";
import "./inventory.css";

type Tab = "balances" | "moves";
type BalanceSort = "name" | "code" | "qty" | "value";
const NONE: InventoryData = { places: [], balances: [] };
const STOCK = ["in", "low", "out"] as const;
const TYPES = ["in", "out", "transfer"] as const;
const STAGES = ["draft", "posted", "cancelled"] as const;

/** Inventory: what each warehouse holds, and the documents that moved it, in two tabs. */
export function InventoryPage({ session }: { session: Session }) {
  const { t } = useI18n();
  const access = session.access;
  const remote = useRemote(useCallback(() => loadInventory(access), [access]), NONE);
  // Sales and purchase roles look up stock but do not read its movements: for them there is only the first tab.
  const seesMoves = can(session.user, "inventory.stock_transaction.view");
  const [url, setUrl] = useSearchParams();
  const tab: Tab = seesMoves && url.get("tab") === "moves" ? "moves" : "balances";
  const { balances } = remote.data;
  const figure = (ready: ReactNode) =>
    remote.status === "loading" ? <span className="skel skel--kpi" aria-hidden="true" /> : remote.status === "error" ? <><span aria-hidden="true">—</span><span className="sr-only">{t("sales.unavailable")}</span></> : ready;
  const add = can(session.user, "inventory.stock_transaction.create") && <Link className="btn btn--primary btn--new" to="/inventory/transactions/new"><PlusIcon />{t("stx.add")}</Link>;

  return (
    <PageShell session={session} active="inventory" title={t("inventorypage.title")}>
      <div className="sales-intro inv-intro">
        <p className="sales-intro__sub">{t("inv.sub")}</p>
        {add && <div className="btn-pair"><ImportLink kind="stock" />{add}</div>}
      </div>

      <section className="sales-kpis inv-kpis" aria-label={t("inventorypage.title")} aria-busy={remote.status === "loading" || undefined}>
        <div className="sales-kpis__item">
          <p className="sales-kpis__label">{t("inv.k.items")}</p>
          {/* Products, not rows: a product has one balance row in each warehouse. */}
          <p className="sales-kpis__value">{figure(<span className="num">{new Set(balances.map((b) => b.product)).size}</span>)}</p>
        </div>
        <div className="sales-kpis__item">
          <p className="sales-kpis__label">{t("inv.k.low")}</p>
          <p className="sales-kpis__value">{figure(<span className="num">{balances.filter(isLowStock).length}</span>)}</p>
        </div>
        {can(session.user, "inventory.cost.view") && (
          <div className="sales-kpis__item">
            <p className="sales-kpis__label">{t("inv.k.value")}</p>
            <p className="sales-kpis__value">{figure(<Money value={balances.reduce((s, b) => s + (b.valueCents ?? 0), 0) / 100} />)}</p>
            <p className="sales-kpis__label inv-kpis__note">{t("inv.k.note")}</p>
          </div>
        )}
      </section>

      <div className="sales-tabs">
        {/* The two tabs search and filter different things, so a tab starts with all of its rows. */}
        <TabList id="inv" label={t("inv.tabs")} tabs={(seesMoves ? (["balances", "moves"] as const) : (["balances"] as const)).map((id) => ({ id, label: t("inv.tab." + id) }))} value={tab} onChange={(id) => setUrl(id === "moves" ? { tab: id } : {}, { replace: true })} />
      </div>
      <div role="tabpanel" id={tabPanelId("inv")} aria-labelledby={"inv-tab-" + tab}>
        {tab === "balances" ? <Balances key={tab} session={session} remote={remote} /> : <Moves key={tab} session={session} places={remote.data.places} />}
      </div>
    </PageShell>
  );
}

/** The warehouse filter. A user of one branch has nothing to choose. */
function usePlace(session: Session, places: Place[]) {
  const { t, lang } = useI18n();
  const [place, setPlace] = useFilter("place", "all");
  const select = seesWholeCompany(session) && <Select value={place} label={t("inv.branch")} options={[{ value: "all", label: t("sales.all") }, ...places.map((p) => ({ value: p.id, label: p.name[lang] }))]} onChange={setPlace} />;
  return { place, setPlace, select };
}

function Balances({ session, remote }: { session: Session; remote: ReturnType<typeof useRemote<InventoryData>> }) {
  const { t, lang } = useI18n();
  const { places, balances } = remote.data;
  const list = useListState();
  const { place, setPlace, select } = usePlace(session, places);
  const [stock, setStock] = useFilter<(typeof STOCK)[number] | "all">("status", "all", STOCK);
  const [sort, setSort] = useSort<BalanceSort>("name");
  const names = useMemo(() => new Map(places.map((p) => [p.id, p.name[lang]])), [places, lang]);
  const q = foldSearch(list.query.trim());
  const found = useMemo(
    () =>
      sortRows(
        balances.filter(
          (b) =>
            (place === "all" || b.branch === place) &&
            (stock === "all" || (stock === "low" ? isLowStock(b) : b.status === stock)) &&
            (!q || [b.code, b.name.ar, b.name.en].some((text) => foldSearch(text).includes(q)))
        ),
        sort,
        (b, key) => (key === "name" ? b.name[lang] : key === "code" ? b.code : key === "qty" ? b.qty : (b.valueCents ?? 0)),
        lang
      ),
    [balances, place, stock, q, sort, lang]
  );
  const page = Math.min(list.page, Math.max(1, Math.ceil(found.length / PAGE_SIZE)));

  const columns: Column<Balance>[] = [
    { key: "name", header: t("inv.c.item"), sort: "name", text: (b) => b.name[lang], cell: (b) => b.name[lang] },
    { key: "code", header: t("inv.c.code"), width: 130, sort: "code", cell: (b) => <span className="num cell-date">{b.code}</span> },
    { key: "place", header: t("inv.c.branch"), width: 170, cell: (b) => <bdi>{names.get(b.branch) ?? "—"}</bdi> },
    { key: "status", header: t("inv.c.status"), width: 140, cell: (b) => <StockBadge status={b.status} /> },
    { key: "reorder", header: t("products.reorder"), width: 130, end: true, extra: true, cell: (b) => <span className="num">{inputText(b.reorder)}</span> },
    { key: "qty", header: t("inv.c.qty"), width: 150, end: true, sort: "qty", cell: (b) => <span><span className="num">{b.qty.toLocaleString("en-US")}</span> <bdi>{b.unit[lang]}</bdi></span> },
    ...(can(session.user, "inventory.cost.view") ? [{ key: "value", header: `${t("inv.c.value")} (${currencyLabel(t)})`, width: 170, end: true, sort: "value", cell: (b) => <span className="num">{moneyText((b.valueCents ?? 0) / 100)}</span> } satisfies Column<Balance>] : []),
  ];
  const [editing, setEditing] = useState<Balance | null>(null);
  const canEdit = can(session.user, "inventory.stock_balance.edit");
  const all = { value: "all", label: t("sales.all") };
  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("inv.search.balances")} />
        {select}
        <Select value={stock} label={t("inv.status")} options={[all, ...STOCK.map((s) => ({ value: s, label: t(s === "low" ? "inv.f.low" : "inv.s." + s) }))]} onChange={(x) => setStock(x as typeof stock)} />
      </div>
      <DataTable
        {...remote}
        label={t("inv.tab.balances")}
        columns={columns}
        rows={found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)}
        rowKey={(b) => b.id}
        total={found.length}
        every={() => Promise.resolve(found)}
        page={page}
        onPage={list.setPage}
        retry={remote.reload}
        filtered={balances.length > 0}
        onClear={() => { list.setQuery(""); setPlace("all"); setStock("all"); }}
        empty={{ title: t("inv.empty.title"), body: t("inv.empty.body") }}
        sort={sort}
        // Quantities and values read best largest first; names and codes from the start.
        onSort={(key) => setSort((s) => nextSort(s, key as BalanceSort, key === "qty" || key === "value" ? "desc" : "asc"))}
        actions={canEdit ? (b) => <RowActions name={b.name[lang]} onEdit={() => setEditing(b)} /> : undefined}
      />
      {editing && <ReorderDialog balance={editing} place={names.get(editing.branch) ?? ""} onSaved={() => void remote.reload()} onClose={() => setEditing(null)} />}
    </>
  );
}

const NO_MOVES: MovesPage = { rows: [], total: 0 };

function Moves({ session, places }: { session: Session; places: Place[] }) {
  const { t, lang } = useI18n();
  const access = session.access;
  const list = useListState();
  const { place, setPlace, select } = usePlace(session, places);
  const [type, setType] = useFilter<(typeof TYPES)[number] | "all">("status", "all", TYPES);
  const [stage, setStage] = useFilter<(typeof STAGES)[number] | "all">("stage", "all", STAGES);
  const [sort, setSort] = useSort<MoveSort>("date", "desc");
  const search = useSettled(list.query);
  const query = useMemo<MovesQuery>(() => ({ search, type, status: stage, place, sort, page: list.page }), [search, type, stage, place, sort, list.page]);
  const { data, ...remote } = useRemote<MovesPage>(useCallback(() => loadMoves(access, query), [access, query]), NO_MOVES, true);
  const names = useMemo(() => new Map(places.map((p) => [p.id, p.name[lang]])), [places, lang]);
  const may = (action: string) => can(session.user, "inventory.stock_transaction." + action);

  const columns: Column<Movement>[] = [
    { key: "no", header: t("inv.c.no"), width: 150, sort: "no", cell: (m) => <Link className="row-link" to={"/inventory/transactions/" + m.id}><span className="num">{m.no}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 150, sort: "date", cell: (m) => <span className="cell-date">{isoDateText(m.date, lang)}</span> },
    { key: "type", header: t("inv.c.type"), width: 150, cell: (m) => <TypeBadge type={m.type} /> },
    {
      key: "place",
      header: t("inv.c.branch"),
      // The arrow of a transfer follows the reading direction.
      cell: (m) => <span>{names.get(m.branch)}{m.to && <> <span aria-hidden="true">{t("inv.arrow")}</span><span className="sr-only">{t("inv.to")}</span> {names.get(m.to)}</>}</span>,
      out: (m) => [names.get(m.branch), m.to && names.get(m.to)].filter(Boolean).join(` ${t("inv.to")} `),
    },
    { key: "items", header: t("inv.c.items"), width: 100, end: true, cell: (m) => <span className="num">{m.items}</span> },
    {
      key: "ref",
      header: t("inv.c.ref"),
      width: 170,
      cell: (m) => {
        const href = documentListHref(m.ref);
        return href ? <Link className="ref-link" to={href}><span className="num">{m.ref}</span></Link> : orBlank(m.ref && <span className="num">{m.ref}</span>);
      },
    },
    { key: "status", header: t("inv.c.status"), width: 130, cell: (m) => <StatusBadge voucher status={m.status} /> },
  ];
  const all = { value: "all", label: t("sales.all") };
  return (
    <>
      <div className="sales-filters">
        <SearchBox value={list.query} onChange={list.setQuery} label={t("inv.search.moves")} />
        <Select value={type} label={t("inv.type")} options={[all, ...TYPES.map((x) => ({ value: x, label: t("inv.t." + x) }))]} onChange={(x) => setType(x as typeof type)} />
        {select}
        <Select value={stage} label={t("inv.status")} options={[all, ...STAGES.map((x) => ({ value: x, label: t(x === "draft" ? "sales.tab.draft" : "status.v." + x) }))]} onChange={(x) => setStage(x as typeof stage)} />
      </div>
      <DataTable
        {...data}
        {...remote}
        label={t("inv.tab.moves")}
        columns={columns}
        rowKey={(m) => m.id}
        every={() => loadEveryMove(query)}
        page={list.page}
        onPage={list.setPage}
        retry={remote.reload}
        filtered={list.query !== "" || type !== "all" || stage !== "all" || place !== "all"}
        onClear={() => { list.setQuery(""); setType("all"); setStage("all"); setPlace("all"); }}
        empty={{ title: t("inv.empty.title"), body: t("inv.empty.body") }}
        sort={sort}
        onSort={(key) => setSort((s) => nextSort(s, key as MoveSort, key === "date" ? "desc" : "asc"))}
        bulk={draftBulk<Movement>(t, MOVES_PATH, { post: may("post"), remove: may("delete") }, { can: (m) => m.status === "draft", name: (m) => m.no, order: (m) => m.date + m.no })}
      />
    </>
  );
}
