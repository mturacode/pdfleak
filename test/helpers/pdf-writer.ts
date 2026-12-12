/**
 * Minimal raw PDF writer for test fixtures. It writes uncompressed objects,
 * computes a classic xref table, and can append incremental updates with
 * their own xref section and a /Prev pointer, exactly like a real editor does.
 *
 * Strings are treated as latin1 so that byte offsets equal string offsets.
 */

export interface PdfObject {
  /** Dictionary or other object body, without "n 0 obj" / "endobj". */
  body: string;
  /** Optional stream data. When present, /Length is added to the dictionary. */
  stream?: string | Uint8Array;
}

const enc = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function serializeObject(num: number, obj: PdfObject): Uint8Array {
  if (obj.stream === undefined) {
    return enc(`${num} 0 obj\n${obj.body}\nendobj\n`);
  }
  const data = typeof obj.stream === "string" ? enc(obj.stream) : obj.stream;
  const body = obj.body.trim();
  if (!body.endsWith(">>")) throw new Error(`stream object ${num} needs a dictionary body`);
  const dict = `${body.slice(0, -2)} /Length ${data.length} >>`;
  return concat([enc(`${num} 0 obj\n${dict}\nstream\n`), data, enc(`\nendstream\nendobj\n`)]);
}

function xrefSection(entries: Array<[number, number]>): string {
  // entries: [objectNumber, byteOffset], sorted. Emits one subsection per run.
  entries.sort((a, b) => a[0] - b[0]);
  let out = "xref\n";
  let i = 0;
  while (i < entries.length) {
    let j = i;
    while (j + 1 < entries.length && entries[j + 1]![0] === entries[j]![0] + 1) j++;
    const start = entries[i]![0];
    out += `${start} ${j - i + 1}\n`;
    for (let k = i; k <= j; k++) {
      out += `${String(entries[k]![1]).padStart(10, "0")} 00000 n \n`;
    }
    i = j + 1;
  }
  return out;
}

export interface TrailerOptions {
  root: number;
  info?: number;
}

/** Build a complete single-revision PDF from numbered objects (1..n). */
export function buildPdf(objects: Map<number, PdfObject>, trailer: TrailerOptions): Uint8Array {
  const parts: Uint8Array[] = [enc("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")];
  let offset = parts[0]!.length;
  const entries: Array<[number, number]> = [];
  const nums = [...objects.keys()].sort((a, b) => a - b);
  for (const n of nums) {
    const bytes = serializeObject(n, objects.get(n)!);
    entries.push([n, offset]);
    parts.push(bytes);
    offset += bytes.length;
  }
  const size = Math.max(...nums) + 1;
  const xrefOffset = offset;
  let xref = "xref\n0 1\n0000000000 65535 f \n";
  xref += xrefSection(entries).slice("xref\n".length);
  const info = trailer.info ? ` /Info ${trailer.info} 0 R` : "";
  xref += `trailer\n<< /Size ${size} /Root ${trailer.root} 0 R${info} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(enc(xref));
  return concat(parts);
}

function lastStartXref(pdf: Uint8Array): number {
  const text = new TextDecoder("latin1").decode(pdf);
  const idx = text.lastIndexOf("startxref");
  if (idx < 0) throw new Error("no startxref in base PDF");
  return Number.parseInt(text.slice(idx + "startxref".length).trim(), 10);
}

/**
 * Append an incremental update: new or replaced objects, a new xref section
 * that lists only those objects, and a trailer with /Prev pointing at the
 * previous xref. The earlier bytes are left untouched.
 */
export function appendIncrement(
  base: Uint8Array,
  objects: Map<number, PdfObject>,
  trailer: TrailerOptions & { size: number },
): Uint8Array {
  const prev = lastStartXref(base);
  const parts: Uint8Array[] = [base];
  let offset = base.length;
  const entries: Array<[number, number]> = [];
  for (const n of [...objects.keys()].sort((a, b) => a - b)) {
    const bytes = serializeObject(n, objects.get(n)!);
    entries.push([n, offset]);
    parts.push(bytes);
    offset += bytes.length;
  }
  const info = trailer.info ? ` /Info ${trailer.info} 0 R` : "";
  const xref =
    xrefSection(entries) +
    `trailer\n<< /Size ${trailer.size} /Root ${trailer.root} 0 R${info} /Prev ${prev} >>\nstartxref\n${offset}\n%%EOF\n`;
  parts.push(enc(xref));
  return concat(parts);
}

/** Escape a string for a PDF literal string "( ... )". */
export function pdfString(s: string): string {
  return `(${s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)")})`;
}

export interface PageSpec {
  /** Content stream operators. */
  content: string;
  /** Extra resource dictionary entries, e.g. "/XObject << /Im1 9 0 R >>". */
  resources?: string;
  /** Raw annotation dictionaries (without "obj"); each becomes its own object. */
  annots?: string[];
  mediaBox?: [number, number, number, number];
}

export interface DocSpec {
  pages: PageSpec[];
  /** Info dictionary body, e.g. "<< /Author (x) >>". */
  info?: string;
  /** Extra catalog entries, e.g. "/Names << ... >>". */
  catalogExtra?: string;
  /** Extra objects appended after the generated ones; numbers are assigned in order. */
  extraObjects?: PdfObject[];
}

export interface BuiltDoc {
  bytes: Uint8Array;
  objects: Map<number, PdfObject>;
  root: number;
  info?: number;
  /** Object number of each page's content stream, by page index. */
  contentObj: number[];
  /** Object numbers of extraObjects, in order. */
  extraObj: number[];
  size: number;
}

/**
 * Build a document: object 1 is the catalog, 2 the page tree, 3 the shared
 * Helvetica font. Pages, contents and annotations follow.
 */
export function buildDoc(spec: DocSpec): BuiltDoc {
  const objects = new Map<number, PdfObject>();
  let next = 4;
  const alloc = (): number => next++;
  const extraObj = (spec.extraObjects ?? []).map(() => 0);
  // Reserve extra object numbers first so callers can reference them from content/resources.
  for (let i = 0; i < extraObj.length; i++) extraObj[i] = alloc();
  const pageNums: number[] = [];
  const contentObj: number[] = [];
  for (const page of spec.pages) {
    const pageNum = alloc();
    const contentNum = alloc();
    const annotNums = (page.annots ?? []).map(() => alloc());
    const mb = page.mediaBox ?? [0, 0, 612, 792];
    const annots = annotNums.length ? ` /Annots [${annotNums.map((n) => `${n} 0 R`).join(" ")}]` : "";
    objects.set(pageNum, {
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [${mb.join(" ")}] /Contents ${contentNum} 0 R /Resources << /Font << /F1 3 0 R >> ${page.resources ?? ""} >>${annots} >>`,
    });
    objects.set(contentNum, { body: "<< >>", stream: page.content });
    (page.annots ?? []).forEach((a, i) => objects.set(annotNums[i]!, { body: a.replace(/\/P\s+PAGE\b/, `/P ${pageNum} 0 R`) }));
    pageNums.push(pageNum);
    contentObj.push(contentNum);
  }
  (spec.extraObjects ?? []).forEach((o, i) => objects.set(extraObj[i]!, o));
  objects.set(1, { body: `<< /Type /Catalog /Pages 2 0 R ${spec.catalogExtra ?? ""} >>` });
  objects.set(2, {
    body: `<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${pageNums.length} >>`,
  });
  objects.set(3, { body: "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>" });
  let info: number | undefined;
  if (spec.info) {
    info = alloc();
    objects.set(info, { body: spec.info });
  }
  const bytes = buildPdf(objects, { root: 1, ...(info ? { info } : {}) });
  return { bytes, objects, root: 1, ...(info ? { info } : {}), contentObj, extraObj, size: next };
}

/** Content stream that shows `text` at (x, y) in Helvetica `size` with the given fill gray/rgb. */
export function textOp(text: string, x: number, y: number, size = 12, extra = ""): string {
  return `BT /F1 ${size} Tf ${extra} ${x} ${y} Td ${pdfString(text)} Tj ET\n`;
}

/** Filled rectangle in the given RGB colour (0..1 components). */
export function rectOp(x: number, y: number, w: number, h: number, rgb: [number, number, number] = [0, 0, 0]): string {
  return `q ${rgb.join(" ")} rg ${x} ${y} ${w} ${h} re f Q\n`;
}
