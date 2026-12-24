import { useI18n } from "../../../lib/i18n";
import type { Metrics } from "../lib/types";
import { fmtDate } from "../lib/data";
import { segName } from "../lib/labels";
import { CardHead } from "./CardHead";
import { Icon } from "../../../components/Icon";
import { Money } from "../../../components/Money";

interface Props {
  metrics: Metrics;
  onGoto: (target: string) => void;
}

export function FollowUp({ metrics: m, onGoto }: Props) {
  const { t } = useI18n();
  const drafts = [...m.drafts].sort((a, b) => b.ord - a.ord);

  const row = (label: string, count: number, action: string, target: string) => (
    <li className="fu-row">
      <span className="icon-chip">
        <Icon name={label === "fu.drafts" ? "list" : "box"} />
      </span>
      <div className="fu-row__text">
        <div className="fu-row__label">{t(label)}</div>
        <div className="fu-row__count num">{count}</div>
      </div>
      <button className="link-btn" type="button" onClick={() => onGoto(target)}>
        {t(action)}
      </button>
    </li>
  );

  return (
    <section className="card" id="followup">
      <CardHead icon="list" title={t("fu.title")} subtitle={t("fu.subtitle")} />
      <ul className="fu-list">
        {row("fu.lowStock", m.lowStock.length, "fu.view", "inventory")}
        {row("fu.drafts", m.drafts.length, "fu.review", "transactions")}
      </ul>
      <h3 className="subhead">{t("fu.latestDrafts")}</h3>
      {drafts.length === 0 ? (
        <p className="empty">{t("fu.noDrafts")}</p>
      ) : (
        <ul className="plain-list">
          {drafts.map((d) => (
            <li className="fu-draft" key={d.no}>
              <div style={{ minInlineSize: 0 }}>
                <div className="fu-draft__name">{d.customer}</div>
                <div className="fu-draft__meta">
                  <span className="num">{d.no}</span> · <span className="num">{fmtDate(d)}</span> · {segName(d.seg, t)}
                </div>
              </div>
              <div className="fu-draft__amount">
                <Money value={d.amount} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
