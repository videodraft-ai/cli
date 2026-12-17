import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";

const mocks = vi.hoisted(() => ({
  callTool: vi.fn(),
  uploadFile: vi.fn(),
  json: true,
}));

vi.mock("../src/cli/context.js", async () => {
  const actual = await vi.importActual<typeof import("../src/cli/context.js")>(
    "../src/cli/context.js",
  );
  return {
    ...actual,
    buildContext: () => ({
      client: { callTool: mocks.callTool },
      out: { json: mocks.json, color: false, isTTY: false },
      flags: { json: mocks.json },
      baseUrl: "https://example.test",
      intervalMs: 3_000,
      timeoutMs: 600_000,
      adaptive: true,
    }),
  };
});

vi.mock("../src/core/upload.js", () => ({
  uploadFile: mocks.uploadFile,
}));

import {
  loadMusicPlan,
  musicPlanSeconds,
  parseMusicSections,
  registerGenerateCommands,
} from "../src/commands/generate.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SONG = "1f0a7a52-6f0e-4d57-9d0e-0a8f0c1b2d3e";

function tempFile(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vd-clip-"));
  const file = path.join(dir, name);
  fs.writeFileSync(file, "fake audio");
  return file;
}

async function runGenerate(args: string[]): Promise<void> {
  const program = new Command();
  program.option("--json");
  program.exitOverride();
  registerGenerateCommands(program);
  await program.parseAsync(args, { from: "user" });
}

describe("parseMusicSections", () => {
  it("turns seconds, styles and text into plan chunks", () => {
    expect(
      parseMusicSections([
        "20|synthwave, female vocals|[Verse 1]\\nNeon rain | on the street",
        "8||[Outro] {fade out}",
      ]),
    ).toEqual([
      {
        text: "[Verse 1]\nNeon rain | on the street",
        duration_ms: 20_000,
        positive_styles: ["synthwave", "female vocals"],
      },
      {
        text: "[Outro] {fade out}",
        duration_ms: 8_000,
        positive_styles: [],
      },
    ]);
  });

  it("fills an empty length and empty text with defaults", () => {
    expect(parseMusicSections(["|lofi|", " 12 | | "])).toEqual([
      {
        text: "{instrumental}",
        duration_ms: 20_000,
        positive_styles: ["lofi"],
      },
      { text: "{instrumental}", duration_ms: 12_000, positive_styles: [] },
    ]);
  });

  it.each(["20|synthwave", "2|pop|[Intro]", "abc|pop|[Intro]", "130||x"])(
    "rejects %s",
    (spec) => {
      expect(() => parseMusicSections([spec])).toThrow(/--section/);
    },
  );
});

describe("loadMusicPlan", () => {
  it("accepts inline JSON, a bare chunk list, and a file", () => {
    const chunk = { text: "[Intro]", duration_ms: 5000, positive_styles: [] };
    expect(loadMusicPlan(JSON.stringify({ chunks: [chunk] })).plan).toEqual({
      chunks: [chunk],
    });
    expect(loadMusicPlan(JSON.stringify([chunk])).plan).toEqual({
      chunks: [chunk],
    });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vd-plan-"));
    const file = path.join(dir, "plan.json");
    fs.writeFileSync(file, JSON.stringify({ chunks: [chunk] }));
    const loaded = loadMusicPlan(file);
    expect(loaded.plan.chunks).toEqual([chunk]);
    expect(loaded.baseDir).toBe(dir);
  });

  it.each(["{not json", '{"chunks": []}', "missing-plan.json"])(
    "rejects %s",
    (value) => {
      expect(() => loadMusicPlan(value)).toThrow(/--plan/);
    },
  );
});

describe("musicPlanSeconds", () => {
  it("counts a chunk without a length as 20 seconds, like the server", () => {
    expect(
      musicPlanSeconds([
        { text: "[Intro]", positive_styles: [] },
        { text: "[Verse]", duration_ms: 12_500, positive_styles: [] },
        { duration_ms: null } as never,
      ]),
    ).toBe(52.5);
  });

  it.each<[unknown[], RegExp]>([
    [[{ duration_ms: 2_999 }], /duration_ms/],
    [[{ duration_ms: 120_001 }], /duration_ms/],
    [[{ duration_ms: 1_500.5 }], /duration_ms/],
    [[{ duration_ms: "20000" }], /duration_ms/],
    [Array.from({ length: 3 }, () => ({ duration_ms: 110_000 })), /330s/],
    [Array.from({ length: 31 }, () => ({ duration_ms: 3_000 })), /1 to 30/],
    [[], /1 to 30/],
  ])("rejects a plan the server would refuse (%#)", (chunks, message) => {
    expect(() => musicPlanSeconds(chunks as never)).toThrow(message);
  });
});

describe("generate music", () => {
  beforeEach(() => {
    mocks.json = true;
    mocks.callTool.mockReset();
    mocks.callTool.mockResolvedValue({
      success: true,
      audioUrl: "https://cdn.test/song.mp3",
    });
    mocks.uploadFile.mockReset();
    mocks.uploadFile.mockImplementation(async (_client, file: string) => ({
      url: `https://cdn.test/uploads/${path.basename(file)}`,
    }));
    vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  });

  it("sends an ElevenLabs prompt with a retry-safe idempotency key", async () => {
    await runGenerate([
      "generate",
      "music",
      "an",
      "upbeat",
      "pop",
      "song",
      "--model",
      "elevenlabs-music",
      "--length",
      "45",
      "--instrumental",
      "--format",
      "mp3_44100_192",
    ]);

    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      prompt: "an upbeat pop song",
      model: "elevenlabs-music",
      length_seconds: 45,
      force_instrumental: true,
      output_format: "mp3_44100_192",
      idempotency_key: expect.stringMatching(UUID),
    });
  });

  it("builds a v2.5 composition plan from sections with a style reference", async () => {
    await runGenerate([
      "generate",
      "music",
      "--model",
      "elevenlabs-music-v2.5",
      "--section",
      "15|synthwave,120 bpm|[Intro] {synth swell}",
      "--section",
      "20|female vocals|[Verse 1]\\nNeon rain",
      "--ref-audio",
      "https://cdn.test/reference.mp3",
      "--ref-start",
      "1000",
      "--ref-end",
      "21000",
      "--ref-strength",
      "high",
      "--seed",
      "42",
    ]);

    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      model: "elevenlabs-music-v2.5",
      composition_plan: {
        chunks: [
          {
            text: "[Intro] {synth swell}",
            duration_ms: 15_000,
            positive_styles: ["synthwave", "120 bpm"],
            audio_reference: {
              audio_url: "https://cdn.test/reference.mp3",
              start_ms: 1000,
              end_ms: 21_000,
              strength: "high",
            },
          },
          {
            text: "[Verse 1]\nNeon rain",
            duration_ms: 20_000,
            positive_styles: ["female vocals"],
          },
        ],
      },
      seed: 42,
      idempotency_key: expect.stringMatching(UUID),
    });
  });

  it("uploads local reference audio named in a plan file", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vd-music-"));
    fs.writeFileSync(path.join(dir, "ref.mp3"), "fake audio");
    const planFile = path.join(dir, "plan.json");
    fs.writeFileSync(
      planFile,
      JSON.stringify({
        chunks: [
          {
            text: "[Chorus]\nHold on",
            duration_ms: 30_000,
            positive_styles: ["anthemic rock"],
            audio_reference: { audio_url: "ref.mp3", strength: "low" },
          },
        ],
      }),
    );

    await runGenerate([
      "generate",
      "music",
      "--model",
      "elevenlabs-music-v2.5",
      "--plan",
      planFile,
    ]);

    expect(mocks.uploadFile).toHaveBeenCalledOnce();
    expect(mocks.uploadFile.mock.calls[0]?.[1]).toBe(path.join(dir, "ref.mp3"));
    const args = mocks.callTool.mock.calls[0]?.[1];
    expect(args.composition_plan.chunks[0].audio_reference).toEqual({
      audio_url: "https://cdn.test/uploads/ref.mp3",
      strength: "low",
    });
    expect(args).not.toHaveProperty("prompt");
  });

  it("resolves --ref-audio from the working directory, not the plan's", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "vd-music-cwd-"));
    fs.mkdirSync(path.join(root, "plans"));
    fs.writeFileSync(path.join(root, "clip.mp3"), "fake audio");
    const planFile = path.join(root, "plans", "song.json");
    fs.writeFileSync(
      planFile,
      JSON.stringify({ chunks: [{ text: "[Intro]", positive_styles: [] }] }),
    );
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(root);
    try {
      await runGenerate([
        "generate",
        "music",
        "--plan",
        planFile,
        "--ref-audio",
        "./clip.mp3",
        "--ref-strength",
        "high",
      ]);
    } finally {
      cwd.mockRestore();
    }

    expect(mocks.uploadFile).toHaveBeenCalledOnce();
    expect(mocks.uploadFile.mock.calls[0]?.[1]).toBe(
      path.join(root, "clip.mp3"),
    );
    const args = mocks.callTool.mock.calls[0]?.[1];
    expect(args.composition_plan.chunks[0].audio_reference).toEqual({
      audio_url: "https://cdn.test/uploads/clip.mp3",
      strength: "high",
    });
  });

  it("counts plan chunks without a length as 20 seconds in an estimate", async () => {
    mocks.callTool.mockResolvedValue({ cost: 120 });
    await runGenerate([
      "generate",
      "music",
      "--plan",
      JSON.stringify({
        chunks: [
          { text: "[Intro]" },
          { text: "[Verse]" },
          { text: "[Chorus]" },
          { text: "[Outro]" },
        ],
      }),
      "--estimate",
    ]);

    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "elevenlabs-music-v2.5",
      type: "audio",
      duration_seconds: 80,
    });
  });

  it("refuses to estimate a plan the server would reject", async () => {
    await expect(
      runGenerate([
        "generate",
        "music",
        "--plan",
        JSON.stringify([{ text: "[Intro]", duration_ms: 1_000 }]),
        "--estimate",
      ]),
    ).rejects.toThrow(/duration_ms/);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("estimates a plan from the sum of its sections", async () => {
    mocks.callTool.mockResolvedValue({ cost: 60 });
    await runGenerate([
      "generate",
      "music",
      "--model",
      "elevenlabs-music-v2.5",
      "--section",
      "40|pop|[Verse]",
      "--section",
      "35|pop|[Chorus]",
      "--estimate",
    ]);

    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
      model_id: "elevenlabs-music-v2.5",
      type: "audio",
      duration_seconds: 75,
    });
  });

  it("uses v2.5 for a song plan when --model is left out", async () => {
    await runGenerate(["generate", "music", "--section", "15|pop|[Hook]"]);

    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      model: "elevenlabs-music-v2.5",
      composition_plan: {
        chunks: [
          { text: "[Hook]", duration_ms: 15_000, positive_styles: ["pop"] },
        ],
      },
      idempotency_key: expect.stringMatching(UUID),
    });
  });

  it("sends --length and --instrumental with a new Lyria song", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    mocks.json = false;
    try {
      await runGenerate([
        "generate",
        "music",
        "calm",
        "piano",
        "--length",
        "45",
        "--instrumental",
      ]);
      // The server adds both to the prompt. No --model: its default applies.
      expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
        prompt: "calm piano",
        length_seconds: 45,
        force_instrumental: true,
      });
      const printed = stderr.mock.calls.map(([text]) => String(text)).join("");
      expect(printed).not.toContain("--length");
    } finally {
      mocks.json = true;
      stderr.mockRestore();
    }
  });

  it("leaves --length and --instrumental out of an edit, and says so", async () => {
    const stderr = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    mocks.json = false;
    try {
      await runGenerate([
        "generate",
        "music",
        "Add strings",
        "--edit",
        SONG,
        "--length",
        "90",
        "--instrumental",
      ]);
      const [, args] = mocks.callTool.mock.calls[0]!;
      expect(args).toMatchObject({
        prompt: "Add strings",
        edit_generation_id: SONG,
      });
      expect(args).not.toHaveProperty("length_seconds");
      expect(args).not.toHaveProperty("force_instrumental");
      const printed = stderr.mock.calls.map(([text]) => String(text)).join("");
      expect(printed).toContain("For an edit, say it in the prompt.");
    } finally {
      mocks.json = true;
      stderr.mockRestore();
    }
  });

  it("sends Lyria 3.5 and project attachment through generate_music", async () => {
    await runGenerate([
      "generate",
      "music",
      "A two-minute song with Hindi vocals",
      "--model",
      "lyria-3.5",
      "--attach",
      "project-35",
      "--ref",
      "https://example.com/image.png",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      prompt: "A two-minute song with Hindi vocals",
      model: "lyria-3.5",
      attach_to_project_id: "project-35",
      image_urls: ["https://example.com/image.png"],
    });
  });

  it("accepts image-only Lyria 3.5 requests", async () => {
    await runGenerate([
      "generate",
      "music",
      "--model",
      "lyria-3.5",
      "--ref",
      "https://example.com/ref.png",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      model: "lyria-3.5",
      image_urls: ["https://example.com/ref.png"],
    });
  });

  it("rejects excessive Lyria references before uploading or calling MCP", async () => {
    const refs = Array.from({ length: 11 }, () => [
      "--ref",
      "photo.png",
    ]).flat();
    await expect(
      runGenerate([
        "generate",
        "music",
        "song",
        "--model",
        "lyria-3.5",
        ...refs,
      ]),
    ).rejects.toThrow(/at most 10/);
    expect(mocks.uploadFile).not.toHaveBeenCalled();
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("sends no model when --model is omitted, so the server default applies", async () => {
    await runGenerate(["generate", "music", "calm", "piano"]);

    // Naming lyria-4 here would be rejected by a backend that predates it, and
    // would take the request off a personal Fal key, which runs Lyria 3.5.
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      prompt: "calm piano",
    });
  });

  const CURRENT = ["lyria-4", "lyria-3.5", "lyria-3-clip-preview"];
  const IMAGE = ["--ref", "https://example.com/ref.png"];
  it.each<[string[], string[], string[], string]>([
    [CURRENT, [], [], "lyria-4"],
    [CURRENT, ["elevenlabs"], [], "lyria-4"],
    [CURRENT, ["fal"], [], "lyria-3.5"],
    [CURRENT, [], IMAGE, "lyria-3.5"],
    // Servers from before Lyria 4, then before Lyria 3.5.
    [["lyria-3-clip-preview", "lyria-3.5"], [], [], "lyria-3.5"],
    [
      ["lyria-3-clip-preview", "lyria-3-pro-preview"],
      [],
      [],
      "lyria-3-clip-preview",
    ],
  ])(
    "prices a no-model estimate at the default the server will run (%j, keys %j, %j)",
    async (catalogIds, providers, extra, expected) => {
      mocks.callTool.mockImplementation(async (name: string) =>
        name === "list_available_audio_models"
          ? {
              models: catalogIds.map((id) => ({ id })),
              ...(providers.length
                ? { byok: { providers, active: true } }
                : {}),
            }
          : { credits: 1 },
      );
      await runGenerate([
        "generate",
        "music",
        "calm piano",
        ...extra,
        "--estimate",
      ]);
      expect(mocks.callTool).toHaveBeenCalledWith(
        "get_model_costs",
        expect.objectContaining({ model_id: expected, type: "audio" }),
      );
      expect(mocks.callTool).not.toHaveBeenCalledWith(
        "generate_music",
        expect.anything(),
      );
    },
  );

  it.each<[string[], string]>([
    [[], "lyria-4"],
    [IMAGE, "lyria-3.5"],
  ])(
    "prices the current default when the catalog is unavailable (%j)",
    async (extra, expected) => {
      mocks.callTool.mockImplementation(async (name: string) => {
        if (name === "list_available_audio_models") throw new Error("offline");
        return { credits: 1 };
      });
      await runGenerate(["generate", "music", "calm", ...extra, "--estimate"]);
      expect(mocks.callTool).toHaveBeenLastCalledWith("get_model_costs", {
        model_id: expected,
        type: "audio",
      });
    },
  );

  it.each([
    ["--edit", SONG],
    ["--ref-audio", "https://example.com/beat.mp3"],
    ["--model", "lyria-4"],
  ])(
    "prices %s %s on Lyria 4 without asking for the catalog",
    async (...flag) => {
      await runGenerate(["generate", "music", "calm", ...flag, "--estimate"]);
      expect(mocks.callTool).toHaveBeenCalledOnce();
      expect(mocks.callTool).toHaveBeenCalledWith("get_model_costs", {
        model_id: "lyria-4",
        type: "audio",
      });
    },
  );

  it("edits a Lyria 4 song, naming the model so an older server refuses", async () => {
    await runGenerate([
      "generate",
      "music",
      "Make",
      "the",
      "chorus",
      "louder",
      "--edit",
      SONG,
      "--format",
      "WAV",
    ]);
    expect(mocks.callTool).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      prompt: "Make the chorus louder",
      model: "lyria-4",
      edit_generation_id: SONG,
      output_format: "wav",
      idempotency_key: expect.stringMatching(UUID),
    });
  });

  it("shows how to change a finished song that can still be edited", async () => {
    mocks.json = false;
    const stderr = vi.mocked(process.stderr.write);
    const shown = () =>
      stderr.mock.calls.map((call) => String(call[0])).join("");
    mocks.callTool.mockResolvedValue({
      audioUrl: "https://cdn.test/song.mp3",
      generationId: SONG,
      editable: true,
    });
    await runGenerate(["generate", "music", "calm piano"]);
    expect(shown()).toContain(`--edit ${SONG}`);

    stderr.mockClear();
    mocks.callTool.mockResolvedValue({
      audioUrl: "https://cdn.test/song.mp3",
      generationId: SONG,
      editable: false,
    });
    await runGenerate(["generate", "music", "calm piano"]);
    expect(shown()).not.toContain("--edit");
  });

  it("sends --ref-audio without a plan as Lyria 4's reference clip", async () => {
    await runGenerate([
      "generate",
      "music",
      "A full song on this beat",
      "--ref-audio",
      "https://example.com/beat",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      prompt: "A full song on this beat",
      model: "lyria-4",
      reference_audio_url: "https://example.com/beat",
      idempotency_key: expect.stringMatching(UUID),
    });
  });

  it("uploads a local Lyria 4 reference clip", async () => {
    const clip = tempFile("beat.WAV");
    await runGenerate(["generate", "music", "A song", "--ref-audio", clip]);
    expect(mocks.uploadFile).toHaveBeenCalledOnce();
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      prompt: "A song",
      model: "lyria-4",
      reference_audio_url: "https://cdn.test/uploads/beat.WAV",
      idempotency_key: expect.stringMatching(UUID),
    });
  });

  it("refuses an unusable local reference clip before uploading it", async () => {
    const tooBig = tempFile("long.wav");
    fs.truncateSync(tooBig, 70 * 1024 * 1024 + 1);
    for (const [clip, message] of [
      ["missing.mp3", /does not exist/],
      [tempFile("beat.m4a"), /MP3 or WAV/],
      [tooBig, /up to 70 MB/],
    ] as const) {
      await expect(
        runGenerate(["generate", "music", "A song", "--ref-audio", clip]),
      ).rejects.toThrow(message);
    }
    expect(mocks.uploadFile).not.toHaveBeenCalled();
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("passes --format and --idempotency-key with no model", async () => {
    await runGenerate([
      "generate",
      "music",
      "calm piano",
      "--format",
      "wav",
      "--idempotency-key",
      SONG,
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      prompt: "calm piano",
      output_format: "wav",
      idempotency_key: SONG,
    });
  });

  it("says how to find a song whose reply the server lost", async () => {
    const { ToolError } = await import("../src/core/errors.js");
    mocks.callTool.mockRejectedValue(
      new ToolError("generate_music", "Network error.", {
        job_id: SONG,
        idempotency_key: SONG,
      }),
    );
    await expect(
      runGenerate(["generate", "music", "calm piano"]),
    ).rejects.toMatchObject({
      hint: `The track may still finish. Check it with: videodraft status ${SONG}. Or run this again with the same inputs and --idempotency-key ${SONG}, so you don't pay twice.`,
      data: { job_id: SONG, idempotency_key: SONG },
    });
    // Sent without a key, so a second request could charge for a second song.
    expect(mocks.callTool).toHaveBeenCalledOnce();
  });

  it("says where to look when the connection drops and no key was sent", async () => {
    mocks.callTool.mockRejectedValue(new TypeError("fetch failed"));
    await expect(
      runGenerate(["generate", "music", "calm piano"]),
    ).rejects.toMatchObject({
      hint: expect.stringContaining("videodraft generations --type sounds"),
    });
    expect(mocks.callTool).toHaveBeenCalledOnce();
  });

  it.each([
    [[], "videodraft generations --type sounds"],
    [["--model", "lyria-4"], "videodraft status "],
  ])("says how to find a track that takes too long %j", async (flags, way) => {
    vi.useFakeTimers();
    try {
      mocks.callTool.mockImplementation(async () => {
        throw new DOMException(
          "The operation was aborted due to timeout",
          "TimeoutError",
        );
      });
      const done = runGenerate(["generate", "music", "calm piano", ...flags]);
      const checked = expect(done).rejects.toMatchObject({
        message: "The track did not arrive in time.",
        exitCode: 1,
        hint: expect.stringContaining(way),
      });
      await vi.runAllTimersAsync();
      await checked;
    } finally {
      vi.useRealTimers();
    }
  });

  it("repeats a request for a local clip with the same key", async () => {
    // Every run uploads the clip again, so only the key and the clip's own
    // bytes tell the server that this is the same request.
    const clip = tempFile("riff.wav");
    mocks.uploadFile
      .mockResolvedValueOnce({ url: "https://cdn.test/first.wav" })
      .mockResolvedValueOnce({ url: "https://cdn.test/second.wav" });
    const request = ["generate", "music", "calm piano", "--ref-audio", clip];
    for (let run = 0; run < 2; run += 1)
      await runGenerate([...request, "--idempotency-key", SONG]);
    expect(mocks.uploadFile.mock.calls.map(([, file]) => file)).toEqual([
      clip,
      clip,
    ]);
    const [first, second] = mocks.callTool.mock.calls.map(([, args]) => args);
    expect(first).toMatchObject({
      prompt: "calm piano",
      reference_audio_url: "https://cdn.test/first.wav",
      idempotency_key: SONG,
    });
    expect(second).toEqual({
      ...first,
      reference_audio_url: "https://cdn.test/second.wav",
    });
  });

  it("asks again for a Lyria 4 song with the same key", async () => {
    vi.useFakeTimers();
    try {
      mocks.callTool
        .mockRejectedValueOnce(new TypeError("fetch failed"))
        .mockResolvedValue({ audioUrl: "https://cdn.test/song.mp3" });
      const done = runGenerate([
        "generate",
        "music",
        "calm piano",
        "--model",
        "lyria-4",
      ]);
      await vi.runAllTimersAsync();
      await done;
    } finally {
      vi.useRealTimers();
    }
    const keys = mocks.callTool.mock.calls.map(
      ([, args]) => args.idempotency_key,
    );
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(UUID);
    expect(keys[1]).toBe(keys[0]);
  });

  it("adds no retry advice to a plain refusal", async () => {
    const { ToolError } = await import("../src/core/errors.js");
    const refusal = new ToolError("generate_music", "Invalid music model.");
    mocks.callTool.mockRejectedValue(refusal);
    await expect(
      runGenerate(["generate", "music", "song", "--idempotency-key", SONG]),
    ).rejects.toBe(refusal);
    expect(refusal.hint).toBeUndefined();
    expect(mocks.callTool).toHaveBeenCalledOnce();
  });

  it("preserves an explicit Lyria Clip choice", async () => {
    await runGenerate([
      "generate",
      "music",
      "calm piano",
      "--model",
      "lyria-3-clip-preview",
    ]);
    expect(mocks.callTool).toHaveBeenCalledWith("generate_music", {
      prompt: "calm piano",
      model: "lyria-3-clip-preview",
    });
  });

  it.each([
    [["calm", "--format", "mp3_44100_128"], /only work with ElevenLabs Music/],
    [
      ["--model", "elevenlabs-music-v1", "--section", "10|pop|[Intro]"],
      /need elevenlabs-music-v2.5/,
    ],
    [
      [
        "song",
        "--model",
        "elevenlabs-music-v2.5",
        "--section",
        "10|pop|[Intro]",
      ],
      /replaces the prompt/,
    ],
    [
      ["song", "--model", "elevenlabs-music-v2.5", "--seed", "3"],
      /need a composition plan/,
    ],
    [["--model", "elevenlabs-music-v2.5"], /A prompt is required/],
    [
      ["song", "--model", "elevenlabs-music-v2.5", "--length", "900"],
      /--length/,
    ],
    [["song", "--model", "suno"], /Unknown music model/],
    [["--model", "lyria-4"], /Describe the music to make/],
    [["--edit", SONG], /Describe the change to make/],
    [["louder", "--edit", "song-1"], /generation ID of a finished Lyria 4/],
    [["louder", "--edit", SONG, "--model", "lyria-3.5"], /can't edit songs/],
    [
      ["louder", "--edit", SONG, "--model", "elevenlabs-music-v2.5"],
      /Only songs made with Lyria 4/,
    ],
    [["--edit", SONG, "--section", "10|pop|[Intro]"], /Only songs made with/],
    [
      ["louder", "--edit", SONG, "--ref-audio", "https://example.com/a.mp3"],
      /can't also take a reference clip\. Leave out the clip/,
    ],
    [
      ["song", "--model", "lyria-4", ...IMAGE],
      /^Lyria 4 doesn't take reference images\. Use Lyria 3\.5, or leave out the images\.$/,
    ],
    [
      ["song", "--ref-audio", "https://example.com/a.mp3", ...IMAGE],
      /^Only Lyria 4 supports reference clips, and it doesn't take reference images\. Leave out the clip, or leave out the images\.$/,
    ],
    [
      [
        "song",
        "--model",
        "lyria-3.5",
        "--ref-audio",
        "https://example.com/a.mp3",
      ],
      /doesn't take a reference clip\. Use Lyria 4/,
    ],
    [
      [
        "song",
        "--ref-audio",
        "https://example.com/a.mp3",
        "--ref-strength",
        "high",
      ],
      /need --ref-audio and a composition plan/,
    ],
    [["song", "--model", "lyria-3.5", "--format", "wav"], /returns MP3 only/],
    [
      ["song", "--format", "wav", ...IMAGE],
      /^Only Lyria 4 supports WAV, and it doesn't take reference images\. Choose MP3, or leave out the images\.$/,
    ],
    [["--format", "wav"], /Describe the music to make/],
    [["song", "--idempotency-key", "retry-1"], /must be a valid UUID/],
  ])("rejects %j", async (extra, message) => {
    await expect(
      runGenerate(["generate", "music", ...(extra as string[])]),
    ).rejects.toThrow(message as RegExp);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("accepts every way out of a refusal it suggests", async () => {
    interface Song {
      model?: string;
      edit: boolean;
      clip: boolean;
      wav: boolean;
      images: boolean;
    }
    const steps: Array<[RegExp, Partial<Song>]> = [
      [/use Lyria 3\.5/i, { model: "lyria-3.5" }],
      [
        /use Lyria 4( for WAV|, which edits the songs it made)?/i,
        { model: "lyria-4" },
      ],
      [/leave out the clip/i, { clip: false }],
      [/leave out the images/i, { images: false }],
      [/choose MP3/i, { wav: false }],
    ];
    const refusalOf = (song: Song): Promise<string | null> =>
      runGenerate([
        "generate",
        "music",
        "calm piano",
        ...(song.model ? ["--model", song.model] : []),
        ...(song.edit ? ["--edit", SONG] : []),
        ...(song.clip ? ["--ref-audio", "https://example.com/a.mp3"] : []),
        ...(song.wav ? ["--format", "wav"] : []),
        ...(song.images ? IMAGE : []),
      ]).then(
        () => null,
        (error: Error) => error.message,
      );
    /** The changed requests a refusal suggests, one per "or". */
    const waysOut = (song: Song, message: string): Song[] =>
      message
        .slice(message.indexOf(". ") + 2)
        .split(", or ")
        .map((way) => {
          let rest = way;
          let next = song;
          for (const [step, change] of steps) {
            if (!step.test(rest)) continue;
            rest = rest.replace(step, "");
            next = { ...next, ...change };
          }
          expect(next, `nothing to follow in: ${message}`).not.toBe(song);
          expect(rest, `unknown advice in: ${message}`).toMatch(
            /^( and |, )*\.?$/,
          );
          return next;
        });

    const onOff = [false, true];
    for (const model of [
      undefined,
      "lyria-4",
      "lyria-3.5",
      "lyria-3-clip-preview",
      "lyria-3-pro-preview",
    ])
      for (const edit of onOff)
        for (const clip of onOff)
          for (const wav of onOff)
            for (const images of onOff) {
              const song = { model, edit, clip, wav, images };
              const message = await refusalOf(song);
              // Edits, clips and WAV need Lyria 4, and images an older one.
              const needsLyria4 = edit || clip || wav;
              const olderLyria = model !== undefined && model !== "lyria-4";
              expect(message === null, JSON.stringify(song)).toBe(
                !(edit && clip) &&
                  !(needsLyria4 && (images || olderLyria)) &&
                  !(images && model === "lyria-4"),
              );
              if (!message) continue;
              for (const next of waysOut(song, message)) {
                const second = await refusalOf(next);
                // An edit with a clip hears about the clip first.
                if (second && edit && clip)
                  for (const last of waysOut(next, second))
                    expect(await refusalOf(last), second).toBeNull();
                else expect(second, message).toBeNull();
              }
            }
  });
});
