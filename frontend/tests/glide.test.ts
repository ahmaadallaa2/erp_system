import { expect, test } from "vitest";
import { LENGTH } from "../src/pages/landing/content";
import { Glide } from "../src/pages/landing/glide";
import { RESTS } from "../src/pages/landing/timeline";

/** Runs the film for some seconds and gives its place and its speed in each frame. */
function run(glide: Glide, seconds: number, hz = 60, each?: (t: number) => void) {
  const places: number[] = [], speeds: number[] = [];
  for (let f = 0; f < seconds * hz; f++) { each?.(f / hz); glide.step(1 / hz); places.push(glide.at); speeds.push(glide.speed); }
  return { places, speeds };
}
const inRest = (at: number) => RESTS.some(([a, b]) => at >= a - 1e-3 && at <= b + 1e-3);

test("the rests of the film are in order and inside it", () => {
  const flat = RESTS.flat();
  expect(flat).toEqual([...flat].sort((a, b) => a - b));
  expect(flat[0]).toBe(0);
  expect(flat.at(-1)).toBe(LENGTH);
});

test("one push goes to the next complete scene, in one move without a jolt", () => {
  const glide = new Glide(RESTS);
  glide.jump(5.32);
  glide.push(0.25);
  const { places, speeds } = run(glide, 4);
  expect(glide.at).toBeCloseTo(6.4, 2);
  for (let i = 1; i < places.length; i++) {
    expect(places[i]).toBeGreaterThanOrEqual(places[i - 1] - 1e-9);
    expect(Math.abs(speeds[i] - speeds[i - 1])).toBeLessThan(0.16); // in screens a second, from one frame to the next
  }
});

test("it is the same film at 60 and at 120 frames a second", () => {
  const [a, b] = [60, 120].map((hz) => {
    const glide = new Glide(RESTS);
    glide.jump(5.32);
    glide.push(0.4);
    return run(glide, 0.8, hz).places.at(-1)!;
  });
  expect(a).toBeCloseTo(b, 1);
});

test("a hard flick does not throw scenes away, and the film can be turned at once", () => {
  const glide = new Glide(RESTS);
  for (let i = 0; i < 40; i++) glide.push(0.3);
  expect(glide.goal).toBeLessThan(1.2);
  run(glide, 0.5);
  const at = glide.at;
  glide.push(-0.2);
  expect(glide.goal).toBeLessThan(at);
  run(glide, 5);
  expect(glide.at).toBeCloseTo(0, 2);
});

test("from anywhere, and either way, the film ends where a scene is complete", () => {
  for (let from = 0; from < LENGTH; from += 0.37) for (const by of [0.3, -0.3]) {
    const glide = new Glide(RESTS);
    glide.jump(from);
    glide.push(by);
    run(glide, 7);
    expect(inRest(glide.at), `${from} ${by} ${glide.at}`).toBe(true);
  }
});

test("a link to the end is a short ride", () => {
  const glide = new Glide(RESTS);
  glide.send(LENGTH);
  run(glide, 5);
  expect(glide.at).toBeCloseTo(LENGTH, 1);
});

test("while a finger holds the page, the film waits where it is", () => {
  const glide = new Glide(RESTS);
  glide.jump(5.32);
  glide.held = true;
  glide.send(5.8);
  run(glide, 3);
  expect(glide.at).toBeCloseTo(5.8, 2);
  glide.held = false;
  run(glide, 4);
  expect(glide.at).toBeCloseTo(6.4, 2);
});
