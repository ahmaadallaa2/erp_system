import { momentText } from "../../../lib/dates";
import { useI18n } from "../../../lib/i18n";
import type { Lang } from "../../../lib/types";
import { known, paramText, periodText, scopeText, toolText } from "../format";
import type { AnswerView } from "../types";

/** When the data was read. A day stays a day; a moment is shown in the time of this computer. */
export function updatedText(at: string | undefined, lang: Lang): string | undefined {
  if (!at) return undefined;
  return /T/.test(at) && !Number.isNaN(Date.parse(at)) ? momentText(at, lang) : at;
}

/** Where the answer's numbers come from: the data, the period and scope, and every tool with its parameters (FR-23). */
export function SourcesPanel({ answer }: { answer: AnswerView }) {
  const { t, lang } = useI18n();
  const s = answer.sources;
  const unknown = t("askpage.f.unknown");
  const facts: [string, string | undefined][] = [
    ["askpage.src.dataSource", s.dataSource ?? unknown],
    ["askpage.src.period", periodText(answer.facts.period, t)],
    ["askpage.src.scope", scopeText(answer.facts.scope, t, true)],
    ["askpage.src.updated", updatedText(s.updatedAt, lang) ?? unknown],
    ["askpage.src.currency", s.currency],
    ["askpage.src.timezone", s.timezone],
    ["askpage.src.documents", s.documentCount === undefined ? undefined : s.documentCount.toLocaleString("en-US")],
    ["askpage.src.text", s.explanation && t("askpage.src.text." + s.explanation)],
  ];
  return (
    <section className="sources-panel" aria-label={t("askpage.sources")}>
      <h2 className="sources-panel__title">{t("askpage.sources")}</h2>
      <dl className="src-facts">
        {facts.map(([k, v]) => v !== undefined && (
          <div key={k}>
            <dt>{t(k)}</dt>
            <dd><bdi>{v}</bdi></dd>
          </div>
        ))}
      </dl>
      <div className="src-how">
        <h3 className="src-how__title">{t("askpage.src.tools")}</h3>
        {s.tools.length === 0 && <p className="answer-meta__time">{unknown}</p>}
        <ol className="src-tools">
          {s.tools.map((tool, i) => (
            <li key={i}>
              <p className="src-tools__name">{toolText(t, tool.name)} <code dir="ltr">{tool.name}</code></p>
              {tool.params.length > 0 && (
                <dl className="src-params">
                  {tool.params.map((p) => (
                    <div key={p.key}>
                      <dt>{known(t, "askpage.p." + p.key, p.key)}</dt>
                      <dd><bdi>{paramText(t, p.key, p.value)}</bdi></dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ol>
      </div>
      <p className="src-ref">{t("askpage.src.ref", { ref: "\u2066" + s.reference + "\u2069" })}</p>
    </section>
  );
}
