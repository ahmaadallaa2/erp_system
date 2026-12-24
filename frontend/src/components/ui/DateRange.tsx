import { useI18n } from "../../lib/i18n";
import "./ui.css";

export interface Range {
  from: string;
  to: string;
}
export const NO_RANGE: Range = { from: "", to: "" };

/** From and to dates of a list, both optional. */
export function DateRange({ value, onChange }: { value: Range; onChange: (range: Range) => void }) {
  const { t } = useI18n();
  return (
    <span className={"date-range" + (value.from || value.to ? " is-set" : "")} role="group" aria-label={t("ui.period")}>
      <label>{t("filter.from")} <input type="date" dir="ltr" value={value.from} max={value.to || undefined} onChange={(e) => onChange({ ...value, from: e.target.value })} /></label>
      <label>{t("filter.to")} <input type="date" dir="ltr" value={value.to} min={value.from || undefined} onChange={(e) => onChange({ ...value, to: e.target.value })} /></label>
    </span>
  );
}
