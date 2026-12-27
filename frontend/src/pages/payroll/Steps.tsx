import { useI18n } from "../../lib/i18n";
import { CheckIcon } from "../invoices/components/icons";

export interface Step {
  key: string;
  label: string;
  /** Who did it, and when. */
  by?: string | null;
  when?: string;
  state: "done" | "now" | "later" | "stopped";
}

/** The way of a document from the first draft to the money, with who did each step. */
export function Steps({ label, steps }: { label: string; steps: Step[] }) {
  const { t } = useI18n();
  return (
    <ol className="way" aria-label={label}>
      {steps.map((s) => (
        <li key={s.key} className={"is-" + s.state} aria-current={s.state === "now" ? "step" : undefined}>
          <span className="way__dot" aria-hidden="true">{s.state === "done" && <CheckIcon />}</span>
          <b>{s.label}</b>
          {s.state !== "later" && s.by && <span><bdi>{s.by}</bdi></span>}
          {s.state !== "later" && s.when && <span>{s.when}</span>}
          <span className="sr-only">{t("way." + s.state)}</span>
        </li>
      ))}
    </ol>
  );
}
