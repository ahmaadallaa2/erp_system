import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { useI18n } from "../../lib/i18n";
import { useTitle } from "../../lib/useTitle";
import type { Session } from "../../lib/session";
import { centerName, useCenters } from "../../components/documents/CenterField";
import { Sidebar } from "../../components/Sidebar";
import { PageTopbar } from "../../components/PageTopbar";
import { Select } from "../../components/Select";
import { Money } from "../../components/Money";
import { ReportTools } from "../../components/ui/exports";
import { TabList, tabPanelId } from "../../components/TabList";
import { moneyText } from "../../lib/format";
import { useRemote } from "../../lib/useRemote";
import { StateCard } from "../invoices/components/InvoiceStates";
import { ResultStatus } from "../invoices/components/ResultStatus";
import { AlertIcon, CheckIcon, DocIcon, SearchIcon } from "../invoices/components/icons";
import { XIcon } from "../inventory/components/icons";
import { LedgerTable, StatementTable, TrialBalanceTable, balanceSections, incomeSections } from "./components/ReportTables";
import { loadReports } from "./accountingApi";
import {
  EMPTY_REPORTS,
  UNBALANCED,
  isEmptyBalanceSheet,
  isEmptyReports,
  ledgerGroups,
  ledgerTotals,
  partnerKey,
  periodEndLabel,
  periodLabel,
  periodOf,
  periodOptions,
  serverDate,
  previewUnbalanced,
  statementTotals,
  trialTotals,
  type Period,
} from "./accountingData";
import "../invoices/invoices.css";
import "../inventory/inventory.css";

type Tab = "trial" | "income" | "balance" | "ledger";
const TABS: Tab[] = ["trial", "income", "balance", "ledger"];

/** The alert banner. Colours come from the design tokens; there is no separate stylesheet for this page. */
const BANNER: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  minBlockSize: 43,
  marginBlock: 16,
  padding: "10px 16px",
  border: "1px solid var(--color-danger)",
  borderRadius: 10,
  background: "var(--color-danger-soft-bg)",
  color: "var(--color-danger)",
  fontSize: 14,
};

const BANNER_ACTION: CSSProperties = {
  marginInlineStart: "auto",
  padding: 0,
  minBlockSize: 0,
  border: 0,
  background: "none",
  color: "inherit",
  font: "inherit",
  fontWeight: 600,
  textDecoration: "underline",
  cursor: "pointer",
  whiteSpace: "nowrap",
};

/** Accounting: four reports in tabs, all computed from posted entries only. */
export function AccountingPage({ session }: { session: Session }) {
  const { t, lang } = useI18n();

  // The report is in the address, because the menu links to each one.
  const [url, setUrl] = useSearchParams();
  const tab = TABS.find((x) => x === url.get("report")) ?? "trial";
  const setTab = (id: Tab) => {
    const next = new URLSearchParams(url);
    if (id === "trial") next.delete("report");
    else next.set("report", id);
    setUrl(next, { replace: true });
  };
  // A link may name the period: the report by cost center does.
  const [period, setPeriod] = useState<Period>(() => periodOptions().find((p) => p === url.get("period")) ?? periodOf(serverDate()));
  const access = session.access;
  // In the address too: the report by cost center links here.
  const centers = useCenters(session);
  const ofCenter = tab === "income" || tab === "ledger";
  const center = (ofCenter && url.get("center")) || "";
  const setCenter = (id: string) => {
    const next = new URLSearchParams(url);
    if (id) next.set("center", id);
    else next.delete("center");
    setUrl(next, { replace: true });
    setAccount("all");
    setPartner("all");
  };
  const centerChoices = [{ value: "", label: t("sales.all") }, ...centers.map((c) => ({ value: c.id, label: centerName(c) })), { value: "none", label: t("cc.without") }];
  // The four reports of the chosen period load together; picking another period loads them again.
  const load = useCallback(() => (previewUnbalanced() ? Promise.resolve(UNBALANCED) : loadReports(access, period, center)), [access, period, center]);
  const { status, data: reports, forbidden, reload } = useRemote(load, EMPTY_REPORTS);
  const [account, setAccount] = useState("all");
  const [partner, setPartner] = useState("all");
  const afterRetry = useRef(false);
  const report = useRef<HTMLDivElement>(null);

  useTitle(t("nav.reports"));

  useEffect(() => {
    if (!afterRetry.current) return;
    if (status === "loading") document.querySelector<HTMLElement>(".sales-loading")?.focus();
    if (status === "ready") {
      document.querySelector<HTMLElement>('.sales-tab[aria-selected="true"]')?.focus();
      afterRetry.current = false;
    }
  }, [status]);

  const loading = status === "loading";
  const failed = status === "error";
  const empty = status === "ready" && (tab === "balance" ? isEmptyBalanceSheet(reports) : isEmptyReports(reports));

  const ledger = useMemo(
    () => reports.ledger.filter((r) => (account === "all" || r.account === account) && (partner === "all" || partnerKey(r) === partner)),
    [reports, account, partner]
  );
  const trial = useMemo(() => trialTotals(reports.trial), [reports]);
  const stmt = useMemo(() => statementTotals(reports), [reports]);
  const gl = useMemo(() => ledgerTotals(ledger), [ledger]);
  const groups = useMemo(() => ledgerGroups(ledger, reports.opening), [ledger, reports]);
  const noResults = status === "ready" && !empty && tab === "ledger" && ledger.length === 0;
  // A balance sheet is cumulative, so its empty state talks about a date, not a period.
  const emptyTitleKey = tab === "balance" ? "acc.empty.titleAsOf" : "acc.empty.title";

  const resultText =
    status !== "ready"
      ? ""
      : empty
        ? t(emptyTitleKey)
        : noResults
          ? t("acc.none.title")
          : tab === "ledger"
            ? t("acc.tab.ledger") + " · " + t(ledger.length === 1 ? "acc.count.one" : "acc.count", { n: ledger.length })
            : t("acc.tab." + tab);
  const skipToMain = (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    document.getElementById("main-content")?.focus();
  };

  const unavailable = (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("sales.unavailable")}</span>
    </>
  );
  const figure = (ready: ReactNode) => (loading ? <span className="skel skel--kpi" aria-hidden="true" /> : failed ? unavailable : ready);
  const money = (cents: number) => <Money value={cents / 100} />;

  /** A balanced / unbalanced badge. */
  const badge = (balanced: boolean, balancedKey: string) => (
    <span className={"status " + (balanced ? "stock--in" : "stock--out")}>
      {balanced ? <CheckIcon /> : <XIcon />}
      {t(balanced ? balancedKey : "acc.s.unbalanced")}
    </span>
  );
  const noData = (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("acc.s.noData")}</span>
    </>
  );
  const statusFigure = (balanced: boolean, key: string) =>
    loading ? <span className="skel skel--pill" aria-hidden="true" style={{ inlineSize: 90 }} /> : failed ? unavailable : empty ? noData : badge(balanced, key);

  const stat = (label: string, value: ReactNode, extra?: ReactNode) => (
    <div className="sales-kpis__item" key={label}>
      <p className="sales-kpis__label">{label}</p>
      <p className="sales-kpis__value">{value}</p>
      {extra}
    </div>
  );
  const strip = (() => {
    if (tab === "trial")
      return [
        stat(t("acc.k.debit"), figure(money(trial.debit))),
        stat(t("acc.k.credit"), figure(money(trial.credit))),
        <div className="sales-kpis__item" key="status">
          <p className="sales-kpis__label">{t("acc.k.status")}</p>
          <div>{statusFigure(trial.balanced, "acc.s.balanced")}</div>
        </div>,
      ];
    if (tab === "income") {
      const loss = stmt.net < 0;
      return [
        stat(t("acc.k.income"), figure(money(stmt.income))),
        stat(t("acc.k.expenses"), figure(money(stmt.expenses))),
        stat(
          t("acc.k.net"),
          figure(money(stmt.net)),
          <p className="sales-kpis__label inv-kpis__note">
            {status === "ready" && loss ? (
              <span className="status stock--out"><XIcon />{t("acc.loss")}</span>
            ) : (
              t("acc.k.netNote")
            )}
          </p>
        ),
      ];
    }
    if (tab === "balance")
      return [
        stat(t("acc.k.assets"), figure(money(stmt.assets))),
        stat(t("acc.k.le"), figure(money(stmt.liabilitiesAndEquity))),
        <div className="sales-kpis__item" key="status">
          <p className="sales-kpis__label">{t("acc.k.bsStatus")}</p>
          <div>{statusFigure(stmt.balanced, "acc.s.bsBalanced")}</div>
        </div>,
      ];
    return [
      stat(t("acc.k.debit"), figure(money(gl.debit))),
      stat(t("acc.k.credit"), figure(money(gl.credit))),
      stat(t("acc.k.moves"), figure(<span className="num">{gl.count}</span>)),
    ];
  })();

  // The balance sheet is a position on a date, so its menu names each period by its last day. Periods that end on the
  // same day (Q4 and December) would then read the same, so only one of them is listed: the chosen one if it is among them.
  const periodChoices = (() => {
    const all = periodOptions().map((p) => ({ value: p, label: tab === "balance" ? periodEndLabel(p, lang) : periodLabel(p, lang) }));
    if (tab !== "balance") return all;
    const chosen = all.find((o) => o.value === period)?.label;
    const seen = new Set<string>();
    return all.filter((o) => {
      if (seen.has(o.label) || (o.label === chosen && o.value !== period)) return false;
      seen.add(o.label);
      return true;
    });
  })();
  // Each list only offers values that still have lines under the other filter, so a pick never ends in an empty result.
  const accountNames = new Map(reports.ledger.map((r) => [r.account, r.accountName[lang]]));
  const partnerNames = new Map(reports.ledger.flatMap((r) => (r.partner ? [[partnerKey(r), r.partner[lang]] as const] : [])));
  const accountCodes = [...new Set(reports.ledger.filter((r) => partner === "all" || partnerKey(r) === partner).map((r) => r.account))].sort();
  const partnerIds = [...new Set(reports.ledger.filter((r) => account === "all" || r.account === account).map(partnerKey).filter(Boolean))];
  const accountOptions = [
    { value: "all", label: t("sales.all") },
    ...accountCodes.map((code) => ({ value: code, label: code + " " + accountNames.get(code) })),
  ];
  const partnerOptions = [
    { value: "all", label: t("sales.all") },
    ...partnerIds.map((id) => ({ value: id, label: partnerNames.get(id) ?? id })),
  ];

  const table = (() => {
    if (tab === "trial") return <TrialBalanceTable groups={loading ? null : reports.trial} loading={loading} />;
    if (tab === "income")
      return (
        <StatementTable
          label={t("acc.tab.income")}
          sections={loading ? null : incomeSections(reports, { income: t("acc.sec.income"), expenses: t("acc.sec.expenses") })}
          closing={{ label: t("acc.k.net"), cents: stmt.net }}
          loading={loading}
        />
      );
    if (tab === "balance")
      return (
        <StatementTable
          label={t("acc.tab.balance")}
          sections={loading ? null : balanceSections(reports, { assets: t("acc.sec.assets"), liabilities: t("acc.sec.liabilities"), equity: t("acc.sec.equity") })}
          closing={{ label: t("acc.sec.totalLE"), cents: stmt.liabilitiesAndEquity }}
          loading={loading}
        />
      );
    return <LedgerTable groups={loading ? null : groups} loading={loading} showRunning={partner === "all" && !center} />;
  })();

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content" onClick={skipToMain}>{t("a11y.skip")}</a>
      <Sidebar session={session} active="accounting" />

      <div className="main sales-main">
        <PageTopbar title={t("nav.reports")} session={session} />

        <main className="sales-content" id="main-content" tabIndex={-1}>
          <ResultStatus text={resultText} />
          <div className="sales-intro inv-intro">
            <div className="sales-intro__note">
              <p className="sales-intro__sub">{t("acc.sub")}</p>
            </div>
          </div>

          <section className="sales-kpis inv-kpis" style={{ minBlockSize: 100, fontVariantNumeric: "tabular-nums" }} aria-label={t("acc.tab." + tab)} aria-busy={loading || undefined}>
            {strip}
          </section>

          {/* Each tab is its own report, so the tabs and the period stay usable after an error: they are a way to retry. */}
          <div className="sales-tabs">
            <TabList id="acc" label={t("acc.tabs")} tabs={TABS.map((id) => ({ id, label: t("acc.tab." + id) }))} value={tab} onChange={setTab} />
          </div>

          <div role="tabpanel" id={tabPanelId("acc")} aria-labelledby={"acc-tab-" + tab} style={{ display: "contents" }}>
          <div className={"sales-filters" + (loading ? " is-loading" : "")}>
            <Select
              value={period}
              options={periodChoices}
              onChange={(v) => { setPeriod(v as Period); setAccount("all"); setPartner("all"); }}
              label={t(tab === "balance" ? "acc.asof" : "acc.period")}
              ariaLabel={t(tab === "balance" ? "acc.asof" : "acc.period")}
            />
            {ofCenter && (centers.length > 0 || center) && <Select value={center} options={centerChoices} onChange={setCenter} label={t("cc.one")} ariaLabel={t("cc.one")} />}
            {tab === "ledger" && !empty && (
              <>
                <Select value={account} options={accountOptions} onChange={(v) => { setAccount(v); if (v !== "all" && partner !== "all" && !reports.ledger.some((r) => r.account === v && partnerKey(r) === partner)) setPartner("all"); }} label={t("acc.account")} ariaLabel={t("acc.account")} />
                <Select value={partner} options={partnerOptions} onChange={(v) => { setPartner(v); if (v !== "all" && account !== "all" && !reports.ledger.some((r) => partnerKey(r) === v && r.account === account)) setAccount("all"); }} label={t("acc.partner")} ariaLabel={t("acc.partner")} />
              </>
            )}
            {status === "ready" && !empty && !noResults && (
              <ReportTools
                title={t("acc.tab." + tab)}
                about={[
                  tab === "balance" ? periodEndLabel(period, lang) : periodLabel(period, lang),
                  ...(center ? [centerChoices.find((o) => o.value === center)?.label ?? ""] : []),
                  ...(tab === "ledger" ? [[account, accountOptions] as const, [partner, partnerOptions] as const].filter(([value]) => value !== "all").map(([value, options]) => options.find((o) => o.value === value)?.label ?? "") : []),
                ]}
                of={report}
              />
            )}
          </div>

          {/* The figures are the period's movement, not closing balances: said next to the table, not off in the tab row. */}
          {status === "ready" && !empty && tab === "trial" && <p className="acc-note">{t("acc.trialNote")}</p>}

          {status === "ready" && tab === "trial" && !empty && !trial.balanced && (
            <div role="alert" style={BANNER}>
              <AlertIcon />
              <span>{t("acc.unbalanced", { diff: moneyText(Math.abs(trial.debit - trial.credit) / 100) })}</span>
              <button type="button" style={BANNER_ACTION} onClick={() => setTab("ledger")}>{t("acc.viewLedger")}</button>
            </div>
          )}

          {loading && (
            <>
              {table}
              <p className="sales-loading" role="status" tabIndex={-1}>{t("acc.loading")}</p>
            </>
          )}

          {failed && (
            <div role="alert">
              <StateCard
                tone="danger"
                icon={<AlertIcon />}
                title={t("acc.err.title")}
                body={t(forbidden ? "acc.err.forbidden" : "acc.err.body")}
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

          {/* No button: reports fill in once an invoice or payment is posted. */}
          {empty && <StateCard icon={<DocIcon />} title={t(emptyTitleKey)} body={t("acc.empty.body")} action={null} />}

          {noResults && (
            <StateCard
              icon={<SearchIcon />}
              title={t("acc.none.title")}
              body={t("acc.none.body")}
              action={
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => {
                    setAccount("all");
                    setPartner("all");
                    // The card (and this button) leaves, so focus goes to the first ledger filter.
                    window.setTimeout(() => document.querySelectorAll<HTMLElement>(".sales-filters .field__btn")[1]?.focus(), 0);
                  }}
                >
                  {t("sales.none.clear")}
                </button>
              }
            />
          )}

          {status === "ready" && !empty && !noResults && <div ref={report}>{table}</div>}
          </div>
        </main>
      </div>
    </div>
  );
}
