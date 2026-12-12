import type { PageModel } from "../page-model.ts";
import type { BBox, CheckOptions } from "../types.ts";

/** The parts of a pdf.js annotation that the checks use. */
export interface AnnotationInfo {
  id: string;
  subtype: string;
  rect: BBox;
  contents: string;
  title: string;
  hidden: boolean;
  fieldName?: string;
  fieldValue?: string;
  file?: { filename: string; size: number };
}

export interface PageContext {
  model: PageModel;
  annotations: AnnotationInfo[];
  opts: CheckOptions;
}

/** Ids of annotations of the given subtype, to match Glyph.annotId / Paint.annotId. */
export function annotIds(ctx: PageContext, subtype: string): Set<string> {
  return new Set(ctx.annotations.filter((a) => a.subtype === subtype).map((a) => a.id));
}
