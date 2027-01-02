import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveAuth } from "../src/auth/token-provider.js";
import { registerAgentCommands } from "../src/commands/agent.js";
import { OURS, serverAddress } from "../src/core/agent-server.js";
import { CliError } from "../src/core/errors.js";

/** `videodraft agent` without the app: the server answers, for a key of its own. */
const clock = vi.hoisted(() => ({ pauses: [] as number[] }));
vi.mock("../src/core/sleep.js", () => ({
  // No test waits, but the time goes by.
  sleep: async (ms: number) => {
    clock.pauses.push(ms);
    vi.setSystemTime(Date.now() + ms);
  },
}));

interface Asked {
  method: string;
  key: string | undefined;
  body: any;
}
type Answer =
  | "hang up"
  | [status: number, body: unknown, headers?: Record<string, string>];

const realWrite = fs.writeFileSync;
const isWindows = process.platform === "win32";
const KEY = "vda_the-key";
const LINK = "secret-link";
const ABOUT = {
  ...{ id: "a", name: "Grok Bot", may: "delegate", projects: "all" },
  places: ["cloud"],
  today: { credits: 38, endsAt: 1_800_000_000_000 },
};
const STARTED = {
  ...{ status: "starting", on: "cloud", taskId: "t", requestId: "r" },
  ...{ chatId: "c", workspaceId: "w", workspaceName: "Trailer" },
  ...{ model: "m", effort: "high", permission: "auto" },
  note: "It goes on by itself. Ask `task` how it is doing.",
};
const task = (state: string, more: object = {}): Answer => [
  200,
  {
    ...{ taskId: "t", chatId: "c", workspaceId: "w", on: "cloud" },
    ...{ workspaceName: "Trailer", state, at: 1, ...more },
  },
];
const BEGUN: Answer = [
  200,
  {
    ...{ secret: "the-secret", code: "KTVN 42Q8", everyMs: 3_000 },
    url: "https://app.videodraft.ai/connect?code=KTVN42Q8",
    endsAt: 1_790_000_600_000,
  },
];
const WAITING: Answer = [200, { state: "waiting" }];
const allowed = (key = KEY): Answer => [
  200,
  {
    ...{ state: "allowed", key, assistant: ABOUT },
    account: "maya@example.com",
  },
];
const no = (
  status: number,
  code: string,
  error: string,
  headers?: Record<string, string>,
): Answer => [status, { error, code }, headers];

let home: string;
let folder: string;
let address: string;
let asked: Asked[];
/** By method, one after the other. The last one stays. */
let answers: Record<string, Answer[]>;
/** What was sent with `PUT`, and with which headers. */
let sent: Array<{ headers: http.IncomingHttpHeaders; bytes: string }>;
let server: http.Server;
let stdout: string[];
let stderr: string[];

const file = (name: string) => path.join(home, "config", "videodraft", name);
const saved = () =>
  JSON.parse(fs.readFileSync(file("agent-cloud.json"), "utf8")).servers;
function save(name: string, what: unknown): void {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), JSON.stringify(what));
}
const signIn = (key = KEY, at = address) =>
  save("agent-cloud.json", { version: 1, servers: { [at]: { key } } });
const signInToApp = () =>
  save("agent.json", { version: 1, apps: { [folder]: { key: "vdt_app" } } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 1_790_000_000_000 });
  clock.pauses.length = 0;
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vda-")));
  // The app isn't on this computer, until a test makes its folder.
  folder = path.join(home, "app");
  asked = [];
  answers = {};
  sent = [];
  stdout = [];
  stderr = [];
  server = http.createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    const { url = "", headers } = request;
    if (request.method === "PUT") sent.push({ headers, bytes: body });
    const isFile = url.includes(LINK);
    if (!isFile) expect(url).toMatch(/^\/v1\/assistant\/[a-zA-Z]+$/);
    const method = isFile ? request.method!.toLowerCase() : url.split("/")[3]!;
    if (!isFile)
      asked.push({
        method,
        key: headers.authorization,
        body: JSON.parse(body),
      });
    const mine = answers[method] ?? [[200, isFile ? "the bytes" : {}]];
    const answer = mine.length > 1 ? mine.shift()! : mine[0]!;
    if (answer === "hang up") return void request.socket.destroy();
    const [status, what, more] = answer;
    response.writeHead(status, more);
    response.end(typeof what === "string" ? what : JSON.stringify(what));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const name of [
    ...["VIDEODRAFT_BRIDGE_URL", "VIDEODRAFT_BRIDGE_SECRET"],
    ...["VIDEODRAFT_SESSION_SCOPE", "VIDEODRAFT_CONFIG_DIR"],
    ...["VIDEODRAFT_CLIENT_NAME", "VIDEODRAFT_API_KEY"],
  ])
    vi.stubEnv(name, undefined);
  vi.stubEnv("VIDEODRAFT_APP_DATA", folder);
  vi.stubEnv("XDG_CONFIG_HOME", path.join(home, "config"));
  vi.stubEnv("VIDEODRAFT_AGENT_URL", address);
  for (const [stream, into] of [
    ["stdout", stdout],
    ["stderr", stderr],
  ] as const)
    vi.spyOn(process[stream], "write").mockImplementation((text: any) => {
      into.push(String(text));
      return true;
    });
  process.exitCode = undefined;
});

afterEach(async () => {
  // Whatever a test did, neither the key nor a link was ever shown.
  const shown = stdout.join("") + stderr.join("");
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  process.exitCode = undefined;
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  // Windows can still hold a file for a moment.
  fs.rmSync(home, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 50,
  });
  expect(shown).not.toMatch(/vda_[^…]/);
  expect(shown).not.toContain(LINK);
});

async function run(...args: string[]): Promise<string> {
  const before = stdout.length;
  const program = new Command();
  program
    .option("--json")
    .option("--wait-interval <d>")
    .option("--wait-timeout <d>")
    .exitOverride();
  registerAgentCommands(program);
  await program.parseAsync(["agent", ...args], { from: "user" });
  return stdout.slice(before).join("");
}
const json = async (...args: string[]) =>
  JSON.parse(await run(...args, "--json"));
async function problem(...args: string[]): Promise<CliError> {
  const error = await run(...args).then(
    () => expect.unreachable("it should have failed"),
    (error) => error,
  );
  expect(error).toBeInstanceOf(CliError);
  // It is printed, with its hint and with --json also its data.
  stderr.push(`${error.message}\n${error.hint}\n${JSON.stringify(error.data)}`);
  return error;
}
const shown = () => stderr.join("");
const methods = () => asked.map(({ method }) => method);

describe("agent login, without the app", () => {
  it("shows the address and the code, and whose account said yes", async () => {
    answers = { begin: [BEGUN], collect: [WAITING, WAITING, allowed()] };
    expect(await run("login", "--name", "Grok Bot")).toContain("38 used today");
    expect(asked).toEqual([
      { method: "begin", key: undefined, body: { name: "Grok Bot" } },
      ...Array(3).fill({
        ...{ method: "collect", key: undefined },
        body: { secret: "the-secret" },
      }),
      // From then on the sign-in gives no other key.
      { method: "me", key: `Bearer ${KEY}`, body: {} },
    ]);
    expect(clock.pauses).toEqual([3_000, 3_000, 3_000]);
    expect(shown()).toContain(
      "https://app.videodraft.ai/connect?code=KTVN42Q8",
    );
    expect(shown()).toContain("KTVN 42Q8");
    expect(shown()).toContain("Allowed by maya@example.com. If you don't know");
    expect(shown()).toContain("`videodraft agent logout`");
    expect(shown()).not.toContain("the-secret");
    expect(saved()).toEqual({ [address]: { key: KEY, name: "Grok Bot" } });
    if (!isWindows)
      expect(fs.statSync(file("agent-cloud.json")).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(path.dirname(file("x")))).toEqual([
      "agent-cloud.json",
    ]);
    expect(JSON.stringify(process.env)).not.toContain(KEY);
  });

  it("with --json the code is still there to read, and the answer has no key", async () => {
    answers = { begin: [BEGUN], collect: [allowed()], me: [[200, ABOUT]] };
    expect(await json("login")).toEqual({
      ...{ allowed: true, already: false, assistant: ABOUT },
      account: "maya@example.com",
    });
    expect(shown()).toContain("KTVN 42Q8");
    expect(await json("login")).toEqual({
      ...{ allowed: true, already: true, assistant: ABOUT },
    });
    expect(methods().filter((name) => name === "begin")).toHaveLength(1);
  });

  it("can end at once and go on later with the same code", async () => {
    answers = { begin: [BEGUN], collect: [WAITING, allowed()] };
    const waits = {
      ...{ allowed: false, waiting: true, code: "KTVN 42Q8" },
      url: "https://app.videodraft.ai/connect?code=KTVN42Q8",
      ends_at: new Date(1_790_000_600_000).toISOString(),
    };
    expect(await json("login", "--no-wait")).toEqual(waits);
    if (!isWindows)
      expect(fs.statSync(file("agent-cloud.json")).mode & 0o777).toBe(0o600);
    expect(await json("login", "--no-wait")).toEqual(waits);
    expect(await json("login", "--no-wait")).toMatchObject({ allowed: true });
    expect(methods()).toEqual(["begin", "collect", "collect", "me"]);
    expect(clock.pauses).toEqual([]);
  });

  it("asks anew for another name, or when the old code has ended", async () => {
    const ended: Answer = [200, { state: "ended" }];
    answers = { begin: [BEGUN], collect: [ended, WAITING] };
    await run("login", "--no-wait", "--name", "Dot");
    await run("login", "--no-wait", "--name", "Grok Bot");
    expect(methods()).toEqual(["begin", "begin"]);
    await run("login", "--no-wait");
    expect(methods()).toEqual(["begin", "begin", "collect", "begin"]);
  });

  it.each([
    ["refused", "The person said no."],
    ["ended", "Nobody said yes in 10 minutes."],
  ])("keeps nothing when it is %s", async (state, why) => {
    answers = { begin: [BEGUN], collect: [WAITING, [200, { state }]] };
    const error = await problem("login");
    expect([error.message, error.exitCode]).toEqual([why, 1]);
    expect(error.data).toEqual({ reason: state });
    expect(saved()).toEqual({});
  });

  it("goes on after an outage, and asks for no second code", async () => {
    answers = {
      begin: [BEGUN],
      collect: ["hang up", [502, "busy"], "hang up", allowed()],
    };
    await run("login");
    expect(methods()).toEqual(["begin", ...Array(4).fill("collect"), "me"]);
    expect(saved()).toEqual({ [address]: { key: KEY, name: "Grok Bot" } });
  });

  it("takes no key that isn't one", async () => {
    answers = { begin: [BEGUN], collect: [allowed("vda_a\nb"), allowed("x")] };
    for (const _ of [1, 2])
      expect((await problem("login")).message).toContain("gave no key");
    // The yes isn't lost: the next one asks for the key again.
    expect(saved()[address]).toMatchObject({
      pending: { secret: "the-secret" },
    });
    expect(saved()[address].key).toBeUndefined();
  });

  it("starts anew when its person removed the assistant", async () => {
    signIn("vda_old");
    answers = {
      begin: [BEGUN],
      collect: [allowed()],
      me: [no(401, "signed_out", "Not connected any more."), [200, ABOUT]],
    };
    await run("login");
    expect(methods()).toEqual(["me", "begin", "collect", "me"]);
    expect(saved()).toEqual({ [address]: { key: KEY, name: "Grok Bot" } });
  });

  it("isn't left with the server when it can't be saved here", async () => {
    answers = { begin: [BEGUN], collect: [allowed()] };
    const write = vi.spyOn(fs, "writeFileSync");
    write.mockImplementation((file, text, options) => {
      if (String(text).includes(KEY)) throw new Error("The disk is full.");
      realWrite(file, text, options);
    });
    await expect(run("login")).rejects.toThrow("The disk is full.");
    write.mockRestore();
    expect(methods()).toEqual(["begin", "collect", "leave"]);
  });

  it("asks the app where the app is, and --cloud asks the server", async () => {
    fs.mkdirSync(folder);
    answers = { begin: [BEGUN], collect: [allowed()] };
    const error = await problem("login");
    expect(error.message).toContain("isn't open on this Mac");
    expect(error.hint).toContain("`videodraft login`");
    expect((await problem("login", "--name", "x")).exitCode).toBe(2);
    expect(asked).toEqual([]);
    await run("login", "--cloud");
    expect(shown()).toContain("`videodraft agent logout --cloud`");
    expect(saved()).toEqual({ [address]: { key: KEY, name: "Grok Bot" } });
  });
});

describe("the key", () => {
  it("goes to the address that gave it, and to no other", async () => {
    signIn(KEY, "videodraft");
    const error = await problem("list");
    expect([error.exitCode, error.data]).toEqual([
      3,
      { reason: "not_allowed" },
    ]);
    expect(error.hint).toContain("`videodraft login`");
    expect(asked).toEqual([]);
  });

  it("outlives a new name of our own server, in this version and in older ones", async () => {
    const [old] = OURS;
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const { authorization } = init.headers as Record<string, string>;
      seen.push(`${new URL(url).origin} ${authorization ?? "-"}`);
      const method = url.split("/").at(-1)!;
      const said = { begin: BEGUN, collect: allowed() }[method];
      return new Response(JSON.stringify(said?.[1] ?? ABOUT));
    });
    vi.stubEnv("VIDEODRAFT_AGENT_URL", undefined);
    await run("login");
    seen.length = 0;
    // A later version: a new name in front, the old one still known.
    OURS.unshift("https://agents.example.com");
    try {
      await run("about");
      vi.stubEnv("VIDEODRAFT_AGENT_URL", old);
      await run("about");
      expect(seen).toEqual([
        `https://agents.example.com Bearer ${KEY}`,
        `${old} Bearer ${KEY}`,
      ]);
      // Any other address is somebody else's.
      vi.stubEnv("VIDEODRAFT_AGENT_URL", "https://other.example.com");
      expect((await problem("about")).exitCode).toBe(3);
      vi.stubEnv("VIDEODRAFT_AGENT_URL", undefined);
      await run("logout");
    } finally {
      OURS.shift();
    }
    // Signed out for the older version, too.
    expect((await problem("about")).exitCode).toBe(3);
    expect(seen).toHaveLength(3);
  });

  it("goes only over https, or to this computer", () => {
    for (const [wanted, is] of [
      ["", OURS[0]],
      ["https://test.example.com", "https://test.example.com"],
      ["http://127.0.0.1:8790/", "http://127.0.0.1:8790"],
    ] as const)
      expect(serverAddress({ VIDEODRAFT_AGENT_URL: wanted })).toBe(is);
    for (const wrong of [
      ...["http://example.com", "http://127.0.0.1.example.com", "nonsense"],
      ...["https://a.example.com/path", "https://me:pass@example.com"],
      ...["http://localhost@example.com", "file:///etc/hosts"],
    ])
      expect(() => serverAddress({ VIDEODRAFT_AGENT_URL: wrong })).toThrow(
        "has to be an https address",
      );
  });

  it("follows no redirect", async () => {
    signIn();
    answers = {
      chats: [[302, "", { location: `${address}/v1/assistant/me` }]],
    };
    expect((await problem("list")).message).toContain("didn't answer");
    expect(new Set(methods())).toEqual(new Set(["chats"]));
  });

  it("is deleted when the server doesn't know it any more, and only then", async () => {
    signIn();
    answers = {
      chats: [
        [401, "<html>a gate in between</html>"],
        no(401, "signed_out", "Sign in with `videodraft agent login --cloud`."),
      ],
    };
    expect((await problem("list")).message).toContain("HTTP 401");
    expect(saved()).toEqual({ [address]: { key: KEY } });
    const error = await problem("list");
    expect(error.exitCode).toBe(3);
    expect(error.hint).toContain("`videodraft login`");
    expect(saved()).toEqual({});
  });

  it("is not what `videodraft login` gives", async () => {
    vi.stubEnv("VIDEODRAFT_API_KEY", "vd_mcp_media");
    await problem("list");
    expect(asked).toEqual([]);
  });

  it("is gone after logout, for this address only", async () => {
    save("agent-cloud.json", {
      version: 1,
      servers: { [address]: { key: KEY }, "https://other": { key: "vda_o" } },
    });
    const { key, method } = await json("logout").then((said) => {
      expect(said).toEqual({ allowed: false, server_told: true });
      return asked[0]!;
    });
    expect([method, key]).toEqual(["leave", `Bearer ${KEY}`]);
    expect(saved()).toEqual({ "https://other": { key: "vda_o" } });
    await run("logout");
    expect(shown()).toContain("Nobody was signed in.");
    expect(methods()).toEqual(["leave"]);
  });

  it("is deleted by logout also when the server says nothing, which it tells", async () => {
    for (const answer of [
      "hang up",
      no(503, "unavailable", "Not now."),
      no(429, "too_many", "Too many.", { "retry-after": "600" }),
    ] as Answer[]) {
      signIn();
      stderr.length = 0;
      clock.pauses.length = 0;
      answers = { leave: [answer] };
      await run("logout");
      expect(saved()).toEqual({});
      expect(shown()).toContain("couldn't be reached");
      expect(shown()).toContain("in Settings");
      expect(clock.pauses.reduce((all, ms) => all + ms, 0)).toBeLessThan(5_000);
    }
    signIn();
    answers = { leave: ["hang up"] };
    expect(await json("logout")).toEqual({
      ...{ allowed: false, server_told: false },
    });
  });

  it("is void already when the server doesn't know it any more", async () => {
    signIn();
    answers = { leave: [no(401, "signed_out", "Not connected any more.")] };
    await run("logout");
    expect(shown()).toContain("works nowhere any more");
    // Also when only the first answer got lost.
    signIn();
    answers = { leave: ["hang up", no(401, "signed_out", "Not connected.")] };
    expect(await json("logout")).toMatchObject({ server_told: true });
  });

  it("is nothing for a chat of the app", async () => {
    signIn();
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "ade-chat:c1");
    expect((await problem("list")).data).toEqual({ reason: "no_key" });
    for (const args of [
      ["list", "--cloud"],
      ["login", "--cloud"],
      ["logout", "--cloud"],
    ]) {
      const error = await problem(...args);
      expect([error.exitCode, error.data]).toEqual([2, { reason: "in_chat" }]);
    }
    expect(asked).toEqual([]);
  });
});

// The app is on a Mac, and its door is a socket file.
describe.skipIf(isWindows)("with both sign-ins", () => {
  let app: http.Server;
  let ops: string[];
  beforeEach(async () => {
    ops = [];
    fs.mkdirSync(folder);
    signIn();
    signInToApp();
    app = http.createServer(async (request, response) => {
      let body = "";
      for await (const chunk of request) body += chunk;
      ops.push(JSON.parse(body).op ?? request.url);
      response.end(JSON.stringify({ ok: true, result: { chats: [] } }));
    });
    await new Promise<void>((done) =>
      app.listen(path.join(folder, "terminal.sock"), done),
    );
  });
  afterEach(async () => {
    app.closeAllConnections();
    if (app.listening) await new Promise((done) => app.close(done));
  });

  it("the app does it, --cloud picks the server, and both say so", async () => {
    answers = { chats: [[200, { chats: [], nextCursor: null }]] };
    await run("list");
    expect(shown()).toContain("With the VideoDraft app on this Mac.");
    expect([ops, methods()]).toEqual([["ade_list_chats"], []]);
    expect(await json("list")).toEqual({ chats: [], via: "app" });
    stderr.length = 0;
    // On either side of the command.
    await run("--cloud", "list");
    expect(shown()).toContain("With the cloud sign-in.");
    expect(await json("list", "--cloud")).toMatchObject({ via: "cloud" });
    expect(ops).toHaveLength(2);
    expect(methods()).toEqual(["chats", "chats"]);
  });

  it("says that --cloud works while the app is closed", async () => {
    app.closeAllConnections();
    await new Promise((done) => app.close(done));
    expect((await problem("list")).hint).toContain("add --cloud");
    expect(asked).toEqual([]);
  });

  it("logout ends one of them", async () => {
    await run("logout", "--cloud");
    expect([ops, saved()]).toEqual([[], {}]);
    await run("logout");
    expect(ops).toEqual(["/logout"]);
  });

  it("names the sign-in that a command needs", async () => {
    for (const args of [
      ["list", "--mine"],
      ["start", "x", "--then-sleep"],
    ]) {
      const error = await problem(...args);
      expect([error.exitCode, error.hint]).toEqual([2, "Add --cloud."]);
    }
    expect(ops).toEqual([]);
  });
});

describe("the commands", () => {
  beforeEach(() => signIn());

  it("ask the server for the same things as the app", async () => {
    const project = { id: "p1", name: "Harbor", source: "github", repo: "a/b" };
    answers = {
      projects: [[200, { projects: [project] }]],
      start: [[200, STARTED]],
      send: [[200, STARTED]],
    };
    const id = expect.stringMatching(/^[\w-]{8,100}$/);
    for (const [args, method, body] of [
      [["list", "--mine", "--limit", "5"], "chats", { mine: true, limit: 5 }],
      [["list", "--workspace", "w"], "chats", { workspaceId: "w" }],
      [
        ["list", "--workspaces", "--project", "harbor"],
        ...["workspaces", { projectId: "p1", includeArchived: false }],
      ],
      [["list", "--on", "cloud"], "chats", { on: "cloud" }],
      [["list", "--on", "Mac mini"], "chats", { on: "Mac mini" }],
      [
        ["list", "--workspaces", "--on", "Mac mini"],
        ...["workspaces", { on: "Mac mini", includeArchived: false }],
      ],
      // Somebody who may use only a Mac would get it there without the word.
      [
        ["start", "Cut it", "--on", "cloud", "--project", "p1"],
        "start",
        { message: "Cut it", on: "cloud", projectId: "p1", requestId: id },
      ],
      [
        ["start", "x", "--on", "Renders", "--base", "dev", "--then-sleep"],
        "start",
        {
          ...{ message: "x", on: "Renders", baseBranch: "dev" },
          ...{ thenSleep: true, requestId: id },
        },
      ],
      [
        ["start", "x", "--workspace", "w", "--permission", "plan"],
        "start",
        { message: "x", workspaceId: "w", permission: "plan", requestId: id },
      ],
      [
        ["send", "c", "Go", "on", "--queue", "--no-report"],
        "send",
        { chatId: "c", message: "Go on", delivery: "queue", requestId: id },
      ],
      [["result", "t"], "task", { id: "t" }],
      [["files", "w", "out"], "files", { workspaceId: "w", path: "out" }],
      [["stop", "c"], "stop", { chatId: "c" }],
      [["archive", "w"], "archive", { workspaceId: "w" }],
      [["delete", "w"], "delete", { workspaceId: "w" }],
      [["computers"], "computers", {}],
      [["computers", "--wake"], "wake", {}],
      [["computers", "--sleep", "Renders"], "sleep", { computer: "Renders" }],
      [["computer", "wake", "Renders"], "wake", { computer: "Renders" }],
      [
        ["computer", "sleep", "Renders", "--when-done"],
        "sleep",
        { computer: "Renders", when: "done" },
      ],
      [["models", "--on", "Renders"], "models", { on: "Renders" }],
      [["models", "--on", "cloud"], "models", { on: "cloud" }],
      [["about"], "me", {}],
    ] as Array<[string[], string, object]>) {
      await json(...args);
      expect(asked.at(-1), args.join(" ")).toEqual({
        ...{ method, key: `Bearer ${KEY}` },
        body,
      });
    }
  });

  it("print what came out, with commands where the server names its calls", async () => {
    answers = { start: [[200, STARTED]] };
    expect(await run("start", "Cut it")).toContain("Trailer (cloud)");
    expect(shown()).toContain("Ask `videodraft agent wait` how it is doing.");
    expect(shown()).toContain("videodraft agent wait t\n");
    expect(shown()).not.toContain("sign-in");
    expect(await json("start", "Cut it")).not.toHaveProperty("via");
  });

  it("refuse what only the app can do, before they ask", async () => {
    for (const args of [
      ["start", "x", "--on", "here"],
      ["start", "x", "--workspace", "this"],
      ["list", "--on", "here"],
      ["list", "--workspaces", "--project", "site", "--on", "here"],
      ["models", "--on", "here"],
      ["computers", "--wake", "--sleep"],
      ["computer", "resize", "Renders", "large"],
      ["computer", "move", "w", "Renders"],
    ])
      expect((await problem(...args)).exitCode, args.join(" ")).toBe(2);
    expect(asked).toEqual([]);
    const { message, hint } = await problem("start", "x", "--on", "here");
    expect(message).toContain("Name it.");
    expect(hint).toContain("`videodraft agent computers`");
  });

  it.each([
    [409, "needs_person", 5],
    [402, "limit", 5],
    [402, "credits", 5],
    [403, "not_allowed", 1],
    [404, "not_found", 1],
    [400, "invalid", 1],
    [404, "not_open", 1],
  ])("end as the server says (%i %s)", async (status, code, exitCode) => {
    answers = { start: [no(status, code, "One plain sentence.")] };
    const error = await problem("start", "x");
    expect([error.message, error.exitCode]).toEqual([
      "One plain sentence.",
      exitCode,
    ]);
    // It is certain that nothing started.
    expect(error.data).toEqual({
      ...{ reason: code, request_id: asked[0]!.body.requestId },
    });
    expect(asked).toHaveLength(1);
  });
});

describe("the person's work", () => {
  beforeEach(() => signIn());
  const id = expect.stringMatching(/^[\w-]{8,100}$/);
  const pr = {
    ...{ number: 12, url: "https://github.com/a/b/pull/12", title: "Login" },
    ...{ base: "main", state: "open" },
    checks: { passed: 3, running: 0, failed: ["lint"] },
  };
  const git = {
    ...{ repo: "a/b", branch: "login", base: "main" },
    ...{ uncommitted: 1, unpushed: 0, ahead: 2, pr },
  };
  const approval = {
    ...{ id: "k1", kind: "permission", text: "Run a command" },
    ...{ tool: "Bash", input: "git push", takes: ["allow", "deny"] },
  };

  it("is asked for as it was said", async () => {
    answers = {
      projects: [
        [200, { projects: [{ id: "p1", name: "Harbor", source: "github" }] }],
      ],
    };
    for (const [args, method, body] of [
      [["read", "c"], "read", { chatId: "c" }],
      [
        ["read", "c", "--oldest", "--cursor", "10", "--max-chars", "20000"],
        "read",
        {
          ...{ chatId: "c", direction: "oldest", cursor: "10" },
          maxChars: 20_000,
        },
      ],
      [
        ["search", "login", "redirect", "--project", "harbor", "--days", "9"],
        "search",
        { query: "login redirect", projectId: "p1", sinceDays: 9 },
      ],
      [
        ["search", "x", "--on", "Mac mini"],
        "search",
        { query: "x", on: "Mac mini" },
      ],
      [["queue", "c", "--resume"], "queue", { chatId: "c", action: "resume" }],
      [
        ["answer", "c", "k1", "--allow"],
        "answer",
        { chatId: "c", askId: "k1", decision: "allow", requestId: id },
      ],
      [
        ["answer", "c", "k1", "--deny", "--text", "Not on main"],
        "answer",
        {
          ...{ chatId: "c", askId: "k1", requestId: id },
          ...{ decision: "deny", text: "Not on main" },
        },
      ],
      [
        [
          "answer",
          "c",
          "k1",
          "--answer",
          "a=b=c",
          ...["--answer", "d=1"],
          ...["--answer", "d=2"],
        ],
        "answer",
        {
          ...{ chatId: "c", askId: "k1", requestId: id },
          answers: { a: "b=c", d: ["1", "2"] },
        },
      ],
      [
        ["project", "create", "--repo", "a/b", "--on", "cloud"],
        "newProject",
        { repo: "a/b", on: "cloud", requestId: id },
      ],
    ] as Array<[string[], string, object]>) {
      await json(...args);
      expect(asked.at(-1), args.join(" ")).toMatchObject({ method });
      expect(asked.at(-1)!.body, args.join(" ")).toEqual(body);
    }
  });

  it("refuses what makes no sense before it asks", async () => {
    for (const args of [
      ["answer", "c", "k1"],
      ["answer", "c", "k1", "--allow", "--deny"],
      ["answer", "c", "k1", "--answer", "no key"],
      ["answer", "c", "k1", "--text", " "],
      ["read", "c", "--limit", "few"],
      ["search", " "],
      ["search", "x", "--on", "here"],
      ["queue", "c", "--resume", "--read", "q"],
      ["project", "create"],
    ])
      expect((await problem(...args)).exitCode, args.join(" ")).toBe(2);
    expect(asked).toEqual([]);
  });

  it("shows a project with its branches, pull requests and chats", async () => {
    const workspace = {
      ...{ id: "w1", name: "Login page", state: "ready", computer: "on" },
      ...{ on: "cloud", chatCount: 1, git },
    };
    const chat = { id: "c1", title: "Fix login", workspaceName: "Login page" };
    answers = {
      projects: [[200, { projects: [{ id: "p1", name: "Harbor" }] }]],
      project: [
        [
          200,
          {
            project: {
              ...{ id: "p1", name: "Harbor", source: "github" },
              ...{ repos: ["a/b", "a/site"], workspaceCount: 4 },
            },
            ...{ workspaces: [workspace], more: 3, archived: 2 },
            waiting: [{ ...chat, needs: "answer", runStatus: "idle" }],
            working: [{ ...chat, id: "c2", runStatus: "working" }],
            recent: [],
          },
        ],
      ],
    };
    const text = await run("project", "show", "harbor");
    expect(asked.at(-1)!.body).toEqual({ projectId: "p1" });
    for (const part of [
      ...["a/b, a/site", "4, and 2 archived"],
      "1 file not committed, 2 commits ahead of main",
      "#12 open, 3 checks passed, failed: lint",
      ...["needs an answer", "working", "c2"],
    ])
      expect(text).toContain(part);
    expect(shown()).toContain("3 more workspaces");
  });

  it("shows what a workspace changed, and one file of it", async () => {
    const files = [
      { path: "src/a.ts", status: "modified", added: 4, removed: 1 },
    ];
    const its = { workspaceId: "w", on: "cloud", files, git };
    answers = {
      changes: [
        [200, its],
        [200, { ...its, diff: "+new line" }],
      ],
    };
    const text = await run("changes", "w");
    expect(text).toMatch(/M\s+src\/a\.ts\s+4\s+1/);
    expect(text).toContain("https://github.com/a/b/pull/12");
    expect(await run("changes", "w", "src/a.ts")).toBe("+new line\n");
    expect(asked.map(({ body }) => body)).toEqual([
      { workspaceId: "w" },
      { workspaceId: "w", path: "src/a.ts" },
    ]);
  });

  it("lists the files where there is no Git history, and doesn't say that nothing changed", async () => {
    const note =
      "This workspace has no Git history, so these are all files in it, the newest first. With `path` you see what is in one.";
    const file = { path: "shot-note.md", status: "added", removed: 0 };
    const its = { workspaceId: "w", on: "cloud", noGit: true, git: null };
    const at = new Date(2027, 0, 2, 9).getTime();
    answers = {
      changes: [
        [
          200,
          {
            ...{ ...its, note },
            files: [
              { ...file, added: 0, size: 41, modifiedAt: at },
              { ...file, path: "a.mp4", added: 0, size: 12_400_000 },
            ],
          },
        ],
        [
          200,
          { ...its, files: [{ ...file, added: 1 }], diff: "+# Shot 01", note },
        ],
        [200, { ...its, files: [], note: "There is no file in it yet." }],
      ],
    };
    const text = await run("changes", "w");
    expect(text).toMatch(/shot-note\.md\s+41 B\s+\S*2027/);
    expect(text).toMatch(/a\.mp4\s+12 MB/);
    expect(text).not.toContain("ADDED");
    expect(shown()).toContain("With a file's path after the workspace");
    expect(await run("changes", "w", "shot-note.md")).toBe("+# Shot 01\n");
    await run("changes", "w");
    expect(shown()).toContain("no file in it yet");
    expect(shown()).not.toContain("No file changed");
  });

  it("says before the work begins which models ask with a card", async () => {
    const model = { efforts: ["high"], defaultEffort: "high", pays: "own" };
    answers = {
      models: [
        [
          200,
          {
            models: [
              { ...model, id: "opus", label: "Opus", questions: "card" },
              { ...model, id: "gpt", label: "GPT", questions: "plan" },
              { ...model, id: "vd", label: "VD Code", questions: "text" },
              { ...model, id: "new", label: "New" },
            ],
          },
        ],
      ],
    };
    const text = await run("models");
    expect(text).toContain("ASKS WITH");
    expect(text).toMatch(/opus .* a card +the person/);
    expect(text).toMatch(/gpt .* a card in plan, else its last words/);
    expect(text).toMatch(/vd .* its last words +the person/);
    expect(shown()).toContain("`videodraft agent send` answers it");
  });

  it("says what waits in a chat, and how to answer each", async () => {
    const question = { key: "q0", question: "Which color?" };
    const options = [{ label: "Red" }, { label: "Blue" }];
    const asks = [
      approval,
      {
        ...{ id: "k2", kind: "question", text: "Which color?" },
        questions: [{ ...question, options }],
        takes: ["answers", "deny"],
      },
      {
        ...{ id: "k3", kind: "form", text: "Site: Set it up" },
        fields: [
          { key: "name", type: "string", required: true },
          { key: "plan", type: "string", choices: ["a", "b"] },
        ],
        takes: ["answers", "deny"],
      },
      {
        ...{
          id: "k4",
          kind: "spend",
          text: "Delete the film",
          takes: ["deny"],
        },
        note: "It deletes something for good, so only its person can allow it.",
      },
    ];
    answers = { task: [task("needs-you", { asks, link: "https://x.test/c" })] };
    await run("result", "t");
    const text = shown();
    expect(text).toContain("Waits for an answer (Trailer, cloud)");
    for (const part of [
      "Bash: git push",
      "videodraft agent answer c k1 --allow   or --deny",
      "q0: Which color? (Red | Blue)",
      'videodraft agent answer c k2 --text "<answer>"   or --deny',
      "plan: string (a | b), optional",
      'c k3 --answer name="<answer>" --answer plan="<answer>"   or --deny',
      "only its person can allow it.\n  videodraft agent answer c k4 --deny\n",
      "Or the person answers here: https://x.test/c",
    ])
      expect(text).toContain(part);
    expect(process.exitCode).toBe(5);
  });

  it("shows a chat as it was said, with what waits there", async () => {
    answers = {
      read: [
        [
          200,
          {
            ...{ chatId: "mac:m:c", title: "Login", workspaceName: "Trailer" },
            ...{ on: "Mac mini", runStatus: "waiting", totalTurns: 2 },
            turns: [
              {
                ...{ index: 1, startedAt: "2026-09-21T10:00:00.000Z" },
                ...{ user: "Push it", assistant: "", running: true },
                ...{ from: "Grok Bot", truncated: false },
              },
            ],
            ...{ nextCursor: null, truncated: false, asks: [approval] },
          },
        ],
      ],
    };
    const text = await run("read", "mac:m:c");
    expect(text).toContain("#1  Grok Bot");
    expect(text).toContain("Push it\n");
    expect(shown()).toContain("Login (Trailer, Mac mini)");
    expect(shown()).toContain("videodraft agent answer mac:m:c k1 --allow");
  });

  it("says what came of an answer, and never gives it twice", async () => {
    answers = {
      answer: [
        "hang up",
        [200, { chatId: "c", askId: "k1", status: "allowed" }],
      ],
    };
    expect(await run("answer", "c", "k1", "--allow")).toBe("Allowed.\n");
    expect(asked[1]!.body).toEqual(asked[0]!.body);
    answers = {
      answer: [
        no(
          ...([409, "needs_person"] as const),
          "Only its person can allow this. You can say no to it.",
        ),
      ],
    };
    expect((await problem("answer", "c", "k1", "--allow")).exitCode).toBe(5);
    answers = {
      answer: [
        no(
          ...([400, "invalid"] as const),
          "This needs a yes or a no: `decision` is allow or deny.",
        ),
      ],
    };
    expect((await problem("answer", "c", "k1", "--text", "ok")).message).toBe(
      "This needs a yes or a no: `--allow` or `--deny`.",
    );
  });
});

describe("a project of its own", () => {
  beforeEach(() => signIn());

  it("is made once, where it was said", async () => {
    answers = {
      newProject: [
        "hang up",
        [
          200,
          {
            ...{ status: "created", projectId: "p9", projectName: "Launch" },
            on: "cloud",
          },
        ],
      ],
    };
    expect(await run("project", "create", "Launch", "--on", "cloud")).toContain(
      "Launch (cloud)",
    );
    expect(shown()).toContain("--project p9 --on cloud");
    expect(methods()).toEqual(["newProject", "newProject"]);
    const id = expect.stringMatching(/^[\w-]{8,100}$/);
    expect(asked[0]!.body).toEqual({
      ...{ name: "Launch", on: "cloud", requestId: id },
    });
    expect(asked[1]!.body).toEqual(asked[0]!.body);
  });

  it("is refused when its person picked the projects, with what helps", async () => {
    answers = {
      newProject: [
        no(
          403,
          "not_allowed",
          "You work only in the projects that your person picked.",
        ),
      ],
    };
    const error = await problem("project", "create", "Launch");
    // Not 3: signing in again would change nothing.
    expect([error.exitCode, error.data]).toMatchObject([
      1,
      { reason: "not_allowed" },
    ]);
    expect(error.hint).toContain("Only its person can change that");
    expect(error.hint).toContain("`videodraft agent about`");
    expect(asked).toHaveLength(1);
  });

  it("is never taken from this computer's name", async () => {
    expect(
      (await problem("project", "create", "Launch", "--on", "here")).exitCode,
    ).toBe(2);
    expect(asked).toEqual([]);
  });
});

describe("messages that wait", () => {
  beforeEach(() => signIn());

  it("are listed, read and taken back, and not changed", async () => {
    answers = {
      queue: [
        [
          200,
          {
            chatId: "c",
            messages: [{ queuedId: "q1", position: 1, preview: "Then tests" }],
            others: 0,
          },
        ],
      ],
    };
    expect(await run("queue", "c")).toContain("Then tests");
    answers = { queue: [[200, { queuedId: "q1", status: "deleted" }]] };
    await run("queue", "c", "--remove", "q1");
    expect(asked.map(({ body }) => body)).toEqual([
      { chatId: "c", action: "list" },
      { chatId: "c", action: "delete", queuedId: "q1" },
    ]);
    const error = await problem("queue", "c", "--edit", "q1", "--text", "x");
    expect(error.exitCode).toBe(2);
    expect(error.hint).toContain("--remove");
    expect((await problem("queue", "c", "--pause")).hint).toContain("--remove");
    expect((await problem("show", "c")).exitCode).toBe(2);
    expect(asked).toHaveLength(2);
  });
});

describe("the person's Macs", () => {
  beforeEach(() => signIn());
  const missing =
    "What is on some computers is missing here. Mac mini can't be reached right now.";
  const site = (more: object = {}) => ({
    ...{ id: "p1", name: "site", source: "github", repo: "a/site" },
    ...more,
  });
  const onMini = site({ id: "mac:m1:p9", on: "Mac mini" });
  const onAir = site({ id: "mac:m3:p9", on: "Maya’s Air" });
  const onBook = site({ id: "mac:m2:p9", on: "m2" });

  it("are in one list with the cloud, with why one can't work", async () => {
    const mac = (id: string, name: string, state: string) => ({
      ...{ id, name, on: name, state },
    });
    const main = {
      ...{ id: "main", name: "Cloud", on: "main", state: "asleep" },
      ...{ workspaces: 2, working: 0, usual: true },
    };
    answers = {
      computers: [
        [
          200,
          {
            computers: [main],
            macs: [
              mac("m1", "Mac mini", "ready"),
              mac("m2", "Studio", "away"),
              mac("m3", "Laptop", "not_allowed"),
              mac("m4", "Old one", "old_app"),
              mac("m5", "Next one", "new_state"),
            ],
            note: "Its own computer is made with its first task.",
          },
        ],
      ],
    };
    const { computers, ...reply } = await json("computers");
    expect(reply).toEqual({
      note: "Its own computer is made with its first task.",
    });
    // Its person's Macs come first there, and so they do here.
    expect([computers[0], computers.at(-1)]).toEqual([
      { ...mac("mac:m1", "Mac mini", "ready"), kind: "mac" },
      { ...main, kind: "cloud" },
    ]);
    expect(computers.map((one: any) => one.note)).toEqual([
      undefined,
      "Studio can't be reached right now. VideoDraft has to be open there.",
      "Only the person can turn this assistant on at Laptop, in its Settings.",
      "VideoDraft has to be updated on Old one first.",
      ...[undefined, undefined],
    ]);
    const printed = await run("computers");
    expect(printed).toMatch(/Cloud +asleep +2 +0 +main \(the usual one\)/);
    expect(printed).toMatch(/Mac mini +ready +Mac mini/);
    expect(printed).toMatch(/Laptop +not allowed +Laptop/);
    for (const { note } of computers) if (note) expect(shown()).toContain(note);
  });

  it("don't change a list without them", async () => {
    answers = { computers: [[200, { computers: [] }]] };
    expect(await json("computers")).toEqual({ computers: [] });
  });

  it("are only missing with a word, also when nothing else is there", async () => {
    const note = missing;
    answers = {
      chats: [[200, { chats: [], nextCursor: null, note }]],
      workspaces: [[200, { workspaces: [], truncated: false, note }]],
    };
    for (const more of [[], ["--workspaces"]]) {
      stderr.length = 0;
      await run("list", ...more);
      expect(shown()).toContain(missing);
      expect(await json("list", ...more)).toMatchObject({ note });
    }
  });

  it("show where their chats are", async () => {
    const chat = {
      ...{ id: "mac:m1:c", title: "Tests", workspaceName: "Trailer" },
      ...{ on: "Mac mini", runStatus: "running" },
    };
    answers = { chats: [[200, { chats: [chat], nextCursor: null }]] };
    expect(await run("list", "--on", "Mac mini")).toMatch(
      /running +Mac mini +Tests +Trailer +mac:m1:c/,
    );
  });

  it("have projects, and new work takes the right one", async () => {
    answers = {
      projects: [[200, { projects: [onBook, site(), onMini, onAir] }]],
      start: [[200, STARTED]],
    };
    for (const [args, asks, body] of [
      [["--on", "cloud"], { on: "cloud" }, { on: "cloud", projectId: "p1" }],
      [["--on", "mac MINI"], {}, { on: "mac MINI", projectId: "mac:m1:p9" }],
      [["--on", "m2"], {}, { on: "m2", projectId: "mac:m2:p9" }],
      [
        ["--on", "Maya's Air"],
        ...[{}, { on: "Maya's Air", projectId: "mac:m3:p9" }],
      ],
      // A computer in the cloud, or a Mac without it: that one looks for the same repository.
      [["--on", "Renders"], {}, { on: "Renders", projectId: "p1" }],
    ] as Array<[string[], object, object]>) {
      asked.length = 0;
      await run("start", "x", "--project", "Site", ...args);
      expect(
        asked.map(({ method, body }) => [method, body]),
        args.join(" "),
      ).toEqual([
        ["projects", asks],
        ["start", { message: "x", ...body, requestId: expect.any(String) }],
      ]);
    }
    // A Mac comes first where nobody says where, also before the same one in the cloud.
    answers = { ...answers, projects: [[200, { projects: [site(), onMini] }]] };
    await run("start", "x", "--project", "site");
    expect(asked.at(-1)!.body).toMatchObject({ projectId: "mac:m1:p9" });
    // Then only an id or a place can say which.
    answers = {
      ...answers,
      projects: [[200, { projects: [site(), onMini, onAir] }]],
    };
    expect((await problem("start", "x", "--project", "site")).hint).toBe(
      "Name one by its id: mac:m1:p9 (a/site, Mac mini), mac:m3:p9 (a/site, Maya’s Air)",
    );
    // Nobody's Mac has it: the server knows where it can run.
    answers = { ...answers, projects: [[200, { projects: [site()] }]] };
    await run("start", "x", "--project", "site");
    expect(asked.at(-1)!.body).toMatchObject({ projectId: "p1" });
    // Only a Mac has it.
    answers = { ...answers, projects: [[200, { projects: [onMini] }]] };
    await run("start", "x", "--project", "site");
    expect(asked.at(-1)!.body).toMatchObject({ projectId: "mac:m1:p9" });
    // An id is one already.
    asked.length = 0;
    await run("start", "x", "--project", "mac:m1:p9");
    expect(asked).toHaveLength(1);
  });

  it("have to be told apart in a list, by a place or an id", async () => {
    answers = {
      projects: [
        [200, { projects: [site(), onMini] }],
        [200, { projects: [onMini] }],
      ],
      chats: [[200, { chats: [], nextCursor: null }]],
    };
    const { message, hint } = await problem("list", "--project", "site");
    expect(message).toBe('2 projects are called "site".');
    expect(hint).toBe(
      "Name one by its id: p1 (a/site), mac:m1:p9 (a/site, Mac mini)",
    );
    await run("list", "--project", "site", "--on", "Mac mini");
    expect(asked.slice(-2).map(({ body }) => body)).toEqual([
      { on: "Mac mini" },
      { on: "Mac mini", projectId: "mac:m1:p9" },
    ]);
  });

  it("are named when a project isn't there, also one that didn't answer", async () => {
    answers = {
      projects: [
        [200, { projects: [site({ name: "app" }), onBook], note: missing }],
      ],
    };
    const { message, hint, exitCode } = await problem(
      ...["start", "x", "--project", "other", "--on", "Mac mini"],
    );
    expect([message, exitCode]).toEqual([
      'There is no project "other" on Mac mini.',
      2,
    ]);
    expect(hint).toBe(
      `There are: app, site (m2). ${missing} Is it meant to be a new one: \`videodraft agent project create\`. Don't take another project instead.`,
    );
    expect(
      (await problem("start", "x", "--project", "other", "--on", "cloud"))
        .message,
    ).toBe('There is no project "other" in the cloud.');
    expect(asked.every(({ method }) => method === "projects")).toBe(true);
  });

  it("the server's word for a place is an option here", async () => {
    answers = {
      chats: [no(400, "invalid", "`on` is cloud or Mac mini here.")],
    };
    const { message, exitCode } = await problem("list", "--on", "Renders");
    expect([message, exitCode]).toEqual([
      "`--on` is cloud or Mac mini here.",
      1,
    ]);
  });

  it("are among the places in about", async () => {
    const places = ["cloud", "mac:m1", "mac:m2"];
    answers = { me: [[200, { ...ABOUT, places }]] };
    const printed = await run("about");
    expect(printed).toContain("2 Macs, the person's cloud computers");
    expect(printed).not.toContain("mac:m1");
    expect(await json("about")).toMatchObject({ places });
    answers = { me: [[200, { ...ABOUT, places: ["mac:m1"] }]] };
    expect(await run("about")).toMatch(/Places +a Mac\n/);
  });
});

describe("a call that doesn't get through", () => {
  beforeEach(() => signIn());
  const many = (seconds: number) =>
    no(429, "too_many", "Too many calls.", { "retry-after": String(seconds) });

  it("waits as long as the server says, then asks for the same", async () => {
    answers = { start: [many(30), many(12), [200, STARTED]] };
    await run("start", "x");
    expect(clock.pauses).toEqual([30_000, 12_000]);
    expect(new Set(asked.map(({ body }) => body.requestId)).size).toBe(1);
    expect(shown()).toContain("It goes on in 30 seconds.");
  });

  it("doesn't wait for an hour, unless it is told to", async () => {
    answers = { start: [many(3_000)] };
    const error = await problem("start", "x");
    expect([error.exitCode, clock.pauses]).toEqual([1, []]);
    expect(error.hint).toBe("Try again in 50 minutes.");
    expect(error.data).toMatchObject({
      reason: "too_many",
      retry_after: 3_000,
    });
    expect(error.data).not.toHaveProperty("may_have_started");
    answers = { start: [many(3_000), [200, STARTED]] };
    await run("start", "x", "--wait-timeout", "2h");
    expect(clock.pauses).toEqual([3_000_000]);
  });

  it("never starts a second task after a lost answer", async () => {
    answers = {
      start: [
        "hang up",
        no(503, "unavailable", "A moment."),
        [504, "<html>"],
        [200, STARTED],
      ],
    };
    await run("start", "x");
    const ids = asked.map(({ body }) => body.requestId);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(1);
    expect(clock.pauses).toEqual([1_000, 2_000, 4_000]);
  });

  it("names the id when it gives up, and that id finds the task", async () => {
    answers = { start: ["hang up"] };
    const error = await problem("start", "x");
    const [{ body }] = asked as [Asked];
    expect(error.data).toEqual({
      ...{ reason: "no_answer", may_have_started: true },
      request_id: body.requestId,
    });
    expect(error.hint).toContain(`--request-id ${body.requestId}`);
    expect(error.hint).toContain("nothing starts twice");
    answers = { start: [[200, STARTED]] };
    await run("start", "x", "--request-id", body.requestId);
    expect(asked.at(-1)!.body).toEqual(body);
  });

  it("names the id also when a lost answer is followed by a no", async () => {
    const refused = no(403, "not_allowed", "That isn't allowed.");
    answers = { start: ["hang up", refused] };
    const error = await problem("start", "x");
    expect(error.message).toContain("isn't allowed");
    expect(error.data).toEqual({
      ...{ reason: "not_allowed", may_have_started: true },
      request_id: asked[0]!.body.requestId,
    });
    expect(error.hint).toContain("may have started already");
    // A no at once is one.
    answers = { start: [refused] };
    const { data } = await problem("start", "x");
    expect(data).not.toHaveProperty("may_have_started");
  });

  it("says when there is no connection, and that nothing started", async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    const error = await problem("start", "x");
    expect(error.message).toContain("no connection");
    expect(error.data).toEqual({
      ...{ reason: "offline", request_id: expect.any(String) },
    });
    server = http.createServer();
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  });
});

describe("agent wait", () => {
  beforeEach(() => signIn());

  it("lets the server tell it about a change, and follows the task", async () => {
    answers = {
      task: [
        task("starting"),
        task("working"),
        task("finished", { answer: "Done." }),
      ],
    };
    expect(await run("wait", "c")).toBe("Done.\n");
    expect(asked.map(({ body }) => body)).toEqual([
      { id: "c", waitMs: 25_000 },
      { id: "t", waitMs: 25_000 },
      { id: "t", waitMs: 25_000 },
    ]);
    expect(process.exitCode).toBeUndefined();
  });

  it("ends with 5 when the person or more credits are needed", async () => {
    for (const why of ["answer", "limit", "github-sign-in"]) {
      process.exitCode = undefined;
      answers = { task: [task("needs-you", { why, detail: "It waits." })] };
      expect((await json("wait", "t")).why).toBe(why);
      expect(process.exitCode).toBe(5);
    }
    await run("wait", "t");
    expect(shown()).toContain("Needs the person (Trailer, cloud)");
  });

  it("names the chat that waits and the address where the person answers", async () => {
    const link = "https://app.videodraft.ai/agent?chat=c";
    answers = {
      task: [
        task("needs-you", {
          ...{ why: "approval", chatTitle: "Cut it", link },
          detail: "It waits for an approval.",
        }),
      ],
    };
    await run("wait", "t");
    expect(shown()).toContain('Needs the person ("Cut it", Trailer, cloud)');
    expect(shown()).toContain(`The person answers here: ${link}`);
    answers.task = [
      task("needs-you", { why: "approval", on: "Mac mini", link }),
    ];
    await run("wait", "t");
    expect(shown()).toContain(
      `The person answers in the app on Mac mini, or here: ${link}`,
    );
    // Nothing here could say yes instead.
    expect(shown()).not.toContain("agent show");
    expect(process.exitCode).toBe(5);
  });

  it("waits no longer than it was told, also in one call", async () => {
    answers = { task: [task("working")] };
    const error = await problem("wait", "t", "--wait-timeout", "10s");
    expect(error.data).toEqual({ timed_out: true, state: "working" });
    expect(error.hint).toContain("videodraft agent wait t");
    for (const { body } of asked) expect(body.waitMs).toBeLessThan(10_001);
  });

  it("goes on after a short outage and too many calls, not for ever", async () => {
    const away = no(503, "unavailable", "A moment.");
    const wait = no(429, "too_many", "Slow.", { "retry-after": "40" });
    answers = {
      task: ["hang up", away, wait, task("finished", { answer: "Done." })],
    };
    expect(await run("wait", "t")).toBe("Done.\n");
    answers = { task: ["hang up"] };
    const before = Date.now();
    const error = await problem("wait", "t");
    expect(error.message).toContain("didn't answer");
    expect(Date.now() - before).toBeLessThan(90_000);
  });

  it("ends when the assistant is removed meanwhile", async () => {
    answers = {
      task: [task("working"), no(401, "signed_out", "It was removed.")],
    };
    expect((await problem("wait", "t")).exitCode).toBe(3);
    expect(saved()).toEqual({});
  });
});

describe("files", () => {
  beforeEach(() => signIn());
  const upload = (): Answer => [
    200,
    {
      ...{ fileId: "f", method: "PUT", endsAt: 1 },
      url: `${address}/${LINK}`,
      headers: { "content-type": "video/mp4", "x-goog-if": "0" },
    },
  ];
  const local = (name: string, text = "film") => {
    fs.writeFileSync(path.join(home, name), text);
    return path.join(home, name);
  };

  it("go up before the message that takes them", async () => {
    answers = { upload: [upload()], start: [[200, STARTED]] };
    await run("start", "x", "--file", local("a.mp4"), "--file", local("b.txt"));
    expect(methods()).toEqual(["upload", "upload", "start"]);
    expect(asked[0]!.body).toEqual({
      ...{ name: "a.mp4", size: 4, type: "video/mp4" },
      requestId: expect.stringMatching(/^[0-9a-f]{32}$/),
    });
    expect(asked[1]!.body.requestId).not.toBe(asked[0]!.body.requestId);
    expect(asked[2]!.body.files).toEqual(["f", "f"]);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.bytes).toBe("film");
    expect(sent[0]!.headers).toMatchObject({
      ...{ "content-type": "video/mp4", "x-goog-if": "0" },
      "content-length": "4",
    });
    // Whoever has the address may write there: it needs no key, and gets none.
    expect(sent[0]!.headers.authorization).toBeUndefined();
  });

  it("are the same uploads when the call is repeated", async () => {
    answers = { upload: [upload()], start: ["hang up"] };
    const args = ["start", "x", "--file", local("a.mp4")];
    const { data } = await problem(...args);
    answers = { upload: [upload()], start: [[200, STARTED]] };
    const { request_id: id } = data as { request_id: string };
    await run(...args, "--request-id", id);
    const uploads = asked.filter(({ method }) => method === "upload");
    expect(uploads[1]!.body).toEqual(uploads[0]!.body);
    const starts = asked.filter(({ method }) => method === "start");
    expect(starts.at(-1)!.body).toEqual(starts[0]!.body);
  });

  it("are checked before anything goes out", async () => {
    const most = Array(21)
      .fill(["--file", local("a.mp4")])
      .flat();
    for (const wrong of [["--file", "/nope.mp4"], ["--file", home], most]) {
      const error = await problem("send", "c", "x", ...wrong);
      expect(error.exitCode).toBe(2);
    }
    expect(asked).toEqual([]);
  });

  it("try again after a break, and show no address when it fails", async () => {
    answers = {
      ...{ upload: [upload()], put: [[200, {}]] },
      start: [[200, STARTED]],
    };
    answers.put = ["hang up", [503, "busy"], [200, "ok"]];
    await run("start", "x", "--file", local("a.mp4"));
    expect(sent.map(({ bytes }) => bytes)).toEqual(["film", "film", "film"]);
    answers.put = [[403, `no: ${address}/${LINK}`]];
    const error = await problem("start", "x", "--file", local("a.mp4"));
    expect(error.message).toBe("a.mp4 could not be sent (HTTP 403).");
    expect(error.data).not.toHaveProperty("may_have_started");
  });

  it("come down to a place as with cp, and the link stays out of sight", async () => {
    answers = {
      file: [
        [
          200,
          {
            ...{ url: `${address}/${LINK}`, name: "film.mp4", size: 9 },
            ...{ type: "video/mp4", endsAt: 1 },
          },
        ],
      ],
    };
    const to = path.join(home, "film.mp4");
    const args = ["files", "w", "--get", "out/film.mp4", "--to", `${home}/`];
    expect(await json(...args)).toEqual({
      ...{ status: "copied", workspaceId: "w", path: "out/film.mp4" },
      ...{ to, size: 9 },
    });
    expect(fs.readFileSync(to, "utf8")).toBe("the bytes");
    answers.get = [[404, "gone"]];
    const error = await problem(...args);
    expect(error.message).toBe(
      "out/film.mp4 could not be copied: Download failed (HTTP 404).",
    );
    expect(fs.readFileSync(to, "utf8")).toBe("the bytes");
  });

  it("go into a workspace with --put, and say what they are called there", async () => {
    answers = {
      upload: [upload()],
      put: [
        // The bytes, then the call that brings them in.
        [200, "ok"],
        [
          200,
          { workspaceId: "w", files: [{ path: "uploads/a 2.mp4", size: 4 }] },
        ],
      ],
    };
    expect(await run("files", "w", "--put", local("a.mp4"))).toBe(
      "uploads/a 2.mp4\n",
    );
    expect(asked.at(-1)!.body).toEqual({
      ...{ workspaceId: "w", files: ["f"], requestId: expect.any(String) },
    });
  });

  it("say when a list is older than now", async () => {
    answers = {
      files: [
        [200, { workspaceId: "w", path: "", files: [{ path: "a" }], asOf: 1 }],
      ],
    };
    expect(await run("files", "w")).toBe("a\n");
    expect(shown()).toContain("Its computer is asleep");
  });
});

describe("images, videos, sound and 3D with the same sign-in", () => {
  const WEB = "https://app.videodraft.ai";
  /** What our own server gave, whatever it is called. */
  const signInToOurs = (is: object = { key: KEY, name: "Grok Bot" }) => {
    vi.stubEnv("VIDEODRAFT_AGENT_URL", undefined);
    save("agent-cloud.json", { version: 1, servers: { videodraft: is } });
  };
  const isNobody = async (...how: Parameters<typeof resolveAuth>) => {
    const auth = resolveAuth(...how);
    expect(auth.source).toBe("profile");
    await expect(auth.tokenProvider.getAccessToken()).rejects.toThrow();
  };

  it("works without another one, and its media is under its name", async () => {
    signInToOurs();
    const auth = resolveAuth({});
    expect(auth).toMatchObject({ source: "assistant", baseUrl: WEB });
    expect(auth.assistant).toBe("Grok Bot");
    expect(await auth.tokenProvider.getAccessToken()).toBe(KEY);
    // One from before the name was saved.
    signInToOurs({ key: KEY });
    expect(resolveAuth({}).source).toBe("assistant");
  });

  it("comes after a variable, a flag and `videodraft login`", async () => {
    signInToOurs();
    expect(resolveAuth({ token: "vd_mcp_flag" }).source).toBe("flag");
    await isNobody({ profile: "work" });
    vi.stubEnv("VIDEODRAFT_API_KEY", "vd_mcp_media");
    expect(resolveAuth({}).source).toBe("env");
    vi.stubEnv("VIDEODRAFT_API_KEY", undefined);
    save("config.json", {
      ...{ version: 1, current_profile: "default" },
      profiles: {
        default: { type: "pat", access_token: "vd_mcp_own", base_url: WEB },
      },
    });
    const { source, tokenProvider } = resolveAuth({});
    expect(source).toBe("profile");
    expect(await tokenProvider.getAccessToken()).toBe("vd_mcp_own");
  });

  it("goes to our web app only, and one of a test server to an address with a name", async () => {
    signInToOurs();
    await isNobody({ baseUrl: "https://elsewhere.example" });
    vi.stubEnv("VIDEODRAFT_BASE_URL", "http://127.0.0.1:1");
    await isNobody({});
    vi.stubEnv("VIDEODRAFT_BASE_URL", undefined);
    vi.stubEnv("VIDEODRAFT_AGENT_URL", address);
    signIn();
    await isNobody({});
    await isNobody({ baseUrl: WEB });
    const { source } = resolveAuth({ baseUrl: "http://127.0.0.1:1" });
    expect(source).toBe("assistant");
  });

  it("isn't for a chat of the app", async () => {
    signInToOurs();
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "ade-chat:c");
    await isNobody({});
  });

  it("refused, it says why: no media, signed out, or nobody knows", async () => {
    signIn();
    const { tokenProvider } = resolveAuth({ baseUrl: "http://127.0.0.1:1" });
    const refused = () =>
      tokenProvider.onUnauthorized!(KEY).then(
        () => expect.unreachable("it should have failed"),
        (error: CliError) => error,
      );
    answers = {
      me: [
        [200, { ...ABOUT, media: false }],
        [200, { ...ABOUT, media: true }],
        no(401, "signed_out", "Sign in with `videodraft agent login --cloud`."),
      ],
    };
    const off = await refused();
    expect(off).toMatchObject({ exitCode: 5, data: { reason: "media_off" } });
    expect(off.hint).toContain("Make media itself");
    expect(off.hint).toContain("videodraft agent start");
    expect((await refused()).message).toContain("Try again");
    expect(saved()).toEqual({ [address]: { key: KEY } });
    expect((await refused()).exitCode).toBe(3);
    expect(saved()).toEqual({});
  });

  it("`agent about` says whether it does", async () => {
    signIn();
    for (const [media, said] of [
      [true, "makes images, videos, sound and 3D itself"],
      [false, "only through agents"],
    ] as const) {
      answers = { me: [[200, { ...ABOUT, media }]] };
      expect(await run("about")).toContain(said);
    }
    answers = { me: [[200, ABOUT]] };
    expect(await run("about")).not.toContain("Media");
  });
});
