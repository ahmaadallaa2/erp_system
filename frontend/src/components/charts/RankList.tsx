import type { CSSProperties } from "react";
import { Link } from "react-router";
import { useI18n } from "../../lib/i18n";
import { compactValue, formatValue } from "./format";
import { toneColor } from "./tone";
import type { Tone } from "./types";
import "./charts.css";

export interface RankRow {
  id: string;
  name: string;
  /** Decimal text of the server. */
  value: string;
  /** Percent of the whole, as decimal text. */
  share?: string | null;
  /** A colour of its own, when the rows are the series of another chart. */
  tone?: Tone;
  /** The list behind this row, filtered. */
  href?: string;
}

/**
 * `bars` compares names, a bar under each. `parts` are the whole cut into its parts: one strip, and the names as its key.
 * `steps` is the same for parts that have an order of their own, such as ages: one colour, darker with every step.
 */
export type RankLook = "bars" | "parts" | "steps";

const PARTS = ["var(--color-green)", "var(--color-navy-mid)", "var(--color-mark-green)", "var(--color-navy-chart)", "var(--color-mark-gold)", "var(--color-navy-soft)"];
const REST = "var(--color-slate-soft)";
const STEPS = ["var(--color-navy-soft)", "var(--color-navy-chart)", "var(--color-navy-mid)", "var(--color-text)"];

/** Names with their amounts: the text is the figure, the drawing only compares. */
export function RankList({ rows, look = "bars", rtl, label }: { rows: RankRow[]; look?: RankLook; rtl: boolean; label: string }) {
  const { t } = useI18n();
  const numbers = rows.map((r) => Math.max(0, Number(r.value)));
  const max = Math.max(...numbers, 0);
  const strip = look !== "bars" && max > 0;
  const color = (r: RankRow, i: number) => (r.tone ? toneColor(r.tone) : look === "steps" ? STEPS[Math.min(i, STEPS.length - 1)] : look === "parts" ? (PARTS[i] ?? REST) : toneColor("main"));
  return (
    <div className={"rank rank--" + look}>
      {strip && (
        <div className="rank-strip" aria-hidden="true">
          {rows.map((r, i) => numbers[i] > 0 && <span key={r.id} title={r.name} style={{ flexGrow: numbers[i], background: color(r, i) }} />)}
        </div>
      )}
      <ol className="rank-list" aria-label={label}>
        {rows.map((r, i) => (
          <li className="rank-row" key={r.id} style={{ "--key": color(r, i), "--i": i } as CSSProperties}>
            <span className="rank-row__name" title={r.name} dir="auto">
              {r.href ? <Link className="rank-row__link" to={r.href}><bdi>{r.name}</bdi></Link> : <bdi>{r.name}</bdi>}
            </span>
            <span className="rank-row__value" title={formatValue(r.value, "currency")}>{compactValue(Number(r.value), Number(r.value), t, rtl)}</span>
            {r.share !== undefined && <span className="rank-row__share num">{r.share ? formatValue(r.share, "percent") : ""}</span>}
            {!strip && <span className="rank-row__bar" aria-hidden="true">{numbers[i] > 0 && <span className="rank-row__fill" style={{ inlineSize: (numbers[i] / max) * 100 + "%" }} />}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
