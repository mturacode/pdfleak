/**
 * Replays a pdf.js operator list without rendering, tracking the CTM, fill
 * colour, alpha, blend mode and text state, and records every painted glyph
 * and every filled area in paint order. Checks then reason about what was
 * painted on top of what.
 *
 * The argument shapes follow pdfjs-dist 6.5.438's CanvasGraphics
 * (legacy/build/pdf.mjs): constructPath is [paintOp, [drawOps], minMax],
 * setFillRGBColor is ["#rrggbb"], showText is [Array<glyph | number>].
 */
import { OPS } from "./pdf.ts";
import {
  IDENTITY,
  apply,
  multiply,
  regionFromDrawOps,
  regionFromQuad,
  regionContains,
  type Matrix,
  type Point,
  type Region,
} from "./geometry.ts";
import type { BBox } from "./types.ts";

export interface Glyph {
  text: string;
  /** Paint order index, shared with Paint.order. */
  order: number;
  region: Region;
  bbox: BBox;
  center: Point;
  /** PDF text render mode, 0..7. */
  renderMode: number;
  /** "#rrggbb" of the colour the glyph is painted in, null for patterns or unknown. */
  color: string | null;
  alpha: number;
  whitespace: boolean;
  /** pdf.js annotation id ("12R") when painted inside an annotation appearance. */
  annotId: string | null;
}

export type PaintKind = "fill" | "image" | "image-mask";

export interface Paint {
  kind: PaintKind;
  order: number;
  region: Region;
  /** Fill colour for fills and stencil masks; null for images and patterns. */
  color: string | null;
  /** True when this paint fully hides what is beneath it inside its region. */
  opaque: boolean;
  annotId: string | null;
  /** Image object id and pixel size, for image paints. */
  imageId?: string;
  imageSize?: [number, number];
}

export interface PageModel {
  pageNumber: number;
  /** Page view box [x0, y0, x1, y1] in user space. */
  view: BBox;
  glyphs: Glyph[];
  paints: Paint[];
}

interface FontInfo {
  fontMatrix: number[];
  vertical: boolean;
}

interface State {
  ctm: Matrix;
  fill: string | null;
  stroke: string | null;
  fillTransparent: boolean;
  strokeTransparent: boolean;
  fillAlpha: number;
  strokeAlpha: number;
  normalBlend: boolean;
  softMask: boolean;
  font: FontInfo;
  fontSize: number;
  fontDirection: number;
  charSpacing: number;
  wordSpacing: number;
  hScale: number;
  leading: number;
  rise: number;
  renderMode: number;
  textMatrix: Matrix;
  x: number;
  y: number;
  lineX: number;
  lineY: number;
  annotId: string | null;
}

const DEFAULT_FONT: FontInfo = { fontMatrix: [0.001, 0, 0, 0.001, 0, 0], vertical: false };
/** Glyph box in em units. pdf.js does not expose font ascent/descent, so a fixed box is used. */
const ASCENT = 0.8;
const DESCENT = -0.2;

function initialState(): State {
  return {
    ctm: IDENTITY,
    fill: "#000000",
    stroke: "#000000",
    fillTransparent: false,
    strokeTransparent: false,
    fillAlpha: 1,
    strokeAlpha: 1,
    normalBlend: true,
    softMask: false,
    font: DEFAULT_FONT,
    fontSize: 0,
    fontDirection: 1,
    charSpacing: 0,
    wordSpacing: 0,
    hScale: 1,
    leading: 0,
    rise: 0,
    renderMode: 0,
    textMatrix: IDENTITY,
    x: 0,
    y: 0,
    lineX: 0,
    lineY: 0,
    annotId: null,
  };
}

const FILL_OPS = new Set<number>([
  OPS.fill,
  OPS.eoFill,
  OPS.fillStroke,
  OPS.eoFillStroke,
  OPS.closeFillStroke,
  OPS.closeEOFillStroke,
]);
const EO_OPS = new Set<number>([OPS.eoFill, OPS.eoFillStroke, OPS.closeEOFillStroke]);

interface RawGlyph {
  unicode?: string;
  width?: number;
  isSpace?: boolean;
}

export interface OperatorList {
  fnArray: number[];
  argsArray: unknown[];
}

export type FontLookup = (name: string) => FontInfo | null;

/** Build a page model from a pdf.js operator list. */
export function buildPageModel(
  pageNumber: number,
  view: BBox,
  opList: OperatorList,
  lookupFont: FontLookup,
): PageModel {
  const glyphs: Glyph[] = [];
  const paints: Paint[] = [];
  const stack: State[] = [];
  let s = initialState();
  let order = 0;

  const fillOpaque = (): boolean =>
    !s.fillTransparent && s.fillAlpha >= 1 && s.normalBlend && !s.softMask;

  const pushImage = (kind: PaintKind, m: Matrix, id?: string, size?: [number, number]): void => {
    const opaque = kind === "image-mask" ? fillOpaque() : false;
    const paint: Paint = {
      kind,
      order: order++,
      region: regionFromQuad(m, 0, 0, 1, 1),
      color: kind === "image" ? null : s.fill,
      opaque,
      annotId: s.annotId,
    };
    if (id !== undefined) paint.imageId = id;
    if (size) paint.imageSize = size;
    paints.push(paint);
  };

  const showText = (items: Array<RawGlyph | number>): void => {
    const font = s.font;
    const fontSize = s.fontSize;
    if (fontSize === 0) return;
    const hs = s.hScale * s.fontDirection;
    const widthScale = fontSize * (font.fontMatrix[0] ?? 0.001);
    // Text space to user space for this run.
    const tm = multiply(s.textMatrix, s.ctm);
    const baseX = s.x;
    const baseY = s.y + s.rise;
    let x = 0;
    for (const item of items) {
      if (typeof item === "number") {
        x += (-item * fontSize) / 1000;
        continue;
      }
      const width = (item.width ?? 0) * widthScale;
      const spacing = (item.isSpace ? s.wordSpacing : 0) + s.charSpacing;
      const text = item.unicode ?? "";
      const u0 = baseX + x * hs;
      const u1 = baseX + (x + width) * hs;
      const v0 = baseY + DESCENT * fontSize;
      const v1 = baseY + ASCENT * fontSize;
      const region = regionFromQuad(tm, Math.min(u0, u1), v0, Math.max(u0, u1), v1);
      // Modes 1 and 5 stroke only; every other mode, the invisible ones included, is described by the fill.
      const usesFill = s.renderMode !== 1 && s.renderMode !== 5;
      glyphs.push({
        text,
        order: order++,
        region,
        bbox: region.bbox,
        center: apply(tm, (u0 + u1) / 2, (v0 + v1) / 2),
        renderMode: s.renderMode,
        color: usesFill ? (s.fillTransparent ? null : s.fill) : s.strokeTransparent ? null : s.stroke,
        alpha: usesFill ? s.fillAlpha : s.strokeAlpha,
        whitespace: text.trim() === "",
        annotId: s.annotId,
      });
      x += width + spacing * s.fontDirection;
    }
    s.x += x * hs;
  };

  const { fnArray, argsArray } = opList;
  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = (argsArray[i] ?? []) as unknown[];
    switch (fn) {
      case OPS.save:
        stack.push({ ...s });
        break;
      case OPS.restore:
        s = stack.pop() ?? s;
        break;
      case OPS.transform:
        s.ctm = multiply(args as Matrix, s.ctm);
        break;
      case OPS.setGState:
        for (const [key, value] of args[0] as Array<[string, unknown]>) {
          if (key === "ca") s.fillAlpha = Number(value);
          else if (key === "CA") s.strokeAlpha = Number(value);
          else if (key === "BM") s.normalBlend = value === "source-over";
          else if (key === "SMask") s.softMask = Boolean(value);
        }
        break;
      case OPS.setFillRGBColor:
        s.fill = String(args[0]);
        s.fillTransparent = false;
        break;
      case OPS.setStrokeRGBColor:
        s.stroke = String(args[0]);
        s.strokeTransparent = false;
        break;
      case OPS.setFillTransparent:
        s.fillTransparent = true;
        break;
      case OPS.setStrokeTransparent:
        s.strokeTransparent = true;
        break;
      case OPS.setFillColorN:
        s.fill = null; // pattern: colour unknown, still painted
        s.fillTransparent = false;
        break;
      case OPS.setStrokeColorN:
        s.stroke = null;
        s.strokeTransparent = false;
        break;
      case OPS.constructPath: {
        const paintOp = args[0] as number;
        if (!FILL_OPS.has(paintOp)) break;
        const data = (args[1] as ArrayLike<number>[] | undefined)?.[0];
        if (!data) break;
        paints.push({
          kind: "fill",
          order: order++,
          region: regionFromDrawOps(data, s.ctm, EO_OPS.has(paintOp)),
          color: s.fill,
          opaque: fillOpaque(),
          annotId: s.annotId,
        });
        break;
      }
      case OPS.beginText:
        s.textMatrix = IDENTITY;
        s.x = s.lineX = 0;
        s.y = s.lineY = 0;
        break;
      case OPS.setFont: {
        const size = Number(args[1]);
        s.font = lookupFont(String(args[0])) ?? DEFAULT_FONT;
        s.fontDirection = size < 0 ? -1 : 1;
        s.fontSize = Math.abs(size);
        break;
      }
      case OPS.setCharSpacing:
        s.charSpacing = Number(args[0]);
        break;
      case OPS.setWordSpacing:
        s.wordSpacing = Number(args[0]);
        break;
      case OPS.setHScale:
        s.hScale = Number(args[0]) / 100;
        break;
      case OPS.setLeading:
        s.leading = -Number(args[0]);
        break;
      case OPS.setLeadingMoveText:
        s.leading = Number(args[1]);
        s.x = s.lineX += Number(args[0]);
        s.y = s.lineY += Number(args[1]);
        break;
      case OPS.moveText:
        s.x = s.lineX += Number(args[0]);
        s.y = s.lineY += Number(args[1]);
        break;
      case OPS.setTextMatrix:
        // pdf.js passes the matrix as one Float32Array argument.
        s.textMatrix = Array.from((typeof args[0] === "object" && args[0] !== null ? args[0] : args) as ArrayLike<number>) as Matrix;
        s.x = s.lineX = 0;
        s.y = s.lineY = 0;
        break;
      case OPS.nextLine:
        s.x = s.lineX;
        s.y = s.lineY += s.leading;
        break;
      case OPS.setTextRise:
        s.rise = Number(args[0]);
        break;
      case OPS.setTextRenderingMode:
        s.renderMode = Number(args[0]);
        break;
      case OPS.showText:
      case OPS.showSpacedText:
        showText(args[0] as Array<RawGlyph | number>);
        break;
      case OPS.paintFormXObjectBegin: {
        stack.push({ ...s });
        const m = args[0] as Matrix | null;
        if (m) s.ctm = multiply(m, s.ctm);
        break;
      }
      case OPS.paintFormXObjectEnd:
        s = stack.pop() ?? s;
        break;
      case OPS.beginGroup: {
        stack.push({ ...s });
        const group = args[0] as { smask?: unknown; hasSoftMask?: boolean } | undefined;
        if (group?.smask || group?.hasSoftMask) s.softMask = true;
        break;
      }
      case OPS.endGroup:
        s = stack.pop() ?? s;
        break;
      case OPS.beginAnnotation: {
        stack.push({ ...s });
        const [id, , transform, matrix] = args as [string, unknown, Matrix, Matrix];
        const base = initialState();
        base.annotId = String(id);
        base.ctm = multiply(matrix, transform);
        s = base;
        break;
      }
      case OPS.endAnnotation:
        s = stack.pop() ?? s;
        break;
      case OPS.paintImageXObject: {
        const [id, w, h] = args as [string, number, number];
        pushImage("image", s.ctm, String(id), [Number(w), Number(h)]);
        break;
      }
      case OPS.paintInlineImageXObject: {
        const img = args[0] as { width?: number; height?: number } | undefined;
        pushImage("image", s.ctm, "inline", [Number(img?.width ?? 0), Number(img?.height ?? 0)]);
        break;
      }
      case OPS.paintImageXObjectRepeat: {
        const [id, sx, sy, positions] = args as [string, number, number, number[]];
        for (let k = 0; k + 1 < positions.length; k += 2) {
          const m = multiply([sx, 0, 0, sy, positions[k]!, positions[k + 1]!], s.ctm);
          pushImage("image", m, String(id));
        }
        break;
      }
      case OPS.paintImageMaskXObject:
      case OPS.paintSolidColorImageMask:
        pushImage(fn === OPS.paintSolidColorImageMask ? "fill" : "image-mask", s.ctm);
        if (fn === OPS.paintSolidColorImageMask) {
          const last = paints[paints.length - 1]!;
          last.opaque = fillOpaque();
          last.color = s.fill;
        }
        break;
      case OPS.paintImageMaskXObjectGroup:
        for (const img of args[0] as Array<{ transform?: Matrix }>) {
          pushImage("image-mask", img.transform ? multiply(img.transform, s.ctm) : s.ctm);
        }
        break;
      case OPS.paintImageMaskXObjectRepeat: {
        const [, a, b, c, d, positions] = args as [unknown, number, number, number, number, number[]];
        for (let k = 0; k + 1 < positions.length; k += 2) {
          pushImage("image-mask", multiply([a, b ?? 0, c ?? 0, d, positions[k]!, positions[k + 1]!], s.ctm));
        }
        break;
      }
      default:
        break;
    }
  }
  return { pageNumber, view, glyphs, paints };
}

/** Painted areas that are opaque and were painted after `order`, containing point p. */
export function coversAfter(model: PageModel, order: number, p: Point, filter?: (paint: Paint) => boolean): Paint[] {
  const out: Paint[] = [];
  for (const paint of model.paints) {
    if (paint.order <= order) continue;
    if (filter && !filter(paint)) continue;
    if (regionContains(paint.region, p)) out.push(paint);
  }
  return out;
}
