import { useI18n } from "../../lib/i18n";
import { XIcon } from "../inventory/components/icons";
import { CheckIcon, ClockIcon } from "../invoices/components/icons";
import type { AdvanceStatus, RunStatus } from "./payroll";

const LOOK = { draft: "status--draft", requested: "stock--low", submitted: "stock--low", approved: "status--next", paid: "status--posted", rejected: "stock--out", cancelled: "stock--out" };

/** Where a payroll or an advance stands. */
export function PayBadge({ kind, status, settled }: { kind: "run" | "adv"; status: RunStatus | AdvanceStatus; /** An advance that was paid back whole. */ settled?: boolean }) {
  const { t } = useI18n();
  const Mark = status === "rejected" || status === "cancelled" ? XIcon : status === "paid" ? CheckIcon : ClockIcon;
  return <span className={"status " + LOOK[status]}><Mark />{t(`${kind}.s.${settled ? "settled" : status}`)}</span>;
}
