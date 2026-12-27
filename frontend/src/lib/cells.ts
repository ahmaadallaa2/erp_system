import { dayFromText } from "./dates";
import type { Cell, Sheet } from "./xlsx";

/** What a reader sees in an element: without icons and the words that are only for screen readers. */
function visibleText(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  copy.querySelectorAll(".sr-only, svg").forEach((part) => part.remove());
  // Two lines of a cell are two elements: a space keeps their words apart, except inside brackets and before a comma.
  const words = document.createTreeWalker(copy, NodeFilter.SHOW_TEXT);
  let text = "";
  while (words.nextNode()) text += " " + words.currentNode.nodeValue;
  return text.replace(/[\u2060\u2066-\u2069\u200e\u200f]/g, "").replace(/\s+/g, " ").replace(/([([]) | (?=[)\],،.:])/g, "$1").trim();
}

/** A shown value as Excel should hold it: an amount as a number and a date as a day, so both can be sorted and summed. */
export function cellFrom(text: string, numeric: boolean): Cell {
  if (text === "" || text === "—") return null;
  // An amount may have words after it, such as the unit: "1,250 piece".
  const number = numeric && /^([-−]?[\d,]+(?:\.\d+)?)(?: .+)?$/.exec(text);
  if (number) return Number(number[1].replace(/,/g, "").replace("−", "-"));
  const day = dayFromText(text);
  return day ? { day } : text;
}

/** The rows of a table on the page. A cell that spans columns leaves the ones after it empty. */
export function readTable(table: HTMLTableElement): Pick<Sheet, "header" | "rows" | "strong" | "money"> {
  const spread = (row: Element): (Element | null)[] => [...row.children].flatMap((cell) => [cell, ...Array<null>(Math.max(Number(cell.getAttribute("colspan") ?? 1) - 1, 0)).fill(null)]);
  const header = spread(table.tHead!.rows[0]).map((cell) => (cell ? visibleText(cell) : ""));
  // The column of the buttons has no title that a reader sees.
  const kept = header.flatMap((title, c) => (title ? [c] : []));
  const lines = [...table.tBodies, ...(table.tFoot ? [table.tFoot] : [])].flatMap((part) => [...part.rows]);
  const money = new Set<number>();
  const rows = lines.map((line) => {
    const cells = spread(line);
    return kept.map((c, at) => {
      const cell = cells[c];
      if (!cell) return null;
      const text = visibleText(cell);
      const value = cellFrom(text, cell.classList.contains("num-col"));
      if (typeof value === "number" && /\.\d\d(?!\d)/.test(text)) money.add(at);
      return value;
    });
  });
  const strong = new Set(lines.flatMap((row, i) => (row.parentElement === table.tFoot || row.querySelector("th[colspan]") ? [i] : [])));
  return { header: kept.map((c) => header[c]), rows, strong, money };
}
