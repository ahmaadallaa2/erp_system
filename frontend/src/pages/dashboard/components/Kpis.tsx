import { useI18n } from "../../../lib/i18n";
import type { Metrics } from "../lib/types";
import { pctText } from "../../../lib/format";
import { Icon, type IconName } from "../../../components/Icon";
import { Money } from "../../../components/Money";

/** "good" (a rise is good), "bad" (a rise is bad) or "neutral". */
type Polarity = "good" | "bad" | "neutral";

function Sparkline({ data, tone }: { data: number[]; tone: "green" | "slate" }) {
  const { lang } = useI18n();
  if (data.length < 2) return null;
  const w = 84, h = 34;
  const min = Math.min(...data), max = Math.max(...data);
  const span = max - min || 1;
  const pts = data.map((v, i) => {
    const step = lang === "ar" ? data.length - 1 - i : i; // time flows with the reading direction
    return [(step / (data.length - 1)) * (w - 8) + 4, h - 5 - ((v - min) / span) * (h - 12)];
  });
  const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  const last = pts[pts.length - 1];
  return (
    <svg className={"spark spark--" + tone} width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last[0].toFixed(1)} cy={last[1].toFixed(1)} r="3" fill="var(--color-white)" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}

/** The arrow and the sign come from the same rounded number that is printed. */
export function TrendPill({ value, polarity }: { value: number; polarity: Polarity }) {
  const { t } = useI18n();
  const r = Math.round(value * 10) / 10;
  const dir: "up" | "down" | "flat" = r > 0 ? "up" : r < 0 ? "down" : "flat";
  const tone =
    polarity === "neutral" || dir === "flat" ? "" : (dir === "up") === (polarity === "good") ? " trend--good" : " trend--bad";
  return (
    <span className={"trend" + tone} data-dir={dir}>
      <span className="sr-only">{t("trend." + dir)}</span>
      <span style={{ display: "inline-flex", width: 14, height: 14 }}>
        <Icon name={dir} />
      </span>
      <span className="num">{pctText(r)}</span>
    </span>
  );
}

interface Card {
  title: string;
  value: number;
  trend: number;
  pol: Polarity;
  key: "sales" | "purchases" | "recv" | "pay";
  icon: IconName;
  tone: "green" | "slate";
}

export function Kpis({ metrics: m }: { metrics: Metrics }) {
  const { t } = useI18n();
  /* Trend colour rule (pol): green when the change helps the company, red when it hurts, grey when
     it depends on context.
       sales      "good"    a rise is good.
       purchases  "neutral" spend follows sales volume, so a rise is neither good nor bad on its own.
       recv       "bad"     more unpaid customer invoices means slower cash collection.
       pay        "bad"     a larger balance owed to suppliers is a growing liability. */
  const cards: Card[] = [
    { title: "kpi.sales", value: m.sales, trend: m.trend.sales, pol: "good", key: "sales", icon: "cash", tone: "green" },
    { title: "kpi.purchases", value: m.purchases, trend: m.trend.purchases, pol: "neutral", key: "purchases", icon: "cart", tone: "slate" },
    { title: "kpi.recv", value: m.recv, trend: m.trend.recv, pol: "bad", key: "recv", icon: "hand", tone: "green" },
    { title: "kpi.pay", value: m.pay, trend: m.trend.pay, pol: "bad", key: "pay", icon: "bank", tone: "slate" },
  ];
  return (
    <section className="kpis" id="kpis" aria-label={t("a11y.kpis")}>
      {cards.map((c) => (
        <article className="kpi" key={c.key}>
          <div className="kpi__head">
            <span className="icon-chip">
              <Icon name={c.icon} />
            </span>
            <h3 className="kpi__title">{t(c.title)}</h3>
          </div>
          <p className="kpi__value">
            <Money value={c.value} digits={0} />
          </p>
          <div className="kpi__foot">
            <div>
              <TrendPill value={c.trend} polarity={c.pol} />
              <p className="kpi__note">{t("kpi.note")}</p>
            </div>
            <Sparkline data={m.rows.map((r) => r[c.key])} tone={c.tone} />
          </div>
        </article>
      ))}
    </section>
  );
}
