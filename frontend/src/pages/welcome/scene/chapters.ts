import { clamp01 } from "./timeline";

/** What the columns show beside one section of the page. */
export type Shape = "word" | "chart";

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

/** How much of the chart shows at a position. Each shape rests for a while beside its text before it changes. */
export function chartAt(chapters: Chapter[], position: number): number {
  if (!chapters.length) return 0;
  const from = Math.min(Math.floor(position), chapters.length - 1);
  const to = Math.min(from + 1, chapters.length - 1);
  const x = clamp01((position - from - 0.2) / 0.6);
  const is = (i: number) => (chapters[i].shape === "chart" ? 1 : 0);
  return is(from) + (is(to) - is(from)) * x * x * (3 - 2 * x);
}
