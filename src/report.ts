import type { Finding, Report } from "./types.ts";

const LABEL = { leak: "LEAK", warn: "WARN", info: "INFO" } as const;

function line(f: Finding): string {
  const where = f.page !== undefined ? `p${f.page}` : "doc";
  let s = `${LABEL[f.severity].padEnd(4)}  ${where.padEnd(4)}  ${f.check.padEnd(18)}  ${f.message}`;
  if (f.text !== undefined) s += `: "${f.text}"`;
  if (f.bbox) s += ` [${f.bbox.join(" ")}]`;
  return s;
}

/** Human-readable report for one file. */
export function formatReport(r: Report): string {
  const out: string[] = [];
  out.push(`${r.file}: ${r.pages} page${r.pages === 1 ? "" : "s"}, ${r.revisions} revision${r.revisions === 1 ? "" : "s"}`);
  for (const f of r.findings) out.push(`  ${line(f)}`);
  const verdict = r.failed ? "FAIL" : "PASS";
  out.push(`  ${r.summary.leak} leak, ${r.summary.warn} warn, ${r.summary.info} info: ${verdict}`);
  return out.join("\n");
}
