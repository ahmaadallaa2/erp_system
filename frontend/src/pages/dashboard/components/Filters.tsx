import { useI18n } from "../../../lib/i18n";
import type { Filters as FiltersState } from "../lib/types";
import { DEFAULT_FILTERS, PRESETS } from "../lib/constants";
import { MONTH_KEYS, PARTIAL_DAY, PARTIAL_MONTH, SEGMENTS } from "../lib/data";
import { periodLabel, segLabel } from "../lib/labels";
import { Select } from "../../../components/Select";

interface Props {
  filters: FiltersState;
  onChange: (patch: Partial<FiltersState>) => void;
  onReset: () => void;
}

export function Filters({ filters: f, onChange, onReset }: Props) {
  const { t } = useI18n();
  const months = MONTH_KEYS.map((k, i) => ({ value: String(i), label: t(k) }));
  const isDefault = f.from === DEFAULT_FILTERS.from && f.to === DEFAULT_FILTERS.to && f.seg === DEFAULT_FILTERS.seg;

  return (
    <section className="card filters" aria-label={t("a11y.filters")}>
      <div className="filters__row">
        <div className="presets" role="group">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              className="preset"
              type="button"
              aria-pressed={f.from === p.from && f.to === p.to}
              onClick={() => onChange({ from: p.from, to: p.to })}
            >
              {t(p.key)}
            </button>
          ))}
        </div>
        <div className="filters__fields">
          <Select
            value={String(f.from)}
            options={months}
            label={t("filter.from")}
            ariaLabel={t("filter.fromAria")}
            onChange={(v) => onChange({ from: Number(v), to: Math.max(Number(v), f.to) })}
          />
          <Select
            value={String(f.to)}
            options={months}
            label={t("filter.to")}
            ariaLabel={t("filter.toAria")}
            onChange={(v) => onChange({ to: Number(v), from: Math.min(Number(v), f.from) })}
          />
          <Select
            value={f.seg}
            options={[{ value: "all", label: t("filter.allSegments") }, ...SEGMENTS.map((s) => ({ value: s.id, label: t(s.key) }))]}
            label={t("filter.segment")}
            onChange={(v) => onChange({ seg: v })}
          />
          <button className="reset-btn" type="button" disabled={isDefault} onClick={onReset}>
            <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true">
              <path d="M4 10a6 6 0 1 0 2-4.5M4 4v3.5h3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{t("filter.reset")}</span>
          </button>
        </div>
      </div>
      <div className="filters__summary">
        <span>{t("filter.showing")}</span>
        <span className="tag tag--green">{periodLabel(f, t)}</span>
        <span className="tag">{segLabel(f, t)}</span>
        {f.to === PARTIAL_MONTH && <span className="tag tag--note">{t("filter.partialNote", { day: PARTIAL_DAY })}</span>}
      </div>
    </section>
  );
}
