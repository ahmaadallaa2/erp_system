import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { useI18n } from "../../lib/i18n";
import type { Session } from "../../lib/session";
import { ApiError } from "../../lib/api";
import { Sidebar } from "../../components/Sidebar";
import { PageTopbar } from "../../components/PageTopbar";
import { Select } from "../../components/Select";
import { Money } from "../../components/Money";
import { TabList } from "../../components/TabList";
import { navRoute } from "../../lib/routes";
import { foldSearch } from "../../lib/format";
import { isoDateText, rowKey, type Invoice, type InvoiceStatus } from "./lib/data";
import { KindProvider, type InvoiceKind } from "./lib/kind";
import { useInvoices } from "./lib/useInvoices";
import { InvoiceTable } from "./components/InvoiceTable";
import { InvoiceSkeleton } from "./components/InvoiceSkeleton";
import { EmptyCard, ErrorCard, FilterChip, NoResultsCard } from "./components/InvoiceStates";
import { PostDialog } from "./components/PostDialog";
import { PostToast } from "./components/PostToast";
import { Pager, paginate } from "./components/Pager";
import { ResultStatus } from "./components/ResultStatus";
import { CloseIcon, PlusIcon, SearchIcon } from "./components/icons";
import "./invoices.css";

const PAGE_SIZE = 10;
type Tab = "all" | InvoiceStatus;

/** The invoice list shared by the Sales and Purchases pages (Figma draws them as the same screen). */
export function InvoiceListPage({ session, kind }: { session: Session; kind: InvoiceKind }) {
  const { ns, icon } = kind;
  const { t, lang } = useI18n();
  const navigate = useNavigate();

  const { status, invoices, parties, setInvoices, reload } = useInvoices(kind, session.access);
  // The people shown on the rows and in the dialog are the loaded ones, so they come from the same source as the list.
  const liveKind = useMemo(() => ({ ...kind, parties }), [kind, parties]);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [customer, setCustomer] = useState("all");
  const [page, setPage] = useState(1);
  const [postKey, setPostKey] = useState<string | null>(null);
  const [toastNo, setToastNo] = useState<string | null>(null);
  const [postError, setPostError] = useState<{ no: string; forbidden: boolean } | null>(null);
  // Invoices whose post request is still running: their button stays but ignores clicks, so one invoice is never posted twice.
  const postingRef = useRef(new Set<string>());
  const [posting, setPosting] = useState<ReadonlySet<string>>(() => new Set());
  const markPosting = (key: string, on: boolean) => {
    if (on) postingRef.current.add(key);
    else postingRef.current.delete(key);
    setPosting(new Set(postingRef.current));
  };
  const searchRef = useRef<HTMLInputElement>(null);
  const afterRetry = useRef(false);

  useEffect(() => {
    document.title = t(`${ns}page.title`) + " · Wethaq";
  }, [t]);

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
  const filtered = useMemo(() => (tab === "all" ? scoped : scoped.filter((r) => r.status === tab)), [scoped, tab]);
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
    if (!postKey) return;
    const key = postKey;
    setPostKey(null);
    if (postingRef.current.has(key)) return;
    const row = invoices.find((r) => rowKey(r) === key);
    if (!row) return;
    const no = row.no;
    setPostError(null);
    // A connected row is posted on the server first. A refused post keeps the draft and says so.
    let patch: Partial<Invoice> = {};
    if (row.id && kind.post) {
      markPosting(key, true);
      try {
        patch = await kind.post(row.id, session.access);
      } catch (e) {
        markPosting(key, false);
        setPostError({ no, forbidden: e instanceof ApiError && e.status === 403 });
        return;
      }
      markPosting(key, false);
    }
    // The row takes what the server answered (date, total); its number and party stay as listed.
    setInvoices((list) => list.map((r) => (rowKey(r) === key ? { ...r, ...patch, id: r.id, no: r.no, party: r.party, status: "posted" as const } : r)));
    setToastNo(no);
    // The Post button disappears with the row's new state. Focus goes to that row's arrow; when the row also
    // leaves the list (the Draft tab), to the next Post button, or to the active tab if none is left.
    window.setTimeout(() => {
      const next =
        document.querySelector<HTMLElement>(`[data-view="${CSS.escape(key)}"]`) ??
        document.querySelector<HTMLElement>(".invoice-table .btn--row") ??
        document.querySelector<HTMLElement>('.sales-tab[aria-selected="true"]');
      next?.focus();
    }, 0);
  };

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
        <PageTopbar title={t(`${ns}page.title`)} icon={icon} wholeCompany={!session.user?.branch_id} />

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
            {/* The invoice form is not designed yet, so the button is shown as unavailable. */}
            <button type="button" className="btn btn--primary btn--new" aria-disabled="true" title={t("nav.soon")} onClick={(e) => e.preventDefault()}>
              <PlusIcon />
              {t("sales.new")}
              <span className="sr-only"> ({t("nav.soon")})</span>
            </button>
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
                value="all"
                options={[{ value: "all", label: t("sales.month") }]}
                onChange={() => {}}
                label={t("sales.period")}
                ariaLabel={t("sales.period")}
                disabled
              />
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

          {postError && <p className="sales-post-error" role="alert">{t(postError.forbidden ? "sales.postForbidden" : "sales.postFailed", { no: postError.no })}</p>}
          {loading && <InvoiceSkeleton />}
          {failed && <ErrorCard onRetry={retry} />}
          {empty && <EmptyCard newLabel={t("sales.new")} soon={t("nav.soon")} />}

          {noResults && (
            <>
              <div className="filter-chips">
                {/* The period has one value for now, so its chip has nothing to remove. */}
                <FilterChip label={t("sales.period") + " " + t("sales.month")} />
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
              <InvoiceTable rows={rows} onPost={setPostKey} posting={posting} fill={pages > 1} />

              <Pager info={t("sales.showing", { from, to, total: filtered.length })} current={current} pages={pages} onGo={setPage} />
            </>
          )}
        </main>

        {toastNo && <PostToast invoiceNo={toastNo} onClose={closeToast} />}
      </div>

      <PostDialog invoice={post} onConfirm={confirmPost} onCancel={() => setPostKey(null)} />
    </div>
    </KindProvider>
  );
}
