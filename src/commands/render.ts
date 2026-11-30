/**
 * `videodraft render ...`: Cloud render, Blender scenes on a cloud GPU.
 *
 *   render blender <scene.blend> --frames a-b [--name <label>]
 *       hash, upload once (resumable chunks), submit, wait, download the MP4
 *   render status | wait | cancel | resume <job id or name>
 *   render list [--name <label>] | machine | stop | prices
 *
 * Every job gets its own machine, so several render at once. A job first waits
 * for Google to hand over a GPU, which is never billed; the machine then bills
 * per second while it is on and switches itself off 1 minute after its last job
 * (`render stop` switches every machine off at once). Output says so wherever a
 * wait could look like money burning. The rate comes from the server
 * (`render prices`), never from this file.
 *
 * When no regular GPU is free for a few minutes, a job also asks for a Spot GPU
 * (Google's own Spot price where it lands, never more than the regular rate;
 * Google can reclaim it, and the job then continues on another machine). Output
 * says when a job asks for or runs on Spot, and when Google reclaims one;
 * --no-spot keeps a job on regular GPUs.
 *
 * --gpu auto (the default) runs on half and moves to full by itself when the
 * scene runs out of memory. Servers from before auto get no gpu, which
 * means full there. `render blender --test` renders 3 frames and quotes the
 * whole range; `render batch` submits many ranges from one file.
 */

import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { buildContext, compact, type CommandContext } from "../cli/context.js";
import { emit, fmt, kv, note, spinner, table } from "../cli/output.js";
import { CliError, EXIT, ToolError, UsageError } from "../core/errors.js";
import { isTransientStatusError, pollRenderJob } from "../core/poll.js";
import { fileSha256, uploadResumable } from "../core/resumable-upload.js";
import { downloadUrl, extFromUrl, savedLine } from "../core/download.js";
import {
  type BatchRow,
  type SubmitOutcome,
  duplicateRows,
  duplicateScenes,
  findLostJobs,
  parseBatch,
  rowJob,
  submitRows,
} from "../core/render-batch.js";

const BLENDER_VERSIONS = ["5.2", "4.5"];
/** --gpu: auto (the default: half, moving to full if the scene runs out of memory) or a size. */
export const GPU_CHOICES = ["auto", "full", "half", "quarter"];
const DEFAULT_GPU = "auto";
// The GPU service renders at most 240 frames per second (0, the default, is the scene's own).
const MAX_FPS = 240;
// --test renders this many frames from the start of --frames.
const TEST_FRAMES = 3;
export const AUTO_HALF_HINT =
  "Ran on half (auto). --gpu full is faster, --gpu quarter cheaper for scenes under 24 GB.";
const DEFAULT_OUT_DIR = path.join("media", "renders");
const RENDER_POLL_MS = 10_000;
const IDLE_SHUTDOWN = "1 minute";
const JOB_ID = /^job_[0-9a-f]{16}$/;
const MAX_NAME = 80;
// After this long without a GPU, say once that long waits are normal and free.
const REASSURE_AFTER_SECONDS = 300;
const TOP_UP_HINT =
  "Check your balance with `videodraft credits` or top up at https://app.videodraft.ai/pricing";
const STOP_STEP = `The GPU bills until it switches itself off ${IDLE_SHUTDOWN} after its last job, so there is nothing to stop. \`videodraft render stop\` switches off every machine on the account, other agents' included: run it only when the user asks.`;
const WAIT_NOTE =
  "Waiting for a GPU is not billed. Billing starts when Google hands a machine over, about 15 seconds before it renders.";

/** "1-240" (inclusive) or a single frame, "42". */
export function parseFrameRange(value: string): { start: number; end: number } {
  const match = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(value);
  if (!match) {
    throw new UsageError(
      `--frames must be a frame range like 1-240, or one frame like 42 (got "${value}").`,
    );
  }
  const start = Number(match[1]);
  const end = match[2] === undefined ? start : Number(match[2]);
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
    throw new UsageError(`--frames ${value} is out of range.`);
  }
  if (end < start) {
    throw new UsageError(
      `--frames ${value}: the last frame is before the first.`,
    );
  }
  return { start, end };
}

function positiveInt(
  value: string | undefined,
  flag: string,
  max?: number,
): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (!/^\d+$/.test(value.trim()) || n < 1 || (max !== undefined && n > max)) {
    throw new UsageError(
      max === undefined
        ? `${flag} must be a whole number of at least 1.`
        : `${flag} must be a whole number from 1 to ${max}.`,
    );
  }
  return n;
}

/** --name as the server will store it: single spaces, at most 80 characters, never an id. */
export function jobNameOption(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const name = value.replace(/\s+/g, " ").trim();
  if (!name) throw new UsageError("--name must not be empty.");
  if ([...name].length > MAX_NAME) {
    throw new UsageError(`--name must be at most ${MAX_NAME} characters.`);
  }
  if (JOB_ID.test(name.toLowerCase())) {
    throw new UsageError("--name must not look like a job id.");
  }
  return name;
}

/**
 * The name a job gets without --name: the scene's file name and the frames
 * ("main_v8 845-1350"), so `render list` says what each job is.
 */
export function defaultJobName(
  file: string,
  frames: { start: number; end: number },
): string {
  const stem = path.basename(file).replace(/\.blend$/i, "") || "scene";
  const range =
    frames.start === frames.end
      ? `${frames.start}`
      : `${frames.start}-${frames.end}`;
  const room = MAX_NAME - range.length - 1;
  const chars = [...stem];
  return `${chars.length > room ? chars.slice(0, room).join("") : stem} ${range}`;
}

function jobLabel(id: string, name?: unknown): string {
  return typeof name === "string" && name ? `${id} (${name})` : id;
}

/** Where a finished clip goes: a file path as given, else <dir>/<job_id>.mp4. */
export function renderOutputPath(
  out: string | undefined,
  jobId: string,
  clipUrl: string,
): string {
  const name = `${jobId}.${extFromUrl(clipUrl, "mp4")}`;
  if (!out) return path.join(DEFAULT_OUT_DIR, name);
  return path.extname(out) ? out : path.join(out, name);
}

/**
 * A 402 from the GPU service is a credit refusal whatever its wording. The
 * server already words it so ToolError exits 4; this keeps older servers and
 * odd wordings on the same exit code.
 */
async function renderCall<T = any>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (
      error instanceof ToolError &&
      error.exitCode !== EXIT.CREDITS &&
      (error.data as { http_status?: unknown } | undefined)?.http_status === 402
    ) {
      throw new CliError(error.message, EXIT.CREDITS, TOP_UP_HINT, error.data);
    }
    throw error;
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function segmentsText(job: any): string | undefined {
  if (typeof job?.segments_total !== "number") return undefined;
  return `${job.segments_done ?? 0}/${job.segments_total} segments`;
}

export function costText(job: any): string | undefined {
  const cost = job?.cost;
  if (typeof cost?.credits !== "number") return undefined;
  if (cost.final === true) return `${cost.credits} credits`;
  if (
    job?.status === "queued" &&
    job?.machine?.phase === "waiting" &&
    cost.credits === 0 &&
    cost.gpu_seconds === 0
  ) {
    return "nothing yet (waiting for a GPU is not billed)";
  }
  const estimate = cost.estimated_total_credits;
  if (typeof estimate !== "number") return `${cost.credits} credits so far`;
  if (job?.status === "done" || job?.status === "cancelled") {
    return `${cost.credits} credits so far, about ${estimate} once its machine switches off`;
  }
  return `${cost.credits} credits so far, about ${estimate} in total${typeof cost.estimated_minutes_left === "number" ? `, ${cost.estimated_minutes_left} min left` : ""}`;
}

/** Where a job's billed GPU time went, when the server says. */
export function billedText(job: any): string | undefined {
  const c = job?.cost;
  if (typeof c?.gpu_seconds !== "number" || c.gpu_seconds <= 0)
    return undefined;
  const parts: string[] = [];
  if (typeof c.start_up_seconds === "number" && c.start_up_seconds > 0) {
    parts.push(`start-up ${formatDuration(c.start_up_seconds)}`);
  }
  if (typeof c.render_seconds === "number") {
    parts.push(`rendering ${formatDuration(c.render_seconds)}`);
  }
  // A job that hands its machine to the next one has a second or so here; not worth a word.
  if (typeof c.idle_seconds === "number" && c.idle_seconds >= 5) {
    parts.push(`idle before switch-off ${formatDuration(c.idle_seconds)}`);
  }
  return `${formatDuration(c.gpu_seconds)} of GPU time${parts.length ? ` (${parts.join(", ")})` : ""}`;
}

/** The time a job spent waiting for Google to hand over a GPU. */
export function waitedText(job: any): string | undefined {
  const s = job?.wait_seconds;
  if (typeof s !== "number" || s < 1) return undefined;
  return `${formatDuration(s)} for a GPU, not billed`;
}

/** Whether a refusal came from a server from before gpu "auto" ("gpu must be one of full, half, quarter"). */
export function refusesAutoGpu(error: unknown): boolean {
  if (!(error instanceof CliError)) return false;
  const data = error.data as { error?: unknown } | undefined;
  const text = String(data?.error ?? error.message ?? "");
  return /gpu must be one of/i.test(text) && !/\bauto\b/i.test(text);
}

/**
 * Submit a render job. With gpu "auto", a server from before auto refuses it:
 * submit again without gpu, which means full there, and say so once.
 */
export async function submitJob(
  ctx: CommandContext,
  args: Record<string, unknown>,
  quiet = false,
): Promise<any> {
  try {
    return await renderCall(ctx.client.callTool("cloud_render_submit", args));
  } catch (error) {
    if (args.gpu !== "auto" || !refusesAutoGpu(error)) throw error;
    const rest = { ...args };
    delete rest.gpu;
    if (!quiet)
      note(
        ctx.out,
        fmt.dim(
          ctx.out,
          "This server does not offer --gpu auto yet, so the job uses its default size (full).",
        ),
      );
    const reply = await renderCall(
      ctx.client.callTool("cloud_render_submit", rest),
    );
    return { ...reply, gpu_auto: false, gpu_auto_fallback: true };
  }
}

/** A job's GPU size as people read it: "half (auto)". */
export function gpuText(job: any): string | undefined {
  if (typeof job?.gpu !== "string" || !job.gpu) return undefined;
  return job.gpu_auto === true ? `${job.gpu} (auto)` : job.gpu;
}

/**
 * What kind of machine the job ran on and the rate it paid: from the billed
 * rows (cost.machines), so it holds after the machine stops; older servers only
 * say it while the job renders.
 */
export function ranOnText(job: any): string | undefined {
  const rows: any[] = Array.isArray(job?.cost?.machines)
    ? job.cost.machines.filter(
        (m: any) =>
          typeof m?.credits_per_minute === "number" &&
          typeof m?.seconds === "number" &&
          m.seconds > 0,
      )
    : [];
  const one = (spot: boolean) => (spot ? "a Spot GPU" : "a regular GPU");
  if (rows.length) {
    const kinds = new Set(rows.map((m) => m.spot === true));
    if (kinds.size === 1) {
      const rates = Array.from(new Set(rows.map((m) => m.credits_per_minute)));
      return `${one(rows[0].spot === true)} at ${rates.join(" and ")} credits/min`;
    }
    return `${rows
      .map(
        (m) =>
          `${m.spot === true ? "Spot" : "regular"} (${m.credits_per_minute} credits/min, ${formatDuration(m.seconds)})`,
      )
      .join(" and ")} machines`;
  }
  if (job?.status === "running" && job?.machine?.name) {
    const rate = job?.machine?.credits_per_minute ?? job?.credits_per_minute;
    return `${one(job.machine.spot === true)}${typeof rate === "number" ? ` at ${rate} credits/min` : ""}`;
  }
  return undefined;
}

/** "31.4 GB of 48 GB": the GPU memory a job used at most, when the worker measured it. */
export function memoryText(job: any): string | undefined {
  const peak = job?.timing?.peak_vram_gb;
  if (typeof peak !== "number") return undefined;
  const total = job?.timing?.vram_total_gb;
  return `${peak} GB${typeof total === "number" ? ` of ${total} GB` : ""}`;
}

/** The missing-files warning: a log heuristic, so it warns and never fails a job. */
export function missingText(job: any): string | undefined {
  const m = job?.timing?.missing_files;
  const count = Number(m?.count ?? 0);
  if (!(count > 0)) return undefined;
  const example =
    Array.isArray(m?.examples) && typeof m.examples[0] === "string"
      ? ` (e.g. ${m.examples[0]})`
      : "";
  return `Blender reported ${count} missing file${count === 1 ? "" : "s"}${example}. Pack them into the .blend (File > External Data > Pack Resources) and render again if the result looks wrong.`;
}

/** Whether a failure's text says the GPU, or the machine itself, ran out of memory. */
export function outOfGpuMemory(text: unknown): boolean {
  return (
    typeof text === "string" &&
    /System is out of GPU|Out of memory in (?:cu[A-Z]|CUDA queue)|CUDA_ERROR_OUT_OF_MEMORY|OUT_OF_DEVICE_MEMORY|GL_OUT_OF_MEMORY|GPU ran out of memory|machine ran out of memory/i.test(
      text,
    )
  );
}

/** The lines after a job: its size move, memory, machine and rate, warnings, and the auto hint. */
/** A job on several machines: how many may work on it and the ones working now. */
export function machinesText(job: any): string | undefined {
  const n = Number(job?.machines);
  if (!Number.isInteger(n) || n <= 1) return undefined;
  const working: any[] = Array.isArray(job?.machines_working)
    ? job.machines_working
    : [];
  if (!working.length) return `up to ${n} at once`;
  const spot = working.filter((w) => w?.spot === true).length;
  return `${working.length} of up to ${n} working${spot ? ` (${spot} Spot)` : ""}`;
}

export function jobReport(job: any): string[] {
  const lines: string[] = [];
  if (typeof job?.gpu_note === "string" && job.gpu_note)
    lines.push(job.gpu_note);
  const memory = memoryText(job);
  if (memory) lines.push(`Peak GPU memory: ${memory}.`);
  const ran = ranOnText(job);
  if (ran) lines.push(`Ran on ${ran}.`);
  const missing = missingText(job);
  if (missing) lines.push(`Warning: ${missing}`);
  if (job?.status === "done" && job?.gpu_auto === true && job?.gpu === "half") {
    lines.push(AUTO_HALF_HINT);
  }
  return lines;
}

export interface TestQuote {
  test_frames: number;
  gpu: string | null;
  first_frame_s: number | null;
  steady_s_per_frame: number | null;
  procs: number;
  frames: number;
  render_minutes: number;
  billed_minutes: number;
  credits_per_minute: number | null;
  credits: number | null;
  /** True when the worker gave only the job's wall time per frame (processes already counted). */
  wall_per_frame?: boolean;
  /** Per machine, besides rendering: start-up, scene download and idle minute; and encoding. */
  start_up_s?: number;
  fetch_s?: number;
  idle_s?: number;
  encode_s?: number;
}

/** What --test is asked to quote besides one machine: --machines n, or the count for --within minutes. */
export interface TestAsk {
  start: number;
  end: number;
  machines?: number;
  within?: number;
  chunk?: number;
}

export interface MachinesEstimate {
  machines: number;
  minutes: number;
  billed_minutes: number;
  credits: number | null;
  // Unrounded, for comparing with a deadline.
  seconds: number;
}

/** The chunk the server uses: --chunk (40 by default), grown so a job has at most 2,000 segments. */
export function effectiveChunk(frames: number, chunk = 40): number {
  return Math.max(Math.max(1, chunk), Math.ceil(frames / 2000));
}

/** The --test part of --json: the frames, the estimate, and the machine quotes asked for. */
export function testDocument(ask: TestAsk, quote: TestQuote | null) {
  return {
    frames: { start: ask.start, end: ask.end },
    estimate: quote,
    ...(quote && ask.machines && ask.machines > 1
      ? { machines_estimate: machinesEstimate(quote, ask.machines, ask.chunk) }
      : {}),
    ...(quote && ask.within
      ? { within: machinesWithin(quote, ask.within, ask.chunk) }
      : {}),
  };
}

/** Segments a range gets with that chunk. */
export function segmentsFor(frames: number, chunk = 40): number {
  return Math.ceil(frames / effectiveChunk(frames, chunk));
}

/**
 * The --test quote on n machines. Machines take whole segments in turn, so the slowest renders
 * ceil(segments / n) of them; the wall time is its share plus its start-up, and the GPU time is the
 * same frames plus each extra machine's start-up, first frame and idle minute. Never more machines
 * than segments.
 */
export function machinesEstimate(
  q: TestQuote,
  n: number,
  chunk = 40,
): MachinesEstimate {
  const size = effectiveChunk(q.frames, chunk);
  const segments = Math.ceil(q.frames / size);
  const k = Math.max(1, Math.min(n, segments));
  const first = q.first_frame_s ?? q.steady_s_per_frame ?? 0;
  const steady = q.steady_s_per_frame ?? q.first_frame_s ?? 0;
  const longest = Math.min(q.frames, Math.ceil(segments / k) * size);
  // A worker without frame times gave the job's wall time per frame, processes already counted.
  const render = (frames: number) =>
    q.wall_per_frame
      ? frames * steady
      : first + Math.max(0, Math.ceil(frames / q.procs) - 1) * steady;
  const overhead = (q.start_up_s ?? 15) + (q.fetch_s ?? 0);
  const idle = q.idle_s ?? 80;
  const encode = q.encode_s ?? 0;
  const wall = overhead + render(longest) + (encode * longest) / q.frames;
  const work = q.wall_per_frame
    ? q.frames * steady
    : k * first + Math.max(0, Math.ceil(q.frames / q.procs) - k) * steady;
  const billed = k * (overhead + idle) + work + encode;
  const billedMinutes = Math.max(k, billed / 60);
  return {
    machines: k,
    minutes: Math.round((wall / 60) * 10) / 10,
    billed_minutes: Math.round(billedMinutes * 10) / 10,
    credits:
      q.credits_per_minute === null
        ? null
        : Math.round(billedMinutes * q.credits_per_minute * 10) / 10,
    seconds: wall,
  };
}

/** The fewest machines (1 to 8) that finish within `minutes`, or the most that help when none does. */
export function machinesWithin(
  q: TestQuote,
  minutes: number,
  chunk = 40,
): MachinesEstimate & { fits: boolean } {
  let best = machinesEstimate(q, 1, chunk);
  for (let n = 1; n <= Math.min(8, segmentsFor(q.frames, chunk)); n++) {
    best = machinesEstimate(q, n, chunk);
    if (best.seconds <= minutes * 60) return { ...best, fits: true };
  }
  return { ...best, fits: false };
}

/**
 * From a finished --test job, what the whole range would take: the first frame
 * (BVH build, Eevee shader compile) once per Blender process, then the steady
 * time per frame shared across processes, plus the start-up, scene download and
 * idle minute this job had. An estimate: later frames can be heavier.
 */
export function testQuote(
  job: any,
  frames: { start: number; end: number },
): TestQuote | null {
  const t = job?.timing ?? {};
  const rendered = Number(t.frames_rendered ?? t.frames ?? 0) || null;
  const procs = Math.max(1, Number(t.procs ?? 1) || 1);
  const first = typeof t.first_frame_s === "number" ? t.first_frame_s : null;
  let steady =
    typeof t.steady_s_per_frame === "number" ? t.steady_s_per_frame : null;
  // Workers from before per-frame times: the job's wall time per frame (render_s / frames), which
  // already counts the processes working in parallel.
  const average =
    steady === null && typeof t.seconds_per_frame === "number"
      ? t.seconds_per_frame
      : null;
  if (average !== null) steady = average;
  if (steady === null && first === null) return null;
  const total = frames.end - frames.start + 1;
  const perProcess = Math.ceil(total / procs);
  const renderSeconds =
    average !== null
      ? average * total
      : (first ?? steady ?? 0) +
        Math.max(0, perProcess - 1) * (steady ?? first ?? 0);
  const c = job?.cost ?? {};
  const startUp =
    typeof c.start_up_seconds === "number" ? c.start_up_seconds : 15;
  const idle = typeof c.idle_seconds === "number" ? c.idle_seconds : 80;
  const fetch = typeof t.fetch_s === "number" ? t.fetch_s : 0;
  const encode =
    typeof t.encode_upload_s === "number" && rendered
      ? (t.encode_upload_s / rendered) * total * 0.3
      : 0;
  const billedSeconds = startUp + fetch + renderSeconds + encode + idle;
  const machines: any[] = Array.isArray(c.machines) ? c.machines : [];
  // A test that moved up a size quotes the size it ended on, at that size's regular rate.
  const moved = Array.isArray(job?.gpu_steps) && job.gpu_steps.length > 0;
  const rate =
    !moved && typeof machines[0]?.credits_per_minute === "number"
      ? machines[0].credits_per_minute
      : typeof job?.credits_per_minute === "number"
        ? job.credits_per_minute
        : null;
  const billedMinutes = Math.max(1, billedSeconds / 60);
  return {
    test_frames: rendered ?? TEST_FRAMES,
    gpu: typeof job?.gpu === "string" ? job.gpu : null,
    first_frame_s: first,
    steady_s_per_frame: steady,
    procs,
    frames: total,
    render_minutes: Math.round((renderSeconds / 60) * 10) / 10,
    billed_minutes: Math.round(billedMinutes * 10) / 10,
    credits_per_minute: rate,
    credits: rate === null ? null : Math.round(billedMinutes * rate * 10) / 10,
    wall_per_frame: average !== null,
    start_up_s: startUp,
    fetch_s: fetch,
    idle_s: idle,
    encode_s: encode,
  };
}

/** The --test lines people read. */
export function testQuoteLines(q: TestQuote, frames: TestAsk): string[] {
  const size = q.gpu ? ` on ${q.gpu}` : "";
  const parts: string[] = [];
  if (q.first_frame_s !== null)
    parts.push(
      `first frame ${q.first_frame_s} s (it includes the BVH build or Eevee's shader compile)`,
    );
  if (q.steady_s_per_frame !== null)
    parts.push(
      q.first_frame_s !== null
        ? `then ${q.steady_s_per_frame} s per frame`
        : `${q.steady_s_per_frame} s per frame on average (this worker does not time the first frame apart)`,
    );
  if (q.procs > 1) parts.push(`${q.procs} Blender processes at once`);
  const cost =
    q.credits === null
      ? ""
      : `, about ${q.credits} credits at ${q.credits_per_minute} credits/min`;
  const lines = [
    `Test (${q.test_frames} frames${size}): ${parts.join(", ")}.`,
    `Estimate for frames ${frames.start}-${frames.end} (${q.frames} frames)${size}: about ${q.render_minutes} min of rendering and ${q.billed_minutes} min billed${cost}. An estimate from ${q.test_frames} frames: heavier frames later in the range change it, and waiting for a GPU is not billed.`,
  ];
  const segments = segmentsFor(q.frames, frames.chunk);
  const credits = (e: MachinesEstimate) =>
    e.credits === null ? "" : `, about ${e.credits} credits`;
  if (frames.machines && frames.machines > 1) {
    const e = machinesEstimate(q, frames.machines, frames.chunk);
    lines.push(
      `On ${e.machines} machines (--machines ${e.machines}): about ${e.minutes} min from the first GPU to the clip, ${e.billed_minutes} min billed${credits(e)}.${e.machines < frames.machines ? ` The range has only ${segments} segments, so no more than ${segments} machines help.` : ""}`,
    );
  }
  if (frames.within) {
    const e = machinesWithin(q, frames.within, frames.chunk);
    lines.push(
      e.fits
        ? `To finish within ${frames.within} min: --machines ${e.machines} (about ${e.minutes} min, ${e.billed_minutes} min billed${credits(e)}).`
        : `Not within ${frames.within} min: even ${e.machines} machines take about ${e.minutes} min (${e.billed_minutes} min billed${credits(e)}). A bigger GPU or fewer samples would.`,
    );
  }
  return lines;
}

/** --since: an ISO date or time, or a span back from now such as 2h, 3d or 1w. */
export function sinceOption(
  value: string | undefined,
  now = Date.now(),
): string | undefined {
  if (value === undefined) return undefined;
  const v = value.trim();
  const span = /^(\d+)\s*(m|min|h|d|w)$/i.exec(v);
  if (span) {
    const unit = (span[2] as string).toLowerCase();
    const minutes =
      Number(span[1]) *
      (unit === "w" ? 10080 : unit === "d" ? 1440 : unit === "h" ? 60 : 1);
    return new Date(now - minutes * 60_000).toISOString();
  }
  // A date, or a time without a zone, is this computer's local time; the server reads UTC.
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (date)
    return new Date(
      Number(date[1]),
      Number(date[2]) - 1,
      Number(date[3]),
    ).toISOString();
  if (/^\d{4}-\d{2}-\d{2}T/.test(v) && Number.isFinite(Date.parse(v)))
    return new Date(v).toISOString();
  throw new UsageError(
    `--since must be an ISO date or time (2026-11-29, 2026-11-29T10:00:00Z) or a span like 45m, 2h, 3d or 1w (got "${value}").`,
  );
}

/**
 * One size's Spot rate in `render prices`: "2.27 to 3.73" (Google's price differs by region), or the
 * one number a server from before that sends.
 */
export function spotRange(size: any): string | undefined {
  const from = size?.credits_per_minute_from;
  const upTo = size?.credits_per_minute_up_to ?? size?.credits_per_minute;
  if (typeof upTo !== "number") return undefined;
  return typeof from === "number" && from !== upTo
    ? `${from} to ${upTo}`
    : `${upTo}`;
}

/**
 * Whether the server asks for Spot together with a regular GPU (spot_after_seconds 0), or only
 * after a head start. Servers from before the field say it in spot_note.
 */
export function spotAtOnce(job: any): boolean {
  const after = job?.spot_after_seconds;
  if (typeof after === "number") return after <= 0;
  return (
    // "...a Spot GPU at once": a head-start note also ends "...can also take it at once".
    typeof job?.spot_note === "string" &&
    /a Spot GPU at once/.test(job.spot_note)
  );
}

/** A queued job that asks for a Spot GPU as well as a regular one (the server sends spot_note). */
export function askingSpot(job: any): boolean {
  return job?.status === "queued" && typeof job?.spot_note === "string";
}

/** What a job is doing, in a few words that never make a free wait sound billed. */
export function stateText(job: any): string {
  const status = String(job?.status ?? "unknown");
  const onSpot = job?.machine?.spot === true;
  if (status === "queued") {
    switch (job?.machine?.phase) {
      case "waiting":
        return askingSpot(job)
          ? "waiting for a free GPU, regular or Spot (not billed)"
          : "waiting for a free GPU (not billed)";
      case "starting":
        return onSpot
          ? "a Spot GPU is starting for queued jobs (billed)"
          : "a GPU is starting for queued jobs (billed)";
      case "idle":
        return "a machine is picking up queued work";
      case "rendering":
        return "waiting for one of your machines";
      default:
        return "queued";
    }
  }
  if (status === "running") {
    const segments = segmentsText(job);
    return `rendering${onSpot ? " on Spot" : ""}${segments ? ` (${segments})` : ""}`;
  }
  return status;
}

/**
 * A job's Spot rate: on a Spot machine, the machine's own; while it asks for one, "2.27 to 3.73"
 * (Google's price differs by region; servers before that send one number).
 */
export function spotRate(job: any): string | undefined {
  const upTo = job?.spot_credits_per_minute;
  if (typeof upTo !== "number") return undefined;
  const from = job?.spot_credits_per_minute_from;
  return typeof from === "number" && from !== upTo
    ? `${from} to ${upTo}`
    : `${upTo}`;
}

/** The Spot line of `render status`, or nothing for a job Spot does not concern. */
export function spotText(job: any): string | undefined {
  const reclaims = Number(job?.spot_reclaims ?? 0);
  const reclaimed =
    reclaims > 0
      ? `; Google reclaimed its Spot machine ${reclaims === 1 ? "once" : `${reclaims} times`}`
      : "";
  if (job?.spot === "never") return "off for this job";
  const r = spotRate(job);
  const rate = r ? ` (${r} credits per minute)` : "";
  if (job?.status === "running" && job?.machine?.spot === true)
    return `rendering on a Spot machine${rate}${reclaimed}`;
  if (askingSpot(job)) return `asking for a Spot GPU too${rate}${reclaimed}`;
  return reclaimed ? reclaimed.slice(2) : undefined;
}

const PHASE_WORDS: Record<string, string> = {
  rendering: "rendering",
  starting: "starting up",
  idle: "idle",
  waiting: "waiting for a GPU (not billed)",
  stopping: "switching off",
};

/** "1 rendering, 5 waiting for a GPU (not billed)": what a user's machines are doing. */
export function machinesDoing(machines: any[]): string {
  const counts = new Map<string, number>();
  for (const m of machines) {
    const phase =
      typeof m?.phase === "string" ? m.phase : String(m?.state ?? "");
    counts.set(phase, (counts.get(phase) ?? 0) + 1);
  }
  const order = Object.keys(PHASE_WORDS);
  const rank = (p: string) =>
    order.includes(p) ? order.indexOf(p) : order.length;
  return [...counts.entries()]
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([p, n]) => `${n} ${PHASE_WORDS[p] ?? p}`)
    .join(", ");
}

/** "6 machines: 1 rendering, 5 waiting for a GPU (not billed)". */
export function machinesSummary(machines: any[]): string {
  if (!machines.length) return "none";
  return `${machines.length} machine${machines.length === 1 ? "" : "s"}: ${machinesDoing(machines)}`;
}

function spentText(pair: any): string | undefined {
  if (typeof pair?.seconds !== "number" || typeof pair?.credits !== "number") {
    return undefined;
  }
  return `${Number(pair.credits.toFixed(2))} credits for ${formatDuration(pair.seconds)} of GPU time`;
}

/** Clear a live spinner line before printing a log line under it. */
function logLine(ctx: CommandContext, message: string): void {
  if (!ctx.out.json && process.stderr.isTTY) process.stderr.write("\r\x1b[2K");
  note(ctx.out, message);
}

async function uploadScene(
  ctx: CommandContext,
  uploadUrl: string,
  file: string,
  size: number,
): Promise<void> {
  const label = path.basename(file);
  const spin = spinner(ctx.out, `Uploading ${label}`);
  let lastLogged = -1;
  try {
    await uploadResumable(uploadUrl, file, {
      onProgress: (stored, total) => {
        const percent = Math.floor((stored / total) * 100);
        const text = `Uploading ${label}: ${formatBytes(stored)} of ${formatBytes(total)} (${percent}%)`;
        spin.update(text);
        // Without a terminal the spinner is silent, so log confirmed chunks.
        if (!process.stderr.isTTY && percent !== lastLogged) {
          lastLogged = percent;
          note(ctx.out, text);
        }
      },
    });
  } finally {
    spin.stop();
  }
  note(ctx.out, fmt.dim(ctx.out, `Uploaded ${label} (${formatBytes(size)}).`));
}

function stopHint(ctx: CommandContext): void {
  note(
    ctx.out,
    fmt.dim(
      ctx.out,
      `The GPU switches itself off ${IDLE_SHUTDOWN} after its last job. \`videodraft render stop\` switches off every machine on the account, other agents' included: run it only when the user asks.`,
    ),
  );
}

const OPEN = new Set(["queued", "running", "paused"]);
const RESUMABLE = new Set(["paused", "failed"]);

/**
 * A job id as given, or the job with that name (ignoring case): the newest one,
 * or for cancel and resume the one job it can act on. When two jobs of that
 * name qualify, it refuses rather than guess.
 */
export async function resolveJob(
  ctx: CommandContext,
  ref: string,
  purpose: "any" | "cancel" | "resume" = "any",
): Promise<string> {
  const given = ref.replace(/\s+/g, " ").trim();
  if (JOB_ID.test(given)) return given;
  if (!given) throw new UsageError("Give a job id (job_...) or a job name.");
  const result = await renderCall(
    ctx.client.callTool("cloud_render_list", { name: given, limit: 100 }),
  );
  const wanted = given.toLowerCase();
  const jobs: any[] = (Array.isArray(result?.jobs) ? result.jobs : [])
    .filter(
      (j: any) =>
        typeof j?.job_id === "string" &&
        typeof j?.name === "string" &&
        j.name.toLowerCase() === wanted,
    )
    .sort((a: any, b: any) =>
      String(b?.created_at ?? "").localeCompare(String(a?.created_at ?? "")),
    );
  if (!jobs.length) {
    throw new CliError(
      `No render job is named "${given}".`,
      EXIT.ERROR,
      "See your jobs and their names with: videodraft render list",
    );
  }
  const able =
    purpose === "cancel"
      ? jobs.filter((j) => OPEN.has(j.status))
      : purpose === "resume"
        ? jobs.filter((j) => RESUMABLE.has(j.status))
        : [];
  if (able.length > 1) {
    throw new CliError(
      `${able.length} jobs named "${given}" can be ${purpose === "cancel" ? "cancelled" : "resumed"}: ${able.map((j) => j.job_id).join(", ")}.`,
      EXIT.USAGE,
      `Pick one by its job id, e.g. videodraft render ${purpose} ${able[0].job_id}`,
    );
  }
  const job = able[0] ?? jobs[0];
  note(ctx.out, fmt.dim(ctx.out, `"${given}" is ${job.job_id}.`));
  return job.job_id;
}

/**
 * Why a job paused. The service sends `pause_reason`; servers without it only
 * have the error text, and before either existed every pause was for credits.
 */
export function pauseReason(job: any): "credits" | "daily_limit" | "user" {
  const reason = typeof job?.pause_reason === "string" ? job.pause_reason : "";
  if (reason === "daily_limit" || reason === "user") return reason;
  if (reason === "credits" || reason === "low_credits") return "credits";
  const text = typeof job?.error === "string" ? job.error : "";
  if (/daily/i.test(text)) return "daily_limit";
  if (/machine was stopped/i.test(text)) return "user";
  return "credits";
}

/** Poll until the job stops moving, then download the clip or fail with the right exit code. */
export async function waitAndDownload(
  ctx: CommandContext,
  jobId: string,
  out: string | undefined,
  extra: Record<string, unknown> = {},
  testRange?: TestAsk,
): Promise<void> {
  // Renders can run for hours: no time limit unless --wait-timeout is given.
  const intervalMs = ctx.flags.waitInterval ? ctx.intervalMs : RENDER_POLL_MS;
  const timeoutMs = ctx.flags.waitTimeout
    ? ctx.timeoutMs
    : Number.POSITIVE_INFINITY;
  const startedAt = Date.now();
  let label = jobLabel(jobId, extra.name);
  const spin = spinner(ctx.out, `${label}: waiting`);
  let last = "";
  let reassured = false;
  let spotSaid = false;
  let reclaims: number | null = null;
  let missingSaid = false;
  let moveSaid: string | null = null;
  let job: any;
  try {
    job = await pollRenderJob(ctx.client, jobId, {
      intervalMs,
      timeoutMs,
      onTick: (payload) => {
        label = jobLabel(jobId, payload?.name ?? extra.name);
        const state = stateText(payload);
        const cost =
          payload?.status === "running" ? costText(payload) : undefined;
        spin.update(
          `${label}: ${state}${cost ? ` · ${cost}` : ""} · ${formatDuration((Date.now() - startedAt) / 1000)}`,
        );
        if (state !== last) {
          last = state;
          logLine(ctx, `${label}: ${state}`);
        }
        // Say once, plainly, what Spot means when a job starts asking for it, and every time
        // Google reclaims a Spot machine from it.
        const seen = Number(payload?.spot_reclaims ?? 0);
        if (reclaims !== null && seen > reclaims) {
          logLine(
            ctx,
            `${label}: Google reclaimed its Spot machine. Finished segments are kept; the job continues on the next machine.`,
          );
        }
        reclaims = seen;
        // An auto job that ran out of memory moves up a size: say so as it happens.
        if (
          typeof payload?.gpu_note === "string" &&
          payload.gpu_note &&
          payload.gpu_note !== moveSaid
        ) {
          moveSaid = payload.gpu_note;
          logLine(
            ctx,
            `${label}: ${payload.gpu_note} Its finished segments are kept.`,
          );
        }
        // Missing files show after the first segment: warn once, the job carries on.
        const missing = missingText(payload);
        if (!missingSaid && missing) {
          missingSaid = true;
          logLine(ctx, `${label}: warning: ${missing}`);
        }
        // A job can also go straight to a Spot machine that is already on: say it then.
        const onSpot =
          payload?.status === "running" && payload?.machine?.spot === true;
        if (!spotSaid && (askingSpot(payload) || onSpot)) {
          spotSaid = true;
          const r = spotRate(payload);
          const rate = r ? ` at ${r} credits per minute` : "";
          logLine(
            ctx,
            fmt.dim(
              ctx.out,
              onSpot
                ? `${label}: it renders on a Spot machine${rate}. Google can reclaim it at any time, and the job then continues from its finished segments. Submit with --no-spot to use regular GPUs only.`
                : spotAtOnce(payload)
                  ? `${label}: it asks for a regular and a Spot GPU${rate} at once; the first GPU found takes the job. Google can reclaim a Spot machine at any time, and the job then continues from its finished segments. Submit with --no-spot to wait for a regular GPU only.`
                  : `${label}: no regular GPU yet, so it also asks for a Spot GPU${rate}; the first GPU found takes the job. Google can reclaim a Spot machine at any time, and the job then continues from its finished segments. Submit with --no-spot to wait for a regular GPU only.`,
            ),
          );
        }
        const queuedSeconds =
          typeof payload?.queued_seconds === "number"
            ? payload.queued_seconds
            : payload?.wait_seconds;
        if (
          !reassured &&
          payload?.status === "queued" &&
          payload?.machine?.phase === "waiting" &&
          typeof queuedSeconds === "number" &&
          queuedSeconds > REASSURE_AFTER_SECONDS
        ) {
          reassured = true;
          logLine(
            ctx,
            fmt.dim(
              ctx.out,
              `${label}: queued for ${formatDuration(queuedSeconds)}. Waiting for a GPU is not billed; at busy times it can take longer, and the job keeps its place.`,
            ),
          );
        }
      },
    });
  } finally {
    spin.stop();
  }

  const status = String(job?.status ?? "unknown");
  if (status === "paused") {
    if (pauseReason(job) === "credits") {
      throw new CliError(
        `Render ${jobId} paused: the account ran out of credits. Finished segments are kept.`,
        EXIT.CREDITS,
        `Top up at https://app.videodraft.ai/pricing, then run: videodraft render resume ${jobId}`,
        job,
      );
    }
    // The daily limit or a machine stop: not a billing problem, so not the credits exit code.
    const why =
      typeof job?.error === "string" && job.error
        ? job.error
        : "the Cloud render machine was stopped.";
    throw new CliError(
      `Render ${jobId} paused: ${why} Finished segments are kept.`,
      EXIT.ERROR,
      `Continue it with: videodraft render resume ${jobId}`,
      job,
    );
  }
  if (status === "failed") {
    const bigger =
      job?.gpu === "quarter" ? "half" : job?.gpu === "half" ? "full" : null;
    throw new CliError(
      `Render ${jobId} failed: ${job?.error ?? "unknown error"}`,
      EXIT.ERROR,
      outOfGpuMemory(job?.error) && bigger
        ? `The scene ran out of memory on ${job.gpu}. Submit it again with --gpu ${bigger} (or --gpu auto, which moves up by itself).`
        : `Retry its unfinished segments with: videodraft render resume ${jobId}`,
      job,
    );
  }
  if (status === "cancelled") {
    throw new CliError(
      `Render ${jobId} was cancelled.`,
      EXIT.ERROR,
      undefined,
      job,
    );
  }
  const clipUrl = job?.clip_url;
  if (typeof clipUrl !== "string" || !clipUrl) {
    throw new CliError(
      `Render ${jobId} finished without a clip_url.`,
      EXIT.ERROR,
      `Check it with: videodraft render status ${jobId}`,
      job,
    );
  }
  const file = await downloadUrl(
    clipUrl,
    renderOutputPath(out, jobId, clipUrl),
  );
  // --json hides the stderr hints, so the document carries the next step in
  // CLI terms instead of the server's MCP tool names.
  const quote = testRange ? testQuote(job, testRange) : null;
  const result = {
    ...job,
    ...extra,
    downloaded_files: [file],
    ...(testRange ? { test: testDocument(testRange, quote) } : {}),
    next_step: `The clip is saved. ${STOP_STEP}`,
  };
  emit(ctx.out, result, (o) => {
    process.stdout.write(`${clipUrl}\n`);
    note(o, fmt.dim(o, savedLine(file)));
    const cost = costText(job);
    if (cost) note(o, `${label}: ${cost}.`);
    const billed = billedText(job);
    const waited = waitedText(job);
    if (billed || waited) {
      note(
        o,
        fmt.dim(
          o,
          [billed ? `Billed ${billed}.` : "", waited ? `Waited ${waited}.` : ""]
            .filter(Boolean)
            .join(" "),
        ),
      );
    }
    for (const line of jobReport(job)) note(o, line);
    if (testRange) {
      if (quote)
        for (const line of testQuoteLines(quote, testRange)) note(o, line);
      else
        note(
          o,
          "The worker did not report frame times, so there is no estimate.",
        );
    }
  });
  stopHint(ctx);
}

/** --gpu as sent: auto unless a size is named. */
export function gpuOption(value: string | undefined): string {
  if (value === undefined) return DEFAULT_GPU;
  if (!GPU_CHOICES.includes(value)) {
    throw new UsageError(`--gpu must be ${GPU_CHOICES.join(", ")}.`);
  }
  return value;
}

/** The frames --test renders: the first few of the range. */
export function testFrames(frames: { start: number; end: number }): {
  start: number;
  end: number;
} {
  return {
    start: frames.start,
    end: Math.min(frames.end, frames.start + TEST_FRAMES - 1),
  };
}

/** A --test job's name: the given one plus " test", within 80 characters. */
export function testName(name: string): string {
  const chars = [...name];
  return chars.length > MAX_NAME - 5
    ? `${chars.slice(0, MAX_NAME - 5).join("")} test`
    : `${name} test`;
}

/** A packed .blend on this computer, checked before anything is uploaded. */
function sceneFile(scene: string): string {
  const file = path.resolve(scene);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new UsageError(`Scene file not found: ${file}`);
  }
  if (path.extname(file).toLowerCase() !== ".blend") {
    throw new UsageError(`Expected a .blend file: ${file}`);
  }
  if (fs.statSync(file).size === 0)
    throw new UsageError(`Scene file is empty: ${file}`);
  return file;
}

/** Hash a scene and upload it unless this exact file is already there. */
export async function prepareScene(
  ctx: CommandContext,
  file: string,
): Promise<{ sha: string; uploaded: boolean }> {
  const size = fs.statSync(file).size;
  const hashing = spinner(
    ctx.out,
    `Hashing ${path.basename(file)} (${formatBytes(size)})`,
  );
  let sha: string;
  try {
    sha = await fileSha256(file);
  } finally {
    hashing.stop();
  }
  const sceneUpload = await renderCall(
    ctx.client.callTool("cloud_render_upload_scene", { sha256: sha, size }),
  );
  if (sceneUpload?.exists === true) {
    note(
      ctx.out,
      fmt.dim(ctx.out, `Scene already uploaded (sha256 ${sha.slice(0, 12)}…).`),
    );
    return { sha, uploaded: false };
  }
  const uploadUrl = sceneUpload?.upload_url;
  if (typeof uploadUrl !== "string" || !uploadUrl) {
    throw new CliError(
      "cloud_render_upload_scene did not return an upload_url.",
    );
  }
  await uploadScene(ctx, uploadUrl, file, size);
  await renderCall(
    ctx.client.callTool("cloud_render_finalize_scene", { sha256: sha }),
  );
  return { sha, uploaded: true };
}

/** Read a stream to its end as text (render batch -). */
async function readAll(stream: NodeJS.ReadableStream): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString("utf8");
}

const BATCH_TERMINAL = new Set(["done", "failed", "cancelled", "paused"]);

/** render batch --wait: poll every job, 4 at a time, and download each clip as it finishes. */
async function waitForBatch(
  ctx: CommandContext,
  outcomes: SubmitOutcome[],
  out: string | undefined,
  files: Map<string, string>,
): Promise<void> {
  const intervalMs = ctx.flags.waitInterval ? ctx.intervalMs : 15_000;
  // Renders can run for hours: no time limit unless --wait-timeout is given.
  const deadline = ctx.flags.waitTimeout
    ? Date.now() + ctx.timeoutMs
    : Number.POSITIVE_INFINITY;
  // Several rows can share one job (the server folds identical renders into one).
  const open = new Map<string, SubmitOutcome[]>();
  for (const o of outcomes) {
    const id = o.job?.job_id;
    if (typeof id !== "string") continue;
    // A finished job found by a list lookup has no clip link yet: ask for it once.
    if (
      BATCH_TERMINAL.has(String(o.job.status)) &&
      (o.job.status !== "done" || o.job.clip_url)
    )
      continue;
    open.set(id, [...(open.get(id) ?? []), o]);
  }
  const seen = new Map<string, string>();
  const errors = new Map<string, number>();
  const settle = (id: string, job: any, error?: string) => {
    for (const o of open.get(id) ?? []) {
      if (job) o.job = job;
      if (error) o.error = error;
    }
    open.delete(id);
  };
  const said = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
  while (open.size) {
    const ids = Array.from(open.keys());
    for (let i = 0; i < ids.length; i += 4) {
      await Promise.all(
        ids.slice(i, i + 4).map(async (id) => {
          const rows = open.get(id) as SubmitOutcome[];
          let job: any;
          try {
            job = await ctx.client.callTool("cloud_render_status", {
              job_id: id,
            });
            errors.delete(id);
          } catch (error) {
            const n = (errors.get(id) ?? 0) + 1;
            errors.set(id, n);
            // Passing trouble is asked again; a refusal, or six failures in a row, ends this
            // row's wait without stopping the others.
            if (isTransientStatusError(error) && n < 6) return;
            settle(id, null, `status unavailable: ${said(error)}`);
            return;
          }
          for (const o of rows) o.job = job;
          const state = stateText(job);
          if (seen.get(id) !== state) {
            seen.set(id, state);
            logLine(
              ctx,
              `line ${rows.map((o) => o.row.line).join(", ")} ${jobLabel(id, job?.name)}: ${state}`,
            );
          }
          if (!BATCH_TERMINAL.has(String(job?.status))) return;
          if (job?.status === "done" && typeof job?.clip_url === "string") {
            try {
              // --out is always a folder here: one clip per job.
              const saved = await downloadUrl(
                job.clip_url,
                path.join(
                  out ?? DEFAULT_OUT_DIR,
                  `${id}.${extFromUrl(job.clip_url, "mp4")}`,
                ),
              );
              files.set(id, saved.path);
            } catch (error) {
              settle(id, job, `download failed: ${said(error)}`);
              return;
            }
          }
          settle(id, job);
        }),
      );
    }
    if (open.size && Date.now() > deadline) {
      for (const id of Array.from(open.keys()))
        settle(
          id,
          null,
          "still running when --wait-timeout ran out; check it with render status",
        );
      break;
    }
    if (open.size) await new Promise((r) => setTimeout(r, intervalMs));
  }
}

export function registerRenderCommands(program: Command): void {
  const render = program
    .command("render")
    .description("Cloud render: render Blender scenes on a cloud GPU");

  render
    .command("blender <scene>")
    .description(
      "Render a packed .blend on your cloud GPU and download the MP4 (waits by default)",
    )
    .requiredOption(
      "--frames <range>",
      "frames to render, e.g. 1-240 (inclusive)",
    )
    .option(
      "--name <name>",
      "a label for the job, up to 80 characters (default: the scene's file name and the frames); status, wait, cancel and resume take it instead of the job id",
    )
    .option(
      "--fps <n>",
      `output frame rate, 1-${MAX_FPS} (default: the scene's own)`,
    )
    .option(
      "--chunk <n>",
      "frames per segment; finished segments survive a pause",
    )
    .option("--procs <n>", "Blender processes in parallel on the GPU, 1-4")
    .option(
      "--gpu <size>",
      "GPU size from `render prices`: auto (default: half, 48 GB, moving to full by itself if the scene runs out of memory); full (96 GB, fastest); half (48 GB) or quarter (24 GB, cheapest), which never move",
    )
    .option("--blender <version>", "Blender version: 5.2 (default) or 4.5")
    .option(
      "--no-spot",
      "wait for a regular GPU only; by default a job asks for a regular and a Spot GPU at once (Google's own Spot price, never more than the regular rate; Google can reclaim it, and the job then continues on another machine)",
    )
    .option(
      "--machines <n>",
      "machines rendering this one job at once, 1-8 (default 1): each takes the next segment and one joins the clip, so a long range finishes in about 1/n of the time; each machine is billed and counts toward your GPU limit",
    )
    .option(
      "--test",
      `render the first ${TEST_FRAMES} frames of --frames as a normal paid job, then print the first frame's time, the steady time per frame and an estimate for the whole range`,
    )
    .option(
      "--within <minutes>",
      "with --test: also say how many machines (--machines) would finish the whole range within this many minutes",
    )
    .option(
      "--out <path>",
      "directory or file for the clip (default media/renders/<job_id>.mp4)",
    )
    .option("--no-wait", "submit and print the job id without waiting")
    .action(async function (this: Command, scene: string) {
      const opts = this.opts<{
        frames: string;
        name?: string;
        fps?: string;
        chunk?: string;
        procs?: string;
        blender?: string;
        gpu?: string;
        spot: boolean;
        machines?: string;
        test?: boolean;
        within?: string;
        out?: string;
        wait: boolean;
      }>();
      const frames = parseFrameRange(opts.frames);
      const machines = positiveInt(opts.machines, "--machines", 8);
      const within = positiveInt(opts.within, "--within", 10_000);
      if (within !== undefined && !opts.test) {
        throw new UsageError("--within goes with --test.");
      }
      const given = jobNameOption(opts.name);
      const fps = positiveInt(opts.fps, "--fps", MAX_FPS);
      const chunk = positiveInt(opts.chunk, "--chunk");
      const procs = positiveInt(opts.procs, "--procs", 4);
      const gpu = gpuOption(opts.gpu);
      if (
        opts.blender !== undefined &&
        !BLENDER_VERSIONS.includes(opts.blender)
      ) {
        throw new UsageError(
          `--blender must be ${BLENDER_VERSIONS.join(" or ")}.`,
        );
      }
      if (opts.test && !opts.wait) {
        throw new UsageError(
          "--test waits for its frames to quote the whole range: leave out --no-wait.",
        );
      }
      const file = sceneFile(scene);
      const rendered = opts.test ? testFrames(frames) : frames;
      const name = given
        ? opts.test
          ? testName(given)
          : given
        : opts.test
          ? testName(defaultJobName(file, rendered))
          : defaultJobName(file, rendered);
      const ctx = buildContext(this);
      const { sha, uploaded } = await prepareScene(ctx, file);

      const submitted = await submitJob(
        ctx,
        compact({
          scene_sha: sha,
          start: rendered.start,
          end: rendered.end,
          fps,
          chunk,
          procs,
          blender_version: opts.blender,
          gpu,
          name,
          // Only the opt-out is sent: the server decides where Spot is offered.
          spot: opts.spot === false ? "never" : undefined,
          // A --test job renders its few frames on one machine; --machines shapes its quote.
          machines: opts.test ? undefined : machines,
        }),
      );
      const jobId = submitted?.job_id;
      if (typeof jobId !== "string" || !jobId) {
        throw new CliError("cloud_render_submit did not return a job_id.");
      }
      // Older servers do not keep names; say only what the server kept.
      const kept = typeof submitted?.name === "string" ? submitted.name : null;
      const label = jobLabel(jobId, kept);
      const rate = submitted?.credits_per_minute;
      note(
        ctx.out,
        `Submitted ${label}: frames ${rendered.start}-${rendered.end}${typeof submitted?.segments === "number" ? `, ${submitted.segments} segment${submitted.segments === 1 ? "" : "s"}` : ""}${gpuText(submitted) ? ` on ${gpuText(submitted)}` : ""}${opts.test ? `, a test for frames ${frames.start}-${frames.end}` : ""}.`,
      );
      if (typeof submitted?.gpu_auto_note === "string") {
        note(ctx.out, fmt.dim(ctx.out, submitted.gpu_auto_note));
      }
      if (typeof submitted?.machines_note === "string") {
        note(ctx.out, fmt.dim(ctx.out, submitted.machines_note));
      }
      note(
        ctx.out,
        fmt.dim(
          ctx.out,
          `Waiting for a GPU is not billed. Once Google hands one over (usually within 10 minutes, longer at busy times), it bills ${typeof rate === "number" ? `${rate} credits per GPU-minute, ` : ""}per second.`,
        ),
      );
      if (typeof submitted?.spot_note === "string") {
        note(ctx.out, fmt.dim(ctx.out, `Spot: ${submitted.spot_note}`));
      } else if (submitted?.spot === "never") {
        note(
          ctx.out,
          fmt.dim(
            ctx.out,
            "Spot is off for this job: it waits for a regular GPU.",
          ),
        );
      }
      const extra: Record<string, unknown> = {
        scene_sha: sha,
        uploaded,
        name: kept,
      };
      if (!opts.wait) {
        const ref = kept ?? jobId;
        const result = {
          ...submitted,
          ...extra,
          next_step: `Wait for it with: videodraft render wait ${jobId}. ${WAIT_NOTE} ${STOP_STEP}`,
        };
        emit(ctx.out, result, (o) => {
          process.stdout.write(`${jobId}\n`);
          note(
            o,
            fmt.dim(
              o,
              `Wait for it with: videodraft render wait ${ref.includes(" ") ? `"${ref}"` : ref}`,
            ),
          );
        });
        return;
      }
      await waitAndDownload(
        ctx,
        jobId,
        opts.out,
        extra,
        opts.test ? { ...frames, machines, within, chunk } : undefined,
      );
    });

  render
    .command("batch <file>")
    .description(
      "Submit many renders from a file (- reads stdin): one per line, `scene, frames, name, gpu, machines` (all but scene and frames optional)",
    )
    .option(
      "--session <name>",
      "scenes are .blend paths inside this Cloud session (nothing is uploaded from this computer)",
    )
    .option(
      "--gpu <size>",
      "GPU size for lines that name none: auto (default), full, half or quarter",
    )
    .option("--no-spot", "wait for regular GPUs only")
    .option(
      "--machines <n>",
      "machines per job for lines that name none, 1-8 (default 1)",
    )
    .option("--blender <version>", "Blender version: 5.2 (default) or 4.5")
    .option(
      "--fps <n>",
      `output frame rate, 1-${MAX_FPS} (default: the scene's own)`,
    )
    .option("--chunk <n>", "frames per segment")
    .option("--procs <n>", "Blender processes in parallel on the GPU, 1-4")
    .option("--concurrency <n>", "submits at once, 1-8 (default 4)")
    .option(
      "--queue-wait <minutes>",
      "how long a line may wait for room while 100 of your jobs are queued (default 180)",
    )
    .option("--wait", "wait for every job, then download the clips")
    .option(
      "--out <dir>",
      "with --wait: the folder for the clips (default media/renders)",
    )
    .action(async function (this: Command, input: string) {
      const opts = this.opts<{
        session?: string;
        gpu?: string;
        spot: boolean;
        machines?: string;
        blender?: string;
        fps?: string;
        chunk?: string;
        procs?: string;
        concurrency?: string;
        queueWait?: string;
        wait?: boolean;
        out?: string;
      }>();
      const defaultGpu = gpuOption(opts.gpu);
      const defaultMachines = positiveInt(opts.machines, "--machines", 8);
      const fps = positiveInt(opts.fps, "--fps", MAX_FPS);
      const chunk = positiveInt(opts.chunk, "--chunk");
      const procs = positiveInt(opts.procs, "--procs", 4);
      const concurrency =
        positiveInt(opts.concurrency, "--concurrency", 8) ?? 4;
      const queueWaitMs =
        (positiveInt(opts.queueWait, "--queue-wait", 1440) ?? 180) * 60_000;
      if (
        opts.blender !== undefined &&
        !BLENDER_VERSIONS.includes(opts.blender)
      ) {
        throw new UsageError(
          `--blender must be ${BLENDER_VERSIONS.join(" or ")}.`,
        );
      }
      const text =
        input === "-"
          ? await readAll(process.stdin)
          : (() => {
              if (!fs.existsSync(input))
                throw new UsageError(`Batch file not found: ${input}`);
              return fs.readFileSync(input, "utf8");
            })();
      const rows = parseBatch(text, {
        gpus: GPU_CHOICES,
        nameOk: (n) => jobNameOption(n) as string,
      });
      // Local scenes are paths from the current folder, checked before anything is uploaded.
      for (const row of rows) {
        if (!opts.session) row.scene = sceneFile(row.scene);
      }
      // Default names: the file name and frames, with its folder when two files share a name,
      // so each line's job can be told apart in render list and in a lost-reply lookup.
      const byStem = new Map<string, Set<string>>();
      for (const row of rows) {
        const stem = path.basename(row.scene);
        byStem.set(stem, (byStem.get(stem) ?? new Set()).add(row.scene));
      }
      for (const row of rows) {
        if (row.name) continue;
        const shared = (byStem.get(path.basename(row.scene))?.size ?? 0) > 1;
        const label = shared
          ? `${path.basename(path.dirname(row.scene))}_${path.basename(row.scene)}`
          : row.scene;
        row.name = defaultJobName(label, row);
      }
      const gpuFor = (row: BatchRow) => row.gpu ?? defaultGpu;
      const dupes = duplicateRows(rows, gpuFor);
      if (dupes.length) {
        throw new UsageError(
          `The batch renders some frames twice, which would come back as one job:\n  ${dupes.join("\n  ")}`,
        );
      }
      const ctx = buildContext(this);
      const startedAt = Date.now();
      // Only this batch's jobs: made since it began (older servers ignore since; rowJob checks).
      const since = new Date(startedAt - 60_000).toISOString();
      const listNamed = async (name: string): Promise<any[]> => {
        const r = await renderCall(
          ctx.client.callTool("cloud_render_list", { name, since, limit: 100 }),
        );
        return Array.isArray(r?.jobs) ? r.jobs : [];
      };

      // Each scene once: uploaded from here, or made a render scene from the session.
      const shas = new Map<string, string>();
      for (const scene of Array.from(new Set(rows.map((r) => r.scene)))) {
        if (opts.session) {
          const r = await renderCall(
            ctx.client.callTool("cloud_session", {
              action: "scene",
              session: opts.session,
              path: scene,
            }),
          );
          if (typeof r?.scene_sha !== "string")
            throw new CliError(
              `cloud_session scene returned no scene_sha for ${scene}.`,
            );
          shas.set(scene, r.scene_sha);
        } else {
          shas.set(scene, (await prepareScene(ctx, scene)).sha);
        }
      }
      const shaFor = (row: BatchRow) => shas.get(row.scene);
      const sameFiles = duplicateScenes(rows, gpuFor, shaFor);
      if (sameFiles.length) {
        throw new UsageError(
          `The batch renders some frames twice, which would come back as one job:\n  ${sameFiles.join("\n  ")}`,
        );
      }

      note(
        ctx.out,
        `Submitting ${rows.length} render${rows.length === 1 ? "" : "s"}, ${Math.min(concurrency, rows.length)} at a time.`,
      );
      let fallback = false;
      const outcomes: SubmitOutcome[] = await submitRows(
        rows,
        async (row) => {
          const reply = await submitJob(
            ctx,
            compact({
              scene_sha: shas.get(row.scene),
              start: row.start,
              end: row.end,
              fps,
              chunk,
              procs,
              blender_version: opts.blender,
              gpu: gpuFor(row),
              name: row.name,
              spot: opts.spot === false ? "never" : undefined,
              machines: row.machines ?? defaultMachines,
            }),
            true,
          );
          if (reply?.gpu_auto_fallback) fallback = true;
          return reply;
        },
        {
          concurrency,
          queueWaitMs,
          lookup: async (row) =>
            rowJob(
              row,
              await listNamed(row.name ?? ""),
              startedAt,
              gpuFor,
              shaFor(row),
            ),
          onWait: (row, why, ms) =>
            logLine(
              ctx,
              fmt.dim(
                ctx.out,
                why === "queue_full"
                  ? `line ${row.line}: 100 of your jobs are already queued; trying again in ${formatDuration(ms / 1000)} (waiting is not billed).`
                  : `line ${row.line}: the server did not answer; trying again in ${formatDuration(ms / 1000)} (a retry never starts a second copy).`,
              ),
            ),
          onDone: (o) =>
            logLine(
              ctx,
              o.job
                ? `line ${o.row.line}: ${o.job.job_id} (${o.job.status ?? "queued"}${o.already ? ", already submitted" : ""})`
                : `line ${o.row.line}: no job: ${o.error}`,
            ),
        },
      );
      if (fallback)
        note(
          ctx.out,
          fmt.dim(
            ctx.out,
            "This server does not offer --gpu auto yet, so those jobs use its default size (full).",
          ),
        );
      // Every range must have a job: one whose reply was lost may still have been queued.
      await findLostJobs(outcomes, listNamed, startedAt, gpuFor, shaFor);

      const files = new Map<string, string>();
      if (opts.wait) await waitForBatch(ctx, outcomes, opts.out, files);

      const report = outcomes.map((o) => ({
        line: o.row.line,
        scene: o.row.scene,
        frames: `${o.row.start}-${o.row.end}`,
        name: o.row.name ?? null,
        gpu: o.job?.gpu ?? gpuFor(o.row),
        gpu_auto: o.job?.gpu_auto === true,
        job_id: o.job?.job_id ?? null,
        status: o.job?.status ?? "not submitted",
        ...(o.already ? { already_submitted: true } : {}),
        ...(o.error ? { error: o.error } : {}),
        ...(o.job?.job_id && files.has(o.job.job_id)
          ? { file: files.get(o.job.job_id) }
          : {}),
      }));
      const missing = report.filter((r) => !r.job_id).length;
      const failed = report.filter((r) =>
        ["failed", "cancelled", "paused"].includes(String(r.status)),
      ).length;
      emit(
        ctx.out,
        {
          rows: report,
          submitted: report.length - missing,
          missing,
          next_step: opts.wait
            ? `Every job has finished. ${STOP_STEP}`
            : `Follow them with: videodraft render list --since ${new Date(startedAt - 60_000).toISOString()}. ${WAIT_NOTE}`,
        },
        (o) => {
          table(
            o,
            [
              "line",
              "frames",
              "name",
              "gpu",
              "job_id",
              "status",
              ...(opts.wait ? ["clip"] : []),
            ],
            report.map((r) => [
              String(r.line),
              r.frames,
              String(r.name ?? ""),
              gpuText({ gpu: r.gpu, gpu_auto: r.gpu_auto }) ?? "",
              String(r.job_id ?? "-"),
              r.error && !r.job_id
                ? `not submitted: ${r.error}`
                : r.error
                  ? `${r.status}: ${r.error}`
                  : String(r.status),
              ...(opts.wait ? [String(r.file ?? "")] : []),
            ]),
          );
          note(
            o,
            `${report.length - missing} of ${report.length} ranges have a job${missing ? `; ${missing} have none (see the table)` : ""}.`,
          );
          if (!opts.wait)
            note(
              o,
              fmt.dim(
                o,
                `${WAIT_NOTE} Follow them with: videodraft render list --since ${new Date(startedAt - 60_000).toISOString()}`,
              ),
            );
        },
      );
      // A credit refusal keeps the credits exit code (4), as for one render.
      if (outcomes.some((o) => o.credits)) process.exitCode = EXIT.CREDITS;
      else if (missing || failed || outcomes.some((o) => o.error))
        process.exitCode = EXIT.ERROR;
    });

  render
    .command("wait <job>")
    .description(
      "Wait for a render job (its id or name), then download its MP4",
    )
    .option(
      "--out <path>",
      "directory or file for the clip (default media/renders/<job_id>.mp4)",
    )
    .action(async function (this: Command, ref: string) {
      const ctx = buildContext(this);
      const jobId = await resolveJob(ctx, ref);
      await waitAndDownload(ctx, jobId, this.opts<{ out?: string }>().out);
    });

  render
    .command("status <job>")
    .description("Show a render job (its id or name) once, without waiting")
    .action(async function (this: Command, ref: string) {
      const ctx = buildContext(this);
      const jobId = await resolveJob(ctx, ref);
      const job = await renderCall(
        ctx.client.callTool("cloud_render_status", { job_id: jobId }),
      );
      emit(ctx.out, job, (o) => {
        const open = job?.status === "queued" || job?.status === "running";
        kv(o, [
          ["job", job?.job_id ?? jobId],
          ["name", job?.name],
          ["status", job?.status],
          ["now", open ? job?.message : undefined],
          ["gpu", gpuText(job)],
          ["moved", job?.gpu_note],
          [
            "frames",
            job?.start !== undefined ? `${job.start}-${job.end}` : undefined,
          ],
          ["segments", segmentsText(job)],
          ["spot", spotText(job)],
          ["machine", ranOnText(job)],
          ["machines", machinesText(job)],
          [
            "gpu memory",
            memoryText(job) ? `${memoryText(job)} at most` : undefined,
          ],
          ["warning", missingText(job)],
          ["waited", waitedText(job)],
          ["cost", costText(job)],
          ["billed", billedText(job)],
          ["attempts", job?.attempts],
          ["error", job?.error],
          ["created", job?.created_at],
          ["finished", job?.finished_at],
          ["clip", job?.clip_url],
        ]);
        // The "now" line already says what a queued or running job is doing.
        if (job?.next_step && !open) note(o, fmt.dim(o, String(job.next_step)));
        if (
          job?.status === "done" &&
          job?.gpu_auto === true &&
          job?.gpu === "half"
        )
          note(o, fmt.dim(o, AUTO_HALF_HINT));
      });
    });

  render
    .command("list")
    .description("List recent render jobs: open ones first, then newest")
    .option("--limit <n>", "maximum jobs (default 20, at most 100)")
    .option("--name <name>", "only jobs with this name")
    .option(
      "--name-prefix <prefix>",
      "only jobs whose name starts with this (ignoring case), with totals of jobs, GPU time and credits over all of them",
    )
    .option(
      "--since <when>",
      "only jobs made since then: an ISO date or time (2026-11-29), or a span back from now (45m, 2h, 3d, 1w)",
    )
    .option(
      "--offset <n>",
      "skip this many jobs: the next page starts at the offset the last one printed (a job that finishes or is submitted between pages can move, so a page can repeat or skip one)",
    )
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const opts = this.opts<{
        limit?: string;
        name?: string;
        namePrefix?: string;
        since?: string;
        offset?: string;
      }>();
      const limit = positiveInt(opts.limit, "--limit", 100);
      const since = sinceOption(opts.since);
      const offset =
        opts.offset === undefined || opts.offset.trim() === "0"
          ? undefined
          : positiveInt(opts.offset, "--offset");
      const name =
        opts.name === undefined
          ? undefined
          : opts.name.replace(/\s+/g, " ").trim() || undefined;
      const namePrefix =
        opts.namePrefix === undefined
          ? undefined
          : opts.namePrefix.replace(/\s+/g, " ").trimStart() || undefined;
      const result = await renderCall(
        ctx.client.callTool(
          "cloud_render_list",
          compact({ limit, name, since, offset, name_prefix: namePrefix }),
        ),
      );
      let jobs: any[] = Array.isArray(result?.jobs) ? result.jobs : [];
      // A server from before paging ignores since and offset: apply since here, and say that
      // the offset was not used rather than show the first page again as if it were the next.
      const paged = result && "next_offset" in result;
      if (since && !paged) {
        const from = Date.parse(since);
        jobs = jobs.filter(
          (j) => Date.parse(String(j?.created_at ?? "")) >= from,
        );
      }
      if (offset && !paged) {
        note(
          ctx.out,
          fmt.dim(
            ctx.out,
            "This server does not page job lists yet, so --offset was not applied: these are the first jobs.",
          ),
        );
      }
      // An older server ignores the filter; apply it here too.
      if (name) {
        jobs = jobs.filter(
          (j) =>
            typeof j?.name === "string" &&
            j.name.toLowerCase() === name.toLowerCase(),
        );
      }
      // A server from before name prefixes ignores it: filter here, after every other filter, and
      // total only what is shown.
      const totals = namePrefix ? prefixTotals(result, jobs, namePrefix) : null;
      if (namePrefix && !result?.totals) {
        jobs = totals?.jobs ?? jobs;
      }
      const machines: any[] = Array.isArray(result?.machines)
        ? result.machines
        : [];
      emit(
        ctx.out,
        name || (since && !paged) || (namePrefix && !result?.totals)
          ? {
              ...result,
              jobs,
              ...(totals && !result?.totals
                ? { totals: { ...totals.sum, scope: "page" } }
                : {}),
            }
          : result,
        (o) => {
          if (jobs.length === 0) {
            note(
              o,
              name
                ? `No render job is named "${name}".`
                : "No render jobs yet.",
            );
          } else {
            table(
              o,
              [
                "job_id",
                "name",
                "status",
                "gpu",
                "frames",
                "segments",
                "cost",
                "created",
              ],
              jobs.map((job) => [
                String(job?.job_id ?? ""),
                String(job?.name ?? ""),
                String(job?.status ?? ""),
                gpuText(job) ?? "",
                job?.start !== undefined ? `${job.start}-${job.end}` : "",
                segmentsText(job) ?? "",
                listCost(job),
                String(job?.created_at ?? "").slice(0, 19),
              ]),
            );
          }
          if (totals) note(o, totalsText(totals.sum, totals.pageOnly));
          if (machines.length)
            note(
              o,
              fmt.dim(o, `Your machines now: ${machinesDoing(machines)}.`),
            );
          if (typeof result?.next_offset === "number") {
            const again = [
              "videodraft render list",
              opts.limit ? `--limit ${limit}` : "",
              name ? `--name "${name}"` : "",
              namePrefix ? `--name-prefix "${namePrefix}"` : "",
              opts.since ? `--since ${since}` : "",
              `--offset ${result.next_offset}`,
            ]
              .filter(Boolean)
              .join(" ");
            note(o, fmt.dim(o, `More jobs: ${again}`));
          }
        },
      );
    });

  render
    .command("cancel <job>")
    .description(
      "Cancel a queued or running render job, by id or name (finished segments are kept)",
    )
    .action(async function (this: Command, ref: string) {
      const ctx = buildContext(this);
      const jobId = await resolveJob(ctx, ref, "cancel");
      const result = await renderCall(
        ctx.client.callTool("cloud_render_cancel", { job_id: jobId }),
      );
      // What the job cost, so a cancel never leaves "did that cost me?" open. Best effort.
      let job: any = null;
      try {
        job = await ctx.client.callTool("cloud_render_status", {
          job_id: jobId,
        });
      } catch {
        job = null;
      }
      const cost = job?.cost;
      emit(
        ctx.out,
        cost
          ? { ...result, cost, wait_seconds: job?.wait_seconds ?? null }
          : result,
        (o) => {
          note(
            o,
            `${jobLabel(jobId, job?.name)}: ${result?.status ?? "cancel requested"}`,
          );
          const noFinalJobCharge =
            cost?.final === true &&
            cost?.credits === 0 &&
            cost?.gpu_seconds === 0;
          if (typeof cost?.credits === "number") {
            note(
              o,
              fmt.dim(
                o,
                noFinalJobCharge
                  ? "Job cost: 0 credits. Machine charges not assigned to a job appear in `videodraft render machine`."
                  : `Cost: ${costText(job)}.`,
              ),
            );
          }
          stopHint(ctx);
        },
      );
    });

  render
    .command("resume <job>")
    .description(
      "Queue a paused or failed render job again, by id or name (paid)",
    )
    .action(async function (this: Command, ref: string) {
      const ctx = buildContext(this);
      const jobId = await resolveJob(ctx, ref, "resume");
      const result = await renderCall(
        ctx.client.callTool("cloud_render_resume", { job_id: jobId }),
      );
      emit(ctx.out, result, (o) => {
        note(
          o,
          `${jobLabel(jobId, result?.name)}: ${result?.status ?? "queued"}`,
        );
        note(
          o,
          fmt.dim(
            o,
            `${WAIT_NOTE} Wait for it with: videodraft render wait ${jobId}`,
          ),
        );
      });
    });

  render
    .command("machine")
    .description(
      "Show your cloud GPU machines: what each is doing, what you pay now, and what you spent",
    )
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const machine = await renderCall(
        ctx.client.callTool("cloud_render_machine", {}),
      );
      emit(ctx.out, machine, (o) => {
        const machines: any[] = Array.isArray(machine?.machines)
          ? machine.machines
          : [];
        const phased = machines.some((m) => typeof m?.phase === "string");
        const now =
          typeof machine?.billing_credits_per_minute === "number"
            ? machine.billing_credits_per_minute
            : machine?.credits_per_minute;
        kv(o, [
          ["machines", machinesSummary(machines)],
          [
            "billing now",
            typeof now === "number"
              ? now > 0
                ? `${now} credits per minute`
                : "nothing"
              : undefined,
          ],
          [
            "spent (24h)",
            spentText(machine?.billed_24h) ??
              (typeof machine?.gpu_seconds_24h === "number"
                ? `${formatDuration(machine.gpu_seconds_24h)} of GPU time`
                : undefined),
          ],
          [
            "spent (all time)",
            spentText(machine?.billed_all_time) ??
              (typeof machine?.billed_seconds === "number"
                ? `${formatDuration(machine.billed_seconds)}${typeof machine?.billed_credits === "number" ? `, ${Number(machine.billed_credits.toFixed(2))} credits` : ""}`
                : undefined),
          ],
          [
            "balance",
            typeof machine?.balance === "number"
              ? `${machine.balance} credits`
              : undefined,
          ],
        ]);
        if (machines.length) {
          table(
            o,
            [
              "machine",
              "gpu",
              phased ? "status" : "state",
              "zone",
              "job",
              "credits/min",
            ],
            machines.map((m) => [
              String(m?.name ?? ""),
              String(m?.gpu ?? ""),
              (phased
                ? (PHASE_WORDS[m?.phase] ?? String(m?.phase ?? ""))
                : String(m?.state ?? "")) + (m?.spot === true ? " (Spot)" : ""),
              String(m?.zone ?? ""),
              // The last job of an idle machine is history, not what it does now.
              !phased || m?.phase === "rendering"
                ? String(m?.job_id ?? "")
                : "",
              m?.billing === false
                ? "not billed"
                : m?.credits_per_minute === null ||
                    m?.credits_per_minute === undefined
                  ? ""
                  : String(m.credits_per_minute),
            ]),
          );
        }
        if (!machines.length || machines.some((m) => m?.billing === false)) {
          note(o, fmt.dim(o, WAIT_NOTE));
        }
        if (typeof machine?.spot_note === "string") {
          note(o, fmt.dim(o, `Spot: ${machine.spot_note}`));
        }
      });
    });

  render
    .command("stop")
    .description(
      "Switch every cloud GPU machine on your account off now, other agents' too (sessions save first)",
    )
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const result = await renderCall(
        ctx.client.callTool("cloud_render_stop", {}),
      );
      emit(ctx.out, result, (o) => {
        kv(o, [
          ["state", result?.state],
          [
            "spent (all time)",
            typeof result?.billed_seconds === "number"
              ? `${formatDuration(result.billed_seconds)}${typeof result?.billed_credits === "number" ? `, ${Number(result.billed_credits.toFixed(2))} credits` : ""}`
              : undefined,
          ],
        ]);
      });
    });

  render
    .command("prices")
    .description("Show the live Cloud render prices for each GPU size")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const prices = await renderCall(
        ctx.client.callTool("cloud_render_prices", {}),
      );
      emit(ctx.out, prices, (o) => {
        const gpus: any[] = Array.isArray(prices?.gpus) ? prices.gpus : [];
        if (gpus.length) {
          // Spot rates per size, from the sizes Spot can be asked for today.
          const spotSizes: any[] = Array.isArray(prices?.spot?.sizes)
            ? prices.spot.sizes
            : [];
          const spotCell = (id: string) => {
            const x = spotSizes.find((y) => y?.gpu === id);
            return x ? (spotRange(x) ?? "") : "";
          };
          // Cloud sessions: the same machines with a bigger disk (servers before that send none).
          const sessions = gpus.some(
            (g) => typeof g?.session_credits_per_minute === "number",
          );
          table(
            o,
            [
              "gpu",
              "name",
              "memory",
              "credits/min",
              "usd/hour",
              ...(sessions ? ["session credits/min"] : []),
              ...(spotSizes.length ? ["spot credits/min"] : []),
            ],
            gpus.map((g) => [
              String(g?.id ?? ""),
              String(g?.name ?? ""),
              typeof g?.vram_gb === "number" ? `${g.vram_gb} GB` : "",
              String(g?.credits_per_minute ?? ""),
              typeof g?.usd_per_hour === "number" ? `$${g.usd_per_hour}` : "",
              ...(sessions
                ? [String(g?.session_credits_per_minute ?? "")]
                : []),
              ...(spotSizes.length ? [spotCell(String(g?.id))] : []),
            ]),
          );
          if (prices?.choosing) note(o, fmt.dim(o, String(prices.choosing)));
        } else {
          // Servers from before GPU sizes: one price.
          kv(o, [
            ["gpu", prices?.gpu],
            [
              "price",
              typeof prices?.credits_per_minute === "number"
                ? `${prices.credits_per_minute} credits per GPU-minute`
                : undefined,
            ],
          ]);
        }
        const spot = prices?.spot;
        if (spot && Array.isArray(spot.sizes) && spot.sizes.length) {
          const rates = spot.sizes
            .map((x: any) => `${x?.gpu} ${spotRange(x) ?? ""}`)
            .join(", ");
          note(
            o,
            `Spot fallback: ${rates} credits/min${typeof spot.after_minutes === "number" ? `, after ${spot.after_minutes} minutes without a regular GPU` : ""}.`,
          );
          if (typeof spot.pricing === "string")
            note(o, fmt.dim(o, String(spot.pricing)));
          if (typeof spot.note === "string") note(o, fmt.dim(o, spot.note));
        } else if (spot && typeof spot.credits_per_minute === "number") {
          // Servers from before Spot per size: one rate.
          note(
            o,
            `Spot fallback: ${spot.credits_per_minute} credits/min${Array.isArray(spot.gpus) ? ` on ${spot.gpus.join(", ")}` : ""}${typeof spot.regions === "number" ? `, ${spot.regions} regions` : ""}.`,
          );
          if (typeof spot.note === "string") note(o, fmt.dim(o, spot.note));
        }
        note(
          o,
          fmt.dim(
            o,
            `Billed per second while a machine is on; waiting for a GPU is not billed. A machine switches itself off ${IDLE_SHUTDOWN} after its last job.`,
          ),
        );
      });
    });
}

/**
 * The totals for `render list --name-prefix`: the server's, over every matching job, or for a
 * server from before them the jobs on this page whose name starts with the prefix.
 */
export function prefixTotals(
  result: any,
  jobs: any[],
  prefix: string,
): {
  sum: { jobs: number; gpu_seconds: number; credits: number };
  jobs: any[];
  pageOnly: boolean;
} {
  const t = result?.totals;
  if (t && typeof t.jobs === "number")
    return {
      sum: {
        jobs: t.jobs,
        gpu_seconds: Number(t.gpu_seconds ?? 0),
        credits: Number(t.credits ?? 0),
      },
      jobs,
      pageOnly: false,
    };
  const p = prefix.toLowerCase();
  const mine = jobs.filter(
    (j) => typeof j?.name === "string" && j.name.toLowerCase().startsWith(p),
  );
  return {
    sum: {
      jobs: mine.length,
      gpu_seconds: mine.reduce(
        (n, j) => n + Number(j?.cost?.gpu_seconds ?? 0),
        0,
      ),
      credits:
        Math.round(
          mine.reduce((n, j) => n + Number(j?.cost?.credits ?? 0), 0) * 10,
        ) / 10,
    },
    jobs: mine,
    pageOnly: true,
  };
}

/** "Total: 12 jobs, 1h 4m of GPU time, 93.2 credits." */
export function totalsText(
  t: { jobs: number; gpu_seconds: number; credits: number },
  pageOnly = false,
): string {
  return `Total: ${t.jobs} job${t.jobs === 1 ? "" : "s"}, ${formatDuration(t.gpu_seconds)} of GPU time, ${t.credits} credits${pageOnly ? " (this page only: the server does not total name prefixes yet)" : ""}.`;
}

/** A job's cost in a list cell: final, so far, or nothing while it waits. */
function listCost(job: any): string {
  const credits = job?.cost?.credits;
  if (typeof credits !== "number") return "";
  if (
    job?.status === "queued" &&
    job?.machine?.phase === "waiting" &&
    credits === 0 &&
    job?.cost?.gpu_seconds === 0
  )
    return "not billed";
  return job?.cost?.final === true ? `${credits}` : `${credits} so far`;
}
