import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { useI18n } from "../../lib/i18n";
import { useTitle } from "../../lib/useTitle";
import { can } from "../../lib/access";
import type { Session } from "../../lib/session";
import { errorText } from "../../lib/serverText";
import { DateRange, NO_RANGE } from "../../components/ui/DateRange";
import { Sidebar } from "../../components/Sidebar";
import { PageTopbar } from "../../components/PageTopbar";
import { Select } from "../../components/Select";
import { Money } from "../../components/Money";
import { drawnTable, TableTools } from "../../components/ui/exports";
import { TabList } from "../../components/TabList";
import { nextSort, type SortState } from "../../components/SortHeader";
import { useSettled } from "../../lib/paged";
import { isoDateText, type Invoice } from "./lib/data";
import { loadEveryInvoice, postInvoice, type InvoiceQuery, type InvoiceSortKey } from "./lib/invoicesApi";
import { KindProvider, type InvoiceKind } from "./lib/kind";
import { loadInvoiceLines } from "./lib/lines";
import { useInvoices } from "./lib/useInvoices";
import { InvoiceTable } from "./components/InvoiceTable";
import { InvoiceSkeleton } from "./components/InvoiceSkeleton";
import { EmptyCard, ErrorCard, FilterChip, NoResultsCard } from "./components/InvoiceStates";
import { PostDialog } from "./components/PostDialog";
import { PostToast } from "./components/PostToast";
import { Pager, pageRange } from "./components/Pager";
import { ResultStatus } from "./components/ResultStatus";
import { CloseIcon, PlusIcon, SearchIcon } from "./components/icons";
import "./invoices.css";

type Tab = InvoiceQuery["tab"];
const TAB_IDS: readonly Tab[] = ["all", "draft", "posted", "overdue", "cancelled"];
/** Newest first, as the API sends the list. */
const DEFAULT_SORT: SortState<InvoiceSortKey> = { key: "date", dir: "desc" };

/** The invoice list shared by the Sales and Purchases pages (Figma draws them as the same screen). */
export function InvoiceListPage({ session, ns }: { session: Session; ns: InvoiceKind }) {
  const { t, lang } = useI18n();

  // The tab and the filters live in the address too, so the dashboard and the ledger can link to a filtered list
  // (/sales?tab=draft, /sales?q=SINV-00022, /sales?party=<id>&from=2026-01-01&to=2026-01-31) and a reload keeps what the person was looking at.
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const p = params.get("tab") as Tab | null;
    return p && TAB_IDS.includes(p) ? p : "all";
  });
  const [query, setQuery] = useState(() => params.get("q") ?? "");
  const [sort, setSort] = useState<SortState<InvoiceSortKey>>(DEFAULT_SORT);
  const [customer, setCustomer] = useState(() => params.get("party") || "all");
  const [range, setRange] = useState(() => ({ from: params.get("from") ?? "", to: params.get("to") ?? "" }));
  const [page, setPage] = useState(1);
  const search = useSettled(query);
  const access = session.access;
  const listQuery = useMemo<InvoiceQuery>(() => ({ tab, search, party: customer, from: range.from, to: range.to, sort, page }), [tab, search, customer, range, sort, page]);
  const { status, data, updating, reload } = useInvoices(ns, access, listQuery);
  const { rows, parties } = data;

  const [post, setPost] = useState<Invoice | null>(null);
  const [toastNo, setToastNo] = useState<string | null>(null);
  // Why the open dialog's post was refused. It shows inside the dialog, which stays open on the same draft.
  const [postError, setPostError] = useState<string | null>(null);
  // After a post the Post button is gone: this says which row position to move the focus to once the list re-renders.
  const [focusAfterPost, setFocusAfterPost] = useState<number | null>(null);
  // Invoices whose post request is still running: their button stays but ignores clicks, so one invoice is never posted twice.
  const postingRef = useRef(new Set<string>());
  const [posting, setPosting] = useState<ReadonlySet<string>>(() => new Set());
  const markPosting = (id: string, on: boolean) => {
    if (on) postingRef.current.add(id);
    else postingRef.current.delete(id);
    setPosting(new Set(postingRef.current));
  };
  const searchRef = useRef<HTMLInputElement>(null);
  // Stable, so the dialog reads the lines once per invoice and not on every render.
  const loadLines = useCallback((id: string) => loadInvoiceLines(ns, id, access), [ns, access]);
  const afterRetry = useRef(false);

  useTitle(t(`${ns}page.title`));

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
    for (const [key, value] of Object.entries({ party: customer === "all" ? "" : customer, ...range })) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a change of the page's own state writes the address
  }, [tab, query, customer, range]);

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
    void reload();
  };

  const loading = status === "loading";
  const failed = status === "error";
  const empty = status === "ready" && data.drafts + data.posted + data.cancelled === 0;
  const noResults = status === "ready" && !empty && data.total === 0;

  const clearFilters = () => {
    setTab("all");
    setQuery("");
    setCustomer("all");
    setRange(NO_RANGE);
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

  const { pages, current, from, to } = pageRange(data.total, page);

  const confirmPost = async () => {
    if (!post || postingRef.current.has(post.id)) return;
    const { id, no } = post;
    // Where the row sits on this page, so the focus can go to the draft that takes its place.
    const position = rows.findIndex((r) => r.id === id);
    setPostError(null);
    // The invoice is posted on the server first, with the dialog still open. A refused post keeps the draft
    // and says why in the dialog, so the person can go back or try again.
    markPosting(id, true);
    try {
      await postInvoice(ns, id, access);
    } catch (e) {
      markPosting(id, false);
      // The server's reason (not enough stock, no lines...) is what tells the person what to fix.
      setPostError(t("sales.postRefused", { no, reason: errorText(t, e).replace(/\.?$/, ".") }));
      return;
    }
    setPost(null);
    setToastNo(no);
    // The row, the counts and the totals come from the server again. Until they arrive the row's button stays inert.
    await reload();
    markPosting(id, false);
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
  }, [focusAfterPost]);

  const skipToMain = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    document.getElementById("main-content")?.focus();
  };

  const closeToast = useCallback(() => setToastNo(null), []);

  const customerOptions = [
    { value: "all", label: t("sales.all") },
    ...parties.map((c) => ({ value: c.id, label: c.name })),
  ];

  const tabLabel = (id: Tab) => t(id === "cancelled" ? "status.cancelled" : "sales.tab." + id);
  const add = can(session.user, `${ns}.invoice.create`) && (
    <Link className="btn btn--primary btn--new" to={`/${ns}/new`}><PlusIcon />{t(`doc.new.${ns}`)}</Link>
  );
  const tabs: { id: Tab; count: number }[] = [
    { id: "all", count: data.counts.draft + data.counts.posted + data.counts.cancelled },
    { id: "draft", count: data.counts.draft },
    { id: "posted", count: data.counts.posted },
    { id: "overdue", count: data.counts.overdue },
    { id: "cancelled", count: data.counts.cancelled },
  ];

  // Spoken after every change of the list (the visible counts sit in the pager, which comes and goes).
  const resultText = status !== "ready" || empty ? "" : noResults ? t("sales.none.title") : t("sales.showing", { from, to, total: data.total });

  return (
    <KindProvider kind={ns}>
    <div className="shell">
      <a className="skip-link" href="#main-content" onClick={skipToMain}>{t("a11y.skip")}</a>
      <Sidebar session={session} active={ns} />

      <div className="main sales-main">
        <PageTopbar title={t(`${ns}page.title`)} session={session} />

        <main className="sales-content" id="main-content" tabIndex={-1}>
          <ResultStatus text={resultText} />
          {/* The toast is mounted after the fact, so it is announced from this region that is always there. */}
          <p className="sr-only" role="status" aria-live="polite">{toastNo ? t("sales.toast", { no: toastNo }) : ""}</p>
          <div className="sales-intro">
            <div className="sales-intro__note">
              <p className="sales-intro__sub">{t(`${ns}.sub`)}</p>
            </div>
            {add}
          </div>

          <section className="sales-kpis" aria-label={t(`${ns}page.title`)} aria-busy={loading || undefined}>
            <div className="sales-kpis__item">
              <p className="sales-kpis__label">{t("sales.k.oldest")}</p>
              <p className="sales-kpis__value">
                {figure(
                  data.oldestDraft ? (
                    <>
                      {isoDateText(data.oldestDraft.date, lang)}
                      <span className="sales-kpis__sub"><span className="num">{data.oldestDraft.no}</span></span>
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
              <p className="sales-kpis__value">{figure(<Money value={data.postedTotal} />)}</p>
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
                      <span className="num">{data.drafts}</span>
                      {data.drafts > 0 && <span className="sales-kpis__sub"><Money value={data.draftTotal} /></span>}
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
                    {tabLabel(x.id)}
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
              <DateRange
                value={range}
                onChange={(r) => {
                  setRange(r);
                  setPage(1);
                }}
              />
            </div>
          )}

          {loading && <InvoiceSkeleton />}
          {failed && <ErrorCard onRetry={retry} />}
          {empty && <EmptyCard action={add} />}

          {noResults && (
            <>
              <div className="filter-chips">
                {tab !== "all" && (
                  <FilterChip
                    label={t("sales.c.status") + ": " + tabLabel(tab)}
                    removeLabel={t("sales.chip.remove", { label: t("sales.c.status") + ": " + tabLabel(tab) })}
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
                    label={t(`${ns}.customer`) + " " + (parties.find((c) => c.id === customer)?.name ?? "")}
                    removeLabel={t("sales.chip.remove", { label: t(`${ns}.customer`) + " " + (parties.find((c) => c.id === customer)?.name ?? "") })}
                    onRemove={() => setCustomer("all")}
                  />
                )}
                {(range.from || range.to) && (
                  <FilterChip
                    label={t("ui.period") + ": " + [range.from, range.to].map((d) => (d ? isoDateText(d, lang) : "…")).join(" – ")}
                    removeLabel={t("sales.chip.remove", { label: t("ui.period") })}
                    onRemove={() => setRange(NO_RANGE)}
                  />
                )}
              </div>
              <NoResultsCard onClear={clearFilters} />
            </>
          )}

          {status === "ready" && !empty && !noResults && (
            <div className={"list-page" + (updating ? " is-loading" : "")} aria-busy={updating || undefined}>
              <div className="list-tools">
                <TableTools title={t(`${ns}page.title`)} load={async () => drawnTable(await loadEveryInvoice(ns, listQuery), (part) => <KindProvider kind={ns}><InvoiceTable rows={part} onPost={() => {}} canPost={false} sort={sort} onSort={() => {}} /></KindProvider>)} />
              </div>
              <InvoiceTable
                rows={rows}
                onPost={(invoice) => {
                  setPostError(null);
                  setPost(invoice);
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

              <Pager info={t("sales.showing", { from, to, total: data.total })} current={current} pages={pages} onGo={setPage} />
            </div>
          )}
        </main>

        {toastNo && <PostToast invoiceNo={toastNo} onClose={closeToast} />}
      </div>

      <PostDialog
        invoice={post}
        loadLines={loadLines}
        busy={post !== null && posting.has(post.id)}
        error={postError}
        onConfirm={confirmPost}
        onCancel={() => {
          setPost(null);
          setPostError(null);
        }}
      />
    </div>
    </KindProvider>
  );
}
