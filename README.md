# pdfleak

Find content that survives "redaction" in a PDF.

A black rectangle drawn over text hides it from the eye, not from the file. Select-all, copy, paste, and the text is back. The same goes for an earlier revision kept by an incremental save, a hidden form field, an unapplied redaction annotation, an embedded spreadsheet, white text on a white page, or a scanned image with a box on top. `pdfleak` reads the file the way a curious recipient would and lists every place where something you meant to remove is still there.

```
npx pdfleak check filing.pdf
```

It is a checker, not a redaction tool: it never writes to your PDF. It runs offline, sends nothing anywhere, and has one runtime dependency (`pdfjs-dist`, Apache-2.0).

Who it is for: paralegals and lawyers before filing, journalists and FOIA officers before publishing, and CI pipelines that should refuse to release a document that still leaks.

## Example

```
$ pdfleak check revisions.pdf annotations.pdf
revisions.pdf: 1 page, 2 revisions
  INFO  doc   revisions           File has 1 earlier revision (incremental updates)
  LEAK  p1    revisions           Text removed after revision 1 is still in the file: "Secret merger with Initech"
  1 leak, 0 warn, 1 info: FAIL

annotations.pdf: 1 page, 1 revision
  LEAK  p1    annotations         Redaction annotation was never applied; the text under it is still in the file: "Account 998877" [70 695 190 712]
  WARN  p1    annotations         Text annotation carries text (author: J. Smith): "Remove the account number before sending" [300 698 322 720]
  WARN  p1    annotations         Hidden form field "ssn" has a value: "987-65-4321" [72 300 200 320]
  1 leak, 2 warn, 0 info: FAIL
$ echo $?
1
```

Each line is: severity, page (`doc` for document-level findings), check, message, the recovered text (truncated to 40 characters unless `--full-text`), and the bounding box in PDF points `[x0 y0 x1 y1]`, origin bottom-left.

Severities:

- `LEAK`: content that a reader can recover with ordinary tools. Fails the run.
- `WARN`: content that is probably not meant to be visible, or that needs a human look. Fails the run under `--strict`.
- `INFO`: context such as metadata. Becomes `WARN` for metadata under `--strict`.

## What each check finds

The example lines below are real output from the test fixtures in `test/fixtures.ts`.

### text-under-boxes

Text that is painted first and then covered by an opaque filled shape drawn later: a rectangle, a polygon, a curve, or the appearance of an annotation such as a black Square. The glyph's centre has to fall inside the filled area, so a box beside the text or a thin underline does not count. Transparent fills, stroke-only shapes, even-odd holes, and boxes painted before the text are ignored.

```
  LEAK  p1    text-under-boxes    Text hidden under an opaque box is still in the file: "SSN 123-45-6789" [72 697.6 168 709.6]
  LEAK  p3    text-under-boxes    Text hidden under a Square annotation is still in the file: "Case 2024-117" [72 697.6 154 709.6]
```

### revisions

A PDF saved with incremental updates keeps every earlier version of itself, and each one is still a complete PDF. `pdfleak` cuts the file at every earlier `%%EOF`, opens each revision, and reports text that exists there but not in the final version, including pages that were deleted later.

```
  INFO  doc   revisions           File has 1 earlier revision (incremental updates)
  LEAK  p1    revisions           Text removed after revision 1 is still in the file: "Secret merger with Initech"
```

### metadata

The document Info dictionary (Author, Title, custom keys) and the XMP packet. Names, internal titles, and software versions often say more than the body does.

```
  INFO  doc   metadata            Info /Author: "Jane Doe"
  INFO  doc   metadata            Info /Title: "Draft v3 internal"
  INFO  doc   metadata            XMP dc:creator: "Jane Doe"
```

### annotations

- A `Redact` annotation that was marked but never applied (Acrobat's "Mark for Redaction" without "Apply"). The text under it is reported as a leak.
- Comments and notes (`Contents`, with the author), as warnings.
- Form fields with a value: hidden fields are warnings, visible fields are info.

```
  LEAK  p1    annotations         Redaction annotation was never applied; the text under it is still in the file: "Account 998877" [70 695 190 712]
  WARN  p1    annotations         Text annotation carries text (author: J. Smith): "Remove the account number before sending" [300 698 322 720]
  WARN  p1    annotations         Hidden form field "ssn" has a value: "987-65-4321" [72 300 200 320]
```

### attachments

Files embedded in the document (`EmbeddedFiles`) and file attachment annotations, with their size.

```
  WARN  doc   attachments         Embedded file "salaries.csv"
  WARN  p1    attachments         File attachment annotation "notes.txt" [72 600 92 620]
```

### invisible-text

Text that is in the file but not visible on the page:

- render mode 3 or 7 (invisible), usually an OCR layer: warning;
- fully transparent fill: warning;
- white text on a blank part of the page: leak;
- text in the same colour as the filled shape beneath it: leak;
- text with an image painted over it, the classic "scanned page with OCR text behind": warning, because that is also how every searchable scan is built.

```
  WARN  p1    invisible-text      Invisible text (render mode 3 or 7), often an OCR layer: "OCR hidden layer" [72 697.6 167.4 709.6]
  LEAK  p1    invisible-text      White text on the white page: "white secret" [72 657.6 136 669.6]
  LEAK  p1    invisible-text      Text drawn in the same colour as the box beneath it: "red on red" [72 617.6 126.7 629.6]
  WARN  p1    invisible-text      Text hidden under an image: "scanned words" [72 397.6 152.7 409.6]
```

### images-under-boxes

An image with an opaque shape painted over part of it. The pixels under the box are still in the image stream; anyone can extract the image. Pixels are never decoded: the check works from geometry alone. A black or white box (the usual redaction colours) is a leak, any other colour a warning.

```
  LEAK  p1    images-under-boxes  Image partly covered by an opaque box; its pixels are still in the file [100 400 200 600]
  WARN  p1    images-under-boxes  Image partly covered by an opaque box; its pixels are still in the file [100 100 200 125]
```

## Usage

```
pdfleak check <file.pdf>... [options]

  --json            Print a machine-readable JSON report
  --strict          Fail on warnings too; metadata becomes a warning
  --full-text       Show recovered text in full (default: truncated)
  --max-text <n>    Truncate recovered text to n characters (default 40)
  --only <a,b>      Run only these checks
  --skip <a,b>      Skip these checks
  -h, --help        Show this help
  -v, --version     Show the version
```

Check names: `text-under-boxes`, `revisions`, `metadata`, `annotations`, `attachments`, `invisible-text`, `images-under-boxes`.

### Exit codes

| Code | Meaning |
| ---- | ------- |
| 0 | No leak (and no warning under `--strict`) in any file |
| 1 | At least one file has a leak, or a warning under `--strict` |
| 2 | Usage error, unreadable file, or input that is not a parseable PDF |

With several files every file is checked, even after one fails to open. Any input error makes the exit code 2, because a run that could not inspect every file must not pass; otherwise any failing file makes it 1.

### JSON

`--json` prints one object for all files. `errors` lists files that could not be read or parsed.

```json
{
  "pdfleak": "0.1.0",
  "failed": true,
  "reports": [
    {
      "file": "revisions.pdf",
      "pages": 1,
      "revisions": 2,
      "findings": [
        {
          "check": "revisions",
          "severity": "info",
          "message": "File has 1 earlier revision (incremental updates)",
          "detail": { "earlierRevisions": 1 }
        },
        {
          "check": "revisions",
          "severity": "leak",
          "page": 1,
          "message": "Text removed after revision 1 is still in the file",
          "detail": { "revision": 1, "revisionBytes": 643 },
          "textLength": 26,
          "text": "Secret merger with Initech"
        }
      ],
      "summary": { "leak": 1, "warn": 0, "info": 1 },
      "failed": true
    }
  ],
  "errors": []
}
```

`text` is truncated like the text output; `textLength` is always the full length. Pass `--full-text` if a downstream step needs the whole string, and keep in mind that the report then contains the very content you were trying to remove.

### CI

```yaml
# .github/workflows/redaction.yml
name: redaction
on: [pull_request]
jobs:
  pdfleak:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npx --yes pdfleak check public/*.pdf --strict
```

### Library

```ts
import { readFile } from "node:fs/promises";
import { checkPdf } from "pdfleak";

const report = await checkPdf(new Uint8Array(await readFile("filing.pdf")), "filing.pdf", { strict: true });
if (report.failed) console.log(report.findings);
```

## How it works

`pdfleak` uses pdf.js to parse each page into an operator list, then replays it with a small graphics-state machine (CTM, text matrix, fill colour, alpha, render mode, form XObjects, annotation appearances). That yields every glyph with its device-space box and paint order, and every filled area and image with its outline. The checks are geometry over that model: a glyph is covered if an opaque fill painted after it contains its centre. Pages are processed one at a time and released, so memory does not grow with page count. Revisions are found by scanning the raw bytes for `%%EOF` and opening each prefix as its own PDF.

## Performance

Measured with `pnpm bench` on a generated 500-page PDF (1.6 MiB, 40 lines of text and one box per page, standard 14 font, no images):

```
500 pages, 1.6 MiB, 500 leak findings
median of 3: 0.49 s (1.0 ms/page), runs 0.48 / 0.49 / 0.58 s
heap after: 85 MiB
machine: Apple M2 Pro, 12 cores, Node v26.0.0, darwin-arm64
```

Real documents with embedded fonts, large images, or many revisions will be slower; this number is a floor, not a promise.

## Compared with other tools

These are good tools and some of them are more battle-tested than this one. The comparison is from their READMEs as of December 2026.

- [freelawproject/x-ray](https://github.com/freelawproject/x-ray) (Python, BSD-2). Finds rectangles, finds letters in the same place, renders the rectangle and checks whether it is a single colour. Rendering catches cases that pure geometry cannot judge, and it is used on millions of court documents. It focuses on text under boxes; it does not look at revisions, metadata, annotations, attachments, or images under boxes. It depends on PyMuPDF, which is AGPL or commercial. Use x-ray if you want its pixel check and are in Python; use `pdfleak` if you want the other six checks, a permissive dependency tree, or a Node CLI.
- [auroraxo/redact-check](https://github.com/auroraxo/redact-check) (browser, MIT). You paste the values you tried to redact and it searches for them in the text layer, metadata, and raw bytes, plus an automatic scan for SSN, email, and card-number shapes. Searching the raw bytes for known values is something `pdfleak` does not do. `pdfleak` does not need to know what you redacted: it reports what is hidden by geometry and structure. They complement each other.
- [enferex/pdfresurrect](https://github.com/enferex/pdfresurrect) (C, BSD-3). Extracts each earlier version of an incrementally updated PDF as its own file. `pdfleak`'s revisions check finds the same versions but reports the text that differs instead of writing files; use pdfresurrect when you want the old versions themselves.
- [JoshData/pdf-redactor](https://github.com/JoshData/pdf-redactor) (Python, CC0). A redaction tool, not a checker: it rewrites the text layer, metadata, and link URLs with regular expressions. It is the kind of tool whose output `pdfleak` is meant to verify.

## Limitations

Read these before trusting a PASS. A clean report means none of these checks found anything, not that the file is safe.

- No `fix` command. Safe removal needs a real PDF rewriter; MuPDF's `mutool` would do, but it is AGPL and is not linked or bundled here. Re-export through a proper redaction tool, or rasterise the pages.
- Glyph boxes use a fixed ascent of 0.8 em and descent of 0.2 em, because pdf.js does not expose per-font metrics in the operator list. Very tall or very short fonts get slightly wrong boxes.
- Vertical writing (CJK vertical fonts) is approximated; boxes may be off.
- Clipping paths are ignored. Text clipped out of view is treated as visible, and a box clipped away is still treated as covering.
- Shading operators (`sh`) and fills under a soft mask or a non-normal blend mode are not treated as covers, and stroke-only shapes are never covers, even very thick ones. Pattern fills count as opaque covers of unknown colour.
- Type 3 fonts use the same fixed box approximation.
- Curves are flattened to line segments for the inside test.
- The revisions check compares text items, not glyphs or images. An image replaced in a later revision is not reported, and small edits inside one text item show the whole item.
- Text in a colour close to (not equal to) its background is judged with a fixed distance of 24 in RGB; low-contrast text above that threshold is not reported.
- Images under text, raw-byte remnants of deleted objects that are no longer referenced, JavaScript, and digital signatures are not inspected.
- Encrypted PDFs that need a user password cannot be opened (exit 2).

## Development

```
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm bench
```

Test PDFs are generated in code by `test/helpers/pdf-writer.ts`; no binary PDFs are checked in. The Ghostscript end-to-end test runs when `gs` is on the PATH and is skipped otherwise.

## License

MIT. See [LICENSE](LICENSE).
