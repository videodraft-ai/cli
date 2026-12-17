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

async function runGenerate(args: string[]): Promise<void> {
  const program = new Command();
  program.option("--json");
  registerGenerateCommands(program);
  await program.parseAsync(args, { from: "user" });
}

describe("generate --estimate model selection", () => {
  beforeEach(() => {
    mocks.callTool.mockReset();
    mocks.callTool.mockResolvedValue({ credits: 1 });
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  it("estimates images with the documented default when --model is omitted", async () => {
    await runGenerate(["generate", "image", "a poster", "--estimate"]);

    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "nano-banana-3",
      type: "image",
    });
  });

  it("passes Nano Banana 3's 8K, background and thinking level to the estimate", async () => {
    await runGenerate([
      "generate",
      "image",
      "a product cutout",
      "--estimate",
      "--resolution",
      "8K",
      "--ar",
      "8:1",
      "--background",
      "transparent",
      "--thinking-level",
      "medium",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "nano-banana-3",
      type: "image",
      aspect_ratio: "8:1",
      resolution: "8K",
      background: "transparent",
      thinking_level: "medium",
    });
  });

  it("passes the Nano Banana 2.1 thinking level and web search to the estimate", async () => {
    await runGenerate([
      "generate",
      "image",
      "an infographic",
      "--model",
      "nano-banana-2.1",
      "--estimate",
      "--thinking-level",
      "HIGH",
      "--google-search-grounding",
      "true",
      "--resolution",
      "4K",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "nano-banana-2.1",
      type: "image",
      resolution: "4K",
      thinking_level: "high",
      google_search_grounding: true,
    });
  });

  it("rejects an unknown thinking level before calling the server", async () => {
    await expect(
      runGenerate([
        "generate",
        "image",
        "a poster",
        "--estimate",
        "--thinking-level",
        "low",
      ]),
    ).rejects.toThrow(/--thinking-level must be minimal, medium or high/);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("uses an explicit image model for the estimate", async () => {
    await runGenerate([
      "generate",
      "image",
      "a poster",
      "--estimate",
      "--model",
      "gpt-image-2",
      "--resolution",
      "2K",
      "--num",
      "2",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "gpt-image-2",
      type: "image",
      resolution: "2K",
      num_images: 2,
    });
  });

  it.each([
    ["gpt-image-2.6-flare", "max"],
    ["gpt-image-2.6-sunburst", "xhigh"],
    // Older scripts still name 2.5; the server quotes and runs it on 2.6.
    ["gpt-image-2.5-flare", "high"],
  ])("keeps %s pricing inputs in the estimate", async (model, quality) => {
    await runGenerate([
      "generate",
      "image",
      "a glass bird",
      "--estimate",
      "--model",
      model,
      "--ar",
      "4:5",
      "--resolution",
      "2K",
      "--quality",
      quality,
      "--num",
      "2",
    ]);

    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: model,
      type: "image",
      aspect_ratio: "4:5",
      resolution: "2K",
      quality,
      num_images: 2,
    });
  });

  it.each(["gpt-image-2.6-sunburst", "gpt-image-2.5-sunburst"])(
    "sends %s with its exact ratio and high-detail tier on submission",
    async (model) => {
      mocks.callTool.mockResolvedValueOnce({
        job_id: "image_26",
        status: "submitted",
      });
      await runGenerate([
        "generate",
        "image",
        "a glass bird",
        "--model",
        model,
        "--ar",
        "4:5",
        "--resolution",
        "2K",
        "--quality",
        "xhigh",
        "--no-wait",
      ]);

      // The CLI never rewrites the model: the server runs 2.5 ids on 2.6.
      expect(mocks.callTool).toHaveBeenCalledOnce();
      expect(mocks.callTool).toHaveBeenCalledWith("generate_image", {
        prompt: "a glass bird",
        model,
        aspect_ratio: "4:5",
        resolution: "2K",
        quality: "xhigh",
      });
    },
  );

  it("estimates videos with the documented default when --model is omitted", async () => {
    await runGenerate(["generate", "video", "a tracking shot", "--estimate"]);

    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "gemini-omni-1.2-flash",
      type: "video",
    });
  });

  it("keeps lowercase 4k on Gemini when --model is omitted", async () => {
    await runGenerate([
      "generate",
      "video",
      "a tracking shot",
      "--resolution",
      "4k",
      "--estimate",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "gemini-omni-1.2-flash",
      type: "video",
      resolution: "4k",
    });
  });

  it("uses an explicit video model for the estimate", async () => {
    await runGenerate([
      "generate",
      "video",
      "a tracking shot",
      "--estimate",
      "--model",
      "seedance-2",
      "--duration",
      "15",
      "--quality",
      "quality",
      "--audio",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "seedance-2",
      type: "video",
      duration_seconds: 15,
      quality: "quality",
      generate_audio: true,
    });
  });

  it("uses Gemini Omni 1.2 for an unspecified 15-second estimate", async () => {
    await runGenerate([
      "generate",
      "video",
      "a long tracking shot",
      "--estimate",
      "--duration",
      "15",
      "--audio",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "gemini-omni-1.2-flash",
      type: "video",
      duration_seconds: 15,
      generate_audio: true,
    });
  });

  it("uses Gemini Omni 1.2 for an unspecified mixed-reference estimate", async () => {
    await runGenerate([
      "generate",
      "video",
      "preserve all references",
      "--estimate",
      "--ref",
      "character.png",
      "--ref-video",
      "movement.mp4",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "gemini-omni-1.2-flash",
      type: "video",
    });
  });

  it("uses Seedance 2.5 when the clip runs past Seedance 2.0's 15s ceiling", async () => {
    await runGenerate([
      "generate",
      "video",
      "one continuous 25-second demo",
      "--estimate",
      "--duration",
      "25",
      "--audio",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "seedance-2.5",
      type: "video",
      duration_seconds: 25,
      generate_audio: true,
    });
  });

  it("stays on Gemini Omni 1.2 at exactly 15 seconds", async () => {
    await runGenerate([
      "generate",
      "video",
      "a 15 second shot",
      "--estimate",
      "--duration",
      "15",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "gemini-omni-1.2-flash",
      type: "video",
      duration_seconds: 15,
    });
  });

  it("uses Seedance 2.5 when more image references than Gemini accepts are supplied", async () => {
    await runGenerate([
      "generate",
      "video",
      "keep every product shot consistent",
      "--estimate",
      ...Array.from({ length: 11 }, (_, i) => [
        "--ref",
        `product${i}.png`,
      ]).flat(),
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "seedance-2.5",
      type: "video",
    });
  });

  it("uses Seedance 2.5 when more reference videos than 2.0 accepts are supplied", async () => {
    await runGenerate([
      "generate",
      "video",
      "blend these clips",
      "--estimate",
      ...Array.from({ length: 4 }, (_, i) => [
        "--ref-video",
        `clip${i}.mp4`,
      ]).flat(),
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "seedance-2.5",
      type: "video",
    });
  });

  it("prices the model the server runs when none is named", async () => {
    for (const [flags, quote] of [
      [["--duration", "40"], { model_id: "happy-wan", duration_seconds: 40 }],
      [["--duration", "55"], { model_id: "pixverse-v7", duration_seconds: 55 }],
      [["--end-image", "end.png"], { model_id: "happy-wan" }],
      [
        ["--resolution", "480p"],
        { model_id: "seedance-2.5", resolution: "480p" },
      ],
      // A quality only other models have is left out of the quote too.
      [
        ["--quality", "quality", "--duration", "40"],
        { model_id: "happy-wan", duration_seconds: 40 },
      ],
      [
        ["--source-video", "a.mp4", "--extend", "--duration", "20"],
        { model_id: "happy-wan", duration_seconds: 20 },
      ],
    ] as Array<[string[], Record<string, unknown>]>) {
      mocks.callTool.mockClear();
      await runGenerate([
        "generate",
        "video",
        "a take",
        "--estimate",
        ...flags,
      ]);
      expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
        type: "video",
        ...quote,
      });
    }
  });

  it("refuses to price a take no model makes", async () => {
    await expect(
      runGenerate([
        "generate",
        "video",
        "a take",
        "--estimate",
        "--duration",
        "75",
      ]),
    ).rejects.toThrow(/pixverse-v7 stops at 60 seconds/);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("uses an explicit seedance-2.5 model for the estimate", async () => {
    await runGenerate([
      "generate",
      "video",
      "a 30 second take",
      "--estimate",
      "--model",
      "seedance-2.5",
      "--duration",
      "30",
      "--audio",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "seedance-2.5",
      type: "video",
      duration_seconds: 30,
      generate_audio: true,
    });
  });

  it("uses the runtime 6-second default for a task-routed Veo estimate", async () => {
    await runGenerate([
      "generate",
      "video",
      "a cinematic shot",
      "--estimate",
      "--quality",
      "quality",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "google-veo3.1",
      type: "video",
      duration_seconds: 6,
      quality: "quality",
    });
  });

  it("uses the runtime 8-second default for task-routed Veo references", async () => {
    await runGenerate([
      "generate",
      "video",
      "preserve the character",
      "--estimate",
      "--quality",
      "quality",
      "--ref",
      "character.png",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "google-veo3.1",
      type: "video",
      duration_seconds: 8,
      quality: "quality",
    });
  });

  it("keeps a silent no-model estimate on Gemini Omni instead of Veo", async () => {
    await runGenerate([
      "generate",
      "video",
      "a silent cinematic shot",
      "--estimate",
      "--no-audio",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith(
      "get_model_costs",
      expect.objectContaining({
        model_id: "gemini-omni-1.2-flash",
        type: "video",
      }),
    );
  });

  it("includes MiniMax H3 reference inputs in an exact estimate", async () => {
    await runGenerate([
      "generate",
      "video",
      "preserve the references",
      "--estimate",
      "--model",
      "minimax-h3",
      "--duration",
      "10",
      "--ref",
      "one.png",
      "--ref",
      "two.png",
      "--ref-video",
      "movement.mp4",
      "--ref-video-seconds",
      "4",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "minimax-h3",
      type: "video",
      duration_seconds: 10,
      reference_image_count: 2,
      reference_video_duration_seconds: 4,
    });
  });

  it("estimates FLUX 3 with its quality tier and resolution", async () => {
    await runGenerate([
      "generate",
      "video",
      "a red panda on a mossy log",
      "--estimate",
      "--model",
      "flux-3",
      "--duration",
      "12",
      "--resolution",
      "1080p",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "flux-3",
      type: "video",
      duration_seconds: 12,
      resolution: "1080p",
    });
  });

  it("estimates the FLUX 3 draft tier without leaking reference fields", async () => {
    await runGenerate([
      "generate",
      "video",
      "same shot, cheap pass",
      "--estimate",
      "--model",
      "flux-3",
      "--quality",
      "draft",
      "--duration",
      "5",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "flux-3",
      type: "video",
      duration_seconds: 5,
      quality: "draft",
    });
  });

  it("estimates FLUX 3.1 fast at 4K with its references selecting the reference rate", async () => {
    await runGenerate([
      "generate",
      "video",
      "the woman from image 1 sings audio 1",
      "--estimate",
      "--model",
      "flux-3.1-fast",
      "--ref",
      "https://example.com/woman.png",
      "--ref-audio",
      "https://example.com/line.mp3",
      "--resolution",
      "4K",
      "--duration",
      "8",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "flux-3.1",
      type: "video",
      duration_seconds: 8,
      resolution: "2160p",
      quality: "fast",
      reference_image_count: 2,
    });
  });

  it("estimates FLUX 3.1 auto duration without a reference count", async () => {
    await runGenerate([
      "generate",
      "video",
      "a lighthouse at dusk",
      "--estimate",
      "--model",
      "flux-3.1",
      "--auto-duration",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "flux-3.1",
      type: "video",
      auto_duration: true,
    });
  });

  it("counts a Grok 1.5 first frame without leaking reference fields", async () => {
    await runGenerate([
      "generate",
      "video",
      "animate this frame",
      "--estimate",
      "--model",
      "grok-imagine-video-1.5",
      "--start-image",
      "frame.png",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "grok-imagine-video-1.5",
      type: "video",
      duration_seconds: 6,
      reference_image_count: 1,
    });
  });

  it("estimates Seed Audio through its dedicated audio model", async () => {
    await runGenerate(["generate", "audio", "calm narration", "--estimate"]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "seed-audio-1.5",
      type: "audio",
    });
  });

  it("maps Seed Audio references and generation options exactly", async () => {
    mocks.callTool.mockResolvedValueOnce({
      audioUrl: "https://cdn.example.test/out.wav",
    });

    await runGenerate([
      "generate",
      "audio",
      "The",
      "narrator",
      "uses",
      "reference",
      "audio",
      "1",
      "--ref-audio",
      "https://cdn.example.test/one.wav",
      "--ref-audio",
      "https://cdn.example.test/two.mp3",
      "--format",
      "ogg_opus",
      "--sample-rate",
      "48000",
      "--speed",
      "0.8",
      "--volume",
      "1.2",
      "--pitch",
      "-3",
      "--project",
      "project_1",
      "--session",
      "session_1",
      "--idempotency-key",
      "123e4567-e89b-12d3-a456-426614174000",
    ]);

    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_audio", {
      prompt: "The narrator uses reference audio 1",
      audio_urls: [
        "https://cdn.example.test/one.wav",
        "https://cdn.example.test/two.mp3",
      ],
      output_format: "ogg_opus",
      sample_rate: 48000,
      speed: 0.8,
      volume: 1.2,
      pitch: -3,
      project_id: "project_1",
      session_id: "session_1",
      idempotency_key: "123e4567-e89b-12d3-a456-426614174000",
    });
  });

  it("rejects an invalid Seed Audio idempotency key before calling MCP", async () => {
    await expect(
      runGenerate([
        "generate",
        "audio",
        "calm narration",
        "--idempotency-key",
        "not-a-uuid",
      ]),
    ).rejects.toThrow("--idempotency-key must be a valid UUID");

    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("rejects Seed Audio image and audio references together before calling MCP", async () => {
    await expect(
      runGenerate([
        "generate",
        "audio",
        "Use the references",
        "--ref-audio",
        "https://cdn.example.test/one.wav",
        "--image",
        "https://cdn.example.test/frame.png",
      ]),
    ).rejects.toThrow("--image and --ref-audio cannot be used together");

    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("rejects more than six Seed Audio references before calling MCP", async () => {
    await expect(
      runGenerate([
        "generate",
        "audio",
        "Blend the references",
        ...[1, 2, 3, 4, 5, 6, 7].flatMap((n) => [
          "--ref-audio",
          `https://cdn.example.test/${n}.wav`,
        ]),
      ]),
    ).rejects.toThrow("Seed Audio accepts at most 6 --ref-audio values");

    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("refuses the removed Seed Audio --voice before calling MCP", async () => {
    await expect(
      runGenerate([
        "generate",
        "audio",
        "calm narration",
        "--voice",
        "vivi_mixed_en_zh_ja_es_id",
      ]),
    ).rejects.toThrow("Seed Audio 1.5 has no preset or cloned voice IDs");

    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("defaults Seed Audio to 44.1 kHz, and Ogg Opus to its only rate, 48 kHz", async () => {
    mocks.callTool.mockResolvedValue({
      audioUrl: "https://cdn.example.test/out.mp3",
    });
    await runGenerate(["generate", "audio", "calm narration"]);
    await runGenerate([
      "generate",
      "audio",
      "calm narration",
      "--format",
      "ogg_opus",
    ]);

    expect(
      mocks.callTool.mock.calls.map(([, args]) => args.sample_rate),
    ).toEqual([44100, 48000]);
    await expect(
      runGenerate([
        "generate",
        "audio",
        "calm narration",
        "--format",
        "ogg_opus",
        "--sample-rate",
        "24000",
      ]),
    ).rejects.toThrow("--format ogg_opus is only available at 48000 Hz");
  });
});

describe("retired Seedance real-people flags", () => {
  beforeEach(() => {
    mocks.callTool.mockReset();
    mocks.callTool.mockResolvedValue({ job_id: "job_1", status: "submitted" });
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  });

  it.each(["--allow-real-people", "--no-allow-real-people"])(
    "accepts %s on an estimate and a submission, and sends nothing for it",
    async (flag) => {
      for (const mode of ["--estimate", "--no-wait"]) {
        await runGenerate([
          "generate",
          "video",
          "a portrait",
          "--model",
          "seedance-2",
          flag,
          mode,
        ]);
      }

      expect(mocks.callTool.mock.calls.map(([tool]) => tool)).toEqual([
        "get_model_costs",
        "generate_video",
      ]);
      for (const [, args] of mocks.callTool.mock.calls) {
        expect(args).not.toHaveProperty("allow_real_people");
      }
    },
  );

  it("no longer refuses them on minimax-h3-max", async () => {
    await runGenerate([
      "generate",
      "video",
      "a cyclist",
      "--model",
      "minimax-h3-max",
      "--allow-real-people",
      "--estimate",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "minimax-h3-max",
      type: "video",
    });
  });

  it("keeps them out of help", () => {
    const program = new Command();
    registerGenerateCommands(program);
    const help = program.commands
      .find((command) => command.name() === "generate")!
      .commands.find((command) => command.name() === "video")!
      .helpInformation();

    expect(help).toContain("--start-image");
    expect(help).not.toContain("real-people");
  });
});
