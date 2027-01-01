/*
 * Code 128, which every scanner reads. Digits in pairs take half the width (set C), and anything else is set B.
 * Each symbol is six widths: bar, space, bar, space, bar, space.
 */
const SYMBOLS =
  "212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232".split(" ");
const START_B = 104;
const START_C = 105;
const TO_B = 100;
const STOP = "2331112";
/** The empty space a scanner needs on each side. */
export const QUIET = 10;

function symbols(text: string): number[] {
  if (!/^\d{4,}$/.test(text)) return [START_B, ...[...text].map((c) => c.charCodeAt(0) - 32)];
  const even = text.length - (text.length % 2);
  const pairs = Array.from({ length: even / 2 }, (_, i) => Number(text.slice(i * 2, i * 2 + 2)));
  return [START_C, ...pairs, ...(even < text.length ? [TO_B, text.charCodeAt(even) - 32] : [])];
}

export interface Bars {
  /** In modules, with the quiet space. */
  width: number;
  /** Where each bar starts and how wide it is. */
  bars: [at: number, width: number][];
}

/** The bars of a text, or null when a barcode cannot hold it: only Latin letters, digits and signs. */
export function code128(text: string): Bars | null {
  if (!text || !/^[ -~]+$/.test(text)) return null;
  const codes = symbols(text);
  const check = codes.reduce((sum, code, i) => sum + code * Math.max(i, 1), 0) % 103;
  const widths = [...[...codes, check].map((code) => SYMBOLS[code]), STOP].join("");
  const bars: Bars["bars"] = [];
  let at = QUIET;
  [...widths].forEach((w, i) => {
    if (i % 2 === 0) bars.push([at, Number(w)]);
    at += Number(w);
  });
  return { width: at + QUIET, bars };
}
