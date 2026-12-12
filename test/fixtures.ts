/**
 * Fixture PDFs, generated in code. One builder per leak type plus a clean one.
 * Nothing binary is checked in.
 */
import { appendIncrement, buildDoc, pdfString, rectOp, textOp } from "./helpers/pdf-writer.ts";

/** Visible text only, no metadata, no annotations. Must produce zero findings. */
export function cleanPdf(): Uint8Array {
  return buildDoc({
    pages: [{ content: textOp("Quarterly report", 72, 720) + textOp("Nothing hidden here.", 72, 700) + rectOp(72, 600, 100, 20, [0.2, 0.4, 0.8]) }],
  }).bytes;
}

/** Black box drawn over text: the classic failed redaction. */
export function boxedTextPdf(): Uint8Array {
  return buildDoc({
    // Object 4: appearance stream of a Square annotation used as a fake redaction box.
    extraObjects: [{ body: "<< /Type /XObject /Subtype /Form /BBox [0 0 100 20] >>", stream: "0 0 0 rg 0 0 100 20 re f\n" }],
    pages: [
      { content: textOp("Visible heading", 72, 740) + textOp("SSN 123-45-6789", 72, 700) + rectOp(70, 695, 120, 16) },
      // Page 2: white box over text (also a leak), and a path-shaped cover (triangle) that misses the text.
      {
        content:
          textOp("Client: Acme Corp", 72, 700) +
          rectOp(70, 695, 120, 16, [1, 1, 1]) +
          textOp("Not covered", 300, 700) +
          "q 0 0 0 rg 300 600 m 400 600 l 350 650 l h f Q\n",
      },
      // Page 3: an annotation appearance (not a /Redact) drawn over the text.
      {
        content: textOp("Case 2024-117", 72, 700),
        annots: ["<< /Type /Annot /Subtype /Square /Rect [70 695 170 715] /AP << /N 4 0 R >> /P PAGE >>"],
      },
    ],
  }).bytes;
}

/** An incremental update replaces the page content; the old text remains in the file. */
export function revisionsPdf(): Uint8Array {
  const doc = buildDoc({ pages: [{ content: textOp("Secret merger with Initech", 72, 700) }] });
  const objects = new Map([[doc.contentObj[0]!, { body: "<< >>", stream: textOp("Public statement", 72, 700) }]]);
  return appendIncrement(doc.bytes, objects, { root: doc.root, size: doc.size });
}

const XMP = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:creator><rdf:Seq><rdf:li>Jane Doe</rdf:li></rdf:Seq></dc:creator>
</rdf:Description></rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;

/** Info dictionary entries (standard and custom) and an XMP packet. */
export function metadataPdf(): Uint8Array {
  return buildDoc({
    catalogExtra: "/Metadata 4 0 R",
    extraObjects: [{ body: "<< /Type /Metadata /Subtype /XML >>", stream: XMP }],
    pages: [{ content: textOp("Body", 72, 700) }],
    info: `<< /Author ${pdfString("Jane Doe")} /Title ${pdfString("Draft v3 internal")} /Producer ${pdfString("WriterApp 1.0")} /ReviewedBy ${pdfString("Legal")} >>`,
  }).bytes;
}

/** Unapplied Redact annotation, a comment, and a hidden form field with a value. */
export function annotationsPdf(): Uint8Array {
  return buildDoc({
    pages: [
      {
        content: textOp("Account 998877", 72, 700) + textOp("Public line", 72, 500),
        annots: [
          "<< /Type /Annot /Subtype /Redact /Rect [70 695 190 712] /P PAGE >>",
          `<< /Type /Annot /Subtype /Text /Rect [300 700 320 720] /Contents ${pdfString("Remove the account number before sending")} /T ${pdfString("J. Smith")} /P PAGE >>`,
          `<< /Type /Annot /Subtype /Widget /FT /Tx /T ${pdfString("ssn")} /V ${pdfString("987-65-4321")} /F 2 /Rect [72 300 200 320] /P PAGE >>`,
        ],
      },
    ],
  }).bytes;
}

/** An embedded file in the EmbeddedFiles name tree and a FileAttachment annotation. */
export function attachmentsPdf(): Uint8Array {
  const payload = "name,salary\nalice,100\n";
  // extraObjects are numbered 4, 5, 6, 7 in order.
  return buildDoc({
    catalogExtra: `/Names << /EmbeddedFiles << /Names [${pdfString("salaries.csv")} 5 0 R] >> >>`,
    extraObjects: [
      { body: "<< /Type /EmbeddedFile >>", stream: payload },
      { body: `<< /Type /Filespec /F ${pdfString("salaries.csv")} /UF ${pdfString("salaries.csv")} /EF << /F 4 0 R >> >>` },
      { body: "<< /Type /EmbeddedFile >>", stream: "draft notes" },
      { body: `<< /Type /Filespec /F ${pdfString("notes.txt")} /EF << /F 6 0 R >> >>` },
    ],
    pages: [
      {
        content: textOp("See attachment", 72, 700),
        annots: ["<< /Type /Annot /Subtype /FileAttachment /Rect [72 600 92 620] /FS 7 0 R /P PAGE >>"],
      },
    ],
  }).bytes;
}

/** Invisible text: render mode 3, white on white, same colour as the box beneath, and under an image. */
export function invisibleTextPdf(): Uint8Array {
  // extraObjects[0] is object 4: a 1x1 grey image.
  return buildDoc({
    extraObjects: [
      {
        body: "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 >>",
        stream: Uint8Array.of(128),
      },
    ],
    pages: [
      {
        resources: "/XObject << /Im1 4 0 R >>",
        content:
          textOp("Visible title", 72, 740) +
          // Tr and rg are graphics state and outlive ET, so each is wrapped in q/Q.
          `q ${textOp("OCR hidden layer", 72, 700, 12, "3 Tr")}Q\n` +
          `q ${textOp("white secret", 72, 660, 12, "1 1 1 rg")}Q\n` +
          rectOp(70, 615, 200, 20, [0.8, 0, 0]) +
          `q ${textOp("red on red", 72, 620, 12, "0.8 0 0 rg")}Q\n` +
          textOp("scanned words", 72, 400) +
          "q 200 0 0 40 70 390 cm /Im1 Do Q\n",
      },
    ],
  }).bytes;
}

/** An image with a black box over part of it, and one with a blue box (layout, warn). */
export function imagesPdf(): Uint8Array {
  return buildDoc({
    extraObjects: [
      {
        body: "<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8 >>",
        stream: Uint8Array.of(255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255),
      },
    ],
    pages: [
      {
        resources: "/XObject << /Im1 4 0 R >>",
        content:
          "q 200 0 0 200 100 400 cm /Im1 Do Q\n" +
          rectOp(100, 400, 100, 200) +
          "q 100 0 0 100 100 100 cm /Im1 Do Q\n" +
          rectOp(100, 100, 100, 25, [0.1, 0.3, 0.9]),
      },
    ],
  }).bytes;
}

/** Many pages, each with a covered line, for the timing benchmark. */
export function manyPagesPdf(pages: number): Uint8Array {
  const specs = [];
  for (let i = 0; i < pages; i++) {
    let content = "";
    for (let line = 0; line < 40; line++) content += textOp(`Page ${i + 1} line ${line + 1} lorem ipsum dolor sit amet`, 72, 760 - line * 17, 10);
    content += rectOp(70, 757, 150, 12);
    specs.push({ content });
  }
  return buildDoc({ pages: specs }).bytes;
}
