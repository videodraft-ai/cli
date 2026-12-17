/**
 * PixVerse V7: `generate video --model pixverse-v7`. The inputs pick text, a
 * start image or references, and everything the model cannot do is refused
 * before any upload or MCP call.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({ callTool: vi.fn() }));

vi.mock("../src/cli/context.js", async () => ({
  ...(await vi.importActual<typeof import("../src/cli/context.js")>(
    "../src/cli/context.js",
  )),
  buildContext: () => ({
    client: { callTool: mocks.callTool },
    out: { json: true, color: false, isTTY: false },
    flags: { json: true },
    baseUrl: "https://example.test",
    intervalMs: 3_000,
    timeoutMs: 600_000,
    adaptive: true,
  }),
}));

import {
  PIXVERSE_V7_ASPECT_RATIOS,
  PIXVERSE_V7_LIMITS,
  PIXVERSE_V7_RESOLUTIONS,
  isPixverseV7CliModel,
  registerGenerateCommands,
} from "../src/commands/generate.js";

const IMAGE = "https://example.com/hero.png";
const CLIP = "https://example.com/move.mp4";
const SOUND = "https://example.com/voice.m4a";

async function run(...args: string[]): Promise<void> {
  const program = new Command();
  program.exitOverride();
  registerGenerateCommands(program);
  await program.parseAsync(args, { from: "user" });
}

/** `generate video` with PixVerse V7. */
const pixverse = (...args: string[]) =>
  run("generate", "video", ...args, "--model", "pixverse-v7");
const repeat = (flag: string, value: string, count: number) =>
  Array.from({ length: count }, () => [flag, value]).flat();

beforeEach(() => {
  mocks.callTool
    .mockReset()
    .mockResolvedValue({ job_id: "job", status: "submitted" });
  vi.spyOn(process.stdout, "write")
    .mockReset()
    .mockImplementation(() => true);
  vi.spyOn(process.stderr, "write")
    .mockReset()
    .mockImplementation(() => true);
});

describe("generate video --model pixverse-v7", () => {
  it("sends a 60 second silent 2K take with a seed", async () => {
    await pixverse(
      "A lighthouse keeper climbs the stairs",
      "--duration",
      "60",
      "--resolution",
      "2k",
      "--ar",
      "21:9",
      "--no-audio",
      "--seed",
      "0",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "A lighthouse keeper climbs the stairs",
      model: "pixverse-v7",
      aspect_ratio: "21:9",
      duration_seconds: 60,
      resolution: "2K",
      generate_audio: false,
      seed: 0,
    });
  });

  it("needs no prompt with a start image", async () => {
    await pixverse("--start-image", IMAGE, "--no-wait");
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      model: "pixverse-v7",
      start_image_url: IMAGE,
    });
  });

  it("sends mixed references with the auto ratio", async () => {
    await pixverse(
      "@Image1 walks through @Video1 to @Audio1",
      "--ref",
      IMAGE,
      "--ref-video",
      CLIP,
      "--ref-audio",
      SOUND,
      "--ar",
      "adaptive",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "@Image1 walks through @Video1 to @Audio1",
      model: "pixverse-v7",
      aspect_ratio: "auto",
      reference_images: [IMAGE],
      reference_videos: [CLIP],
      reference_audio: [SOUND],
    });
  });

  it.each(["pixverse", "pixverse7", "pixversev7", "pixverse_v7", "pixverse-7"])(
    "sends the full id for the alias %s",
    async (alias) => {
      expect(isPixverseV7CliModel(alias)).toBe(true);
      await run("generate", "video", "A boat", "--model", alias, "--no-wait");
      expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
        prompt: "A boat",
        model: "pixverse-v7",
      });
    },
  );

  // The web app's tests/pixverse-v7-mcp.test.ts compares these with the server.
  it("publishes its limits, ratios and resolutions", () => {
    expect(isPixverseV7CliModel("kling-4.0")).toBe(false);
    expect(isPixverseV7CliModel(undefined)).toBe(false);
    expect(PIXVERSE_V7_ASPECT_RATIOS).toEqual([
      "auto",
      "16:9",
      "9:16",
      "1:1",
      "4:3",
      "3:4",
      "3:2",
      "2:3",
      "21:9",
    ]);
    expect(PIXVERSE_V7_RESOLUTIONS).toEqual(["480p", "720p", "1080p", "2K"]);
    expect(PIXVERSE_V7_LIMITS).toMatchObject({
      minSeconds: 3,
      maxSeconds: 60,
      promptChars: 20_000,
      images: 30,
      videos: 5,
      audios: 5,
      minClipSeconds: 3,
      maxCombinedVideoSeconds: 30,
    });
  });

  it("quotes reference video seconds beside the output", async () => {
    const quote = async (...args: string[]) => {
      mocks.callTool.mockClear();
      await pixverse("A boat", "--duration", "10", ...args, "--estimate");
      expect(mocks.callTool).toHaveBeenCalledOnce();
      const [tool, input] = mocks.callTool.mock.calls[0] ?? [];
      expect(tool).toBe("get_model_costs");
      return input;
    };
    const measured = await quote(
      "--ref-video",
      CLIP,
      "--ref-video-seconds",
      "12.5",
      "--resolution",
      "1440p",
    );
    expect(measured).toMatchObject({
      model_id: "pixverse-v7",
      type: "video",
      duration_seconds: 10,
      resolution: "2K",
      reference_video_duration_seconds: 12.5,
    });
    // An unmeasured clip is at least 3 s long.
    const unmeasured = await quote("--ref-video", CLIP, "--ref-video", CLIP);
    expect(unmeasured.reference_video_duration_seconds).toBe(6);
    const images = await quote("--ref", IMAGE);
    expect(images.reference_video_duration_seconds).toBeUndefined();
  });

  it("refuses more reference video than one job takes", async () => {
    await expect(
      pixverse(
        "A boat",
        "--ref-video",
        CLIP,
        "--ref-video-seconds",
        "31",
        "--estimate",
      ),
    ).rejects.toThrow("--ref-video-seconds must be from 0 to 30");
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it.each([
    ["--end-image", IMAGE],
    ["--keyframe", `${IMAGE}@1`],
    ["--source-video", CLIP],
    ["--previous-interaction-id", "v1_abc"],
    ["--segment", "A door opens:5"],
    ["--element", '{"video_url":"https://example.com/actor.mp4"}'],
    ["--voice-id", "voice"],
    ["--auto-duration"],
    ["--quality", "pro"],
    ["--negative", "blur"],
    ["--camera-fixed"],
    ["--reasoning-level", "high"],
  ])("refuses %s before calling the server", async (flag, ...value) => {
    await expect(pixverse("A boat", flag, ...value)).rejects.toThrow(
      `PixVerse V7 does not support ${flag}.`,
    );
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it.each<[string[], RegExp]>([
    [["A boat", "--extend"], /--video-task\/--extend/],
    [["A boat", "--video-task", "edit"], /--video-task\/--extend/],
    [["A boat", "--draft"], /--draft requires standard Seedance 2\.5/],
    [["A boat", "--thinking"], /supported only by --model wan-3\.0/],
    [["A boat", "--cfg-scale", "0.5"], /--cfg-scale requires/],
    [["A boat", "--duration", "2"], /whole second from 3 to 60/],
    [["A boat", "--duration", "61"], /whole second from 3 to 60/],
    [["A boat", "--duration", "7.5"], /whole second from 3 to 60/],
    [["A boat", "--resolution", "4K"], /480p, 720p, 1080p or 2K/],
    [["A boat", "--ar", "9:21"], /--ar must be one of auto, 16:9/],
    [["A boat", "--seed", "-1"], /--seed must be a whole number from 0/],
    [["A boat", "--seed", "2147483648"], /--seed must be a whole number/],
    [["a".repeat(20_001)], /20000 characters or fewer/],
    [["--duration", "5"], /needs a prompt unless --start-image/],
    [["--ref", IMAGE], /needs a prompt unless --start-image/],
    [["--start-image", IMAGE, "--ar", "16:9"], /remove --ar/],
    [["A boat", "--start-image", IMAGE, "--ref", IMAGE], /cite it as @Image1/],
    [["A boat", "--ref-audio", SOUND], /needs at least one --ref image/],
    [["A boat", ...repeat("--ref", IMAGE, 31)], /at most 30 --ref images/],
    [["A boat", ...repeat("--ref-video", CLIP, 6)], /5 --ref-video clips/],
    [
      ["A boat", "--ref", IMAGE, ...repeat("--ref-audio", SOUND, 6)],
      /5 --ref-audio clips/,
    ],
  ])("refuses %j before calling the server", async (args, message) => {
    await expect(pixverse(...args)).rejects.toThrow(message);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
});
