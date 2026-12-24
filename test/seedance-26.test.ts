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
import { registerGenerateCommands } from "../src/commands/generate.js";

async function generate(...args: string[]) {
  const program = new Command();
  program.exitOverride();
  registerGenerateCommands(program);
  await program.parseAsync(["generate", "video", "A boat", ...args], {
    from: "user",
  });
}
const submit = (...args: string[]) =>
  generate("--model", "seedance-2.6", ...args, "--no-wait");
const many = (flag: string, count: number) =>
  Array.from({ length: count }, (_, i) => [flag, `https://x.test/${i}`]).flat();
const printed = () =>
  JSON.parse(
    String(vi.mocked(process.stdout.write).mock.calls.at(-1)?.[0] ?? "null"),
  );

beforeEach(() => {
  mocks.callTool
    .mockReset()
    .mockResolvedValue({ job_id: "job", status: "submitted" });
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
});

describe("Seedance 2.6 submissions", () => {
  it.each(["seedance-2.6", "seedance26", "seedance-2-6", "seedance2.6"])(
    "runs %s as seedance-2.6",
    async (model) => {
      await generate("--model", model, "--no-wait");
      expect(mocks.callTool).toHaveBeenCalledWith(
        "generate_video",
        expect.objectContaining({ model: "seedance-2.6" }),
      );
    },
  );

  it("sends a 30 s 4K take with its ratio, seed and sound choice", async () => {
    await submit(
      ...["--duration", "30", "--resolution", "4K", "--ar", "21:9"],
      ...["--seed", "7", "--no-audio"],
    );
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_video",
      expect.objectContaining({
        model: "seedance-2.6",
        duration_seconds: 30,
        resolution: "4k",
        aspect_ratio: "21:9",
        seed: 7,
        generate_audio: false,
      }),
    );
  });

  it("sends start and end frames", async () => {
    await submit(
      ...["--start-image", "https://x.test/a.png"],
      ...["--end-image", "https://x.test/b.png"],
    );
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_video",
      expect.objectContaining({
        start_image_url: "https://x.test/a.png",
        end_image_url: "https://x.test/b.png",
      }),
    );
  });

  it("sends all 50 references", async () => {
    await submit(
      ...many("--ref", 30),
      ...many("--ref-video", 10),
      ...many("--ref-audio", 10),
    );
    const sent = mocks.callTool.mock.calls[0]?.[1];
    expect(sent.reference_images).toHaveLength(30);
    expect(sent.reference_videos).toHaveLength(10);
    expect(sent.reference_audio).toHaveLength(10);
  });

  it("takes a voice clip alone, with an automatic length", async () => {
    await submit("--ref-audio", "https://x.test/voice.mp3", "--auto-duration");
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_video",
      expect.objectContaining({
        model: "seedance-2.6",
        reference_audio: ["https://x.test/voice.mp3"],
        auto_duration: true,
      }),
    );
  });
});

describe("Seedance 2.6 limits", () => {
  it.each<[string[], RegExp]>([
    [["--resolution", "480p"], /Use --model seedance-2\.6-flash for 480p/],
    [["--resolution", "1440p"], /must be one of 720p, 1080p, 4k\.$/],
    [["--draft"], /no Draft mode\. .*seedance-2\.5 or kling-4\.5-preview/],
    [["--quality", "fast"], /no quality tiers/],
    [["--duration", "3"], /whole second from 4 to 30/],
    [["--duration", "31"], /whole second from 4 to 30/],
    [["--duration", "4.5"], /whole second from 4 to 30/],
    [many("--ref", 31), /at most 30 --ref images/],
    [many("--ref-video", 11), /10 --ref-video clips/],
    [many("--ref-audio", 11), /10 --ref-audio clips/],
    [
      ["--start-image", "a.png", "--ref", "b.png"],
      /cannot combine --start-image\/--end-image with references/,
    ],
    [["--end-image", "b.png"], /--end-image requires --start-image/],
    [["--start-image", "a.png", "--ar", "16:9"], /remove --ar/],
    [["--ar", "adaptive"], /--ar must be one of 16:9, 9:16, .*21:9\.$/],
    [["--seed", "2147483648"], /whole number from 0 to 2147483647/],
  ])("refuses %j before an upload, a job or a quote", async (flags, reason) => {
    for (const end of ["--no-wait", "--estimate"])
      await expect(
        generate("--model", "seedance-2.6", ...flags, end),
      ).rejects.toThrow(reason);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("names the same draft models for the short model names", async () => {
    await expect(generate("--model", "seedance26", "--draft")).rejects.toThrow(
      /Seedance 2\.6 has no Draft mode/,
    );
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  // Flash shares these checks. It used to count a flag that doesn't exist.
  it("counts Flash's reference images", async () => {
    const flash = ["--model", "seedance-2.5-flash", "--no-wait"];
    await expect(generate(...flash, ...many("--ref", 11))).rejects.toThrow(
      /Seedance 2\.5 Flash accepts at most 10 --ref images/,
    );
    await expect(
      generate(...flash, "--start-image", "a.png", "--ref", "b.png"),
    ).rejects.toThrow(/cannot combine/);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
});

describe("Seedance 2.6 quotes", () => {
  it("prices the resolution and the reference video seconds", async () => {
    await generate(
      ...["--model", "seedance-2.6", "--duration", "10"],
      ...["--resolution", "4K", "--ref-video", "clip.mp4"],
      ...["--ref-video-seconds", "30", "--estimate"],
    );
    expect(mocks.callTool).toHaveBeenCalledExactlyOnceWith("get_model_costs", {
      model_id: "seedance-2.6",
      type: "video",
      duration_seconds: 10,
      resolution: "4k",
      reference_video_duration_seconds: 30,
    });
    expect(printed()).not.toHaveProperty("lower_bound");
  });

  it.each(["seedance-2.6", "seedance-2.5", "seedance-2"])(
    "calls a %s quote without those seconds a lower bound",
    async (model) => {
      await generate(
        ...["--model", model, "--ref-video", "clip.mp4"],
        "--estimate",
      );
      expect(printed()).toMatchObject({
        lower_bound: true,
        note: expect.stringContaining("pass --ref-video-seconds"),
      });
    },
  );

  it("refuses more than 30 reference seconds", async () => {
    await expect(
      generate(
        ...["--model", "seedance-2.6", "--ref-video", "clip.mp4"],
        ...["--ref-video-seconds", "31", "--estimate"],
      ),
    ).rejects.toThrow(/from 0 to 30 for seedance-2\.6/);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it.each<[string, string[]]>([
    ["seedance-2.6", ["--duration", "16"]],
    ["seedance-2.6", ["--duration", "30", "--resolution", "1080p"]],
    ["seedance-2.6", many("--ref", 11)],
    ["seedance-2.6", ["--ref-audio", "voice.mp3"]],
    // 2.6 has no 480p: the next Tier 1 model makes it, 2.6 Flash with a seed.
    ["happy-wan", ["--duration", "20", "--resolution", "480p"]],
    [
      "seedance-2.6-flash",
      ["--duration", "20", "--resolution", "480p", "--seed", "7"],
    ],
  ])("quotes %s without --model for %j", async (model, flags) => {
    await generate(...flags, "--estimate");
    expect(mocks.callTool).toHaveBeenCalledWith(
      "get_model_costs",
      expect.objectContaining({ model_id: model }),
    );
  });
});
