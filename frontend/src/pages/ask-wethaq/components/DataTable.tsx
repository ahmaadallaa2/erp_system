import { useState } from "react";
import { useI18n } from "../../../lib/i18n";
import type { TableColumn, TableData } from "../types";
import iconArrowDown from "../assets/icon-arrowdown.svg";

/** Colour of a signed change, from its first character and what a rise means for this column. */
function toneOf(v: string, polarity: TableColumn["polarity"] = "up-good"): string {
  const up = v.startsWith("+");
  const down = v.startsWith("\u2212") || v.startsWith("-");
  if ((!up && !down) || polarity === "neutral") return " tone-flat";
  return up === (polarity === "up-good") ? " tone-up" : " tone-down";
}

function cellClass(c: TableColumn, value: string, strong: boolean): string | undefined {
  let cls = "";
  if (c.numeric) cls += " is-num";
  if (c.delta) cls += " is-delta" + toneOf(value, c.polarity);
  else if (strong) cls += " is-strong";
  return cls.trim() || undefined;
}

function Cell({ c, value, strong }: { c: TableColumn; value: string; strong: boolean }) {
  return <td className={cellClass(c, value, strong)}>{c.numeric ? <span className="num">{value}</span> : value}</td>;
}

/** The answer's data as rows (frame I, FR-20). Numbers sit at the end of their column. */
export function DataTable({ table, caption }: { table: TableData; caption: string }) {
  const { t } = useI18n();
  const label = table.columns[0]?.key;
  // Rows arrive newest first; the sorted column's header flips them (oldest first matches the chart).
  const [asc, setAsc] = useState(false);
  const order = table.rows.map((_, i) => i);
  if (asc) order.reverse();
  return (
    <div className="answer-table-wrap">
      <table className="answer-table">
        <caption className="sr-only">{caption}</caption>
        <colgroup>
          {table.columns.map((c) => (
            <col key={c.key} style={c.width ? { inlineSize: c.width + "px" } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {table.columns.map((c) => {
              const sorted = table.sortedBy === c.key;
              return (
                <th
                  key={c.key}
                  scope="col"
                  className={(c.numeric ? "is-num" : "") + (sorted ? " is-sorted" : "") || undefined}
                  aria-sort={sorted ? (asc ? "ascending" : "descending") : undefined}
                >
                  {sorted ? (
                    <button type="button" className="th-sorted" onClick={() => setAsc((v) => !v)} title={t("askpage.sortFlip")}>
                      <span>{c.title}</span>
                      <img src={iconArrowDown} width={14} height={14} alt="" className={asc ? "th-sorted__asc" : undefined} />
                    </button>
                  ) : (
                    c.title
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          <tr className="answer-table__gap" aria-hidden="true">
            <td colSpan={table.columns.length} />
          </tr>
          {order.map((i) => {
            const r = table.rows[i];
            const hl = table.highlightRow === i;
            return (
              <tr key={i} className={"answer-table__row" + (hl ? " is-hl" : "")}>
                {table.columns.map((c) => (
                  <Cell key={c.key} c={c} value={r[c.key] ?? ""} strong={hl && (c.key === label || !!c.emphasis)} />
                ))}
              </tr>
            );
          })}
        </tbody>
        {table.total && (
          <tfoot>
            <tr>
              {table.columns.map((c) => (
                <Cell key={c.key} c={c} value={table.total?.[c.key] ?? ""} strong />
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
