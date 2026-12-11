import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { Sidebar } from "../../components/Sidebar";
import { PageTopbar } from "../../components/PageTopbar";
import { Select } from "../../components/Select";
import { Money } from "../../components/Money";
import { TabList } from "../../components/TabList";
import { navRoute } from "../../lib/routes";
import { foldSearch } from "../../lib/format";
import { IS_SAMPLE_DATA, useSampleData } from "../invoices/lib/useInvoices";
import { FilterChip, StateCard } from "../invoices/components/InvoiceStates";
import { Pager, paginate } from "../invoices/components/Pager";
import { ResultStatus } from "../invoices/components/ResultStatus";
import { AlertIcon, CloseIcon, DocIcon, SearchIcon } from "../invoices/components/icons";
import iconInventory from "../ask-wethaq/assets/icon-inventory.svg";
import { BalancesTable, MovementsTable } from "./components/InventoryTables";
import { BRANCHES, SAMPLE_BALANCES, SAMPLE_MOVEMENTS, type Balance, type BranchId, type Movement } from "./inventoryData";
import "../invoices/invoices.css";
import "./inventory.css";

type Tab = "balances" | "moves";
interface Lists {
  balances: Balance[];
  moves: Movement[];
}

const SAMPLE: Lists = { balances: SAMPLE_BALANCES, moves: SAMPLE_MOVEMENTS };
const NONE: Lists = { balances: [], moves: [] };
const STOCK = ["in", "low", "out"] as const;
const TYPES = ["in", "out", "transfer"] as const;

/** Inventory (Figma inventory_page): item balances and stock movements, in two tabs. */
export function InventoryPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  // The scope comes from the JWT: a user tied to one branch sees only it, so the branch filter is not shown.
  const wholeCompany = !session.user?.branch_id;

  const { status, data, reload } = useSampleData<Lists>(SAMPLE, NONE);
  const [tab, setTab] = useState<Tab>("balances");
  const [query, setQuery] = useState("");
  const [branch, setBranch] = useState<"all" | BranchId>("all");
  const [kind, setKind] = useState("all"); // stock status (balances) or movement type (movements)
  const [page, setPage] = useState(1);
  const searchRef = useRef<HTMLInputElement>(null);
  const afterRetry = useRef(false);

  useEffect(() => {
    document.title = t("inventorypage.title") + " · Wethaq";
  }, [t]);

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
      items: data.balances.length,
      low: data.balances.filter((b) => b.status === "low").length,
      valueCents: data.balances.reduce((s, b) => s + b.valueCents, 0),
    }),
    [data]
  );

  const q = foldSearch(query.trim());
  const balances = useMemo(
    () =>
      data.balances.filter(
        (b) =>
          (branch === "all" || b.branch === branch) &&
          (kind === "all" || b.status === kind) &&
          (!q || foldSearch(b.code).includes(q) || foldSearch(b.name.ar).includes(q) || foldSearch(b.name.en).includes(q))
      ),
    [data, branch, kind, q]
  );
  const moves = useMemo(
    () =>
      data.moves.filter(
        (m) =>
          (branch === "all" || m.branch === branch || m.to === branch) &&
          (kind === "all" || m.type === kind) &&
          (!q || foldSearch(m.no).includes(q) || foldSearch(m.ref ?? "").includes(q))
      ),
    [data, branch, kind, q]
  );

  const list: (Balance | Movement)[] = tab === "balances" ? balances : moves;
  const loading = status === "loading";
  const failed = status === "error";
  const empty = status === "ready" && (tab === "balances" ? data.balances : data.moves).length === 0;
  const noResults = status === "ready" && !empty && list.length === 0;
  const { pages, current, from, to, rows } = paginate(list, page);

  const resultText =
    status !== "ready" || empty ? "" : noResults ? t(tab === "balances" ? "inv.none.items" : "inv.none.moves") : t(tab === "balances" ? "inv.showing.items" : "inv.showing.moves", { from, to, total: list.length });
  const skipToMain = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    document.getElementById("main-content")?.focus();
  };

  const resetFilters = () => {
    setQuery("");
    setBranch("all");
    setKind("all");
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
  };

  const unavailable = (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("sales.unavailable")}</span>
    </>
  );
  const figure = (ready: ReactNode) =>
    loading ? <span className="skel skel--kpi" aria-hidden="true" /> : failed ? unavailable : ready;

  const all = { value: "all", label: t("sales.all") };
  const branchOptions = [all, ...(Object.keys(BRANCHES) as BranchId[]).map((id) => ({ value: id, label: BRANCHES[id][lang] }))];
  const kindOptions =
    tab === "balances"
      ? [all, ...STOCK.map((s) => ({ value: s, label: t("inv.s." + s) }))]
      : [all, ...TYPES.map((s) => ({ value: s, label: t("inv.t." + s) }))];
  const kindLabel = tab === "balances" ? t("inv.status") : t("inv.type");

  const branchSelect = wholeCompany && (
    <Select
      value={branch}
      options={branchOptions}
      onChange={(v) => {
        setBranch(v as "all" | BranchId);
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

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content" onClick={skipToMain}>{t("a11y.skip")}</a>
      <Sidebar
        session={session}
        active="inventory"
        onNavigate={(id, target) => {
          if (id === "inventory") return;
          const route = navRoute(id);
          if (route) navigate(route);
          else navigate("/", { state: { navId: id, scrollTo: target } });
        }}
        onOpenAssistant={() => navigate("/ask")}
      />

      <div className="main sales-main">
        <PageTopbar title={t("inventorypage.title")} icon={iconInventory} wholeCompany={wholeCompany} />

        <main className="sales-content" id="main-content" tabIndex={-1}>
          <ResultStatus text={resultText} />
          <div className="sales-intro inv-intro">
            <div className="sales-intro__note">
              <p className="sales-intro__sub">{t("inv.sub")}</p>
              {IS_SAMPLE_DATA && (
                <span className="pill pill--status">
                  <span className="dot" aria-hidden="true" />
                  <span>{t("topbar.fresh")}</span>
                </span>
              )}
            </div>
          </div>

          <section className="sales-kpis inv-kpis" aria-label={t("inventorypage.title")} aria-busy={loading || undefined}>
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
              tabs={(["balances", "moves"] as const).map((id) => ({ id, label: t("inv.tab." + id) }))}
              value={tab}
              onChange={switchTab}
              inert={failed}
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
                </>
              )}
            </div>
          )}

          {loading && (
            <>
              {tab === "balances" ? <BalancesTable rows={null} fill /> : <MovementsTable rows={null} fill />}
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

          {/* No button: items appear once a purchase invoice is posted. */}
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
                    label={t("inv.branch") + " " + BRANCHES[branch][lang]}
                    removeLabel={t("sales.chip.remove", { label: t("inv.branch") + " " + BRANCHES[branch][lang] })}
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
            <>
              {tab === "balances" ? <BalancesTable rows={rows as Balance[]} fill={pages > 1} /> : <MovementsTable rows={rows as Movement[]} fill={pages > 1} />}
              <Pager
                info={t(tab === "balances" ? "inv.showing.items" : "inv.showing.moves", { from, to, total: list.length })}
                current={current}
                pages={pages}
                onGo={setPage}
              />
            </>
          )}
        </main>
      </div>
    </div>
  );
}
