import { toCents } from "../../lib/decimal";
import { isolate } from "../../lib/format";

export type Tracking = "none" | "serial" | "batch";
/** When the numbers of a product are written. */
export type TrackedOn = "both" | "in" | "out";
export interface Tracked {
  tracking?: Tracking;
  tracked_on?: TrackedOn;
}
export type Move = "IN" | "OUT" | "TRANSFER";

/** A serial number, or some of a batch, on the line of a document. In the unit of the product. */
export interface LotEntry {
  number: string;
  quantity: string;
  made_on?: string | null;
  expires_on?: string | null;
}

const NEEDED: Record<Move, TrackedOn[]> = { IN: ["both", "in"], OUT: ["both", "out"], TRANSFER: ["both", "in"] };
export const isTracked = (p: Tracked | null | undefined): boolean => (p?.tracking ?? "none") !== "none";
/** Whether posting refuses a document of this kind without the numbers. */
export const mustName = (p: Tracked, move: Move): boolean => isTracked(p) && NEEDED[move].includes(p.tracked_on ?? "both");
export const namedCents = (lots: LotEntry[]): bigint => lots.reduce((sum, l) => sum + toCents(l.quantity || "0"), 0n);

/** Serial numbers as they are scanned or pasted: one on each line, or with commas. Each once. */
export const readNumbers = (text: string): string[] => [...new Map(text.split(/[\n,;،؛\t]+/).map((s) => s.trim()).filter(Boolean).map((s) => [s.toUpperCase(), s])).values()];
/** `sn-1` and `SN-1` are one number, as on the server. */
export const sameNumber = (a: string, b: string): boolean => a.trim().toUpperCase() === b.trim().toUpperCase();
/** The server gives this many of what a warehouse holds. With more, it does the searching. */
export const MOST_GIVEN = 2000;

/** Fills what is needed from the top of the list, where the server puts what expires first. */
export function fill(held: LotEntry[], needed: bigint): LotEntry[] {
  let left = needed;
  return held.flatMap((l) => {
    const has = toCents(l.quantity);
    const part = left < has ? left : has;
    left -= part;
    return part > 0n ? [{ ...l, quantity: centsText(part) }] : [];
  });
}
const centsText = (cents: bigint): string => `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;

/** The numbers in one line of text, for a page or for paper. */
export const lotsText = (lots: LotEntry[] | undefined, isSerial: boolean, quantity: (q: string) => string, day: (iso: string) => string, comma: string): string =>
  // Each part keeps its own direction, or an Arabic date beside a Latin number loses its order.
  (lots ?? []).map((l) => isolate(isolate(l.number) + (isSerial ? "" : ` (${quantity(l.quantity)}${l.expires_on ? comma + isolate(day(l.expires_on)) : ""})`))).join(comma);
