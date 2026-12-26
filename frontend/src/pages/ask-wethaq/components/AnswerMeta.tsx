import { useI18n } from "../../../lib/i18n";
import type { TFn } from "../../../lib/types";
import { useToast } from "../../../components/ui/Toast";
import { figureText, isNumeric, unitText, withoutMarks } from "../../../components/charts/format";
import { factRows } from "../format";
import type { AnswerView } from "../types";
import iconChevDownGreen from "../assets/icon-chevdown-green.svg";
import iconChevUpGreen from "../assets/icon-chevup-green.svg";
import iconCopy from "../assets/icon-copy.svg";
import iconDownload from "../assets/icon-download.svg";
import { updatedText } from "./SourcesPanel";

const facts = (a: AnswerView, t: TFn): string[] => factRows(a.facts, t).map(([label, text]) => `${label}: ${withoutMarks(text)}`);

/** Plain-text summary of an answer, for the clipboard. A number never leaves the page without saying what it is. */
function answerText(a: AnswerView, t: TFn): string {
  return [a.title, ...facts(a, t), ...a.kpis.map((k) => `${k.label}: ${figureText(k, t)}`), a.explanation].filter(Boolean).join("\n");
}

/** The answer's table as CSV (UTF-8 with BOM so Excel reads Arabic). Numbers stay as the server sent them. */
function downloadCsv(a: AnswerView, t: TFn) {
  // A name that starts like a formula must not run in a spreadsheet.
  const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) && !isNumeric(v) ? "'" + v : v);
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = [
    [a.title],
    ...facts(a, t).map((line) => [line]),
    a.table.columns.map((c) => c.title + (unitText(c, t) ? ` (${unitText(c, t)})` : "")),
    ...a.table.rows.map((r) => a.table.columns.map((c) => r[c.key] ?? "")),
  ];
  const csv = "\ufeff" + rows.map((r) => r.map((v) => esc(safe(v))).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  const name = withoutMarks(a.title).replace(/[\\/:*?"<>|·]+/g, " ").replace(/\s+/g, " ").trim();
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
  const { t, lang } = useI18n();
  const toast = useToast();
  const copy = () =>
    // The clipboard is missing on an insecure address and may be refused.
    (navigator.clipboard?.writeText(answerText(answer, t)) ?? Promise.reject()).then(
      () => toast(t("askpage.copied")),
      () => toast(t("askpage.copyFailed"))
    );
  return (
    <div className="answer-meta">
      <div className="answer-meta__start">
        <button type="button" className="sources-btn" aria-expanded={sourcesOpen} onClick={onToggleSources}>
          <span>{t(sourcesOpen ? "askpage.sourcesHide" : "askpage.sources")}</span>
          <img src={sourcesOpen ? iconChevUpGreen : iconChevDownGreen} width={16} height={16} alt="" />
        </button>
        <p className="answer-meta__time">
          {t("askpage.updated")} <span>{updatedText(answer.sources.updatedAt, lang) ?? t("askpage.f.unknown")}</span>
        </p>
      </div>
      <div className="answer-meta__end">
        <button type="button" className="meta-btn" onClick={() => void copy()}>
          <img src={iconCopy} width={16} height={16} alt="" />
          <span>{t("askpage.copy")}</span>
        </button>
        {answer.table.rows.length > 0 && (
          <button type="button" className="meta-btn" onClick={() => downloadCsv(answer, t)}>
            <img src={iconDownload} width={16} height={16} alt="" />
            <span>{t("askpage.export")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
