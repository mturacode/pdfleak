/**
 * Runs every enabled check over one PDF. Pages are processed one at a time
 * (operator list, annotations, page model, page checks, then page.cleanup())
 * so memory stays flat on large files.
 */
import { annotations } from "./checks/annotations.ts";
import { documentAttachments, pageAttachments } from "./checks/attachments.ts";
import type { AnnotationInfo, PageContext } from "./checks/context.ts";
import { imagesUnderBoxes } from "./checks/images-under-boxes.ts";
import { invisibleText } from "./checks/invisible-text.ts";
import { metadata } from "./checks/metadata.ts";
import { revisions } from "./checks/revisions.ts";
import { textUnderBoxes } from "./checks/text-under-boxes.ts";
import { buildPageModel, type OperatorList } from "./page-model.ts";
import { AnnotationMode, closePdf, openPdf, pageTextItems } from "./pdf.ts";
import { DEFAULT_OPTIONS, type BBox, type CheckId, type CheckOptions, type Finding, type Report } from "./types.ts";

type PageCheck = (ctx: PageContext) => Finding[];

const PAGE_CHECKS: Array<[CheckId, PageCheck]> = [
  ["text-under-boxes", textUnderBoxes],
  ["invisible-text", invisibleText],
  ["images-under-boxes", imagesUnderBoxes],
  ["annotations", annotations],
  ["attachments", pageAttachments],
];

const CHECK_ORDER = new Map<CheckId, number>(
  ["revisions", "text-under-boxes", "invisible-text", "images-under-boxes", "annotations", "attachments", "metadata"].map(
    (c, i) => [c as CheckId, i],
  ),
);

interface RawAnnotation {
  id?: string;
  subtype?: string;
  rect?: number[];
  contentsObj?: { str?: string };
  titleObj?: { str?: string };
  richText?: { str?: string };
  annotationFlags?: number;
  hidden?: boolean;
  fieldName?: string;
  fieldValue?: unknown;
  file?: { filename?: string; content?: Uint8Array };
  /** pdf.js 6: FileAttachment bytes are loaded lazily through getAttachmentContent(fileId). */
  fileId?: string;
}

const HIDDEN_FLAG = 2;

function toAnnotationInfo(a: RawAnnotation): AnnotationInfo {
  const r = a.rect ?? [0, 0, 0, 0];
  const rect: BBox = [Math.min(r[0]!, r[2]!), Math.min(r[1]!, r[3]!), Math.max(r[0]!, r[2]!), Math.max(r[1]!, r[3]!)];
  const info: AnnotationInfo = {
    id: String(a.id ?? ""),
    subtype: String(a.subtype ?? "Unknown"),
    rect,
    contents: a.contentsObj?.str || a.richText?.str || "",
    title: a.titleObj?.str ?? "",
    hidden: Boolean(a.hidden) || ((a.annotationFlags ?? 0) & HIDDEN_FLAG) !== 0,
  };
  if (a.fieldName !== undefined) info.fieldName = a.fieldName;
  if (a.fieldValue !== undefined && a.fieldValue !== null) {
    info.fieldValue = Array.isArray(a.fieldValue) ? a.fieldValue.join(", ") : String(a.fieldValue);
  }
  if (a.file) info.file = { filename: a.file.filename ?? "unnamed", size: a.file.content?.length ?? 0 };
  return info;
}

export async function checkPdf(bytes: Uint8Array, file: string, options: Partial<CheckOptions> = {}): Promise<Report> {
  const opts: CheckOptions = { ...DEFAULT_OPTIONS, ...options };
  const enabled = new Set(opts.checks);
  const doc = await openPdf(bytes);
  const pages = doc.numPages;
  const findings: Finding[] = [];
  let revisionCount = 1;
  try {
    if (enabled.has("metadata")) findings.push(...(await metadata(doc, opts)));
    if (enabled.has("attachments")) findings.push(...(await documentAttachments(doc)));

    const pageChecks = PAGE_CHECKS.filter(([id]) => enabled.has(id));
    if (pageChecks.length > 0) {
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const opList = (await page.getOperatorList({ annotationMode: AnnotationMode.ENABLE })) as OperatorList;
        const rawAnnots = (await page.getAnnotations()) as RawAnnotation[];
        const view = page.view as BBox;
        const model = buildPageModel(n, view, opList, (name) => {
          try {
            const f = page.commonObjs.get(name) as { fontMatrix?: number[]; vertical?: boolean } | null;
            return f ? { fontMatrix: f.fontMatrix ?? [0.001, 0, 0, 0.001, 0, 0], vertical: Boolean(f.vertical) } : null;
          } catch {
            return null;
          }
        });
        const annots = rawAnnots.map(toAnnotationInfo);
        for (const [i, a] of rawAnnots.entries()) {
          const info = annots[i]!;
          if (info.file && info.file.size === 0 && a.fileId && enabled.has("attachments")) {
            info.file.size = (await doc.getAttachmentContent(a.fileId).catch(() => null))?.length ?? 0;
          }
        }
        const ctx: PageContext = { model, annotations: annots, opts };
        for (const [, run] of pageChecks) findings.push(...run(ctx));
        page.cleanup();
      }
    }

    if (enabled.has("revisions")) {
      const r = await revisions(bytes, doc, (p) => pageTextItems(doc, p), opts);
      findings.push(...r.findings);
      revisionCount = r.revisions;
    }
  } finally {
    await closePdf(doc);
  }

  findings.sort(
    (a, b) => (a.page ?? 0) - (b.page ?? 0) || (CHECK_ORDER.get(a.check) ?? 0) - (CHECK_ORDER.get(b.check) ?? 0),
  );
  const summary = { leak: 0, warn: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  const failed = summary.leak > 0 || (opts.strict && summary.warn > 0);
  return { file, pages, revisions: revisionCount, findings, summary, failed };
}
