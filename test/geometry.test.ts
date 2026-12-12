import { describe, expect, it } from "vitest";
import {
  apply,
  bboxArea,
  bboxContains,
  bboxIntersects,
  coveredFraction,
  multiply,
  regionContains,
  regionFromDrawOps,
  regionFromQuad,
  roundBBox,
  unionBBox,
  type Matrix,
} from "../src/geometry.ts";

// pdf.js DrawOPS codes: moveTo 0, lineTo 1, curveTo 2, quadraticCurveTo 3, closePath 4.
const rect = (x: number, y: number, w: number, h: number) => [0, x, y, 1, x + w, y, 1, x + w, y + h, 1, x, y + h, 4];
const I: Matrix = [1, 0, 0, 1, 0, 0];

describe("geometry", () => {
  it("multiplies matrices so the first argument is applied first", () => {
    const scale: Matrix = [2, 0, 0, 2, 0, 0];
    const move: Matrix = [1, 0, 0, 1, 10, 0];
    expect(apply(multiply(scale, move), 1, 1)).toEqual([12, 2]);
    expect(apply(multiply(move, scale), 1, 1)).toEqual([22, 2]);
  });

  it("does bbox arithmetic and rounds to 0.1", () => {
    expect(unionBBox([0, 0, 1, 1], [2, -1, 3, 0])).toEqual([0, -1, 3, 1]);
    expect(bboxContains([0, 0, 1, 1], [1, 1])).toBe(true);
    expect(bboxIntersects([0, 0, 1, 1], [2, 2, 3, 3])).toBe(false);
    expect(bboxArea([0, 0, 2, 3])).toBe(6);
    expect(roundBBox([0.04, 1.26, 2.249, 3])).toEqual([0, 1.3, 2.2, 3]);
  });

  it("transforms a quad and tests containment, including rotation", () => {
    const rot90: Matrix = [0, 1, -1, 0, 0, 0];
    const r = regionFromQuad(rot90, 0, 0, 10, 2);
    expect(r.bbox).toEqual([-2, 0, 0, 10]);
    expect(regionContains(r, [-1, 5])).toBe(true);
    expect(regionContains(r, [1, 5])).toBe(false);
  });

  it("honours nonzero and even-odd fill rules for a ring", () => {
    const data = [...rect(0, 0, 100, 100), ...rect(25, 25, 50, 50)];
    expect(regionContains(regionFromDrawOps(data, I, true), [50, 50])).toBe(false);
    expect(regionContains(regionFromDrawOps(data, I, true), [10, 10])).toBe(true);
    // Same winding direction for both squares: nonzero fills the hole.
    expect(regionContains(regionFromDrawOps(data, I, false), [50, 50])).toBe(true);
  });

  it("flattens curves and closes subpaths back to their start", () => {
    // Half-disc: line from (0,0) to (100,0), cubic back up and over to (0,0).
    const data = [0, 0, 0, 1, 100, 0, 2, 100, 70, 0, 70, 0, 0, 4];
    const r = regionFromDrawOps(data, I, false);
    expect(regionContains(r, [50, 20])).toBe(true);
    expect(regionContains(r, [50, 60])).toBe(false);
  });

  it("estimates how much of a box a region covers", () => {
    const r = regionFromDrawOps(rect(0, 0, 50, 100), I, false);
    expect(coveredFraction(r, [0, 0, 100, 100])).toBeCloseTo(0.5, 5);
    expect(coveredFraction(r, [60, 0, 100, 100])).toBe(0);
  });
});
