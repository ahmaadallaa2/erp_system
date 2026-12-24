import type { Filters } from "./types";

export const PRESETS = [
  { key: "filter.thisMonth", from: 5, to: 5 },
  { key: "filter.sixMonths", from: 0, to: 5 },
  { key: "filter.q3", from: 0, to: 2 },
  { key: "filter.q4", from: 3, to: 5 },
];

export const DEFAULT_FILTERS: Filters = { from: 0, to: 5, seg: "all" };

/** How many transactions the table shows before "show all". */
export const PREVIEW = 10;
