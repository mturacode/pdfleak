import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkPdf } from "../src/check.ts";

// A PDF that a real producer (Ghostscript pdfwrite) wrote, not our raw writer.
const hasGs = spawnSync("gs", ["--version"], { encoding: "utf8" }).status === 0;

function gsPdf(postscript: string): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), "pdfleak-gs-"));
  try {
    writeFileSync(join(dir, "in.ps"), postscript);
    const out = join(dir, "out.pdf");
    const r = spawnSync("gs", ["-q", "-dNOPAUSE", "-dBATCH", "-dSAFER", "-sDEVICE=pdfwrite", `-sOutputFile=${out}`, join(dir, "in.ps")], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`gs failed: ${r.stderr}`);
    return new Uint8Array(readFileSync(out));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!hasGs)("Ghostscript-produced PDFs", () => {
  it("finds text painted over with a black rectangle", async () => {
    const bytes = gsPdf(`%!PS
/Helvetica findfont 12 scalefont setfont
72 700 moveto (SSN 123-45-6789) show
0 setgray 70 695 100 20 rectfill
72 600 moveto (Visible line) show
showpage
`);
    const r = await checkPdf(bytes, "gs.pdf");
    expect(r.findings.filter((f) => f.severity !== "info").map((f) => [f.check, f.severity, f.page, f.text])).toEqual([
      ["text-under-boxes", "leak", 1, "SSN 123-45-6789"],
    ]);
    expect(r.failed).toBe(true);
  });

  it("passes a Ghostscript PDF with no hidden content", async () => {
    const bytes = gsPdf(`%!PS
/Helvetica findfont 12 scalefont setfont
72 700 moveto (Nothing to see) show
0 setgray 72 650 100 20 rectfill
showpage
`);
    const r = await checkPdf(bytes, "gs.pdf");
    expect(r.summary.leak + r.summary.warn).toBe(0);
    expect(r.failed).toBe(false);
  });
});
