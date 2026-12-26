import { useI18n } from "../../lib/i18n";
import "../inventory/inventory.css";
import type { OrderRow } from "./order";

/** Where a quotation or a purchase order stands, in one word. */
export function OrderBadge({ order }: { order: Pick<OrderRow, "kind" | "status" | "progress" | "is_past"> }) {
  const { t } = useI18n();
  const state = order.status !== "open" ? order.status : order.progress === "all" ? "done" : order.is_past ? "past" : order.progress === "some" ? "some" : "open";
  const tone = state === "done" ? "status--posted" : state === "past" || state === "some" ? "stock--low" : state === "closed" ? "stock--out" : "status--draft";
  return <span className={"status " + tone}>{t(state === "draft" ? "sales.s.draft" : `ord.s.${order.kind}.${state}`)}</span>;
}
