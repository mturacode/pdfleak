/**
 * Text under boxes: glyphs that an opaque fill (rectangle, path or stencil
 * mask) painted later on the page hides. The glyphs are still in the content
 * stream and can be copied or extracted. Covers that belong to /Redact
 * annotation appearances are left to the annotations check.
 */
import { coversAfter, type Glyph, type Paint } from "../page-model.ts";
import { groupRuns, withText } from "../runs.ts";
import type { Finding } from "../types.ts";
import { annotIds, type PageContext } from "./context.ts";

const cache = new WeakMap<PageContext, Map<Glyph, Paint>>();

/** Every glyph that a later opaque non-image paint hides, with its topmost-found cover. Memoized per page. */
export function opaqueCovers(ctx: PageContext): Map<Glyph, Paint> {
  const hit = cache.get(ctx);
  if (hit) return hit;
  const redact = annotIds(ctx, "Redact");
  const out = new Map<Glyph, Paint>();
  for (const g of ctx.model.glyphs) {
    if (g.whitespace) continue;
    const covers = coversAfter(
      ctx.model,
      g.order,
      g.center,
      (p) => p.opaque && p.kind !== "image" && !(p.annotId !== null && redact.has(p.annotId)),
    );
    if (covers[0]) out.set(g, covers[0]);
  }
  cache.set(ctx, out);
  return out;
}

export function textUnderBoxes(ctx: PageContext): Finding[] {
  const subtypeById = new Map(ctx.annotations.map((a) => [a.id, a.subtype]));
  const covers = opaqueCovers(ctx);
  const runs = groupRuns(ctx.model.glyphs, (g) => {
    const cover = covers.get(g);
    if (!cover) return null;
    return cover.annotId === null ? `content:${cover.order}` : `annot:${cover.annotId}`;
  });
  return runs.map((run) => {
    const cover = covers.get(run.glyphs[0]!)!;
    const by = cover.annotId === null ? "an opaque box" : `a ${subtypeById.get(cover.annotId) ?? "unknown"} annotation`;
    const f: Finding = {
      check: "text-under-boxes",
      severity: "leak",
      page: ctx.model.pageNumber,
      message: `Text hidden under ${by} is still in the file`,
      bbox: run.bbox,
      detail: { coverColor: cover.color ?? "pattern", coveredBy: cover.annotId === null ? "content" : "annotation" },
    };
    const modes = new Set(run.glyphs.map((g) => g.renderMode));
    if (modes.has(3) || modes.has(7)) f.detail!.invisibleRenderMode = true;
    return withText(f, run.text, ctx.opts);
  });
}
