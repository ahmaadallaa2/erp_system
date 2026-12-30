import { expect, test } from "vitest";
import { DICT } from "../src/lib/dict";
import { COURSES, LENGTH, RIYADH } from "../src/pages/landing/content";
import { compose } from "../src/pages/landing/stage/composition";
import { PARTS } from "../src/pages/landing/stage/parts";
import source from "../src/pages/landing/LandingPage.tsx?raw";
import styles from "../src/pages/landing/landing.css?raw";

const SCREENS = { computer: compose(1440, 900), phone: compose(390, 844) };
const all = (pattern: RegExp) => [...source.matchAll(pattern)].map((m) => m[1]);
const plain = (n: number) => Math.round(n).toLocaleString("en-US");

test("the words of the public page come and go inside the film", () => {
  const shows = all(/(?:data-show=|", )"([\d.]+,[\d.]+)"/g).map((s) => s.split(",").map(Number));
  expect(shows.length).toBeGreaterThan(15);
  for (const [start, end] of shows) {
    expect(start).toBeLessThan(LENGTH);
    if (end) expect(end).toBeGreaterThan(start); // 0: it stays
    expect(end).toBeLessThanOrEqual(LENGTH);
  }
});

test.each(Object.entries(SCREENS))("the composition for a %s is complete", (_, plan) => {
  for (const name of all(/data-anchor="(\w+)"/g)) expect(plan.anchors[name], name).toBeDefined();
  expect(plan.lags).toHaveLength(plan.poses.length - 1);
  for (const pose of plan.poses) for (const values of Object.values(pose)) expect((values as Float32Array).every(Number.isFinite)).toBe(true);
  for (const { page, parts } of plan.stations) if (parts) expect(PARTS[parts], page).toBeDefined();
  const pictures = Object.keys(import.meta.glob("../src/pages/landing/assets/ui/*.webp")).map((path) => path.split("/").pop());
  for (const { page } of [...plan.sheets, ...plan.papers, ...plan.stations]) expect(pictures).toContain(page + ".webp");
});

test("the figures in the texts are those of the chart, in both languages", () => {
  const july = RIYADH[10], august = RIYADH[11], ends = COURSES.map((course) => course[6]);
  expect(source).toContain(plain(july));
  for (const lang of ["ar", "en"] as const) {
    expect(DICT[lang]["land.ask.a1"]).toContain(plain(august));
    expect(DICT[lang]["land.ask.a1"]).toContain(`${Math.round((1 - august / july) * 100)}%`);
    expect(DICT[lang]["land.next.range"]).toMatch(new RegExp(`${Math.min(...ends)}\\D+${Math.max(...ends)}`));
  }
});

test("the classes of the public page are its own", () => {
  const css = styles.replace(/\/\*[\s\S]*?\*\//g, "");
  const names = new Set([...css.matchAll(/(?:^|[\s,(>])\.([a-z][\w-]*)/gm)].map((m) => m[1]));
  expect([...names].filter((name) => !name.startsWith("land"))).toEqual([]);
});

test("the Arabic of the interface is standard Arabic, without dialect", () => {
  const dialect = /(?<!\p{L})(اللي|ده|دي|ليه|ليش|إزاي|بتاع|عايز|مش|قدامك|شغلك|كده|لسه|دلوقتي|علشان|عشان|تاني|كتير|استنى|مفيش|معندكش|كلم|كلّم)(?!\p{L})/u;
  expect(Object.entries(DICT.ar).filter(([, text]) => dialect.test(String(text)))).toEqual([]);
});
