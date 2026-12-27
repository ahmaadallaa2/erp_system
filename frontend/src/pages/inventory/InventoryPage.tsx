import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigationType, useSearchParams } from "react-router";
import { useI18n } from "../../lib/i18n";
import { useTitle } from "../../lib/useTitle";
import { can, seesWholeCompany } from "../../lib/access";
import type { Session } from "../../lib/session";
import { Sidebar } from "../../components/Sidebar";
import { PageTopbar } from "../../components/PageTopbar";
import { Select } from "../../components/Select";
import { Money } from "../../components/Money";
import { drawnTable, TableTools } from "../../components/ui/exports";
import { TabList } from "../../components/TabList";
import { nextSort, sortRows, type SortState } from "../../components/SortHeader";
import { foldSearch } from "../../lib/format";
import { PAGE_SIZE, useSettled } from "../../lib/paged";
import { useRemote } from "../../lib/useRemote";
import { FilterChip, StateCard } from "../invoices/components/InvoiceStates";
import { Pager, pageRange } from "../invoices/components/Pager";
import { ResultStatus } from "../invoices/components/ResultStatus";
import { AlertIcon, CloseIcon, DocIcon, PlusIcon, SearchIcon } from "../invoices/components/icons";
import { ImportLink } from "../import/ImportLink";
import { BalancesTable, MovementsTable, type BalanceSort, type MoveSort } from "./components/InventoryTables";
import { loadEveryMove, loadInventory, loadMoves, type InventoryData, type MovesPage, type MovesQuery } from "./inventoryApi";
import { isLowStock } from "./inventoryData";
import "../invoices/invoices.css";
import "./inventory.css";

type Tab = "balances" | "moves";
const NONE: InventoryData = { places: [], balances: [] };
const STOCK = ["in", "low", "out"] as const;
const TYPES = ["in", "out", "transfer"] as const;
const MOVE_STATUS = ["draft", "posted", "cancelled"] as const;
const BALANCE_SORT: SortState<BalanceSort> = { key: "name", dir: "asc" };
const MOVE_SORT: SortState<MoveSort> = { key: "date", dir: "desc" };

/** Inventory (Figma inventory_page): item balances and stock movements, in two tabs. */
export function InventoryPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  // The scope comes from the JWT: a user tied to one branch sees only it, so the branch filter is not shown.
  const wholeCompany = seesWholeCompany(session);

  const access = session.access;
  // Sales and purchase roles look up stock but do not read its movements: for them there is only the Balances tab.
  const seesMoves = can(session.user, "inventory.stock_transaction.view");
  const load = useCallback(() => loadInventory(access), [access]);
  const { status: baseStatus, data, reload: reloadBase } = useRemote(load, NONE);
  // Tab, search and status are in the address too, so the dashboard can open the low-stock list (/inventory?status=low).
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (seesMoves && params.get("tab") === "moves" ? "moves" : "balances"));
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [branch, setBranch] = useState("all"); // the id of a warehouse, or "all"
  // Stock status (balances) or movement type (movements).
  const [kind, setKind] = useState(() => {
    const k = params.get("status") ?? "";
    return (seesMoves && params.get("tab") === "moves" ? (TYPES as readonly string[]) : (STOCK as readonly string[])).includes(k) ? k : "all";
  });
  // Draft, posted or cancelled (movements).
  const [stage, setStage] = useState<MovesQuery["status"]>(() => MOVE_STATUS.find((x) => x === params.get("stage")) ?? "all");
  const [balanceSort, setBalanceSort] = useState(BALANCE_SORT);
  const [moveSort, setMoveSort] = useState(MOVE_SORT);
  const [page, setPage] = useState(1);

  // The movements are read page by page, and only while their tab is open.
  const onMoves = tab === "moves";
  const search = useSettled(query);
  const movesQuery = useMemo<MovesQuery | null>(
    () => (onMoves ? { search, type: kind as MovesQuery["type"], status: stage, place: branch, sort: moveSort, page } : null),
    [onMoves, search, kind, stage, branch, moveSort, page]
  );
  const loadMovesPage = useCallback(async () => (movesQuery ? loadMoves(access, movesQuery) : null), [access, movesQuery]);
  const moves = useRemote<MovesPage | null>(loadMovesPage, null, true);

  // The warehouse names on the movements come with the balances, so both tabs wait for them.
  const status = baseStatus !== "ready" || !onMoves ? baseStatus : moves.status === "ready" && !moves.data ? "loading" : moves.status;
  const reload = () => {
    if (baseStatus !== "ready") void reloadBase();
    if (onMoves) void moves.reload();
  };
  const searchRef = useRef<HTMLInputElement>(null);
  const afterRetry = useRef(false);

  useTitle(t("inventorypage.title"));

  // When the address changes from outside (the menu, Back, Forward), the page follows it.
  const shownRef = useRef({ tab, query, kind, stage });
  shownRef.current = { tab, query, kind, stage };
  const arrived = useNavigationType();
  useEffect(() => {
    if (arrived === "REPLACE") return; // the page wrote this address itself, and may have moved on since
    const now = shownRef.current;
    const nextTab: Tab = seesMoves && params.get("tab") === "moves" ? "moves" : "balances";
    const nextQuery = params.get("q") ?? "";
    const nextKind = (nextTab === "moves" ? TYPES : STOCK).find((x) => x === params.get("status")) ?? "all";
    const nextStage = MOVE_STATUS.find((x) => x === params.get("stage")) ?? "all";
    if (nextTab === now.tab && nextQuery === now.query && nextKind === now.kind && nextStage === now.stage) return;
    if (nextTab !== now.tab) setBranch("all");
    setTab(nextTab);
    setQuery(nextQuery);
    setKind(nextKind);
    setStage(nextStage);
    setPage(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the address is followed here
  }, [params]);

  // Other parameters (the development ?preview=) are kept.
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (tab !== "balances") next.set("tab", tab);
    else next.delete("tab");
    if (query) next.set("q", query);
    else next.delete("q");
    if (kind !== "all") next.set("status", kind);
    else next.delete("status");
    if (stage !== "all") next.set("stage", stage);
    else next.delete("stage");
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the page's own state writes the address
  }, [tab, query, kind, stage]);

  useEffect(() => {
    if (!afterRetry.current) return;
    if (status === "loading") document.querySelector<HTMLElement>(".sales-loading")?.focus();
    if (status === "ready") {
      searchRef.current?.focus();
      afterRetry.current = false;
    }
  }, [status]);

  const totals = useMemo(
    () => ({
      // Products, not rows: a product has one balance row in each warehouse.
      items: new Set(data.balances.map((b) => b.product)).size,
      low: data.balances.filter(isLowStock).length,
      valueCents: data.balances.reduce((s, b) => s + b.valueCents, 0),
    }),
    [data]
  );

  const q = foldSearch(query.trim());
  const balances = useMemo(
    () =>
      sortRows(
        data.balances.filter(
          (b) =>
            (branch === "all" || b.branch === branch) &&
            (kind === "all" || (kind === "low" ? isLowStock(b) : b.status === kind)) &&
            (!q || foldSearch(b.code).includes(q) || foldSearch(b.name.ar).includes(q) || foldSearch(b.name.en).includes(q))
        ),
        balanceSort,
        (b, key) => (key === "name" ? b.name[lang] : key === "code" ? b.code : key === "qty" ? b.qty : b.valueCents),
        lang
      ),
    [data, branch, kind, q, balanceSort, lang]
  );
  const loading = status === "loading";
  const failed = status === "error";
  const total = onMoves ? (moves.data?.total ?? 0) : balances.length;
  const filtered = q !== "" || branch !== "all" || kind !== "all" || stage !== "all";
  // The server counts the movements that match, so without a filter none means there are none at all.
  const empty = status === "ready" && (onMoves ? total === 0 && !filtered && !moves.updating : data.balances.length === 0);
  const noResults = status === "ready" && !empty && total === 0;
  const { pages, current, from, to } = pageRange(total, page);
  const updating = onMoves && moves.updating;

  const resultText =
    status !== "ready" || empty ? "" : noResults ? t(tab === "balances" ? "inv.none.items" : "inv.none.moves") : t(tab === "balances" ? "inv.showing.items" : "inv.showing.moves", { from, to, total });
  const skipToMain = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    document.getElementById("main-content")?.focus();
  };

  const resetFilters = () => {
    setQuery("");
    setBranch("all");
    setKind("all");
    setStage("all");
    setPage(1);
  };
  const clearFilters = () => {
    resetFilters();
    // The pressed button leaves with the "no results" card, so focus goes to the search box.
    window.setTimeout(() => searchRef.current?.focus(), 0);
  };
  const switchTab = (next: Tab) => {
    if (next === tab) return;
    setTab(next);
    resetFilters(); // the two tabs search and filter different things
    setBalanceSort(BALANCE_SORT);
    setMoveSort(MOVE_SORT);
  };

  const unavailable = (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("sales.unavailable")}</span>
    </>
  );
  const figure = (ready: ReactNode) =>
    baseStatus === "loading" ? <span className="skel skel--kpi" aria-hidden="true" /> : baseStatus === "error" ? unavailable : ready;

  const all = { value: "all", label: t("sales.all") };
  const places = useMemo(() => Object.fromEntries(data.places.map((p) => [p.id, p.name])), [data.places]);
  const branchOptions = [all, ...data.places.map((p) => ({ value: p.id, label: p.name[lang] }))];
  const kindOptions =
    tab === "balances"
      ? [all, ...STOCK.map((s) => ({ value: s, label: t(s === "low" ? "inv.f.low" : "inv.s." + s) }))]
      : [all, ...TYPES.map((s) => ({ value: s, label: t("inv.t." + s) }))];
  const kindLabel = tab === "balances" ? t("inv.status") : t("inv.type");

  const branchSelect = wholeCompany && (
    <Select
      value={branch}
      options={branchOptions}
      onChange={(v) => {
        setBranch(v);
        setPage(1);
      }}
      label={t("inv.branch")}
    />
  );
  const kindSelect = (
    <Select
      value={kind}
      options={kindOptions}
      onChange={(v) => {
        setKind(v);
        setPage(1);
      }}
      label={kindLabel}
    />
  );

  const stageLabel = (x: string) => t(x === "draft" ? "sales.tab.draft" : "status.v." + x);
  const add = can(session.user, "inventory.stock_transaction.create") && (
    <Link className="btn btn--primary btn--new" to="/inventory/transactions/new"><PlusIcon />{t("stx.add")}</Link>
  );

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content" onClick={skipToMain}>{t("a11y.skip")}</a>
      <Sidebar session={session} active="inventory" />

      <div className="main sales-main">
        <PageTopbar title={t("inventorypage.title")} session={session} />

        <main className="sales-content" id="main-content" tabIndex={-1}>
          <ResultStatus text={resultText} />
          <div className="sales-intro inv-intro">
            <div className="sales-intro__note">
              <p className="sales-intro__sub">{t("inv.sub")}</p>
            </div>
            {add && <div className="btn-pair"><ImportLink kind="stock" />{add}</div>}
          </div>

          <section className="sales-kpis inv-kpis" aria-label={t("inventorypage.title")} aria-busy={baseStatus === "loading" || undefined}>
            <div className="sales-kpis__item">
              <p className="sales-kpis__label">{t("inv.k.items")}</p>
              <p className="sales-kpis__value">{figure(<span className="num">{totals.items}</span>)}</p>
            </div>
            <div className="sales-kpis__item">
              <p className="sales-kpis__label">{t("inv.k.low")}</p>
              <p className="sales-kpis__value">{figure(<span className="num">{totals.low}</span>)}</p>
            </div>
            <div className="sales-kpis__item">
              <p className="sales-kpis__label">{t("inv.k.value")}</p>
              <p className="sales-kpis__value">{figure(<Money value={totals.valueCents / 100} />)}</p>
              <p className="sales-kpis__label inv-kpis__note">{t("inv.k.note")}</p>
            </div>
          </section>

          <div className="sales-tabs">
            <TabList
              id="inv"
              label={t("inv.tabs")}
              tabs={(seesMoves ? (["balances", "moves"] as const) : (["balances"] as const)).map((id) => ({ id, label: t("inv.tab." + id) }))}
              value={tab}
              onChange={switchTab}
              inert={baseStatus === "error"}
            />
          </div>

          {!empty && (
            <div className={"sales-filters" + (loading || failed ? " is-loading" : "")} inert={loading || failed}>
              <label className="sales-search">
                <SearchIcon />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  placeholder={t(tab === "balances" ? "inv.search.balances" : "inv.search.moves")}
                  aria-label={t(tab === "balances" ? "inv.search.balances" : "inv.search.moves")}
                  dir="auto"
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                />
                {query && (
                  <button type="button" className="sales-search__clear" aria-label={t("sales.search.clear")} onClick={() => { setQuery(""); setPage(1); searchRef.current?.focus(); }}>
                    <CloseIcon />
                  </button>
                )}
              </label>
              {/* Figma order: Branch then Status on Balances, Type then Branch on Stock movements. */}
              {tab === "balances" ? (
                <>
                  {branchSelect}
                  {kindSelect}
                </>
              ) : (
                <>
                  {kindSelect}
                  {branchSelect}
                  <Select
                    value={stage}
                    options={[all, ...MOVE_STATUS.map((x) => ({ value: x, label: stageLabel(x) }))]}
                    onChange={(v) => {
                      setStage(v as MovesQuery["status"]);
                      setPage(1);
                    }}
                    label={t("inv.status")}
                  />
                </>
              )}
            </div>
          )}

          {loading && (
            <>
              {tab === "balances" ? <BalancesTable rows={null} sort={balanceSort} /> : <MovementsTable rows={null} sort={moveSort} />}
              <p className="sales-loading" role="status" tabIndex={-1}>{t("inv.loading")}</p>
            </>
          )}

          {failed && (
            <div role="alert">
              <StateCard
                tone="danger"
                icon={<AlertIcon />}
                title={t("inv.err.title")}
                body={t("inv.err.body")}
                action={
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={() => {
                      afterRetry.current = true;
                      reload();
                    }}
                  >
                    {t("sales.err.retry")}
                  </button>
                }
              />
            </div>
          )}

          {empty && <StateCard icon={<DocIcon />} title={t("inv.empty.title")} body={t("inv.empty.body")} action={null} />}

          {noResults && (
            <>
              <div className="filter-chips">
                {q && (
                  <FilterChip
                    label={t("inv.search.chip") + " " + query.trim()}
                    removeLabel={t("sales.chip.remove", { label: t("inv.search.chip") + " " + query.trim() })}
                    onRemove={() => setQuery("")}
                  />
                )}
                {branch !== "all" && (
                  <FilterChip
                    label={t("inv.branch") + " " + (places[branch]?.[lang] ?? "")}
                    removeLabel={t("sales.chip.remove", { label: t("inv.branch") + " " + (places[branch]?.[lang] ?? "") })}
                    onRemove={() => setBranch("all")}
                  />
                )}
                {kind !== "all" && (
                  <FilterChip
                    label={kindLabel + " " + (kindOptions.find((o) => o.value === kind)?.label ?? "")}
                    removeLabel={t("sales.chip.remove", { label: kindLabel + " " + (kindOptions.find((o) => o.value === kind)?.label ?? "") })}
                    onRemove={() => setKind("all")}
                  />
                )}
                {stage !== "all" && (
                  <FilterChip
                    label={t("inv.status") + " " + stageLabel(stage)}
                    removeLabel={t("sales.chip.remove", { label: t("inv.status") + " " + stageLabel(stage) })}
                    onRemove={() => setStage("all")}
                  />
                )}
              </div>
              <StateCard
                icon={<SearchIcon />}
                title={t(tab === "balances" ? "inv.none.items" : "inv.none.moves")}
                body={t("sales.none.body")}
                action={<button type="button" className="btn btn--outline" onClick={clearFilters}>{t("sales.none.clear")}</button>}
              />
            </>
          )}

          {status === "ready" && !empty && !noResults && (
            <div className={"list-page" + (updating ? " is-loading" : "")} aria-busy={updating || undefined}>
              <div className="list-tools">
                <TableTools
                  key={tab}
                  title={t(tab === "balances" ? "inv.tab.balances" : "inv.tab.moves")}
                  load={async () =>
                    movesQuery
                      ? drawnTable(await loadEveryMove(movesQuery), (part) => <MovementsTable rows={part} places={places} sort={moveSort} />)
                      : drawnTable(balances, (part) => <BalancesTable rows={part} places={places} sort={balanceSort} />)
                  }
                />
              </div>
              {tab === "balances" ? (
                <BalancesTable
                  rows={balances.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)}
                  places={places}
                  sort={balanceSort}
                  onSort={(key) => {
                    // Quantities and values read best largest first; names and codes from the start.
                    setBalanceSort((s) => nextSort(s, key, key === "qty" || key === "value" ? "desc" : "asc"));
                    setPage(1);
                  }}
                />
              ) : (
                <MovementsTable
                  rows={moves.data?.rows ?? []}
                  places={places}
                  sort={moveSort}
                  onSort={(key) => {
                    setMoveSort((s) => nextSort(s, key, key === "date" ? "desc" : "asc"));
                    setPage(1);
                  }}
                />
              )}
              <Pager
                info={t(tab === "balances" ? "inv.showing.items" : "inv.showing.moves", { from, to, total })}
                current={current}
                pages={pages}
                onGo={setPage}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
