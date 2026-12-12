import { describe, expect, it } from "vitest";
import { checkPdf } from "../../src/check.ts";
import { annotationsPdf } from "../fixtures.ts";
import { buildDoc, textOp } from "../helpers/pdf-writer.ts";

describe("annotations", () => {
  it("reports an unapplied Redact annotation with the text under it, comments and hidden field values", async () => {
    const r = await checkPdf(annotationsPdf(), "annots.pdf", { checks: ["annotations"] });
    expect(r.findings).toEqual([
      {
        check: "annotations",
        severity: "leak",
        page: 1,
        message: "Redaction annotation was never applied; the text under it is still in the file",
        bbox: [70, 695, 190, 712],
        detail: { subtype: "Redact", annotation: "6R" },
        textLength: 14,
        text: "Account 998877",
      },
      {
        check: "annotations",
        severity: "warn",
        page: 1,
        message: "Text annotation carries text (author: J. Smith)",
        bbox: [300, 698, 322, 720],
        detail: { subtype: "Text", annotation: "7R" },
        textLength: 40,
        text: "Remove the account number before sending",
      },
      {
        check: "annotations",
        severity: "warn",
        page: 1,
        message: 'Hidden form field "ssn" has a value',
        bbox: [72, 300, 200, 320],
        detail: { subtype: "Widget", annotation: "8R", hidden: true },
        textLength: 11,
        text: "987-65-4321",
      },
    ]);
  });

  it("reports a visible form field value as info", async () => {
    const pdf = buildDoc({
      pages: [
        {
          content: textOp("Form", 72, 700),
          annots: ["<< /Type /Annot /Subtype /Widget /FT /Tx /T (name) /V (Ada) /Rect [72 300 200 320] /P PAGE >>"],
        },
      ],
    }).bytes;
    const r = await checkPdf(pdf, "f.pdf", { checks: ["annotations"] });
    expect(r.findings).toEqual([
      {
        check: "annotations",
        severity: "info",
        page: 1,
        message: 'Form field "name" has a value',
        bbox: [72, 300, 200, 320],
        detail: { subtype: "Widget", annotation: "6R", hidden: false },
        textLength: 3,
        text: "Ada",
      },
    ]);
    expect(r.failed).toBe(false);
  });

  it("does not let a Redact annotation's own overlay count as text-under-boxes", async () => {
    const pdf = buildDoc({
      extraObjects: [{ body: "<< /Type /XObject /Subtype /Form /BBox [0 0 120 17] >>", stream: "0 0 0 rg 0 0 120 17 re f\n" }],
      pages: [
        {
          content: textOp("Account 998877", 72, 700),
          annots: ["<< /Type /Annot /Subtype /Redact /Rect [70 695 190 712] /AP << /N 4 0 R >> /P PAGE >>"],
        },
      ],
    }).bytes;
    const r = await checkPdf(pdf, "r.pdf", { checks: ["annotations", "text-under-boxes"] });
    expect(r.findings.map((f) => [f.check, f.severity, f.text])).toEqual([["annotations", "leak", "Account 998877"]]);
  });
});
