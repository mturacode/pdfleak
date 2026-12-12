# CLAUDE.md

Guidance for agents working in this repo.

## What this is

`pdfleak`: a Node CLI and library that reports content surviving "redaction" in PDFs. Read-only: it never writes a PDF. Seven checks, each in its own module under `src/checks/` with its own test under `test/checks/`.

## Commands

```
pnpm install
pnpm typecheck      # tsc --noEmit, must exit 0
pnpm test           # vitest run, all green
pnpm build          # tsc -p tsconfig.build.json -> dist/
pnpm bench [pages]  # times checkPdf on a generated PDF (default 500 pages)
node dist/bin.js check file.pdf   # exit 0 clean, 1 leak, 2 usage/input error
```

## Layout

- `src/bin.ts`: entry point, sets `process.exitCode`.
- `src/cli.ts`: argument parsing, `main(argv, io)` returns the exit code.
- `src/check.ts`: `checkPdf(bytes, file, opts)`. Doc-level checks, then pages one at a time (operator list, annotations, page model, page checks, `page.cleanup()`), then revisions.
- `src/page-model.ts`: replays a pdf.js operator list into glyphs (device-space boxes, colour, alpha, render mode, paint order) and paints (filled regions, images).
- `src/geometry.ts`, `src/color.ts`, `src/runs.ts`: matrices and regions, colour distance, grouping glyphs into text runs.
- `src/pdf.ts`: the only place that imports pdf.js. `openPdf`, `closePdf`, `InputError`.
- `src/report.ts`: text formatter.
- `test/helpers/pdf-writer.ts`: raw PDF writer used to generate every fixture.
- `test/fixtures.ts`: one fixture per leak type plus a clean one.
- `test/e2e-gs.test.ts`: runs against Ghostscript output; skipped when `gs` is missing.

## Constraints

- Runtime dependency: `pdfjs-dist` pinned to exactly `6.5.438`, legacy build (`pdfjs-dist/legacy/build/pdf.mjs`). No other runtime dependency without approval. Not pdf-lib.
- pdf.js 6 pulls `@napi-rs/canvas` as an optional dependency; nothing here uses it.
- Node >= 22.13 (pdf.js engines field). `pnpm bench` runs a `.ts` file directly, which needs Node with type stripping (22.18+).
- Never link or vendor MuPDF or mutool: AGPL. There is no `fix` command for that reason; add one only on top of a permissively licensed or optional external tool that is verified to be present.
- Never check in binary PDFs. Generate fixtures in code.
- No network calls, no telemetry, no LLM calls in the tool.
- Strict TypeScript (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), ESM, relative imports with `.ts` extensions.
- No emoji and no em-dashes in code, docs, or commits.
- Every new check or behaviour ships with a test asserting exact findings.

## pdf.js 6 facts that bit us

- `PDFDocumentProxy` has no `destroy()`; use `closePdf` (`doc.loadingTask.destroy()`).
- `Metadata` has no `getAll()`; iterate it. `info.Custom` is a `Map`.
- Attachment bytes are lazy: `doc.getAttachmentContent(id)`.
- `setTextMatrix` receives one `Float32Array(6)`, not six numbers.
- `constructPath` args are `[paintOp, [Float32Array drawOps], minMax]`; colours arrive as `#rrggbb`.
- Render mode (`Tr`) and fill colour are graphics state and persist after `ET`; fixtures wrap them in `q`/`Q`.
