import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callTool: vi.fn(),
  fetch: vi.fn(),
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
      baseUrl: "https://app.videodraft.ai",
      signIn: "profile",
      out: { json: mocks.json, color: false, isTTY: false },
      flags: { json: mocks.json },
    }),
  };
});

import { AuthError, CliError } from "../src/core/errors.js";
import { buildProgram } from "../src/program.js";

let printed = "";

beforeEach(() => {
  printed = "";
  mocks.json = true;
  mocks.callTool.mockReset();
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    printed += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation(() => true);
  // Outside of every app, and nothing leaves this computer.
  for (const name of ["BRIDGE_URL", "BRIDGE_SECRET", "SESSION_SCOPE"])
    vi.stubEnv(`VIDEODRAFT_${name}`, "");
  for (const name of ["AGENT_URL", "CLI_BIN", "EDITOR_CLI_BIN"])
    vi.stubEnv(`VIDEODRAFT_${name}`, "");
  vi.stubEnv("VIDEODRAFT_APP_DATA", "/nowhere/app");
  vi.stubEnv("VIDEODRAFT_CONFIG_DIR", "/nowhere/config");
  vi.stubEnv("PATH", "/nowhere");
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.fetch.mockReset().mockRejectedValue(new TypeError("no network"));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function run(...args: string[]): Promise<any> {
  await buildProgram().parseAsync(args, { from: "user" });
  return mocks.json ? JSON.parse(printed) : printed;
}

describe("videodraft tools groups, group and show", () => {
  it("lists the groups in under 1 KB, as text and as JSON", async () => {
    const { groups } = await run("tools", "groups");
    expect(groups.map((g: any) => g.id)).toEqual([
      "generate",
      "gpu",
      "agents",
      "drive",
      "library",
      "models",
      "account",
      "web",
    ]);
    expect(Buffer.byteLength(JSON.stringify({ groups }))).toBeLessThan(1024);
    printed = "";
    mocks.json = false;
    expect(Buffer.byteLength(await run("tools", "groups"))).toBeLessThan(1024);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("shows one group", async () => {
    const group = await run("tools", "group", "generate");
    expect(group.sections.map((s: any) => s.title).slice(0, 5)).toEqual([
      "Image",
      "Video",
      "Audio",
      "Avatar",
      "3D",
    ]);
    expect(group.skill).toBe("videodraft skills show generate");
    await expect(run("tools", "group", "nope")).rejects.toMatchObject({
      exitCode: 2,
    });
  });

  it("shows one command with inputs, settings, price and examples", async () => {
    const tool = await run("tools", "show", "generate", "video");
    expect(tool.command).toMatch(/^videodraft generate video /);
    expect(tool.mcp_tool).toBe("generate_video");
    expect(tool.inputs.map((i: any) => i.what_for)).toContain("first frame");
    expect(tool.settings.map((s: any) => s.flags).join(" ")).toContain(
      "--start-image",
    );
    expect(tool.price).toContain("--estimate");
    expect(tool.examples.length).toBeGreaterThan(0);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("says what a command costs, also when its tool only uploads", async () => {
    const show = (...name: string[]) => {
      printed = "";
      return run("tools", "show", ...name);
    };
    for (const name of [
      ["cloud_render_upload_scene"],
      ["create_3d_upload"],
      ["agent", "start"],
      ["render", "session", "start"],
    ]) {
      const tool = await show(...name);
      expect(tool.spends_credits, name.join(" ")).toBe(true);
      expect(tool.price, name.join(" ")).toBeTruthy();
    }
    expect((await show("create_3d_upload")).note).toMatch(
      /starts a paid rigging job/,
    );
    for (const name of [
      ["render", "session", "pause"],
      ["estimate_3d"],
      ["agent", "wait"],
      ["upload"],
    ])
      expect((await show(...name)).spends_credits, name.join(" ")).toBe(false);
    printed = "";
    const { sections } = await run("tools", "group", "gpu");
    const steps = sections[0].tools.filter((tool: any) =>
      /step \d$/.test(tool.title),
    );
    expect(steps.map((tool: any) => tool.spends_credits)).toEqual([true, true]);
  });

  it("knows a tool by its MCP name, and helps with a wrong name", async () => {
    expect((await run("tools", "show", "cloud_render_stop")).destructive).toBe(
      true,
    );
    await expect(run("tools", "show", "make", "movie")).rejects.toMatchObject({
      exitCode: 2,
    });
  });
});

describe("videodraft find", () => {
  it("gives the exact command and runs nothing", async () => {
    const { found } = await run(
      "find",
      "edit",
      "a",
      "video",
      "with",
      "HappyWan",
    );
    expect(found[0].command).toContain("--model happy-wan");
    expect(found[0].command).toContain("--video-task edit");
    expect(found.length).toBeLessThanOrEqual(3);
    expect(mocks.callTool).not.toHaveBeenCalled();
  });

  it("stays short", async () => {
    for (const task of [
      "make this video look like claymation",
      "stop my gpu session",
      "reframe this video to vertical",
    ]) {
      const { found } = await run("find", task);
      expect(found.length).toBeLessThanOrEqual(3);
      expect(printed.length, task).toBeLessThan(3000);
      printed = "";
    }
  });

  it("asks which project is meant, and says what can't run here", async () => {
    const { ask, found } = await run("find", "create", "a", "new", "project");
    expect(ask.question).toContain("Ask the person");
    expect(ask.answers).toHaveLength(3);
    expect(found[0].command).not.toMatch(/delete|archive|regenerate/);
    printed = "";
    const cut = await run("find", "open a .vdproject on my Mac");
    expect(cut.ask).toBeUndefined();
    expect(cut.found[0]).toMatchObject({
      command: "videodraft skills show editor",
      here: expect.stringContaining("no editor on this computer"),
    });
    printed = "";
    const send = await run("find", "steer a running chat");
    expect(send.found[0].here).toContain("Run videodraft login once");
    expect(mocks.callTool).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("refuses a wrong limit", async () => {
    await expect(run("find", "x", "--limit", "0")).rejects.toMatchObject({
      exitCode: 2,
    });
  });
});

describe("videodraft capabilities", () => {
  const works = (result: any) =>
    Object.fromEntries(result.groups.map((g: any) => [g.id, g.works]));

  it("says what a full sign-in can do", async () => {
    mocks.callTool.mockResolvedValue({ email: "a@example.com" });
    const result = await run("capabilities");
    expect(result.access).toBe("full");
    expect(works(result)).toMatchObject({
      generate: true,
      gpu: true,
      drive: true,
    });
    expect(mocks.callTool).toHaveBeenCalledTimes(1);
    expect(mocks.callTool).toHaveBeenCalledWith("whoami");
  });

  it("is `doctor`, too, and keeps the three sign-ins apart", async () => {
    mocks.callTool.mockResolvedValue({ email: "a@example.com" });
    const result = await run("doctor");
    expect(result.sign_ins).toMatchObject({
      media: { works: true, as: "signed in with videodraft login" },
      app: { works: false },
      cloud: { works: false, next: "videodraft login" },
    });
    // Media alone is no sign-in for agents.
    expect(result.signed_in).toBe(true);
    expect(works(result)).toMatchObject({ generate: true, agents: false });
    expect(result.groups.find((g: any) => g.id === "agents").how).toBe(
      "after_sign_in",
    );
    expect(result.here.editor.how).toBe("needs_a_mac");
    expect(result.command.version).toBe(result.version);
    expect(result.machine).toHaveProperty("name");
  });

  it("says when nobody is signed in, without failing", async () => {
    mocks.callTool.mockRejectedValue(new AuthError("Not authenticated"));
    const result = await run("capabilities");
    expect(result.signed_in).toBe(false);
    expect(works(result)).toMatchObject({ generate: false, account: true });
  });

  it("never sends a chat of the app to a login of its own", async () => {
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "ade-chat:c");
    mocks.callTool.mockRejectedValue(new AuthError("Not authenticated"));
    const result = await run("doctor");
    expect(result.sign_ins.media).toMatchObject({
      works: false,
      next: expect.stringContaining("in the app"),
    });
    expect(JSON.stringify(result)).not.toContain("videodraft login");
  });

  it("knows a key that can only use Drive", async () => {
    mocks.callTool.mockRejectedValue(
      new Error("This key can only use VideoDraft Drive and storage tools."),
    );
    expect(works(await run("capabilities"))).toMatchObject({
      drive: true,
      generate: false,
    });
  });

  it("knows an assistant that may only give tasks", async () => {
    mocks.callTool.mockRejectedValue(
      new CliError("Only for agents.", 5, "Tick it.", { reason: "media_off" }),
    );
    const result = await run("capabilities");
    expect(result).toMatchObject({
      access: "agents",
      note: "Only for agents. Tick it.",
    });
    expect(works(result)).toMatchObject({ generate: false, drive: false });
  });

  it("doesn't guess when the server can't be asked", async () => {
    mocks.callTool.mockRejectedValue(new Error("socket hang up"));
    const result = await run("capabilities");
    expect(result.signed_in).toBe(null);
    expect(result.problem).toContain("socket hang up");
    expect(works(result).generate).toBe(null);
  });

  it("says what agents need", async () => {
    mocks.callTool.mockRejectedValue(new AuthError("Not authenticated"));
    vi.stubEnv("VIDEODRAFT_BRIDGE_URL", "");
    vi.stubEnv("VIDEODRAFT_BRIDGE_SECRET", "");
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "");
    vi.stubEnv("VIDEODRAFT_APP_DATA", "/nowhere/app");
    vi.stubEnv("VIDEODRAFT_CONFIG_DIR", "/nowhere/config");
    const agents = (result: any) =>
      result.groups.find((group: any) => group.id === "agents");
    expect(agents(await run("capabilities"))).toMatchObject({
      works: false,
      note: expect.stringContaining("Run videodraft login once:"),
    });
    // Signed in by a version whose login was for media only.
    const config = fs.mkdtempSync(path.join(os.tmpdir(), "vda-"));
    vi.stubEnv("VIDEODRAFT_CONFIG_DIR", config);
    fs.writeFileSync(
      path.join(config, "config.json"),
      JSON.stringify({ active_profile: "default", profiles: { default: {} } }),
    );
    printed = "";
    expect(agents(await run("capabilities"))).toMatchObject({
      works: false,
      note: expect.stringContaining("videodraft login once more"),
    });
    fs.rmSync(config, { recursive: true, force: true });
    // A chat that got no key: the person's own is not for it.
    printed = "";
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "ade-chat:c");
    expect(agents(await run("capabilities"))).toMatchObject({
      works: false,
      note: expect.stringContaining("the app's own tools"),
    });
    printed = "";
    vi.stubEnv("VIDEODRAFT_BRIDGE_URL", "http://127.0.0.1:1");
    vi.stubEnv("VIDEODRAFT_BRIDGE_SECRET", "test");
    expect(agents(await run("capabilities")).works).toBe(true);
    vi.unstubAllEnvs();
  });

  it("finds the editor that the app installed, also outside of its terminals", async () => {
    const app = fs.mkdtempSync(path.join(os.tmpdir(), "vda-"));
    mocks.callTool.mockRejectedValue(new AuthError("Not authenticated"));
    vi.stubEnv("PATH", "/nowhere");
    vi.stubEnv("VIDEODRAFT_EDITOR_CLI_BIN", "");
    vi.stubEnv("VIDEODRAFT_APP_DATA", app);
    expect((await run("capabilities")).here.editor).toMatchObject({
      works: false,
      note: expect.stringContaining("comes with VideoDraft for Mac"),
    });
    printed = "";
    const editor = path.join(app, "bin", "videodraft-editor");
    fs.mkdirSync(path.dirname(editor));
    fs.writeFileSync(editor, "");
    expect((await run("capabilities")).here.editor).toMatchObject({
      works: true,
      note: expect.stringContaining(`"${editor}"`),
    });
    vi.unstubAllEnvs();
  });

  it("knows the sign-in that works without the app", async () => {
    const config = fs.mkdtempSync(path.join(os.tmpdir(), "vdc-"));
    fs.writeFileSync(
      path.join(config, "agent-cloud.json"),
      JSON.stringify({
        version: 1,
        servers: { videodraft: { key: "vda_x" } },
      }),
    );
    mocks.callTool.mockRejectedValue(new AuthError("Not authenticated"));
    for (const name of ["BRIDGE_URL", "BRIDGE_SECRET", "SESSION_SCOPE"])
      vi.stubEnv(`VIDEODRAFT_${name}`, "");
    vi.stubEnv("VIDEODRAFT_AGENT_URL", "");
    vi.stubEnv("VIDEODRAFT_APP_DATA", "/nowhere/app");
    vi.stubEnv("VIDEODRAFT_CONFIG_DIR", config);
    const { here } = await run("capabilities");
    expect(here.agents).toEqual({
      works: true,
      note: "With the cloud sign-in, without the VideoDraft Mac app. Guide: videodraft skills show agents assistants.",
    });
    expect(printed).not.toContain("vda_");
    vi.unstubAllEnvs();
    fs.rmSync(config, { recursive: true });
  });

  it("asks nothing with --offline", async () => {
    const result = await run("capabilities", "--offline");
    expect(result.access).toBe("unknown");
    expect(result.here.editor).toHaveProperty("works");
    expect(mocks.callTool).not.toHaveBeenCalled();
  });
});

describe("videodraft skills list and show", () => {
  it("lists the guides", async () => {
    const { guides } = await run("skills", "list");
    expect(guides[0].name).toBe("start");
    expect(guides.map((g: any) => g.command)).toContain(
      "videodraft skills show cloud-gpus",
    );
  });

  it("shows a guide, a page and a topic", async () => {
    expect((await run("skills", "show", "generate")).section).toBe("generate");
    printed = "";
    expect((await run("skills", "show", "generate", "image")).section).toBe(
      "generate/image",
    );
    printed = "";
    const model = await run("skills", "show", "generate", "happy-wan");
    expect(model.content).toMatch(/^## happy-wan \(HappyWan\)/);
    printed = "";
    await expect(
      run("skills", "show", "generate", "nothing-like-this"),
    ).rejects.toMatchObject({ exitCode: 2 });
  });
});

describe("videodraft models video --category video_edit", () => {
  const video = (id: string, tasks: string[]) => ({
    id,
    name: id,
    category: "generation",
    inputs: { video_tasks: tasks },
  });

  it("also shows the models that edit through generate video", async () => {
    mocks.callTool.mockResolvedValue({
      models: [
        {
          id: "kling-o3-video-ref-edit",
          name: "Kling",
          category: "video_edit",
          inputs: {},
        },
        video("happy-wan", ["generate", "edit", "extend"]),
        video("happy-wan-prime", ["generate", "edit", "extend"]),
        video("muse-video-2", ["generate", "edit", "extend"]),
        video("magi-2", []),
      ],
    });
    const answer = await run("models", "video", "--category", "video_edit");
    const { models } = answer.video;
    expect(models.map((m: any) => m.id)).toEqual([
      "kling-o3-video-ref-edit",
      "happy-wan",
      "happy-wan-prime",
      "muse-video-2",
    ]);
    for (const model of models.slice(1))
      expect(model.edit_command).toMatch(
        new RegExp(
          `^videodraft generate video .*--model ${model.id} .*--video-task edit`,
        ),
      );
    expect(models[0].edit_command).toBeUndefined();
  });
});
