/**
 * Kling 4.5 Preview: `generate video --model kling-4.5-preview` and the 480p
 * draft that `finalize-draft` renders at 1080p. Everything the model cannot do
 * is refused before any upload or MCP call.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({
  callTool: vi.fn(),
  callToolBatch: vi.fn(),
  poll: vi.fn(),
  upload: vi.fn(),
  context: { json: true, waitTimeout: undefined as string | undefined },
}));

vi.mock("../src/cli/context.js", async () => ({
  ...(await vi.importActual<typeof import("../src/cli/context.js")>(
    "../src/cli/context.js",
  )),
  buildContext: () => ({
    client: { callTool: mocks.callTool, callToolBatch: mocks.callToolBatch },
    out: { json: mocks.context.json, color: false, isTTY: false },
    flags: {
      json: mocks.context.json,
      waitTimeout: mocks.context.waitTimeout,
    },
    baseUrl: "https://example.test",
    intervalMs: 3_000,
    timeoutMs: 600_000,
    adaptive: true,
  }),
}));

vi.mock("../src/core/poll.js", async () => ({
  ...(await vi.importActual<typeof import("../src/core/poll.js")>(
    "../src/core/poll.js",
  )),
  pollGeneration: mocks.poll,
}));

vi.mock("../src/core/upload.js", async () => ({
  ...(await vi.importActual<typeof import("../src/core/upload.js")>(
    "../src/core/upload.js",
  )),
  uploadFile: mocks.upload,
}));

import {
  KLING_45_ASPECT_RATIOS,
  isKling45CliModel,
  kling45PromptUsage,
  registerGenerateCommands,
} from "../src/commands/generate.js";
import { registerJobCommands } from "../src/commands/jobs.js";
import { localDeadline } from "../src/core/kling-draft.js";

const START = "https://example.com/start.png";
const END = "https://example.com/end.png";
const REFS = Array.from(
  { length: 10 },
  (_, index) => `https://example.com/ref${index + 1}.png`,
);
/** `--ref` once for each of the first `count` pictures. */
const refs = (count: number) =>
  REFS.slice(0, count).flatMap((url) => ["--ref", url]);
const DRAFT = "1f0a7a52-6f0e-4d57-9d0e-0a8f0c1b2d3e";
const FINAL = "2f0a7a52-6f0e-4d57-9d0e-0a8f0c1b2d3e";

async function run(...args: string[]): Promise<void> {
  const program = new Command();
  program.exitOverride();
  registerGenerateCommands(program);
  registerJobCommands(program);
  await program.parseAsync(args, { from: "user" });
}

/** `generate video` with Kling 4.5 Preview. */
const kling = (...args: string[]) =>
  run("generate", "video", ...args, "--model", "kling-4.5-preview");

function written(stream: NodeJS.WriteStream): string {
  return vi
    .mocked(stream.write)
    .mock.calls.map((call) => String(call[0]))
    .join("");
}

beforeEach(() => {
  mocks.context.json = true;
  mocks.context.waitTimeout = undefined;
  mocks.callTool
    .mockReset()
    .mockResolvedValue({ job_id: "job", status: "submitted" });
  mocks.poll.mockReset().mockResolvedValue({
    status: "completed",
    outputUrls: ["https://cdn.example.test/clip.mp4"],
    payload: { type: "video" },
  });
  vi.spyOn(process.stdout, "write")
    .mockReset()
    .mockImplementation(() => true);
  vi.spyOn(process.stderr, "write")
    .mockReset()
    .mockImplementation(() => true);
});

describe("generate video --model kling-4.5-preview", () => {
  it("sends a 45 second text-to-video clip", async () => {
    await kling(
      "A lighthouse keeper climbs the stairs",
      "--duration",
      "45",
      "--resolution",
      "1080P",
      "--ar",
      "21:9",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "A lighthouse keeper climbs the stairs",
      model: "kling-4.5-preview",
      aspect_ratio: "21:9",
      duration_seconds: 45,
      resolution: "1080p",
    });
  });

  it.each<[string, string[], Record<string, string>]>([
    ["a start frame", ["--start-image", START], { start_image_url: START }],
    [
      "both frames",
      ["--start-image", START, "--end-image", END],
      { start_image_url: START, end_image_url: END },
    ],
  ])("needs no prompt with %s", async (_name, flags, frames) => {
    await kling(...flags, "--no-wait");
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      model: "kling-4.5-preview",
      ...frames,
    });
  });

  it("sends up to 9 reference images", async () => {
    const prompt = "@Image1 meets @Image9";
    await kling(prompt, ...refs(9), "--ar", "9:16", "--no-wait");
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt,
      model: "kling-4.5-preview",
      aspect_ratio: "9:16",
      reference_images: REFS.slice(0, 9),
    });
  });

  it("uploads a local end frame", async () => {
    const uploaded = "https://cdn.example.test/end.png";
    mocks.upload.mockResolvedValue({ url: uploaded });
    const file = path.join(os.tmpdir(), `kling-45-end-${process.pid}.png`);
    fs.writeFileSync(file, "a local picture");
    try {
      await kling("--start-image", START, "--end-image", file, "--no-wait");
    } finally {
      fs.rmSync(file);
    }
    expect(mocks.upload.mock.calls.map((call) => call[1])).toEqual([file]);
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      model: "kling-4.5-preview",
      start_image_url: START,
      end_image_url: uploaded,
    });
  });

  it.each(["kling45", "kling-4.5", "kling-4-5", "kling-v4.5"])(
    "sends the full id for the alias %s",
    async (alias) => {
      expect(isKling45CliModel(alias)).toBe(true);
      await run(
        "generate",
        "video",
        "A boat",
        "--model",
        alias,
        "--duration",
        "40",
        "--no-wait",
      );
      expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
        prompt: "A boat",
        model: "kling-4.5-preview",
        duration_seconds: 40,
      });
    },
  );

  it("is not a Kling 4.0 tier", () => {
    expect(isKling45CliModel("kling-4.0")).toBe(false);
    expect(isKling45CliModel("kling-4.0-flash")).toBe(false);
    expect(isKling45CliModel(undefined)).toBe(false);
  });

  it("turns --draft into a 480p clip, with no Seedance check or key", async () => {
    await kling("A boat", "--draft", "--no-wait");
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "A boat",
      model: "kling-4.5-preview",
      resolution: "480p",
    });
  });

  it("quotes the clip it would make", async () => {
    await kling("A boat", "--draft", "--duration", "12", "--estimate");
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith(
      "get_model_costs",
      expect.objectContaining({
        model_id: "kling-4.5-preview",
        type: "video",
        duration_seconds: 12,
        resolution: "480p",
      }),
    );
    expect(mocks.callTool.mock.calls[0]![1]).not.toHaveProperty(
      "reference_image_count",
    );
  });

  it("quotes reference images at their own rate", async () => {
    await kling("@Image1 meets @Image2", ...refs(2), "--estimate");
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith(
      "get_model_costs",
      expect.objectContaining({
        model_id: "kling-4.5-preview",
        reference_image_count: 2,
      }),
    );
  });

  it.each([
    ["--ref-video", "https://example.com/move.mp4"],
    ["--ref-audio", "https://example.com/voice.mp3"],
    ["--element", '{"video_url":"https://example.com/actor.mp4"}'],
    ["--voice-id", "voice"],
    ["--segment", "A door opens:5"],
    ["--keyframe", `${START}@1`],
    ["--seed", "7"],
    ["--negative", "blur"],
    ["--quality", "pro"],
    ["--auto-duration"],
    ["--no-audio"],
    ["--camera-fixed"],
    ["--idempotency-key", DRAFT],
  ])("refuses %s before calling the server", async (flag, ...value) => {
    await expect(kling("A boat", flag, ...value)).rejects.toThrow(
      `Kling 4.5 Preview does not support ${flag}.`,
    );
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("refuses an idempotency key on a draft too", async () => {
    await expect(
      kling("A boat", "--draft", "--idempotency-key", DRAFT),
    ).rejects.toThrow(/does not support --idempotency-key/);
  });

  it.each<[string[], RegExp]>([
    [["A boat", "--duration", "2"], /whole second from 3 to 45/],
    [["A boat", "--duration", "46"], /whole second from 3 to 45/],
    [["A boat", "--duration", "7.5"], /whole second from 3 to 45/],
    [["A boat", "--resolution", "720p"], /480p \(a draft\) or 1080p/],
    [["A boat", "--resolution", "4k"], /480p \(a draft\) or 1080p/],
    [["A boat", "--draft", "--resolution", "1080p"], /drafts are 480p/],
    [["A boat", "--ar", "4:5"], /--ar must be one of 16:9, 9:16/],
    [["--start-image", START, "--ar", "16:9"], /remove --ar/],
    [["--end-image", END], /--end-image requires --start-image/],
    [["A boat", "--end-image", END], /--end-image requires --start-image/],
    [["A boat", "--source-video", "a.mp4"], /--source-video/],
    [["A boat", "--cfg-scale", "0.5"], /--cfg-scale requires/],
    [["--duration", "5"], /Provide a prompt/],
    [["A boat", ...refs(10)], /at most 9 --ref images; got 10/],
    [["A boat", ...refs(1), "--start-image", START], /not both/],
    [["A boat", ...refs(1), "--end-image", END], /not both/],
    [refs(1), /prompt/],
    [["@Image3 waves", ...refs(2)], /cites @Image3, but there are 2/],
  ])("refuses %j before calling the server", async (args, message) => {
    await expect(kling(...args)).rejects.toThrow(message);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("accepts every ratio the server takes", async () => {
    for (const ratio of KLING_45_ASPECT_RATIOS)
      await kling("A boat", "--ar", ratio, "--no-wait");
    expect(mocks.callTool).toHaveBeenCalledTimes(KLING_45_ASPECT_RATIOS.length);
  });

  it("shares one prompt budget between English and other characters", async () => {
    expect(kling45PromptUsage("a".repeat(52_000))).toBe(1);
    expect(kling45PromptUsage("你".repeat(22_000))).toBe(1);
    // An emoji is one character, not two.
    expect(kling45PromptUsage("\u{1F600}".repeat(22_000))).toBe(1);
    expect(kling45PromptUsage("a".repeat(26_000) + "你".repeat(11_000))).toBe(
      1,
    );
    await kling("a".repeat(52_000), "--no-wait");
    expect(mocks.callTool).toHaveBeenCalledOnce();
    await expect(kling("a".repeat(52_001), "--no-wait")).rejects.toThrow(
      /too long for Kling 4.5 Preview/,
    );
    expect(mocks.callTool).toHaveBeenCalledOnce();
  });

  it("waits 45 minutes, and never longer than --wait-timeout asks", async () => {
    await kling("A boat");
    expect(mocks.poll).toHaveBeenLastCalledWith(
      expect.anything(),
      "job",
      expect.objectContaining({ timeoutMs: 2_700_000 }),
    );

    mocks.context.waitTimeout = "10m";
    await kling("A boat");
    expect(mocks.poll).toHaveBeenLastCalledWith(
      expect.anything(),
      "job",
      expect.objectContaining({ timeoutMs: 600_000 }),
    );

    mocks.context.waitTimeout = undefined;
    await run("generate", "video", "A boat", "--model", "kling-4.0");
    expect(mocks.poll).toHaveBeenLastCalledWith(
      expect.anything(),
      "job",
      expect.objectContaining({ timeoutMs: 600_000 }),
    );
  });
});

describe("the deadline for a 1080p final", () => {
  // Built from local parts, so the expected text holds in every time zone.
  const NOW = new Date(2026, 11, 17, 4, 20);
  const DEADLINE = new Date(2026, 11, 17, 5, 19, 40).toISOString();
  const KLING = {
    canFinalize: true,
    resolutions: ["1080p"],
    expiresAt: DEADLINE as string | null,
    finalizeTool: "finalize_kling_draft",
  };
  const SEEDANCE = {
    canFinalize: true,
    resolutions: ["1080p", "4k"],
    expiresAt: "2026-12-24T13:19:40.000Z",
  };

  /** Every command finds one finished 480p clip that reports this draft. */
  function finished(
    draft: Record<string, unknown>,
    model = "kling-4.5-preview",
  ) {
    const url = "https://cdn.example.test/draft.mp4";
    const row = { id: DRAFT, type: "video", model, status: "completed", draft };
    mocks.poll.mockResolvedValue({
      status: "completed",
      outputUrls: [url],
      payload: { ...row, outputUrls: [url] },
    });
    mocks.callToolBatch.mockResolvedValue([
      { ok: true, result: { ...row, outputUrls: [url] } },
    ]);
    mocks.callTool.mockImplementation(async (name: string) =>
      name === "list_recent_generations"
        ? { generations: [row] }
        : name === "get_generation"
          ? { generation: row }
          : { ...row, job_id: DRAFT },
    );
  }
  const commands: Array<[string, string[]]> = [
    [
      "generate video",
      ["generate", "video", "A boat", "--model", "kling45", "--draft"],
    ],
    ["wait", ["wait", DRAFT]],
    ["status", ["status", DRAFT]],
    ["generation", ["generation", DRAFT]],
  ];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    mocks.callToolBatch.mockReset();
    mocks.context.json = false;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it.each(commands)("prints it in local time after %s", async (_name, args) => {
    finished(KLING);
    await run(...args);
    expect(written(process.stderr)).toContain(
      `Render the 1080p final by 5:19 AM: videodraft finalize-draft ${DRAFT}\n`,
    );
  });

  it.each(commands)(
    "says about an hour after %s when the provider gave none",
    async (_name, args) => {
      finished({ ...KLING, expiresAt: null });
      await run(...args);
      expect(written(process.stderr)).toContain(
        `Render the 1080p final within about an hour: videodraft finalize-draft ${DRAFT}\n`,
      );
    },
  );

  it.each(commands)("keeps the ISO time in %s --json", async (_name, args) => {
    mocks.context.json = true;
    finished(KLING);
    await run(...args);
    const reply = JSON.parse(written(process.stdout));
    expect((reply.generation ?? reply).draft.expiresAt).toBe(DEADLINE);
    expect(written(process.stderr)).toBe("");
  });

  it("is in the list of drafts", async () => {
    finished(KLING);
    await run("generations", "--drafts");
    expect(written(process.stdout)).toContain("1080p by 5:19 AM");
  });

  it("is gone once the draft has expired", async () => {
    finished({
      canFinalize: false,
      resolutions: [],
      expiresAt: DEADLINE,
      reason: "Draft expired",
    });
    for (const [, args] of commands) await run(...args);
    await run("generations", "--drafts");
    expect(written(process.stderr)).toContain(
      "Draft finalization: Draft expired",
    );
    expect(written(process.stderr)).not.toContain("Render the 1080p final");
    expect(written(process.stdout)).toContain("Draft expired");
  });

  it("names the day when it is not today", () => {
    const late = new Date(2026, 11, 17, 23, 40);
    const next = (day: number) =>
      localDeadline(new Date(2026, 11, day, 0, 19).toISOString(), late);
    expect(next(17)).toBe("12:19 AM");
    expect(next(18)).toBe("Dec 18, 12:19 AM");
    expect(next(31)).toBe("Dec 31, 12:19 AM");
  });

  it("leaves Seedance drafts as they were", async () => {
    finished(SEEDANCE, "seedance-2.5");
    await run("generate", "video", "A boat", "--model", "seedance-2.5");
    expect(written(process.stderr)).toContain(
      `Render final with videodraft finalize-draft ${DRAFT} --resolution 1080p`,
    );
    await run("wait", DRAFT);
    await run("status", DRAFT);
    await run("generation", DRAFT);
    expect(written(process.stderr)).toContain(
      "Draft finalization: 1080p/4k until 2026-12-24T13:19:40.000Z",
    );
    await run("generations", "--drafts");
    expect(written(process.stdout)).toContain(
      "1080p/4k until 2026-12-24T13:19:40.000Z",
    );
    expect(written(process.stderr)).not.toContain("Render the 1080p final");
  });
});

it("keeps --draft without a model on Seedance 2.5 and names both models", async () => {
  mocks.callTool.mockImplementation(async (name: string) =>
    name === "get_tool_catalog"
      ? { tools: [{ name: "finalize_seedance_draft" }] }
      : { job_id: "job" },
  );
  await run("generate", "video", "A boat", "--draft", "--no-wait");
  expect(mocks.callTool).toHaveBeenLastCalledWith(
    "generate_video",
    expect.objectContaining({ model: "seedance-2.5", draft: true }),
  );
  await expect(
    run("generate", "video", "A boat", "--draft", "--model", "kling-4.0"),
  ).rejects.toThrow(/Seedance 2.5 or --model kling-4.5-preview/);
});

describe("finalize-draft", () => {
  /** The server as it answers for one draft. */
  function server(model: string, final: Record<string, unknown> = {}) {
    mocks.callTool.mockImplementation(async (name: string) =>
      name === "get_generation"
        ? { generation: { id: DRAFT, model, status: "completed" } }
        : { generationId: FINAL, job_id: FINAL, creditCost: 100, ...final },
    );
  }
  const calls = () => mocks.callTool.mock.calls;

  it("renders a Kling 4.5 draft at 1080p by default", async () => {
    server("kling-4.5-preview");
    await run("finalize-draft", DRAFT, "--idempotency-key", "unused");
    expect(calls()).toEqual([
      ["get_generation", { generation_id: DRAFT }],
      ["finalize_kling_draft", { generation_id: DRAFT, resolution: "1080p" }],
    ]);
    expect(mocks.poll).toHaveBeenCalledWith(
      expect.anything(),
      FINAL,
      expect.objectContaining({ timeoutMs: 2_700_000 }),
    );
  });

  it("quotes a Kling 4.5 final without starting it", async () => {
    server("kling-4.5-preview");
    await run("finalize-draft", DRAFT, "--estimate");
    expect(calls()[1]).toEqual([
      "finalize_kling_draft",
      { generation_id: DRAFT, resolution: "1080p", estimate_only: true },
    ]);
    expect(mocks.poll).not.toHaveBeenCalled();
  });

  it("refuses a 4k Kling 4.5 final before starting it", async () => {
    server("kling-4.5-preview");
    await expect(
      run("finalize-draft", DRAFT, "--resolution", "4k"),
    ).rejects.toThrow(/final is 1080p/);
    expect(calls()).toEqual([["get_generation", { generation_id: DRAFT }]]);
  });

  it("says when the draft's existing final is used for free", async () => {
    server("kling-4.5-preview", { alreadyStarted: true, creditCost: 0 });
    await run("finalize-draft", DRAFT);
    expect(JSON.parse(written(process.stdout))).toMatchObject({
      job_id: FINAL,
      alreadyStarted: true,
    });

    mocks.context.json = false;
    await run("finalize-draft", DRAFT);
    expect(written(process.stderr)).toContain("nothing was charged");
    await run("finalize-draft", DRAFT, "--estimate");
    expect(written(process.stderr)).toContain(`already has a final (${FINAL})`);
  });

  it("finishes a Seedance draft exactly as before", async () => {
    server("seedance-2.5");
    await run(
      "finalize-draft",
      DRAFT,
      "--resolution",
      "4K",
      "--idempotency-key",
      "render1",
    );
    expect(calls()).toEqual([
      ["get_generation", { generation_id: DRAFT }],
      [
        "finalize_seedance_draft",
        {
          generation_id: DRAFT,
          resolution: "4k",
          idempotency_key: "render1",
        },
      ],
    ]);
    expect(mocks.poll).toHaveBeenCalledWith(
      expect.anything(),
      FINAL,
      expect.objectContaining({ timeoutMs: 600_000 }),
    );
  });

  it("starts nothing when the draft cannot be read", async () => {
    mocks.callTool.mockRejectedValue(new Error("Generation not found"));
    await expect(run("finalize-draft", DRAFT)).rejects.toThrow(/not found/);
    expect(mocks.callTool).toHaveBeenCalledOnce();
  });
});
