import { describe, expect, it } from "vitest";
import { ToolError, UsageError } from "../src/core/errors.js";
import {
  type BatchRow,
  type SubmitOutcome,
  duplicateRows,
  findLostJobs,
  isQueueFull,
  isRetryable,
  parseBatch,
  rowJob,
  splitBatchLine,
  submitRow,
  submitRows,
} from "../src/core/render-batch.js";

const GPUS = ["auto", "full", "half", "quarter"];
const row = (over: Partial<BatchRow> = {}): BatchRow => ({
  line: 1,
  scene: "a.blend",
  start: 1,
  end: 10,
  name: "a 1-10",
  ...over,
});
const queueFull = () =>
  new ToolError(
    "cloud_render_submit",
    "You already have 100 render jobs waiting.",
    {
      http_status: 409,
      code: "queue_full",
    },
  );
const serverError = () =>
  new ToolError("cloud_render_submit", "Cloud render had an internal error.", {
    http_status: 500,
  });

describe("render batch files", () => {
  it("splits on tabs, or on commas with quoted fields", () => {
    expect(splitBatchLine("a.blend\t1-10\tS4, final")).toEqual([
      "a.blend",
      "1-10",
      "S4, final",
    ]);
    expect(splitBatchLine('a.blend, 1-10, "S4, ""final""", half')).toEqual([
      "a.blend",
      "1-10",
      'S4, "final"',
      "half",
    ]);
    expect(() => splitBatchLine('a.blend, 1-10, "open')).toThrow(
      /unclosed quote/,
    );
  });

  it("reads one render per line, skipping comments, blanks and a header", () => {
    const rows = parseBatch(
      [
        "scene,frames,name,gpu",
        "",
        "# first shot",
        "a.blend, 1-40, A",
        "b.blend,7",
        "c.blend, 5-9, , quarter",
      ].join("\n"),
      { gpus: GPUS },
    );
    expect(rows).toEqual([
      { line: 4, scene: "a.blend", start: 1, end: 40, name: "A" },
      { line: 5, scene: "b.blend", start: 7, end: 7 },
      { line: 6, scene: "c.blend", start: 5, end: 9, gpu: "quarter" },
    ]);
  });

  it("lists every bad line at once", () => {
    let error: unknown;
    try {
      parseBatch(
        [
          "a.blend, 10-1",
          ", 1-2",
          "a.blend, x",
          "a.blend, 1-2, n, huge",
          "a.blend,1,2,3,4,5",
          "a.blend, 1-2, n, full, 9",
        ].join("\n"),
        {
          gpus: GPUS,
        },
      );
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(UsageError);
    const text = (error as Error).message;
    expect(text).toContain("6 problems");
    expect(text).toContain("line 1: the last frame is before the first");
    expect(text).toContain("line 2: the scene is missing");
    expect(text).toContain("line 3: frames must be a range");
    expect(text).toContain(
      'line 4: gpu must be auto, full, half, quarter (got "huge")',
    );
    expect(text).toContain(
      "line 5: expected scene, frames, name, gpu and machines",
    );
    expect(text).toContain(
      'line 6: machines must be a whole number from 1 to 8 (got "9")',
    );
    expect(() => parseBatch("# nothing\n\n", { gpus: GPUS })).toThrow(
      /no renders/,
    );
  });

  it("reads a machines column, left out by default", () => {
    const rows = parseBatch("a.blend, 1-240, long, full, 4\nb.blend, 1-2", {
      gpus: GPUS,
    });
    expect(rows[0]).toMatchObject({ name: "long", gpu: "full", machines: 4 });
    expect("machines" in (rows[1] as object)).toBe(false);
  });

  it("checks names with the caller's rule", () => {
    expect(() =>
      parseBatch("a.blend, 1-2, job_0123456789abcdef", {
        gpus: GPUS,
        nameOk: (n) => {
          if (n.startsWith("job_"))
            throw new UsageError("--name must not look like a job id.");
          return n;
        },
      }),
    ).toThrow(/line 1: --name must not look like a job id/);
  });

  it("finds lines the server would fold into one job", () => {
    const rows = [
      row({ line: 1 }),
      row({ line: 2, name: "other" }),
      row({ line: 3, gpu: "full" }),
    ];
    expect(duplicateRows(rows, (r) => r.gpu ?? "auto")).toEqual([
      "lines 1 and 2 render the same frames (1-10) of a.blend on auto",
    ]);
  });
});

describe("render batch submits", () => {
  const noSleep = async () => {};

  it("tells a full queue and passing trouble apart from real refusals", () => {
    expect(isQueueFull(queueFull())).toBe(true);
    expect(isQueueFull(serverError())).toBe(false);
    expect(isRetryable(serverError())).toBe(true);
    expect(isRetryable(new ToolError("x", "slow", { http_status: 429 }))).toBe(
      true,
    );
    expect(
      isRetryable(
        new ToolError("x", "Not enough credits", { http_status: 402 }),
      ),
    ).toBe(false);
    expect(
      isRetryable(
        new ToolError("x", "Upload the scene first.", {
          http_status: 409,
          code: "scene_missing",
        }),
      ),
    ).toBe(false);
  });

  it("waits for room in a full queue, then submits", async () => {
    const waits: number[] = [];
    let calls = 0;
    const out = await submitRow(
      row(),
      async () => {
        if (calls++ < 3) throw queueFull();
        return { job_id: "job_1", status: "queued" };
      },
      {
        concurrency: 1,
        queueWaitMs: 3_600_000,
        sleep: noSleep,
        onWait: (_r, _w, ms) => waits.push(ms),
      },
    );
    expect(out).toMatchObject({ job: { job_id: "job_1" }, tries: 4 });
    expect(waits).toEqual([30_000, 45_000, 67_500]);
  });

  it("gives up on a queue that stays full past --queue-wait", async () => {
    let clock = 0;
    const out = await submitRow(
      row(),
      async () => {
        throw queueFull();
      },
      {
        concurrency: 1,
        queueWaitMs: 100_000,
        now: () => clock,
        sleep: async (ms) => {
          clock += ms;
        },
      },
    );
    expect(out.job).toBeUndefined();
    expect(out.error).toMatch(/^not submitted: the queue stayed full/);
  });

  it("retries passing errors a few times, and real refusals never", async () => {
    let calls = 0;
    const ok = await submitRow(
      row(),
      async () => {
        if (calls++ < 2) throw serverError();
        return { job_id: "job_2", status: "queued", already_submitted: true };
      },
      { concurrency: 1, queueWaitMs: 0, sleep: noSleep },
    );
    // The retry got the job the first try had queued: the server's duplicate check.
    expect(ok).toMatchObject({
      job: { job_id: "job_2" },
      tries: 3,
      already: true,
    });
    calls = 0;
    const down = await submitRow(
      row(),
      async () => {
        calls++;
        throw serverError();
      },
      { concurrency: 1, queueWaitMs: 0, sleep: noSleep, maxTries: 3 },
    );
    expect(calls).toBe(3);
    expect(down.error).toMatch(/internal error/);
    calls = 0;
    const refused = await submitRow(
      row(),
      async () => {
        calls++;
        throw new ToolError("x", "Not enough credits.", { http_status: 402 });
      },
      { concurrency: 1, queueWaitMs: 0, sleep: noSleep },
    );
    expect(calls).toBe(1);
    expect(refused.error).toBe("Not enough credits.");
  });

  it("before a retry, takes the job a lost reply had queued instead of submitting again", async () => {
    let submits = 0;
    let lookups = 0;
    const out = await submitRow(
      row(),
      async () => {
        submits++;
        throw serverError();
      },
      {
        concurrency: 1,
        queueWaitMs: 0,
        sleep: noSleep,
        // The first call did queue the job, and it already finished: the server's duplicate
        // check no longer matches it, so only the lookup stops a second paid copy.
        lookup: async () =>
          ++lookups === 1 ? { job_id: "job_done", status: "done" } : null,
      },
    );
    expect(submits).toBe(1);
    expect(out).toMatchObject({ job: { job_id: "job_done" }, already: true });
  });

  it("never submits again while it cannot tell whether a lost call queued the job", async () => {
    let submits = 0;
    const out = await submitRow(
      row(),
      async () => {
        submits++;
        throw serverError();
      },
      {
        concurrency: 1,
        queueWaitMs: 0,
        sleep: noSleep,
        maxTries: 4,
        lookup: async () => {
          throw serverError();
        },
      },
    );
    expect(submits).toBe(1);
    expect(out.job).toBeUndefined();
    expect(out.error).toMatch(/^unknown whether it was submitted/);
  });

  it("tells two scenes apart that share a name and frames, by their scene", () => {
    const since = Date.parse("2026-11-29T10:00:00Z");
    const at = "2026-11-29T10:01:00Z";
    const jobs = [
      {
        job_id: "day",
        start: 1,
        end: 10,
        gpu: "half",
        gpu_auto: true,
        created_at: at,
        scene_sha: "aaa",
      },
    ];
    const gpuFor = (r: BatchRow) => r.gpu ?? "auto";
    expect(rowJob(row(), jobs, since, gpuFor, "bbb")).toBeNull();
    expect(rowJob(row(), jobs, since, gpuFor, "aaa")?.job_id).toBe("day");
  });

  it("matches a row's job by frames, GPU choice and time", () => {
    const since = Date.parse("2026-11-29T10:00:00Z");
    const at = "2026-11-29T10:01:00Z";
    const jobs = [
      {
        job_id: "explicit_half",
        start: 1,
        end: 10,
        gpu: "half",
        gpu_auto: false,
        created_at: at,
      },
      {
        job_id: "auto_moved",
        start: 1,
        end: 10,
        gpu: "full",
        gpu_auto: true,
        created_at: at,
      },
      {
        job_id: "other_frames",
        start: 11,
        end: 20,
        gpu: "half",
        gpu_auto: true,
        created_at: at,
      },
    ];
    const gpuFor = (r: BatchRow) => r.gpu ?? "auto";
    expect(rowJob(row(), jobs, since, gpuFor)?.job_id).toBe("auto_moved");
    expect(rowJob(row({ gpu: "half" }), jobs, since, gpuFor)?.job_id).toBe(
      "explicit_half",
    );
    expect(rowJob(row({ gpu: "quarter" }), jobs, since, gpuFor)).toBeNull();
    // An older server says nothing about auto: its job counts.
    expect(
      rowJob(
        row(),
        [{ job_id: "old", start: 1, end: 10, gpu: "full", created_at: at }],
        since,
        gpuFor,
      )?.job_id,
    ).toBe("old");
  });

  it("keeps at most `concurrency` submits in flight and the batch's order", async () => {
    let inFlight = 0;
    let most = 0;
    const rows = Array.from({ length: 30 }, (_, i) =>
      row({ line: i + 1, start: i * 10 + 1, end: i * 10 + 10 }),
    );
    const out = await submitRows(
      rows,
      async (r) => {
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise((res) => setTimeout(res, Math.random() * 5));
        inFlight--;
        return { job_id: `job_${r.line}`, status: "queued" };
      },
      { concurrency: 4, queueWaitMs: 0, sleep: noSleep },
    );
    expect(most).toBeLessThanOrEqual(4);
    expect(out.map((o) => o.job?.job_id)).toEqual(
      rows.map((r) => `job_${r.line}`),
    );
  });

  it("finds a job whose reply was lost, made since the batch began", async () => {
    const since = Date.parse("2026-11-29T10:00:00Z");
    const outcomes: SubmitOutcome[] = [
      {
        row: row({ name: "lost" }),
        tries: 5,
        error: "Could not reach the Cloud render service.",
      },
      {
        row: row({ name: "full queue" }),
        tries: 9,
        error: "not submitted: the queue stayed full",
      },
      { row: row({ name: "old" }), tries: 1, error: "timeout" },
    ];
    await findLostJobs(
      outcomes,
      async (name) =>
        name === "lost"
          ? [
              {
                job_id: "job_lost",
                start: 1,
                end: 10,
                created_at: "2026-11-29T10:00:05Z",
              },
            ]
          : name === "old"
            ? [
                {
                  job_id: "job_old",
                  start: 1,
                  end: 10,
                  created_at: "2026-11-28T10:00:00Z",
                },
              ]
            : [
                {
                  job_id: "job_never",
                  start: 1,
                  end: 10,
                  created_at: "2026-11-29T10:00:05Z",
                },
              ],
      since,
    );
    expect(outcomes[0]).toMatchObject({
      job: { job_id: "job_lost" },
      error: undefined,
    });
    // Never submitted: nothing to find. Older than the batch: not this batch's.
    expect(outcomes[1]?.job).toBeUndefined();
    expect(outcomes[2]?.job).toBeUndefined();
  });
});
