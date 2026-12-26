import { useCallback } from "react";
import { formatValue } from "../../../components/charts/format";
import { currencyLabel } from "../../../lib/format";
import { useI18n } from "../../../lib/i18n";
import type { Session } from "../../../lib/session";
import type { TFn } from "../../../lib/types";
import { useRemote } from "../../../lib/useRemote";
import type { Source } from "../components/Card";
import type { RankItem } from "../components/RankCard";
import type { DashboardFilters } from "../filters";
import { loadView, type Month, type ProductRow, type ShareRow, type View, type ViewBase, type Views } from "../viewsApi";
import { stockLink } from "./links";

export interface ViewProps {
  session: Session;
  filters: DashboardFilters;
  /** Tells the filter bar which period the server answered for, or null when it gave no answer. */
  onShown: (period: ViewBase | null) => void;
}

/** The figures of a view. A change of filter keeps the old ones on screen, dimmed, until the new ones arrive. */
export function useView<V extends View>(view: V, { session, filters, onShown }: ViewProps) {
  const { query, problem } = filters;
  const access = session.access;
  const load = useCallback(async () => {
    // While a custom range is not complete, the figures on screen stay and nothing is asked.
    if (problem) return new Promise<never>(() => {});
    const reply = await loadView(view, access, query).catch((e: unknown) => {
      onShown(null);
      throw e;
    });
    onShown(reply);
    return reply;
  }, [view, access, query, problem, onShown]);
  const { data, ...source } = useRemote<Views[V] | null>(load, null, true);
  return { data, source: { ...source, updating: source.updating && !problem } as Source };
}

/** "Posted invoices, SAR": what is counted and its unit, once per card. */
export const inMoney = (t: TFn, key: string): string => t("dv.inMoney", { what: t(key), cur: currencyLabel(t) });

/** The sentences of the limits the server reports, of those that concern a card. */
export const noteTexts = (t: TFn, notes: string[] | undefined, ...codes: string[]): string[] => codes.filter((c) => notes?.includes(c)).map((c) => t("dv.note." + c));

/** The months of a figure, for the small line beside it. */
export const spark = <M extends Month>(months: M[], value: (m: M) => string) => ({ values: months.map(value), partial: months[months.length - 1]?.partial ?? false });

export function useProductRows(session: Session) {
  const { t } = useI18n();
  return {
    columns: [
      { key: "quantity", title: t("dv.quantity"), format: "quantity", numeric: true },
      { key: "unit", title: t("dv.unit"), numeric: false },
    ],
    rows: (list: ProductRow[] | undefined): RankItem[] =>
      (list ?? []).map((p) => ({ id: p.id, name: p.name, value: p.total, share: p.share, href: stockLink(session, p), more: { quantity: p.quantity, unit: p.unit } })),
  };
}

export const shareRows = (t: TFn, list: ShareRow[] | undefined, href?: (id: string) => string | undefined): RankItem[] =>
  (list ?? []).map((r) => ({ id: r.id ?? "none", name: r.name ?? t("dv.noCategory"), value: r.total, share: r.share, href: r.id ? href?.(r.id) : undefined }));

export const moneyOf = (t: TFn, value: string): string => formatValue(value, "currency") + " " + currencyLabel(t);
