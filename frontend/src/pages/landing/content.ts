/*
 * Figures of the scenes. All of them are read from the synthetic dataset wethaq-syn-v1 with the code of the ERP: none is
 * made up here (frontend/README.md, "The public page").
 */

/** Length of the film in screens of scrolling. The places in timeline.ts and in `data-show` (LandingPage.tsx) are counted in it. */
export const LENGTH = 18.6;

/** Sales of the Riyadh branch by month, September 2025 to August 2026, in SAR (tool sales_summary, by month). */
export const RIYADH = [761642.65, 544966.75, 598562.5, 555712.55, 439936.65, 513774.6, 905414.9, 650259.2, 727790, 835575.2, 1006429.9, 705312.95];

/** Units of one air conditioner sold from the main warehouse of Riyadh, added up over the 16 weeks to 15 November 2026. */
export const SOLD = [2, 5, 7, 7, 7, 7, 8, 9, 11, 11, 16, 17, 22, 26, 30, 38];

/**
 * Six of the 1,000 courses of demand that the engine of purchase decisions drew for the six weeks after it, for decision
 * PD-00001: those at 10, 26, 42, 58, 74 and 90 % of the range. One for each strand of the thread.
 */
export const COURSES = [
  [0, 2, 3, 4, 4, 7, 8],
  [0, 1, 1, 1, 4, 6, 12],
  [0, 6, 7, 7, 9, 11, 17],
  [0, 5, 8, 11, 15, 15, 17],
  [0, 3, 7, 13, 13, 18, 21],
  [0, 4, 5, 8, 13, 23, 27],
];
