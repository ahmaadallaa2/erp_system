import { useI18n } from "../../../lib/i18n";
import type { Metrics } from "../lib/types";
import { compactText, currencyLabel, moneyText, niceScale } from "../../../lib/format";
import { PARTIAL_DAY } from "../lib/data";
import { CardHead } from "./CardHead";

export function SalesChart({ metrics: m }: { metrics: Metrics }) {
  const { t } = useI18n();
  const rows = m.rows;
  const maxV = Math.max(...rows.map((r) => Math.max(r.sales, r.purchases)), 1);
  const sc = niceScale(maxV, 0, 4);
  const n = rows.length;

  const legend = (
    <ul className="legend">
      <li><span className="swatch swatch--sales" />{t("legend.sales")}</li>
      <li><span className="swatch swatch--purchases" />{t("legend.purchases")}</li>
      <li>
        <span className="swatch swatch--partial" />
        <span className="swatch swatch--partial-slate" />
        {t("legend.partial")}
      </li>
    </ul>
  );

  return (
    <section className="card" id="sales">
      <CardHead icon="bars" title={t("sales.title")} subtitle={t("sales.subtitle", { cur: currencyLabel(t) })} action={legend} />
      <div className="bchart">
        <div className="bchart__grid">
          {sc.ticks.map((tk) => (
            <div key={tk} className={"gl" + (tk === 0 ? " gl--zero" : "")} style={{ bottom: (tk / sc.max) * 100 + "%" }}>
              <span className="gl__label"><span className="num">{compactText(tk, t)}</span></span>
              <span className="gl__line" />
            </div>
          ))}
        </div>
        <div className="bgroups">
          {rows.map((r, i) => {
            const align = n < 3 ? "tip--mid" : i < n / 3 ? "tip--start" : i >= n - n / 3 ? "tip--end" : "tip--mid";
            const p = r.partial ? " bar--partial" : "";
            return (
              <div
                className="bgroup"
                key={r.m}
                tabIndex={0}
                role="img"
                aria-label={`${t(r.key)}: ${t("legend.sales")} ${moneyText(r.sales)}, ${t("legend.purchases")} ${moneyText(r.purchases)}`}
              >
                <div className="bgroup__bars">
                  <div className={"bar bar--sales" + p} style={{ height: (r.sales / sc.max) * 100 + "%" }} />
                  <div className={"bar bar--purchases" + p} style={{ height: (r.purchases / sc.max) * 100 + "%" }} />
                </div>
                <div className="bgroup__label">{t(r.key) + (r.partial ? "*" : "")}</div>
                <div className={"tip " + align}>
                  <div className="tip__title">
                    <span>{t(r.key)}</span>
                    {r.partial && <span>{t("tip.until", { day: PARTIAL_DAY })}</span>}
                  </div>
                  <div className="tip__row">
                    <span className="tip__key"><span className="tip__dot tip__dot--green" />{t("legend.sales")}</span>
                    <b className="num">{moneyText(r.sales)}</b>
                  </div>
                  <div className="tip__row">
                    <span className="tip__key"><span className="tip__dot tip__dot--slate" />{t("legend.purchases")}</span>
                    <b className="num">{moneyText(r.purchases)}</b>
                  </div>
                  <div className="tip__row tip__row--total">
                    <span>{t("tip.diff")}</span>
                    <b className="num">{moneyText(r.sales - r.purchases)}</b>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {rows.some((r) => r.partial) && <p className="section-footnote">{t("sales.partialNote", { day: PARTIAL_DAY })}</p>}
    </section>
  );
}
