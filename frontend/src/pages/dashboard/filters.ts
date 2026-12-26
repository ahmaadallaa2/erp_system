import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import { can, seesWholeCompany } from "../../lib/access";
import type { Session } from "../../lib/session";
import { serverDay, type View, type ViewQuery } from "./viewsApi";

export const PERIODS = ["12m", "month", "3m", "year", "custom"] as const;
export type Period = (typeof PERIODS)[number];
const MAX_MONTHS = 60; // the limit of the API

const VIEWS: View[] = ["overview", "sales", "purchases", "inventory", "finance"];
/** The permission each view needs, as in the API. The overview is open: it leaves out what the user may not read. */
const NEEDS: Partial<Record<View, string>> = {
  sales: "sales.invoice.view",
  purchases: "purchases.invoice.view",
  inventory: "inventory.stock_balance.view",
  finance: "accounting.reports.view",
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const iso = (year: number, month: number) => new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);

/** First day of a chosen period, counted from the day of the server: a demo server may stand on the last day of its data. */
function startOf(period: Period): string | undefined {
  const now = new Date(serverDay());
  const [y, m] = [now.getUTCFullYear(), now.getUTCMonth()];
  return period === "month" ? iso(y, m) : period === "3m" ? iso(y, m - 2) : period === "year" ? iso(y, 0) : undefined;
}

/** Why a custom range cannot be asked for, as a dictionary key. */
export function rangeProblem(from: string, to: string): string | null {
  if (!ISO.test(from) || !ISO.test(to)) return "dv.range.both";
  if (from > to) return "dv.range.order";
  const [a, b] = [from, to].map((d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)));
  return b - a >= MAX_MONTHS || from < "2000" || to >= "2100" ? "dv.range.long" : null;
}

/** The tab, the period and the branch, which live in the address: a link or a reload shows the same page. */
export function useFilters(session: Session) {
  const [url, setUrl] = useSearchParams();
  const views = useMemo(() => VIEWS.filter((v) => !NEEDS[v] || can(session.user, NEEDS[v])), [session.user]);
  const wholeCompany = seesWholeCompany(session);

  const view = views.find((v) => v === url.get("tab")) ?? "overview";
  const period = PERIODS.find((p) => p === url.get("period")) ?? "12m";
  const from = url.get("from") ?? "";
  const to = url.get("to") ?? "";
  // The scope of everyone else comes from their account, so an id in the address is not sent.
  const branch = wholeCompany ? (url.get("branch") ?? "") : "";
  const problem = period === "custom" ? rangeProblem(from, to) : null;

  const query = useMemo<ViewQuery>(
    () => ({ branch: branch || undefined, ...(period === "custom" ? { start: from, end: to } : { start: startOf(period) }) }),
    [branch, period, from, to]
  );

  /** Changes some parts of the address and keeps the rest. An empty value removes the part. */
  const set = useCallback(
    (parts: Record<string, string>) =>
      setUrl(
        (now) => {
          const next = new URLSearchParams(now);
          for (const [key, value] of Object.entries(parts)) {
            if (value) next.set(key, value);
            else next.delete(key);
          }
          return next;
        },
        { replace: true }
      ),
    [setUrl]
  );
  /** The address of this page with some parts changed, for a link. */
  const hrefWith = useCallback(
    (parts: Record<string, string>) => {
      const next = new URLSearchParams(url);
      for (const [key, value] of Object.entries(parts)) next.set(key, value);
      return "/?" + next.toString();
    },
    [url]
  );

  return { views, view, period, from, to, branch, problem, query, wholeCompany, set, hrefWith };
}

export type DashboardFilters = ReturnType<typeof useFilters>;
