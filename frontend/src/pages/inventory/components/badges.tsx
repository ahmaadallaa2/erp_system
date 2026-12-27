import { useI18n } from "../../../lib/i18n";
import { CheckIcon } from "../../invoices/components/icons";
import type { MoveType, StockStatus } from "../inventoryData";
import { InIcon, OutIcon, TransferIcon, WarnIcon, XIcon } from "./icons";

export function StockBadge({ status }: { status: StockStatus }) {
  const { t } = useI18n();
  const icon = status === "in" ? <CheckIcon /> : status === "low" ? <WarnIcon /> : <XIcon />;
  return <span className={"status stock--" + status}>{icon}{t("inv.s." + status)}</span>;
}

export function TypeBadge({ type }: { type: MoveType }) {
  const { t } = useI18n();
  const icon = type === "in" ? <InIcon /> : type === "out" ? <OutIcon /> : <TransferIcon />;
  return <span className="status move-type">{icon}{t("inv.t." + type)}</span>;
}
