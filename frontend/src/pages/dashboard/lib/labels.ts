import type { TFn } from "../../../lib/types";
import type { Filters } from "./types";
import { MONTH_KEYS, SEGMENTS, SEG_INDEX } from "./data";

export function periodLabel(f: Filters, t: TFn): string {
  return f.from === f.to ? t(MONTH_KEYS[f.from]) : t(MONTH_KEYS[f.from]) + " – " + t(MONTH_KEYS[f.to]);
}

export function segLabel(f: Filters, t: TFn): string {
  return f.seg === "all" ? t("filter.allShort") : t(SEGMENTS[SEG_INDEX[f.seg]].key);
}

export function segName(segId: string, t: TFn): string {
  return t(SEGMENTS[SEG_INDEX[segId]].key);
}
