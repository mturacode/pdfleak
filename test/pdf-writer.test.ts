import { describe, expect, it } from "vitest";
import { appendIncrement, buildDoc, pdfString, textOp } from "./helpers/pdf-writer.ts";
import { closePdf, openPdf, pageTextItems } from "../src/pdf.ts";

const latin1 = (b: Uint8Array) => new TextDecoder("latin1").decode(b);

/** Every "n" entry in every xref section must point at "<num> 0 obj". */
function checkXref(bytes: Uint8Array): number {
  const text = latin1(bytes);
  let checked = 0;
  const sectionRe = /xref\n([\s\S]*?)trailer/g;
  let m: RegExpExecArray | null;
  while ((m = sectionRe.exec(text)) !== null) {
    const lines = m[1]!.trim().split("\n");
    let num = 0;
    for (const line of lines) {
      const parts = line.trim().split(" ");
      if (parts.length === 2) {
        num = Number(parts[0]);
        continue;
      }
      if (parts[2] === "n") {
        expect(text.startsWith(`${num} 0 obj`, Number(parts[0]))).toBe(true);
        checked++;
      }
      num++;
    }
  }
  return checked;
}

describe("pdf writer", () => {
  it("writes a correct xref table that pdf.js opens", async () => {
    const doc = buildDoc({ pages: [{ content: textOp("one", 72, 700) }, { content: textOp("two", 72, 700) }] });
    expect(checkXref(doc.bytes)).toBe(7);
    const pdf = await openPdf(doc.bytes);
    expect(pdf.numPages).toBe(2);
    expect(await pageTextItems(pdf, 2)).toEqual(["two"]);
    await closePdf(pdf);
  });

  it("appends an incremental update with /Prev and leaves the old bytes intact", async () => {
    const doc = buildDoc({ pages: [{ content: textOp("old", 72, 700) }] });
    const next = appendIncrement(doc.bytes, new Map([[doc.contentObj[0]!, { body: "<< >>", stream: textOp("new", 72, 700) }]]), {
      root: 1,
      size: doc.size,
    });
    expect(next.subarray(0, doc.bytes.length)).toEqual(doc.bytes);
    expect(latin1(next).match(/%%EOF/g)).toHaveLength(2);
    expect(latin1(next)).toMatch(/\/Prev \d+/);
    expect(checkXref(next)).toBe(6);
    const pdf = await openPdf(next);
    expect(await pageTextItems(pdf, 1)).toEqual(["new"]);
    await closePdf(pdf);
  });

  it("escapes literal strings", () => {
    expect(pdfString("a(b)\\c")).toBe("(a\\(b\\)\\\\c)");
  });
});
