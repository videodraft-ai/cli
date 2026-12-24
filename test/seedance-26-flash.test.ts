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
const MODEL = "seedance-2.6-flash";
const submit = (...args: string[]) =>
  generate("--model", MODEL, ...args, "--no-wait");
const many = (flag: string, count: number) =>
  Array.from({ length: count }, (_, i) => [flag, `https://x.test/${i}`]).flat();
const sent = () =>
  mocks.callTool.mock.calls.find(([tool]) => tool === "generate_video")?.[1];

beforeEach(() => {
  mocks.callTool
    .mockReset()
    .mockResolvedValue({ job_id: "job", status: "submitted" });
  vi.spyOn(process.stdout, "write").mockImplementation(() => true);
});

describe("Seedance 2.6 Flash", () => {
  it.each([
    MODEL,
    "seedance26flash",
    "seedance-2-6-flash",
    "seedance2.6-flash",
  ])("runs %s as seedance-2.6-flash", async (model) => {
    await generate("--model", model, "--no-wait");
    expect(sent()).toMatchObject({ model: MODEL });
  });

  it("sends a 30 s 480p take with its ratio, seed and sound choice", async () => {
    await submit(
      ...["--duration", "30", "--resolution", "480p", "--ar", "9:16"],
      ...["--seed", "7", "--no-audio"],
    );
    expect(sent()).toMatchObject({
      model: MODEL,
      duration_seconds: 30,
      resolution: "480p",
      aspect_ratio: "9:16",
      seed: 7,
      generate_audio: false,
    });
  });

  it("takes an automatic length, for a clip and for a quote", async () => {
    await submit("--auto-duration");
    expect(sent()).toMatchObject({ model: MODEL, auto_duration: true });
    await submit("--auto-duration", "--estimate");
    expect(mocks.callTool).toHaveBeenLastCalledWith(
      "get_model_costs",
      expect.objectContaining({ model_id: MODEL, auto_duration: true }),
    );
  });

  it("takes 10 images, 5 videos and 5 audio clips", async () => {
    await submit(
      ...many("--ref", 10),
      ...many("--ref-video", 5),
      ...many("--ref-audio", 5),
    );
    expect(sent().reference_images).toHaveLength(10);
    expect(sent().reference_videos).toHaveLength(5);
    expect(sent().reference_audio).toHaveLength(5);
  });

  it.each<[string, string[]]>([
    ["4K", ["--resolution", "4k"]],
    ["a draft", ["--draft"]],
    ["a quality tier", ["--quality", "fast"]],
    ["31 seconds", ["--duration", "31"]],
    ["11 images", many("--ref", 11)],
    ["6 videos", many("--ref-video", 6)],
  ])("refuses %s before anything is sent", async (_name, flags) => {
    await expect(submit(...flags)).rejects.toThrow();
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("quotes itself, reference seconds included", async () => {
    await generate(
      ...["--model", MODEL, "--resolution", "480p", "--duration", "10"],
      ...["--ref-video", "https://x.test/a.mp4", "--ref-video-seconds", "6"],
      "--estimate",
    );
    expect(mocks.callTool).toHaveBeenCalledWith(
      "get_model_costs",
      expect.objectContaining({
        model_id: MODEL,
        resolution: "480p",
        duration_seconds: 10,
        reference_video_duration_seconds: 6,
      }),
    );
  });
});
