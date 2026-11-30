/**
 * `videodraft render batch`: many render ranges from one file. Parsing, the
 * bounded-concurrency submit loop and its retries live here, apart from the
 * command, so they can be tested without a server.
 *
 * Retries are safe because the GPU service returns the job already queued or
 * running for an identical submit (same scene, frames and settings) instead of
 * a second copy, so a retry after a lost reply never pays twice.
 */

import { CliError, RpcError, ToolError, UsageError } from "./errors.js";
import { isTransientStatusError } from "./poll.js";

export interface BatchRow {
  /** 1-based line number in the input, for messages and the table. */
  line: number;
  /** A local .blend path, or a path inside the session with --session. */
  scene: string;
  start: number;
  end: number;
  name?: string;
  gpu?: string;
  /** Machines rendering this line's job at once (1 to 8); left out, the server's default of 1. */
  machines?: number;
}

/** Splits one line into fields: tabs if it has any, else commas; "quoted, fields" keep commas. */
export function splitBatchLine(line: string): string[] {
  if (line.includes("\t")) return line.split("\t").map((f) => f.trim());
  const out: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
    } else if (c === '"' && !field.trim()) {
      quoted = true;
      field = "";
    } else if (c === ",") {
      out.push(field.trim());
      field = "";
    } else {
      field += c;
    }
  }
  if (quoted) throw new UsageError("an unclosed quote");
  out.push(field.trim());
  return out;
}

const FRAMES = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/;

/**
 * Parse a batch file: one render per line, `scene, frames, name, gpu` (name and
 * gpu optional; tab-separated works too). Blank lines and lines starting with #
 * are skipped. A header line naming the columns is skipped too.
 */
export function parseBatch(
  text: string,
  options: { gpus: readonly string[]; nameOk?: (name: string) => string },
): BatchRow[] {
  const rows: BatchRow[] = [];
  const problems: string[] = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = index + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    let fields: string[];
    try {
      fields = splitBatchLine(trimmed);
    } catch (error) {
      problems.push(`line ${line}: ${(error as Error).message}`);
      return;
    }
    const [scene = "", frames = "", name = "", gpu = "", machines = ""] =
      fields;
    if (
      !rows.length &&
      !problems.length &&
      /^scene$/i.test(scene) &&
      /^frames$/i.test(frames)
    ) {
      return;
    }
    if (fields.length > 5) {
      problems.push(
        `line ${line}: expected scene, frames, name, gpu and machines, got ${fields.length} fields (quote a name with commas)`,
      );
      return;
    }
    if (!scene) {
      problems.push(`line ${line}: the scene is missing`);
      return;
    }
    const m = FRAMES.exec(frames);
    if (!m) {
      problems.push(
        `line ${line}: frames must be a range like 1-240 or one frame like 42 (got "${frames}")`,
      );
      return;
    }
    const start = Number(m[1]);
    const end = m[2] === undefined ? start : Number(m[2]);
    if (end < start) {
      problems.push(`line ${line}: the last frame is before the first`);
      return;
    }
    if (gpu && !options.gpus.includes(gpu)) {
      problems.push(
        `line ${line}: gpu must be ${options.gpus.join(", ")} (got "${gpu}")`,
      );
      return;
    }
    if (machines && !/^[1-8]$/.test(machines)) {
      problems.push(
        `line ${line}: machines must be a whole number from 1 to 8 (got "${machines}")`,
      );
      return;
    }
    let kept: string | undefined;
    if (name) {
      try {
        kept = options.nameOk ? options.nameOk(name) : name;
      } catch (error) {
        problems.push(`line ${line}: ${(error as Error).message}`);
        return;
      }
    }
    rows.push({
      line,
      scene,
      start,
      end,
      ...(kept ? { name: kept } : {}),
      ...(gpu ? { gpu } : {}),
      ...(machines ? { machines: Number(machines) } : {}),
    });
  });
  if (problems.length) {
    throw new UsageError(
      `The batch has ${problems.length} problem${problems.length === 1 ? "" : "s"}:\n  ${problems.join("\n  ")}`,
    );
  }
  if (!rows.length) throw new UsageError("The batch has no renders in it.");
  return rows;
}

/**
 * Rows the server would fold into one job (same scene, frames and size; the
 * name does not count), so a batch never quietly renders a range once that it
 * lists twice.
 */
export function duplicateRows(
  rows: readonly BatchRow[],
  gpuFor: (row: BatchRow) => string,
): string[] {
  const seen = new Map<string, number>();
  const out: string[] = [];
  for (const row of rows) {
    const key = `${row.scene}\u0000${row.start}\u0000${row.end}\u0000${gpuFor(row)}`;
    const first = seen.get(key);
    if (first !== undefined) {
      out.push(
        `lines ${first} and ${row.line} render the same frames (${row.start}-${row.end}) of ${row.scene} on ${gpuFor(row)}`,
      );
    } else {
      seen.set(key, row.line);
    }
  }
  return out;
}

/**
 * The same check once scenes are hashed: two paths with identical bytes are one scene to the
 * server, so their rows with the same frames and size would come back as one job.
 */
export function duplicateScenes(
  rows: readonly BatchRow[],
  gpuFor: (row: BatchRow) => string,
  shaFor: (row: BatchRow) => string | undefined,
): string[] {
  const seen = new Map<string, BatchRow>();
  const out: string[] = [];
  for (const row of rows) {
    const key = `${shaFor(row)}\u0000${row.start}\u0000${row.end}\u0000${gpuFor(row)}`;
    const first = seen.get(key);
    if (first && first.scene !== row.scene) {
      out.push(
        `lines ${first.line} and ${row.line} render the same frames (${row.start}-${row.end}) of identical files (${first.scene}, ${row.scene}) on ${gpuFor(row)}`,
      );
    } else if (!first) {
      seen.set(key, row);
    }
  }
  return out;
}

/** A submit refused because the user already has MAX_QUEUED_JOBS (100) waiting. */
export function isQueueFull(error: unknown): boolean {
  if (!(error instanceof CliError)) return false;
  const data = error.data as
    | { code?: unknown; http_status?: unknown }
    | undefined;
  return (
    data?.code === "queue_full" ||
    (data?.http_status === 409 &&
      /render jobs waiting/i.test(String(error.message)))
  );
}

/** A refusal for credits (HTTP 402 or the CLI's credits exit code). */
export function isCreditRefusal(error: unknown): boolean {
  if (!(error instanceof CliError)) return false;
  const status = (error.data as { http_status?: unknown } | undefined)
    ?.http_status;
  return status === 402 || error.exitCode === 4;
}

/** A failure worth trying again: the network, a timeout, or a busy or failing server. */
export function isRetryable(error: unknown): boolean {
  if (isTransientStatusError(error)) return true;
  if (error instanceof ToolError) {
    const status = (error.data as { http_status?: unknown } | undefined)
      ?.http_status;
    return status === 429 || status === 503;
  }
  return error instanceof RpcError && error.code === 408;
}

export interface SubmitOutcome {
  row: BatchRow;
  job?: any;
  error?: string;
  /** The refusal was for credits (exit code 4). */
  credits?: boolean;
  /** Submit calls made for the row (1 when the first one worked). */
  tries: number;
  /** Whether the job came back as one already queued or running. */
  already?: boolean;
}

export interface SubmitLoopOptions {
  concurrency: number;
  /** How long a row may keep waiting for room in a full queue. */
  queueWaitMs: number;
  /** Tries for network and server errors, the first one included. */
  maxTries?: number;
  sleep?: (ms: number) => Promise<unknown>;
  now?: () => number;
  /** Called when a row waits (queue full) or retries, for progress lines. */
  /**
   * Before a retry after a network or server error: the job the failed call may have queued
   * anyway (its reply was lost). A job that already finished is no longer matched by the
   * server's duplicate check, so without this a retry could start a second, paid copy.
   */
  lookup?: (row: BatchRow) => Promise<any | null>;
  onWait?: (row: BatchRow, why: "queue_full" | "retry", waitMs: number) => void;
  onDone?: (outcome: SubmitOutcome) => void;
}

const defaultSleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** One row: submit, waiting out a full queue and retrying transient errors. */
export async function submitRow(
  row: BatchRow,
  submit: (row: BatchRow) => Promise<any>,
  options: SubmitLoopOptions,
): Promise<SubmitOutcome> {
  const sleep = options.sleep ?? defaultSleep;
  const now = options.now ?? Date.now;
  const maxTries = options.maxTries ?? 5;
  const startedAt = now();
  let tries = 0;
  let transient = 0;
  let queueDelay = 30_000;
  for (;;) {
    tries++;
    try {
      const job = await submit(row);
      if (typeof job?.job_id !== "string" || !job.job_id) {
        return { row, tries, error: "the server returned no job_id" };
      }
      return { row, job, tries, already: job?.already_submitted === true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isQueueFull(error)) {
        if (now() - startedAt + queueDelay > options.queueWaitMs) {
          return {
            row,
            tries,
            error: `not submitted: the queue stayed full (${message})`,
          };
        }
        options.onWait?.(row, "queue_full", queueDelay);
        await sleep(queueDelay);
        queueDelay = Math.min(120_000, Math.round(queueDelay * 1.5));
        continue;
      }
      if (isRetryable(error) && ++transient < maxTries) {
        // The failed call may have queued the job anyway. Submit again only once a lookup says
        // it did not: a lookup that fails too is asked again after the next wait, never read as
        // "no job", or a job that already finished would be paid for twice.
        for (;;) {
          const delay = Math.min(30_000, 2_000 * 2 ** (transient - 1));
          options.onWait?.(row, "retry", delay);
          await sleep(delay);
          if (!options.lookup) break;
          let found: any;
          try {
            found = await options.lookup(row);
          } catch (lookupError) {
            if (++transient >= maxTries) {
              const why =
                lookupError instanceof Error
                  ? lookupError.message
                  : String(lookupError);
              return {
                row,
                tries,
                error: `unknown whether it was submitted (${message}; then ${why}): check render list before running this line again`,
              };
            }
            continue;
          }
          if (found?.job_id) return { row, job: found, tries, already: true };
          break;
        }
        continue;
      }
      return { row, tries, error: message, credits: isCreditRefusal(error) };
    }
  }
}

/** Submit every row, at most `concurrency` at once, in the batch's order. */
export async function submitRows(
  rows: readonly BatchRow[],
  submit: (row: BatchRow) => Promise<any>,
  options: SubmitLoopOptions,
): Promise<SubmitOutcome[]> {
  const out: SubmitOutcome[] = new Array(rows.length);
  let next = 0;
  const lanes = Math.max(1, Math.min(options.concurrency, rows.length));
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (next < rows.length) {
        const i = next++;
        const row = rows[i] as BatchRow;
        out[i] = await submitRow(row, submit, options);
        options.onDone?.(out[i] as SubmitOutcome);
      }
    }),
  );
  return out;
}

/**
 * The newest job in `jobs` that is this row's: its name's list, the same frames and GPU choice
 * (auto, or the size asked for), made since the batch began.
 */
export function rowJob(
  row: BatchRow,
  jobs: readonly any[],
  sinceMs: number,
  gpuFor: (row: BatchRow) => string,
  sceneSha?: string,
): any | null {
  const gpu = gpuFor(row);
  const mine = jobs
    .filter(
      (j: any) =>
        j?.start === row.start &&
        j?.end === row.end &&
        // Servers that say which scene a job renders: only this row's scene counts.
        (!sceneSha ||
          typeof j?.scene_sha !== "string" ||
          j.scene_sha === sceneSha) &&
        typeof j?.job_id === "string" &&
        Date.parse(String(j?.created_at ?? "")) >= sinceMs - 60_000 &&
        (gpu === "auto"
          ? j?.gpu_auto !== false
          : j?.gpu === gpu && j?.gpu_auto !== true),
    )
    .sort((a: any, b: any) =>
      String(b?.created_at ?? "").localeCompare(String(a?.created_at ?? "")),
    );
  return mine[0] ?? null;
}

/**
 * For rows whose submit gave up, look for the job anyway (a reply lost after
 * the server had queued it): the newest job with the row's name, frames and
 * GPU choice made since the batch began.
 */
export async function findLostJobs(
  outcomes: SubmitOutcome[],
  list: (name: string) => Promise<any[]>,
  sinceMs: number,
  gpuFor: (row: BatchRow) => string = (r) => r.gpu ?? "auto",
  shaFor: (row: BatchRow) => string | undefined = () => undefined,
): Promise<SubmitOutcome[]> {
  for (const o of outcomes) {
    if (o.job || !o.row.name || /^not submitted/.test(o.error ?? "")) continue;
    try {
      const job = rowJob(
        o.row,
        await list(o.row.name),
        sinceMs,
        gpuFor,
        shaFor(o.row),
      );
      if (job) {
        o.job = job;
        o.error = undefined;
      }
    } catch {
      // The row keeps its error; the table says it has no job.
    }
  }
  return outcomes;
}
