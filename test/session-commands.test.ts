import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ callTool: vi.fn() }));

vi.mock("../src/cli/context.js", async () => {
  const actual = await vi.importActual<typeof import("../src/cli/context.js")>(
    "../src/cli/context.js",
  );
  return {
    ...actual,
    buildContext: () => ({
      client: { callTool: mocks.callTool },
      out: { json: true, color: false, isTTY: false },
      flags: { json: true, waitInterval: "1ms" },
      baseUrl: "https://example.test",
      intervalMs: 1,
      timeoutMs: 600_000,
      adaptive: true,
    }),
  };
});

import { ToolError } from "../src/core/errors.js";
import { registerRenderCommands } from "../src/commands/render.js";
import { registerSessionCommands } from "../src/commands/session.js";

const SHA = "a".repeat(64);
const JOB = "job_0123456789abcdef";
const OLD_REFUSAL = () =>
  new ToolError("cloud_session", "gpu must be one of full, half, quarter", {
    http_status: 400,
    error: "gpu must be one of full, half, quarter",
  });

let stdout: string[];
beforeEach(() => {
  mocks.callTool.mockReset();
  stdout = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk: any) => {
    stdout.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
});
afterEach(() => vi.restoreAllMocks());

async function run(args: string[]): Promise<void> {
  const program = new Command();
  program.option("--json");
  program.exitOverride();
  registerRenderCommands(program);
  registerSessionCommands(program);
  await program.parseAsync(args, { from: "user" });
}

const calls = (tool: string) =>
  mocks.callTool.mock.calls.filter((c) => c[0] === tool).map((c) => c[1]);

describe("render session start", () => {
  it("asks for gpu auto (half) unless --gpu names a size", async () => {
    mocks.callTool.mockResolvedValue({
      session_id: JOB,
      state: "starting",
      gpu: "half",
    });
    await run(["render", "session", "start", "--name", "look", "--no-wait"]);
    expect(calls("cloud_session")[0]).toMatchObject({
      action: "start",
      gpu: "auto",
      name: "look",
    });
    await run(["render", "session", "start", "--gpu", "full", "--no-wait"]);
    expect(calls("cloud_session")[1]).toMatchObject({
      action: "start",
      gpu: "full",
    });
  });

  it("starts on the server's default (full) when the server is from before auto", async () => {
    mocks.callTool.mockImplementation(async (_tool: string, args: any) => {
      if (args.gpu === "auto") throw OLD_REFUSAL();
      return { session_id: JOB, state: "starting", gpu: "full" };
    });
    await run(["render", "session", "start", "--no-wait"]);
    const starts = calls("cloud_session");
    expect(starts).toHaveLength(2);
    expect(starts[1]).not.toHaveProperty("gpu");
    expect(JSON.parse(stdout.join(""))).toMatchObject({ gpu: "full" });
    // An explicit size the server refuses is not retried.
    mocks.callTool.mockReset();
    mocks.callTool.mockRejectedValue(OLD_REFUSAL());
    await expect(
      run(["render", "session", "start", "--gpu", "half", "--no-wait"]),
    ).rejects.toThrow(/gpu must be one of/);
    expect(calls("cloud_session")).toHaveLength(1);
  });
});

describe("render session blender", () => {
  function tools() {
    mocks.callTool.mockImplementation(async (tool: string, args: any) => {
      if (tool === "cloud_session")
        return { scene_sha: SHA, path: args.path, size: 10 };
      if (tool === "cloud_render_submit")
        return { job_id: JOB, status: "queued", gpu: "half", gpu_auto: true };
      throw new Error(`unexpected ${tool}`);
    });
  }

  it("sends --chunk and gpu auto by default", async () => {
    tools();
    await run([
      "render",
      "session",
      "blender",
      "look",
      "shot.blend",
      "--frames",
      "1-240",
      "--chunk",
      "20",
      "--no-wait",
    ]);
    expect(calls("cloud_render_submit")[0]).toMatchObject({
      scene_sha: SHA,
      start: 1,
      end: 240,
      chunk: 20,
      gpu: "auto",
    });
  });

  it("--test renders the first 3 frames and refuses --no-wait", async () => {
    tools();
    await expect(
      run([
        "render",
        "session",
        "blender",
        "look",
        "shot.blend",
        "--frames",
        "1-240",
        "--test",
        "--no-wait",
      ]),
    ).rejects.toThrow(/--test waits/);
    expect(mocks.callTool).not.toHaveBeenCalled();
    await expect(
      run([
        "render",
        "session",
        "blender",
        "look",
        "shot.blend",
        "--frames",
        "1-240",
        "--gpu",
        "eighth",
      ]),
    ).rejects.toThrow(/--gpu must be auto, full, half, quarter/);
  });
});
