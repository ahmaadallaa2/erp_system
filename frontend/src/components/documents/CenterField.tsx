import { useCallback } from "react";
import { can } from "../../lib/access";
import { useI18n } from "../../lib/i18n";
import { refList, type CostCenter } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";
import { SelectField } from "../ui/form";

const NONE: CostCenter[] = [];

/** The cost centers of the company. Empty for a company without them: its forms stay as they were. */
export function useCenters(session: Session): CostCenter[] {
  const reads = can(session.user, "accounting.cost_center.view");
  return useRemote<CostCenter[]>(useCallback(() => (reads ? refList("costCenters") : Promise.resolve(NONE)), [reads]), NONE).data;
}

export const centerName = (center: Pick<CostCenter, "code" | "name">): string => `${center.code} ${center.name}`;

/** The centers to choose from: the open ones, and the one that a draft has already. */
export function centerOptions(centers: CostCenter[], chosen: string): { value: string; label: string }[] {
  return centers.filter((c) => c.is_active || c.id === chosen).map((c) => ({ value: c.id, label: centerName(c) }));
}

/** Chooses the cost center of a document. It is not there for a company without cost centers, unless an account asks for one. */
export function CenterField({ centers, value, error, required, onChange }: { centers: CostCenter[]; value: string; error?: string; required?: boolean; onChange: (center: string) => void }) {
  const { t } = useI18n();
  const options = centerOptions(centers, value);
  if (options.length === 0 && !required && !error) return null;
  return <SelectField label={t("cc.one")} value={value} error={error} required={required} placeholder={t("cc.none")} options={options} onChange={onChange} />;
}
