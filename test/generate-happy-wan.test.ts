import { beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  callTool: vi.fn(),
}));

vi.mock("../src/cli/context.js", async () => {
  const actual = await vi.importActual<typeof import("../src/cli/context.js")>(
    "../src/cli/context.js",
  );
  return {
    ...actual,
    buildContext: () => ({
      client: { callTool: mocks.callTool },
      out: { json: true, color: false, isTTY: false },
      flags: { json: true },
      baseUrl: "https://example.test",
      intervalMs: 3_000,
      timeoutMs: 600_000,
      adaptive: true,
    }),
  };
});

import { registerGenerateCommands } from "../src/commands/generate.js";
import { registerEditCommands } from "../src/commands/edit.js";

const SOURCE = "https://cdn.example.test/source.mp4";
const IMAGE = "https://cdn.example.test/character.png";
const MOTION = "https://cdn.example.test/motion.mp4";
const VOICE = "https://cdn.example.test/voice.wav";

async function run(args: string[]): Promise<void> {
  const program = new Command();
  program.option("--json");
  registerGenerateCommands(program);
  registerEditCommands(program);
  await program.parseAsync(args, { from: "user" });
}

function lastEstimateNote(): string {
  const write = process.stdout.write as unknown as {
    mock: { calls: unknown[][] };
  };
  return JSON.parse(String(write.mock.calls.at(-1)?.[0])).note ?? "";
}

describe("HappyWan video generation", () => {
  beforeEach(() => {
    mocks.callTool.mockReset();
    mocks.callTool.mockResolvedValue({
      job_id: "job_happy_wan",
      status: "submitted",
    });
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  it("submits text to video with a 45-second duration and adaptive framing", async () => {
    await run([
      "generate",
      "video",
      "a courier races across rooftops",
      "--model",
      "happywan",
      "--duration",
      "45",
      "--resolution",
      "1080P",
      "--ar",
      "auto",
      "--no-audio",
      "--no-wait",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "a courier races across rooftops",
      model: "happy-wan",
      aspect_ratio: "adaptive",
      duration_seconds: 45,
      resolution: "1080p",
      generate_audio: false,
    });
  });

  it("submits a last frame alone as frames mode", async () => {
    await run([
      "generate",
      "video",
      "the camera settles on the skyline",
      "--model",
      "happy-wan",
      "--end-image",
      IMAGE,
      "--no-wait",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "the camera settles on the skyline",
      model: "happy-wan",
      end_image_url: IMAGE,
    });
  });

  it("submits mixed references with auto duration", async () => {
    await run([
      "generate",
      "video",
      "Image 1 dances like Video 1 to Audio 1",
      "--model",
      "happy-wan",
      "--ref",
      IMAGE,
      "--ref-video",
      MOTION,
      "--ref-audio",
      VOICE,
      "--auto-duration",
      "--no-wait",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "Image 1 dances like Video 1 to Audio 1",
      model: "happy-wan",
      auto_duration: true,
      reference_images: [IMAGE],
      reference_videos: [MOTION],
      reference_audio: [VOICE],
    });
  });

  it("edits a source video with references and no duration", async () => {
    await run([
      "generate",
      "video",
      "make it snow; keep Image 1's jacket",
      "--model",
      "happy-wan",
      "--source-video",
      SOURCE,
      "--video-task",
      "edit",
      "--ref",
      IMAGE,
      "--no-wait",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "make it snow; keep Image 1's jacket",
      model: "happy-wan",
      reference_images: [IMAGE],
      video_url: SOURCE,
      video_task: "edit",
    });
  });

  it("extends a source video with --extend", async () => {
    await run([
      "generate",
      "video",
      "the courier leaps to the next roof",
      "--model",
      "happy-wan",
      "--source-video",
      SOURCE,
      "--extend",
      "--duration",
      "10",
      "--no-wait",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "the courier leaps to the next roof",
      model: "happy-wan",
      duration_seconds: 10,
      video_url: SOURCE,
      video_task: "extend",
    });
  });

  it("prices an edit from the source length, billed as input and output", async () => {
    mocks.callTool.mockResolvedValueOnce({ cost: 140 });
    await run([
      "generate",
      "video",
      "make it snow",
      "--model",
      "happy-wan",
      "--source-video",
      SOURCE,
      "--video-task",
      "edit",
      "--ref-video",
      MOTION,
      "--ref-video-seconds",
      "2",
      "--source-seconds",
      "6",
      "--resolution",
      "720p",
      "--estimate",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "happy-wan",
      type: "video",
      duration_seconds: 6,
      resolution: "720p",
      reference_video_duration_seconds: 8,
    });
    expect(lastEstimateNote()).toBe("No credits were spent (--estimate).");
  });

  it("prices an extension from its new segment plus the source", async () => {
    mocks.callTool.mockResolvedValueOnce({ cost: 450 });
    await run([
      "generate",
      "video",
      "keep running",
      "--model",
      "happy-wan",
      "--source-video",
      SOURCE,
      "--extend",
      "--auto-duration",
      "--estimate",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "happy-wan",
      type: "video",
      auto_duration: true,
    });
    expect(lastEstimateNote()).toContain(
      "LOWER BOUND: happy-wan bills every input video second at the output rate. Pass --source-seconds for an exact quote.",
    );
  });

  it("refuses more than 45 seconds of input video in an estimate", async () => {
    await expect(
      run([
        "generate",
        "video",
        "keep running",
        "--model",
        "happy-wan",
        "--source-video",
        SOURCE,
        "--extend",
        "--ref-video",
        MOTION,
        "--ref-video-seconds",
        "20",
        "--source-seconds",
        "30",
        "--estimate",
      ]),
    ).rejects.toThrow("at most 45s of input video in total");
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "a source video without a task",
      args: ["a shot", "--source-video", SOURCE],
      message: "needs --video-task edit",
    },
    {
      name: "a source video with the generate task",
      args: ["a shot", "--source-video", SOURCE, "--video-task", "generate"],
      message: "needs --video-task edit",
    },
    {
      name: "an edit or extend task without a source",
      args: ["a shot", "--extend"],
      message: "--video-task extend needs --source-video",
    },
    {
      name: "a duration on an edit",
      args: [
        "a shot",
        "--source-video",
        SOURCE,
        "--video-task",
        "edit",
        "--duration",
        "6",
      ],
      message: "follows the source video's length",
    },
    {
      name: "an aspect ratio on an extension",
      args: ["a shot", "--source-video", SOURCE, "--extend", "--ar", "16:9"],
      message: "keeps the source video's shape",
    },
    {
      name: "frames on an edit",
      args: [
        "a shot",
        "--source-video",
        SOURCE,
        "--video-task",
        "edit",
        "--start-image",
        IMAGE,
      ],
      message: "pass images with --ref",
    },
    {
      name: "ten reference clips beside a source",
      args: [
        "a shot",
        "--source-video",
        SOURCE,
        "--extend",
        ...Array.from({ length: 10 }, (_, index) => [
          "--ref-video",
          `https://cdn.example.test/ref-${index}.mp4`,
        ]).flat(),
      ],
      message: "at most 9 --ref-video clips beside --source-video",
    },
    {
      name: "frames with references",
      args: ["a shot", "--start-image", IMAGE, "--ref", IMAGE],
      message: "frames and references are separate modes",
    },
    {
      name: "a duration past 45 seconds",
      args: ["a shot", "--duration", "46"],
      message: "whole second from 2 to 45",
    },
    {
      name: "a missing prompt",
      args: ["--ref", IMAGE],
      message: "needs a prompt in every mode",
    },
    {
      name: "a seed and a negative prompt",
      args: ["a shot", "--seed", "7", "--negative", "blur"],
      message: "does not support --seed, --negative",
    },
    {
      name: "an unsupported resolution",
      args: ["a shot", "--resolution", "4k"],
      message: "480p, 720p, or 1080p",
    },
    {
      name: "an unsupported aspect ratio",
      args: ["a shot", "--ar", "3:2"],
      message: "adaptive, 21:9, 16:9, 4:3, 1:1, 3:4, 9:16",
    },
    {
      name: "a Gemini continuation",
      args: ["a shot", "--previous-interaction-id", "interaction_1"],
      message: "takes no --previous-interaction-id",
    },
    {
      name: "a source length without a source",
      args: ["a shot", "--source-seconds", "6"],
      message: "--source-seconds needs --source-video",
    },
  ])("rejects $name before calling MCP", async ({ args, message }) => {
    await expect(
      run(["generate", "video", "--model", "happy-wan", ...args]),
    ).rejects.toThrow(message);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("keeps --source-seconds to HappyWan", async () => {
    await expect(
      run([
        "generate",
        "video",
        "a shot",
        "--model",
        "wan-3.0",
        "--source-seconds",
        "6",
      ]),
    ).rejects.toThrow("applies only with --model happy-wan");
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("points edit video at generate video", async () => {
    await expect(
      run(["edit", "video", SOURCE, "make it snow", "--model", "happy-wan"]),
    ).rejects.toThrow(
      "--model happy-wan --source-video <video> --video-task edit",
    );
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
});
