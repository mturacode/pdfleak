import { describe, expect, it } from "vitest";
import { checkPdf } from "../../src/check.ts";
import { attachmentsPdf } from "../fixtures.ts";

describe("attachments", () => {
  it("reports embedded files and file attachment annotations with names and sizes", async () => {
    const r = await checkPdf(attachmentsPdf(), "att.pdf", { checks: ["attachments"] });
    expect(r.findings).toEqual([
      {
        check: "attachments",
        severity: "warn",
        message: 'Embedded file "salaries.csv"',
        detail: { filename: "salaries.csv", bytes: 22 },
      },
      {
        check: "attachments",
        severity: "warn",
        page: 1,
        message: 'File attachment annotation "notes.txt"',
        bbox: [72, 600, 92, 620],
        detail: { filename: "notes.txt", bytes: 11 },
      },
    ]);
    expect(r.failed).toBe(false);
  });

  it("fails on attachments under --strict", async () => {
    const r = await checkPdf(attachmentsPdf(), "att.pdf", { checks: ["attachments"], strict: true });
    expect(r.failed).toBe(true);
  });
});
