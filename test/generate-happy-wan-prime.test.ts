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

import {
  happyWanCliModelId,
  isHappyWanCliModel,
  isHappyWanPrimeCliModel,
  registerGenerateCommands,
} from "../src/commands/generate.js";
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

describe("HappyWan Prime video generation", () => {
  beforeEach(() => {
    mocks.callTool.mockReset();
    mocks.callTool.mockResolvedValue({
      job_id: "job_happy_wan_prime",
      status: "submitted",
    });
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  it("resolves Prime ids and aliases apart from HappyWan", () => {
    for (const id of [
      "happy-wan-prime",
      "happywanprime",
      "happy_wan_prime",
      "happywan-prime",
    ]) {
      expect(isHappyWanCliModel(id)).toBe(true);
      expect(isHappyWanPrimeCliModel(id)).toBe(true);
      expect(happyWanCliModelId(id)).toBe("happy-wan-prime");
    }
    for (const id of ["happy-wan", "happywan", "happy_wan"]) {
      expect(isHappyWanCliModel(id)).toBe(true);
      expect(isHappyWanPrimeCliModel(id)).toBe(false);
      expect(happyWanCliModelId(id)).toBe("happy-wan");
    }
  });

  it("submits text to video under the Prime id from an alias", async () => {
    await run([
      "generate",
      "video",
      "a courier races across rooftops",
      "--model",
      "happywanprime",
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
      model: "happy-wan-prime",
      aspect_ratio: "adaptive",
      duration_seconds: 45,
      resolution: "1080p",
      generate_audio: false,
    });
  });

  it("submits frames and mixed references like HappyWan", async () => {
    await run([
      "generate",
      "video",
      "the camera settles on the skyline",
      "--model",
      "happy-wan-prime",
      "--end-image",
      IMAGE,
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenLastCalledWith("generate_video", {
      prompt: "the camera settles on the skyline",
      model: "happy-wan-prime",
      end_image_url: IMAGE,
    });

    await run([
      "generate",
      "video",
      "Image 1 dances like Video 1 to Audio 1",
      "--model",
      "happy-wan-prime",
      "--ref",
      IMAGE,
      "--ref-video",
      MOTION,
      "--ref-audio",
      VOICE,
      "--auto-duration",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenLastCalledWith("generate_video", {
      prompt: "Image 1 dances like Video 1 to Audio 1",
      model: "happy-wan-prime",
      auto_duration: true,
      reference_images: [IMAGE],
      reference_videos: [MOTION],
      reference_audio: [VOICE],
    });
  });

  it("edits and extends a source video", async () => {
    await run([
      "generate",
      "video",
      "make it snow",
      "--model",
      "happy-wan-prime",
      "--source-video",
      SOURCE,
      "--video-task",
      "edit",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenLastCalledWith("generate_video", {
      prompt: "make it snow",
      model: "happy-wan-prime",
      video_url: SOURCE,
      video_task: "edit",
    });

    await run([
      "generate",
      "video",
      "the courier leaps to the next roof",
      "--model",
      "happy-wan-prime",
      "--source-video",
      SOURCE,
      "--extend",
      "--duration",
      "10",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenLastCalledWith("generate_video", {
      prompt: "the courier leaps to the next roof",
      model: "happy-wan-prime",
      duration_seconds: 10,
      video_url: SOURCE,
      video_task: "extend",
    });
  });

  it("prices an edit on Prime from the source length", async () => {
    mocks.callTool.mockResolvedValueOnce({ cost: 170 });
    await run([
      "generate",
      "video",
      "make it snow",
      "--model",
      "happy-wan-prime",
      "--source-video",
      SOURCE,
      "--video-task",
      "edit",
      "--source-seconds",
      "6",
      "--resolution",
      "720p",
      "--estimate",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "happy-wan-prime",
      type: "video",
      duration_seconds: 6,
      resolution: "720p",
      reference_video_duration_seconds: 6,
    });
    expect(lastEstimateNote()).toBe("No credits were spent (--estimate).");
  });

  it("names Prime in a lower-bound estimate without claiming the output rate", async () => {
    mocks.callTool.mockResolvedValueOnce({ cost: 600 });
    await run([
      "generate",
      "video",
      "keep running",
      "--model",
      "happy-wan-prime",
      "--source-video",
      SOURCE,
      "--extend",
      "--auto-duration",
      "--estimate",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "happy-wan-prime",
      type: "video",
      auto_duration: true,
    });
    expect(lastEstimateNote()).toContain(
      "LOWER BOUND: happy-wan-prime bills every input video second. Pass --source-seconds for an exact quote.",
    );
  });

  it.each([
    {
      name: "a source video without a task",
      args: ["a shot", "--source-video", SOURCE],
      message: "happy-wan-prime --source-video needs --video-task edit",
    },
    {
      name: "a duration past 45 seconds",
      args: ["a shot", "--duration", "46"],
      message: "happy-wan-prime --duration must be a whole second from 2 to 45",
    },
    {
      name: "a seed",
      args: ["a shot", "--seed", "7"],
      message: "happy-wan-prime does not support --seed",
    },
    {
      name: "an unsupported aspect ratio",
      args: ["a shot", "--ar", "3:2"],
      message: "happy-wan-prime --ar must be adaptive",
    },
    {
      name: "a Gemini continuation",
      args: ["a shot", "--previous-interaction-id", "interaction_1"],
      message: "happy-wan-prime takes no --previous-interaction-id",
    },
  ])("rejects $name before calling MCP", async ({ args, message }) => {
    await expect(
      run(["generate", "video", "--model", "happy-wan-prime", ...args]),
    ).rejects.toThrow(message);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("points edit video at generate video with the Prime id", async () => {
    await expect(
      run([
        "edit",
        "video",
        SOURCE,
        "make it snow",
        "--model",
        "happy_wan_prime",
      ]),
    ).rejects.toThrow(
      "--model happy-wan-prime --source-video <video> --video-task edit",
    );
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
});
