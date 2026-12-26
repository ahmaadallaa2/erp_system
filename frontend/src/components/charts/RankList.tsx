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

/** Names in order with a bar each: the text is the figure, the bar only compares. */
export function RankList({ rows, tone = "main", rtl, label }: { rows: RankRow[]; tone?: Tone; rtl: boolean; label: string }) {
  const { t } = useI18n();
  const max = Math.max(...rows.map((r) => Number(r.value)), 0);
  const shares = rows.some((r) => r.share !== undefined);
  return (
    <ol className={"rank-list" + (shares ? "" : " rank-list--plain")} aria-label={label} style={{ "--key": toneColor(tone) } as CSSProperties}>
      {rows.map((r) => (
        <li className="rank-row" key={r.id} style={r.tone && ({ "--key": toneColor(r.tone) } as CSSProperties)}>
          <span className="rank-row__name" title={r.name} dir="auto">
            {r.href ? <Link className="rank-row__link" to={r.href}><bdi>{r.name}</bdi></Link> : <bdi>{r.name}</bdi>}
          </span>
          <span className="rank-row__bar" aria-hidden="true">
            {Number(r.value) > 0 && <span className="rank-row__fill" style={{ inlineSize: (Number(r.value) / max) * 100 + "%" }} />}
          </span>
          <span className="rank-row__value" title={formatValue(r.value, "currency")}>{compactValue(Number(r.value), Number(r.value), t, rtl)}</span>
          {shares && <span className="rank-row__share num">{r.share ? formatValue(r.share, "percent") : ""}</span>}
        </li>
      ))}
    </ol>
  );
}
