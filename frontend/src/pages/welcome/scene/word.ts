import lockup from "../../../../shared/assets/wethaq-lockup-ar.svg?raw";
import { boundsOf, isInside, pathsOf } from "./svg";

/** A stroke of the word is 6.185 units wide and takes three columns; with two the letters are hard to read. */
const CELL = 6.185 / 3;

/** Where the columns start against the letters, in columns. With this value every stroke is exactly three wide. */
const PHASE = 0.15;

export interface WordGrid {
  cols: number;
  rows: number;
  /** One byte per column, row by row from the top of the word: 255 inside a letter, 0 outside. */
  cells: Uint8Array;
}

/**
 * The word وثاق as columns: the first path of the lockup, sampled in the middle of each column.
 * A dot is a diamond less than three columns wide, which samples to a ragged shape. As in font hinting it takes a
 * whole number of columns instead: two by two, moved up when it does not fit, so it never touches its letter.
 */
export function wordGrid(): WordGrid {
  const contours = pathsOf(lockup)[0];
  const box = boundsOf(contours.flat());
  // The body of ق starts on a column; the grid is counted from there.
  const left = 18.4409 + Math.floor((box.minX - 18.4409) / CELL + 0.5) * CELL;
  const top = 18.3709 + Math.floor((box.minY - 18.3709) / CELL + 0.5) * CELL;
  const cols = Math.round((box.maxX - left) / CELL - PHASE);
  const rows = Math.round((box.maxY - top) / CELL);
  const cells = new Uint8Array(cols * rows);

  const isDot = (c: (typeof contours)[number]) => {
    const b = boundsOf(c);
    return b.maxX - b.minX < 2.9 * CELL;
  };
  const letters = contours.filter((c) => !isDot(c));
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      if (isInside(letters, left + (i + 0.5 + PHASE) * CELL, top + (j + 0.5) * CELL)) cells[j * cols + i] = 255;
    }
  }
  for (const dot of contours.filter(isDot)) {
    const b = boundsOf(dot);
    const i = Math.round(((b.minX + b.maxX) / 2 - left) / CELL - PHASE);
    const j = Math.floor(((b.minY + b.maxY) / 2 - top) / CELL);
    for (const [di, dj] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) cells[(j + dj) * cols + i + di] = 255;
  }
  return { cols, rows, cells };
}
