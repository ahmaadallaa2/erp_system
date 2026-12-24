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
import { draftsHref, invoiceListHref } from "../../../lib/routes";
import type { DashboardData, DashboardInvoice } from "../dashboardApi";
import { CardHead } from "./CardHead";

const LATEST = 10;

function Skel({ w }: { w: number }) {
  return <span className="skel" style={{ inlineSize: w }} aria-hidden="true" />;
}

export function LiveKpis({ data, loading }: { data: DashboardData; loading: boolean }) {
  const { t } = useI18n();
  const cards: { title: string; value: number; note: string; icon: IconName }[] = [
    { title: "kpi.sales", value: data.sales, note: "dash.note.sales", icon: "cash" },
    { title: "kpi.purchases", value: data.purchases, note: "dash.note.purchases", icon: "cart" },
    { title: "kpi.recv", value: data.receivable, note: "dash.note.recv", icon: "hand" },
    { title: "kpi.pay", value: data.payable, note: "dash.note.pay", icon: "bank" },
  ];
  return (
    <section className="kpis" id="kpis" aria-label={t("a11y.kpis")} aria-busy={loading || undefined}>
      {cards.map((c) => (
        <article className="kpi" key={c.title}>
          <div className="kpi__head">
            <span className="icon-chip">
              <Icon name={c.icon} />
            </span>
            <h3 className="kpi__title">{t(c.title)}</h3>
          </div>
          <p className="kpi__value">{loading ? <Skel w={140} /> : <Money value={c.value} digits={0} />}</p>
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
  const drafts = data.drafts.slice(0, 4);
  const saleDrafts = data.drafts.filter((d) => d.kind === "sale").length;
  const purchaseDrafts = data.drafts.length - saleDrafts;
  return (
    <section className="card" id="followup">
      <CardHead icon="list" title={t("fu.title")} subtitle={t("fu.subtitle")} />
      <ul className="fu-list">
        {/* Each row opens its list already filtered, not the whole list. */}
        {row("fu.lowStock", data.lowStock, "fu.view", "/inventory?status=low", "box", t("fu.lowStock.go"))}
        {row("fu.drafts.sale", saleDrafts, "fu.review", draftsHref("sale"), "list", t("fu.drafts.sale.go"))}
        {row("fu.drafts.purchase", purchaseDrafts, "fu.review", draftsHref("purchase"), "cart", t("fu.drafts.purchase.go"))}
      </ul>
      <h3 className="subhead">{t("fu.latestDrafts")}</h3>
      {loading ? null : drafts.length === 0 ? (
        <p className="empty">{t("dash.noDrafts")}</p>
      ) : (
        <ul className="plain-list">
          {drafts.map((d) => (
            <li key={d.kind + (d.id ?? d.no)}>
              {/* The whole row opens that draft in its list, ready to review and post. */}
              <Link className="fu-draft" to={draftsHref(d.kind, d.no)}>
                <div style={{ minInlineSize: 0 }}>
                  <div className="fu-draft__name"><bdi>{d.partyName}</bdi></div>
                  <div className="fu-draft__meta">
                    <span className="num">{d.no}</span> · {isoDateText(d.date, lang)} · {t("kind." + d.kind)}
                  </div>
                </div>
                <div className="fu-draft__amount">
                  <Money value={d.cents / 100} />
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
  const rows = data.invoices.slice(0, LATEST);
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
                <tr key={r.kind + (r.id ?? r.no)}>
                  <td className="td-no">
                    {invoiceListHref(r.no) ? (
                      <Link className="ref-link" to={invoiceListHref(r.no)!}><span className="num">{r.no}</span></Link>
                    ) : (
                      <span className="num">{r.no}</span>
                    )}
                  </td>
                  <td className="td-muted">{isoDateText(r.date, lang)}</td>
                  <td className="td-name"><bdi>{r.partyName}</bdi></td>
                  <td><span className={"badge badge--" + r.kind}>{t("kind." + r.kind)}</span></td>
                  <td><StatusBadge r={r} /></td>
                  <td className="td-amount"><Money value={r.cents / 100} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
