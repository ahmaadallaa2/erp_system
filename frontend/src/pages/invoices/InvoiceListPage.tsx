import { useCallback, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { useReps } from "../../components/documents/RepField";
import { StatusBadge } from "../../components/documents/status";
import { Money } from "../../components/Money";
import { Select } from "../../components/Select";
import { nextSort } from "../../components/SortHeader";
import { TabList, tabPanelId } from "../../components/TabList";
import { orBlank } from "../../components/ui/badges";
import { draftBulk } from "../../components/ui/bulk";
import { DataTable, type Column } from "../../components/ui/DataTable";
import { DateRange, NO_RANGE } from "../../components/ui/DateRange";
import { PageShell } from "../../components/ui/PageShell";
import { SearchBox } from "../../components/ui/SearchBox";
import { useToast } from "../../components/ui/Toast";
import { can } from "../../lib/access";
import { decimalText, toCents } from "../../lib/decimal";
import { useFilter, useRange, useSort } from "../../lib/filters";
import { currencyLabel } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { useSettled } from "../../lib/paged";
import { errorText } from "../../lib/serverText";
import type { Session } from "../../lib/session";
import { useListState } from "../../lib/useList";
import { ChevronIcon, PlusIcon } from "./components/icons";
import { PostDialog } from "./components/PostDialog";
import { isoDateText, type Invoice } from "./lib/data";
import { loadEveryInvoice, postInvoice, type InvoiceQuery, type InvoiceSortKey } from "./lib/invoicesApi";
import { KindProvider, type InvoiceKind } from "./lib/kind";
import { loadInvoiceLines } from "./lib/lines";
import { useInvoices } from "./lib/useInvoices";

type Tab = InvoiceQuery["tab"];
const TABS: readonly Tab[] = ["all", "draft", "posted", "overdue", "cancelled"];

/** The invoice list shared by the Sales and Purchases pages. The figures above the table cover the whole list, whatever is searched. */
export function InvoiceListPage({ session, ns }: { session: Session; ns: InvoiceKind }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  // In the address, so the dashboard and the ledger can link to a list (/sales?tab=draft, /sales?party=<id>&from=2026-01-01).
  const list = useListState();
  const [tab, setTab] = useFilter<Tab>("tab", "all", TABS);
  const [party, setParty] = useFilter("party", "all");
  const [rep, setRep] = useFilter("rep", "all");
  const reps = useReps(session, ns === "sales");
  const [range, setRange] = useRange();
  const [sort, setSort] = useSort<InvoiceSortKey>("date", "desc");
  const search = useSettled(list.query);
  const access = session.access;
  const query = useMemo<InvoiceQuery>(() => ({ tab, search, party, rep, from: range.from, to: range.to, sort, page: list.page }), [tab, search, party, rep, range, sort, list.page]);
  const { status, data, forbidden, updating, reload } = useInvoices(ns, access, query);
  const every = useCallback(() => loadEveryInvoice(ns, query), [ns, query]);

  const [post, setPost] = useState<Invoice | null>(null);
  const [posting, setPosting] = useState(false);
  // Why the post was refused. It shows in the dialog, which stays open on the same draft.
  const [postError, setPostError] = useState<string | null>(null);
  // Stable, so the dialog reads the lines once per invoice and not on every render.
  const loadLines = useCallback((id: string) => loadInvoiceLines(ns, id, access), [ns, access]);
  const confirmPost = async () => {
    if (!post || posting) return;
    setPostError(null);
    setPosting(true);
    try {
      await postInvoice(ns, post.id, access);
      setPost(null);
      toast(t("sales.toast", { no: post.no }));
      await reload();
      // The button that opened the dialog left with the draft.
      document.querySelector<HTMLElement>('.sales-tab[aria-selected="true"]')?.focus();
    } catch (e) {
      // The server's reason (not enough stock, no lines...) is what tells the person what to fix.
      setPostError(t("sales.postRefused", { no: post.no, reason: errorText(t, e).replace(/\.?$/, ".") }));
    }
    setPosting(false);
  };

  const loading = status === "loading";
  const failed = status === "error";
  const unavailable = <><span aria-hidden="true">—</span><span className="sr-only">{t("sales.unavailable")}</span></>;
  /** A figure above the table: a placeholder while loading, a dash when the list could not load. */
  const figure = (ready: ReactNode) => (loading ? <span className="skel skel--kpi" aria-hidden="true" /> : failed ? unavailable : ready);
  const counts = { all: data.counts.draft + data.counts.posted + data.counts.cancelled, ...data.counts };
  const nothing = status === "ready" && data.drafts + data.posted + data.cancelled === 0;
  const may = (action: string) => can(session.user, `${ns}.invoice.${action}`);
  const title = t(`${ns}page.title`);
  const cur = currencyLabel(t);
  const add = may("create") && <Link className="btn btn--primary btn--new" to={`/${ns}/new`}><PlusIcon />{t(`doc.new.${ns}`)}</Link>;

  const money = (key: "total" | "net" | "vat" | "paid" | "left", label: string, more?: Partial<Column<Invoice>>): Column<Invoice> => ({
    key,
    header: `${label} (${cur})`,
    width: 160,
    end: true,
    cell: (r) => (key === "total" || key === "net" || toCents(r[key]) !== 0n ? <span className="num">{decimalText(r[key])}</span> : orBlank("")),
    ...more,
  });
  const columns: Column<Invoice>[] = [
    { key: "no", header: t("sales.c.no"), width: 162, sort: "no", cell: (r) => <Link className="row-link" to={`/${ns}/${r.id}`}><span className="num">{r.no}</span></Link> },
    { key: "date", header: t("sales.c.date"), width: 150, sort: "date", cell: (r) => <span className="cell-date">{isoDateText(r.date, lang)}</span> },
    { key: "party", header: t(`${ns}.c.customer`), sort: "party", text: (r) => r.partyName, cell: (r) => r.partyName },
    ...(reps.length > 0 ? [{ key: "rep", header: t("rep.one"), width: 150, extra: true, cell: (r) => orBlank(r.rep && <bdi>{r.rep}</bdi>) } satisfies Column<Invoice>] : []),
    { key: "branch", header: t("ui.branch"), width: 150, extra: true, cell: (r) => <bdi>{r.branch}</bdi> },
    { key: "warehouse", header: t("inv.c.branch"), width: 170, extra: true, cell: (r) => <bdi>{r.warehouse}</bdi> },
    { key: "due", header: t("credit.due"), width: 150, extra: true, cell: (r) => (r.due ? isoDateText(r.due, lang) : orBlank("")) },
    { key: "status", header: t("sales.c.status"), width: 150, cell: (r) => <StatusBadge status={r.status} /> },
    money("net", t("vat.net"), { extra: true }),
    money("vat", t("vat.tax"), { extra: true, width: 130 }),
    money("total", t("sales.c.total"), { sort: "total" }),
    money("paid", t("doc.paid"), { extra: true }),
    money("left", t("doc.due"), { extra: true }),
    { key: "notes", header: t("ui.notes"), extra: true, text: (r) => r.notes, cell: (r) => orBlank(r.notes) },
  ];

  return (
    <KindProvider kind={ns}>
      <PageShell session={session} active={ns} title={title}>
        <div className="sales-intro">
          <p className="sales-intro__sub">{t(`${ns}.sub`)}</p>
          {add}
        </div>

        <section className="sales-kpis" aria-label={title} aria-busy={loading || undefined}>
          <div className="sales-kpis__item">
            <p className="sales-kpis__label">{t("sales.k.oldest")}</p>
            <p className="sales-kpis__value">
              {figure(
                data.oldestDraft ? (
                  <>{isoDateText(data.oldestDraft.date, lang)}<span className="sales-kpis__sub"><span className="num">{data.oldestDraft.no}</span></span></>
                ) : (
                  <><span aria-hidden="true">—</span><span className="sr-only">{t("sales.k.noDrafts")}</span></>
                )
              )}
            </p>
          </div>
          <div className="sales-kpis__item">
            <p className="sales-kpis__label">{t(`${ns}.k.total`)}</p>
            <p className="sales-kpis__value">{figure(<Money value={data.postedTotal} />)}</p>
          </div>
          <div className="sales-kpis__item">
            {/* The drafts are the work to do here, so this figure is also the way to them. */}
            <button type="button" className="sales-kpis__go" disabled={loading || failed} onClick={() => setTab("draft")}>
              <span className="sales-kpis__label">{t("sales.k.drafts")}</span>
              <span className="sales-kpis__value">{figure(<><span className="num">{data.drafts}</span>{data.drafts > 0 && <span className="sales-kpis__sub"><Money value={data.draftTotal} /></span>}</>)}</span>
              <span className="sr-only">{t("sales.k.draftsGo")}</span>
            </button>
          </div>
        </section>

        <div className="sales-tabs">
          <TabList
            id="sales"
            label={t("sales.tabs")}
            tabs={TABS.map((id) => ({ id, label: <>{t(id === "cancelled" ? "status.cancelled" : "sales.tab." + id)}<span className="sales-tab__count num">{loading || failed ? unavailable : counts[id]}</span></> }))}
            value={tab}
            onChange={setTab}
            inert={failed}
          />
          {status === "ready" && !nothing && <p className="sales-tabs__note">{t("sales.periodNote")}</p>}
        </div>

        {!nothing && (
          <div className={"sales-filters" + (loading || failed ? " is-loading" : "")} inert={loading || failed}>
            <SearchBox value={list.query} onChange={list.setQuery} label={t(`${ns}.search`)} />
            <Select value={party} label={t(`${ns}.customer`)} options={[{ value: "all", label: t("sales.all") }, ...data.parties.map((c) => ({ value: c.id, label: c.name }))]} onChange={setParty} />
            {reps.length > 0 && <Select value={rep} label={t("rep.one") + ":"} options={[{ value: "all", label: t("sales.all") }, ...reps.map((r) => ({ value: r.id, label: r.name }))]} onChange={setRep} />}
            <DateRange value={range} onChange={setRange} />
          </div>
        )}

        <div role="tabpanel" id={tabPanelId("sales")} aria-labelledby={"sales-tab-" + tab}>
          <DataTable
            label={title}
            columns={columns}
            rows={data.rows}
            rowKey={(r) => r.id}
            total={data.total}
            every={every}
            page={list.page}
            onPage={list.setPage}
            status={status}
            forbidden={forbidden}
            updating={updating}
            retry={reload}
            filtered={!nothing}
            onClear={() => { setTab("all"); list.setQuery(""); setParty("all"); setRep("all"); setRange(NO_RANGE); }}
            empty={{ title: t(`${ns}.empty.title`), body: t("sales.empty.body"), action: add }}
            sort={sort}
            // Dates and totals read best largest first; numbers and names from the start.
            onSort={(key) => setSort((s) => nextSort(s, key as InvoiceSortKey, key === "date" || key === "total" ? "desc" : "asc"))}
            bulk={draftBulk<Invoice>(t, `/${ns}/invoices/`, { post: may("post"), remove: may("delete") }, { can: (r) => r.status === "draft", name: (r) => r.no, amount: (r) => r.total, order: (r) => r.date + r.no })}
            actions={(r) =>
              r.status === "draft" && may("post") ? (
                <button type="button" className="btn btn--outline btn--row" aria-label={t("sales.postRow", { no: r.no })} onClick={() => { setPostError(null); setPost(r); }}>{t("sales.post")}</button>
              ) : (
                <Link className="icon-btn" to={`/${ns}/${r.id}`} aria-label={t("sales.view", { no: r.no })}><ChevronIcon /></Link>
              )
            }
          />
        </div>
        <PostDialog invoice={post} loadLines={loadLines} busy={posting} error={postError} onConfirm={confirmPost} onCancel={() => { setPost(null); setPostError(null); }} />
      </PageShell>
    </KindProvider>
  );
}
