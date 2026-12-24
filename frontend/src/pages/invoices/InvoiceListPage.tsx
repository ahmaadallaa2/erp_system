import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { useI18n } from "../../lib/i18n";
import { can } from "../../lib/access";
import type { Session } from "../../lib/session";
import { ApiError } from "../../lib/api";
import { Sidebar } from "../../components/Sidebar";
import { PageTopbar } from "../../components/PageTopbar";
import { Select } from "../../components/Select";
import { Money } from "../../components/Money";
import { TabList } from "../../components/TabList";
import { nextSort, sortRows, type SortState } from "../../components/SortHeader";
import { navRoute } from "../../lib/routes";
import { foldSearch } from "../../lib/format";
import { isoDateText, rowKey, type Invoice, type InvoiceStatus } from "./lib/data";
import { KindProvider, type InvoiceKind } from "./lib/kind";
import { useInvoices } from "./lib/useInvoices";
import type { SortKey } from "./components/InvoiceTable";
import { InvoiceTable } from "./components/InvoiceTable";
import { InvoiceSkeleton } from "./components/InvoiceSkeleton";
import { EmptyCard, ErrorCard, FilterChip, NoResultsCard } from "./components/InvoiceStates";
import { PostDialog } from "./components/PostDialog";
import { PostToast } from "./components/PostToast";
import { Pager, paginate } from "./components/Pager";
import { ResultStatus } from "./components/ResultStatus";
import { CloseIcon, SearchIcon } from "./components/icons";
import "./invoices.css";

const PAGE_SIZE = 25;
type Tab = "all" | InvoiceStatus;
const TAB_IDS: readonly Tab[] = ["all", "draft", "posted"];
/** Newest first, as the API sends the list. */
const DEFAULT_SORT: SortState<SortKey> = { key: "date", dir: "desc" };

/** The invoice list shared by the Sales and Purchases pages (Figma draws them as the same screen). */
export function InvoiceListPage({ session, kind }: { session: Session; kind: InvoiceKind }) {
  const { ns, icon } = kind;
  const { t, lang } = useI18n();
  const navigate = useNavigate();

  const { status, invoices, parties, setInvoices, reload } = useInvoices(kind, session.access);
  // The people shown on the rows and in the dialog are the loaded ones, so they come from the same source as the list.
  const liveKind = useMemo(() => ({ ...kind, parties }), [kind, parties]);
  // The tab and the search live in the address too, so the dashboard and the ledger can link to a filtered list
  // (/sales?tab=draft, /sales?q=SINV-00022) and a reload keeps what the person was looking at.
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const p = params.get("tab") as Tab | null;
    return p && TAB_IDS.includes(p) ? p : "all";
  });
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [sort, setSort] = useState<SortState<SortKey>>(DEFAULT_SORT);
  const [customer, setCustomer] = useState("all");
  const [page, setPage] = useState(1);
  const [postKey, setPostKey] = useState<string | null>(null);
  const [toastNo, setToastNo] = useState<string | null>(null);
  // Why the open dialog's post was refused. It shows inside the dialog, which stays open on the same draft.
  const [postError, setPostError] = useState<string | null>(null);
  // After a post the Post button is gone: this says which row position to move the focus to once the list re-renders.
  const [focusAfterPost, setFocusAfterPost] = useState<number | null>(null);
  // Invoices whose post request is still running: their button stays but ignores clicks, so one invoice is never posted twice.
  const postingRef = useRef(new Set<string>());
  const [posting, setPosting] = useState<ReadonlySet<string>>(() => new Set());
  const markPosting = (key: string, on: boolean) => {
    if (on) postingRef.current.add(key);
    else postingRef.current.delete(key);
    setPosting(new Set(postingRef.current));
  };
  const searchRef = useRef<HTMLInputElement>(null);
  // Stable, so the dialog reads the lines once per invoice and not on every render.
  const linesOf = kind.lines;
  const access = session.access;
  const loadLines = useMemo(() => (linesOf ? (id: string) => linesOf(id, access) : undefined), [linesOf, access]);
  const afterRetry = useRef(false);

  useEffect(() => {
    document.title = t(`${ns}page.title`) + " · Wethaq";
  }, [t]);

  // Other parameters (the development ?preview=) are kept. When the address changes from outside (Back, Forward, a
  // link), the state follows it.
  const urlTab = params.get("tab");
  const urlQuery = params.get("q") ?? "";
  const stateRef = useRef({ tab, query });
  stateRef.current = { tab, query };
  useEffect(() => {
    const nextTab: Tab = urlTab && TAB_IDS.includes(urlTab as Tab) ? (urlTab as Tab) : "all";
    if (nextTab !== stateRef.current.tab) {
      setTab(nextTab);
      setPage(1);
    }
    if (urlQuery !== stateRef.current.query) {
      setQuery(urlQuery);
      setPage(1);
    }
  }, [urlTab, urlQuery]);
  useEffect(() => {
    const next = new URLSearchParams(params);
    if (tab !== "all") next.set("tab", tab);
    else next.delete("tab");
    if (query) next.set("q", query);
    else next.delete("q");
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the page's own state writes the address
  }, [tab, query]);

  // After "Try again" the button disappears: focus the loading notice, then the search box once the list is back.
  useEffect(() => {
    if (!afterRetry.current) return;
    if (status === "loading") document.querySelector<HTMLElement>(".sales-loading")?.focus();
    if (status === "ready") {
      searchRef.current?.focus();
      afterRetry.current = false;
    }
  }, [status]);

  const retry = () => {
    afterRetry.current = true;
    reload();
  };

  // The figures above the table follow the period, not the search or the customer filter.
  const totals = useMemo(() => {
    let drafts = 0;
    let draftCents = 0;
    let oldest: (typeof invoices)[number] | null = null;
    let posted = 0;
    let postedCents = 0;
    for (const r of invoices) {
      if (r.status === "draft") {
        drafts++;
        draftCents += r.cents;
        // The oldest draft is the first one to post: the earliest day, then the lowest number.
        if (!oldest || r.date < oldest.date || (r.date === oldest.date && r.no < oldest.no)) oldest = r;
      } else {
        posted++;
        postedCents += r.cents;
      }
    }
    return { count: invoices.length, drafts, draftCents, oldest, posted, postedCents };
  }, [invoices]);

  // Search and customer narrow the list and the tab counts together; the totals above stay for the whole period.
  const scoped = useMemo(() => {
    const q = foldSearch(query.trim());
    return invoices.filter((r) => {
      if (customer !== "all" && r.party !== customer) return false;
      if (!q) return true;
      const c = parties.find((x) => x.id === r.party);
      return foldSearch(r.no).includes(q) || (c ? foldSearch(c.ar).includes(q) || foldSearch(c.en).includes(q) : false);
    });
  }, [invoices, customer, query, parties]);
  const partyName = useCallback((id: string) => parties.find((x) => x.id === id)?.[lang] ?? "", [parties, lang]);
  const filtered = useMemo(() => {
    const list = tab === "all" ? scoped : scoped.filter((r) => r.status === tab);
    return sortRows(list, sort, (r, key) => (key === "no" ? r.no : key === "date" ? r.date : key === "party" ? partyName(r.party) : r.cents), lang);
  }, [scoped, tab, sort, partyName, lang]);
  const tabCounts = useMemo(() => {
    const drafts = scoped.filter((r) => r.status === "draft").length;
    return { all: scoped.length, draft: drafts, posted: scoped.length - drafts };
  }, [scoped]);

  const loading = status === "loading";
  const failed = status === "error";
  const post = postKey ? invoices.find((r) => rowKey(r) === postKey) ?? null : null;
  const empty = status === "ready" && invoices.length === 0;
  const noResults = status === "ready" && !empty && filtered.length === 0;

  const clearFilters = () => {
    setTab("all");
    setQuery("");
    setCustomer("all");
    setPage(1);
    // The button that was pressed disappears with the "no results" card, so focus goes to the search box.
    window.setTimeout(() => searchRef.current?.focus(), 0);
  };

  /** A figure in the totals card: a placeholder while loading, a dash when the list could not load. */
  const figure = (ready: ReactNode) =>
    loading ? <span className="skel skel--kpi" aria-hidden="true" /> : failed ? unavailable : ready;
  const unavailable = (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("sales.unavailable")}</span>
    </>
  );
  const count = (n: number) => (loading || failed ? unavailable : n);

  const { pages, current, from, to, rows } = paginate(filtered, page, PAGE_SIZE);

  const confirmPost = async () => {
    if (!postKey || postingRef.current.has(postKey)) return;
    const key = postKey;
    const row = invoices.find((r) => rowKey(r) === key);
    if (!row) return;
    const no = row.no;
    // Where the row sits on this page, so the focus can go to the draft that takes its place.
    const position = rows.findIndex((r) => rowKey(r) === key);
    setPostError(null);
    // A connected row is posted on the server first, with the dialog still open. A refused post keeps the draft
    // and says why in the dialog, so the person can go back or try again.
    let patch: Partial<Invoice> = {};
    if (row.id && kind.post) {
      markPosting(key, true);
      try {
        patch = await kind.post(row.id, session.access);
      } catch (e) {
        markPosting(key, false);
        const forbidden = e instanceof ApiError && e.status === 403;
        // The server's reason (not enough stock, a closed period...) is what tells the person what to fix.
        // Only when it is written in the page language: a server sentence in English inside an Arabic message is worse than none.
        const detail = e instanceof ApiError ? e.detail ?? "" : "";
        const reason = (lang === "ar" ? /[\u0600-\u06FF]/ : /^[^\u0600-\u06FF]*$/).test(detail) ? detail : "";
        setPostError(forbidden ? t("sales.postForbidden", { no }) : reason ? t("sales.postRefused", { no, reason: reason.replace(/\.?$/, ".") }) : t("sales.postFailed", { no }));
        return;
      }
      markPosting(key, false);
    }
    setPostKey(null);
    // The row takes what the server answered (date, total); its number and party stay as listed.
    setInvoices((list) => list.map((r) => (rowKey(r) === key ? { ...r, ...patch, id: r.id, no: r.no, party: r.party, status: "posted" as const } : r)));
    setToastNo(no);
    setFocusAfterPost(Math.max(position, 0));
  };

  // Runs after the list has re-rendered without the posted draft's button (and after the dialog has closed and put
  // the focus back on that button, which is now gone). Focus goes to the next draft's Post button at or after the
  // same position, else the one before it, else the selected tab: never to the top of the page.
  useEffect(() => {
    if (focusAfterPost === null) return;
    const trs = Array.from(document.querySelectorAll<HTMLTableRowElement>(".invoice-table tbody tr"));
    const buttonAt = (i: number) => trs[i]?.querySelector<HTMLElement>(".btn--row") ?? null;
    let target: HTMLElement | null = null;
    for (let i = focusAfterPost; i < trs.length && !target; i++) target = buttonAt(i);
    for (let i = Math.min(focusAfterPost, trs.length) - 1; i >= 0 && !target; i--) target = buttonAt(i);
    (target ?? document.querySelector<HTMLElement>('.sales-tab[aria-selected="true"]'))?.focus();
    setFocusAfterPost(null);
  }, [focusAfterPost, invoices]);

  const skipToMain = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    document.getElementById("main-content")?.focus();
  };

  const closeToast = useCallback(() => setToastNo(null), []);

  const customerOptions = [
    { value: "all", label: t("sales.all") },
    ...parties.map((c) => ({ value: c.id, label: c[lang] })),
  ];

  const tabs: { id: Tab; count: number }[] = [
    { id: "all", count: tabCounts.all },
    { id: "draft", count: tabCounts.draft },
    { id: "posted", count: tabCounts.posted },
  ];

  // Spoken after every change of the list (the visible counts sit in the pager, which comes and goes).
  const resultText = status !== "ready" || empty ? "" : noResults ? t("sales.none.title") : t("sales.showing", { from, to, total: filtered.length });

  return (
    <KindProvider kind={liveKind}>
    <div className="shell">
      <a className="skip-link" href="#main-content" onClick={skipToMain}>{t("a11y.skip")}</a>
      <Sidebar
        session={session}
        active={ns}
        onNavigate={(id, target) => {
          if (id === ns) return;
          const route = navRoute(id);
          if (route) navigate(route);
          else navigate("/", { state: { navId: id, scrollTo: target } });
        }}
        onOpenAssistant={() => navigate("/ask")}
      />

      <div className="main sales-main">
        <PageTopbar title={t(`${ns}page.title`)} icon={icon} session={session} />

        <main className="sales-content" id="main-content" tabIndex={-1}>
          <ResultStatus text={resultText} />
          {/* The toast is mounted after the fact, so it is announced from this region that is always there. */}
          <p className="sr-only" role="status" aria-live="polite">{toastNo ? t("sales.toast", { no: toastNo }) : ""}</p>
          <div className="sales-intro">
            <div className="sales-intro__note">
              <p className="sales-intro__sub">{t(`${ns}.sub`)}</p>
              {!kind.load && (
                <span className="pill pill--status">
                  <span className="dot" aria-hidden="true" />
                  <span>{t("topbar.fresh")}</span>
                </span>
              )}
            </div>
            {/* No "New invoice" button until the invoice form exists: a button that does nothing is worse than none. */}
          </div>

          <section className="sales-kpis" aria-label={t(`${ns}page.title`)} aria-busy={loading || undefined}>
            <div className="sales-kpis__item">
              <p className="sales-kpis__label">{t("sales.k.oldest")}</p>
              <p className="sales-kpis__value">
                {figure(
                  totals.oldest ? (
                    <>
                      {isoDateText(totals.oldest.date, lang)}
                      <span className="sales-kpis__sub"><span className="num">{totals.oldest.no}</span></span>
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">{t("sales.k.noDrafts")}</span>
                    </>
                  )
                )}
              </p>
            </div>
            <div className="sales-kpis__item">
              <p className="sales-kpis__label">{t(`${ns}.k.total`)}</p>
              <p className="sales-kpis__value">{figure(<Money value={totals.postedCents / 100} />)}</p>
            </div>
            <div className="sales-kpis__item">
              {/* The drafts are the work to do here, so this figure is also the way to the Draft tab. */}
              <button
                type="button"
                className="sales-kpis__go"
                disabled={loading || failed}
                onClick={() => {
                  setTab("draft");
                  setPage(1);
                }}
              >
                <span className="sales-kpis__label">{t("sales.k.drafts")}</span>
                <span className="sales-kpis__value">{figure(
                    <>
                      <span className="num">{totals.drafts}</span>
                      {totals.drafts > 0 && <span className="sales-kpis__sub"><Money value={totals.draftCents / 100} /></span>}
                    </>
                  )}</span>
                <span className="sr-only">{t("sales.k.draftsGo")}</span>
              </button>
            </div>
          </section>

          <div className="sales-tabs">
            <TabList
              id="sales"
              label={t("sales.tabs")}
              tabs={tabs.map((x) => ({
                id: x.id,
                label: (
                  <>
                    {t("sales.tab." + x.id)}
                    <span className="sales-tab__count num">{count(x.count)}</span>
                  </>
                ),
              }))}
              value={tab}
              onChange={(id) => {
                setTab(id);
                setPage(1);
              }}
              inert={failed}
            />
            {status === "ready" && !empty && <p className="sales-tabs__note">{t("sales.periodNote")}</p>}
          </div>

          {!empty && (
            <div className={"sales-filters" + (loading || failed ? " is-loading" : "")} inert={loading || failed}>
              <label className="sales-search">
                <SearchIcon />
                <input
                  ref={searchRef}
                  type="search"
                  value={query}
                  placeholder={t(`${ns}.search`)}
                  aria-label={t(`${ns}.search`)}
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
              <Select
                value={customer}
                options={customerOptions}
                onChange={(v) => {
                  setCustomer(v);
                  setPage(1);
                }}
                label={t(`${ns}.customer`)}
                ariaLabel={t(`${ns}.customer`)}
              />
            </div>
          )}

          {loading && <InvoiceSkeleton />}
          {failed && <ErrorCard onRetry={retry} />}
          {empty && <EmptyCard />}

          {noResults && (
            <>
              <div className="filter-chips">
                {tab !== "all" && (
                  <FilterChip
                    label={t("sales.c.status") + ": " + t("sales.tab." + tab)}
                    removeLabel={t("sales.chip.remove", { label: t("sales.c.status") + ": " + t("sales.tab." + tab) })}
                    onRemove={() => setTab("all")}
                  />
                )}
                {query.trim() && (
                  <FilterChip
                    label={t("sales.chip.search") + " " + query.trim()}
                    removeLabel={t("sales.chip.remove", { label: t("sales.chip.search") + " " + query.trim() })}
                    onRemove={() => setQuery("")}
                  />
                )}
                {customer !== "all" && (
                  <FilterChip
                    label={t(`${ns}.customer`) + " " + (parties.find((c) => c.id === customer)?.[lang] ?? "")}
                    removeLabel={t("sales.chip.remove", { label: t(`${ns}.customer`) + " " + (parties.find((c) => c.id === customer)?.[lang] ?? "") })}
                    onRemove={() => setCustomer("all")}
                  />
                )}
              </div>
              <NoResultsCard onClear={clearFilters} />
            </>
          )}

          {status === "ready" && !empty && !noResults && (
            <>
              <InvoiceTable
                rows={rows}
                onPost={(key) => {
                  setPostError(null);
                  setPostKey(key);
                }}
                canPost={can(session.user, `${ns}.invoice.post`)}
                posting={posting}
                sort={sort}
                onSort={(key) => {
                  // Dates and totals read best largest first; numbers and names from the start.
                  setSort((s) => nextSort(s, key, key === "date" || key === "total" ? "desc" : "asc"));
                  setPage(1);
                }}
              />

              <Pager info={t("sales.showing", { from, to, total: filtered.length })} current={current} pages={pages} onGo={setPage} />
            </>
          )}
        </main>

        {toastNo && <PostToast invoiceNo={toastNo} onClose={closeToast} />}
      </div>

      <PostDialog
        invoice={post}
        loadLines={loadLines}
        busy={postKey !== null && posting.has(postKey)}
        error={postError}
        onConfirm={confirmPost}
        onCancel={() => {
          setPostKey(null);
          setPostError(null);
        }}
      />
    </div>
    </KindProvider>
  );
}
