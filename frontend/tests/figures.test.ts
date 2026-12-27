import { describe, expect, test } from "vitest";
import { cellFrom, readTable } from "../src/lib/cells";
import { dayFromText, dayText } from "../src/lib/dates";
import { decimalText, isDecimal, lineCents, toCents, toDecimalText } from "../src/lib/decimal";
import { columnName, crc32, daySerial, workbook } from "../src/lib/xlsx";

describe("amounts are text and whole cents, never floats", () => {
  test("Arabic digits and separators", () => {
    expect(toDecimalText("١٬٢٥٠٫٥")).toBe("1250.5");
    expect(toDecimalText("1,250.5")).toBe("1250.5");
  });
  test("a float would lose a cent here", () => {
    expect(toCents("4503599627370497.35")).toBe(450359962737049735n);
    expect(decimalText("9007199254740993.10")).toBe("9,007,199,254,740,993.10");
  });
  test("half a cent goes up, as on the server", () => {
    expect(lineCents("0.5", "0.05")).toBe(3n);
    expect(lineCents("3", "33.33")).toBe(9999n);
    expect(lineCents("3", "")).toBeNull();
  });
  test("below zero", () => {
    expect(toCents("-0.05")).toBe(-5n);
    expect(decimalText("-1234.5")).toBe("-1,234.50");
  });
  test("what the API can store", () => {
    expect([isDecimal("10.25"), isDecimal("10.255"), isDecimal("-1"), isDecimal("")]).toEqual([true, false, false, false]);
  });
});

test("every day the pages write can be read back, in both languages", () => {
  for (const lang of ["ar", "en"] as const)
    for (let month = 1; month <= 12; month++) {
      const day = `2026-${String(month).padStart(2, "0")}-09`;
      expect(dayFromText(dayText(day + "T12:00:00", lang))).toBe(day);
    }
  expect(dayFromText("SINV-00022")).toBeNull();
});

describe("a table becomes a file", () => {
  test("amounts are numbers, days are days, and buttons are left out", () => {
    document.body.innerHTML = `<table>
      <thead><tr><th>No</th><th>Date</th><th>Total</th><th><span class="sr-only">Actions</span></th></tr></thead>
      <tbody>
        <tr><th><a>INV-1</a></th><td>Oct 28, 2026</td><td class="num-col">1,250.50</td><td><button>Post</button></td></tr>
        <tr><th>INV-2</th><td>—</td><td class="num-col">−3.00</td><td></td></tr>
      </tbody></table>`;
    const table = readTable(document.querySelector("table")!);
    expect(table.header).toEqual(["No", "Date", "Total"]);
    expect(table.rows).toEqual([["INV-1", { day: "2026-10-28" }, 1250.5], ["INV-2", null, -3]]);
    expect([...table.money!]).toEqual([2]);
  });
  test("a number in a column of words stays a word", () => expect(cellFrom("0501234567", false)).toBe("0501234567"));
  test("the parts of the file", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect([columnName(0), columnName(25), columnName(26), columnName(701), columnName(702)]).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
    expect(daySerial("2026-01-01")).toBe(46023);
  });
  test("a text that looks like a formula is only a text", () => {
    const file = new TextDecoder().decode(workbook({ name: "x", header: ["a"], rows: [["=1+1"], ["<b>&"]], rtl: true }));
    expect(file.slice(0, 2)).toBe("PK");
    expect(file).toContain("=1+1</t>");
    expect(file).not.toContain("<f>");
    expect(file).toContain("&lt;b&gt;&amp;");
    expect(file).toContain('rightToLeft="1"');
  });
});
