import { useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { Metrics } from "../lib/types";
import { segName } from "../lib/labels";
import { CardHead } from "./CardHead";

export function Inventory({ metrics: m }: { metrics: Metrics }) {
  const { t } = useI18n();
  const [allLow, setAllLow] = useState(false);
  const items = allLow ? m.lowStock : m.lowStock.slice(0, 3);

  return (
    <section className="card" id="inventory">
      <CardHead icon="box" title={t("inv.title")} subtitle={t("inv.subtitle")} />
      <div className="inv-total">
        <div>
          <div className="inv-total__big num">{m.inventoryTotal}</div>
          <div className="inv-total__small">{t("inv.items")}</div>
        </div>
        <div className="inv-total__small">
          <b className="num" style={{ fontSize: 18 }}>{m.lowStock.length}</b> {t("inv.belowReorder")}
        </div>
      </div>
      <h3 className="subhead">{allLow ? t("inv.allLow") : t("inv.lowest")}</h3>
      {items.length === 0 ? (
        <p className="empty">{t("inv.none")}</p>
      ) : (
        <ul className="stock">
          {items.map((it) => {
            const ratio = Math.min(it.qty / it.min, 1);
            return (
              <li key={it.key}>
                <div className="stock__top">
                  <div>
                    <div className="stock__name">{t(it.key)}</div>
                    <div className="stock__seg">{segName(it.seg, t)}</div>
                  </div>
                  <div className="stock__qty">{t("inv.qty", { qty: it.qty, min: it.min, unit: t(it.unit) })}</div>
                </div>
                <div className="track" role="progressbar" aria-valuenow={it.qty} aria-valuemin={0} aria-valuemax={it.min} aria-label={t(it.key)}>
                  <div className="track__fill" style={{ width: ratio * 100 + "%" }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {m.lowStock.length > 3 && (
        <button className="link-btn" type="button" style={{ marginBlockStart: 12 }} onClick={() => setAllLow((v) => !v)}>
          {allLow ? t("inv.showLowest") : t("inv.showAll") + " (" + m.lowStock.length + ")"}
        </button>
      )}
    </section>
  );
}
