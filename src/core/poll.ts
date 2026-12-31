/**
 * Polling for async work: generation jobs (check_generation_status) and
 * video exports (check_export_status).
 */

import {
  AuthError,
  CliError,
  RpcError,
  TimeoutError,
  ToolError,
  withJobRecovery,
} from "./errors.js";
import type { VideoDraftClient } from "./rpc.js";

/** How long a generation wait lasts unless told otherwise. */
const DEFAULT_WAIT_MS = 600_000;

/**
 * A wait rides out this long without a single answer about its jobs. They
 * keep running, and stay charged, while the network or the server is away.
 */
export const STATUS_OUTAGE_MS = 5 * 60_000;

export interface PollOptions {
  intervalMs?: number;
  timeoutMs?: number;
  /**
   * Adaptive backoff (default true): the effective interval grows as a job
   * runs long (base → ×2 after 60s → ×3 after 3min, capped at 15s) with ±10%
   * jitter so many concurrent CLIs don't poll in lockstep. Set false (the CLI
   * does this when --wait-interval is passed explicitly) for a fixed cadence.
   */
  adaptive?: boolean;
  /** Called every poll with the latest payload (drives spinners). */
  onTick?: (status: string, payload: any) => void;
}

/** Effective poll delay for a job that's been running `elapsedMs`. */
export function nextPollDelay(baseMs: number, elapsedMs: number, adaptive = true): number {
  if (!adaptive) return baseMs;
  const factor = elapsedMs >= 180_000 ? 3 : elapsedMs >= 60_000 ? 2 : 1;
  const scaled = Math.min(baseMs * factor, 15_000);
  const jitter = scaled * 0.1 * (Math.random() * 2 - 1);
  return Math.max(250, Math.round(scaled + jitter));
}

/**
 * Rides out failed status checks for a wait, checking less and less often. The
 * wait ends, with an error that names its jobs, when a failure will not pass
 * or no check was answered for STATUS_OUTAGE_MS.
 */
function statusOutage(
  jobIds: string[],
  resume: string,
  intervalMs: number,
  adaptive?: boolean,
) {
  let failures = 0;
  let since = 0;
  return {
    answered() {
      failures = 0;
    },
    /** How long to wait before the next check. */
    failed(error: unknown): number {
      if (!isTransientStatusError(error))
        throw withJobRecovery(error, jobIds, resume);
      if (failures === 0) since = Date.now();
      if (Date.now() - since >= STATUS_OUTAGE_MS) {
        const reason = error instanceof Error ? error.message : String(error);
        throw withJobRecovery(
          new CliError(
            `No answer from VideoDraft for ${STATUS_OUTAGE_MS / 60_000} minutes: ${reason}`,
          ),
          jobIds,
          resume,
        );
      }
      failures += 1;
      const backoff = Math.min(intervalMs * 2 ** (failures - 1), 15_000);
      return nextPollDelay(backoff, 0, adaptive);
    },
  };
}

/** The command that waits for these jobs again, at least as long as this wait. */
export function resumeWaitCommand(
  jobIds: string[],
  timeoutMs = DEFAULT_WAIT_MS,
): string {
  return `videodraft wait ${jobIds.join(" ")}${
    timeoutMs > DEFAULT_WAIT_MS
      ? ` --wait-timeout ${Math.ceil(timeoutMs / 60_000)}m`
      : ""
  }`;
}

const GENERATION_TERMINAL = new Set(["completed", "failed"]);
// "not_started" means no export row exists for this reference — no amount of
// polling can turn that into a finished render, so it is terminal too.
const EXPORT_TERMINAL = new Set(["finished", "failed", "not_started"]);

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface GenerationResult {
  status: string;
  outputUrls: string[];
  payload: any;
}

/** Extract output media URLs across the server's result shapes. */
export function extractOutputUrls(payload: any): string[] {
  const urls: string[] = [];
  const push = (value: unknown) => {
    if (typeof value === "string" && /^https?:\/\//.test(value)) urls.push(value);
  };
  if (Array.isArray(payload?.outputUrls)) payload.outputUrls.forEach(push);
  if (Array.isArray(payload?.output_urls)) payload.output_urls.forEach(push);
  push(payload?.outputUrl);
  push(payload?.output_url);
  push(payload?.video_url);
  push(payload?.videoUrl);
  push(payload?.image_url);
  push(payload?.imageUrl);
  push(payload?.url);
  push(payload?.audio_url);
  push(payload?.audioUrl); // generate_music route shape
  push(payload?.speech_url); // generate_voiceover route shape
  push(payload?.public_url);
  return [...new Set(urls)];
}

export async function pollGeneration(
  client: VideoDraftClient,
  jobId: string,
  options: PollOptions = {},
): Promise<GenerationResult> {
  const intervalMs = options.intervalMs ?? 3_000;
  const timeoutMs = options.timeoutMs ?? DEFAULT_WAIT_MS;
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  const resume = resumeWaitCommand([jobId], timeoutMs);
  const outage = statusOutage([jobId], resume, intervalMs, options.adaptive);
  let status = "unknown";

  for (;;) {
    let payload: any;
    let retryMs: number | undefined;
    try {
      payload = await client.callTool("check_generation_status", {
        job_id: jobId,
      });
    } catch (error) {
      retryMs = outage.failed(error);
    }
    if (retryMs === undefined) {
      outage.answered();
      status = String(payload?.status ?? "unknown");
      options.onTick?.(status, payload);
      if (GENERATION_TERMINAL.has(status)) {
        return { status, outputUrls: extractOutputUrls(payload), payload };
      }
    }
    if (Date.now() > deadline) {
      throw withJobRecovery(
        new TimeoutError(
          `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for job ${jobId} (last status: ${status}).`,
        ),
        [jobId],
        resume,
      );
    }
    await sleep(
      retryMs ??
        nextPollDelay(intervalMs, Date.now() - startedAt, options.adaptive),
    );
  }
}

/**
 * Poll MANY jobs from ONE process with ONE batched JSON-RPC request per tick.
 * This is the multi-CLI answer: N parallel generations should not mean N idle
 * Node processes and N req/tick — submit with --no-wait, then
 * `videodraft wait <id1> <id2> ...` (or the macOS app's sidecar calling this).
 * Per-job tool failures resolve that job as status "failed" without aborting
 * the rest, except a failure that can pass: that job is asked about again.
 */
export async function pollGenerationsBatch(
  client: VideoDraftClient,
  jobIds: string[],
  options: PollOptions & { onJobDone?: (jobId: string, result: GenerationResult) => void } = {},
): Promise<Map<string, GenerationResult>> {
  const intervalMs = options.intervalMs ?? 3_000;
  const timeoutMs = options.timeoutMs ?? DEFAULT_WAIT_MS;
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;

  const done = new Map<string, GenerationResult>();
  let pending = [...new Set(jobIds)];
  // Every job, not only the pending ones: finished jobs answer at once, and
  // their results are lost with this wait.
  const allJobs = pending;
  const resume = resumeWaitCommand(allJobs, timeoutMs);
  const outage = statusOutage(allJobs, resume, intervalMs, options.adaptive);

  // Each batch item executes concurrently inside ONE server invocation —
  // chunk so a huge job list doesn't fan out unbounded parallel DB reads.
  const MAX_BATCH = 25;

  while (pending.length > 0) {
    const replies: Awaited<ReturnType<typeof client.callToolBatch>> = [];
    let failure: unknown;
    try {
      for (let at = 0; at < pending.length; at += MAX_BATCH) {
        const chunk = pending.slice(at, at + MAX_BATCH);
        replies.push(
          ...(await client.callToolBatch(
            chunk.map((id) => ({ name: "check_generation_status", args: { job_id: id } })),
          )),
        );
      }
    } catch (error) {
      failure = error; // the answers that did arrive still count
    }
    const still: string[] = [];
    let answers = 0;
    for (let i = 0; i < pending.length; i++) {
      const jobId = pending[i]!;
      const reply = replies[i];
      if (!reply) {
        still.push(jobId);
        continue;
      }
      const error = reply.ok
        ? undefined
        : new ToolError(
            "check_generation_status",
            reply.error ?? "tool failed",
            reply.data,
          );
      if (error && isTransientStatusError(error)) {
        failure ??= error;
        still.push(jobId);
        continue;
      }
      answers += 1;
      if (error) {
        const result: GenerationResult = {
          status: "failed",
          outputUrls: [],
          payload: { error: reply.error },
        };
        done.set(jobId, result);
        options.onJobDone?.(jobId, result);
        continue;
      }
      const payload = reply.result;
      const status = String(payload?.status ?? "unknown");
      if (GENERATION_TERMINAL.has(status)) {
        const result: GenerationResult = { status, outputUrls: extractOutputUrls(payload), payload };
        done.set(jobId, result);
        options.onJobDone?.(jobId, result);
      } else {
        still.push(jobId);
      }
    }
    pending = still;
    options.onTick?.(`${done.size}/${jobIds.length} done`, { pending: pending.length });
    if (pending.length === 0) break;
    // One answer is enough to know that the server is there.
    let retryMs: number | undefined;
    if (failure !== undefined && answers === 0) retryMs = outage.failed(failure);
    else outage.answered();
    if (Date.now() > deadline) {
      throw withJobRecovery(
        new TimeoutError(
          `Timed out after ${Math.round(timeoutMs / 1000)}s with ${pending.length} job(s) still running: ${pending.join(", ")}.`,
        ),
        allJobs,
        resume,
      );
    }
    await sleep(
      retryMs ??
        nextPollDelay(intervalMs, Date.now() - startedAt, options.adaptive),
    );
  }
  return done;
}

export async function pollExport(
  client: VideoDraftClient,
  ref: { exportId?: string; projectId?: string },
  options: PollOptions = {},
): Promise<{ status: string; videoUrl?: string; payload: any }> {
  const intervalMs = options.intervalMs ?? 5_000;
  const timeoutMs = options.timeoutMs ?? 1_200_000;
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;

  for (;;) {
    const payload: any = await client.callTool("check_export_status", {
      ...(ref.exportId ? { export_id: ref.exportId } : {}),
      ...(ref.projectId ? { project_id: ref.projectId } : {}),
    });
    const status = String(payload?.status ?? "unknown");
    options.onTick?.(status, payload);
    if (EXPORT_TERMINAL.has(status)) {
      return { status, videoUrl: payload?.video_url ?? payload?.videoUrl, payload };
    }
    if (Date.now() > deadline) {
      throw new TimeoutError(
        `Timed out waiting for export${ref.exportId ? ` ${ref.exportId}` : ""} (last status: ${status}).`,
      );
    }
    await sleep(nextPollDelay(intervalMs, Date.now() - startedAt, options.adaptive));
  }
}

// Cloud render statuses that end a wait. "paused" waits on the user, who must
// add credits and resume, so polling it further would never finish.
const RENDER_TERMINAL = new Set(["done", "failed", "cancelled", "paused"]);

export interface RenderPollOptions {
  /** Delay between status calls; default 10s. */
  intervalMs?: number;
  /** Give up after this long; default never, since renders can run for hours. */
  timeoutMs?: number;
  /** Failed status calls in a row tolerated before giving up; default 6. */
  maxConsecutiveErrors?: number;
  onTick?: (payload: any) => void;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * A status call that failed for a reason that can pass: the network, a 5xx
 * from either server, or the GPU service timing out. A long render should not
 * lose its waiter to one dropped request.
 */
export function isTransientStatusError(error: unknown): boolean {
  if (error instanceof AuthError) return false;
  if (error instanceof ToolError) {
    const data = error.data as { http_status?: unknown; code?: unknown } | undefined;
    return (
      (typeof data?.http_status === "number" && data.http_status >= 500) ||
      data?.code === "cloud_render_timeout" ||
      data?.code === "cloud_render_unreachable"
    );
  }
  if (error instanceof RpcError) {
    return error.code === 0 || error.code === 429 || error.code >= 500;
  }
  // fetch() itself failed: offline, DNS, or our own request timeout.
  const name = (error as { name?: unknown } | null)?.name;
  return error instanceof TypeError || name === "TimeoutError" || name === "AbortError";
}

/** The connection was never made, so the server cannot have seen the request. */
export function neverReachedServer(error: unknown): boolean {
  const failure = error as { code?: unknown; cause?: any } | null;
  const cause = failure?.cause?.errors?.[0] ?? failure?.cause;
  return (
    cause?.syscall === "connect" ||
    cause?.syscall === "getaddrinfo" ||
    [failure?.code, failure?.cause?.code].some((code) =>
      [
        "ENOTFOUND",
        "EAI_AGAIN",
        "ECONNREFUSED",
        "ConnectionRefused", // Bun
        "UND_ERR_CONNECT_TIMEOUT",
      ].includes(String(code)),
    )
  );
}

/** The call ended without an answer, so what came of it is unknown. */
export function isLostAnswer(error: unknown): boolean {
  const data = error instanceof CliError ? error.data : undefined;
  const toldByServer =
    (data as { submission_unresolved?: unknown } | undefined)
      ?.submission_unresolved === true;
  const lostHere =
    isTransientStatusError(error) &&
    !(error instanceof RpcError && error.code === 429) &&
    !neverReachedServer(error);
  return toldByServer || lostHere;
}

/**
 * A submit that ended without an answer. The job may be running and charged,
 * so the error says where to look before anyone sends it again. Nothing here
 * sends it again. Any other error comes back as it is.
 */
export function withLostSubmit(
  error: unknown,
  findCommand: string,
  idempotencyKey?: string,
): unknown {
  if (!isLostAnswer(error)) return error;
  const known = error instanceof CliError ? error : undefined;
  const lost =
    known ??
    new CliError(
      (error as { name?: unknown } | null)?.name === "TimeoutError"
        ? "VideoDraft did not answer in time."
        : `The connection to VideoDraft was lost: ${error instanceof Error ? error.message : String(error)}`,
    );
  lost.hint = `The job may have started and may be charged. Before you run this again, look for it with: ${findCommand}${
    idempotencyKey
      ? `. Or run this again with the same inputs and --idempotency-key ${idempotencyKey}, which never starts it twice.`
      : ""
  }`;
  lost.data = {
    ...(known?.data && typeof known.data === "object" ? known.data : {}),
    submission_unresolved: true,
    check_with: findCommand,
    ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
  };
  return lost;
}

/** How `videodraft generations --type` lists the job of each paid tool. */
const PAID_TOOL_TYPES: Record<string, "image" | "video" | "sounds"> = {
  generate_image: "image",
  generate_shot_images: "image",
  generate_visual_asset_images: "image",
  regenerate_visual_asset: "image",
  upscale_image: "image",
  generate_video: "video",
  finalize_seedance_draft: "video",
  finalize_kling_draft: "video",
  edit_video: "video",
  generate_motion_control_video: "video",
  upscale_video: "video",
  interpolate_video: "video",
  generate_veed_fabric_video: "video",
  generate_sync_lipsync_video: "video",
  generate_minimax_h3_lipsync_video: "video",
  generate_audio: "sounds",
  generate_voiceover: "sounds",
  generate_music: "sounds",
  generate_sound_effect: "sounds",
  generate_dialogue: "sounds",
  change_voice: "sounds",
  dub_media: "sounds",
};

/** The command that shows what a paid call started, if it starts anything. */
function findPaidJob(
  tool: string,
  args: Record<string, unknown>,
): string | undefined {
  if (args.estimate_only === true) return undefined;
  if (tool === "render_avatar_video")
    return `videodraft avatar get ${args.avatar_video_id}`;
  if (tool === "create_kling_voice") return "videodraft kling-voices list";
  if (tool === "produce_project")
    return `videodraft generations --project ${args.project_id}`;
  const type = PAID_TOOL_TYPES[tool];
  return type && `videodraft generations --type ${type}`;
}

/**
 * Calls a tool once. When it costs money and its answer is lost, the error
 * says where to look before anyone pays for the same thing again. Pass the key
 * only when the command takes it back through --idempotency-key.
 */
export async function callPaidTool(
  client: Pick<VideoDraftClient, "callTool">,
  tool: string,
  args: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<any> {
  try {
    return await client.callTool(tool, args);
  } catch (error) {
    const findCommand = findPaidJob(tool, args);
    throw findCommand
      ? withLostSubmit(error, findCommand, idempotencyKey)
      : error;
  }
}

/** Poll a Cloud render job (cloud_render_status) until it stops moving. */
export async function pollRenderJob(
  client: VideoDraftClient,
  jobId: string,
  options: RenderPollOptions = {},
): Promise<any> {
  const intervalMs = options.intervalMs ?? 10_000;
  const timeoutMs = options.timeoutMs ?? Number.POSITIVE_INFINITY;
  const maxErrors = options.maxConsecutiveErrors ?? 6;
  const wait = options.sleep ?? sleep;
  const startedAt = Date.now();
  let errors = 0;
  for (;;) {
    let payload: any;
    try {
      payload = await client.callTool("cloud_render_status", { job_id: jobId });
      errors = 0;
    } catch (error) {
      errors++;
      if (!isTransientStatusError(error) || errors >= maxErrors) throw error;
      await wait(nextPollDelay(intervalMs, Date.now() - startedAt, false));
      continue;
    }
    options.onTick?.(payload);
    const status = String(payload?.status ?? "unknown");
    if (RENDER_TERMINAL.has(status)) return payload;
    if (Date.now() - startedAt > timeoutMs) {
      throw new TimeoutError(
        `Timed out after ${Math.round(timeoutMs / 1000)}s waiting for render ${jobId} (last status: ${status}). ` +
          `It keeps rendering; check later with: videodraft render status ${jobId}`,
      );
    }
    await wait(nextPollDelay(intervalMs, Date.now() - startedAt, false));
  }
}

/** Poll many jobs concurrently (used by `shots --wait` batches). */
export async function pollGenerations(
  client: VideoDraftClient,
  jobIds: string[],
  options: PollOptions = {},
): Promise<GenerationResult[]> {
  return Promise.all(jobIds.map((id) => pollGeneration(client, id, options)));
}
