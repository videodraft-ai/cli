import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callTool: vi.fn(),
  // waitInterval makes the render poller use intervalMs (1 ms) below.
  flags: { json: true, waitInterval: "1ms" } as Record<string, unknown>,
  // Human output tests turn JSON off to read what a person sees.
  json: true,
}));

vi.mock("../src/cli/context.js", async () => {
  const actual = await vi.importActual<typeof import("../src/cli/context.js")>(
    "../src/cli/context.js",
  );
  return {
    ...actual,
    buildContext: () => ({
      client: { callTool: mocks.callTool },
      out: { json: mocks.json, color: false, isTTY: false },
      flags: mocks.flags,
      baseUrl: "https://example.test",
      intervalMs: 1,
      timeoutMs: 600_000,
      adaptive: true,
    }),
  };
});

import {
  RESUMABLE_CHUNK_ALIGNMENT,
  fileSha256,
  nextOffsetFromRange,
  uploadResumable,
  UploadInterrupted,
} from "../src/core/resumable-upload.js";
import { pollRenderJob } from "../src/core/poll.js";
import { EXIT, RpcError, ToolError } from "../src/core/errors.js";
import {
  AUTO_HALF_HINT,
  billedText,
  costText,
  defaultJobName,
  gpuText,
  jobReport,
  memoryText,
  missingText,
  prefixTotals,
  totalsText,
  ranOnText,
  refusesAutoGpu,
  sinceOption,
  testFrames,
  testName,
  testQuote,
  testQuoteLines,
  machinesEstimate,
  machinesWithin,
  machinesText,
  segmentsFor,
  effectiveChunk,
  testDocument,
  jobNameOption,
  machinesSummary,
  parseFrameRange,
  registerRenderCommands,
  renderOutputPath,
  spotRange,
  spotRate,
  spotAtOnce,
  spotText,
  stateText,
  waitedText,
} from "../src/commands/render.js";

const CHUNK = RESUMABLE_CHUNK_ALIGNMENT;
const JOB = "job_0123456789abcdef";
const UPLOAD_URL = "https://storage.test/upload/scene?upload_id=abc";
const CLIP_URL = "https://storage.test/users/u/jobs/job/clip.mp4?sig=1";
const noSleep = async () => {};

let tmp: string;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vd-render-test-"));
});
afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function writeFile(
  name: string,
  bytes: number,
): { file: string; data: Buffer } {
  const data = randomBytes(bytes);
  const file = path.join(tmp, name);
  fs.writeFileSync(file, data);
  return { file, data };
}

type Behaviour =
  | "ok"
  | "network" // fails before GCS stores anything
  | "lost-reply" // GCS stores the chunk, the reply never arrives
  | { store: number } // GCS stores only this many bytes of the chunk
  | { status: number };

/**
 * An in-memory GCS resumable session. Each PUT takes the next behaviour
 * (default "ok"); protocol violations are collected rather than thrown, since
 * a throw inside fetch would look like a network error to the uploader.
 */
function gcsSession(total: number, behaviours: Behaviour[] = []) {
  const stored = Buffer.alloc(total);
  let persisted = 0;
  const requests: string[] = [];
  const violations: string[] = [];
  const reply = () =>
    persisted === total
      ? new Response("{}", { status: 200 })
      : new Response("", {
          status: 308,
          headers: persisted > 0 ? { range: `bytes=0-${persisted - 1}` } : {},
        });
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    const range = headers["content-range"] ?? "";
    // Copy now: the uploader may reuse nothing, but the test must not care.
    const body = init.body
      ? Buffer.from(init.body as Uint8Array)
      : Buffer.alloc(0);
    requests.push(range);
    if (init.method !== "PUT") violations.push(`method ${init.method}`);
    if (init.redirect !== "manual") violations.push("308 must not be followed");
    const behaviour = behaviours.shift() ?? "ok";
    if (behaviour === "network") throw new TypeError("fetch failed");
    if (typeof behaviour === "object" && "status" in behaviour) {
      return new Response("busy", { status: behaviour.status });
    }
    if (range === `bytes */${total}`) {
      if (body.length !== 0 || headers["content-length"] !== "0") {
        violations.push("a status query must have an empty body");
      }
      return reply();
    }
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range);
    if (!match) {
      violations.push(`bad Content-Range: ${range}`);
      return new Response("", { status: 400 });
    }
    const first = Number(match[1]);
    const last = Number(match[2]);
    if (Number(match[3]) !== total) violations.push(`total ${match[3]}`);
    if (first !== persisted)
      violations.push(`chunk at ${first}, expected ${persisted}`);
    if (body.length !== last - first + 1)
      violations.push(`body ${body.length} != range`);
    if (headers["content-length"] !== String(body.length)) {
      violations.push("Content-Length must match the chunk");
    }
    if (last + 1 < total && body.length % CHUNK !== 0) {
      violations.push(`non-final chunk of ${body.length} bytes`);
    }
    const keep =
      typeof behaviour === "object" && "store" in behaviour
        ? behaviour.store
        : body.length;
    body.copy(stored, first, 0, keep);
    persisted = first + keep;
    if (behaviour === "lost-reply") throw new TypeError("socket hang up");
    return reply();
  }) as unknown as typeof fetch;
  return {
    fetchImpl,
    requests,
    violations,
    stored: () => stored.subarray(0, persisted),
  };
}

describe("uploadResumable (GCS resumable protocol)", () => {
  it("sends 256 KiB-aligned chunks with Content-Range and stops on 200", async () => {
    const { file, data } = writeFile("scene.blend", 3 * CHUNK + 1000);
    const session = gcsSession(data.length);
    const progress: number[] = [];
    await uploadResumable(UPLOAD_URL, file, {
      fetchImpl: session.fetchImpl,
      chunkBytes: CHUNK,
      sleep: noSleep,
      onProgress: (stored) => progress.push(stored),
    });
    const total = data.length;
    expect(session.requests).toEqual([
      `bytes 0-${CHUNK - 1}/${total}`,
      `bytes ${CHUNK}-${2 * CHUNK - 1}/${total}`,
      `bytes ${2 * CHUNK}-${3 * CHUNK - 1}/${total}`,
      `bytes ${3 * CHUNK}-${total - 1}/${total}`,
    ]);
    expect(session.violations).toEqual([]);
    expect(session.stored().equals(data)).toBe(true);
    expect(progress).toEqual([CHUNK, 2 * CHUNK, 3 * CHUNK, total]);
  });

  it("resumes after the last stored byte when GCS keeps only part of a chunk", async () => {
    const { file, data } = writeFile("scene.blend", 3 * CHUNK);
    const session = gcsSession(data.length, ["ok", { store: 1000 }]);
    await uploadResumable(UPLOAD_URL, file, {
      fetchImpl: session.fetchImpl,
      chunkBytes: CHUNK,
      sleep: noSleep,
    });
    // The 308 said bytes=0-(CHUNK+999): the next chunk starts right after.
    expect(session.requests[2]).toBe(
      `bytes ${CHUNK + 1000}-${2 * CHUNK + 999}/${data.length}`,
    );
    expect(session.violations).toEqual([]);
    expect(session.stored().equals(data)).toBe(true);
  });

  it("asks the session where it stands after a dropped reply, then carries on", async () => {
    const { file, data } = writeFile("scene.blend", 3 * CHUNK);
    const total = data.length;
    const session = gcsSession(total, ["ok", "lost-reply"]);
    const sleep = vi.fn(noSleep);
    await uploadResumable(UPLOAD_URL, file, {
      fetchImpl: session.fetchImpl,
      chunkBytes: CHUNK,
      sleep,
    });
    // The second chunk was stored though its reply was lost, so it is not resent.
    expect(session.requests).toEqual([
      `bytes 0-${CHUNK - 1}/${total}`,
      `bytes ${CHUNK}-${2 * CHUNK - 1}/${total}`,
      `bytes */${total}`,
      `bytes ${2 * CHUNK}-${total - 1}/${total}`,
    ]);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(session.violations).toEqual([]);
    expect(session.stored().equals(data)).toBe(true);
  });

  it("resends from the start when a dropped connection left nothing stored", async () => {
    const { file, data } = writeFile("scene.blend", CHUNK + 10);
    const total = data.length;
    const session = gcsSession(total, ["network"]);
    await uploadResumable(UPLOAD_URL, file, {
      fetchImpl: session.fetchImpl,
      chunkBytes: CHUNK,
      sleep: noSleep,
    });
    expect(session.requests).toEqual([
      `bytes 0-${CHUNK - 1}/${total}`,
      `bytes */${total}`, // 308 without a Range header: nothing stored
      `bytes 0-${CHUNK - 1}/${total}`,
      `bytes ${CHUNK}-${total - 1}/${total}`,
    ]);
    expect(session.stored().equals(data)).toBe(true);
  });

  it("retries a 503 and finishes when the final chunk's reply is lost", async () => {
    const { file, data } = writeFile("scene.blend", CHUNK + 10);
    const total = data.length;
    const session = gcsSession(total, [
      { status: 503 },
      "ok",
      "ok",
      "lost-reply",
    ]);
    await uploadResumable(UPLOAD_URL, file, {
      fetchImpl: session.fetchImpl,
      chunkBytes: CHUNK,
      sleep: noSleep,
    });
    expect(session.requests).toEqual([
      `bytes 0-${CHUNK - 1}/${total}`, // 503
      `bytes */${total}`,
      `bytes 0-${CHUNK - 1}/${total}`,
      `bytes ${CHUNK}-${total - 1}/${total}`, // stored, reply lost
      `bytes */${total}`, // 200: complete, nothing resent
    ]);
    expect(session.stored().equals(data)).toBe(true);
  });

  it("does not retry an expired session", async () => {
    const { file } = writeFile("scene.blend", 100);
    const session = gcsSession(100, [{ status: 404 }]);
    await expect(
      uploadResumable(UPLOAD_URL, file, {
        fetchImpl: session.fetchImpl,
        sleep: noSleep,
      }),
    ).rejects.toThrow(/upload session has expired/);
    expect(session.requests).toHaveLength(1);
    // Not "interrupted": running again can't resume a dead session.
    await expect(
      uploadResumable(UPLOAD_URL, file, {
        fetchImpl: gcsSession(100, [{ status: 404 }]).fetchImpl,
        sleep: noSleep,
      }),
    ).rejects.not.toBeInstanceOf(UploadInterrupted);
  });

  it("gives up after repeated failures instead of looping", async () => {
    const { file } = writeFile("scene.blend", 100);
    const session = gcsSession(100, Array<Behaviour>(10).fill("network"));
    await expect(
      uploadResumable(UPLOAD_URL, file, {
        fetchImpl: session.fetchImpl,
        sleep: noSleep,
        maxAttempts: 4,
      }),
    ).rejects.toThrow(
      /Upload interrupted after 4 failed attempts \(fetch failed\)/,
    );
    expect(session.requests).toHaveLength(4);
    // The session still holds what was stored, so running again resumes it.
    await expect(
      uploadResumable(UPLOAD_URL, file, {
        fetchImpl: gcsSession(100, Array<Behaviour>(10).fill("network"))
          .fetchImpl,
        sleep: noSleep,
        maxAttempts: 2,
      }),
    ).rejects.toBeInstanceOf(UploadInterrupted);
  });

  it("refuses a chunk size GCS would reject", async () => {
    const { file } = writeFile("scene.blend", 100);
    await expect(
      uploadResumable(UPLOAD_URL, file, { chunkBytes: 1000 }),
    ).rejects.toThrow(/multiple of 262144 bytes/);
  });

  it("reads the Range header of a 308", () => {
    expect(nextOffsetFromRange(null)).toBe(0);
    expect(nextOffsetFromRange("bytes=0-99")).toBe(100);
    expect(() => nextOffsetFromRange("bytes=5-9")).toThrow(/unexpected Range/);
  });

  it("hashes a file with SHA-256", async () => {
    const { file, data } = writeFile("scene.blend", 5 * 1024 * 1024 + 3);
    expect(await fileSha256(file)).toBe(
      createHash("sha256").update(data).digest("hex"),
    );
  });
});

describe("pollRenderJob", () => {
  it("rides out a transient failure and stops on a terminal status", async () => {
    const callTool = vi
      .fn()
      .mockResolvedValueOnce({ status: "queued" })
      .mockRejectedValueOnce(new RpcError(502, "bad gateway"))
      .mockRejectedValueOnce(
        new ToolError("cloud_render_status", "busy", { http_status: 503 }),
      )
      .mockResolvedValueOnce({ status: "running", segments_done: 1 })
      .mockResolvedValueOnce({ status: "done", clip_url: CLIP_URL });
    const ticks: string[] = [];
    const job = await pollRenderJob({ callTool } as any, JOB, {
      sleep: noSleep,
      onTick: (payload) => ticks.push(payload.status),
    });
    expect(job.status).toBe("done");
    expect(ticks).toEqual(["queued", "running", "done"]);
    expect(callTool).toHaveBeenCalledWith("cloud_render_status", {
      job_id: JOB,
    });
  });

  it("stops at once on a refusal that will not pass", async () => {
    const callTool = vi.fn().mockRejectedValue(
      new ToolError("cloud_render_status", "Job not found", {
        http_status: 404,
      }),
    );
    await expect(
      pollRenderJob({ callTool } as any, JOB, { sleep: noSleep }),
    ).rejects.toThrow("Job not found");
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("treats paused as the end of a wait", async () => {
    const callTool = vi.fn().mockResolvedValue({ status: "paused" });
    await expect(
      pollRenderJob({ callTool } as any, JOB, { sleep: noSleep }),
    ).resolves.toMatchObject({ status: "paused" });
  });
});

describe("render helpers", () => {
  it("parses frame ranges", () => {
    expect(parseFrameRange("1-240")).toEqual({ start: 1, end: 240 });
    expect(parseFrameRange(" 0 - 0 ")).toEqual({ start: 0, end: 0 });
    expect(parseFrameRange("42")).toEqual({ start: 42, end: 42 });
    expect(() => parseFrameRange("240-1")).toThrow(/before the first/);
    expect(() => parseFrameRange("1:240")).toThrow(/frame range like 1-240/);
    expect(() => parseFrameRange("-5-10")).toThrow(/frame range like 1-240/);
  });

  it("says a cost is so far until it is final", () => {
    expect(
      costText({
        cost: {
          credits: 2.8,
          estimated_total_credits: 13.9,
          estimated_minutes_left: 1.9,
        },
      }),
    ).toBe("2.8 credits so far, about 13.9 in total, 1.9 min left");
    expect(costText({ cost: { credits: 12.1, final: true } })).toBe(
      "12.1 credits",
    );
    expect(costText({ cost: { credits: 9.4, final: false } })).toBe(
      "9.4 credits so far",
    );
    expect(costText({})).toBeUndefined();
  });

  it("words a job's state, waits and billed time plainly", () => {
    expect(stateText({ status: "queued", machine: { phase: "waiting" } })).toBe(
      "waiting for a free GPU (not billed)",
    );
    expect(stateText({ status: "queued" })).toBe("queued");
    expect(
      stateText({ status: "queued", machine: { phase: "starting" } }),
    ).toBe("a GPU is starting for queued jobs (billed)");
    expect(
      stateText({ status: "running", segments_done: 1, segments_total: 4 }),
    ).toBe("rendering (1/4 segments)");
    expect(
      costText({
        status: "queued",
        machine: { phase: "waiting" },
        cost: { credits: 0, gpu_seconds: 0 },
      }),
    ).toBe("nothing yet (waiting for a GPU is not billed)");
    expect(
      costText({
        status: "queued",
        machine: { phase: "starting" },
        cost: { credits: 0 },
      }),
    ).toBe("0 credits so far");
    expect(
      costText({
        status: "done",
        cost: { credits: 8.6, estimated_total_credits: 9.4 },
      }),
    ).toBe("8.6 credits so far, about 9.4 once its machine switches off");
    // A hand-off leaves about a second of idle time; it is not worth a word.
    expect(
      billedText({
        cost: {
          gpu_seconds: 326,
          start_up_seconds: 0,
          render_seconds: 325,
          idle_seconds: 1,
        },
      }),
    ).toBe("5m 26s of GPU time (rendering 5m 25s)");
    expect(billedText({ cost: { gpu_seconds: 0 } })).toBeUndefined();
    expect(waitedText({ wait_seconds: 757 })).toBe(
      "12m 37s for a GPU, not billed",
    );
    expect(machinesSummary([])).toBe("none");
    expect(
      machinesSummary([
        { phase: "waiting" },
        { phase: "rendering" },
        { phase: "waiting" },
      ]),
    ).toBe("3 machines: 1 rendering, 2 waiting for a GPU (not billed)");
    // Servers from before phases: their states.
    expect(machinesSummary([{ state: "running" }])).toBe(
      "1 machine: 1 running",
    );
  });

  it("says when a job asks for or runs on Spot, and when it is off", () => {
    const note = "If no regular GPU is free for 5 minutes, ...";
    expect(
      stateText({
        status: "queued",
        machine: { phase: "waiting" },
        spot_note: note,
      }),
    ).toBe("waiting for a free GPU, regular or Spot (not billed)");
    expect(
      stateText({
        status: "queued",
        machine: { phase: "starting", spot: true },
      }),
    ).toBe("a Spot GPU is starting for queued jobs (billed)");
    expect(
      stateText({
        status: "running",
        segments_done: 1,
        segments_total: 4,
        machine: { spot: true },
      }),
    ).toBe("rendering on Spot (1/4 segments)");
    expect(
      spotText({
        status: "running",
        spot: "auto",
        spot_credits_per_minute: 4.34,
        spot_reclaims: 1,
        machine: { spot: true },
      }),
    ).toBe(
      "rendering on a Spot machine (4.34 credits per minute); Google reclaimed its Spot machine once",
    );
    expect(
      spotText({
        status: "queued",
        spot: "auto",
        spot_note: note,
        spot_credits_per_minute: 4.34,
      }),
    ).toBe("asking for a Spot GPU too (4.34 credits per minute)");
    // Google's price differs by region: while asking, the range; on a machine, its own rate.
    expect(
      spotText({
        status: "queued",
        spot: "auto",
        spot_note: note,
        spot_credits_per_minute: 3.73,
        spot_credits_per_minute_from: 2.27,
      }),
    ).toBe("asking for a Spot GPU too (2.27 to 3.73 credits per minute)");
    expect(
      spotRate({
        spot_credits_per_minute: 2.86,
        spot_credits_per_minute_from: null,
      }),
    ).toBe("2.86");
    expect(spotRate({})).toBeUndefined();
    expect(spotText({ status: "queued", spot: "never" })).toBe(
      "off for this job",
    );
    // A job Spot does not concern, or a server from before Spot: no line.
    expect(spotText({ status: "queued", spot: "auto" })).toBeUndefined();
    expect(spotText({ status: "done" })).toBeUndefined();
    expect(spotText({ status: "done", spot: "auto", spot_reclaims: 2 })).toBe(
      "Google reclaimed its Spot machine 2 times",
    );
  });

  it("shows each size's Spot range in render prices, or one rate from older servers", () => {
    expect(
      spotRange({
        gpu: "full",
        credits_per_minute: 3.73,
        credits_per_minute_from: 2.27,
        credits_per_minute_up_to: 3.73,
      }),
    ).toBe("2.27 to 3.73");
    expect(spotRange({ gpu: "half", credits_per_minute: 2.5 })).toBe("2.5");
    expect(
      spotRange({
        credits_per_minute_from: 1.2,
        credits_per_minute_up_to: 1.2,
      }),
    ).toBe("1.2");
    expect(spotRange({ gpu: "x" })).toBeUndefined();
  });

  it("names a job after its scene and frames, within 80 characters", () => {
    expect(
      defaultJobName("/x/main_v8_packed.blend", { start: 845, end: 1350 }),
    ).toBe("main_v8_packed 845-1350");
    expect(defaultJobName("/x/shot.BLEND", { start: 42, end: 42 })).toBe(
      "shot 42",
    );
    const long = defaultJobName(`/x/${"a".repeat(120)}.blend`, {
      start: 1,
      end: 240,
    });
    expect([...long].length).toBe(80);
    expect(long.endsWith(" 1-240")).toBe(true);
    expect(jobNameOption(" S4   final ")).toBe("S4 final");
  });

  it("names the clip after the job unless --out names a file", () => {
    expect(renderOutputPath(undefined, JOB, CLIP_URL)).toBe(
      path.join("media", "renders", `${JOB}.mp4`),
    );
    expect(renderOutputPath("out", JOB, CLIP_URL)).toBe(
      path.join("out", `${JOB}.mp4`),
    );
    expect(renderOutputPath("final.mp4", JOB, CLIP_URL)).toBe("final.mp4");
  });
});

describe("auto GPU, reports and --test", () => {
  it("knows a server from before auto by its refusal", () => {
    const old = new ToolError(
      "cloud_render_submit",
      "gpu must be one of full, half, quarter",
      { http_status: 400, error: "gpu must be one of full, half, quarter" },
    );
    expect(refusesAutoGpu(old)).toBe(true);
    // The web layer's own wording before auto.
    expect(
      refusesAutoGpu(
        new ToolError(
          "cloud_render_submit",
          "gpu must be one of: full, half, quarter.",
        ),
      ),
    ).toBe(true);
    // A server that knows auto and still refuses: no retry without gpu.
    expect(
      refusesAutoGpu(
        new ToolError("cloud_render_submit", "gpu must be one of auto, full", {
          http_status: 400,
        }),
      ),
    ).toBe(false);
    expect(refusesAutoGpu(new Error("gpu must be one of full"))).toBe(false);
  });

  it("reports memory, the machine and its rate, missing files and the auto hint", () => {
    const job = {
      status: "done",
      gpu: "half",
      gpu_auto: true,
      timing: {
        peak_vram_gb: 31.4,
        vram_total_gb: 48,
        missing_files: {
          count: 2,
          examples: ["Warning: Path '//tex/a.png' not found"],
        },
      },
      cost: {
        machines: [
          { spot: true, model: "SPOT", credits_per_minute: 1.31, seconds: 300 },
        ],
      },
    };
    expect(gpuText(job)).toBe("half (auto)");
    expect(memoryText(job)).toBe("31.4 GB of 48 GB");
    expect(ranOnText(job)).toBe("a Spot GPU at 1.31 credits/min");
    expect(missingText(job)).toMatch(
      /^Blender reported 2 missing files \(e\.g\. Warning: Path/,
    );
    const lines = jobReport(job);
    expect(lines).toContain("Peak GPU memory: 31.4 GB of 48 GB.");
    expect(lines).toContain("Ran on a Spot GPU at 1.31 credits/min.");
    expect(lines.at(-1)).toBe(AUTO_HALF_HINT);
    expect(AUTO_HALF_HINT).toBe(
      "Ran on half (auto). --gpu full is faster, --gpu quarter cheaper for scenes under 24 GB.",
    );
    // Moved up: the note, and no half hint on full.
    const moved = {
      ...job,
      gpu: "full",
      gpu_note: "Moved to full: out of GPU memory on half.",
      cost: {
        machines: [
          { spot: false, credits_per_minute: 3.76, seconds: 600 },
          { spot: true, credits_per_minute: 1.31, seconds: 40 },
        ],
      },
    };
    expect(jobReport(moved)[0]).toBe(
      "Moved to full: out of GPU memory on half.",
    );
    expect(jobReport(moved)).not.toContain(AUTO_HALF_HINT);
    expect(ranOnText(moved)).toBe(
      "regular (3.76 credits/min, 10m 0s) and Spot (1.31 credits/min, 40s) machines",
    );
    // An explicit size gets no hint; an older server has nothing to report.
    expect(
      jobReport({ ...job, gpu_auto: false, timing: null, cost: {} }),
    ).toEqual([]);
  });

  it("--test renders the first 3 frames and quotes the whole range", () => {
    expect(testFrames({ start: 10, end: 240 })).toEqual({ start: 10, end: 12 });
    expect(testFrames({ start: 10, end: 11 })).toEqual({ start: 10, end: 11 });
    expect(testName("S4 final")).toBe("S4 final test");
    expect([...testName("x".repeat(80))].length).toBe(80);
    const job = {
      status: "done",
      gpu: "half",
      credits_per_minute: 2.17,
      timing: {
        frames: 3,
        frames_rendered: 3,
        first_frame_s: 40,
        steady_s_per_frame: 10,
        procs: 1,
        fetch_s: 5,
      },
      cost: {
        start_up_seconds: 15,
        idle_seconds: 80,
        machines: [{ spot: false, credits_per_minute: 2.17, seconds: 160 }],
      },
    };
    const q = testQuote(job, { start: 1, end: 240 });
    // 40 s + 239 x 10 s of rendering; plus start-up, download and the idle minute billed.
    expect(q).toMatchObject({
      frames: 240,
      render_minutes: 40.5,
      procs: 1,
      gpu: "half",
    });
    expect(q?.billed_minutes).toBeCloseTo((15 + 5 + 2430 + 80) / 60, 1);
    expect(q?.credits).toBeCloseTo(((15 + 5 + 2430 + 80) / 60) * 2.17, 0);
    const lines = testQuoteLines(q!, { start: 1, end: 240 });
    expect(lines[0]).toBe(
      "Test (3 frames on half): first frame 40 s (it includes the BVH build or Eevee's shader compile), then 10 s per frame.",
    );
    expect(lines[1]).toMatch(
      /^Estimate for frames 1-240 \(240 frames\) on half: about 40\.5 min of rendering/,
    );
    expect(lines[1]).toContain("An estimate from 3 frames");
    // Two processes share the frames; a worker from before frame times gives only the average.
    expect(
      testQuote(
        { ...job, timing: { ...job.timing, procs: 2 } },
        { start: 1, end: 240 },
      )?.render_minutes,
    ).toBe(20.5);
    const old = testQuote(
      { gpu: "full", timing: { seconds_per_frame: 4, frames_rendered: 3 } },
      { start: 1, end: 100 },
    );
    expect(old).toMatchObject({ first_frame_s: null, steady_s_per_frame: 4 });
    expect(testQuote({ timing: {} }, { start: 1, end: 9 })).toBeNull();
  });

  it("an estimate from an older worker's average does not count the processes twice", () => {
    // 300 frames of 12 s on 3 processes: the old average is the wall time per frame, 4 s.
    const q = testQuote(
      {
        gpu: "full",
        timing: { seconds_per_frame: 4, procs: 3, frames_rendered: 3 },
      },
      { start: 1, end: 300 },
    );
    expect(q?.render_minutes).toBe(20);
    // A test that moved up a size quotes its new size's rate, not the first machine's.
    const moved = testQuote(
      {
        gpu: "full",
        gpu_steps: [{ from: "half", to: "full" }],
        credits_per_minute: 3.76,
        timing: { first_frame_s: 10, steady_s_per_frame: 2, procs: 1 },
        cost: {
          machines: [{ spot: false, credits_per_minute: 2.17, seconds: 300 }],
        },
      },
      { start: 1, end: 10 },
    );
    expect(moved?.credits_per_minute).toBe(3.76);
  });

  it("says Spot is asked at once only when the server does so", () => {
    expect(spotAtOnce({ spot_after_seconds: 0 })).toBe(true);
    expect(spotAtOnce({ spot_after_seconds: 120 })).toBe(false);
    // Servers from before the field: their own words.
    expect(
      spotAtOnce({
        spot_note: "The job asks for a regular GPU and a Spot GPU at once, ...",
      }),
    ).toBe(true);
    expect(
      spotAtOnce({
        spot_note:
          "If no regular GPU is free for 2 minutes, the job also asks ...",
      }),
    ).toBe(false);
    // The whole head-start note ends "...can also take it at once": still not at once.
    expect(
      spotAtOnce({
        spot_note:
          "If no regular GPU is free for 2 minutes, the job also asks for a Spot GPU at Google's Spot price, never more than a regular one, and the first GPU found takes it; a Spot machine of yours that is already on can also take it at once.",
      }),
    ).toBe(false);
    expect(spotAtOnce({})).toBe(false);
  });

  it("totals a name prefix from the server, or this page from an older server", () => {
    const server = {
      jobs: [],
      totals: { jobs: 12, gpu_seconds: 3840, credits: 93.2 },
    };
    const t = prefixTotals(server, [], "film117 ");
    expect(t.pageOnly).toBe(false);
    expect(totalsText(t.sum)).toBe(
      "Total: 12 jobs, 1h 4m of GPU time, 93.2 credits.",
    );
    const page = [
      { name: "film117 s1", cost: { gpu_seconds: 60, credits: 2.25 } },
      { name: "Film117 s2", cost: { gpu_seconds: 30, credits: 1.1 } },
      { name: "film118 s1", cost: { gpu_seconds: 999, credits: 50 } },
    ];
    const old = prefixTotals({ jobs: page }, page, "film117 ");
    expect(old.pageOnly).toBe(true);
    expect(old.jobs.map((j) => j.name)).toEqual(["film117 s1", "Film117 s2"]);
    expect(old.sum).toEqual({ jobs: 2, gpu_seconds: 90, credits: 3.4 });
    expect(totalsText(old.sum, true)).toContain("this page only");
  });

  it("--since takes an ISO date or a span back from now", () => {
    const now = Date.parse("2026-11-29T12:00:00Z");
    expect(sinceOption("2h", now)).toBe("2026-11-29T10:00:00.000Z");
    expect(sinceOption("3d", now)).toBe("2026-11-26T12:00:00.000Z");
    expect(sinceOption("45m", now)).toBe("2026-11-29T11:15:00.000Z");
    // A date or a zoneless time is this computer's local time, sent as UTC.
    expect(sinceOption("2026-11-20", now)).toBe(
      new Date(2026, 10, 20).toISOString(),
    );
    expect(sinceOption("2026-11-29T10:00:00", now)).toBe(
      new Date(2026, 10, 29, 10, 0, 0).toISOString(),
    );
    expect(sinceOption("2026-11-29T10:00:00+05:30", now)).toBe(
      "2026-11-29T04:30:00.000Z",
    );
    expect(sinceOption(undefined, now)).toBeUndefined();
    expect(() => sinceOption("yesterday", now)).toThrow(/--since must be/);
  });
});

describe("videodraft render", () => {
  let stdout: string[];
  beforeEach(() => {
    mocks.callTool.mockReset();
    stdout = [];
    vi.spyOn(process.stdout, "write").mockImplementation((chunk: any) => {
      stdout.push(String(chunk));
      return true;
    });
  });

  async function run(args: string[]): Promise<void> {
    const program = new Command();
    program.option("--json");
    program.exitOverride();
    registerRenderCommands(program);
    await program.parseAsync(args, { from: "user" });
  }

  const output = () => JSON.parse(stdout.join(""));

  /** Answer each tool from a table; status replies are consumed in order. */
  function tools(table: Record<string, unknown>, statuses: unknown[] = []) {
    mocks.callTool.mockImplementation(async (name: string) => {
      if (name === "cloud_render_status") {
        const next = statuses.shift();
        if (!next) throw new Error("polled after the job finished");
        return next;
      }
      if (!(name in table)) throw new Error(`unexpected tool ${name}`);
      const value = table[name];
      if (value instanceof Error) throw value;
      return value;
    });
  }

  /** Serves the clip download, and the upload session when one is given. */
  function network(session?: ReturnType<typeof gcsSession>) {
    const fake = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === CLIP_URL) return new Response("MP4DATA", { status: 200 });
      if (url === UPLOAD_URL && session) return session.fetchImpl(url, init);
      throw new Error(`unexpected fetch ${url}`);
    });
    vi.stubGlobal("fetch", fake);
    return fake;
  }

  const submitted = {
    job_id: JOB,
    status: "queued",
    machine: { state: "starting" },
    credits_per_minute: 3.76,
    segments: 2,
  };

  it("renders an uploaded scene: submit, wait, download", async () => {
    const { file, data } = writeFile("scene.blend", 2048);
    const sha = createHash("sha256").update(data).digest("hex");
    tools(
      {
        cloud_render_upload_scene: { exists: true },
        cloud_render_submit: submitted,
      },
      [
        { job_id: JOB, status: "running", segments_done: 0, segments_total: 2 },
        { job_id: JOB, status: "running", segments_done: 1, segments_total: 2 },
        {
          job_id: JOB,
          status: "done",
          segments_done: 2,
          segments_total: 2,
          clip_url: CLIP_URL,
        },
      ],
    );
    network();
    const out = path.join(tmp, "renders");
    await run([
      "render",
      "blender",
      file,
      "--frames",
      "1-48",
      "--fps",
      "24",
      "--blender",
      "4.5",
      "--out",
      out,
    ]);
    expect(mocks.callTool.mock.calls.map(([name]) => name)).toEqual([
      "cloud_render_upload_scene",
      "cloud_render_submit",
      "cloud_render_status",
      "cloud_render_status",
      "cloud_render_status",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_upload_scene", {
      sha256: sha,
      size: 2048,
    });
    // Only the options that were passed reach the server.
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_submit", {
      scene_sha: sha,
      start: 1,
      end: 48,
      fps: 24,
      blender_version: "4.5",
      // Without --gpu, auto: half, moving to full if the scene runs out of GPU memory.
      gpu: "auto",
      // Without --name, the scene's file name and the frames.
      name: "scene 1-48",
    });
    const saved = path.join(out, `${JOB}.mp4`);
    expect(fs.readFileSync(saved, "utf8")).toBe("MP4DATA");
    const result = output();
    expect(result).toMatchObject({
      job_id: JOB,
      status: "done",
      scene_sha: sha,
      uploaded: false,
      downloaded_files: [{ path: saved, bytes: 7, url: CLIP_URL }],
    });
    // --json hides stderr hints, so the document itself says the GPU stops by itself and that
    // the account-wide stop is only for when the user asks.
    expect(result.next_step).toContain("nothing to stop");
    expect(result.next_step).toContain("only when the user asks");
  });

  it("uploads a new scene with the resumable protocol, then finalizes it", async () => {
    const { file, data } = writeFile("scene.blend", 4096);
    const sha = createHash("sha256").update(data).digest("hex");
    tools(
      {
        cloud_render_upload_scene: { exists: false, upload_url: UPLOAD_URL },
        cloud_render_finalize_scene: { ok: true },
        cloud_render_submit: submitted,
      },
      [{ job_id: JOB, status: "done", clip_url: CLIP_URL }],
    );
    const session = gcsSession(data.length);
    network(session);
    await run(["render", "blender", file, "--frames", "1-2", "--out", tmp]);
    expect(session.requests).toEqual([`bytes 0-4095/4096`]);
    expect(session.stored().equals(data)).toBe(true);
    expect(mocks.callTool.mock.calls.map(([name]) => name)).toEqual([
      "cloud_render_upload_scene",
      "cloud_render_finalize_scene",
      "cloud_render_submit",
      "cloud_render_status",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_finalize_scene", {
      sha256: sha,
    });
    expect(output()).toMatchObject({ uploaded: true, status: "done" });
  });

  it("--gpu picks the GPU size and refuses an unknown one", async () => {
    const { file } = writeFile("scene.blend", 10);
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: { ...submitted, gpu: "quarter" },
    });
    await run([
      "render",
      "blender",
      file,
      "--frames",
      "5",
      "--gpu",
      "quarter",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "cloud_render_submit",
      expect.objectContaining({ gpu: "quarter" }),
    );
    await expect(
      run([
        "render",
        "blender",
        file,
        "--frames",
        "5",
        "--gpu",
        "l4",
        "--no-wait",
      ]),
    ).rejects.toMatchObject({ exitCode: EXIT.USAGE });
  });

  it("--machines goes to the server only when given, never on a --test job", async () => {
    const { file } = writeFile("scene.blend", 10);
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: { ...submitted, machines: 3 },
    });
    await run([
      "render",
      "blender",
      file,
      "--frames",
      "1-240",
      "--machines",
      "3",
      "--no-wait",
    ]);
    const sent = () =>
      mocks.callTool.mock.calls.find(
        (c) => c[0] === "cloud_render_submit",
      )?.[1];
    expect(sent()).toMatchObject({ machines: 3 });
    mocks.callTool.mockClear();
    await run(["render", "blender", file, "--frames", "5", "--no-wait"]);
    expect(sent()).not.toHaveProperty("machines");
    for (const bad of ["0", "9", "x"]) {
      await expect(
        run([
          "render",
          "blender",
          file,
          "--frames",
          "5",
          "--machines",
          bad,
          "--no-wait",
        ]),
      ).rejects.toMatchObject({ exitCode: EXIT.USAGE });
    }
    await expect(
      run([
        "render",
        "blender",
        file,
        "--frames",
        "5",
        "--within",
        "10",
        "--no-wait",
      ]),
    ).rejects.toMatchObject({ exitCode: EXIT.USAGE });
  });

  it("--test quotes several machines and the count that fits a time", () => {
    const quote = (frames: number, timing: Record<string, unknown>) =>
      testQuote(
        {
          gpu: "half",
          credits_per_minute: 2,
          timing: { frames_rendered: 3, procs: 1, fetch_s: 0, ...timing },
          cost: { start_up_seconds: 15, idle_seconds: 60 },
        },
        { start: 1, end: frames },
      )!;
    const q = quote(400, { first_frame_s: 30, steady_s_per_frame: 6 });
    expect(segmentsFor(400)).toBe(10);
    // The server grows the chunk past 2,000 segments: 2,001 one-frame segments become 1,001.
    expect(effectiveChunk(2001, 1)).toBe(2);
    expect(segmentsFor(2001, 1)).toBe(1001);
    const one = machinesEstimate(q, 1);
    const four = machinesEstimate(q, 4);
    // One machine: 15 s + 30 s + 399 x 6 s. Four take whole 40-frame segments in turn: the slowest
    // renders 3 of the 10, 120 frames.
    expect(one.seconds).toBe(15 + 30 + 399 * 6);
    expect(four.seconds).toBe(15 + 30 + 119 * 6);
    expect(four.billed_minutes).toBeGreaterThan(one.billed_minutes);
    expect(four.billed_minutes).toBeLessThan(one.billed_minutes * 1.2);
    // Never more machines than segments.
    expect(machinesEstimate(q, 8, 200).machines).toBe(2);
    // 41 frames at 6 s with 40-frame segments: one machine renders a whole 40-frame segment.
    const short = quote(41, { first_frame_s: 6, steady_s_per_frame: 6 });
    expect(machinesEstimate(short, 2).seconds).toBe(15 + 6 + 39 * 6);
    expect(machinesWithin(short, 3)).toMatchObject({ fits: false });
    // An older worker's wall time per frame already counts its processes.
    const old = testQuote(
      {
        gpu: "full",
        credits_per_minute: 4,
        timing: { frames_rendered: 3, procs: 3, seconds_per_frame: 4 },
        cost: { start_up_seconds: 15, idle_seconds: 60 },
      },
      { start: 1, end: 300 },
    )!;
    expect(machinesEstimate(old, 1).seconds).toBe(15 + 300 * 4);
    // A deadline is compared with unrounded seconds: 62 s does not fit 1 minute.
    const tiny = quote(1, { first_frame_s: 47, steady_s_per_frame: 47 });
    expect(machinesEstimate(tiny, 1).seconds).toBe(62);
    expect(machinesWithin(tiny, 1)).toMatchObject({ fits: false });
    const fit = machinesWithin(q, 15);
    expect(fit.fits).toBe(true);
    expect(fit.seconds).toBeLessThanOrEqual(15 * 60);
    expect(machinesEstimate(q, fit.machines - 1).seconds).toBeGreaterThan(
      15 * 60,
    );
    expect(machinesWithin(q, 1)).toMatchObject({ fits: false, machines: 8 });
    const lines = testQuoteLines(q, {
      start: 1,
      end: 400,
      machines: 4,
      within: 15,
    });
    expect(lines[2]).toMatch(
      /^On 4 machines \(--machines 4\): about [\d.]+ min/,
    );
    expect(lines[3]).toMatch(
      new RegExp(`^To finish within 15 min: --machines ${fit.machines} `),
    );
    // Without --machines or --within, the quote is what it was.
    expect(testQuoteLines(q, { start: 1, end: 400 })).toHaveLength(2);
    expect(testDocument({ start: 1, end: 400 }, q)).toEqual({
      frames: { start: 1, end: 400 },
      estimate: q,
    });
    expect(
      testDocument({ start: 1, end: 400, machines: 4, within: 15 }, q),
    ).toMatchObject({
      machines_estimate: { machines: 4 },
      within: { fits: true },
    });
  });

  it("an older server's page is totalled after --name too, and says it is the page", async () => {
    tools({
      cloud_render_list: {
        jobs: [
          {
            job_id: JOB,
            name: "Film A",
            status: "done",
            cost: { gpu_seconds: 60, credits: 2 },
          },
          {
            job_id: "job_00000000000000bb",
            name: "Film B",
            status: "done",
            cost: { gpu_seconds: 30, credits: 1 },
          },
        ],
        machines: [],
      },
    });
    await run(["render", "list", "--name", "Film A", "--name-prefix", "Film"]);
    expect(output().jobs.map((j: any) => j.name)).toEqual(["Film A"]);
    expect(output().totals).toEqual({
      jobs: 1,
      gpu_seconds: 60,
      credits: 2,
      scope: "page",
    });
  });

  it("status says how many machines work on a shared job; single-machine jobs say nothing", () => {
    expect(machinesText({ machines: 1 })).toBeUndefined();
    expect(machinesText({})).toBeUndefined();
    expect(machinesText({ machines: 4, machines_working: [] })).toBe(
      "up to 4 at once",
    );
    expect(
      machinesText({
        machines: 4,
        machines_working: [{ spot: true }, { spot: false }, { spot: true }],
      }),
    ).toBe("3 of up to 4 working (2 Spot)");
  });

  it("--no-spot keeps the job on regular GPUs; by default the server decides", async () => {
    const { file } = writeFile("scene.blend", 10);
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: { ...submitted, spot: "never" },
    });
    await run([
      "render",
      "blender",
      file,
      "--frames",
      "5",
      "--no-spot",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "cloud_render_submit",
      expect.objectContaining({ spot: "never" }),
    );
    mocks.callTool.mockClear();
    await run(["render", "blender", file, "--frames", "5", "--no-wait"]);
    const call = mocks.callTool.mock.calls.find(
      (c) => c[0] === "cloud_render_submit",
    );
    expect(call?.[1]).not.toHaveProperty("spot");
  });

  it("sends --gpu auto by default, and drops it for a server from before auto", async () => {
    const { file } = writeFile("scene.blend", 10);
    let submits = 0;
    mocks.callTool.mockImplementation(async (name: string, args: any) => {
      if (name === "cloud_render_upload_scene") return { exists: true };
      if (name === "cloud_render_submit") {
        submits++;
        if (args.gpu === "auto")
          throw new ToolError(
            "cloud_render_submit",
            "gpu must be one of full, half, quarter",
            {
              http_status: 400,
              error: "gpu must be one of full, half, quarter",
            },
          );
        return { ...submitted, gpu: "full" };
      }
      throw new Error(`unexpected tool ${name}`);
    });
    await run(["render", "blender", file, "--frames", "5", "--no-wait"]);
    expect(submits).toBe(2);
    const calls = mocks.callTool.mock.calls.filter(
      (c) => c[0] === "cloud_render_submit",
    );
    expect(calls[0]?.[1]).toMatchObject({ gpu: "auto" });
    expect(calls[1]?.[1]).not.toHaveProperty("gpu");
    expect(output()).toMatchObject({
      gpu: "full",
      gpu_auto: false,
      gpu_auto_fallback: true,
    });
    // An explicit size is never sent again without it.
    mocks.callTool.mockReset();
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: new ToolError(
        "cloud_render_submit",
        "gpu must be one of full",
        {
          http_status: 400,
        },
      ),
    });
    await expect(
      run([
        "render",
        "blender",
        file,
        "--frames",
        "5",
        "--gpu",
        "half",
        "--no-wait",
      ]),
    ).rejects.toThrow(/gpu must be one of full/);
    expect(
      mocks.callTool.mock.calls.filter((c) => c[0] === "cloud_render_submit"),
    ).toHaveLength(1);
  });

  it("refuses --fps above 240 before uploading anything", async () => {
    const { file } = writeFile("scene.blend", 10);
    await expect(
      run(["render", "blender", file, "--frames", "1-2", "--fps", "241"]),
    ).rejects.toMatchObject({ exitCode: EXIT.USAGE });
    expect(mocks.callTool).not.toHaveBeenCalled();
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: submitted,
    });
    await run([
      "render",
      "blender",
      file,
      "--frames",
      "1-2",
      "--fps",
      "240",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "cloud_render_submit",
      expect.objectContaining({ fps: 240 }),
    );
  });

  it("--test renders 3 frames as a normal job and quotes the whole range", async () => {
    const { file } = writeFile("shot.blend", 10);
    tools(
      {
        cloud_render_upload_scene: { exists: true },
        cloud_render_submit: { ...submitted, gpu: "half", gpu_auto: true },
      },
      [
        {
          job_id: JOB,
          status: "done",
          gpu: "half",
          gpu_auto: true,
          clip_url: CLIP_URL,
          credits_per_minute: 2.17,
          timing: {
            frames_rendered: 3,
            first_frame_s: 30,
            steady_s_per_frame: 6,
            procs: 1,
          },
          cost: { credits: 1.4, start_up_seconds: 15, idle_seconds: 80 },
        },
      ],
    );
    network();
    await run([
      "render",
      "blender",
      file,
      "--frames",
      "1-240",
      "--test",
      "--out",
      tmp,
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "cloud_render_submit",
      expect.objectContaining({
        start: 1,
        end: 3,
        gpu: "auto",
        name: "shot 1-3 test",
      }),
    );
    const result = output();
    expect(result.test.frames).toEqual({ start: 1, end: 240 });
    expect(result.test.estimate).toMatchObject({
      frames: 240,
      first_frame_s: 30,
      steady_s_per_frame: 6,
    });
    await expect(
      run([
        "render",
        "blender",
        file,
        "--frames",
        "1-240",
        "--test",
        "--no-wait",
      ]),
    ).rejects.toMatchObject({ exitCode: EXIT.USAGE });
  });

  it("list --since and --offset page through jobs", async () => {
    tools({
      cloud_render_list: {
        jobs: [{ job_id: JOB, name: "a", status: "done" }],
        machines: [],
        next_offset: 40,
      },
    });
    await run([
      "render",
      "list",
      "--since",
      "2026-11-20",
      "--offset",
      "20",
      "--limit",
      "20",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_list", {
      limit: 20,
      since: new Date(2026, 10, 20).toISOString(),
      offset: 20,
    });
    expect(output().next_offset).toBe(40);
    mocks.callTool.mockClear();
    // Without paging flags the request is what it always was.
    await run(["render", "list"]);
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_list", {});
    mocks.callTool.mockClear();
    tools({
      cloud_render_list: {
        jobs: [{ job_id: JOB, name: "film117 s1", status: "done" }],
        machines: [],
        next_offset: null,
        totals: { jobs: 1, gpu_seconds: 60, credits: 2.2 },
      },
    });
    stdout.length = 0;
    await run(["render", "list", "--name-prefix", "film117 "]);
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_list", {
      name_prefix: "film117 ",
    });
    expect(output().totals).toEqual({ jobs: 1, gpu_seconds: 60, credits: 2.2 });
  });

  it("render batch submits every line, waits out a full queue, retries, and finds a lost reply", async () => {
    const a = writeFile("a.blend", 10).file;
    const b = writeFile("b.blend", 12).file;
    const list = path.join(tmp, "batch.csv");
    fs.writeFileSync(
      list,
      [
        "scene, frames, name, gpu",
        "# shot A",
        `${a}, 1-40, A one`,
        `${a}, 41-80, A two, quarter`,
        `${b}, 1-10, "B, the end", full`,
        `${b}, 11-20, B lost`,
      ].join("\n"),
    );
    const seen: string[] = [];
    let queueFull = 1;
    let flaky = 1;
    // The queue-full wait is 30 s and the retry 2 s: run them on a fake clock.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    mocks.callTool.mockImplementation(async (name: string, args: any) => {
      if (name === "cloud_render_upload_scene") return { exists: true };
      if (name === "cloud_render_list") {
        return {
          jobs: [
            {
              job_id: "job_000000000000000d",
              name: "B lost",
              start: 11,
              end: 20,
              status: "queued",
              created_at: new Date().toISOString(),
            },
            // An older job with the same name and frames is not this batch's.
            {
              job_id: "job_00000000000000ff",
              name: "B lost",
              start: 11,
              end: 20,
              status: "done",
              created_at: "2020-01-01T00:00:00Z",
            },
          ],
        };
      }
      if (name !== "cloud_render_submit") throw new Error(`unexpected ${name}`);
      seen.push(`${args.name}:${args.gpu}`);
      if (args.name === "A two" && queueFull-- > 0)
        throw new ToolError(
          "cloud_render_submit",
          "You already have 100 render jobs waiting.",
          {
            http_status: 409,
            code: "queue_full",
          },
        );
      if (args.name === "B, the end" && flaky-- > 0)
        throw new ToolError(
          "cloud_render_submit",
          "Cloud render had an internal error.",
          { http_status: 500 },
        );
      if (args.name === "B lost")
        throw new ToolError("cloud_render_submit", "Something odd", {
          http_status: 400,
        });
      return {
        job_id: `job_${String(seen.length).padStart(16, "0")}`,
        status: "queued",
        gpu: args.gpu === "auto" ? "half" : args.gpu,
        gpu_auto: args.gpu === "auto",
      };
    });
    try {
      let finished = false;
      const done = run(["render", "batch", list, "--concurrency", "2"]).finally(
        () => {
          finished = true;
        },
      );
      // Advance the fake clock, and give real file I/O (hashing the scenes) its turn each time:
      // on slower machines the work outlasts a fixed number of clock steps.
      for (let i = 0; i < 5000 && !finished; i++) {
        await vi.advanceTimersByTimeAsync(10_000);
        await new Promise((r) => setImmediate(r));
      }
      vi.useRealTimers();
      await done;
    } finally {
      vi.useRealTimers();
    }
    const result = output();
    expect(
      result.rows.map((r: any) => [r.line, r.frames, r.gpu, r.job_id !== null]),
    ).toEqual([
      [3, "1-40", "half", true],
      [4, "41-80", "quarter", true],
      [5, "1-10", "full", true],
      [6, "11-20", "auto", true],
    ]);
    expect(result.rows[3].job_id).toBe("job_000000000000000d");
    expect(result.missing).toBe(0);
    // Lines without a gpu use --gpu (auto); one upload per scene.
    expect(seen.filter((x) => x.startsWith("A two"))).toEqual([
      "A two:quarter",
      "A two:quarter",
    ]);
    expect(seen.filter((x) => x.startsWith("B, the end"))).toHaveLength(2);
    expect(
      mocks.callTool.mock.calls.filter(
        (c) => c[0] === "cloud_render_upload_scene",
      ),
    ).toHaveLength(2);
  });

  it("list on a server from before paging filters since here and says the offset was not used", async () => {
    mocks.json = false;
    const err: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((c: any) => {
      err.push(String(c));
      return true;
    });
    try {
      tools({
        cloud_render_list: {
          jobs: [
            {
              job_id: JOB,
              name: "new",
              status: "done",
              created_at: "2026-11-29T12:00:00Z",
            },
            {
              job_id: "job_00000000000000aa",
              name: "old",
              status: "done",
              created_at: "2026-11-01T12:00:00Z",
            },
          ],
          machines: [],
        },
      });
      await run([
        "render",
        "list",
        "--since",
        "2026-11-28T00:00:00Z",
        "--offset",
        "20",
      ]);
      const out = stdout.join("");
      expect(out).toContain("new");
      expect(out).not.toContain("job_00000000000000aa");
      expect(err.join("")).toContain("--offset was not applied");
    } finally {
      mocks.json = true;
    }
  });

  it("render batch exits with the credits code when the account is out of credits", async () => {
    const a = writeFile("a.blend", 10).file;
    const list = path.join(tmp, "batch.csv");
    fs.writeFileSync(list, `${a}, 1-10, one\n${a}, 11-20, two\n`);
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: new ToolError(
        "cloud_render_submit",
        "Not enough credits.",
        { http_status: 402 },
      ),
    });
    const before = process.exitCode;
    try {
      await run(["render", "batch", list]);
      expect(process.exitCode).toBe(EXIT.CREDITS);
      expect(output().missing).toBe(2);
    } finally {
      process.exitCode = before;
    }
  });

  it("render batch refuses two paths to identical files with the same frames", async () => {
    const { file: a, data } = writeFile("a.blend", 10);
    const b = path.join(tmp, "copy.blend");
    fs.writeFileSync(b, data);
    const list = path.join(tmp, "batch.csv");
    fs.writeFileSync(list, `${a}, 1-10\n${b}, 1-10\n`);
    tools({ cloud_render_upload_scene: { exists: true } });
    await expect(run(["render", "batch", list])).rejects.toThrow(
      /identical files/,
    );
    expect(
      mocks.callTool.mock.calls.some((c) => c[0] === "cloud_render_submit"),
    ).toBe(false);
  });

  it("render batch refuses a file that lists the same frames twice, before anything is sent", async () => {
    const a = writeFile("a.blend", 10).file;
    const list = path.join(tmp, "batch.tsv");
    fs.writeFileSync(list, `${a}\t1-10\tone\n${a}\t1-10\ttwo\n`);
    await expect(run(["render", "batch", list])).rejects.toThrow(
      /render the same frames/,
    );
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("--no-wait returns the job without polling", async () => {
    const { file } = writeFile("scene.blend", 10);
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: submitted,
    });
    await run(["render", "blender", file, "--frames", "5", "--no-wait"]);
    expect(mocks.callTool).not.toHaveBeenCalledWith(
      "cloud_render_status",
      expect.anything(),
    );
    expect(mocks.callTool).toHaveBeenCalledWith(
      "cloud_render_submit",
      expect.objectContaining({ start: 5, end: 5 }),
    );
    expect(output()).toMatchObject({
      job_id: JOB,
      status: "queued",
      uploaded: false,
      next_step: expect.stringContaining(`videodraft render wait ${JOB}`),
    });
  });

  it("exits with the credits code when a render pauses for credits", async () => {
    const { file } = writeFile("scene.blend", 10);
    tools(
      {
        cloud_render_upload_scene: { exists: true },
        cloud_render_submit: submitted,
      },
      [{ job_id: JOB, status: "paused", segments_done: 1, segments_total: 2 }],
    );
    await expect(
      run(["render", "blender", file, "--frames", "1-2", "--out", tmp]),
    ).rejects.toMatchObject({
      exitCode: EXIT.CREDITS,
      hint: expect.stringContaining(`videodraft render resume ${JOB}`),
    });
  });

  it("does not call a daily-limit or stop pause a credits problem", async () => {
    const { file } = writeFile("scene.blend", 10);
    const daily =
      "Daily Cloud render limit reached (8 GPU-hours in 24 hours). Resume it later.";
    for (const paused of [
      { pause_reason: "daily_limit", error: daily },
      { error: daily },
      {
        pause_reason: "user",
        error: "The machine was stopped. Resume the job to continue.",
      },
    ]) {
      tools(
        {
          cloud_render_upload_scene: { exists: true },
          cloud_render_submit: submitted,
        },
        [
          {
            job_id: JOB,
            status: "paused",
            segments_done: 1,
            segments_total: 2,
            ...paused,
          },
        ],
      );
      await expect(
        run(["render", "blender", file, "--frames", "1-2", "--out", tmp]),
      ).rejects.toMatchObject({
        exitCode: EXIT.ERROR,
        message: expect.stringContaining(paused.error),
        hint: expect.stringContaining(`videodraft render resume ${JOB}`),
      });
    }
    tools(
      {
        cloud_render_upload_scene: { exists: true },
        cloud_render_submit: submitted,
      },
      [
        {
          job_id: JOB,
          status: "paused",
          pause_reason: "credits",
          error: "Out of credits. Add credits, then resume the job.",
        },
      ],
    );
    await expect(
      run(["render", "blender", file, "--frames", "1-2", "--out", tmp]),
    ).rejects.toMatchObject({ exitCode: EXIT.CREDITS });
  });

  it("maps a 402 from the GPU service to the credits exit code", async () => {
    const { file } = writeFile("scene.blend", 10);
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: new ToolError(
        "cloud_render_submit",
        "A job needs at least 15 credits available to start.",
        { http_status: 402 },
      ),
    });
    await expect(
      run(["render", "blender", file, "--frames", "1-2"]),
    ).rejects.toMatchObject({ exitCode: EXIT.CREDITS });
    // The server's own wording is classified the same way.
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: new ToolError(
        "cloud_render_submit",
        "Insufficient credits. A job needs at least 15 credits available to start.",
        { http_status: 402 },
      ),
    });
    await expect(
      run(["render", "blender", file, "--frames", "1-2"]),
    ).rejects.toMatchObject({ exitCode: EXIT.CREDITS });
  });

  it("a failed render exits 1 and suggests resume", async () => {
    const { file } = writeFile("scene.blend", 10);
    tools(
      {
        cloud_render_upload_scene: { exists: true },
        cloud_render_submit: submitted,
      },
      [{ job_id: JOB, status: "failed", error: "Blender crashed" }],
    );
    await expect(
      run(["render", "blender", file, "--frames", "1-2"]),
    ).rejects.toMatchObject({
      exitCode: EXIT.ERROR,
      message: expect.stringContaining("Blender crashed"),
    });
  });

  it.each([
    [["--frames", "10-1"], /before the first/],
    [["--frames", "1-2", "--blender", "3.6"], /--blender must be 5\.2 or 4\.5/],
    [
      ["--frames", "1-2", "--procs", "5"],
      /--procs must be a whole number from 1 to 4/,
    ],
    [["--frames", "1-2", "--fps", "0"], /--fps must be a whole number/],
  ])("rejects %j before any network call", async (flags, message) => {
    const { file } = writeFile("scene.blend", 10);
    await expect(run(["render", "blender", file, ...flags])).rejects.toThrow(
      message,
    );
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("needs an existing .blend file", async () => {
    const { file } = writeFile("scene.fbx", 10);
    await expect(
      run(["render", "blender", file, "--frames", "1"]),
    ).rejects.toThrow(/Expected a \.blend file/);
    await expect(
      run([
        "render",
        "blender",
        path.join(tmp, "missing.blend"),
        "--frames",
        "1",
      ]),
    ).rejects.toThrow(/Scene file not found/);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it.each([
    [["render", "status", JOB], "cloud_render_status", { job_id: JOB }],
    [["render", "list", "--limit", "5"], "cloud_render_list", { limit: 5 }],
    [["render", "list"], "cloud_render_list", {}],
    [["render", "cancel", JOB], "cloud_render_cancel", { job_id: JOB }],
    [["render", "resume", JOB], "cloud_render_resume", { job_id: JOB }],
    [["render", "machine"], "cloud_render_machine", {}],
    [["render", "stop"], "cloud_render_stop", {}],
    [["render", "prices"], "cloud_render_prices", {}],
  ])("%j calls %s", async (args, tool, toolArgs) => {
    const reply = { status: "queued", jobs: [] };
    mocks.callTool.mockResolvedValue(reply);
    await run(args);
    expect(mocks.callTool).toHaveBeenCalledWith(tool, toolArgs);
    expect(output()).toEqual(reply);
  });

  it("--name labels the job; an older server that keeps no name is not misquoted", async () => {
    const { file } = writeFile("main_v8_packed.blend", 10);
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: { ...submitted, name: "main_v8_packed 845-1350" },
    });
    await run(["render", "blender", file, "--frames", "845-1350", "--no-wait"]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "cloud_render_submit",
      expect.objectContaining({ name: "main_v8_packed 845-1350" }),
    );
    expect(output()).toMatchObject({
      name: "main_v8_packed 845-1350",
      next_step: expect.stringContaining("Waiting for a GPU is not billed"),
    });

    stdout.length = 0;
    tools({
      cloud_render_upload_scene: { exists: true },
      cloud_render_submit: submitted,
    });
    await run([
      "render",
      "blender",
      file,
      "--frames",
      "845-1350",
      "--name",
      "  S7  final ",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "cloud_render_submit",
      expect.objectContaining({ name: "S7 final" }),
    );
    expect(output().name).toBeNull();
  });

  it("refuses a --name that is empty, too long or looks like a job id", async () => {
    const { file } = writeFile("scene.blend", 10);
    for (const name of ["   ", "x".repeat(81), JOB, JOB.toUpperCase()]) {
      await expect(
        run(["render", "blender", file, "--frames", "1", "--name", name]),
      ).rejects.toMatchObject({ exitCode: EXIT.USAGE });
    }
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("status, wait, cancel and resume take a job's name: the newest job with it", async () => {
    const older = {
      job_id: "job_00000000000000aa",
      name: "S4 final",
      status: "done",
      created_at: "2026-11-13T16:00:00Z",
    };
    const newer = {
      job_id: JOB,
      name: "S4 final",
      status: "running",
      created_at: "2026-11-13T17:00:00Z",
    };
    const other = {
      job_id: "job_00000000000000bb",
      name: "other",
      status: "queued",
      created_at: "2026-11-13T18:00:00Z",
    };
    mocks.callTool.mockImplementation(async (tool: string, args: any) => {
      if (tool === "cloud_render_list") return { jobs: [older, newer, other] };
      if (tool === "cloud_render_status")
        return { job_id: args.job_id, status: "running" };
      if (tool === "cloud_render_cancel")
        return { job_id: args.job_id, status: "cancelled" };
      throw new Error(`unexpected tool ${tool}`);
    });
    await run(["render", "status", "s4  FINAL"]);
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_list", {
      name: "s4 FINAL",
      limit: 100,
    });
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_status", {
      job_id: JOB,
    });
    await run(["render", "cancel", "S4 final"]);
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_cancel", {
      job_id: JOB,
    });
  });

  it("refuses to guess between two jobs of one name, and says when none has it", async () => {
    mocks.callTool.mockResolvedValue({
      jobs: [
        {
          job_id: "job_00000000000000aa",
          name: "S4",
          status: "queued",
          created_at: "2026-11-13T16:00:00Z",
        },
        {
          job_id: "job_00000000000000bb",
          name: "S4",
          status: "running",
          created_at: "2026-11-13T17:00:00Z",
        },
        // A server from before names returns jobs without them: never a match.
        {
          job_id: "job_00000000000000cc",
          status: "queued",
          created_at: "2026-11-13T18:00:00Z",
        },
      ],
    });
    await expect(run(["render", "cancel", "S4"])).rejects.toMatchObject({
      exitCode: EXIT.USAGE,
      message: expect.stringContaining("job_00000000000000aa"),
    });
    await expect(run(["render", "status", "nope"])).rejects.toThrow(
      /No render job is named "nope"/,
    );
    expect(mocks.callTool).not.toHaveBeenCalledWith(
      "cloud_render_cancel",
      expect.anything(),
    );
  });

  it("list --name asks the server and filters for older servers too", async () => {
    mocks.callTool.mockResolvedValue({
      jobs: [
        { job_id: JOB, name: "S4", status: "done" },
        { job_id: "job_00000000000000bb", name: "S5", status: "done" },
      ],
      machines: [],
    });
    await run(["render", "list", "--name", "s4"]);
    expect(mocks.callTool).toHaveBeenCalledWith("cloud_render_list", {
      name: "s4",
    });
    expect(output().jobs.map((j: any) => j.job_id)).toEqual([JOB]);
  });

  it("cancel reports what the job cost", async () => {
    mocks.callTool.mockImplementation(async (tool: string) =>
      tool === "cloud_render_cancel"
        ? { job_id: JOB, status: "cancelled" }
        : {
            job_id: JOB,
            status: "cancelled",
            wait_seconds: 95,
            cost: { credits: 0, gpu_seconds: 0, final: true },
          },
    );
    await run(["render", "cancel", JOB]);
    expect(output()).toMatchObject({
      status: "cancelled",
      wait_seconds: 95,
      cost: { credits: 0, final: true },
    });
  });

  describe("what a person sees", () => {
    let stderr: string[];
    beforeEach(() => {
      mocks.json = false;
      stderr = [];
      vi.spyOn(process.stderr, "write").mockImplementation((chunk: any) => {
        stderr.push(String(chunk));
        return true;
      });
    });
    afterEach(() => {
      mocks.json = true;
    });

    it("render machine never shows a machine waiting for a GPU as billed", async () => {
      mocks.callTool.mockResolvedValue({
        state: "running",
        credits_per_minute: 3.76,
        billing_credits_per_minute: 3.76,
        machines: [
          {
            name: "vd-a",
            gpu: "full",
            state: "running",
            phase: "rendering",
            billing: true,
            zone: "us-south1-a",
            job_id: JOB,
            credits_per_minute: 3.76,
          },
          {
            name: "vd-b",
            gpu: "full",
            state: "starting",
            phase: "waiting",
            billing: false,
            zone: "us-central1-b",
            job_id: "job_00000000000000aa",
            credits_per_minute: 3.76,
          },
        ],
        billed_24h: { seconds: 441, credits: 27.64 },
        billed_all_time: { seconds: 4020, credits: 228.25 },
        balance: 12000,
      });
      await run(["render", "machine"]);
      const text = stdout.join("");
      expect(text).toContain(
        "2 machines: 1 rendering, 1 waiting for a GPU (not billed)",
      );
      expect(text).toMatch(/billing now\s+3\.76 credits per minute/);
      expect(text).toContain("27.64 credits for 7m 21s of GPU time");
      expect(text).toContain("228.25 credits for 1h 7m of GPU time");
      expect(text).toMatch(
        /vd-b\s+full\s+waiting for a GPU \(not billed\)\s+us-central1-b\s+not billed/,
      );
      // A waiting machine's last job is history, not what it does now.
      expect(text).not.toContain("job_00000000000000aa");
      expect(text).not.toContain("burning");
      expect(stderr.join("")).toContain("Waiting for a GPU is not billed");
    });

    it("render wait says the wait is free and where the billed time went", async () => {
      tools({}, [
        {
          job_id: JOB,
          name: "S4",
          status: "queued",
          wait_seconds: 30,
          machine: { phase: "waiting" },
          cost: { credits: 0 },
        },
        {
          job_id: JOB,
          name: "S4",
          status: "queued",
          queued_seconds: 420,
          machine: { phase: "waiting" },
          cost: { credits: 0 },
        },
        {
          job_id: JOB,
          name: "S4",
          status: "running",
          segments_done: 1,
          segments_total: 2,
          cost: { credits: 1.2 },
        },
        {
          job_id: JOB,
          name: "S4",
          status: "done",
          clip_url: CLIP_URL,
          wait_seconds: 431,
          cost: {
            credits: 8.6,
            gpu_seconds: 138,
            start_up_seconds: 15,
            render_seconds: 38,
            idle_seconds: 85,
            final: true,
          },
        },
      ]);
      network();
      await run(["render", "wait", JOB, "--out", path.join(tmp, "s4.mp4")]);
      const log = stderr.join("");
      expect(log).toContain(`${JOB} (S4): waiting for a free GPU (not billed)`);
      expect(log).toContain("queued for 7m 0s");
      expect(log).toContain("Waiting for a GPU is not billed");
      expect(log).toContain(`${JOB} (S4): rendering (1/2 segments)`);
      expect(log).toContain(`${JOB} (S4): 8.6 credits.`);
      expect(log).toContain(
        "Billed 2m 18s of GPU time (start-up 15s, rendering 38s, idle before switch-off 1m 25s). Waited 7m 11s for a GPU, not billed.",
      );
    });

    it("render wait explains Spot once and says when Google reclaims a Spot machine", async () => {
      const note = "If no regular GPU is free for 5 minutes, ...";
      const asking = {
        job_id: JOB,
        name: "S4",
        status: "queued",
        spot: "auto",
        spot_credits_per_minute: 4.34,
        spot_note: note,
        spot_reclaims: 0,
        queued_seconds: 320,
        machine: { phase: "waiting" },
        cost: { credits: 0 },
      };
      const onSpot = {
        ...asking,
        status: "running",
        spot_note: note,
        segments_done: 1,
        segments_total: 2,
        machine: { phase: "rendering", spot: true },
        cost: { credits: 2 },
      };
      tools({}, [
        asking,
        asking,
        onSpot,
        { ...asking, spot_reclaims: 1, segments_done: 1, segments_total: 2 },
        { ...onSpot, spot_reclaims: 1 },
        {
          job_id: JOB,
          name: "S4",
          status: "done",
          spot: "auto",
          spot_reclaims: 1,
          clip_url: CLIP_URL,
          cost: { credits: 9, final: true },
        },
      ]);
      network();
      await run(["render", "wait", JOB, "--out", path.join(tmp, "s4.mp4")]);
      const log = stderr.join("");
      expect(log).toContain(
        `${JOB} (S4): waiting for a free GPU, regular or Spot (not billed)`,
      );
      expect(
        log.match(
          // A 5-minute head start on this server: the job asks for Spot once it has waited.
          /no regular GPU yet, so it also asks for a Spot GPU at 4\.34 credits per minute/g,
        ),
      ).toHaveLength(1);
      expect(log).toContain("Submit with --no-spot");
      expect(log).toContain(`${JOB} (S4): rendering on Spot (1/2 segments)`);
      // Said once, while it asked: not again when it starts rendering on Spot.
      expect(log).not.toContain("it renders on a Spot machine");
      expect(
        log.match(
          /Google reclaimed its Spot machine\. Finished segments are kept/g,
        ),
      ).toHaveLength(1);
    });

    it("render wait says so when a job goes straight to a Spot machine", async () => {
      tools({}, [
        {
          job_id: JOB,
          name: "S5",
          status: "running",
          spot: "auto",
          spot_credits_per_minute: 4.34,
          spot_note: "If no regular GPU is free for 5 minutes, ...",
          segments_done: 0,
          segments_total: 1,
          machine: { phase: "rendering", spot: true },
          cost: { credits: 1 },
        },
        {
          job_id: JOB,
          name: "S5",
          status: "done",
          clip_url: CLIP_URL,
          cost: { credits: 3, final: true },
        },
      ]);
      network();
      await run(["render", "wait", JOB, "--out", path.join(tmp, "s5.mp4")]);
      expect(stderr.join("")).toContain(
        `${JOB} (S5): it renders on a Spot machine at 4.34 credits per minute. Google can reclaim it`,
      );
    });

    it("render prices shows the Spot fallback", async () => {
      mocks.callTool.mockResolvedValue({
        gpus: [
          {
            id: "full",
            name: "RTX PRO 6000 (96 GB)",
            vram_gb: 96,
            credits_per_minute: 3.76,
            usd_per_hour: 2.2566,
            spot_credits_per_minute: 4.34,
          },
        ],
        spot: {
          gpus: ["full"],
          credits_per_minute: 4.34,
          after_minutes: 5,
          regions: 19,
          note: "If no regular GPU is free for 5 minutes, ...",
        },
      });
      await run(["render", "prices"]);
      const log = stderr.join("");
      expect(log).toContain(
        "Spot fallback: 4.34 credits/min on full, 19 regions.",
      );
      expect(log).toContain("If no regular GPU is free for 5 minutes");
    });

    it("does not say no GPU is available after one has been assigned", async () => {
      tools({}, [
        {
          job_id: JOB,
          status: "queued",
          wait_seconds: 420,
          machine: { phase: "starting" },
          cost: { credits: 0 },
        },
        { job_id: JOB, status: "done", clip_url: CLIP_URL },
      ]);
      network();
      await run(["render", "wait", JOB, "--out", path.join(tmp, "s4.mp4")]);
      expect(stderr.join("")).not.toContain("queued for 7m 0s");
    });

    it("does not claim a cancelled job is free before the final bill is known", async () => {
      mocks.callTool.mockImplementation(async (tool: string) =>
        tool === "cloud_render_cancel"
          ? { job_id: JOB, status: "cancelled" }
          : {
              job_id: JOB,
              status: "cancelled",
              cost: { credits: 0, gpu_seconds: 0, final: false },
            },
      );
      await run(["render", "cancel", JOB]);
      expect(stderr.join("")).toContain("0 credits so far");
      expect(stderr.join("")).not.toContain("No credits were charged");
    });

    it("does not infer account charges from a zero final job cost", async () => {
      mocks.callTool.mockImplementation(async (tool: string) =>
        tool === "cloud_render_cancel"
          ? { job_id: JOB, status: "cancelled" }
          : {
              job_id: JOB,
              status: "cancelled",
              cost: { credits: 0, gpu_seconds: 0, final: true },
            },
      );
      await run(["render", "cancel", JOB]);
      expect(stderr.join("")).toContain("Job cost: 0 credits");
      expect(stderr.join("")).toContain(
        "Machine charges not assigned to a job",
      );
      expect(stderr.join("")).toContain("only when the user asks");
      expect(stderr.join("")).not.toContain("it cost nothing");
    });
  });

  it("render wait downloads a finished job", async () => {
    tools({}, [{ job_id: JOB, status: "done", clip_url: CLIP_URL }]);
    network();
    const target = path.join(tmp, "final.mp4");
    await run(["render", "wait", JOB, "--out", target]);
    expect(fs.readFileSync(target, "utf8")).toBe("MP4DATA");
    expect(output().downloaded_files[0].path).toBe(target);
  });
});
