import { useI18n } from "../../lib/i18n";
import "../inventory/inventory.css";
import type { SendStatus } from "./zatca";

const TONE: Record<SendStatus, string> = { waiting: "stock--low", accepted: "status--posted", warned: "stock--low", rejected: "stock--out" };

export function SendBadge({ status }: { status: SendStatus }) {
  const { t } = useI18n();
  return <span className={"status " + TONE[status]}>{t("zatca.s." + status)}</span>;
}
