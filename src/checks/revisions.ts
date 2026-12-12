/**
 * Earlier revisions: a PDF edited with incremental updates keeps every
 * previous version of the file in front of the new bytes. Each "%%EOF" that
 * ends a self-contained revision is a cut point; the bytes up to it are an
 * earlier version that any PDF reader can open. Text that is on a page in an
 * earlier revision but not on that page in the final one is reported.
 */
import { closePdf, openPdf, pageTextItems, type PdfDocument } from "../pdf.ts";
import type { CheckOptions, Finding } from "../types.ts";
import { withText } from "../runs.ts";

const latin1 = new TextDecoder("latin1");

/**
 * Byte lengths of every earlier revision (prefix ending after a %%EOF line),
 * oldest first. The final revision (the whole file) is not included.
 *
 * A cut point is skipped when its startxref is 0 or points outside the
 * prefix, or when the xref it points at has a /Prev beyond the prefix. That
 * is the shape of a linearized file's first-page section, which is not an
 * earlier revision.
 */
export function earlierRevisions(bytes: Uint8Array): number[] {
  const text = latin1.decode(bytes);
  const cuts: number[] = [];
  const re = /%%EOF[ \t]*(\r\n|\r|\n)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) cuts.push(m.index + m[0].length);
  // The last cut is the final revision, as is anything after it but whitespace.
  const last = cuts[cuts.length - 1];
  if (last !== undefined && text.slice(last).trim() === "") cuts.pop();
  return cuts.filter((end) => isSelfContained(text, end));
}

function isSelfContained(text: string, end: number): boolean {
  const sx = text.lastIndexOf("startxref", end);
  if (sx < 0) return false;
  const xrefAt = Number.parseInt(text.slice(sx + 9, sx + 40).trim(), 10);
  if (!Number.isFinite(xrefAt) || xrefAt <= 0 || xrefAt >= end) return false;
  const section = text.slice(xrefAt, end);
  const prev = /\/Prev\s+(\d+)/.exec(section);
  if (prev && Number(prev[1]) >= end) return false;
  return true;
}

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();

export interface RevisionsResult {
  findings: Finding[];
  /** Total revisions including the final one. */
  revisions: number;
}

/**
 * finalText(page) returns the final revision's text items for a page.
 * Earlier revisions are opened one at a time and destroyed after use.
 */
export async function revisions(
  bytes: Uint8Array,
  finalDoc: PdfDocument,
  finalText: (page: number) => Promise<string[]>,
  opts: CheckOptions,
): Promise<RevisionsResult> {
  const cuts = earlierRevisions(bytes);
  const findings: Finding[] = [];
  if (cuts.length === 0) return { findings, revisions: 1 };
  findings.push({
    check: "revisions",
    severity: "info",
    message: `File has ${cuts.length} earlier revision${cuts.length === 1 ? "" : "s"} (incremental updates)`,
    detail: { earlierRevisions: cuts.length },
  });
  const finalCache = new Map<number, string>();
  const finalPageText = async (p: number): Promise<string> => {
    let t = finalCache.get(p);
    if (t === undefined) {
      t = p <= finalDoc.numPages ? norm((await finalText(p)).join(" ")) : "";
      finalCache.set(p, t);
    }
    return t;
  };
  for (const [idx, end] of cuts.entries()) {
    let doc: PdfDocument;
    try {
      doc = await openPdf(bytes.subarray(0, end));
    } catch {
      findings.push({
        check: "revisions",
        severity: "info",
        message: `Earlier revision ${idx + 1} could not be opened`,
        detail: { revision: idx + 1, bytes: end },
      });
      continue;
    }
    try {
      for (let p = 1; p <= doc.numPages; p++) {
        const finalPage = await finalPageText(p);
        const removed = (await pageTextItems(doc, p)).map(norm).filter((s) => s && !finalPage.includes(s));
        if (removed.length === 0) continue;
        const f: Finding = {
          check: "revisions",
          severity: "leak",
          page: p,
          message:
            p > finalDoc.numPages
              ? `Page exists only in earlier revision ${idx + 1}; its text is still in the file`
              : `Text removed after revision ${idx + 1} is still in the file`,
          detail: { revision: idx + 1, revisionBytes: end },
        };
        findings.push(withText(f, removed.join(" | "), opts));
      }
    } finally {
      await closePdf(doc);
    }
  }
  return { findings, revisions: cuts.length + 1 };
}
