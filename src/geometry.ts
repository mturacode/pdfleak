import type { BBox } from "./types.ts";

/** PDF affine matrix [a, b, c, d, e, f]. */
export type Matrix = [number, number, number, number, number, number];
export type Point = [number, number];

export const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** m1 x m2 in PDF row-vector convention: apply m1 first, then m2. */
export function multiply(m1: Matrix, m2: Matrix): Matrix {
  const [a1, b1, c1, d1, e1, f1] = m1;
  const [a2, b2, c2, d2, e2, f2] = m2;
  return [
    a1 * a2 + b1 * c2,
    a1 * b2 + b1 * d2,
    c1 * a2 + d1 * c2,
    c1 * b2 + d1 * d2,
    e1 * a2 + f1 * c2 + e2,
    e1 * b2 + f1 * d2 + f2,
  ];
}

export function apply(m: Matrix, x: number, y: number): Point {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function bboxOf(points: readonly Point[]): BBox {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

export function unionBBox(a: BBox, b: BBox): BBox {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

export function bboxContains(b: BBox, p: Point, eps = 1e-6): boolean {
  return p[0] >= b[0] - eps && p[0] <= b[2] + eps && p[1] >= b[1] - eps && p[1] <= b[3] + eps;
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
}

export function bboxArea(b: BBox): number {
  return Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
}

export function roundBBox(b: BBox): BBox {
  const r = (n: number): number => Math.round(n * 10) / 10;
  return [r(b[0]), r(b[1]), r(b[2]), r(b[3])];
}

/**
 * A filled region: one or more closed polygons (curves already flattened)
 * plus the fill rule. Coordinates are in page user space.
 */
export interface Region {
  polygons: Point[][];
  evenOdd: boolean;
  bbox: BBox;
}

/** Winding number of polygon around point p. */
function winding(poly: readonly Point[], p: Point): number {
  let wn = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    if (a[1] <= p[1]) {
      if (b[1] > p[1] && cross(a, b, p) > 0) wn++;
    } else if (b[1] <= p[1] && cross(a, b, p) < 0) {
      wn--;
    }
  }
  return wn;
}

function cross(a: Point, b: Point, p: Point): number {
  return (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
}

/** Point-in-region test that honours the nonzero / even-odd fill rule. */
export function regionContains(r: Region, p: Point): boolean {
  if (!bboxContains(r.bbox, p)) return false;
  let total = 0;
  let crossings = 0;
  for (const poly of r.polygons) {
    if (poly.length < 3) continue;
    const w = winding(poly, p);
    total += w;
    crossings += Math.abs(w);
  }
  return r.evenOdd ? crossings % 2 === 1 : total !== 0;
}

export function regionFromQuad(m: Matrix, x0: number, y0: number, x1: number, y1: number): Region {
  const poly: Point[] = [apply(m, x0, y0), apply(m, x1, y0), apply(m, x1, y1), apply(m, x0, y1)];
  return { polygons: [poly], evenOdd: false, bbox: bboxOf(poly) };
}

/** pdf.js DrawOPS codes used inside constructPath data. */
const MOVE = 0;
const LINE = 1;
const CURVE = 2;
const QUAD = 3;
const CLOSE = 4;
const CURVE_STEPS = 8;

/**
 * Turn pdf.js path data (DrawOPS-encoded, in the CTM's source space) into a
 * Region in page space. Bezier curves are flattened into CURVE_STEPS segments.
 */
export function regionFromDrawOps(data: ArrayLike<number>, m: Matrix, evenOdd: boolean): Region {
  const polygons: Point[][] = [];
  let cur: Point[] = [];
  let px = 0;
  let py = 0;
  let sx = 0;
  let sy = 0;
  const flush = (): void => {
    if (cur.length >= 3) polygons.push(cur);
    cur = [];
  };
  for (let i = 0; i < data.length; ) {
    const op = data[i++];
    if (op === MOVE) {
      flush();
      px = sx = data[i++]!;
      py = sy = data[i++]!;
      cur.push(apply(m, px, py));
    } else if (op === LINE) {
      px = data[i++]!;
      py = data[i++]!;
      cur.push(apply(m, px, py));
    } else if (op === CURVE) {
      const [x1, y1, x2, y2, x3, y3] = [data[i++]!, data[i++]!, data[i++]!, data[i++]!, data[i++]!, data[i++]!];
      for (let s = 1; s <= CURVE_STEPS; s++) {
        const t = s / CURVE_STEPS;
        const u = 1 - t;
        const x = u * u * u * px + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3;
        const y = u * u * u * py + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3;
        cur.push(apply(m, x, y));
      }
      px = x3;
      py = y3;
    } else if (op === QUAD) {
      const [x1, y1, x2, y2] = [data[i++]!, data[i++]!, data[i++]!, data[i++]!];
      for (let s = 1; s <= CURVE_STEPS; s++) {
        const t = s / CURVE_STEPS;
        const u = 1 - t;
        cur.push(apply(m, u * u * px + 2 * u * t * x1 + t * t * x2, u * u * py + 2 * u * t * y1 + t * t * y2));
      }
      px = x2;
      py = y2;
    } else if (op === CLOSE) {
      // Polygons are implicitly closed by the containment test. After closepath
      // the current point is the subpath start, so a following lineTo continues from there.
      flush();
      px = sx;
      py = sy;
      cur = [apply(m, sx, sy)];
    } else {
      break; // unknown op: stop rather than misread coordinates
    }
  }
  flush();
  const all = polygons.flat();
  return { polygons, evenOdd, bbox: all.length ? bboxOf(all) : [0, 0, 0, 0] };
}

/** Area fraction of `inner` covered by `region`, estimated on an n x n sample grid. */
export function coveredFraction(region: Region, inner: BBox, n = 8): number {
  if (!bboxIntersects(region.bbox, inner)) return 0;
  let hit = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = inner[0] + ((i + 0.5) / n) * (inner[2] - inner[0]);
      const y = inner[1] + ((j + 0.5) / n) * (inner[3] - inner[1]);
      if (regionContains(region, [x, y])) hit++;
    }
  }
  return hit / (n * n);
}
