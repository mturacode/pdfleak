import { describe, expect, it } from "vitest";
import { colorDistance, luminance, parseHex } from "../src/color.ts";

describe("color", () => {
  it("parses #rrggbb and rejects anything else", () => {
    expect(parseHex("#cc0010")).toEqual([204, 0, 16]);
    expect(parseHex("red")).toBeNull();
  });

  it("measures RGB distance and luminance, null when unknown", () => {
    expect(colorDistance("#000000", "#000000")).toBe(0);
    expect(colorDistance("#ff0000", "#000000")).toBe(255);
    expect(colorDistance(null, "#000000")).toBeNull();
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
    expect(luminance("#000000")).toBe(0);
    expect(luminance(null)).toBeNull();
  });
});
