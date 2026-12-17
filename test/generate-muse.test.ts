/**
 * Muse Video 2 (`generate video --model muse-video-2`) and Muse Image 2
 * (`generate image --model muse-image-2`). The inputs pick one of five video
 * modes, and everything a mode can't take is refused before any upload or MCP
 * call.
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
  isMuseVideo2CliModel,
  registerGenerateCommands,
} from "../src/commands/generate.js";
import { registerAccountCommands } from "../src/commands/account.js";
import { registerEditCommands } from "../src/commands/edit.js";
import { registerPipelineCommands } from "../src/commands/pipeline.js";

const SOURCE = "https://cdn.example.test/source.mp4";
const IMAGE = "https://cdn.example.test/maya.png";
const CLIP = "https://cdn.example.test/move.mp4";
const VOICE = "https://cdn.example.test/voice.wav";

async function run(...args: string[]): Promise<void> {
  const program = new Command();
  program.exitOverride();
  registerGenerateCommands(program);
  registerEditCommands(program);
  registerAccountCommands(program);
  registerPipelineCommands(program);
  await program.parseAsync(args, { from: "user" });
}

/** `generate video` with Muse Video 2. */
const muse = (...args: string[]) =>
  run("generate", "video", ...args, "--model", "muse-video-2");
const repeat = (flag: string, value: string, count: number) =>
  Array.from({ length: count }, () => [flag, value]).flat();
const lastPrinted = () =>
  JSON.parse(
    String(
      (
        process.stdout.write as unknown as { mock: { calls: unknown[][] } }
      ).mock.calls.at(-1)?.[0],
    ),
  );

beforeEach(() => {
  mocks.callTool
    .mockReset()
    .mockResolvedValue({ job_id: "job_muse", status: "submitted" });
  vi.spyOn(process.stdout, "write")
    .mockReset()
    .mockImplementation(() => true);
  vi.spyOn(process.stderr, "write")
    .mockReset()
    .mockImplementation(() => true);
});

describe("generate video --model muse-video-2", () => {
  it("sends a text clip with its length, ratio and only resolution", async () => {
    await muse(
      'A baker says, "First batch of the day."',
      "--duration",
      "30",
      "--ar",
      "21:9",
      "--resolution",
      "720P",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: 'A baker says, "First batch of the day."',
      model: "muse-video-2",
      aspect_ratio: "21:9",
      duration_seconds: 30,
      resolution: "720p",
    });
  });

  it("sends a start image, which may set its own ratio", async () => {
    await muse(
      "The kite climbs",
      "--start-image",
      IMAGE,
      "--ar",
      "9:16",
      "--duration",
      "4",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "The kite climbs",
      model: "muse-video-2",
      aspect_ratio: "9:16",
      duration_seconds: 4,
      start_image_url: IMAGE,
    });
  });

  it("sends mixed references with the auto ratio", async () => {
    await muse(
      "Maya from @Image1 moves like @Video1 and speaks like @Audio1",
      "--ref",
      IMAGE,
      "--ref-video",
      CLIP,
      "--ref-audio",
      VOICE,
      "--ar",
      "adaptive",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "Maya from @Image1 moves like @Video1 and speaks like @Audio1",
      model: "muse-video-2",
      aspect_ratio: "auto",
      reference_images: [IMAGE],
      reference_videos: [CLIP],
      reference_audio: [VOICE],
    });
  });

  it("edits a source with its own length, ratio and references", async () => {
    await muse(
      "Turn the street in @Video1 into a snowy night, in the light of @Video2",
      "--source-video",
      SOURCE,
      "--video-task",
      "edit",
      "--ref",
      IMAGE,
      "--ref-video",
      CLIP,
      "--duration",
      "12",
      "--ar",
      "1:1",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt:
        "Turn the street in @Video1 into a snowy night, in the light of @Video2",
      model: "muse-video-2",
      aspect_ratio: "1:1",
      duration_seconds: 12,
      video_url: SOURCE,
      video_task: "edit",
      reference_images: [IMAGE],
      reference_videos: [CLIP],
    });
  });

  it("sends an edit without a length, so it keeps its source's", async () => {
    await muse(
      "Turn the street in @Video1 into a snowy night",
      "--source-video",
      SOURCE,
      "--video-task",
      "edit",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt: "Turn the street in @Video1 into a snowy night",
      model: "muse-video-2",
      video_url: SOURCE,
      video_task: "edit",
    });
  });

  it("extends a source with images and audio", async () => {
    await muse(
      "Continue from the previous video: Maya from @Image1 reaches the river",
      "--source-video",
      SOURCE,
      "--extend",
      "--ref",
      IMAGE,
      "--ref-audio",
      VOICE,
      "--duration",
      "8",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
      prompt:
        "Continue from the previous video: Maya from @Image1 reaches the river",
      model: "muse-video-2",
      duration_seconds: 8,
      video_url: SOURCE,
      video_task: "extend",
      reference_images: [IMAGE],
      reference_audio: [VOICE],
    });
  });

  it.each(["muse-video", "musevideo2", "muse_video_2"])(
    "sends the full id for the alias %s",
    async (alias) => {
      expect(isMuseVideo2CliModel(alias)).toBe(true);
      await run("generate", "video", "A boat", "--model", alias, "--no-wait");
      expect(mocks.callTool).toHaveBeenCalledWith("generate_video", {
        prompt: "A boat",
        model: "muse-video-2",
      });
    },
  );

  it("is never picked without --model", async () => {
    expect(isMuseVideo2CliModel(undefined)).toBe(false);
    expect(isMuseVideo2CliModel("muse-image-2")).toBe(false);
    await run(
      "generate",
      "video",
      "A boat",
      "--start-image",
      IMAGE,
      "--no-wait",
    );
    expect(mocks.callTool.mock.calls[0]?.[1]).not.toHaveProperty("model");
  });

  it.each([
    ["an end frame", ["--end-image", IMAGE], 'write "End on @Image1"'],
    ["a keyframe", ["--keyframe", `${IMAGE}@2`], "--keyframe"],
    ["shots", ["--segment", "a:5"], "--segment"],
    ["a voice", ["--voice-id", "voice-1"], "--voice-id"],
    ["auto duration", ["--auto-duration"], "--auto-duration"],
    ["a quality tier", ["--quality", "pro"], "--quality"],
    ["a seed", ["--seed", "7"], "--seed"],
    ["a negative prompt", ["--negative", "blur"], "--negative"],
    ["silent output", ["--no-audio"], "--no-audio"],
    ["a fixed camera", ["--camera-fixed"], "--camera-fixed"],
    ["a 3 second clip", ["--duration", "3"], "whole second from 4 to 30"],
    ["a 31 second clip", ["--duration", "31"], "whole second from 4 to 30"],
    ["a fractional length", ["--duration", "5.5"], "whole second from 4 to 30"],
    ["1080p", ["--resolution", "1080p"], "renders 720p only"],
    ["a ratio it lacks", ["--ar", "3:2"], "auto, 21:9, 16:9, 4:3"],
    [
      "a start image with references",
      ["--start-image", IMAGE, "--ref", IMAGE],
      'write "Open on @Image1"',
    ],
    [
      "a start image with a source",
      ["--start-image", IMAGE, "--source-video", SOURCE, "--extend"],
      "cannot combine --start-image",
    ],
    [
      "a source without a task",
      ["--source-video", SOURCE],
      "needs --video-task edit",
    ],
    ["a task without a source", ["--extend"], "needs --source-video"],
    [
      "reference clips in an extension",
      ["--source-video", SOURCE, "--extend", "--ref-video", CLIP],
      "extends one video",
    ],
    [
      "five reference clips beside an edit source",
      [
        "--source-video",
        SOURCE,
        "--video-task",
        "edit",
        ...repeat("--ref-video", CLIP, 5),
      ],
      "at most 4 --ref-video clips",
    ],
    ["21 images", repeat("--ref", IMAGE, 21), "up to 20 --ref images"],
    ["six reference clips", repeat("--ref-video", CLIP, 6), "5 --ref-video"],
    ["six audio clips", repeat("--ref-audio", VOICE, 6), "5 --ref-audio"],
    [
      "a Gemini continuation",
      ["--previous-interaction-id", "interaction_1"],
      "takes no --previous-interaction-id",
    ],
    [
      "a source length without a source",
      ["--source-seconds", "6"],
      "--source-seconds needs --source-video",
    ],
  ])("refuses %s before calling MCP", async (_name, args, message) => {
    await expect(muse("A boat", ...args)).rejects.toThrow(message);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("refuses a missing or overlong prompt", async () => {
    await expect(muse("--start-image", IMAGE)).rejects.toThrow(
      "needs a prompt in every mode",
    );
    await expect(muse("a".repeat(10_001))).rejects.toThrow(
      "10000 characters or fewer.",
    );
    await expect(
      muse("a".repeat(9_965), "--start-image", IMAGE),
    ).rejects.toThrow("9964 characters or fewer with --start-image");
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("points edit video at generate video", async () => {
    await expect(
      run("edit", "video", SOURCE, "make it snow", "--model", "muse-video"),
    ).rejects.toThrow(
      "--model muse-video-2 --source-video <video> --video-task edit",
    );
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
});

describe("generate video --model muse-video-2 --estimate", () => {
  const quote = async (...args: string[]) => {
    mocks.callTool.mockReset().mockResolvedValue({ cost: 1 });
    await muse("A boat", ...args, "--estimate");
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool.mock.calls[0]?.[0]).toBe("get_model_costs");
    return {
      asked: mocks.callTool.mock.calls[0]?.[1] as Record<string, unknown>,
      printed: lastPrinted(),
    };
  };

  it("quotes text and images with no input seconds", async () => {
    const { asked, printed } = await quote("--ref", IMAGE, "--duration", "10");
    expect(asked).toEqual({
      model_id: "muse-video-2",
      type: "video",
      duration_seconds: 10,
    });
    expect(printed.note).toBe("No credits were spent (--estimate).");
  });

  it("adds an edit's source and its reference clips, and keeps its own length", async () => {
    const { asked, printed } = await quote(
      "--source-video",
      SOURCE,
      "--video-task",
      "edit",
      "--source-seconds",
      "12.5",
      "--ref-video",
      CLIP,
      "--ref-video-seconds",
      "6",
      "--duration",
      "8",
    );
    expect(asked).toEqual({
      model_id: "muse-video-2",
      type: "video",
      duration_seconds: 8,
      reference_video_duration_seconds: 18.5,
    });
    expect(printed.lower_bound).toBeUndefined();
  });

  it("quotes an edit without --duration at its source's length", async () => {
    const edit = (...args: string[]) =>
      quote("--source-video", SOURCE, "--video-task", "edit", ...args);
    const { asked, printed } = await edit("--source-seconds", "8.4");
    expect(asked).toEqual({
      model_id: "muse-video-2",
      type: "video",
      duration_seconds: 8,
      reference_video_duration_seconds: 8.4,
    });
    expect(printed.lower_bound).toBeUndefined();

    const unmeasured = await edit();
    expect(unmeasured.asked.duration_seconds).toBe(4);
    expect(unmeasured.printed.note).toContain("is as long as its source");
    // An extension's length is its own, so the server's default stays.
    const extension = await quote(
      "--source-video",
      SOURCE,
      "--extend",
      "--source-seconds",
      "8.4",
    );
    expect(extension.asked.duration_seconds).toBeUndefined();
  });

  it("bills an extension's source up to its last 30 seconds", async () => {
    const { asked } = await quote(
      "--source-video",
      SOURCE,
      "--extend",
      "--source-seconds",
      "95",
    );
    expect(asked.reference_video_duration_seconds).toBe(30);
  });

  it("counts a clip without a length as 4 seconds and says so", async () => {
    const edit = await quote(
      "--source-video",
      SOURCE,
      "--video-task",
      "edit",
      "--ref-video",
      CLIP,
      "--ref-video",
      CLIP,
    );
    expect(edit.asked.reference_video_duration_seconds).toBe(12);
    expect(edit.printed.lower_bound).toBe(true);
    expect(edit.printed.note).toContain(
      "pass --source-seconds and --ref-video-seconds for an exact quote",
    );
    const references = await quote("--ref-video", CLIP);
    expect(references.asked.reference_video_duration_seconds).toBe(4);
  });

  it("refuses more than 30 seconds of input video", async () => {
    await expect(
      muse(
        "A boat",
        "--source-video",
        SOURCE,
        "--video-task",
        "edit",
        "--source-seconds",
        "31",
        "--estimate",
      ),
    ).rejects.toThrow("at most 30s of input video in total");
    await expect(
      muse(
        "A boat",
        "--ref-video",
        CLIP,
        "--ref-video-seconds",
        "31",
        "--estimate",
      ),
    ).rejects.toThrow("--ref-video-seconds must be from 0 to 30");
    await expect(
      muse(
        "A boat",
        "--source-video",
        SOURCE,
        "--extend",
        "--source-seconds",
        "3",
        "--estimate",
      ),
    ).rejects.toThrow("--source-seconds must be from 4 to 3600");
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("quotes the same thing through costs", async () => {
    await run(
      "costs",
      "muse-video-2",
      "--type",
      "video",
      "--duration",
      "10",
      "--ref-video-seconds",
      "6",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "muse-video-2",
      type: "video",
      duration_seconds: 10,
      reference_video_duration_seconds: 6,
    });
  });
});

describe("generate image --model muse-image-2", () => {
  it("sends an edit with every option the model has", async () => {
    await run(
      "generate",
      "image",
      "Put the jacket from @Image2 on the man in @Image1",
      "--model",
      "muse-image-2",
      "--ref",
      IMAGE,
      "--ref",
      "https://cdn.example.test/jacket.png",
      "--ar",
      "7:3",
      "--resolution",
      "2K",
      "--format",
      "webp",
      "--num",
      "10",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_image", {
      prompt: "Put the jacket from @Image2 on the man in @Image1",
      model: "muse-image-2",
      reference_images: [IMAGE, "https://cdn.example.test/jacket.png"],
      aspect_ratio: "7:3",
      resolution: "2K",
      output_format: "webp",
      num_images: 10,
    });
  });

  it("sends an exact size", async () => {
    await run(
      "generate",
      "image",
      "A bakery sign",
      "--model",
      "muse-image-2",
      "--image-width",
      "2400",
      "--image-height",
      "1260",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_image", {
      prompt: "A bakery sign",
      model: "muse-image-2",
      image_width: 2400,
      image_height: 1260,
    });
  });

  it("quotes a batch", async () => {
    mocks.callTool.mockResolvedValue({ cost: 4 });
    await run(
      "generate",
      "image",
      "A bakery sign",
      "--model",
      "muse-image-2",
      "--num",
      "4",
      "--format",
      "png",
      "--estimate",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "muse-image-2",
      type: "image",
      num_images: 4,
      output_format: "png",
    });
  });

  it("still refuses a format no image model returns", async () => {
    await expect(
      run("generate", "image", "A sign", "--format", "tiff"),
    ).rejects.toThrow("png, jpeg or webp");
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("makes storyboard shots with a format and an exact size", async () => {
    await run(
      "shots",
      "project_1",
      "--model",
      "muse-image-2",
      "--format",
      "webp",
      "--image-width",
      "1920",
      "--image-height",
      "1080",
      "--no-wait",
    );
    expect(mocks.callTool).toHaveBeenCalledWith("generate_shot_images", {
      project_id: "project_1",
      model: "muse-image-2",
      output_format: "webp",
      image_width: 1920,
      image_height: 1080,
    });
  });
});
