import { Link } from "react-router";
import { momentText } from "../../lib/dates";
import { moneyText } from "../../lib/format";
import { useI18n } from "../../lib/i18n";
import { recordHref } from "../../lib/records";
import type { SessionUser } from "../../lib/session";
import type { TFn } from "../../lib/types";
import "./activity.css";

export interface Step {
  id: number;
  at: string;
  user: string | null;
  user_name: string | null;
  action: "create" | "update" | "delete";
  kind: string;
  record: string;
  name: string;
  exists: boolean;
  changes: { field: string; label: string; old: string | null; new: string | null }[];
}

export interface Activity {
  rows: Step[];
  next: number | null;
  people: { id: string; name: string }[];
}

const has = (t: TFn, key: string) => t(key) !== key;

/** A value of the log as people read it: a code in words, an amount without idle zeros. */
function valueText(t: TFn, field: string, value: string | null): string {
  if (value === null) return t("act.nothing");
  if (value === "True" || value === "False") return t(value === "True" ? "act.yes" : "act.no");
  if (field === "roles") return value.split(", ").map((role) => (has(t, "roles." + role) ? t("roles." + role) : role)).join("، ");
  if (field === "tracking" || field === "tracked_on") return t((field === "tracking" ? "lot.t." : "lot.on.") + value);
  if (has(t, "act.v." + value)) return t("act.v." + value);
  return /^-?\d+\.\d+$/.test(value) ? moneyText(Number(value)) : value;
}

/** Lines of the log, newest first: when, who, what, and each value that changed with the one before it. */
export function Steps({ rows, user, bare, onPerson }: { rows: Step[]; user: SessionUser | undefined; /** All of one record: its name is not repeated. */ bare?: boolean; onPerson?: (id: string) => void }) {
  const { t, lang } = useI18n();
  const time = new Intl.DateTimeFormat(lang === "ar" ? "ar-EG-u-nu-latn" : "en-US", { hour: "numeric", minute: "2-digit" });
  return (
    <ol className="steps">
      {rows.map((step) => {
        const href = step.exists && !bare ? recordHref(user, step.kind, step.record) : null;
        const who = step.user_name ?? t("act.system");
        return (
          <li key={step.id} className="step">
            <time className="step__when" dateTime={step.at}>{bare ? momentText(step.at, lang) : time.format(new Date(step.at))}</time>
            <div className="step__what">
              <p className="step__line">
                <span className={"step__do step__do--" + step.action}>{t("act.do." + step.action)}</span>
                {!bare && <span>{t("act.k." + step.kind)}</span>}
                {!bare && step.name && (href ? <Link to={href}><bdi>{step.name}</bdi></Link> : <bdi className="step__name">{step.name}</bdi>)}
              </p>
              {step.changes.length > 0 && (
                <dl className="step__changes">
                  {step.changes.map((c) => (
                    <div key={c.field}>
                      <dt>{has(t, "act.f." + c.field) ? t("act.f." + c.field) : lang === "ar" || c.field.startsWith("detail:") ? c.label : c.field.replace(/_/g, " ")}</dt>
                      {c.field === "password" ? (
                        <dd>{t("act.changed")}</dd>
                      ) : (
                        <dd>
                          <span className="step__old"><span className="sr-only">{t("act.from")} </span><bdi>{valueText(t, c.field, c.old)}</bdi></span>
                          <svg className="step__arrow" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9.5 4.5L13 8l-3.5 3.5" /></svg>
                          <span className="step__new"><span className="sr-only">{t("act.to")} </span><bdi>{valueText(t, c.field, c.new)}</bdi></span>
                        </dd>
                      )}
                    </div>
                  ))}
                </dl>
              )}
            </div>
            {onPerson && step.user ? <button type="button" className="step__who step__who--btn" title={t("act.onlyThis")} onClick={() => onPerson(step.user!)}>{who}</button> : <span className="step__who">{who}</span>}
          </li>
        );
      })}
    </ol>
  );
}
