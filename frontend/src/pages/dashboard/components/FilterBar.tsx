import { useCallback, useMemo } from "react";
import { DateRange } from "../../../components/ui/DateRange";
import { Select } from "../../../components/Select";
import { refList, type Branch } from "../../../lib/refData";
import { useI18n } from "../../../lib/i18n";
import { useRemote } from "../../../lib/useRemote";
import { isoDateText } from "../../invoices/lib/data";
import { PERIODS, type DashboardFilters } from "../filters";
import type { ViewBase } from "../viewsApi";

function BranchSelect({ filters }: { filters: DashboardFilters }) {
  const { t } = useI18n();
  const { data } = useRemote<Branch[]>(useCallback(() => refList("branches"), []), []);
  const options = useMemo(() => [{ value: "", label: t("branch.all") }, ...data.map((b) => ({ value: b.id, label: b.name }))], [data, t]);
  if (data.length < 2) return null;
  return <Select value={filters.branch} options={options} onChange={(branch) => filters.set({ branch })} label={t("dv.branch")} />;
}

/** The one filter bar of the page: it applies to every card of the view. `shown` is the period the server answered for. */
export function FilterBar({ filters, shown }: { filters: DashboardFilters; shown: ViewBase | null | undefined }) {
  const { t } = useI18n();
  const { period, from, to } = filters;
  return (
    <div className="dash-filters">
      <Select
        value={period}
        options={PERIODS.map((p) => ({ value: p, label: t("dv.period." + p) }))}
        onChange={(p) => filters.set(p === "custom" ? { period: p, from: from || shown?.start_date || "", to: to || shown?.end_date || "" } : { period: p === "12m" ? "" : p, from: "", to: "" })}
        label={t("dv.period")}
      />
      {period === "custom" && <DateRange value={{ from, to }} onChange={(r) => filters.set({ ...r })} />}
      {filters.wholeCompany && <BranchSelect filters={filters} />}
    </div>
  );
}

/** Which days the figures are of, and which they are compared with. */
export function Shown({ filters: { problem }, shown }: { filters: DashboardFilters; shown: ViewBase | null | undefined }) {
  const { t, lang } = useI18n();
  const date = (d: string) => isoDateText(d, lang);
  return (
    <p className="dash-filters__shown" role="status">
      {problem ? (
        <span className="dash-filters__problem">{t(problem)}</span>
      ) : shown ? (
        <>
          <b>{t("dv.shown", { from: date(shown.start_date), to: date(shown.end_date) })}</b>{" "}
          {t("dv.compared", { from: date(shown.previous_start_date), to: date(shown.previous_end_date) })}
        </>
      ) : shown === null ? null : (
        <span className="skel" style={{ inlineSize: 280 }} aria-hidden="true" />
      )}
    </p>
  );
}
