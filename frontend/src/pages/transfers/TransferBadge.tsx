import "../inventory/inventory.css";
import { useI18n } from "../../lib/i18n";
import type { TransferStatus } from "./transfer";

const TONE: Record<TransferStatus, string> = { pending: "stock--low", approved: "status--posted", rejected: "stock--out", withdrawn: "status--draft" };

export function TransferBadge({ status }: { status: TransferStatus }) {
  const { t } = useI18n();
  return <span className={"status " + TONE[status]}>{t("trq.s." + status)}</span>;
}
