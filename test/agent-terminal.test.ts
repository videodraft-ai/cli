import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAgentCommands } from "../src/commands/agent.js";
import { CliError } from "../src/core/errors.js";
import { canAskApp } from "../src/core/mac-app.js";

/** `videodraft agent` in the person's own terminal: the app's door is a socket file. */
interface Asked {
  url: string;
  key: unknown;
  body: Record<string, any>;
}
type Answer = [status: number, body: object];

/** The app is on a Mac. Windows has no socket files that Node can open. */
const isWindows = process.platform === "win32";
const KEY = "vdt_the-key";
const ALLOWED: Answer = [
  200,
  { ok: true, result: { key: KEY, id: "r", name: "iTerm2" } },
];
const said = (result: object): Answer => [200, { ok: true, result }];
const refused = (status: number, error: string): Answer => [
  status,
  { ok: false, error },
];
const UNKNOWN = refused(401, "This terminal is not allowed to use VideoDraft.");

let home: string;
let folder: string;
let asked: Asked[];
/** Of the door, one after the other; the last one stays. */
let answers: Answer[];
let app: http.Server;
let stdout: string[];
let stderr: string[];

const keyFile = () => path.join(home, "config", "videodraft", "agent.json");
const saved = () => JSON.parse(fs.readFileSync(keyFile(), "utf8"));
function save(key: string, of = folder): void {
  fs.mkdirSync(path.dirname(keyFile()), { recursive: true });
  fs.writeFileSync(
    keyFile(),
    JSON.stringify({ version: 1, apps: { [of]: { key } } }),
  );
}
const open = () =>
  new Promise<void>((done) =>
    app.listen(path.join(folder, "terminal.sock"), done),
  );
const close = () => new Promise((done) => app.close(done));

beforeEach(async () => {
  home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vdt-")));
  folder = path.join(home, "app");
  fs.mkdirSync(folder);
  asked = [];
  answers = [];
  stdout = [];
  stderr = [];
  app = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const key = request.headers["x-videodraft-terminal-key"];
    asked.push({ url: request.url!, key, body: JSON.parse(body) });
    // Like the door, which wants a key before it reads anything.
    const [status, answer] =
      request.url === "/ask" && !key
        ? UNKNOWN
        : answers.length > 1
          ? answers.shift()!
          : (answers[0] ?? said({}));
    response.statusCode = status;
    response.end(JSON.stringify(answer));
  });
  await open();
  for (const name of [
    ...["VIDEODRAFT_BRIDGE_URL", "VIDEODRAFT_BRIDGE_SECRET"],
    ...["VIDEODRAFT_SESSION_SCOPE", "VIDEODRAFT_CONFIG_DIR"],
  ])
    vi.stubEnv(name, undefined);
  vi.stubEnv("VIDEODRAFT_APP_DATA", folder);
  vi.stubEnv("XDG_CONFIG_HOME", path.join(home, "config"));
  vi.stubEnv("TERM_PROGRAM", "iTerm.app");
  vi.spyOn(process, "cwd").mockReturnValue(home);
  vi.stubEnv("PWD", home);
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
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  app.closeAllConnections();
  if (app.listening) await close();
  fs.rmSync(home, { recursive: true, force: true });
});

async function run(...args: string[]): Promise<string> {
  stdout.length = 0;
  stderr.length = 0;
  const program = new Command();
  program.option("--json").option("--wait-interval <d>").exitOverride();
  registerAgentCommands(program);
  await program.parseAsync(["agent", ...args], { from: "user" });
  return stdout.join("");
}
const problem = async (...args: string[]): Promise<CliError> =>
  run(...args).then(
    () => expect.unreachable("it should have failed"),
    (error) => error,
  );
const shown = () => stderr.join("");

describe.skipIf(isWindows)("agent login", () => {
  it("shows the number that the app shows, and keeps the key for the person alone", async () => {
    answers = [ALLOWED];
    expect(await run("login")).toBe("");
    const { url, key, body } = asked.at(-1)!;
    expect([url, key]).toEqual(["/login", undefined]);
    expect(body).toEqual({
      code: expect.stringMatching(/^\d{4}$/),
      app: "iTerm.app",
    });
    expect(shown()).toContain(`the same number: ${body.code}\n`);
    expect(shown()).toContain("Allowed");
    expect(shown()).not.toContain(KEY);
    expect(saved()).toEqual({ version: 1, apps: { [folder]: { key: KEY } } });
    expect(fs.statSync(keyFile()).mode & 0o777).toBe(0o600);
    expect(fs.statSync(path.dirname(keyFile())).mode & 0o777).toBe(0o700);
    expect(fs.readdirSync(path.dirname(keyFile()))).toEqual(["agent.json"]);
    expect(JSON.stringify(process.env)).not.toContain(KEY);
  });

  it("with --json the number is still there to compare, and the answer is only JSON", async () => {
    answers = [ALLOWED];
    expect(JSON.parse(await run("login", "--json"))).toEqual({
      ...{ allowed: true, already: false },
    });
    expect(shown()).toContain(asked.at(-1)!.body.code);
    expect(stdout.join("")).not.toContain(KEY);
  });

  it("asks nobody twice, and asks again when the app has forgotten the key", async () => {
    save(KEY);
    expect(JSON.parse(await run("login", "--json"))).toEqual({
      ...{ allowed: true, already: true },
    });
    expect(asked.map(({ url }) => url)).toEqual(["/ask"]);
    save("vdt_old");
    answers = [UNKNOWN, ALLOWED];
    await run("login");
    expect(asked.map(({ url }) => url)).toEqual(["/ask", "/ask", "/login"]);
    expect(saved().apps[folder].key).toBe(KEY);
  });

  it.each([
    [403, "It was not allowed in the app."],
    [408, "Nobody answered in the app."],
    [409, "VideoDraft already asks about another terminal."],
  ])("keeps nothing after a no (%i)", async (status, why) => {
    answers = [refused(status, why)];
    const error = await problem("login");
    expect([error.message, error.exitCode]).toEqual([why, 1]);
    expect(fs.existsSync(keyFile())).toBe(false);
  });

  it("gives the right back when the key can't be kept", async () => {
    fs.mkdirSync(path.join(home, "config"));
    fs.writeFileSync(path.join(home, "config", "videodraft"), "no folder");
    answers = [ALLOWED, said({})];
    await problem("login");
    expect(asked.at(-1)).toMatchObject({ url: "/logout", key: KEY });
  });

  it("says how to open the app when it isn't running, before it shows a number", async () => {
    await close();
    for (const command of [["login"], ["list"]]) {
      if (command[0] === "list") save(KEY);
      const error = await problem(...command);
      expect(error.message).toContain("isn't open on this Mac");
      expect(error.hint).toContain("open -a VideoDraft");
      expect(error.data).toEqual({ reason: "app_closed" });
    }
    expect(shown()).toBe("");
  });

  it("is for no chat, and a chat never uses the person's key", async () => {
    save(KEY);
    vi.stubEnv("VIDEODRAFT_SESSION_SCOPE", "ade-chat:c1");
    for (const command of ["login", "logout"]) {
      const error = await problem(command);
      expect(error.message).toContain("for the person's own terminals");
      expect(error.exitCode).toBe(2);
    }
    const error = await problem("start", "Cut it");
    expect(error.message).toContain("has no key");
    expect(canAskApp()).toBe(false);
    expect(asked).toEqual([]);
    expect(saved().apps[folder].key).toBe(KEY);
  });
});

describe.skipIf(isWindows)("agent logout", () => {
  it("ends the right in the app and deletes the key", async () => {
    save(KEY);
    answers = [said({ removed: true })];
    await run("logout");
    expect(asked).toMatchObject([{ url: "/logout", key: KEY }]);
    expect(saved().apps).toEqual({});
    expect(shown()).toContain("can't use the app any more");
    await run("logout");
    expect(asked).toHaveLength(1);
    expect(shown()).toContain("No terminal of yours was allowed");
  });

  it("deletes the key also while the app is closed, and says what stays", async () => {
    save(KEY);
    await close();
    expect(JSON.parse(await run("logout", "--json"))).toEqual({
      ...{ allowed: false, app_told: false },
    });
    expect(saved().apps).toEqual({});
  });
});

describe.skipIf(isWindows)("a terminal that is allowed", () => {
  beforeEach(() => save(KEY));

  it("sends its key and where it is, up to the mark of the app's workspace", async () => {
    answers = [said({ chats: [] })];
    await run("list");
    expect(asked[0]).toEqual({
      ...{ url: "/ask", key: KEY },
      body: { op: "ade_list_chats", args: { cwd: home, pwd: home } },
    });
    fs.mkdirSync(path.join(home, "work", ".context"), { recursive: true });
    fs.mkdirSync(path.join(home, "work", "src", "app"), { recursive: true });
    fs.writeFileSync(
      path.join(home, "work", ".context", ".workspace-id"),
      "w1\n",
    );
    const cwd = path.join(home, "work", "src", "app");
    vi.mocked(process.cwd).mockReturnValue(cwd);
    await run("list");
    expect(asked[1]!.body.args).toEqual({
      ...{ cwd, pwd: home, cwdWorkspaceId: "w1" },
    });
  });

  it("has to log in first, and again when its right was removed", async () => {
    answers = [UNKNOWN];
    let error = await problem("list");
    expect(error.message).toContain("not allowed to use the VideoDraft app");
    expect(error.hint).toContain("`videodraft agent login`");
    expect(saved().apps).toEqual({});
    error = await problem("list");
    expect(error.message).toBe(
      "This terminal may not use the VideoDraft app yet.",
    );
    expect(error.hint).toContain("`videodraft login`");
    expect([error.exitCode, error.data]).toEqual([
      3,
      { reason: "not_allowed" },
    ]);
    expect(asked).toHaveLength(1);
  });

  it("keeps the keys of two copies of the app apart", async () => {
    const other = path.join(home, "other-app");
    save("vdt_other", other);
    expect(canAskApp()).toBe(false);
    answers = [ALLOWED];
    await run("login");
    expect(saved().apps).toEqual({
      ...{ [other]: { key: "vdt_other" }, [folder]: { key: KEY } },
    });
  });

  it("has one key for the app's own terminals and all others", async () => {
    vi.stubEnv("VIDEODRAFT_CONFIG_DIR", path.join(folder, "videodraft-cli"));
    expect(canAskApp()).toBe(true);
    // A config folder of the person's own choice counts.
    vi.stubEnv("VIDEODRAFT_CONFIG_DIR", path.join(home, "mine"));
    expect(canAskApp()).toBe(false);
    answers = [ALLOWED];
    await run("login");
    expect(fs.existsSync(path.join(home, "mine", "agent.json"))).toBe(true);
  });

  it("asks again with the same id when the app gave no answer in time", async () => {
    answers = [
      refused(504, "The app didn't answer in time."),
      said({ chatId: "c", workspaceId: "w", workspaceName: "Trailer" }),
    ];
    expect(await run("start", "Cut it")).toContain("Trailer");
    const ids = asked.map(({ body }) => body.args.requestId);
    expect(ids).toEqual([ids[0], ids[0]]);
  });

  it("says commands where the app names an agent's tools", async () => {
    for (const [app, here] of [
      [
        "unknown chat; use list_chats or search_transcripts",
        "unknown chat; use `videodraft agent list`",
      ],
      [
        "unknown workspace; use ade_list_workspaces",
        "unknown workspace; use `videodraft agent list --workspaces`",
      ],
      [
        "that chat is running; stop it first (stop_chat)",
        "that chat is running; stop it first (`videodraft agent stop <chat>`)",
      ],
    ] as const) {
      answers = [refused(500, app)];
      expect((await problem("send", "c", "Go on")).message).toBe(here);
    }
    answers = [
      said({
        ...{ state: "finished", answer: "Done." },
        note: "The answer is longer. Read the rest with read_chat.",
      }),
    ];
    await run("result", "c");
    expect(shown()).toContain("Read the rest in the app.");
  });

  it("speaks to the person", async () => {
    answers = [said({ state: "needs-you", workspaceName: "Trailer" })];
    await run("result", "c");
    expect(shown()).toContain("Needs you (Trailer)");
    expect(process.exitCode).toBe(5);
  });
});

describe.skipIf(isWindows)("what a terminal names", () => {
  const projects = [
    { id: "p1", name: "Harbor", path: "/a/harbor" },
    { id: "p2", name: "Notes", path: "/a/notes" },
    { id: "p3", name: "notes", path: "/b/notes" },
  ];
  const id = "0b9d5a52-3a0e-4c4e-9a43-6d2f5a0c7b11";
  const ids = () => asked.map(({ body }) => body.args.projectId);
  beforeEach(() => save(KEY));

  it("a project by its name or its id", async () => {
    for (const [wanted, sent] of [
      ["harbor", "p1"],
      ["p2", "p2"],
      [id, id],
    ] as const) {
      asked.length = 0;
      answers = [said({ projects }), said({ chatId: "c" })];
      if (wanted === id) answers.shift();
      await run("start", "Cut it", "--project", wanted);
      expect(ids().at(-1)).toBe(sent);
      expect(asked).toHaveLength(wanted === id ? 1 : 2);
    }
  });

  it("says which there are when the name fits none or several", async () => {
    answers = [said({ projects })];
    let error = await problem("list", "--project", "Film");
    expect([error.message, error.exitCode]).toEqual([
      'There is no project "Film".',
      2,
    ]);
    expect(error.hint).toContain("Harbor, Notes, notes");
    error = await problem("start", "Cut it", "--project", "Notes");
    expect(error.hint).toContain("p2 (/a/notes), p3 (/b/notes)");
    expect(ids()).toEqual([undefined, undefined]);
  });

  it("a file's place as with cp", async () => {
    fs.mkdirSync(path.join(home, "Movies"));
    answers = [said({ status: "copied", to: "x" })];
    const at = (...parts: string[]) => path.join(home, ...parts);
    const here = path.resolve(".");
    for (const [to, place] of [
      [undefined, path.join(here, "film.mp4")],
      [at("Movies"), at("Movies", "film.mp4")],
      [at("cut.mp4"), at("cut.mp4")],
      [`${at("new")}/`, at("new", "film.mp4")],
    ]) {
      await run(
        ...["files", "w", "--get", "out/film.mp4"],
        ...(to ? ["--to", to] : []),
      );
      expect(asked.at(-1)!.body.args.to).toBe(place);
    }
  });
});
