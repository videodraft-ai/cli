import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  editorNow,
  onPath,
  signInOfApp,
  signInOfCloud,
  thisCommand,
  whoAsks,
} from "../src/core/connection.js";
import { VERSION } from "../src/version.js";

/** The connection check, against an app and a server of its own. */
const isWindows = process.platform === "win32";

let home: string;
let app: http.Server;
let server: http.Server;
let asked: string[];
/** What each of the two says. */
let fromApp: [number, object];
let fromServer: [number, object] | "hang up";

const file = (...parts: string[]) => path.join(home, ...parts);
function write(name: string, text: string, mode = 0o644): string {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), text, { mode });
  return file(name);
}
const allowTerminal = () =>
  write(
    "config/agent.json",
    JSON.stringify({
      version: 1,
      apps: { [file("app")]: { key: "vdt_app" } },
    }),
  );
const signInToCloud = (at: string) =>
  write(
    "config/agent-cloud.json",
    JSON.stringify({ version: 1, servers: { [at]: { key: "vda_cloud" } } }),
  );
/** An installed copy, like `npm install -g` leaves it. */
function installed(version: string): string {
  const root = `lib/node_modules/videodraft`;
  write(
    `${root}/package.json`,
    JSON.stringify({ name: "videodraft", version }),
  );
  const program = write(`${root}/dist/index.js`, "", 0o755);
  fs.mkdirSync(file("bin"), { recursive: true });
  fs.symlinkSync(program, file("bin", "videodraft"));
  return file("bin");
}

beforeEach(async () => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vdk-")));
  asked = [];
  fromApp = [200, { ok: true, result: {} }];
  fromServer = [200, {}];
  const take = (name: string, say: () => [number, object] | "hang up") =>
    http.createServer(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      asked.push(
        `${name} ${name === "app" ? JSON.parse(body).op : request.url}`,
      );
      const answer = say();
      if (answer === "hang up") return void request.socket.destroy();
      response.statusCode = answer[0];
      response.end(JSON.stringify(answer[1]));
    });
  app = take("app", () => fromApp);
  server = take("server", () => fromServer);
  fs.mkdirSync(file("app"));
  if (!isWindows)
    await new Promise<void>((done) =>
      app.listen(file("app", "terminal.sock"), done),
    );
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  for (const name of ["BRIDGE_URL", "BRIDGE_SECRET", "SESSION_SCOPE"])
    vi.stubEnv(`VIDEODRAFT_${name}`, undefined);
  vi.stubEnv("VIDEODRAFT_APP_DATA", file("app"));
  vi.stubEnv("VIDEODRAFT_CONFIG_DIR", file("config"));
  vi.stubEnv(
    "VIDEODRAFT_AGENT_URL",
    `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  );
});
afterEach(async () => {
  vi.unstubAllEnvs();
  for (const one of [app, server]) {
    one.closeAllConnections();
    if (one.listening) await new Promise((done) => one.close(done));
  }
  fs.rmSync(home, { recursive: true, force: true });
});

describe.skipIf(isWindows)("the copy of this command", () => {
  it("is compared with the one that a shell finds", () => {
    const env = { PATH: `/nowhere:${installed("0.23.0")}` };
    expect(onPath("videodraft", env)).toBe(file("bin", "videodraft"));
    const { version, on_path: other } = thisCommand(env);
    const chat = { ...env, VIDEODRAFT_SESSION_SCOPE: "ade-chat:c" };
    expect(thisCommand(chat).on_path?.note).toContain("$VIDEODRAFT_CLI_BIN");
    expect(thisCommand(chat).on_path?.note).not.toContain("npm install");
    expect(version).toBe(VERSION);
    expect(other).toMatchObject({
      path: file("bin", "videodraft"),
      version: "0.23.0",
    });
    expect(other!.note).toContain(
      `is version 0.23.0, and this one is ${VERSION}`,
    );
  });

  it("is fine when it is the same one, the same version, or the only one", () => {
    const PATH = installed(VERSION);
    expect(thisCommand({ PATH }).on_path).toBeUndefined();
    expect(thisCommand({ PATH: "/nowhere" }).on_path).toBeUndefined();
    fs.rmSync(file("lib", "node_modules", "videodraft", "package.json"));
    write(
      "lib/node_modules/videodraft/package.json",
      JSON.stringify({ name: "videodraft", version: "0.23.0" }),
    );
    expect(
      thisCommand({ PATH }, file("lib/node_modules/videodraft/dist/index.js"))
        .on_path,
    ).toBeUndefined();
  });
});

describe("the sign-ins", () => {
  it.skipIf(isWindows)("through the app says for whom it asks", async () => {
    // The app is here, and nobody has allowed this terminal yet.
    expect(await signInOfApp()).toMatchObject({
      works: false,
      next: "videodraft agent login",
    });
    vi.stubEnv("VIDEODRAFT_APP_DATA", file("no-app-here"));
    expect(await signInOfApp()).toEqual({
      works: false,
      note: "There is no VideoDraft app on this computer.",
    });
    vi.stubEnv("VIDEODRAFT_APP_DATA", file("app"));
    expect(asked).toEqual([]);
    allowTerminal();
    fromApp = [
      200,
      { ok: true, result: { as: { kind: "terminal", name: "iTerm2" } } },
    ];
    expect(await signInOfApp()).toMatchObject({
      works: true,
      as: 'your terminal "iTerm2"',
    });
    expect(asked).toEqual(["app ade_connection"]);
  });

  it.skipIf(isWindows)(
    "knows an older app, and one that is closed",
    async () => {
      allowTerminal();
      fromApp = [
        500,
        { ok: false, error: "unknown sidecar op: ade_connection" },
      ];
      expect(await signInOfApp()).toMatchObject({
        works: true,
        note: expect.stringContaining("from before 0.31"),
      });
      app.closeAllConnections();
      await new Promise((done) => app.close(done));
      const closed = await signInOfApp();
      expect(closed.works).toBe(false);
      expect(closed.note).toMatch(/VideoDraft app/);
    },
  );

  it("of a chat is the chat's, never the person's", async () => {
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "ade-chat:c");
    allowTerminal();
    signInToCloud(process.env.VIDEODRAFT_AGENT_URL!);
    expect((await signInOfApp()).note).toContain("no key for the app");
    expect((await signInOfCloud()).works).toBe(false);
    expect(asked).toEqual([]);
    expect(whoAsks({ kind: "chat", title: "Cut it", permission: "ask" })).toBe(
      'the chat "Cut it", in Ask',
    );
  });

  it("in the cloud has its own rights, and an outage is no denial", async () => {
    expect(await signInOfCloud()).toMatchObject({
      works: false,
      next: "videodraft login",
    });
    signInToCloud(process.env.VIDEODRAFT_AGENT_URL!);
    fromServer = [
      200,
      {
        ...{ id: "a", name: "Karl", may: "delegate", places: ["cloud"] },
        projects: [{ id: "p1", name: "Site" }],
      },
    ];
    const its = await signInOfCloud();
    expect(its).toMatchObject({
      works: true,
      as: 'the assistant "Karl", which starts work and reads results in 1 picked project',
    });
    expect(asked).toEqual(["server /v1/assistant/me"]);
    expect(JSON.stringify(its)).not.toContain("vda_");
    fromServer = "hang up";
    expect((await signInOfCloud()).works).toBe(null);
    fromServer = [401, { error: "It was removed.", code: "signed_out" }];
    expect(await signInOfCloud()).toMatchObject({
      works: false,
      next: "videodraft login",
    });
  });
});

describe.skipIf(isWindows)("the editor", () => {
  /** A command that says this and notes with which words it was called. */
  const command = (says: object | string) =>
    write(
      `editor-${Math.random()}`,
      `#!/bin/sh\necho "$@" >> "${file("called")}"\ncat <<'END'\n${typeof says === "string" ? says : JSON.stringify(says)}\nEND\n`,
      0o755,
    );

  it("is only asked how it is", async () => {
    const running = {
      ok: true,
      result: { status: "running", mode: "headless", editorVersion: "0.31.0" },
    };
    expect(await editorNow(command(running))).toEqual({
      ...{ status: "running", mode: "headless", version: "0.31.0" },
    });
    expect(
      await editorNow(command({ ok: true, result: { status: "stopped" } })),
    ).toEqual({ status: "stopped" });
    expect(fs.readFileSync(file("called"), "utf8")).toBe("status\nstatus\n");
  });

  it("from another build is named, and nothing odd breaks the check", async () => {
    const message = "VideoDraft Editor 0.30.0 is running from another app.";
    expect(
      await editorNow(
        command({
          ok: true,
          result: {
            ...{ status: "running", editorVersion: "0.30.0" },
            ...{ compatible: "false", message },
          },
        }),
      ),
    ).toMatchObject({ compatible: false, note: message, version: "0.30.0" });
    expect((await editorNow(command("hello"))).status).toBe("unknown");
    expect((await editorNow(file("gone"))).status).toBe("unknown");
  });
});
