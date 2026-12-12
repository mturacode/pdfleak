// Times checkPdf on a generated N-page PDF (default 500). Run: pnpm bench [pages]
import { cpus } from "node:os";
import { performance } from "node:perf_hooks";
import { checkPdf } from "../src/check.ts";
import { manyPagesPdf } from "./fixtures.ts";

const pages = Number(process.argv[2] ?? 500);
const runs = 3;
const bytes = manyPagesPdf(pages);
const times: number[] = [];
let leaks = 0;
for (let i = 0; i < runs; i++) {
  const t0 = performance.now();
  const r = await checkPdf(bytes, "bench.pdf");
  times.push(performance.now() - t0);
  leaks = r.summary.leak;
}
times.sort((a, b) => a - b);
const median = times[Math.floor(runs / 2)]!;
const heapMb = process.memoryUsage().heapUsed / 1024 / 1024;
console.log(
  `${pages} pages, ${(bytes.length / 1024 / 1024).toFixed(1)} MiB, ${leaks} leak findings\n` +
    `median of ${runs}: ${(median / 1000).toFixed(2)} s (${(median / pages).toFixed(1)} ms/page), runs ${times.map((t) => (t / 1000).toFixed(2)).join(" / ")} s\n` +
    `heap after: ${heapMb.toFixed(0)} MiB\n` +
    `machine: ${cpus()[0]?.model ?? "unknown"}, ${cpus().length} cores, Node ${process.version}, ${process.platform}-${process.arch}`,
);
