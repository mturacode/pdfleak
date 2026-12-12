/**
 * Images under boxes: an image XObject (or inline image) partly or fully
 * covered by an opaque fill painted later. The pixels under the box are
 * still in the file; pdfleak does not decode them.
 *
 * Black or white covers (the usual redaction colours) are a leak; covers in
 * any other colour are a warning, because layouts do place boxes on images.
 */
import { luminance } from "../color.ts";
import { bboxArea, bboxIntersects, coveredFraction, roundBBox, unionBBox } from "../geometry.ts";
import type { BBox, Finding } from "../types.ts";
import type { PageContext } from "./context.ts";

/** Ignore overlaps smaller than this share of the image (hairlines, rounding). */
const MIN_FRACTION = 0.002;

export function imagesUnderBoxes(ctx: PageContext): Finding[] {
  const out: Finding[] = [];
  const { paints } = ctx.model;
  for (const img of paints) {
    if (img.kind !== "image") continue;
    const imgBox = img.region.bbox;
    const imgArea = bboxArea(imgBox);
    if (imgArea <= 0) continue;
    let coveredArea = 0;
    let coverBox: BBox | null = null;
    let redactionColour = false;
    const colours = new Set<string>();
    for (const p of paints) {
      if (p.order <= img.order || !p.opaque || p.kind === "image") continue;
      if (!bboxIntersects(p.region.bbox, imgBox)) continue;
      const inter: BBox = [
        Math.max(imgBox[0], p.region.bbox[0]),
        Math.max(imgBox[1], p.region.bbox[1]),
        Math.min(imgBox[2], p.region.bbox[2]),
        Math.min(imgBox[3], p.region.bbox[3]),
      ];
      const area = bboxArea(inter) * coveredFraction(p.region, inter);
      if (area / imgArea < MIN_FRACTION) continue;
      coveredArea += area;
      coverBox = coverBox ? unionBBox(coverBox, inter) : inter;
      colours.add(p.color ?? "pattern");
      const lum = luminance(p.color);
      if (lum !== null && (lum < 0.15 || lum > 0.95)) redactionColour = true;
    }
    if (!coverBox) continue;
    const fraction = Math.min(1, coveredArea / imgArea);
    out.push({
      check: "images-under-boxes",
      severity: redactionColour ? "leak" : "warn",
      page: ctx.model.pageNumber,
      message: `Image ${fraction >= 0.999 ? "fully" : "partly"} covered by an opaque box; its pixels are still in the file`,
      bbox: roundBBox(coverBox),
      detail: {
        image: img.imageId ?? "unknown",
        imagePixels: img.imageSize ? `${img.imageSize[0]}x${img.imageSize[1]}` : "unknown",
        imageBBox: roundBBox(imgBox).join(" "),
        coveredPercent: Math.round(fraction * 1000) / 10,
        coverColor: [...colours].join(","),
      },
    });
  }
  return out;
}
