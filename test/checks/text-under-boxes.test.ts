import { describe, expect, it } from "vitest";
import { checkPdf } from "../../src/check.ts";
import { boxedTextPdf } from "../fixtures.ts";
import { buildDoc, rectOp, textOp } from "../helpers/pdf-writer.ts";

const only = { checks: ["text-under-boxes"] as const };

describe("text-under-boxes", () => {
  it("reports text under a black box, a white box and an annotation appearance, with exact text and bbox", async () => {
    const r = await checkPdf(boxedTextPdf(), "boxed.pdf", only);
    expect(r.findings).toEqual([
      {
        check: "text-under-boxes",
        severity: "leak",
        page: 1,
        message: "Text hidden under an opaque box is still in the file",
        bbox: [72, 697.6, 168, 709.6],
        detail: { coverColor: "#000000", coveredBy: "content" },
        textLength: 15,
        text: "SSN 123-45-6789",
      },
      {
        check: "text-under-boxes",
        severity: "leak",
        page: 2,
        message: "Text hidden under an opaque box is still in the file",
        bbox: [72, 697.6, 169.4, 709.6],
        detail: { coverColor: "#ffffff", coveredBy: "content" },
        textLength: 17,
        text: "Client: Acme Corp",
      },
      {
        check: "text-under-boxes",
        severity: "leak",
        page: 3,
        message: "Text hidden under a Square annotation is still in the file",
        bbox: [72, 697.6, 154, 709.6],
        detail: { coverColor: "#000000", coveredBy: "annotation" },
        textLength: 13,
        text: "Case 2024-117",
      },
    ]);
  });

  it("truncates recovered text to maxText unless fullText is set", async () => {
    const short = await checkPdf(boxedTextPdf(), "boxed.pdf", { ...only, maxText: 5 });
    expect(short.findings[0]).toMatchObject({ text: "SSN 1...", textLength: 15 });
    const full = await checkPdf(boxedTextPdf(), "boxed.pdf", { ...only, maxText: 5, fullText: true });
    expect(full.findings[0]).toMatchObject({ text: "SSN 123-45-6789" });
  });

  it("ignores boxes painted before the text, semi-transparent boxes and stroke-only boxes", async () => {
    const pdf = buildDoc({
      pages: [
        {
          resources: "/ExtGState << /GS1 << /ca 0.5 >> >>",
          content:
            rectOp(70, 695, 200, 16) + // box first, text on top: visible
            "q 1 1 1 rg " + textOp("on top", 72, 700) + "Q\n" +
            textOp("half shaded", 72, 650) +
            "q /GS1 gs 0 0 0 rg 70 645 200 16 re f Q\n" +
            textOp("outlined", 72, 600) +
            "q 0 0 0 RG 70 595 200 16 re S Q\n",
        },
      ],
    }).bytes;
    const r = await checkPdf(pdf, "x.pdf", only);
    expect(r.findings).toEqual([]);
  });

  it("follows the text matrix, TJ kerning and nested transforms to place glyphs", async () => {
    // Text positioned by Tm and TJ inside a scaled CTM; the box covers only the second word.
    const pdf = buildDoc({
      pages: [
        {
          content:
            "q 2 0 0 2 0 0 cm BT /F1 10 Tf 1 0 0 1 36 350 Tm [(Open) -2000 (Hidden)] TJ ET Q\n" +
            rectOp(150, 695, 200, 30),
        },
      ],
    }).bytes;
    // "Open" is 24.46 text units wide (Helvetica widths 778+556+556+556), TJ -2000
    // moves 20 more, so "Hidden" starts at x = (36 + 44.46) * 2 = 160.9 in device space;
    // y spans the fixed em box, 350 * 2 + [-0.2, 0.8] * 20.
    const r = await checkPdf(pdf, "x.pdf", only);
    expect(r.findings.map((f) => [f.text, f.bbox])).toEqual([["Hidden", [160.9, 696, 224.3, 716]]]);
  });

  it("detects covers made of curves and even-odd paths only where they are filled", async () => {
    const pdf = buildDoc({
      pages: [
        {
          content:
            textOp("inside ring", 72, 700) +
            textOp("in the hole", 300, 700) +
            // Even-odd ring: outer 60..500, inner hole 280..480 around the second line.
            "q 0 0 0 rg 60 680 440 50 re 280 690 200 30 re f* Q\n",
        },
      ],
    }).bytes;
    const r = await checkPdf(pdf, "x.pdf", only);
    expect(r.findings.map((f) => f.text)).toEqual(["inside ring"]);
  });
});
