/**
 * The only module that imports pdf.js. pdfjs-dist ships a "legacy" build for
 * Node.js: its main build logs "Please use the `legacy` build in Node.js
 * environments." (build/pdf.mjs, node_utils section), so we use the legacy one.
 */
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy } from "pdfjs-dist/types/src/display/api.js";

export const OPS = pdfjs.OPS;
export const AnnotationMode = pdfjs.AnnotationMode;
export type PdfDocument = PDFDocumentProxy;

export class InputError extends Error {}

/** Throws InputError when the bytes do not look like a PDF or cannot be opened. */
export async function openPdf(bytes: Uint8Array): Promise<PdfDocument> {
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 1024));
  if (!head.includes("%PDF-")) throw new InputError("not a PDF file (no %PDF- header)");
  try {
    // pdf.js transfers the buffer to its worker, so hand it a copy.
    return await pdfjs.getDocument({
      data: bytes.slice(),
      verbosity: 0,
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: false,
    }).promise;
  } catch (err) {
    const name = (err as { name?: string }).name;
    if (name === "PasswordException") throw new InputError("PDF is encrypted with a password; pdfleak cannot inspect it");
    throw new InputError(`cannot open PDF: ${(err as Error).message}`);
  }
}

/** Release the document and its worker. pdf.js 6 moved destroy() to the loading task. */
export async function closePdf(doc: PdfDocument): Promise<void> {
  await doc.loadingTask.destroy();
}

/** Plain text of each page as pdf.js extracts it, one string per text item. */
export async function pageTextItems(doc: PdfDocument, pageNumber: number): Promise<string[]> {
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  const out: string[] = [];
  for (const item of content.items) {
    if ("str" in item && item.str.trim() !== "") out.push(item.str);
  }
  page.cleanup();
  return out;
}
