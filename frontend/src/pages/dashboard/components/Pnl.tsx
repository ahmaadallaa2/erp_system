import { useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { Filters, Metrics } from "../lib/types";
import { pctText } from "../../../lib/format";
import { PARTIAL_MONTH } from "../lib/data";
import { periodLabel } from "../lib/labels";
import { CardHead } from "./CardHead";
import { Icon } from "../../../components/Icon";
import { Money } from "../../../components/Money";

interface Props {
  metrics: Metrics;
  filters: Filters;
}

export function Pnl({ metrics: m, filters: f }: Props) {
  const { t } = useI18n();
  const [openOpex, setOpenOpex] = useState(false);
  const period = periodLabel(f, t) + (f.to === PARTIAL_MONTH ? " " + t("pnl.partial") : "");
  const loss = m.net < 0;
  const margin = m.sales ? (m.net / m.sales) * 100 : 0;

  const sub = (label: string, value: number) => (
    <div className="pl-line pl-line--sub" key={label}>
      <span>{label}</span>
      <strong><Money value={value} /></strong>
    </div>
  );

  return (
    <section className="card" id="pnl">
      <CardHead icon="scale" title={t("pnl.title")} subtitle={period} />
      <div className="pl-divide">
        <div className="pl-line">
          <span>{t("pnl.revenue")}</span>
          <strong><Money value={m.sales} /></strong>
        </div>
        <div>
          <div className="pl-line">
            <button className="pl-toggle" type="button" aria-expanded={openOpex} onClick={() => setOpenOpex((o) => !o)}>
              {t("pnl.expenses")}
              <Icon name="chevron" />
            </button>
            <strong><Money value={m.expenses} /></strong>
          </div>
          <div className="pl-sub">
            {sub(t("pnl.cogs"), m.purchases)}
            {sub(t("pnl.opex"), m.opex)}
            {openOpex && <div className="pl-breakdown">{m.opexBreakdown.map((o) => sub(t(o.key), o.value))}</div>}
          </div>
        </div>
      </div>
      <div className={"pl-net" + (loss ? " pl-net--loss" : "")} aria-live="polite">
        <div className="pl-net__head">
          <span>{loss ? t("pnl.netLoss") : t("pnl.netProfit")}</span>
          <span className="pl-net__margin">
            {t("pnl.margin")} <span className="num">{pctText(margin, false)}</span>
          </span>
        </div>
        <p className="pl-net__value"><Money value={m.net} /></p>
        <p className="pl-net__note">
          <b className="num">{pctText(m.trend.net)}</b> {t("pnl.vsLast")}
        </p>
      </div>
    </section>
  );
}
