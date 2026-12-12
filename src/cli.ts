import { readFile } from "node:fs/promises";
import { checkPdf } from "./check.ts";
import { InputError } from "./pdf.ts";
import { formatReport } from "./report.ts";
import { ALL_CHECKS, DEFAULT_OPTIONS, type CheckId, type CheckOptions, type Report } from "./types.ts";

export const EXIT_CLEAN = 0;
export const EXIT_LEAK = 1;
export const EXIT_USAGE = 2;

const HELP = `Usage: pdfleak check <file.pdf>... [options]

Find content that survives redaction in PDF files.

Options:
  --json            Print a machine-readable JSON report
  --strict          Fail on warnings too; metadata becomes a warning
  --full-text       Show recovered text in full (default: truncated)
  --max-text <n>    Truncate recovered text to n characters (default ${DEFAULT_OPTIONS.maxText})
  --only <a,b>      Run only these checks
  --skip <a,b>      Skip these checks
  -h, --help        Show this help
  -v, --version     Show the version

Checks: ${ALL_CHECKS.join(", ")}

Exit codes: 0 clean, 1 leak found (or warning with --strict), 2 usage or input error.
`;

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
}

const defaultIo: Io = {
  stdout: (s) => process.stdout.write(s),
  stderr: (s) => process.stderr.write(s),
};

async function version(): Promise<string> {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  return pkg.version;
}

class UsageError extends Error {}

function parseChecks(value: string | undefined, flag: string): CheckId[] {
  if (!value) throw new UsageError(`${flag} needs a comma-separated list of checks`);
  const ids = value.split(",").map((s) => s.trim()).filter(Boolean);
  for (const id of ids) {
    if (!(ALL_CHECKS as readonly string[]).includes(id)) throw new UsageError(`unknown check "${id}"`);
  }
  return ids as CheckId[];
}

interface Parsed {
  command: "check" | "help" | "version";
  files: string[];
  json: boolean;
  opts: CheckOptions;
}

export function parseArgs(argv: readonly string[]): Parsed {
  const opts: CheckOptions = { ...DEFAULT_OPTIONS };
  const files: string[] = [];
  let json = false;
  let command: Parsed["command"] | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    switch (a) {
      case "-h":
      case "--help":
        return { command: "help", files, json, opts };
      case "-v":
      case "--version":
        return { command: "version", files, json, opts };
      case "--json":
        json = true;
        break;
      case "--strict":
        opts.strict = true;
        break;
      case "--full-text":
        opts.fullText = true;
        break;
      case "--max-text": {
        const n = Number(argv[++i]);
        if (!Number.isInteger(n) || n < 1) throw new UsageError("--max-text needs a positive integer");
        opts.maxText = n;
        break;
      }
      case "--only":
        opts.checks = parseChecks(argv[++i], "--only");
        break;
      case "--skip": {
        const skip = new Set(parseChecks(argv[++i], "--skip"));
        opts.checks = opts.checks.filter((c) => !skip.has(c));
        break;
      }
      default:
        if (a.startsWith("-")) throw new UsageError(`unknown option ${a}`);
        if (command === null) {
          if (a !== "check") throw new UsageError(`unknown command "${a}"`);
          command = "check";
        } else {
          files.push(a);
        }
    }
  }
  if (command === null) throw new UsageError("missing command");
  if (files.length === 0) throw new UsageError("check needs at least one PDF file");
  return { command, files, json, opts };
}

/** Run the CLI and return the exit code. */
export async function main(argv: readonly string[], io: Io = defaultIo): Promise<number> {
  let parsed: Parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr(`pdfleak: ${err.message}\n\n${HELP}`);
      return EXIT_USAGE;
    }
    throw err;
  }
  if (parsed.command === "help") {
    io.stdout(HELP);
    return EXIT_CLEAN;
  }
  if (parsed.command === "version") {
    io.stdout(`${await version()}\n`);
    return EXIT_CLEAN;
  }
  // Every file is checked even if an earlier one cannot be read, so one bad path
  // does not hide leaks in the rest. Input errors win the exit code: a run that
  // could not look at every file must not pass.
  const reports: Report[] = [];
  const errors: Array<{ file: string; message: string }> = [];
  for (const file of parsed.files) {
    let message: string;
    try {
      const report = await checkPdf(new Uint8Array(await readFile(file)), file, parsed.opts);
      reports.push(report);
      if (!parsed.json) io.stdout(`${reports.length > 1 ? "\n" : ""}${formatReport(report)}\n`);
      continue;
    } catch (err) {
      if (err instanceof InputError) message = err.message;
      else if ((err as NodeJS.ErrnoException).code !== undefined) message = `cannot read: ${(err as NodeJS.ErrnoException).code}`;
      else throw err;
    }
    errors.push({ file, message });
    io.stderr(`pdfleak: ${file}: ${message}\n`);
  }
  const failed = reports.some((r) => r.failed);
  if (parsed.json) {
    io.stdout(`${JSON.stringify({ pdfleak: await version(), failed, reports, errors }, null, 2)}\n`);
  }
  if (errors.length > 0) return EXIT_USAGE;
  return failed ? EXIT_LEAK : EXIT_CLEAN;
}
