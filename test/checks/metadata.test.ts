import { describe, expect, it } from "vitest";
import { checkPdf } from "../../src/check.ts";
import { metadataPdf } from "../fixtures.ts";

const expected = (severity: "info" | "warn") => [
  { check: "metadata", severity, message: "Info /Author", detail: { source: "info", key: "Author" }, textLength: 8, text: "Jane Doe" },
  { check: "metadata", severity, message: "Info /Title", detail: { source: "info", key: "Title" }, textLength: 17, text: "Draft v3 internal" },
  { check: "metadata", severity, message: "Info /Producer", detail: { source: "info", key: "Producer" }, textLength: 13, text: "WriterApp 1.0" },
  { check: "metadata", severity, message: "Info /ReviewedBy", detail: { source: "info", key: "ReviewedBy" }, textLength: 5, text: "Legal" },
  { check: "metadata", severity, message: "XMP dc:creator", detail: { source: "xmp", key: "dc:creator" }, textLength: 8, text: "Jane Doe" },
];

describe("metadata", () => {
  it("reports Info entries, custom keys and XMP properties as info", async () => {
    const r = await checkPdf(metadataPdf(), "m.pdf", { checks: ["metadata"] });
    expect(r.findings).toEqual(expected("info"));
    expect(r.failed).toBe(false);
  });

  it("reports them as warnings and fails under --strict", async () => {
    const r = await checkPdf(metadataPdf(), "m.pdf", { checks: ["metadata"], strict: true });
    expect(r.findings).toEqual(expected("warn"));
    expect(r.failed).toBe(true);
  });
});
