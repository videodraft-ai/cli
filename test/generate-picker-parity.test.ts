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
    intervalMs: 3000,
    timeoutMs: 600000,
    adaptive: true,
  }),
}));
import { registerGenerateCommands } from "../src/commands/generate.js";
import { registerEditCommands } from "../src/commands/edit.js";
async function run(args: string[]) {
  const program = new Command();
  program.exitOverride();
  registerGenerateCommands(program);
  registerEditCommands(program);
  await program.parseAsync(args, { from: "user" });
}
beforeEach(() => {
  mocks.callTool
    .mockReset()
    .mockResolvedValue({ job_id: "job", status: "submitted" });
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
});
describe("AI Studio option parity", () => {
  it.each([
    ["image", "gpt-image-1.5"],
    ["image", "flux-2-max"],
    ["image", "ideogram-v3"],
    ["video", "sora-2"],
    ["video", "seedance-1.5-pro"],
    ["video", "grok-imagine-video"],
  ])(
    "passes an explicit hidden %s model %s through unchanged",
    async (kind, model) => {
      await run([
        "generate",
        kind,
        "A blue cup",
        "--model",
        model,
        "--no-wait",
      ]);
      expect(mocks.callTool).toHaveBeenCalledWith(
        `generate_${kind}`,
        expect.objectContaining({ model }),
      );
      expect(
        mocks.callTool.mock.calls.some(([name]) =>
          name.startsWith("list_available_"),
        ),
      ).toBe(false);
    },
  );
  it("preserves Nano temperature zero and disabled search", async () => {
    await run([
      "generate",
      "image",
      "A boat",
      "--model",
      "nano-banana-pro",
      "--temperature",
      "0",
      "--google-search-grounding",
      "false",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_image",
      expect.objectContaining({
        temperature: 0,
        google_search_grounding: false,
      }),
    );
  });
  it("supports promptless Qwen camera adjustments", async () => {
    await run([
      "generate",
      "image",
      "--model",
      "qwen-multi-angle",
      "--ref",
      "https://example.test/ref.png",
      "--horizontal-angle",
      "0",
      "--vertical-angle=-30",
      "--zoom",
      "0",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_image",
      expect.objectContaining({
        horizontal_angle: 0,
        vertical_angle: -30,
        zoom: 0,
      }),
    );
  });
  it("translates Recraft hex palette and background to RGB", async () => {
    await run([
      "generate",
      "image",
      "A logo",
      "--model",
      "recraft-v4",
      "--quality",
      "Pro",
      "--recraft-color",
      "#0019ff",
      "--recraft-background",
      "ffffff",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_image",
      expect.objectContaining({
        quality: "Pro",
        recraft_colors: [{ r: 0, g: 25, b: 255 }],
        recraft_background_color: { r: 255, g: 255, b: 255 },
      }),
    );
  });
  it("preserves random seed zero", async () => {
    await run([
      "generate",
      "image",
      "A boat",
      "--model",
      "seedream-4.5",
      "--seed",
      "0",
      "--resolution",
      "4K",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_image",
      expect.objectContaining({ seed: 0, resolution: "4K" }),
    );
  });
  it.each([
    "seedance-2",
    "seedance-2.5",
    "seedance-2.5-flash",
    "seedance-2.6",
    "flux-3",
    "flux-3.1",
    "gemini-omni-1.2-flash",
  ])("supports explicit automatic duration for %s", async (model) => {
    await run([
      "generate",
      "video",
      "A boat",
      "--model",
      model,
      "--auto-duration",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_video",
      expect.objectContaining({ model, auto_duration: true }),
    );
  });
  it("preserves empty negative prompt and zero CFG", async () => {
    await run([
      "generate",
      "video",
      "A boat",
      "--model",
      "kling-3.0",
      "--negative",
      "",
      "--cfg-scale",
      "0",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_video",
      expect.objectContaining({ negative_prompt: "", cfg_scale: 0 }),
    );
  });
  it("passes Sora Pro on the same picker ID", async () => {
    await run([
      "generate",
      "video",
      "A boat",
      "--model",
      "sora-2",
      "--quality",
      "pro",
      "--resolution",
      "1080p",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "generate_video",
      expect.objectContaining({ quality: "pro", resolution: "1080p" }),
    );
  });
  it("supports O3 image elements for video edit", async () => {
    const element = {
      frontal_image_url: "https://example.test/front.png",
      reference_image_urls: ["https://example.test/side.png"],
    };
    await run([
      "edit",
      "video",
      "https://example.test/input.mp4",
      "Replace the boat",
      "--model",
      "kling-o3-video-ref-edit",
      "--element",
      JSON.stringify(element),
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "edit_video",
      expect.objectContaining({ elements: [element] }),
    );
  });
  it("preserves Happy Horse edit seed and safety toggle", async () => {
    await run([
      "edit",
      "video",
      "https://example.test/input.mp4",
      "Add snow",
      "--model",
      "happy-horse-video-edit",
      "--seed",
      "0",
      "--safety-checker",
      "false",
      "--no-wait",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith(
      "edit_video",
      expect.objectContaining({ seed: 0, enable_safety_checker: false }),
    );
  });
  it("rejects invalid controls before uploads or paid requests", async () => {
    await expect(
      run(["generate", "image", "A boat", "--temperature", "NaN"]),
    ).rejects.toThrow(/temperature/);
    await expect(
      run([
        "generate",
        "video",
        "A boat",
        "--model",
        "kling-3.0",
        "--cfg-scale",
        "2",
      ]),
    ).rejects.toThrow(/cfg-scale/);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
});

it("routed Topaz image returns its async handle with --no-wait", async () => {
  await run([
    "upscale",
    "image",
    "https://example.test/source.png",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledOnce();
  expect(mocks.callTool).toHaveBeenCalledWith(
    "upscale_image",
    expect.objectContaining({ image_url: "https://example.test/source.png" }),
  );
});

describe("FLUX 3 fixed-frame estimate defaults", () => {
  const fixedFrameInputs = [
    [
      "--start-image",
      "https://example.test/start.png",
      "--end-image",
      "https://example.test/end.png",
    ],
    [
      "--keyframe",
      "https://example.test/start.png@0",
      "--keyframe",
      "https://example.test/end.png@5",
    ],
  ];
  for (const model of ["flux-3", "flux3", "flux_3"]) {
    it.each(fixedFrameInputs)(
      `${model} estimates fixed-frame input %j at five seconds unless duration is explicit`,
      async (...frames) => {
        for (const quality of ["standard", "draft"])
          for (const duration of [undefined, "12"]) {
            mocks.callTool.mockClear();
            await run([
              "generate",
              "video",
              "A boat",
              "--model",
              model,
              "--quality",
              quality,
              ...frames,
              ...(duration ? ["--duration", duration] : []),
              "--estimate",
            ]);
            expect(mocks.callTool).toHaveBeenCalledOnce();
            expect(mocks.callTool).toHaveBeenCalledWith(
              "get_model_costs",
              expect.objectContaining({
                model_id: model,
                quality,
                duration_seconds: duration ? 12 : 5,
              }),
            );
            expect(mocks.callTool.mock.calls[0]?.[1]).not.toHaveProperty(
              "auto_duration",
            );
          }
      },
    );
    it(`${model} preserves ordinary text and first-frame auto estimates`, async () => {
      for (const frame of [
        [],
        ["--start-image", "https://example.test/start.png"],
      ])
        for (const auto of [false, true]) {
          mocks.callTool.mockClear();
          await run([
            "generate",
            "video",
            "A boat",
            "--model",
            model,
            ...frame,
            ...(auto ? ["--auto-duration"] : []),
            "--estimate",
          ]);
          expect(mocks.callTool).toHaveBeenCalledOnce();
          expect(mocks.callTool).toHaveBeenCalledWith(
            "get_model_costs",
            expect.objectContaining({ model_id: model }),
          );
          expect(mocks.callTool.mock.calls[0]?.[1]).not.toHaveProperty(
            "duration_seconds",
          );
          if (auto)
            expect(mocks.callTool.mock.calls[0]?.[1]).toHaveProperty(
              "auto_duration",
              true,
            );
          else
            expect(mocks.callTool.mock.calls[0]?.[1]).not.toHaveProperty(
              "auto_duration",
            );
        }
    });
    it.each(fixedFrameInputs)(
      `${model} refuses auto duration for fixed-frame input %j before estimation or submission`,
      async (...frames) => {
        for (const mode of ["--estimate", "--no-wait"]) {
          mocks.callTool.mockClear();
          await expect(
            run([
              "generate",
              "video",
              "A boat",
              "--model",
              model,
              ...frames,
              "--auto-duration",
              mode,
            ]),
          ).rejects.toThrow(/auto-duration.*text.*first.frame/);
          expect(mocks.callTool).not.toHaveBeenCalled();
        }
      },
    );
  }
});

it("passes FLUX 3 Max reasoning, seed zero, frames and audio without a quality tier", async () => {
  await run([
    "generate",
    "video",
    "A boat",
    "--model",
    "flux-3-max",
    "--start-image",
    "https://example.com/start.png",
    "--end-image",
    "https://example.com/end.png",
    "--duration",
    "12",
    "--resolution",
    "1080p",
    "--reasoning-level",
    "low",
    "--seed",
    "0",
    "--no-audio",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "generate_video",
    expect.objectContaining({
      model: "flux-3-max",
      reasoning_level: "low",
      seed: 0,
      duration_seconds: 12,
      resolution: "1080p",
      generate_audio: false,
      start_image_url: "https://example.com/start.png",
      end_image_url: "https://example.com/end.png",
    }),
  );
  expect(mocks.callTool.mock.calls[0]?.[1]).not.toHaveProperty("quality");
});
it.each([
  ["--auto-duration"],
  ["--quality", "draft"],
  ["--reasoning-level", "medium"],
])(
  "rejects unsupported FLUX 3 Max controls before calling MCP: %s",
  async (...flags) => {
    await expect(
      run([
        "generate",
        "video",
        "A boat",
        "--model",
        "flux-3-max",
        ...flags,
        "--no-wait",
      ]),
    ).rejects.toThrow();
    expect(mocks.callTool).not.toHaveBeenCalled();
  },
);

it("passes FLUX 3.1 references, 4K and the fast speed to generate_video", async () => {
  await run([
    "generate",
    "video",
    "The woman from image 1 walks through video 1",
    "--model",
    "flux-3.1-fast",
    "--ref",
    "https://example.com/woman.png",
    "--ref-video",
    "https://example.com/market.mp4",
    "--ref-audio",
    "https://example.com/line.mp3",
    "--resolution",
    "4k",
    "--duration",
    "12",
    "--ar",
    "9:21",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "generate_video",
    expect.objectContaining({
      model: "flux-3.1",
      quality: "fast",
      resolution: "2160p",
      duration_seconds: 12,
      aspect_ratio: "9:21",
      reference_images: ["https://example.com/woman.png"],
      reference_videos: ["https://example.com/market.mp4"],
      reference_audio: ["https://example.com/line.mp3"],
    }),
  );
});
it("maps FLUX 3.1 --quality standard to quality", async () => {
  await run([
    "generate",
    "video",
    "A boat",
    "--model",
    "flux31",
    "--quality",
    "standard",
    "--start-image",
    "https://example.com/start.png",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "generate_video",
    expect.objectContaining({
      model: "flux-3.1",
      quality: "quality",
      start_image_url: "https://example.com/start.png",
    }),
  );
});
it.each([
  [["--end-image", "https://example.com/end.png"]],
  [["--keyframe", "https://example.com/k.png@2"]],
  [["--seed", "1"]],
  [["--no-audio"]],
  [["--duration", "4"]],
  [["--duration", "21"]],
  [["--resolution", "480p"]],
  [["--quality", "draft"]],
  [["--ar", "3:2"]],
  [
    [
      "--start-image",
      "https://example.com/start.png",
      "--ref",
      "https://example.com/ref.png",
    ],
  ],
  [
    Array.from({ length: 9 }, (_, index) => [
      "--ref",
      `https://example.com/${index}.png`,
    ]).flat(),
  ],
])(
  "rejects unsupported FLUX 3.1 input before calling MCP: %s",
  async (flags) => {
    await expect(
      run([
        "generate",
        "video",
        "A boat",
        "--model",
        "flux-3.1",
        ...flags,
        "--no-wait",
      ]),
    ).rejects.toThrow();
    expect(mocks.callTool).not.toHaveBeenCalled();
  },
);
it("refuses a FLUX 3.1 fast id with a conflicting quality", async () => {
  await expect(
    run([
      "generate",
      "video",
      "A boat",
      "--model",
      "flux-3.1-fast",
      "--quality",
      "quality",
      "--no-wait",
    ]),
  ).rejects.toThrow(/quality fast/);
  expect(mocks.callTool).not.toHaveBeenCalled();
});

it("passes Kling 4.0 references, elements and 1080p through to generate_video", async () => {
  await run([
    "generate",
    "video",
    "@Element1 walks into @Image1",
    "--model",
    "kling4",
    "--start-image",
    "https://example.com/start.png",
    "--ref",
    "https://example.com/room.png",
    "--ref-video",
    "https://example.com/move.mp4",
    "--element",
    JSON.stringify({
      frontal_image_url: "https://example.com/hero.png",
      reference_image_urls: ["https://example.com/hero-side.png"],
      voice_id: "voice-1",
    }),
    "--duration",
    "20",
    "--resolution",
    "1080p",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "generate_video",
    expect.objectContaining({
      model: "kling-4.0",
      duration_seconds: 20,
      resolution: "1080p",
      start_image_url: "https://example.com/start.png",
      reference_images: ["https://example.com/room.png"],
      reference_videos: ["https://example.com/move.mp4"],
      elements: [
        expect.objectContaining({
          frontal_image_url: "https://example.com/hero.png",
          voice_id: "voice-1",
        }),
      ],
    }),
  );
});

it("accepts Kling 4.0 shots of up to 30 seconds in total", async () => {
  await run([
    "generate",
    "video",
    "--model",
    "kling-4.0",
    "--segment",
    "Wide shot of the harbor:18",
    "--segment",
    "Close on the keeper:12",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "generate_video",
    expect.objectContaining({
      model: "kling-4.0",
      multi_prompt: [
        { prompt: "Wide shot of the harbor", duration: 18 },
        { prompt: "Close on the keeper", duration: 12 },
      ],
    }),
  );
});

it("sends Kling 4.0 start and end frames as image-to-video", async () => {
  await run([
    "generate",
    "video",
    "The paper boat tips over the curb",
    "--model",
    "kling-4.0",
    "--start-image",
    "https://example.com/start.png",
    "--end-image",
    "https://example.com/end.png",
    "--duration",
    "6",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "generate_video",
    expect.objectContaining({
      model: "kling-4.0",
      start_image_url: "https://example.com/start.png",
      end_image_url: "https://example.com/end.png",
      duration_seconds: 6,
    }),
  );
});

it.each([
  [["--no-audio"]],
  [["--quality", "pro"]],
  [["--end-image", "https://example.com/end.png"]],
  [
    [
      "--start-image",
      "https://example.com/start.png",
      "--end-image",
      "https://example.com/end.png",
      "--ref",
      "https://example.com/room.png",
    ],
  ],
  [["--start-image", "https://example.com/start.png", "--ar", "9:16"]],
  [["--duration", "31"]],
  [["--segment", "a:20", "--segment", "b:11"]],
  [
    [
      "--element",
      JSON.stringify({ video_url: "https://example.com/1.mp4" }),
      "--element",
      JSON.stringify({ video_url: "https://example.com/2.mp4" }),
      "--element",
      JSON.stringify({ video_url: "https://example.com/3.mp4" }),
      "--element",
      JSON.stringify({ video_url: "https://example.com/4.mp4" }),
    ],
  ],
])(
  "rejects unsupported Kling 4.0 input before calling MCP: %s",
  async (flags) => {
    await expect(
      run(["generate", "video", "A boat", "--model", "kling-4.0", ...flags]),
    ).rejects.toThrow();
    expect(mocks.callTool).not.toHaveBeenCalled();
  },
);

it("quotes a Kling 4.0 reference video at its 3 second minimum when its length is unknown", async () => {
  mocks.callTool.mockResolvedValue({ cost: 100, credits_per_second: 10 });
  await run([
    "generate",
    "video",
    "Match @Video1",
    "--model",
    "kling-4.0",
    "--ref-video",
    "https://example.com/move.mp4",
    "--duration",
    "5",
    "--estimate",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "get_model_costs",
    expect.objectContaining({
      model_id: "kling-4.0",
      reference_video_duration_seconds: 3,
    }),
  );
});

it("picks Kling 4.0 without --model only when shots run past 15 seconds", async () => {
  await run([
    "generate",
    "video",
    "--segment",
    "Wide shot:12",
    "--segment",
    "Close up:8",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "generate_video",
    expect.objectContaining({ model: "kling-4.0" }),
  );
  mocks.callTool.mockClear();
  await run([
    "generate",
    "video",
    "--segment",
    "Wide shot:6",
    "--segment",
    "Close up:4",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledWith(
    "generate_video",
    expect.objectContaining({ model: "kling-3.0" }),
  );
});

it("never picks Kling 4.5 Preview without --model", async () => {
  await run([
    "generate",
    "video",
    "The boat tips over the curb",
    "--start-image",
    "https://example.com/first.png",
    "--end-image",
    "https://example.com/last.png",
    "--duration",
    "10",
    "--no-wait",
  ]);
  expect(mocks.callTool).toHaveBeenCalledOnce();
  expect(mocks.callTool.mock.calls[0]?.[1]).not.toHaveProperty("model");
});

describe("Omni source-image limits", () => {
  it("rejects a source edit with a start image plus two references before calling the server", async () => {
    await expect(
      run([
        "generate",
        "video",
        "Restyle the clip",
        "--model",
        "gemini-omni-1.2-flash",
        "--source-video",
        "https://example.test/source.mp4",
        "--video-task",
        "edit",
        "--start-image",
        "https://example.test/first.png",
        "--ref",
        "https://example.test/second.png",
        "--ref",
        "https://example.test/third.png",
        "--no-wait",
      ]),
    ).rejects.toThrow(/at most 1 --ref images/);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
});
