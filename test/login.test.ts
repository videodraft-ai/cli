import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasBrowser, registerAuthCommands } from "../src/commands/auth.js";
import { CliError } from "../src/core/errors.js";

/** `videodraft login`: one yes of the person, and this computer may use media and agents. */
const browser = vi.hoisted(() => ({
  opened: [] as URL[],
  visit: async (_: URL) => {},
}));
vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: (_: string, [url]: string[]) => {
    const opened = new URL(url!);
    browser.opened.push(opened);
    void browser.visit(opened);
    return { on: () => {}, unref: () => {} };
  },
}));
vi.mock("../src/core/sleep.js", () => ({
  sleep: async (ms: number) => {
    vi.setSystemTime(Date.now() + ms);
  },
}));

const KEY = "vda_the-new-key";
const OLD = "vda_the-old-key";
const ABOUT = {
  ...{ id: "a", name: "Terminal on desk", may: "delegate", projects: "all" },
  ...{ places: ["cloud"], media: true },
};
type Answer = [status: number, body: unknown];
const NO_ANSWER: Answer = [503, { code: "unavailable", error: "Not now." }];

let home: string;
let address: string;
let server: http.Server;
let asked: Array<{ path: string; key: string | undefined; body: any }>;
/** By the last word of the path, one after the other. The last one stays. */
let answers: Record<string, Answer[]>;
/** Whose the keys are for media. All others are of Maya. */
let people: Record<string, string | number>;
let stdout: string[];
let stderr: string[];

const file = (name: string) => path.join(home, name);
const read = (name: string) =>
  fs.existsSync(file(name))
    ? JSON.parse(fs.readFileSync(file(name), "utf8"))
    : undefined;
const profiles = () => read("config.json")?.profiles ?? {};
const cloud = () => read("agent-cloud.json")?.servers[address];
const saveCloud = (what: unknown) =>
  fs.writeFileSync(
    file("agent-cloud.json"),
    JSON.stringify({ version: 1, servers: { [address]: what } }),
  );
const saveProfile = (name = "default") =>
  fs.writeFileSync(
    file("config.json"),
    JSON.stringify({
      ...{ version: 1, active_profile: name },
      profiles: {
        [name]: {
          ...{ base_url: address, auth_kind: "pat" },
          access_token: "vd_mcp_old",
        },
      },
    }),
  );
const calls = (name: string) =>
  asked.filter((one) => one.path.split("/").at(-1) === name);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 1_790_000_000_000 });
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vdl-")));
  asked = [];
  [stdout, stderr] = [[], []];
  browser.opened = [];
  people = {};
  // The person says yes.
  browser.visit = async (url) => {
    const back = new URL(url.searchParams.get("redirect_uri")!);
    back.searchParams.set("code", "vd_ac_code");
    back.searchParams.set("state", url.searchParams.get("state")!);
    await fetch(back);
  };
  answers = {
    token: [
      [
        200,
        {
          ...{ access_token: "vd_mcp_at_new", refresh_token: "vd_mcp_rt_new" },
          expires_in: 3600,
        },
      ],
    ],
    terminal: [[200, { key: KEY, assistant: ABOUT }]],
    me: [[200, ABOUT]],
    begin: [
      [
        200,
        {
          ...{ secret: "s", code: "KTVN 42Q8", everyMs: 3_000 },
          url: "https://app.videodraft.ai/connect?code=KTVN42Q8",
          endsAt: 1_790_000_600_000,
        },
      ],
    ],
    collect: [
      [200, { state: "waiting" }],
      [
        200,
        {
          ...{ state: "allowed", key: KEY, assistant: ABOUT },
          account: "maya@example.com",
        },
      ],
    ],
  };
  server = http.createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const text = Buffer.concat(chunks).toString();
    const { pathname } = new URL(request.url!, address);
    if (pathname === "/api/oauth/authorize")
      return void response.writeHead(307, { location: "/consent" }).end();
    const name = pathname.split("/").at(-1)!;
    const body = text.startsWith("{")
      ? JSON.parse(text)
      : Object.fromEntries(new URLSearchParams(text));
    asked.push({ path: pathname, key: request.headers.authorization, body });
    const mine = answers[name] ?? [[200, {}]];
    let [status, what] = mine.length > 1 ? mine.shift()! : mine[0]!;
    if (name === "mcp") {
      const key = request.headers.authorization!.replace("Bearer ", "");
      const email = people[key] ?? "maya@example.com";
      const content = [{ type: "text", text: JSON.stringify({ email }) }];
      if (typeof email === "number") status = email;
      else what = { jsonrpc: "2.0", id: body.id, result: { content } };
    }
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(what));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const name of [
    ...["VIDEODRAFT_BRIDGE_URL", "VIDEODRAFT_BRIDGE_SECRET"],
    ...["VIDEODRAFT_SESSION_SCOPE", "VIDEODRAFT_CLIENT_NAME"],
    ...["VIDEODRAFT_API_KEY", "SSH_CONNECTION", "SSH_TTY"],
  ])
    vi.stubEnv(name, undefined);
  vi.stubEnv("BROWSER", "a-browser");
  vi.stubEnv("VIDEODRAFT_APP_DATA", path.join(home, "app"));
  vi.stubEnv("VIDEODRAFT_CONFIG_DIR", home);
  vi.stubEnv("VIDEODRAFT_BASE_URL", address);
  vi.stubEnv("VIDEODRAFT_AGENT_URL", address);
  vi.spyOn(os, "hostname").mockReturnValue("desk.local");
  for (const [stream, into] of [
    ["stdout", stdout],
    ["stderr", stderr],
  ] as const)
    vi.spyOn(process[stream], "write").mockImplementation((text: any) => {
      into.push(String(text));
      return true;
    });
});

afterEach(async () => {
  const shown = stdout.join("") + stderr.join("");
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  fs.rmSync(home, {
    ...{ recursive: true, force: true },
    ...{ maxRetries: 10, retryDelay: 50 },
  });
  // No key and no token is ever shown.
  expect(shown).not.toMatch(/vda_|vd_mcp_/);
});

async function run(...args: string[]): Promise<any> {
  const before = stdout.length;
  const program = new Command();
  program
    .option("--json")
    .option("--base-url <url>")
    .option("--profile <name>")
    .option("--token <token>")
    .exitOverride();
  registerAuthCommands(program);
  await program.parseAsync([...args, "--json"], { from: "user" });
  return JSON.parse(stdout.slice(before).join(""));
}
const problem = (...args: string[]): Promise<CliError> =>
  run(...args).then(
    () => expect.unreachable("it should have failed"),
    (error) => error,
  );
const shown = () => stderr.join("");

describe("login, in the browser", () => {
  it("signs in to media and agents with one yes", async () => {
    expect(await run("login")).toEqual({
      ...{ ok: true, method: "oauth", agents: true },
      user: { email: "maya@example.com" },
    });
    expect(browser.opened).toHaveLength(1);
    expect(browser.opened[0]!.searchParams.get("scope")).toBe("mcp agents");
    expect(profiles().default.access_token).toBe("vd_mcp_at_new");
    expect(cloud()).toEqual({ key: KEY, name: "Terminal on desk" });
    const [{ key, body, path: to }] = calls("terminal") as [any];
    expect(to).toBe("/api/agent/terminal");
    expect(key).toBe("Bearer vd_mcp_at_new");
    expect(body).toEqual({
      name: "Terminal on desk",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    // Its first use: from then on the login gives no other key.
    expect(calls("me").map((one) => one.key)).toEqual([`Bearer ${KEY}`]);
  });

  it("asks again with the same id after a lost answer, and takes a name", async () => {
    answers.terminal!.unshift(NO_ANSWER);
    expect(await run("login", "--name", "Studio")).toMatchObject({
      agents: true,
    });
    const [first, second] = calls("terminal");
    expect(first!.body.name).toBe("Studio");
    expect(second!.body).toEqual(first!.body);
  });

  it("is good without the agents, and says how to add them", async () => {
    answers.terminal = [NO_ANSWER];
    expect(await run("login")).toMatchObject({
      ...{ ok: true, agents: false },
      agents_error: "Not now.",
    });
    expect(profiles().default.access_token).toBe("vd_mcp_at_new");
    expect(cloud()).toBeUndefined();
  });

  it("keeps the key that is here when it does all of it", async () => {
    saveCloud({ key: OLD, name: "Dot" });
    answers.terminal = [[200, { key: null, assistant: ABOUT }]];
    expect(await run("login")).toMatchObject({ agents: true });
    expect(calls("terminal")[0]!.body.had).toBe(OLD);
    expect(cloud()).toEqual({ key: OLD, name: "Dot" });
    expect(calls("leave")).toEqual([]);
  });

  it("gives back the one that was for less, or for somebody else", async () => {
    saveCloud({ key: OLD, name: "Dot" });
    await run("login");
    expect(cloud()).toEqual({ key: KEY, name: "Terminal on desk" });
    expect(calls("leave").map(({ key }) => key)).toEqual([`Bearer ${OLD}`]);
  });

  it("asks for media only in a chat of the app, for a profile, and elsewhere", async () => {
    const isForMedia = async (...args: string[]) => {
      expect(await run("login", ...args)).not.toHaveProperty("agents");
      const { searchParams } = browser.opened.at(-1)!;
      expect(searchParams.get("scope")).toBe("mcp");
      expect(calls("terminal")).toEqual([]);
      expect((await problem("login", "--code", ...args)).exitCode).toBe(2);
    };
    await isForMedia("--profile", "work");
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "ade-chat:c");
    await isForMedia();
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", undefined);
    // Our agents have nothing to do with another web app.
    vi.stubEnv("VIDEODRAFT_AGENT_URL", undefined);
    await isForMedia();
  });
});

describe("login, without a browser", () => {
  it("knows where nobody would see one", () => {
    const on = (env: NodeJS.ProcessEnv, platform: NodeJS.Platform) =>
      hasBrowser(env, platform);
    expect(on({}, "darwin")).toBe(true);
    expect(on({}, "win32")).toBe(true);
    expect(on({}, "linux")).toBe(false);
    for (const name of ["DISPLAY", "WAYLAND_DISPLAY", "WSL_DISTRO_NAME"])
      expect(on({ [name]: "x" }, "linux")).toBe(true);
    for (const name of ["SSH_CONNECTION", "SSH_TTY"])
      expect(on({ [name]: "x", DISPLAY: ":0" }, "darwin")).toBe(false);
    expect(on({ SSH_TTY: "x", BROWSER: "code" }, "linux")).toBe(true);
  });

  it("shows an address and a code, and one key does all of it", async () => {
    vi.stubEnv("BROWSER", undefined);
    vi.stubEnv("SSH_CONNECTION", "1.2.3.4");
    expect(await run("login")).toMatchObject({
      ...{ allowed: true, account: "maya@example.com" },
    });
    expect(shown()).toContain("KTVN 42Q8");
    expect(browser.opened).toEqual([]);
    expect(calls("begin")[0]!.body).toEqual({ name: "Terminal on desk" });
    expect(cloud()).toEqual({ key: KEY, name: "Terminal on desk" });
    expect(profiles()).toEqual({});
  });

  it("--no-wait ends at once, and the next login goes on with the code", async () => {
    expect(await run("login", "--no-wait", "--name", "Dot")).toMatchObject({
      ...{ waiting: true, code: "KTVN 42Q8" },
    });
    // Also here, where a browser would open.
    expect(await run("login")).toMatchObject({ allowed: true });
    expect(calls("begin")).toHaveLength(1);
    expect(browser.opened).toEqual([]);
    // A code that is over keeps nobody from the browser.
    saveCloud({ pending: { endsAt: Date.now() - 1 } });
    await run("login");
    expect(browser.opened).toHaveLength(1);
  });

  it("--code and --no-wait go before --no-browser", async () => {
    const asked = await run("login", "--no-browser", "--no-wait");
    expect(asked).toMatchObject({ waiting: true });
    const done = await run("login", "--no-browser", "--code");
    expect(done).toMatchObject({ allowed: true });
    expect(calls("begin")).toHaveLength(1);
    expect(calls("token")).toEqual([]);
  });

  it("leaves a login that works for the same account, and no other", async () => {
    saveProfile();
    await run("login", "--code");
    expect(Object.keys(profiles())).toEqual(["default"]);
    // Broken, or of somebody else. Also when the code was allowed some time ago: otherwise
    // media would go to one account, and agents to the other.
    for (const is of [401, "noor@example.com"])
      for (const isNew of [true, false]) {
        people = { vd_mcp_old: is };
        saveProfile();
        if (isNew) fs.rmSync(file("agent-cloud.json"));
        const { already } = await run("login", "--code");
        expect([is, already, profiles()]).toEqual([is, !isNew, {}]);
      }
    // An outage is no reason.
    people = { vd_mcp_old: 500 };
    saveProfile();
    await run("login", "--code");
    expect(Object.keys(profiles())).toEqual(["default"]);
  });

  it("keeps the login when the code was for agents only", async () => {
    saveProfile();
    answers.collect = [
      [
        200,
        {
          ...{ state: "allowed", key: KEY },
          assistant: { ...ABOUT, media: false },
        },
      ],
    ];
    people = { vd_mcp_old: "noor@example.com" };
    await run("login", "--code");
    expect(Object.keys(profiles())).toEqual(["default"]);
  });
});

describe("logout", () => {
  it("ends both", async () => {
    await run("login");
    expect(await run("logout")).toEqual({ ok: true, server_told: true });
    expect(profiles()).toEqual({});
    expect(cloud()).toBeUndefined();
    expect(calls("leave").map(({ key }) => key)).toEqual([`Bearer ${KEY}`]);
    expect(calls("revoke").map(({ body }) => body.token)).toEqual([
      ...["vd_mcp_at_new", "vd_mcp_rt_new"],
    ]);
    expect(await run("logout")).toMatchObject({
      message: "No stored credentials.",
    });
  });

  it("ends a sign-in with a code, and says when the server didn't hear of it", async () => {
    saveCloud({ key: KEY, name: "Dot" });
    answers.leave = [[503, {}]];
    expect(await run("logout")).toEqual({ ok: true, server_told: false });
    expect(cloud()).toBeUndefined();
  });

  it("of a profile, or in a chat of the app, leaves the agents", async () => {
    saveCloud({ key: KEY, name: "Dot" });
    saveProfile("work");
    expect(await run("logout", "--profile", "work")).toEqual({ ok: true });
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "ade-chat:c");
    await run("logout");
    expect(cloud()).toEqual({ key: KEY, name: "Dot" });
    expect(calls("leave")).toEqual([]);
  });
});
