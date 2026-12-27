/* What the shared charts draw. Values stay the decimal text the server sent; format.ts prints them. */

/** Whether a rise is good news (sales), bad news (costs) or neither. Comes with the number. */
export type Polarity = "up-good" | "down-good" | "neutral";

export interface Delta {
  /** Signed percentage as decimal text. */
  pct: string;
  polarity: Polarity;
  /** The comparison, in the answer's language. */
  label: string;
}

/** A number as decimal text, how to print it, and its unit (an ISO currency for money). */
export interface Figure {
  value: string;
  format?: string;
  unit?: string;
}

/** How a series looks: `main` is the brand green, the others are for comparison and for parts of a whole. */
export type Tone = "main" | "compare" | "strong";

export interface Series {
  label: string;
  tone: Tone;
  /** In a stacked chart: a line over the bars instead of a part of them. */
  line?: boolean;
}

export interface ChartPoint {
  label: string;
  /** A second line under the label, for example the year of the first month. */
  sub?: string;
  /** The whole name, for the tooltip and the summary, when the label is short. */
  full?: string;
  /** One value per series, in the order of `series`. */
  values: (string | null)[];
  /** The value does not cover the whole of its period: a dashed line, a hollow dot and a star. */
  partial?: boolean;
}

export interface ChartView {
  /**
   * `line` and `bar` take any number of points; `stack` puts the parts of each point on top of each other; `columns` are
   * figures by month that may go below zero; `mirror` is what comes in above the line and what goes out below it, with a
   * third series as a line between them.
   */
  mark: "bar" | "line" | "stack" | "columns" | "mirror";
  xTitle: string;
  yTitle: string;
  format?: string;
  unit?: string;
  series: Series[];
  points: ChartPoint[];
  /** A value under zero is bad news and gets a red dot. */
  signed?: boolean;
  /** The point that answers the question: its bar is gold. */
  answer?: number;
}

export interface TableView {
  columns: { key: string; title: string; format?: string; unit?: string; numeric: boolean }[];
  rows: Record<string, string | null>[];
  /** Where the first cell of each row leads, for a list that can show what is behind it. */
  links?: (string | null)[];
}
