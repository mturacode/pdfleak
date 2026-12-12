import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { main, parseArgs } from "../src/cli.ts";
import { annotationsPdf, boxedTextPdf, cleanPdf, metadataPdf } from "./fixtures.ts";

let dir: string;
const file = (name: string) => join(dir, name);

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "pdfleak-cli-"));
  writeFileSync(file("clean.pdf"), cleanPdf());
  writeFileSync(file("boxed.pdf"), boxedTextPdf());
  writeFileSync(file("meta.pdf"), metadataPdf());
  writeFileSync(file("annots.pdf"), annotationsPdf());
  writeFileSync(file("not.pdf"), "just text");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function run(...argv: string[]) {
  let stdout = "";
  let stderr = "";
  const code = await main(argv, { stdout: (s) => (stdout += s), stderr: (s) => (stderr += s) });
  return { code, stdout, stderr };
}

describe("cli", () => {
  it("exits 0 on a clean file", async () => {
    const r = await run("check", file("clean.pdf"));
    expect(r.code).toBe(0);
    expect(r.stdout).toBe(`${file("clean.pdf")}: 1 page, 1 revision\n  0 leak, 0 warn, 0 info: PASS\n`);
  });

  it("exits 1 and prints one line per finding on a leaky file", async () => {
    const r = await run("check", file("boxed.pdf"));
    expect(r.code).toBe(1);
    expect(r.stdout.split("\n")).toEqual([
      `${file("boxed.pdf")}: 3 pages, 1 revision`,
      '  LEAK  p1    text-under-boxes    Text hidden under an opaque box is still in the file: "SSN 123-45-6789" [72 697.6 168 709.6]',
      '  LEAK  p2    text-under-boxes    Text hidden under an opaque box is still in the file: "Client: Acme Corp" [72 697.6 169.4 709.6]',
      '  LEAK  p3    text-under-boxes    Text hidden under a Square annotation is still in the file: "Case 2024-117" [72 697.6 154 709.6]',
      "  3 leak, 0 warn, 0 info: FAIL",
      "",
    ]);
  });

  it("passes metadata-only files unless --strict", async () => {
    expect((await run("check", file("meta.pdf"))).code).toBe(0);
    expect((await run("check", file("meta.pdf"), "--strict")).code).toBe(1);
  });

  it("prints a JSON report for several files and fails if any fails", async () => {
    const r = await run("check", file("clean.pdf"), file("annots.pdf"), "--json", "--max-text", "7");
    expect(r.code).toBe(1);
    const json = JSON.parse(r.stdout) as { pdfleak: string; failed: boolean; reports: Array<{ file: string; failed: boolean; findings: Array<{ text?: string }> }> };
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(json.pdfleak).toBe(pkg.version);
    expect(json.failed).toBe(true);
    expect(json.reports.map((x) => [x.file, x.failed])).toEqual([
      [file("clean.pdf"), false],
      [file("annots.pdf"), true],
    ]);
    expect(json.reports[1]!.findings[0]!.text).toBe("Account...");
  });

  it("limits checks with --only and --skip", async () => {
    expect((await run("check", file("boxed.pdf"), "--only", "metadata,attachments")).code).toBe(0);
    expect((await run("check", file("boxed.pdf"), "--skip", "text-under-boxes")).code).toBe(0);
  });

  it("exits 2 on usage errors, unreadable files and non-PDF input", async () => {
    for (const argv of [[], ["scan", "x.pdf"], ["check"], ["check", "a.pdf", "--bogus"], ["check", "a.pdf", "--only", "nope"], ["check", "a.pdf", "--max-text", "0"]]) {
      const r = await run(...argv);
      expect(r.code, argv.join(" ")).toBe(2);
      expect(r.stderr).toMatch(/^pdfleak: /);
    }
    const missing = await run("check", file("missing.pdf"));
    expect([missing.code, missing.stderr]).toEqual([2, `pdfleak: ${file("missing.pdf")}: cannot read: ENOENT\n`]);
    const notPdf = await run("check", file("not.pdf"));
    expect([notPdf.code, notPdf.stderr]).toEqual([2, `pdfleak: ${file("not.pdf")}: not a PDF file (no %PDF- header)\n`]);
  });

  it("still checks the other files when one cannot be read, then exits 2", async () => {
    const r = await run("check", file("missing.pdf"), file("boxed.pdf"), file("clean.pdf"));
    expect(r.code).toBe(2);
    expect(r.stderr).toBe(`pdfleak: ${file("missing.pdf")}: cannot read: ENOENT\n`);
    expect(r.stdout).toContain("3 leak, 0 warn, 0 info: FAIL");
    expect(r.stdout).toContain("0 leak, 0 warn, 0 info: PASS");
    const json = JSON.parse((await run("check", file("not.pdf"), file("clean.pdf"), "--json")).stdout) as { reports: unknown[]; errors: unknown[] };
    expect(json.reports).toHaveLength(1);
    expect(json.errors).toEqual([{ file: file("not.pdf"), message: "not a PDF file (no %PDF- header)" }]);
  });

  it("prints help and version with exit 0", async () => {
    const help = await run("--help");
    expect(help.code).toBe(0);
    expect(help.stdout).toContain("Usage: pdfleak check <file.pdf>...");
    const v = await run("--version");
    expect(v).toEqual({ code: 0, stdout: "0.1.0\n", stderr: "" });
  });

  it("parses options into check options", () => {
    expect(parseArgs(["check", "a.pdf", "--strict", "--full-text", "--only", "revisions"]).opts).toEqual({
      strict: true,
      fullText: true,
      maxText: 40,
      checks: ["revisions"],
    });
  });

  // The bin entry point is TypeScript; run it directly when this Node can strip types.
  const canStrip = Boolean((process.features as { typescript?: unknown }).typescript);
  it.skipIf(!canStrip)("bin sets the process exit code", () => {
    const bin = new URL("../src/bin.ts", import.meta.url).pathname;
    const leaky = spawnSync(process.execPath, [bin, "check", file("boxed.pdf")], { encoding: "utf8" });
    expect(leaky.status).toBe(1);
    expect(leaky.stdout).toContain("3 leak, 0 warn, 0 info: FAIL");
    const clean = spawnSync(process.execPath, [bin, "check", file("clean.pdf")], { encoding: "utf8" });
    expect(clean.status).toBe(0);
  });
});
