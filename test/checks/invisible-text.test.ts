import { describe, expect, it } from "vitest";
import { checkPdf } from "../../src/check.ts";
import { boxedTextPdf, invisibleTextPdf } from "../fixtures.ts";

describe("invisible-text", () => {
  it("reports render mode 3, white-on-page, same-colour and under-image text with exact severities", async () => {
    const r = await checkPdf(invisibleTextPdf(), "inv.pdf", { checks: ["invisible-text"] });
    expect(r.findings).toEqual([
      {
        check: "invisible-text",
        severity: "warn",
        page: 1,
        message: "Invisible text (render mode 3 or 7), often an OCR layer",
        bbox: [72, 697.6, 167.4, 709.6],
        detail: { reason: "render-mode", textColor: "#000000" },
        textLength: 16,
        text: "OCR hidden layer",
      },
      {
        check: "invisible-text",
        severity: "leak",
        page: 1,
        message: "White text on the white page",
        bbox: [72, 657.6, 136, 669.6],
        detail: { reason: "white-on-page", textColor: "#ffffff" },
        textLength: 12,
        text: "white secret",
      },
      {
        check: "invisible-text",
        severity: "leak",
        page: 1,
        message: "Text drawn in the same colour as the box beneath it",
        bbox: [72, 617.6, 126.7, 629.6],
        detail: { reason: "same-color", textColor: "#cc0000" },
        textLength: 10,
        text: "red on red",
      },
      {
        check: "invisible-text",
        severity: "warn",
        page: 1,
        message: "Text hidden under an image",
        bbox: [72, 397.6, 152.7, 409.6],
        detail: { reason: "under-image", textColor: "#000000" },
        textLength: 13,
        text: "scanned words",
      },
    ]);
    expect(r.summary).toEqual({ leak: 2, warn: 2, info: 0 });
  });

  it("does not repeat text already reported by text-under-boxes", async () => {
    const r = await checkPdf(boxedTextPdf(), "boxed.pdf", { checks: ["invisible-text"] });
    expect(r.findings).toEqual([]);
  });
});
