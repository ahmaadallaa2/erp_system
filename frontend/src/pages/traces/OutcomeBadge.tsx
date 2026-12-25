import { useI18n } from "../../lib/i18n";
import { AlertIcon, CheckIcon } from "../invoices/components/icons";
import { XIcon } from "../inventory/components/icons";
import type { Outcome } from "./trace";

/** The outcome in a word and an icon, never by its colour alone. */
export function OutcomeBadge({ outcome }: { outcome: Outcome }) {
  const { t } = useI18n();
  const icon = outcome === "answered" ? <CheckIcon /> : outcome === "failed" ? <AlertIcon /> : outcome === "refused" ? <XIcon /> : null;
  return <span className={"status status--" + (outcome === "answered" ? "posted" : "draft")}>{icon}{t("tr.o." + outcome)}</span>;
}
