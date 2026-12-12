export type Severity = "leak" | "warn" | "info";

export type CheckId =
  | "text-under-boxes"
  | "revisions"
  | "metadata"
  | "annotations"
  | "attachments"
  | "invisible-text"
  | "images-under-boxes";

export const ALL_CHECKS: readonly CheckId[] = [
  "text-under-boxes",
  "revisions",
  "metadata",
  "annotations",
  "attachments",
  "invisible-text",
  "images-under-boxes",
];

/** Axis-aligned box in PDF user space: [x0, y0, x1, y1], y up. */
export type BBox = [number, number, number, number];

export interface Finding {
  check: CheckId;
  severity: Severity;
  /** 1-based page number, when the finding belongs to a page. */
  page?: number;
  message: string;
  /** Recovered text, possibly truncated (see textLength). */
  text?: string;
  /** Length of the full recovered text, before truncation. */
  textLength?: number;
  bbox?: BBox;
  detail?: Record<string, string | number | boolean>;
}

export interface CheckOptions {
  strict: boolean;
  /** Show recovered text in full instead of truncating it. */
  fullText: boolean;
  /** Max characters of recovered text to show when not fullText. */
  maxText: number;
  checks: readonly CheckId[];
}

export interface Report {
  file: string;
  pages: number;
  /** Number of revisions (1 = no incremental updates). */
  revisions: number;
  findings: Finding[];
  summary: Record<Severity, number>;
  /** True when the report should fail CI (exit code 1). */
  failed: boolean;
}

export const DEFAULT_OPTIONS: CheckOptions = {
  strict: false,
  fullText: false,
  maxText: 40,
  checks: ALL_CHECKS,
};
