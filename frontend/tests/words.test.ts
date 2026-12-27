import { expect, test } from "vitest";
import { DICT } from "../src/lib/dict";
import { ApiError } from "../src/lib/api";
import { errorText, serverText } from "../src/lib/serverText";
import type { TFn } from "../src/lib/types";

const sources = import.meta.glob<string>("../src/**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });
const styles = import.meta.glob<string>(["../src/**/*.css", "!../src/pages/welcome/**"], { query: "?raw", import: "default", eager: true });
const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const t: TFn = (key, vars) => (DICT.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(vars?.[k]));

test("both languages have the same texts, with the same places for values", () => {
  expect(Object.keys(DICT.ar).filter((key) => !(key in DICT.en))).toEqual([]);
  expect(Object.keys(DICT.en).filter((key) => !(key in DICT.ar))).toEqual([]);
  expect(Object.keys(DICT.ar).filter((key) => String(holes(DICT.ar[key])) !== String(holes(DICT.en[key])))).toEqual([]);
});

test("every text that the code asks for exists", () => {
  const missing = new Set<string>();
  for (const [file, code] of Object.entries(sources)) {
    if (file.endsWith("/dict.ts")) continue;
    for (const [, key] of code.matchAll(/\bt\(\s*"([^"]+)"\s*[,)]/g)) if (!(key in DICT.ar)) missing.add(`${file}: ${key}`);
    // The start of a text, with a code after it: at least one text starts that way.
    for (const [, start] of code.matchAll(/(?:\bt\(|labelKey: )\s*"([^"]+\.)" \+/g)) if (!Object.keys(DICT.ar).some((key) => key.startsWith(start))) missing.add(`${file}: ${start}…`);
    for (const [, key] of code.matchAll(/labelKey: "([^"]+)"(?! \+)/g)) if (!(key in DICT.ar)) missing.add(`${file}: ${key}`);
    if (file.endsWith("/serverText.ts")) for (const [, key] of code.matchAll(/\/, "([^"]+)"\]/g)) if (!(key in DICT.ar)) missing.add(key);
  }
  expect([...missing]).toEqual([]);
});

test("a colour is written in the tokens only, so the dark theme has them all", () => {
  expect(Object.keys(styles).length).toBeGreaterThan(15);
  const found: string[] = [];
  for (const [file, css] of Object.entries(styles)) {
    if (file.endsWith("/print.css")) continue;
    const screen = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media print \{[\s\S]*?\n\}/g, "");
    for (const [hex] of screen.matchAll(/#[0-9a-f]{3,8}\b/gi)) found.push(`${file}: ${hex}`);
  }
  expect(found).toEqual([]);
});

test("reasons of the server in the language of the page", () => {
  expect(serverText(t, "This field is required.")).toBe(DICT.en["srv.required"]);
  expect(serverText(t, "The file is larger than 10 MB.")).toContain("10");
  expect(serverText(t, "Something new.")).toBe("Something new."); // a reason in the other language beats none
});

test("why a request failed", () => {
  expect(errorText(t, new ApiError(403, "Nope"))).toBe(DICT.en["srv.forbidden"]);
  expect(errorText(t, new ApiError(500, "Traceback"))).toBe(DICT.en["srv.failed"]); // never the words of a crash
  expect(errorText(t, new TypeError("Failed to fetch"))).toBe(DICT.en["srv.network"]);
});
