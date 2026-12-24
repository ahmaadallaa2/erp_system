import { useCallback, useMemo } from "react";
import { seesWholeCompany } from "../../lib/access";
import { refList, type Branch, type Warehouse } from "../../lib/refData";
import type { Session } from "../../lib/session";
import { useRemote } from "../../lib/useRemote";

/** The branches and warehouses the user can write documents for. */
export function usePlaces(session: Session, withWarehouses = true) {
  const load = useCallback(async () => {
    const [branches, warehouses] = await Promise.all([refList("branches"), withWarehouses ? refList("warehouses") : Promise.resolve([])]);
    return { branches, warehouses };
  }, [withWarehouses]);
  const { data, status, forbidden, reload } = useRemote<{ branches: Branch[]; warehouses: Warehouse[] }>(load, { branches: [], warehouses: [] });
  const whole = seesWholeCompany(session);
  const own = session.user?.branch_id ?? "";
  return useMemo(() => {
    const branches = data.branches.filter((b) => b.is_active && (whole || b.id === own));
    const warehouses = data.warehouses.filter((w) => w.is_active && (whole || w.branch === own));
    return {
      status,
      forbidden,
      reload,
      branches,
      warehouses,
      /** The branch of a new document: the user's own, or the only one there is. */
      defaultBranch: branches.some((b) => b.id === own) ? own : branches.length === 1 ? branches[0].id : "",
      /** The warehouse of a branch when there is no doubt: the only one, or the only main one. */
      defaultWarehouse: (branch: string) => {
        const here = warehouses.filter((w) => w.branch === branch);
        const main = here.filter((w) => w.warehouse_type === "main");
        return here.length === 1 ? here[0].id : main.length === 1 ? main[0].id : "";
      },
    };
  }, [data, status, forbidden, reload, whole, own]);
}
