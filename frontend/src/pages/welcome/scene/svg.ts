export type Point = [x: number, y: number];
export type Contour = Point[];

/** The outlines of each path of one of our SVG files, in order. They are drawn with M, H, V, L and Z only. */
export function pathsOf(svg: string): Contour[][] {
  return [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => contoursOf(m[1]));
}

function contoursOf(d: string): Contour[] {
  const contours: Contour[] = [];
  let x = 0;
  let y = 0;
  for (const [, command, rest] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = rest.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (command === "M") {
      [x, y] = n;
      contours.push([[x, y]]);
      continue;
    }
    if (command === "Z") continue; // the next contour starts with its own M
    if (command === "H") x = n[0];
    else if (command === "V") y = n[0];
    else if (command === "L") [x, y] = n;
    else throw new Error("SVG path command not supported: " + command);
    contours[contours.length - 1].push([x, y]);
  }
  return contours;
}

/** Nonzero fill, the rule of our files. */
export function isInside(contours: Contour[], px: number, py: number): boolean {
  let winding = 0;
  for (const c of contours) {
    for (let i = 0; i < c.length; i++) {
      const [x0, y0] = c[i];
      const [x1, y1] = c[(i + 1) % c.length];
      const side = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0);
      if (y0 <= py && y1 > py && side > 0) winding++;
      else if (y0 > py && y1 <= py && side < 0) winding--;
    }
  }
  return winding !== 0;
}

export function boundsOf(points: Contour) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}
