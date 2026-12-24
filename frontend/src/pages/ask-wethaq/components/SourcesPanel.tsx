import { Link } from "react-router";
import { useI18n } from "../../../lib/i18n";
import { safeInternalPath } from "../../../lib/routes";
import type { SourcesView } from "../types";
import iconArrowLeftGreen from "../assets/icon-arrowleft-green.svg";

/** Where the answer's numbers come from and how they were worked out (frame J, FR-23). */
export function SourcesPanel({ sources: s }: { sources: SourcesView }) {
  const { t } = useI18n();
  // The link comes from the agent's answer, so it only opens when it is a path of this app.
  const linkTo = s.link ? safeInternalPath(s.link.href) : null;
  const facts: [string, string | undefined][] = [
    ["askpage.src.dataSource", s.dataSource],
    ["askpage.src.period", s.period],
    ["askpage.src.scope", s.scope],
    ["askpage.src.records", s.records],
    ["askpage.src.filters", s.filters],
    ["askpage.src.updated", s.updatedAt ?? "—"],
  ];
  return (
    <section className="sources-panel" aria-labelledby="sources-title">
      <h2 className="sources-panel__title" id="sources-title">{t("askpage.sources")}</h2>
      <dl className="src-facts">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{t(k)}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="src-how">
        <h3 className="src-how__title">{t("askpage.src.how")}</h3>
        <ul className="src-formulas">
          {s.formulas.map((f) => (
            <li key={f}>{f}</li>
          ))}
        </ul>
      </div>
      {(linkTo || s.reference) && (
        <div className="src-foot">
          {s.link && linkTo ? (
            <Link className="src-link" to={linkTo}>
              <span>{s.link.label}</span>
              <img src={iconArrowLeftGreen} width={16} height={16} alt="" />
            </Link>
          ) : (
            <span />
          )}
          {s.reference && <p className="src-ref">{t("askpage.src.ref", { ref: s.reference })}</p>}
        </div>
      )}
    </section>
  );
}
