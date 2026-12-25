/*
 * Dashboard sections that show API data only (see dashboardApi.ts). The earlier sample-data sections
 * (charts, P&L, sales mix, top debtors) stay out until the backend has an endpoint for each.
 */
import { Link } from "react-router";
import { useI18n } from "../../../lib/i18n";
import { Icon, type IconName } from "../../../components/Icon";
import { Money } from "../../../components/Money";
import { intText } from "../../../lib/format";
import { isoDateText } from "../../invoices/lib/data";
import { draftsHref } from "../../../lib/routes";
import type { DashboardData, DashboardInvoice } from "../dashboardApi";
import { CardHead } from "./CardHead";

const LATEST = 10;
const invoiceHref = (i: DashboardInvoice) => (i.kind === "sale" ? "/sales/" : "/purchases/") + i.id;

function Skel({ w }: { w: number }) {
  return <span className="skel" style={{ inlineSize: w }} aria-hidden="true" />;
}

interface Kpi {
  title: string;
  note: string;
  icon: IconName;
  /** An amount of money, or a count of items. */
  value: number;
  count?: boolean;
}

const MAX_KPIS = 4;

/** The figures of the areas the user reads: money first, then stock, up to four cards. */
function kpisOf({ sales, purchases, payments, inventory }: DashboardData): Kpi[] {
  const cards: Kpi[] = [];
  if (sales) cards.push({ title: "kpi.sales", value: sales.posted, note: "dash.note.sales", icon: "cash" });
  if (purchases) cards.push({ title: "kpi.purchases", value: purchases.posted, note: "dash.note.purchases", icon: "cart" });
  // Receivables count every payment. A role that does not read payments gets what is left on the invoices instead.
  if (payments) {
    cards.push({ title: "kpi.recv", value: payments.receivable, note: "dash.note.recv", icon: "hand" });
    cards.push({ title: "kpi.pay", value: payments.payable, note: "dash.note.pay", icon: "bank" });
  } else {
    if (sales) cards.push({ title: "kpi.salesUnpaid", value: sales.unpaid, note: "dash.note.unpaid", icon: "hand" });
    if (purchases) cards.push({ title: "kpi.purchasesUnpaid", value: purchases.unpaid, note: "dash.note.unpaid", icon: "bank" });
  }
  if (inventory) {
    cards.push({ title: "kpi.lowStock", value: inventory.low, note: "dash.note.lowStock", icon: "box", count: true });
    cards.push({ title: "kpi.outOfStock", value: inventory.out, note: "dash.note.outOfStock", icon: "box", count: true });
    cards.push({ title: "kpi.items", value: inventory.items, note: "dash.note.items", icon: "list", count: true });
  }
  return cards.slice(0, MAX_KPIS);
}

export function LiveKpis({ data, loading }: { data: DashboardData; loading: boolean }) {
  const { t } = useI18n();
  const cards = kpisOf(data);
  return (
    <section className="kpis" id="kpis" aria-label={t("a11y.kpis")} aria-busy={loading || undefined}>
      {/* Which cards there are is known only with the answer, so the placeholders have no titles. */}
      {loading &&
        Array.from({ length: MAX_KPIS }, (_, i) => (
          <article className="kpi" key={i} aria-hidden="true">
            <div className="kpi__head">
              <Skel w={120} />
            </div>
            <p className="kpi__value"><Skel w={140} /></p>
            <p className="kpi__note"><Skel w={160} /></p>
          </article>
        ))}
      {!loading &&
        cards.map((c) => (
          <article className="kpi" key={c.title}>
            <div className="kpi__head">
              <span className="icon-chip">
                <Icon name={c.icon} />
              </span>
              <h3 className="kpi__title">{t(c.title)}</h3>
            </div>
            <p className="kpi__value">{c.count ? <span className="num">{intText(c.value)}</span> : <Money value={c.value} digits={0} />}</p>
            <p className="kpi__note">{t(c.note)}</p>
          </article>
        ))}
    </section>
  );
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

export function LiveFollowUp({ data, loading }: { data: DashboardData; loading: boolean }) {
  const { t, lang } = useI18n();
  const row = (label: string, count: number, action: string, to: string, icon: IconName, actionLabel: string) => (
    <li className="fu-row">
      <span className="icon-chip">
        <Icon name={icon} />
      </span>
      <div className="fu-row__text">
        <div className="fu-row__label">{t(label)}</div>
        <div className="fu-row__count num">{loading ? <Skel w={32} /> : intText(count)}</div>
      </div>
      {/* The visible word is short ("Review"); the accessible name says what it opens. Nothing to open at zero. */}
      {!loading && count > 0 && (
        <Link className="link-btn" to={to} aria-label={actionLabel}>
          {t(action)}
        </Link>
      )}
    </li>
  );
  const drafts = data.latestDrafts.slice(0, 4);
  const { sales, purchases, inventory, payments, stockDrafts } = data;
  return (
    <section className="card" id="followup">
      <CardHead icon="list" title={t("fu.title")} subtitle={t("fu.subtitle")} />
      <ul className="fu-list">
        {/* Each row opens its list already filtered, not the whole list. */}
        {(loading || inventory) && row("fu.lowStock", inventory?.low ?? 0, "fu.view", "/inventory?status=low", "box", t("fu.lowStock.go"))}
        {(loading || sales) && row("fu.drafts.sale", sales?.drafts ?? 0, "fu.review", draftsHref("sale"), "list", t("fu.drafts.sale.go"))}
        {(loading || purchases) && row("fu.drafts.purchase", purchases?.drafts ?? 0, "fu.review", draftsHref("purchase"), "cart", t("fu.drafts.purchase.go"))}
        {payments && row("fu.drafts.payment", payments.drafts, "fu.review", "/payments?tab=draft", "cash", t("fu.drafts.payment.go"))}
        {stockDrafts !== null && row("fu.drafts.stock", stockDrafts, "fu.review", "/inventory?tab=moves&stage=draft", "box", t("fu.drafts.stock.go"))}
      </ul>
      {(sales || purchases) && <h3 className="subhead">{t("fu.latestDrafts")}</h3>}
      {!sales && !purchases ? null : drafts.length === 0 ? (
        <p className="empty">{t("dash.noDrafts")}</p>
      ) : (
        <ul className="plain-list">
          {drafts.map((d) => (
            <li key={d.id}>
              {/* The whole row opens that draft, ready to review and post. */}
              <Link className="fu-draft" to={invoiceHref(d)}>
                <div style={{ minInlineSize: 0 }}>
                  <div className="fu-draft__name"><bdi>{d.partyName}</bdi></div>
                  <div className="fu-draft__meta">
                    <span className="num">{d.no}</span> · {isoDateText(d.date, lang)} · {t("kind." + d.kind)}
                  </div>
                </div>
                <div className="fu-draft__amount">
                  <Money value={d.total} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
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
