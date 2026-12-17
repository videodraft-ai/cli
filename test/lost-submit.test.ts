/**
 * Paid commands when the answer to the submit is lost. The job may be running
 * and charged, so the command says where to look and never sends it again by
 * itself.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Command } from "commander";
import { VideoDraftClient } from "../src/core/rpc.js";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));

vi.mock("../src/cli/context.js", async () => ({
  ...(await vi.importActual<typeof import("../src/cli/context.js")>(
    "../src/cli/context.js",
  )),
  buildContext: () => ({
    client: new VideoDraftClient({
      baseUrl: "https://example.test",
      tokenProvider: { getAccessToken: async () => "vd_mcp_test" },
      fetchImpl: mocks.fetch as unknown as typeof fetch,
    }),
    out: { json: true, color: false, isTTY: false },
    flags: { json: true },
    baseUrl: "https://example.test",
    intervalMs: 3_000,
    timeoutMs: 600_000,
    adaptive: true,
  }),
}));

import { registerAvatarCommands } from "../src/commands/avatar.js";
import { registerEditCommands } from "../src/commands/edit.js";
import { registerGenerateCommands } from "../src/commands/generate.js";
import { registerKlingVoiceCommands } from "../src/commands/kling-voices.js";
import { registerPipelineCommands } from "../src/commands/pipeline.js";
import { registerToolCommands } from "../src/commands/tools.js";

const UUID = /^[0-9a-f-]{36}$/;
const FIND = "videodraft generations --type video";
const mayBeCharged = (find: string) =>
  `The job may have started and may be charged. Before you run this again, look for it with: ${find}`;
const MAY_BE_CHARGED = mayBeCharged(FIND);

/** Runs a command and returns its error and every submit it sent. */
async function run(args: string[], tool: RegExp) {
  const program = new Command();
  program.exitOverride();
  registerGenerateCommands(program);
  registerEditCommands(program);
  registerAvatarCommands(program);
  registerKlingVoiceCommands(program);
  registerPipelineCommands(program);
  registerToolCommands(program);
  const error: any = await program.parseAsync(args, { from: "user" }).then(
    () => undefined,
    (caught) => caught,
  );
  const submits = mocks.fetch.mock.calls
    .map(([, init]) => JSON.parse(init.body))
    .map((body) => body.params)
    .filter((params) => tool.test(params?.name));
  return { error, submits };
}
const submit = (...args: string[]) =>
  run(
    ["generate", "video", "a lighthouse at dusk", ...args],
    /^generate_video$/,
  );

const fail = (error: unknown) => () => {
  throw error;
};
const toolError = (message: string, data?: unknown) => () =>
  Response.json({
    jsonrpc: "2.0",
    id: 1,
    result: {
      isError: true,
      content: [{ type: "text", text: `Error: ${message}` }],
      ...(data ? { structuredContent: data } : {}),
    },
  });

const catalog = () =>
  Response.json({
    jsonrpc: "2.0",
    id: 1,
    result: {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            tools: [{ name: "finalize_seedance_draft" }],
          }),
        },
      ],
    },
  });

beforeEach(() => {
  mocks.fetch.mockReset();
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("a lost answer", () => {
  it.each<[string, () => Response, string]>([
    [
      "a dropped connection",
      fail(
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("other side closed"), {
            code: "UND_ERR_SOCKET",
          }),
        }),
      ),
      "The connection to VideoDraft was lost: fetch failed",
    ],
    [
      "a request that timed out",
      fail(new DOMException("The operation timed out.", "TimeoutError")),
      "VideoDraft did not answer in time.",
    ],
    [
      "HTTP 504",
      () => new Response("FUNCTION_INVOCATION_TIMEOUT", { status: 504 }),
      "RPC error 504: HTTP 504 from https://example.test/api/mcp",
    ],
    [
      "a page instead of JSON",
      () => new Response("<html>Bad gateway</html>"),
      "RPC error 0: Server returned a non-JSON response (HTTP 200).",
    ],
    [
      "a server that lost the route's answer",
      toolError("Network error calling /api/kling-4.0: fetch failed", {
        submission_unresolved: true,
        check_with: "list_recent_generations",
      }),
      "Network error calling /api/kling-4.0: fetch failed",
    ],
  ])("%s says the job may be running", async (_name, answer, message) => {
    mocks.fetch.mockImplementation(async () => answer());
    for (const model of ["kling-4.5-preview", "kling-4.0", "seedance2"]) {
      mocks.fetch.mockClear();
      const { error, submits } = await submit("--model", model);
      expect(submits).toHaveLength(1);
      expect(error.message).toBe(message);
      expect(error.hint).toBe(MAY_BE_CHARGED);
      expect(error.exitCode).toBe(1);
      expect(error.data).toEqual({
        submission_unresolved: true,
        check_with: FIND,
      });
    }
  });

  it.each([
    ["MAGI-2", ["--model", "magi-2"]],
    ["a Seedance draft", ["--model", "seedance-2.5", "--draft"]],
  ])("%s can be repeated with its key", async (_name, args) => {
    mocks.fetch.mockImplementation(async (_url, init) => {
      // A draft asks the server whether it has drafts first.
      if (JSON.parse(init.body).params.name === "get_tool_catalog")
        return catalog();
      throw new TypeError("fetch failed");
    });
    const { error, submits } = await submit(...args);
    expect(submits).toHaveLength(1);
    const key = submits[0].arguments.idempotency_key;
    expect(key).toMatch(UUID);
    expect(error.hint).toBe(
      `${MAY_BE_CHARGED}. Or run this again with the same inputs and --idempotency-key ${key}, which never starts it twice.`,
    );
    expect(error.data.idempotency_key).toBe(key);

    const again = await submit(...args, "--idempotency-key", key);
    expect(again.submits.at(-1).arguments).toEqual(submits[0].arguments);
  });
});

describe("finalize-draft", () => {
  const FINALIZE = /^finalize_(kling|seedance)_draft$/;
  /** The draft is found, and the answer to the next call is lost. */
  const lose = (model: string) =>
    mocks.fetch.mockImplementation(async (_url, init) => {
      if (JSON.parse(init.body).params.name !== "get_generation")
        throw new TypeError("fetch failed");
      return Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: {
          content: [
            { type: "text", text: JSON.stringify({ generation: { model } }) },
          ],
        },
      });
    });

  it.each(["kling-4.5-preview", "seedance-2.5"])(
    "says that a lost %s final may be running",
    async (model) => {
      lose(model);
      const { error, submits } = await run(["finalize-draft", "d1"], FINALIZE);
      expect(submits).toHaveLength(1);
      const key = submits[0].arguments.idempotency_key;
      expect(error.hint).toBe(
        key
          ? `${MAY_BE_CHARGED}. Or run this again with the same inputs and --idempotency-key ${key}, which never starts it twice.`
          : MAY_BE_CHARGED,
      );
      // A Kling draft has one final, so it takes no key.
      expect(key === undefined).toBe(model.startsWith("kling"));
      expect(error.data).toMatchObject({ submission_unresolved: true });
    },
  );

  it("says nothing about a charge when only the price was asked", async () => {
    lose("seedance-2.5");
    const { error } = await run(
      ["finalize-draft", "d1", "--estimate"],
      FINALIZE,
    );
    expect(error.message).toBe("fetch failed");
    expect(error.hint).toBeUndefined();
  });
});

const IMAGE = "https://cdn.example/portrait.png";
const VIDEO = "https://cdn.example/clip.mp4";
const AUDIO = "https://cdn.example/voice.mp3";
const IMAGES = "videodraft generations --type image";
const SOUNDS = "videodraft generations --type sounds";

/** Every other paid command: the tool it calls, and where its job shows up. */
const PAID_COMMANDS: [tool: string, args: string[], find: string][] = [
  ["generate_image", ["generate", "image", "a lighthouse"], IMAGES],
  ["upscale_image", ["upscale", "image", IMAGE], IMAGES],
  ["generate_shot_images", ["shots", "p1"], IMAGES],
  ["upscale_video", ["upscale", "video", VIDEO], FIND],
  ["interpolate_video", ["interpolate", VIDEO], FIND],
  ["edit_video", ["edit", "video", VIDEO, "make it dusk"], FIND],
  [
    "generate_motion_control_video",
    ["edit", "motion", IMAGE, "--motion-video", VIDEO],
    FIND,
  ],
  [
    "generate_veed_fabric_video",
    ["avatar", "fabric", IMAGE, "--text", "Hello"],
    FIND,
  ],
  [
    "generate_sync_lipsync_video",
    ["avatar", "lipsync", VIDEO, "--audio", AUDIO],
    FIND,
  ],
  [
    "generate_minimax_h3_lipsync_video",
    ["avatar", "h3-lipsync", IMAGE, "--audio", AUDIO],
    FIND,
  ],
  ["generate_voiceover", ["generate", "voiceover", "Hello"], SOUNDS],
  ["generate_sound_effect", ["generate", "sound-effect", "a door"], SOUNDS],
  [
    "generate_dialogue",
    ["generate", "dialogue", "--line", "voice:Hello"],
    SOUNDS,
  ],
  [
    "change_voice",
    ["generate", "voice-changer", AUDIO, "--duration", "10"],
    SOUNDS,
  ],
  [
    "dub_media",
    ["generate", "dub", VIDEO, "--to", "es", "--duration", "10"],
    SOUNDS,
  ],
  [
    "render_avatar_video",
    ["avatar", "render", "a1"],
    "videodraft avatar get a1",
  ],
  [
    "create_kling_voice",
    ["kling-voices", "create", AUDIO, "--name", "Ada", "--confirm-consent"],
    "videodraft kling-voices list",
  ],
  ["produce_project", ["produce", "p1"], "videodraft generations --project p1"],
  ["edit_video", ["call", "edit_video", "--args", "{}"], FIND],
];

describe("every paid command", () => {
  it.each(PAID_COMMANDS)("%s says where to look", async (tool, args, find) => {
    for (const answer of [
      fail(new TypeError("fetch failed")),
      () => new Response("FUNCTION_INVOCATION_TIMEOUT", { status: 504 }),
      toolError("Network error calling the route: fetch failed", {
        submission_unresolved: true,
        check_with: "list_recent_generations",
      }),
    ]) {
      mocks.fetch.mockReset();
      mocks.fetch.mockImplementation(async () => answer());
      const { error, submits } = await run(args, new RegExp(`^${tool}$`));
      expect(submits).toHaveLength(1);
      expect(error.hint).toBe(mayBeCharged(find));
      expect(error.data).toEqual({
        submission_unresolved: true,
        check_with: find,
      });
    }
  });

  it.each(PAID_COMMANDS)("%s passes a refusal on", async (tool, args) => {
    mocks.fetch.mockImplementation(async () => toolError("Not supported")());
    const { error, submits } = await run(args, new RegExp(`^${tool}$`));
    expect(submits).toHaveLength(1);
    expect(error.message).toBe("Not supported");
    expect(error.hint).toBeUndefined();
    expect(error.data).toBeUndefined();
  });

  it("says nothing about a charge for a tool that starts no job", async () => {
    mocks.fetch.mockRejectedValue(new TypeError("fetch failed"));
    for (const args of [
      ["call", "get_credits_balance"],
      ["call", "finalize_kling_draft", "--arg", "estimate_only=true"],
    ]) {
      const { error } = await run(args, /./);
      expect(error.message).toBe("fetch failed");
      expect(error.hint).toBeUndefined();
    }
  });

  it("repeats a sound safely when the server lost its answer", async () => {
    mocks.fetch.mockImplementation(async () =>
      toolError("Network error calling /api/seed-audio: fetch failed", {
        submission_unresolved: true,
        check_with: "list_recent_generations",
      })(),
    );
    const { error, submits } = await run(
      ["generate", "audio", "a door"],
      /^generate_audio$/,
    );
    expect(submits).toHaveLength(1);
    expect(error.hint).toBe(
      `Retry this exact request with --idempotency-key ${submits[0].arguments.idempotency_key}`,
    );
  });

  it("shots names the scene whose job may be running", async () => {
    const failed_scenes = [
      {
        scene_index: 1,
        error: "Network error calling /api/generate-image-job: fetch failed.",
        submission_unresolved: true,
        check_with: "list_recent_generations",
      },
    ];
    const answer = (value: unknown) => ({
      result: { content: [{ type: "text", text: JSON.stringify(value) }] },
    });
    mocks.fetch.mockImplementation(async (_url, init) => {
      const call = JSON.parse(init.body);
      const reply = (one: any) => ({
        jsonrpc: "2.0",
        id: one.id,
        ...answer(
          one.params.name === "generate_shot_images"
            ? { job_ids: ["j1"], failed_scenes }
            : { job_id: "j1", status: "completed", outputUrls: [IMAGE] },
        ),
      });
      return Response.json(Array.isArray(call) ? call.map(reply) : reply(call));
    });
    const { error } = await run(["shots", "p1", "--grid"], /./);
    expect(error).toBeUndefined();
    const printed = vi.mocked(process.stdout.write).mock.calls.flat().join("");
    expect(JSON.parse(printed)).toMatchObject({
      job_ids: ["j1"],
      failed_scenes,
    });
  });

  it("does not create a second project", async () => {
    mocks.fetch.mockRejectedValue(new TypeError("fetch failed"));
    const { error, submits } = await run(
      ["create", "a lighthouse keeper"],
      /^generate_storyboard_from_idea$/,
    );
    expect(submits).toHaveLength(1);
    expect(error.message).toContain("likely still created");
    expect(error.hint).toContain("videodraft projects list");
  });
});

describe("any other error is passed on as it is", () => {
  it.each<[string, () => Response, string]>([
    [
      "a refused request",
      toolError("duration must be a whole number from 3 to 45"),
      "duration must be a whole number from 3 to 45",
    ],
    [
      "a rate limit",
      () => Response.json({ error: { message: "Slow down" } }, { status: 429 }),
      "RPC error 429: Slow down",
    ],
    [
      "a server that was never reached",
      fail(
        new TypeError("fetch failed", {
          cause: Object.assign(new Error("connect ECONNREFUSED"), {
            code: "ECONNREFUSED",
            syscall: "connect",
          }),
        }),
      ),
      "fetch failed",
    ],
  ])("%s", async (_name, answer, message) => {
    mocks.fetch.mockImplementation(async () => answer());
    const { error, submits } = await submit("--model", "kling-4.5-preview");
    expect(submits).toHaveLength(1);
    expect(error.message).toBe(message);
    expect(error.hint).toBeUndefined();
    expect(error.data).toBeUndefined();
  });
});
