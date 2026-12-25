import { useCallback } from "react";
import { can } from "../../lib/access";
import { api } from "../../lib/api";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";

/** What a warehouse can give of each product (product id to quantity). Null while it is not known: no warehouse, or no permission. */
export function useStock(session: Session, warehouse: string): Map<string, string> | null {
  const allowed = can(session.user, "inventory.stock_balance.view");
  const load = useCallback(async () => {
    if (!warehouse || !allowed) return null;
    const rows = await api.get<{ product: string; available_quantity: string }[]>("/inventory/stock-balances/?warehouse=" + warehouse);
    return new Map(rows.map((r) => [r.product, r.available_quantity]));
  }, [warehouse, allowed]);
  const { data, status } = useRemote<Map<string, string> | null>(load, null);
  return status === "ready" ? data : null;
}
