import { describe, expect, it } from "vitest";
import { checkPdf } from "../src/check.ts";
import { InputError } from "../src/pdf.ts";
import * as F from "./fixtures.ts";

describe("checkPdf", () => {
  it("finds nothing in the clean fixture with every check on, strict included", async () => {
    const r = await checkPdf(F.cleanPdf(), "clean.pdf", { strict: true });
    expect(r).toEqual({ file: "clean.pdf", pages: 1, revisions: 1, findings: [], summary: { leak: 0, warn: 0, info: 0 }, failed: false });
  });

  it("flags every leak fixture with the expected check, and only that check fails it", async () => {
    const cases: Array<[string, Uint8Array, string]> = [
      ["boxed", F.boxedTextPdf(), "text-under-boxes"],
      ["revisions", F.revisionsPdf(), "revisions"],
      ["annotations", F.annotationsPdf(), "annotations"],
      ["invisible", F.invisibleTextPdf(), "invisible-text"],
      ["images", F.imagesPdf(), "images-under-boxes"],
    ];
    for (const [name, bytes, check] of cases) {
      const r = await checkPdf(bytes, name);
      expect(r.failed, name).toBe(true);
      expect(new Set(r.findings.filter((f) => f.severity === "leak").map((f) => f.check)), name).toEqual(new Set([check]));
    }
  });

  it("sorts findings by page, document-level first", async () => {
    const r = await checkPdf(F.boxedTextPdf(), "b.pdf");
    expect(r.findings.map((f) => f.page)).toEqual([1, 2, 3]);
  });

  it("runs only the selected checks", async () => {
    const r = await checkPdf(F.annotationsPdf(), "a.pdf", { checks: ["metadata"] });
    expect(r.findings).toEqual([]);
  });

  it("rejects input that is not a PDF or is not parseable", async () => {
    await expect(checkPdf(new TextEncoder().encode("hello"), "x")).rejects.toThrow(InputError);
    await expect(checkPdf(new TextEncoder().encode("%PDF-1.7\ngarbage"), "x")).rejects.toThrow(InputError);
  });
});
