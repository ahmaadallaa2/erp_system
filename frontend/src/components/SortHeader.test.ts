import { describe, expect, it } from "vitest";
import { nextSort, sortRows, type SortState } from "./SortHeader";

type Key = "no" | "total";
const rows = [
  { no: "SINV-00010", total: 980 },
  { no: "SINV-00002", total: 7898 },
  { no: "SINV-00100", total: 15 },
];
const get = (r: (typeof rows)[number], k: Key) => r[k];

describe("nextSort", () => {
  it("flips the order of the same column", () => {
    expect(nextSort<Key>({ key: "no", dir: "asc" }, "no")).toEqual({ key: "no", dir: "desc" });
    expect(nextSort<Key>({ key: "no", dir: "desc" }, "no")).toEqual({ key: "no", dir: "asc" });
  });

  it("starts a new column in its own first order", () => {
    expect(nextSort<Key>({ key: "no", dir: "desc" }, "total", "desc")).toEqual({ key: "total", dir: "desc" });
    expect(nextSort<Key>({ key: "total", dir: "desc" }, "no")).toEqual({ key: "no", dir: "asc" });
  });
});

describe("sortRows", () => {
  it("sorts numbers as numbers", () => {
    const sort: SortState<Key> = { key: "total", dir: "desc" };
    expect(sortRows(rows, sort, get, "en").map((r) => r.total)).toEqual([7898, 980, 15]);
  });

  it("sorts text with numbers in numeric order", () => {
    expect(sortRows(rows, { key: "no", dir: "asc" }, get, "ar").map((r) => r.no)).toEqual(["SINV-00002", "SINV-00010", "SINV-00100"]);
  });

  it("leaves the input as it was", () => {
    const before = rows.map((r) => r.no);
    sortRows(rows, { key: "no", dir: "desc" }, get, "en");
    expect(rows.map((r) => r.no)).toEqual(before);
  });
});
