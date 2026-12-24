import { useI18n } from "../../../lib/i18n";
import type { AnswerView } from "../types";
import { currencyUnit, formatNumber } from "../format";
import type { NumberFormat } from "../types";
import iconChevDownGreen from "../assets/icon-chevdown-green.svg";
import iconChevUpGreen from "../assets/icon-chevup-green.svg";
import iconCopy from "../assets/icon-copy.svg";
import iconDownload from "../assets/icon-download.svg";

/** Plain-text summary of an answer, for the clipboard. */
function answerText(a: AnswerView, unit: string): string {
  const withUnit = (v: number, f: NumberFormat) => formatNumber(v, f) + (f === "currency" && unit ? " " + unit : "");
  const lines = [a.title, a.subtitle];
  if (a.main) lines.push(withUnit(a.main.value, a.main.format));
  for (const s of a.stats) lines.push(`${s.label}: ${withUnit(s.value, s.format)}`);
  return lines.join("\n");
}

/** The answer's table as CSV (UTF-8 with BOM so Excel reads Arabic). */
function downloadCsv(a: AnswerView, unit: string) {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  // First row: what the numbers are, including the currency.
  // Numbers as numbers: no thousands separators, ASCII minus, no plus sign, an empty cell for a dash.
  const cell = (c: AnswerView["table"]["columns"][number], v: string) =>
    !c.numeric ? v : v === "\u2014" ? "" : v.replace(/,/g, "").replace(/\u2212/g, "-").replace(/^\+/, "");
  const line = (r: Record<string, string>) => a.table.columns.map((c) => cell(c, r[c.key] ?? ""));
  const rows = [[a.title + " — " + a.subtitle + (unit ? " (" + unit + ")" : "")], a.table.columns.map((c) => c.title), ...a.table.rows.map(line)];
  if (a.table.total) rows.push(line(a.table.total));
  const csv = "﻿" + rows.map((r) => r.map(esc).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  const name = (a.title + " - " + a.subtitle).replace(/[\\/:*?"<>|·]+/g, " ").replace(/\s+/g, " ").trim();
  link.download = (name || "wethaq-answer") + ".csv";
  link.click();
  URL.revokeObjectURL(url);
}

interface Props {
  answer: AnswerView;
  sourcesOpen: boolean;
  onToggleSources: () => void;
}

/** Row under the answer card: sources toggle and data time at the start, copy and export at the end. */
export function AnswerMeta({ answer, sourcesOpen, onToggleSources }: Props) {
  const { t } = useI18n();
  const unit = currencyUnit(answer.currency, t);
  return (
    <div className="answer-meta">
      <div className="answer-meta__start">
        {answer.sources && (
          <button type="button" className="sources-btn" aria-expanded={sourcesOpen} onClick={onToggleSources}>
            <span>{t(sourcesOpen ? "askpage.sourcesHide" : "askpage.sources")}</span>
            <img src={sourcesOpen ? iconChevUpGreen : iconChevDownGreen} width={16} height={16} alt="" />
          </button>
        )}
        <p className="answer-meta__time">
          {t("askpage.updated")} <span>{answer.updatedAt ?? "—"}</span>
        </p>
      </div>
      <div className="answer-meta__end">
        <button type="button" className="meta-btn" onClick={() => void navigator.clipboard?.writeText(answerText(answer, unit))}>
          <img src={iconCopy} width={16} height={16} alt="" />
          <span>{t("askpage.copy")}</span>
        </button>
        <button type="button" className="meta-btn" onClick={() => downloadCsv(answer, unit)}>
          <img src={iconDownload} width={16} height={16} alt="" />
          <span>{t("askpage.export")}</span>
        </button>
      </div>
    </div>
  );
}
