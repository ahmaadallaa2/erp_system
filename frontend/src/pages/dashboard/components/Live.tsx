/* What waits for the user and the newest invoices, from GET /api/dashboard/ (dashboardApi.ts). Both are of today. */
import { Fragment } from "react";
import { Link } from "react-router";
import { useI18n } from "../../../lib/i18n";
import { Icon, type IconName } from "../../../components/Icon";
import { Money } from "../../../components/Money";
import { intText } from "../../../lib/format";
import { isoDateText } from "../../invoices/lib/data";
import { draftsHref } from "../../../lib/routes";
import type { DashboardData, DashboardInvoice, PayrollStep } from "../dashboardApi";
import { CardHead } from "./CardHead";

const PAYROLL_PAGES: Record<PayrollStep, string> = { runs_to_approve: "/payroll", advances_to_approve: "/advances?status=requested", runs_to_pay: "/payroll", advances_to_pay: "/advances?status=approved" };
const LATEST = 10;
const invoiceHref = (i: DashboardInvoice) => (i.kind === "sale" ? "/sales/" : "/purchases/") + i.id;

function Skel({ w }: { w: number }) {
  return <span className="skel" style={{ inlineSize: w }} aria-hidden="true" />;
}

function StatusBadge({ r }: { r: DashboardInvoice }) {
  const { t } = useI18n();
  return r.status === "draft" ? (
    <span className="badge badge--draft">{t("status.draft")}</span>
  ) : r.status === "cancelled" ? (
    <span className="badge badge--draft">{t("status.cancelled")}</span>
  ) : (
    <span className="badge badge--paid">{t("sales.s.posted")}</span>
  );
}

/** What waits, as counts. The newest drafts themselves are in the list of the newest invoices. */
export function LiveFollowUp({ data, loading }: { data: DashboardData; loading: boolean }) {
  const { t } = useI18n();
  const row = (label: string, count: number, action: string, to: string, icon: IconName, actionLabel: string) => (
    <li className="fu-row">
      <span className="icon-chip">
        <Icon name={icon} />
      </span>
      <div className="fu-row__text">
        <div className="fu-row__label">{t(label)}</div>
        <div className="fu-row__count">{loading ? <Skel w={32} /> : <span className="num">{intText(count)}</span>}</div>
      </div>
      {/* The visible word is short ("Review"); the accessible name says what it opens. Nothing to open at zero. */}
      {!loading && count > 0 && (
        <Link className="link-btn" to={to} aria-label={actionLabel}>
          {t(action)}
        </Link>
      )}
    </li>
  );
  const { sales, purchases, inventory, payments, stockDrafts, transfersWaiting, ownersWaiting, payrollWaiting } = data;
  return (
    <section className="card" id="followup">
      <CardHead icon="list" title={t("fu.title")} subtitle={t("fu.subtitle")} />
      <ul className="fu-list">
        {/* Each row opens its list already filtered, not the whole list. */}
        {(loading || inventory) && row("fu.lowStock", inventory?.low ?? 0, "fu.view", "/inventory?status=low", "box", t("fu.lowStock.go"))}
        {(loading || sales) && row("fu.drafts.sale", sales?.drafts ?? 0, "fu.review", draftsHref("sale"), "list", t("fu.drafts.sale.go"))}
        {(loading || purchases) && row("fu.drafts.purchase", purchases?.drafts ?? 0, "fu.review", draftsHref("purchase"), "cart", t("fu.drafts.purchase.go"))}
        {sales && sales.overdue > 0 && row("fu.overdue.sale", sales.overdue, "fu.view", "/sales?tab=overdue", "list", t("fu.overdue.sale.go"))}
        {purchases && purchases.overdue > 0 && row("fu.overdue.purchase", purchases.overdue, "fu.view", "/purchases?tab=overdue", "cart", t("fu.overdue.purchase.go"))}
        {payments && row("fu.drafts.payment", payments.drafts, "fu.review", "/payments?tab=draft", "cash", t("fu.drafts.payment.go"))}
        {stockDrafts !== null && row("fu.drafts.stock", stockDrafts, "fu.review", "/inventory?tab=moves&stage=draft", "box", t("fu.drafts.stock.go"))}
        {transfersWaiting !== null && transfersWaiting > 0 && row("fu.transfers", transfersWaiting, "fu.review", "/transfers?tab=waiting", "swap", t("fu.transfers.go"))}
        {payrollWaiting.map(([step, n]) => <Fragment key={step}>{row("fu." + step, n, "fu.review", PAYROLL_PAGES[step], step.startsWith("runs") ? "list" : "cash", t("fu.go") + " " + t("fu." + step))}</Fragment>)}
        {ownersWaiting > 0 && row("fu.owners", ownersWaiting, "fu.review", "/owners", "list", t("fu.owners.go"))}
      </ul>
    </section>
  );
}

export function RecentInvoices({ data, loading }: { data: DashboardData; loading: boolean }) {
  const { t, lang } = useI18n();
  const rows = data.latest.slice(0, LATEST);
  return (
    <section className="card" id="transactions">
      <CardHead icon="swap" title={t("tx.title")} subtitle={t("dash.tx.subtitle", { n: LATEST })} />
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">{t("tx.no")}</th>
              <th scope="col">{t("tx.date")}</th>
              <th scope="col">{t("tx.party")}</th>
              <th scope="col">{t("tx.kind")}</th>
              <th scope="col">{t("tx.status")}</th>
              <th scope="col">{t("tx.amount")}</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }, (_, i) => (
                <tr key={i} aria-hidden="true">
                  <td><Skel w={84} /></td>
                  <td><Skel w={90} /></td>
                  <td><Skel w={180} /></td>
                  <td><Skel w={60} /></td>
                  <td><Skel w={60} /></td>
                  <td><Skel w={90} /></td>
                </tr>
              ))
            ) : rows.length === 0 ? (
              <tr>
                <td className="td-empty" colSpan={6}>{t("dash.tx.empty")}</td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id}>
                  <td className="td-no">
                    <Link className="ref-link" to={invoiceHref(r)}><span className="num">{r.no}</span></Link>
                  </td>
                  <td className="td-muted">{isoDateText(r.date, lang)}</td>
                  <td className="td-name"><bdi>{r.partyName}</bdi></td>
                  <td><span className={"badge badge--" + r.kind}>{t("kind." + r.kind)}</span></td>
                  <td><StatusBadge r={r} /></td>
                  <td className="td-amount"><Money value={r.total} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
