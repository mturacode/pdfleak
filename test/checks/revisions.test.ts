import { describe, expect, it } from "vitest";
import { checkPdf } from "../../src/check.ts";
import { earlierRevisions } from "../../src/checks/revisions.ts";
import { revisionsPdf } from "../fixtures.ts";
import { appendIncrement, buildDoc, textOp } from "../helpers/pdf-writer.ts";

const latin1 = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe("revisions", () => {
  it("reports text that an incremental update removed from a page", async () => {
    const bytes = revisionsPdf();
    const r = await checkPdf(bytes, "rev.pdf", { checks: ["revisions"] });
    const cut = earlierRevisions(bytes)[0]!;
    expect(r.revisions).toBe(2);
    expect(r.findings).toEqual([
      {
        check: "revisions",
        severity: "info",
        message: "File has 1 earlier revision (incremental updates)",
        detail: { earlierRevisions: 1 },
      },
      {
        check: "revisions",
        severity: "leak",
        page: 1,
        message: "Text removed after revision 1 is still in the file",
        detail: { revision: 1, revisionBytes: cut },
        textLength: 26,
        text: "Secret merger with Initech",
      },
    ]);
  });

  it("reports pages that exist only in an earlier revision", async () => {
    const doc = buildDoc({ pages: [{ content: textOp("Keep", 72, 700) }, { content: textOp("Dropped page", 72, 700) }] });
    // Increment: page tree now lists only the first page (object 4).
    const next = appendIncrement(
      doc.bytes,
      new Map([[2, { body: "<< /Type /Pages /Kids [4 0 R] /Count 1 >>" }]]),
      { root: 1, size: doc.size },
    );
    const r = await checkPdf(next, "x.pdf", { checks: ["revisions"] });
    expect(r.findings.map((f) => [f.severity, f.page, f.message, f.text])).toEqual([
      ["info", undefined, "File has 1 earlier revision (incremental updates)", undefined],
      ["leak", 2, "Page exists only in earlier revision 1; its text is still in the file", "Dropped page"],
    ]);
  });

  it("gives only an info finding when an update removed no text", async () => {
    const doc = buildDoc({ pages: [{ content: textOp("Same", 72, 700) }] });
    const next = appendIncrement(doc.bytes, new Map([[doc.info ?? doc.size, { body: "<< /Producer (x) >>" }]]), {
      root: 1,
      size: doc.size + 1,
    });
    const r = await checkPdf(next, "x.pdf", { checks: ["revisions"] });
    expect(r.findings.map((f) => f.severity)).toEqual(["info"]);
    expect(r.revisions).toBe(2);
  });

  it("finds no earlier revision in a single-revision file", () => {
    expect(earlierRevisions(buildDoc({ pages: [{ content: "" }] }).bytes)).toEqual([]);
  });

  it("skips a linearized first-page section whose xref points forward", () => {
    // Shape of a linearized file: first %%EOF has startxref 0 (or /Prev beyond it).
    const head = "%PDF-1.7\n1 0 obj\n<< /Linearized 1 >>\nendobj\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 2 /Prev 9999 >>\nstartxref\n0\n%%EOF\n";
    const tail = "2 0 obj\n<< >>\nendobj\nxref\n0 1\n0000000000 65535 f \ntrailer\n<< /Size 3 >>\nstartxref\n" + head.length + "\n%%EOF\n";
    expect(earlierRevisions(latin1(head + tail))).toEqual([]);
    const forwardPrev = head.replace("startxref\n0", "startxref\n44");
    expect(earlierRevisions(latin1(forwardPrev + tail))).toEqual([]);
  });
});
