import { clamp01 } from "./timeline";

/** What the columns show beside one section of the page. */
export type Shape = "word" | "chart" | "options";

export interface Chapter {
  element: HTMLElement;
  shape: Shape;
}

/**
 * Where the reader is between the sections: 0 beside the first, 1 beside the second, 0.5 halfway. It only reads the
 * scroll position, which stays the browser's own.
 */
export function followChapters(canvas: HTMLCanvasElement) {
  let stops: number[] = [];
  return {
    /** Call it when the size of the page changes, not in every frame: it makes the browser lay the page out. */
    measure(chapters: Chapter[]) {
      // Beside a full canvas a text is read in the middle of the window; under a short one (phone), in the part left free.
      const top = canvas.clientHeight < innerHeight * 0.8 ? canvas.clientHeight : 0;
      const line = (top + innerHeight) / 2;
      const end = Math.max(0, document.documentElement.scrollHeight - innerHeight);
      stops = chapters.map(({ element }) => {
        const box = element.getBoundingClientRect();
        return Math.min(end, Math.max(0, scrollY + box.top + box.height / 2 - line));
      });
      if (stops.length) stops[0] = 0;
    },
    position(): number {
      let at = 0;
      for (let i = 1; i < stops.length; i++) {
        if (stops[i] > stops[i - 1]) at += clamp01((scrollY - stops[i - 1]) / (stops[i] - stops[i - 1]));
      }
      return at;
    },
  };
}

/** `raised` 0 is the word and 1 a shape that stands on the field; `options` says which one: 0 the chart, 1 the options. */
export interface Pose {
  raised: number;
  options: number;
}

/** What the columns show at a position. Each shape rests for a while beside its text before it changes. */
export function poseAt(chapters: Chapter[], position: number): Pose {
  if (!chapters.length) return { raised: 0, options: 0 };
  const from = Math.min(Math.floor(position), chapters.length - 1);
  const to = Math.min(from + 1, chapters.length - 1);
  const x = clamp01((position - from - 0.2) / 0.6);
  const part = x * x * (3 - 2 * x);
  const raised = (i: number) => (chapters[i].shape === "word" ? 0 : 1);
  const options = (i: number) => (chapters[i].shape === "options" ? 1 : 0);
  return {
    raised: raised(from) + (raised(to) - raised(from)) * part,
    // Beside the word there is nothing to choose between: the shape that comes or goes keeps its form.
    options: raised(from) && raised(to) ? options(from) + (options(to) - options(from)) * part : Math.max(options(from), options(to)),
  };
}
