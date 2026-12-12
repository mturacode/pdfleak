import { unionBBox, roundBBox } from "./geometry.ts";
import type { Glyph } from "./page-model.ts";
import type { BBox, CheckOptions, Finding } from "./types.ts";

export interface Run<K extends string> {
  key: K;
  glyphs: Glyph[];
  text: string;
  bbox: BBox;
}

/**
 * Group glyphs, in paint order, into runs of the same classification.
 * Whitespace glyphs join the current run. A null key breaks the run.
 * A space is inserted between glyphs that are visibly apart.
 */
export function groupRuns<K extends string>(glyphs: readonly Glyph[], classify: (g: Glyph) => K | null): Run<K>[] {
  const runs: Run<K>[] = [];
  let cur: Run<K> | null = null;
  let prev: Glyph | null = null;
  for (const g of glyphs) {
    if (g.whitespace) {
      if (cur && !cur.text.endsWith(" ")) cur.text += " ";
      continue;
    }
    const key = classify(g);
    if (key === null) {
      cur = null;
      prev = null;
      continue;
    }
    if (!cur || cur.key !== key) {
      cur = { key, glyphs: [], text: "", bbox: g.bbox };
      runs.push(cur);
      prev = null;
    }
    if (prev && apart(prev, g) && !cur.text.endsWith(" ")) cur.text += " ";
    cur.glyphs.push(g);
    cur.text += g.text;
    cur.bbox = unionBBox(cur.bbox, g.bbox);
    prev = g;
  }
  for (const r of runs) {
    r.text = r.text.trim();
    r.bbox = roundBBox(r.bbox);
  }
  return runs;
}

function apart(a: Glyph, b: Glyph): boolean {
  const h = Math.max(a.bbox[3] - a.bbox[1], 1e-3);
  if (Math.abs(a.center[1] - b.center[1]) > h / 2) return true;
  return b.bbox[0] - a.bbox[2] > h * 0.15;
}

/** Fill in text/textLength on a finding, truncating unless fullText is set. */
export function withText(f: Finding, text: string, opts: CheckOptions): Finding {
  f.textLength = text.length;
  f.text = opts.fullText || text.length <= opts.maxText ? text : `${text.slice(0, opts.maxText)}...`;
  return f;
}
