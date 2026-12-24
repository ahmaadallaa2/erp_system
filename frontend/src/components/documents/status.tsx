import { useI18n } from "../../lib/i18n";
import { XIcon } from "../../pages/inventory/components/icons";
import { CheckIcon, PencilIcon } from "../../pages/invoices/components/icons";
import "../../pages/inventory/inventory.css";

/**
 * Draft, posted or cancelled. In Arabic the word agrees with the document: an invoice is feminine, a voucher or a stock
 * document (`voucher`) masculine.
 */
export function StatusBadge({ status, voucher }: { status: "draft" | "posted" | "cancelled"; voucher?: boolean }) {
  const { t } = useI18n();
  if (status === "posted") return <span className="status status--posted"><CheckIcon />{t(voucher ? "status.v.posted" : "sales.s.posted")}</span>;
  if (status === "cancelled") return <span className="status stock--out"><XIcon />{t(voucher ? "status.v.cancelled" : "status.cancelled")}</span>;
  return <span className="status status--draft"><PencilIcon />{t("sales.s.draft")}</span>;
}

/** How much of a posted invoice is settled. */
export function PaymentBadge({ state }: { state: "unpaid" | "partially_paid" | "paid" }) {
  const { t } = useI18n();
  return <span className={"status " + (state === "paid" ? "status--posted" : state === "unpaid" ? "stock--low" : "status--draft")}>{t("doc.pay." + state)}</span>;
}
