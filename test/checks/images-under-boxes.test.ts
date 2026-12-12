import { describe, expect, it } from "vitest";
import { checkPdf } from "../../src/check.ts";
import { imagesPdf } from "../fixtures.ts";

describe("images-under-boxes", () => {
  it("reports a black box over an image as a leak and a coloured box as a warning, with coverage", async () => {
    const r = await checkPdf(imagesPdf(), "img.pdf", { checks: ["images-under-boxes"] });
    expect(r.findings).toEqual([
      {
        check: "images-under-boxes",
        severity: "leak",
        page: 1,
        message: "Image partly covered by an opaque box; its pixels are still in the file",
        bbox: [100, 400, 200, 600],
        detail: {
          image: "img_p0_1",
          imagePixels: "2x2",
          imageBBox: "100 400 300 600",
          coveredPercent: 50,
          coverColor: "#000000",
        },
      },
      {
        check: "images-under-boxes",
        severity: "warn",
        page: 1,
        message: "Image partly covered by an opaque box; its pixels are still in the file",
        bbox: [100, 100, 200, 125],
        detail: {
          image: "img_p0_1",
          imagePixels: "2x2",
          imageBBox: "100 100 200 200",
          coveredPercent: 25,
          coverColor: "#1a4ce6",
        },
      },
    ]);
  });
});
