import { useI18n } from "../../lib/i18n";
import { XIcon } from "../inventory/components/icons";
import { CheckIcon, ClockIcon } from "../invoices/components/icons";
import type { Status } from "./owner";

/** A document of the owners: it waits for approval, holds, or was cancelled. */
export function OwnBadge({ status }: { status: Status }) {
  const { t } = useI18n();
  if (status === "cancelled") return <span className="status stock--out"><XIcon />{t("status.v.cancelled")}</span>;
  if (status === "draft") return <span className="status stock--low"><ClockIcon />{t("own.waits")}</span>;
  return <span className="status status--posted"><CheckIcon />{t(status === "approved" ? "own.approved" : "status.v.posted")}</span>;
}
