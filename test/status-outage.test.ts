/**
 * Waiting for a paid job through a bad connection. A status check that fails
 * says nothing about the job, so the wait goes on; when it does end, the error
 * names the job and the command that picks it up again.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoDraftClient } from "../src/core/rpc.js";
import {
  AuthError,
  CliError,
  RpcError,
  TimeoutError,
  ToolError,
} from "../src/core/errors.js";
import { handleAsyncJob } from "../src/commands/generate.js";
import {
  pollGeneration,
  pollGenerationsBatch,
  STATUS_OUTAGE_MS,
} from "../src/core/poll.js";

const JOB = "1f0a7a52-6f0e-4d57-9d0e-0a8f0c1b2d3e";
const OTHER = "2f0a7a52-6f0e-4d57-9d0e-0a8f0c1b2d3e";
const CLIP = "https://cdn.videodraft.ai/user/vid/clip.mp4";
const MINUTE = 60_000;

const running = { status: "processing" };
const finished = { status: "completed", outputUrls: [CLIP] };
const failed = { status: "failed", error: "The provider refused the prompt." };

type Reply = { data: unknown } | { toolError: string; data?: unknown };
const answer = (data: unknown): Reply => ({ data });

/** A real client whose server is `serve`: it answers each job, or throws. */
function clientFor(serve: (jobId: string) => Reply | Response) {
  const fetchImpl = vi.fn(async (_url: unknown, init: any) => {
    const body = JSON.parse(init.body);
    const calls = Array.isArray(body) ? body : [body];
    const replies = calls.map((call) => serve(call.params.arguments.job_id));
    const whole = replies.find((reply) => reply instanceof Response);
    if (whole) return (whole as Response).clone();
    const results = replies.map((reply: any, index) => ({
      jsonrpc: "2.0",
      id: calls[index].id,
      result: {
        isError: "toolError" in reply,
        content: [
          {
            type: "text",
            text:
              "toolError" in reply
                ? `Error: ${reply.toolError}`
                : JSON.stringify(reply.data),
          },
        ],
        ...("toolError" in reply && reply.data
          ? { structuredContent: reply.data }
          : {}),
      },
    }));
    return Response.json(Array.isArray(body) ? results : results[0]);
  });
  const client = new VideoDraftClient({
    baseUrl: "https://example.test",
    tokenProvider: { getAccessToken: async () => "vd_mcp_test" },
    fetchImpl: fetchImpl as unknown as typeof fetch,
  });
  return { client, requests: fetchImpl };
}

/** The ways one status check can fail while the job itself is fine. */
const BLIPS: Array<[string, () => Reply | Response]> = [
  [
    "a dropped connection",
    () => {
      throw new TypeError("fetch failed");
    },
  ],
  [
    "a request that timed out",
    () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    },
  ],
  ["HTTP 502", () => new Response("Bad gateway", { status: 502 })],
  ["HTTP 503", () => Response.json({ error: "Busy" }, { status: 503 })],
  [
    "HTTP 429",
    () => Response.json({ error: { message: "Rate limit" } }, { status: 429 }),
  ],
  ["a page instead of JSON", () => new Response("<html>Wi-Fi login</html>")],
  [
    "a failure inside the status tool",
    () => ({
      toolError: "Network error calling /api/status: fetch failed",
      data: { http_status: 503 },
    }),
  ],
];

/** Lets timers run until the promise settles, and returns how it did. */
async function settle<T>(promise: Promise<T>): Promise<{
  value?: T;
  error?: any;
  minutes: number;
}> {
  const startedAt = Date.now();
  let outcome: { value?: T; error?: any } | undefined;
  promise.then(
    (value) => (outcome = { value }),
    (error) => (outcome = { error }),
  );
  while (!outcome) await vi.advanceTimersByTimeAsync(1_000);
  return { ...outcome, minutes: (Date.now() - startedAt) / MINUTE };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("one failed status check does not end the wait", () => {
  it.each(BLIPS)("%s, for one job", async (_name, blip) => {
    let checks = 0;
    const { client } = clientFor(() => {
      checks += 1;
      if (checks === 2) return blip();
      return answer(checks < 4 ? running : finished);
    });
    const { value, error } = await settle(pollGeneration(client, JOB));
    expect(error).toBeUndefined();
    expect(value).toMatchObject({ status: "completed", outputUrls: [CLIP] });
  });

  it.each(BLIPS)("%s, for several jobs", async (_name, blip) => {
    const checks: Record<string, number> = {};
    const { client } = clientFor((job) => {
      checks[job] = (checks[job] ?? 0) + 1;
      if (job === JOB && checks[job] === 2) return blip();
      return answer(checks[job]! < 4 ? running : finished);
    });
    const { value, error } = await settle(
      pollGenerationsBatch(client, [JOB, OTHER]),
    );
    expect(error).toBeUndefined();
    expect(value!.get(JOB)).toMatchObject({ status: "completed" });
    expect(value!.get(OTHER)).toMatchObject({ status: "completed" });
  });

  it("still reports a job that failed", async () => {
    const { client } = clientFor((job) =>
      job === JOB ? answer(failed) : { toolError: "Unknown job." },
    );
    const { value } = await settle(pollGenerationsBatch(client, [JOB, OTHER]));
    expect(value!.get(JOB)!.payload.error).toBe(failed.error);
    expect(value!.get(OTHER)).toMatchObject({
      status: "failed",
      payload: { error: "Unknown job." },
    });
  });

  it("keeps the answers it got when a later part of the list fails", async () => {
    const jobs = Array.from({ length: 30 }, (_, index) => `job-${index}`);
    let outages = 0;
    const { client, requests } = clientFor((job) => {
      if (job === "job-29" && outages++ === 0)
        throw new TypeError("fetch failed");
      return answer(finished);
    });
    const { value } = await settle(pollGenerationsBatch(client, jobs));
    expect(value!.size).toBe(30);
    // 25 and 5 jobs, then only the 5 without an answer.
    expect(
      requests.mock.calls.map(([, init]: any) => JSON.parse(init.body).length),
    ).toEqual([25, 5, 5]);
  });
});

describe("a longer outage", () => {
  const during = (from: number, to: number) => {
    const startedAt = Date.now();
    return clientFor(() => {
      const minute = (Date.now() - startedAt) / MINUTE;
      if (minute >= from && minute < to) throw new TypeError("fetch failed");
      return answer(minute < to ? running : finished);
    });
  };

  it("of four minutes is ridden out with fewer and fewer requests", async () => {
    const { client, requests } = during(1, 5);
    const { value, error } = await settle(
      pollGeneration(client, JOB, { intervalMs: 3_000 }),
    );
    expect(error).toBeUndefined();
    expect(value).toMatchObject({ status: "completed" });
    // 20 checks in the first minute, then at most one every 15 seconds.
    expect(requests.mock.calls.length).toBeLessThan(45);
  });

  it("starts the count again after every answer", async () => {
    const startedAt = Date.now();
    const { client } = clientFor(() => {
      const minute = (Date.now() - startedAt) / MINUTE;
      if (minute > 18) return answer(finished);
      if (minute % 5 > 1) throw new TypeError("fetch failed");
      return answer(running);
    });
    const { value } = await settle(
      pollGeneration(client, JOB, { timeoutMs: 45 * MINUTE }),
    );
    expect(value).toMatchObject({ status: "completed" });
  });

  it("ends the wait after a few minutes, and says how to pick the job up", async () => {
    const { client } = during(1, 60);
    const { error, minutes } = await settle(
      pollGeneration(client, JOB, { timeoutMs: 45 * MINUTE }),
    );
    expect(minutes).toBeGreaterThan(5);
    expect(minutes).toBeLessThan(1 + STATUS_OUTAGE_MS / MINUTE + 1);
    expect(error).toBeInstanceOf(CliError);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("fetch failed");
    // The wait was longer than the default, so the next one has to be too.
    const command = `videodraft wait ${JOB} --wait-timeout 45m`;
    expect(error.hint).toBe(
      `The job keeps running on VideoDraft. Pick it up with: ${command}`,
    );
    expect(error.data).toEqual({ job_id: JOB, resume_command: command });
  });

  it("names every job of a list, the finished ones too", async () => {
    const startedAt = Date.now();
    const { client } = clientFor((job) => {
      if (Date.now() - startedAt > MINUTE) throw new TypeError("fetch failed");
      return answer(job === JOB ? finished : running);
    });
    const { error } = await settle(pollGenerationsBatch(client, [JOB, OTHER]));
    const command = `videodraft wait ${JOB} ${OTHER}`;
    expect(error.hint).toContain(command);
    expect(error.data).toEqual({
      job_ids: [JOB, OTHER],
      resume_command: command,
    });
  });
});

describe("errors that will not pass", () => {
  const waits: Array<[string, (client: VideoDraftClient) => Promise<unknown>]> =
    [
      ["one job", (client) => pollGeneration(client, JOB)],
      ["a list", (client) => pollGenerationsBatch(client, [JOB])],
    ];

  it.each(waits)("stop at once for %s, and name it", async (_name, wait) => {
    const { client, requests } = clientFor(
      () => new Response("{}", { status: 401 }),
    );
    const { error } = await settle(wait(client));
    expect(requests).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(AuthError);
    expect(error.exitCode).toBe(3);
    expect(error.hint).toContain("videodraft login");
    expect(error.hint).toContain(`videodraft wait ${JOB}`);
    expect(error.data).toMatchObject({ job_id: JOB });
  });

  it("keep what the server said", async () => {
    const { client } = clientFor(() => ({
      toolError: "This key can only use VideoDraft Drive.",
      data: { code: "scope" },
    }));
    const { error } = await settle(pollGeneration(client, JOB));
    expect(error).toBeInstanceOf(ToolError);
    expect(error.message).toBe("This key can only use VideoDraft Drive.");
    expect(error.data).toMatchObject({ code: "scope", job_id: JOB });
  });

  it.each(waits)("a timeout names %s and the command", async (_name, wait) => {
    const { client } = clientFor(() => answer(running));
    const { error, minutes } = await settle(wait(client));
    expect(minutes).toBeGreaterThanOrEqual(10);
    expect(error).toBeInstanceOf(TimeoutError);
    expect(error.message).toContain(JOB);
    expect(error.hint).toContain(`videodraft wait ${JOB}`);
    expect(error.data).toMatchObject({ job_id: JOB });
  });

  it("a wait that times out during an outage is a timeout", async () => {
    const startedAt = Date.now();
    const { client } = clientFor(() => {
      if (Date.now() - startedAt > MINUTE) throw new RpcError(502, "down");
      return answer(running);
    });
    const { error } = await settle(
      pollGeneration(client, JOB, { timeoutMs: 2 * MINUTE }),
    );
    expect(error).toBeInstanceOf(TimeoutError);
    expect(error.message).toContain("last status: processing");
  });
});

describe("a generate command", () => {
  /** Waits for JOB like `generate video` does, and returns what it printed. */
  async function generate(json: boolean, download?: string, notes = {}) {
    const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    let checks = 0;
    const { client } = clientFor(() =>
      answer((checks += 1) < 3 ? running : finished),
    );
    const outcome = await settle(
      handleAsyncJob(
        {
          client,
          out: { json, color: false, isTTY: false },
          intervalMs: 3_000,
          timeoutMs: 45 * MINUTE,
          adaptive: true,
        } as any,
        { job_id: JOB, ...notes },
        { wait: true, download, label: "Generating video" },
      ),
    );
    const printed = (spy: typeof stdout) =>
      spy.mock.calls.map(([text]) => String(text)).join("");
    return { ...outcome, stdout: printed(stdout), stderr: printed(stderr) };
  }

  it("names the job before the wait, in case the command is stopped", async () => {
    const { stderr, stdout } = await generate(false);
    expect(stderr.split("\n")[0]).toBe(
      `Job ${JOB} started. If this command stops early, pick the job up with: videodraft wait ${JOB} --wait-timeout 45m`,
    );
    expect(stdout).toBe(`${CLIP}\n`);
  });

  it("prints one JSON document and nothing else under --json", async () => {
    const { stderr, stdout } = await generate(true);
    expect(stderr).toBe("");
    expect(JSON.parse(stdout)).toMatchObject({ job_id: JOB, outputs: [CLIP] });
  });

  it("passes on what the server decided when it took the job", async () => {
    const notes = {
      model_note: "No model was named, so this runs on seedance-2.6.",
      key_note: "Your Fal key has no Quality setting.",
    };
    const { stderr } = await generate(false, undefined, notes);
    for (const text of Object.values(notes)) expect(stderr).toContain(text);
    const { stdout } = await generate(true, undefined, notes);
    expect(JSON.parse(stdout)).toMatchObject(notes);
  });

  it("names the job when its file could not be saved", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 403 }));
    const { error } = await generate(true, "clips/{job_id}.mp4");
    const command = `videodraft wait ${JOB} --download "clips/{job_id}.mp4"`;
    expect(error.message).toContain("HTTP 403");
    expect(error.hint).toBe(
      `The job is done. Save its files again with: ${command}`,
    );
    expect(error.data).toEqual({ job_id: JOB, resume_command: command });
  });
});
