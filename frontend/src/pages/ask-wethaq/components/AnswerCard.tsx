import { useLayoutEffect, useRef, useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { AnswerView, Delta } from "../types";
import { currencyUnit, formatNumber, formatPctAbs } from "../format";
import iconArrowDownRed from "../assets/icon-arrowdown-red.svg";
import iconArrowUp from "../assets/icon-arrowup.svg";
import { BarChart } from "./BarChart";
import { DataTable } from "./DataTable";

/** Change against the comparison period. The arrow stays on the left in both languages, as in the design. */
function DeltaPill({ delta }: { delta: Delta }) {
  const { t } = useI18n();
  const r = Math.round(delta.pct * 10) / 10; // the arrow follows the number that is printed
  if (r === 0) {
    return (
      <p className="delta-pill delta-pill--flat" dir="ltr">
        <span className="sr-only">{t("trend.flat")}</span>
        <span className="delta-pill__dash" aria-hidden="true">—</span>
        <span dir="auto">
          <span className="num">{formatPctAbs(0)}</span> {delta.vsLabel}
        </span>
      </p>
    );
  }
  const up = r > 0;
  const polarity = delta.polarity ?? "up-good";
  // Green when the change is good news, red when it is bad news, grey when it is neither.
  const tone = polarity === "neutral" ? "neutral" : up === (polarity === "up-good") ? "good" : "bad";
  /* Arrows: the green asset points up, the red asset is drawn pointing up too and is turned 180° for a fall,
     as in frame L. A neutral change uses a plain glyph in the muted text colour. */
  let arrow;
  if (tone === "neutral") arrow = <span className="delta-pill__dash" aria-hidden="true">{up ? "↑" : "↓"}</span>;
  else if (tone === "good") arrow = <img src={iconArrowUp} width={14} height={14} alt="" className={up ? undefined : "delta-pill__turn"} />;
  else arrow = <img src={iconArrowDownRed} width={14} height={14} alt="" className={up ? undefined : "delta-pill__turn"} />;
  return (
    <p className={"delta-pill" + (tone === "bad" ? " delta-pill--down" : tone === "neutral" ? " delta-pill--flat" : "")} dir="ltr">
      <span className="sr-only">{t(up ? "trend.up" : "trend.down")}</span>
      {arrow}
      <span dir="auto">
        <span className="num">{formatPctAbs(delta.pct)}</span> {delta.vsLabel}
      </span>
    </p>
  );
}

function ViewToggle({ value, onChange }: { value: "chart" | "table"; onChange: (v: "chart" | "table") => void }) {
  const { t } = useI18n();
  return (
    <div className="view-toggle" role="group" aria-label={t("askpage.view.label")}>
      {(["chart", "table"] as const).map((v) => (
        <button key={v} type="button" className="view-toggle__opt" aria-pressed={value === v} onClick={() => onChange(v)}>
          {t(`askpage.view.${v}`)}
        </button>
      ))}
    </div>
  );
}

/** The main number shrinks from 40 to 32 to 28px to fit its column; it is never cut or shortened (frame N). */
const VALUE_SIZES: [number, number][] = [[40, 56], [32, 44], [28, 40]];

function MainValue({ text, unit }: { text: string; unit?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.whiteSpace = "nowrap";
      for (const [size, line] of VALUE_SIZES) {
        el.style.fontSize = size + "px";
        el.style.lineHeight = line + "px";
        if (el.scrollWidth <= el.clientWidth) return;
      }
      el.style.whiteSpace = "normal"; // still too wide at 28px: wrap rather than cut
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);
  return (
    <p className="answer-kpis__value" ref={ref}>
      <span className="num">{text}</span>
      {unit && <span className="cur">{unit}</span>}
    </p>
  );
}

/** One answer (frame B): title, the main number with its change, side figures, then a chart or the table. */
export function AnswerCard({ answer }: { answer: AnswerView }) {
  const { t } = useI18n();
  const unitOf = (format: string) => (format === "currency" ? currencyUnit(answer.currency, t) : undefined);
  const [view, setView] = useState<"chart" | "table">(answer.chart ? (answer.defaultView ?? "chart") : "table");

  return (
    <section className="answer-card" aria-label={answer.title}>
      <header className="answer-card__head">
        <div className="answer-card__titles">
          <h2 className="answer-card__title">{answer.title}</h2>
          <p className="answer-card__sub">{answer.subtitle}</p>
        </div>
        {answer.chart && <ViewToggle value={view} onChange={setView} />}
      </header>

      {answer.main && (
        <div className="answer-kpis">
          <div className="answer-kpis__main">
            <MainValue text={formatNumber(answer.main.value, answer.main.format)} unit={unitOf(answer.main.format)} />
            {answer.main.delta && <DeltaPill delta={answer.main.delta} />}
          </div>
          {answer.stats.length > 0 && (
            <>
              <span className="answer-kpis__divider" aria-hidden="true" />
              <div className="answer-stats">
                {answer.stats.map((s) => (
                  <div className="answer-stat" key={s.label}>
                    <p className="answer-stat__label">{s.label}</p>
                    <p className="answer-stat__value">
                      <span className="num">{formatNumber(s.value, s.format)}</span>
                      {unitOf(s.format) && <span className="cur">{unitOf(s.format)}</span>}
                    </p>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {view === "chart" && answer.chart ? (
        <BarChart points={answer.chart.points} label={answer.title + " — " + answer.subtitle} unit={unitOf("currency")} />
      ) : (
        <DataTable table={answer.table} caption={answer.title} />
      )}
    </section>
  );
}
