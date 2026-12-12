/**
 * Metadata: non-empty Info dictionary entries (including custom keys) and XMP
 * properties. Metadata is not always a leak, so findings are "info", or
 * "warn" under --strict.
 */
import type { PdfDocument } from "../pdf.ts";
import type { CheckOptions, Finding } from "../types.ts";
import { withText } from "../runs.ts";

/** Keys pdf.js adds to the info object that do not come from the Info dictionary. */
const SYNTHETIC = new Set([
  "PDFFormatVersion",
  "Language",
  "EncryptFilterName",
  "IsLinearized",
  "IsAcroFormPresent",
  "IsXFAPresent",
  "IsCollectionPresent",
  "IsSignaturesPresent",
  "Custom",
]);

function stringify(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(stringify).filter(Boolean).join(", ");
  if (typeof v === "object" && "name" in (v as object)) return String((v as { name: unknown }).name);
  return JSON.stringify(v) ?? "";
}

export async function metadata(doc: PdfDocument, opts: CheckOptions): Promise<Finding[]> {
  const out: Finding[] = [];
  const severity = opts.strict ? "warn" : "info";
  const md = await doc.getMetadata();
  const info = (md.info ?? {}) as Record<string, unknown>;
  const entries: Array<[string, unknown]> = Object.entries(info).filter(([k]) => !SYNTHETIC.has(k));
  // pdf.js 6 returns custom Info keys as a Map.
  const custom = info.Custom;
  if (custom instanceof Map) entries.push(...(custom as Map<string, unknown>).entries());
  else if (custom && typeof custom === "object") entries.push(...Object.entries(custom));
  for (const [key, value] of entries) {
    const text = stringify(value).trim();
    if (!text) continue;
    out.push(withText({ check: "metadata", severity, message: `Info /${key}`, detail: { source: "info", key } }, text, opts));
  }
  // pdf.js 6 Metadata has no getAll(); it iterates [key, value] pairs.
  const xmp: Iterable<[string, unknown]> = (md.metadata as Iterable<[string, unknown]> | null) ?? [];
  for (const [key, value] of xmp) {
    const text = stringify(value).trim();
    if (!text) continue;
    out.push(withText({ check: "metadata", severity, message: `XMP ${key}`, detail: { source: "xmp", key } }, text, opts));
  }
  return out;
}
