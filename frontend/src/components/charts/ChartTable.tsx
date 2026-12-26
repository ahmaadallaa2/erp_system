import { Link } from "react-router";
import { useI18n } from "../../lib/i18n";
import { Blank } from "../ui/badges";
import { formatValue, unitText } from "./format";
import type { TableView } from "./types";
import "./charts.css";

/** The data of a chart as rows (FR-20), in the order of the server. Numbers sit at the end of their column. */
export function ChartTable({ table, caption }: { table: TableView; caption: string }) {
  const { t } = useI18n();
  if (table.rows.length === 0) return <p className="viz-wait">{t("askpage.table.none")}</p>;
  return (
    // Focusable, so the keyboard can scroll a long table.
    <div className="answer-table-wrap" role="region" aria-label={caption} tabIndex={0}>
      <table className="answer-table" style={{ minInlineSize: table.columns.length * 130 }}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {table.columns.map((c) => {
              const unit = unitText(c, t);
              return <th key={c.key} scope="col" className={c.numeric ? "is-num" : undefined}>{c.title + (unit ? ` (${unit})` : "")}</th>;
            })}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => (
            <tr key={i} className="answer-table__row">
              {table.columns.map((c, at) => {
                const link = at === 0 ? table.links?.[i] : undefined;
                const value = r[c.key];
                return (
                  <td key={c.key} className={c.numeric ? "is-num" : undefined}>
                    {value === null ? <Blank /> : c.numeric ? <span className="num">{formatValue(value, c.format)}</span> : link ? <Link className="ref-link" to={link}><bdi>{value}</bdi></Link> : <bdi>{value}</bdi>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
