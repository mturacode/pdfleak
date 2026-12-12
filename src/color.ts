/** Helpers for pdf.js "#rrggbb" colours. */
export function parseHex(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return null;
  return [Number.parseInt(m[1]!, 16), Number.parseInt(m[2]!, 16), Number.parseInt(m[3]!, 16)];
}

/** Euclidean RGB distance, 0..441. Null when either colour is unknown. */
export function colorDistance(a: string | null, b: string | null): number | null {
  if (a === null || b === null) return null;
  const pa = parseHex(a);
  const pb = parseHex(b);
  if (!pa || !pb) return null;
  return Math.hypot(pa[0] - pb[0], pa[1] - pb[1], pa[2] - pb[2]);
}

/** Colours closer than this RGB distance count as the same colour; allows for colour-space rounding. */
export const SAME_COLOR_DISTANCE = 24;

/** Relative luminance 0..1, null when unknown. */
export function luminance(hex: string | null): number | null {
  if (hex === null) return null;
  const p = parseHex(hex);
  if (!p) return null;
  return (0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2]) / 255;
}
