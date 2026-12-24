import { useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { Filters, Metrics } from "../lib/types";
import { compactText, currencyLabel } from "../../../lib/format";
import { CardHead } from "./CardHead";

const R = 70;
const CIRC = 2 * Math.PI * R;
const GAP = 3;

interface Props {
  metrics: Metrics;
  filters: Filters;
  onSeg: (segId: string) => void;
}

/** Sales by segment. Clicking a slice or a list row filters the dashboard; the list rows are real buttons,
    so the same action is reachable from the keyboard. */
export function Mix({ metrics: m, filters: f, onSeg }: Props) {
  const { t } = useI18n();
  const [hoverSeg, setHoverSeg] = useState<string | null>(null);

  const total = m.mix.reduce((a, s) => a + s.value, 0);
  let cum = 0;
  const slices = m.mix.map((s) => {
    const frac = total ? s.value / total : 0;
    const start = cum;
    cum += frac;
    return { s, frac, start };
  });

  const hv = hoverSeg ? m.mix.find((s) => s.id === hoverSeg) : undefined;
  const sel = m.mix.find((s) => s.id === f.seg);
  const hover = (id: string | null) => ({ onMouseEnter: () => setHoverSeg(id), onMouseLeave: () => setHoverSeg(null) });

  return (
    <section className="card" id="mix">
      <CardHead icon="pie" title={t("mix.title")} subtitle={t("mix.subtitle")} />
      <div className="donut">
        <svg viewBox="0 0 200 200" role="img" aria-label={t("mix.aria")}>
          <circle className="donut__track" cx="100" cy="100" r={R} fill="none" strokeWidth="26" style={{ cursor: "default" }} />
          {slices.map(({ s, frac, start }) => {
            const len = Math.max(frac * CIRC - GAP, 0);
            const dimmed = f.seg !== "all" && f.seg !== s.id;
            const active = hoverSeg === s.id || f.seg === s.id;
            return (
              <circle
                key={s.id}
                className={"seg-" + s.idx}
                data-seg={s.id}
                cx="100"
                cy="100"
                r={R}
                fill="none"
                strokeWidth={active ? 32 : 26}
                strokeDasharray={`${len.toFixed(2)} ${(CIRC - len).toFixed(2)}`}
                strokeDashoffset={(-(start * CIRC) - GAP / 2).toFixed(2)}
                opacity={dimmed && hoverSeg !== s.id ? 0.3 : 1}
                onClick={() => onSeg(s.id)}
                {...hover(s.id)}
              />
            );
          })}
        </svg>
        <div className="donut__center">
          <div>
            {hv ? (
              <>
                <div className="donut__label">{t(hv.key)}</div>
                <div className="donut__value num">{hv.pct.toFixed(1)}%</div>
              </>
            ) : (
              <>
                <div className="donut__label">{sel ? t(sel.key) : t("mix.total")}</div>
                <div className="donut__value num">{compactText(sel ? sel.value : total, t)}</div>
                <div className="donut__label">{currencyLabel(t)}</div>
              </>
            )}
          </div>
        </div>
      </div>
      <ul className="seg-list">
        {m.mix.map((s) => (
          <li key={s.id}>
            <button className={"seg-btn seg-" + s.idx} type="button" aria-pressed={f.seg === s.id} onClick={() => onSeg(s.id)} {...hover(s.id)}>
              <span className="seg-sw" />
              <span className="seg-btn__name">{t(s.key)}</span>
              <span className="seg-btn__pct num">{s.pct.toFixed(1)}%</span>
              <span className="seg-btn__val num">{compactText(s.value, t)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
