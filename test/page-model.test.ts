import { describe, expect, it } from "vitest";
import { buildPageModel, type OperatorList } from "../src/page-model.ts";
import { AnnotationMode, closePdf, openPdf } from "../src/pdf.ts";
import { buildDoc, rectOp, textOp } from "./helpers/pdf-writer.ts";
import type { BBox } from "../src/types.ts";

async function model(content: string, extra: Parameters<typeof buildDoc>[0] = { pages: [] }) {
  const bytes = buildDoc({ ...extra, pages: [{ ...(extra.pages[0] ?? {}), content }] }).bytes;
  const doc = await openPdf(bytes);
  const page = await doc.getPage(1);
  const ops = (await page.getOperatorList({ annotationMode: AnnotationMode.ENABLE })) as OperatorList;
  const m = buildPageModel(1, page.view as BBox, ops, () => null);
  await closePdf(doc);
  return m;
}

describe("page model", () => {
  it("records glyphs and fills in paint order with colours", async () => {
    const m = await model(textOp("Hi", 72, 700) + rectOp(0, 0, 10, 10, [1, 0, 0]));
    expect(m.glyphs.map((g) => [g.text, g.order, g.color])).toEqual([
      ["H", 0, "#000000"],
      ["i", 1, "#000000"],
    ]);
    expect(m.paints.map((p) => [p.kind, p.order, p.color, p.opaque, p.region.bbox])).toEqual([
      ["fill", 2, "#ff0000", true, [0, 0, 10, 10]],
    ]);
  });

  it("restores the graphics state on Q, including render mode and fill colour", async () => {
    const m = await model(`q 1 0 0 rg ${textOp("a", 72, 700, 12, "3 Tr")}Q ${textOp("b", 72, 680)}`);
    expect(m.glyphs.map((g) => [g.text, g.renderMode, g.color])).toEqual([
      ["a", 3, "#ff0000"],
      ["b", 0, "#000000"],
    ]);
  });

  it("marks fills with constant alpha below 1 as not opaque", async () => {
    const m = await model("q /GS1 gs 0 0 0 rg 0 0 10 10 re f Q\n", {
      pages: [{ content: "", resources: "/ExtGState << /GS1 << /ca 0.3 >> >>" }],
    });
    expect(m.paints.map((p) => p.opaque)).toEqual([false]);
  });

  it("places image XObjects as the unit square under the CTM", async () => {
    const m = await model("q 50 0 0 20 10 30 cm /Im1 Do Q\n", {
      extraObjects: [
        { body: "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 >>", stream: Uint8Array.of(0) },
      ],
      pages: [{ content: "", resources: "/XObject << /Im1 4 0 R >>" }],
    });
    expect(m.paints.map((p) => [p.kind, p.opaque, p.region.bbox, p.imageSize])).toEqual([["image", false, [10, 30, 60, 50], [1, 1]]]);
  });

  it("applies form XObject matrices to their content", async () => {
    const m = await model("q 1 0 0 1 100 100 cm /Fm1 Do Q\n", {
      extraObjects: [{ body: "<< /Type /XObject /Subtype /Form /BBox [0 0 50 50] /Matrix [2 0 0 2 0 0] >>", stream: "0 0 0 rg 0 0 10 10 re f\n" }],
      pages: [{ content: "", resources: "/XObject << /Fm1 4 0 R >>" }],
    });
    expect(m.paints.map((p) => p.region.bbox)).toEqual([[100, 100, 120, 120]]);
  });
});
