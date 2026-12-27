/*
 * Writes an Excel workbook in the browser: one sheet, no library. A file is a zip of a few XML parts, and the parts are
 * small enough to be stored without compression. Text goes in as text, so nothing a user typed can become a formula.
 */

/** A number, a text, or a day as YYYY-MM-DD in an object, so that a code that looks like a date stays a text. */
export type Cell = string | number | { day: string } | null;

export interface Sheet {
  /** The name of the tab in Excel. */
  name: string;
  /** Lines above the table: the company, the report, the period. */
  title?: string[];
  header: string[];
  rows: Cell[][];
  /** Rows that sum up others are bold: their positions in `rows`. */
  strong?: ReadonlySet<number>;
  /** The columns of money, which show two decimals also when every amount is whole. */
  money?: ReadonlySet<number>;
  rtl: boolean;
}

const encoder = new TextEncoder();
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";

// XML 1.0 has no place for most control characters, even as entities.
// eslint-disable-next-line no-control-regex
const escape = (text: string): string => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** 0 is A, 26 is AA. */
export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

/** Excel counts days from the end of 1899. */
export const daySerial = (day: string): number => Math.round((Date.parse(day + "T00:00:00Z") - Date.UTC(1899, 11, 30)) / 86400000);

/** The looks of a cell: positions in `cellXfs` below. The bold ones follow the plain ones. */
const LOOK = { text: 0, whole: 1, decimal: 2, day: 3 };
const BOLD = 4;
const TITLE = 8;
const HEADER = 9;
const xf = (format: number, font: number, more = "") => `<xf numFmtId="${format}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"${more}/>`;
const STYLES =
  `${HEAD}<styleSheet ${MAIN}><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts>` +
  '<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>' +
  '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0B1829"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  `<cellXfs count="10">${[0, 1].map((font) => xf(0, font) + xf(3, font) + xf(4, font) + xf(164, font)).join("")}${xf(0, 2)}<xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

function cellXml(cell: Cell, at: string, bold: boolean, style?: number): string {
  if (cell === null || cell === "") return "";
  const look = (kind: keyof typeof LOOK) => style ?? LOOK[kind] + (bold ? BOLD : 0);
  if (typeof cell === "number") return `<c r="${at}" s="${look(Number.isInteger(cell) ? "whole" : "decimal")}"><v>${cell}</v></c>`;
  if (typeof cell === "object") return `<c r="${at}" s="${look("day")}"><v>${daySerial(cell.day)}</v></c>`;
  return `<c r="${at}" s="${look("text")}" t="inlineStr"><is><t xml:space="preserve">${escape(cell)}</t></is></c>`;
}

const shown = (cell: Cell): number => (cell === null ? 0 : typeof cell === "string" ? cell.length : typeof cell === "number" ? cell.toFixed(2).length + 2 : 11);

function sheetXml(sheet: Sheet): string {
  const { title = [], header, rows, strong, money, rtl } = sheet;
  const top = title.length ? title.length + 1 : 0; // an empty row between the title and the table
  const headAt = top + 1;
  const last = columnName(Math.max(header.length, 1) - 1);
  const widths = header.map((h, c) => Math.min(Math.max(h.length, ...rows.slice(0, 500).map((row) => shown(row[c] ?? null))) + 3, 60));
  const line = (n: number, cells: string) => `<row r="${n}">${cells}</row>`;
  const body = [
    ...title.map((text, i) => line(i + 1, cellXml(text, "A" + (i + 1), false, i === 0 ? TITLE : undefined))),
    line(headAt, header.map((h, c) => cellXml(h, columnName(c) + headAt, true, HEADER)).join("")),
    ...rows.map((row, r) => {
      const n = headAt + 1 + r;
      const bold = strong?.has(r) ?? false;
      return line(n, row.map((cell, c) => cellXml(cell, columnName(c) + n, bold, typeof cell === "number" && money?.has(c) ? LOOK.decimal + (bold ? BOLD : 0) : undefined)).join(""));
    }),
  ];
  return (
    `${HEAD}<worksheet ${MAIN}><sheetViews><sheetView workbookViewId="0"${rtl ? ' rightToLeft="1"' : ""}><pane ySplit="${headAt}" topLeftCell="A${headAt + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    `<cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${body.join("")}</sheetData>` +
    `${rows.length ? `<autoFilter ref="A${headAt}:${last}${headAt + rows.length}"/>` : ""}</worksheet>`
  );
}

/** Excel allows 31 characters in the name of a tab, and not all of them. */
const tabName = (name: string): string => name.replace(/[[\]:*?/\\']/g, " ").trim().slice(0, 31) || "Sheet1";

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip without compression. */
function zip(files: [string, string][]): Uint8Array<ArrayBuffer> {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const [path, data] = [encoder.encode(name), encoder.encode(text)];
    // Version, flags, method, time, date (1 January 1980), checksum, sizes, length of the name, no extra field.
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0, 20, true);
    common.setUint16(8, 33, true);
    common.setUint32(10, crc32(data), true);
    common.setUint32(14, data.length, true);
    common.setUint32(18, data.length, true);
    common.setUint16(22, path.length, true);
    const shared = new Uint8Array(common.buffer);
    parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), shared, path, data);
    const place = new DataView(new ArrayBuffer(14));
    place.setUint32(10, offset, true);
    directory.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), shared, new Uint8Array(place.buffer), path);
    offset += 30 + path.length + data.length;
  }
  const size = directory.reduce((sum, part) => sum + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  const all = [...parts, ...directory, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** The bytes of the workbook. */
export function workbook(sheet: Sheet): Uint8Array<ArrayBuffer> {
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml";
  return zip([
    ["[Content_Types].xml", `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/></Types>`],
    ["_rels/.rels", `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${HEAD}<workbook ${MAIN} xmlns:r="${REL}"><sheets><sheet name="${escape(tabName(sheet.name))}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", STYLES],
    ["xl/worksheets/sheet1.xml", sheetXml(sheet)],
  ]);
}
