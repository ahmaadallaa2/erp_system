import { useI18n } from "../../../lib/i18n";
import type { Metrics } from "../lib/types";
import { OTHER_CUSTOMER_COUNT } from "../lib/data";
import { CardHead } from "./CardHead";
import { Money } from "../../../components/Money";

export function Customers({ metrics: m }: { metrics: Metrics }) {
  const { t } = useI18n();
  const maxBal = Math.max(...m.customers.map((c) => c.balance), m.others.balance, 1);

  return (
    <section className="card" id="customers">
      <CardHead icon="users" title={t("cust.title")} subtitle={t("cust.subtitle")} />
      <ul className="rank">
        {m.customers.map((c, i) => (
          <li key={c.id} title={`${c.name} — ${c.pct.toFixed(1)}% ${t("cust.ofTotal")}`}>
            <div className="rank__top">
              <div className="rank__name">
                <span className="rank__no num">{i + 1}</span>
                <span>{c.name}</span>
              </div>
              <div className="rank__amount"><Money value={c.balance} /></div>
            </div>
            <div className="rank__bar">
              <div className="track">
                <div className="track__fill" style={{ width: (c.balance / maxBal) * 100 + "%" }} />
              </div>
              <span className="rank__pct num">{c.pct.toFixed(1)}%</span>
            </div>
          </li>
        ))}
        <li className="rank__others">
          <div className="rank__top">
            <div className="rank__name">
              <span>
                {t("cust.others")}{" "}
                <span style={{ color: "var(--color-text-muted)" }}>{t("cust.count", { n: OTHER_CUSTOMER_COUNT })}</span>
              </span>
            </div>
            <div className="rank__amount"><Money value={m.others.balance} /></div>
          </div>
          <div className="rank__bar">
            <div className="track">
              <div className="track__fill track__fill--slate" style={{ width: (m.others.balance / maxBal) * 100 + "%" }} />
            </div>
            <span className="rank__pct num">{m.others.pct.toFixed(1)}%</span>
          </div>
        </li>
      </ul>
      <div className="total-box">
        <span>{t("cust.total")}</span>
        <strong><Money value={m.recv} /></strong>
      </div>
    </section>
  );
}
