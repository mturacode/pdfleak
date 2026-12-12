/**
 * Attachments: files embedded through the EmbeddedFiles name tree and
 * FileAttachment annotations. Either can be extracted by any reader.
 */
import { roundBBox } from "../geometry.ts";
import type { PdfDocument } from "../pdf.ts";
import type { Finding } from "../types.ts";
import type { PageContext } from "./context.ts";

export async function documentAttachments(doc: PdfDocument): Promise<Finding[]> {
  const all = await doc.getAttachments();
  if (!all) return [];
  const out: Finding[] = [];
  for (const [id, a] of all) {
    // pdf.js 6 loads attachment bytes lazily through getAttachmentContent().
    let bytes = a.content?.length;
    if (bytes === undefined) {
      try {
        bytes = (await doc.getAttachmentContent(id))?.length ?? 0;
      } catch {
        bytes = 0;
      }
    }
    const name = a.filename || a.rawFilename || id;
    const f: Finding = {
      check: "attachments",
      severity: "warn",
      message: `Embedded file "${name}"`,
      detail: { filename: name, bytes },
    };
    if (a.description) f.detail!.description = a.description;
    out.push(f);
  }
  return out;
}

export function pageAttachments(ctx: PageContext): Finding[] {
  return ctx.annotations
    .filter((a) => a.subtype === "FileAttachment")
    .map((a) => ({
      check: "attachments" as const,
      severity: "warn" as const,
      page: ctx.model.pageNumber,
      message: `File attachment annotation "${a.file?.filename ?? "unnamed"}"`,
      bbox: roundBBox(a.rect),
      detail: { filename: a.file?.filename ?? "unnamed", bytes: a.file?.size ?? 0 },
    }));
}
