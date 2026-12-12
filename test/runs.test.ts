import { describe, expect, it } from "vitest";
import type { Glyph } from "../src/page-model.ts";
import { groupRuns, withText } from "../src/runs.ts";
import { DEFAULT_OPTIONS, type Finding } from "../src/types.ts";

function glyph(text: string, x: number, y = 0, w = 6): Glyph {
  const bbox: [number, number, number, number] = [x, y, x + w, y + 10];
  return {
    text,
    order: 0,
    region: { polygons: [], evenOdd: false, bbox },
    bbox,
    center: [x + w / 2, y + 5],
    renderMode: 0,
    color: "#000000",
    alpha: 1,
    whitespace: text.trim() === "",
    annotId: null,
  };
}

describe("runs", () => {
  it("groups consecutive glyphs with the same key and breaks on null", () => {
    const gs = [glyph("a", 0), glyph("b", 6), glyph("c", 12), glyph("d", 18)];
    const runs = groupRuns(gs, (g) => (g.text === "c" ? null : "k"));
    expect(runs.map((r) => [r.text, r.bbox])).toEqual([
      ["ab", [0, 0, 12, 10]],
      ["d", [18, 0, 24, 10]],
    ]);
  });

  it("inserts a space for whitespace glyphs, gaps and line changes", () => {
    const gs = [glyph("a", 0), glyph(" ", 6), glyph("b", 12), glyph("c", 40), glyph("d", 0, -20)];
    expect(groupRuns(gs, () => "k").map((r) => r.text)).toEqual(["a b c d"]);
  });

  it("truncates text unless fullText is set", () => {
    const f = (): Finding => ({ check: "metadata", severity: "info", message: "m" });
    expect(withText(f(), "abcdef", { ...DEFAULT_OPTIONS, maxText: 3 })).toMatchObject({ text: "abc...", textLength: 6 });
    expect(withText(f(), "abcdef", { ...DEFAULT_OPTIONS, maxText: 3, fullText: true })).toMatchObject({ text: "abcdef" });
  });
});
