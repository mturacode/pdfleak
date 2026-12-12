/**
 * Annotations and form fields:
 *   - /Redact annotations that were never applied               -> leak
 *     (the content under them is still there; the text found under the
 *     annotation rectangle is reported)
 *   - annotation contents and popup text (comments)             -> warn
 *   - form field values: hidden field -> warn, visible -> info
 * Popup annotations repeat their parent's text and are skipped.
 */
import { bboxContains, roundBBox } from "../geometry.ts";
import { groupRuns, withText } from "../runs.ts";
import type { Finding } from "../types.ts";
import type { PageContext } from "./context.ts";

export function annotations(ctx: PageContext): Finding[] {
  const out: Finding[] = [];
  const page = ctx.model.pageNumber;
  for (const a of ctx.annotations) {
    if (a.subtype === "Redact") {
      const under = groupRuns(ctx.model.glyphs, (g) =>
        g.annotId === null && bboxContains(a.rect, g.center) ? "under" : null,
      );
      const text = under.map((r) => r.text).join(" ");
      const f: Finding = {
        check: "annotations",
        severity: "leak",
        page,
        message: text
          ? "Redaction annotation was never applied; the text under it is still in the file"
          : "Redaction annotation was never applied; whatever is under it is still in the file",
        bbox: roundBBox(a.rect),
        detail: { subtype: "Redact", annotation: a.id },
      };
      out.push(text ? withText(f, text, ctx.opts) : f);
      continue;
    }
    if (a.subtype === "Popup" || a.subtype === "FileAttachment") continue;
    if (a.contents.trim()) {
      const f: Finding = {
        check: "annotations",
        severity: "warn",
        page,
        message: `${a.subtype} annotation carries text${a.title ? ` (author: ${a.title})` : ""}`,
        bbox: roundBBox(a.rect),
        detail: { subtype: a.subtype, annotation: a.id },
      };
      out.push(withText(f, a.contents.trim(), ctx.opts));
    }
    if (a.subtype === "Widget" && a.fieldValue !== undefined && a.fieldValue.trim() !== "") {
      const f: Finding = {
        check: "annotations",
        severity: a.hidden ? "warn" : "info",
        page,
        message: `${a.hidden ? "Hidden form" : "Form"} field "${a.fieldName ?? ""}" has a value`,
        bbox: roundBBox(a.rect),
        detail: { subtype: "Widget", annotation: a.id, hidden: a.hidden },
      };
      out.push(withText(f, a.fieldValue.trim(), ctx.opts));
    }
  }
  return out;
}
