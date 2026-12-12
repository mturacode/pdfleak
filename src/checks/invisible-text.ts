/**
 * Invisible text that is not already hidden under an opaque box (that case
 * belongs to text-under-boxes):
 *   - same colour as the opaque fill directly beneath it        -> leak
 *   - white text with nothing painted beneath it (white paper)  -> leak
 *   - render mode 3 or 7 (no fill, no stroke), e.g. OCR layers  -> warn
 *   - fully transparent (alpha 0)                               -> warn
 *   - hidden under an image painted later                       -> warn
 */
import { SAME_COLOR_DISTANCE, colorDistance } from "../color.ts";
import { regionContains } from "../geometry.ts";
import type { Glyph, Paint } from "../page-model.ts";
import { groupRuns, withText } from "../runs.ts";
import type { Finding, Severity } from "../types.ts";
import type { PageContext } from "./context.ts";
import { opaqueCovers } from "./text-under-boxes.ts";

type Reason = "same-color" | "white-on-page" | "render-mode" | "transparent" | "under-image";

const MESSAGES: Record<Reason, [Severity, string]> = {
  "same-color": ["leak", "Text drawn in the same colour as the box beneath it"],
  "white-on-page": ["leak", "White text on the white page"],
  "render-mode": ["warn", "Invisible text (render mode 3 or 7), often an OCR layer"],
  transparent: ["warn", "Fully transparent text"],
  "under-image": ["warn", "Text hidden under an image"],
};

/** Topmost paint drawn before the glyph that contains its center. */
function paintBeneath(paints: readonly Paint[], g: Glyph): Paint | null {
  for (let i = paints.length - 1; i >= 0; i--) {
    const p = paints[i]!;
    if (p.order < g.order && regionContains(p.region, g.center)) return p;
  }
  return null;
}

function classify(ctx: PageContext, covered: Map<Glyph, Paint>, g: Glyph): Reason | null {
  if (covered.has(g)) return null;
  if (g.renderMode === 3 || g.renderMode === 7) return "render-mode";
  if (g.alpha === 0) return "transparent";
  const beneath = paintBeneath(ctx.model.paints, g);
  if (beneath === null) {
    const d = colorDistance(g.color, "#ffffff");
    if (d !== null && d <= SAME_COLOR_DISTANCE) return "white-on-page";
  } else if (beneath.opaque && beneath.kind !== "image") {
    const d = colorDistance(g.color, beneath.color);
    if (d !== null && d <= SAME_COLOR_DISTANCE) return "same-color";
  }
  const underImage = ctx.model.paints.some(
    (p) => p.kind === "image" && p.order > g.order && regionContains(p.region, g.center),
  );
  return underImage ? "under-image" : null;
}

export function invisibleText(ctx: PageContext): Finding[] {
  const covered = opaqueCovers(ctx);
  const runs = groupRuns(ctx.model.glyphs, (g) => classify(ctx, covered, g));
  return runs.map((run) => {
    const [severity, message] = MESSAGES[run.key];
    const f: Finding = {
      check: "invisible-text",
      severity,
      page: ctx.model.pageNumber,
      message,
      bbox: run.bbox,
      detail: { reason: run.key },
    };
    if (run.glyphs[0]!.color) f.detail!.textColor = run.glyphs[0]!.color;
    return withText(f, run.text, ctx.opts);
  });
}
