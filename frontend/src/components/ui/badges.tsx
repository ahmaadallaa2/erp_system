import type { ReactNode } from "react";
import { useI18n } from "../../lib/i18n";
import { XIcon } from "../../pages/inventory/components/icons";
import { CheckIcon } from "../../pages/invoices/components/icons";
import "../../pages/inventory/inventory.css";

export function ActiveBadge({ active, onKey = "ui.active", offKey = "ui.inactive" }: { active: boolean; onKey?: string; offKey?: string }) {
  const { t } = useI18n();
  return active ? (
    <span className="status status--posted"><CheckIcon />{t(onKey)}</span>
  ) : (
    <span className="status status--draft"><XIcon />{t(offKey)}</span>
  );
}

/** A dash for a value that is not there, with a word for screen readers. */
export function Blank() {
  const { t } = useI18n();
  return (
    <>
      <span aria-hidden="true">—</span>
      <span className="sr-only">{t("ui.blank")}</span>
    </>
  );
}

/** Text that may be missing. */
export const orBlank = (value: ReactNode): ReactNode => (value === null || value === undefined || value === "" ? <Blank /> : value);
