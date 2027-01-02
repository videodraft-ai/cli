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
const ID = "0b9d5a52-3a0e-4c4e-9a43-6d2f5a0c7b11";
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
        "unknown chat; use `videodraft agent list` or `videodraft agent search`",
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
    expect(shown()).toContain(
      "Read the rest with `videodraft agent read <chat>`.",
    );
  });

  it("speaks to the person", async () => {
    answers = [said({ state: "needs-you", workspaceName: "Trailer" })];
    await run("result", "c");
    expect(shown()).toContain("Needs you (Trailer)");
    expect(process.exitCode).toBe(5);
  });

  it("names the chat that waits, and how to open it", async () => {
    answers = [
      said({
        ...{ state: "needs-you", why: "approval", chatId: "c", on: "here" },
        ...{ chatTitle: "Cut the trailer", workspaceName: "Trailer" },
        detail: "It wants to run a command.",
      }),
    ];
    await run("wait", "c");
    expect(shown()).toContain(
      'Needs you ("Cut the trailer", Trailer, this Mac)',
    );
    expect(shown()).toContain("videodraft agent show c");
    expect(process.exitCode).toBe(5);
  });

  it("opens a chat in the app", async () => {
    answers = [said({ status: "shown", chatId: "c", chatTitle: "Trailer" })];
    expect(await run("show", "c")).toBe("Trailer: shown\n");
    expect(asked[0]!.body).toMatchObject({
      op: "ade_show_chat",
      args: { chatId: "c" },
    });
  });

  it("lists the projects with their place, and only there when asked", async () => {
    answers = [
      said({
        projects: [{ id: "p1", name: "Site", path: "/a/site" }],
        cloudProjects: [{ id: "cloud:p2", name: "Film", repo: "maya/film" }],
      }),
    ];
    const text = await run("projects");
    expect(text).toMatch(/this Mac +Site +\/a\/site +p1/);
    expect(text).toMatch(/cloud +Film +maya\/film +cloud:p2/);
    expect(
      JSON.parse(await run("projects", "--on", "cloud", "--json")).projects,
    ).toEqual([
      { id: "cloud:p2", name: "Film", repo: "maya/film", on: "cloud" },
    ]);
    answers = [
      said({
        on: "Mac mini",
        workspaces: [],
        projects: [{ id: "mac:m1:p1", name: "Shop" }],
        note: "Some are not shown to you.",
      }),
    ];
    expect(await run("projects", "--on", "Mac mini")).toContain("mac:m1:p1");
    expect(shown()).toContain("Some are not shown to you.");
  });

  it("makes a project once, also when the answer got lost", async () => {
    const made = said({
      ...{ status: "created", projectId: "p9", projectName: "Launch site" },
      ...{ on: "here", path: "/a/launch-site" },
    });
    answers = [refused(504, "The app didn't answer in time."), made];
    const text = await run("project", "create", "Launch", "site");
    expect(text).toContain("Launch site (this Mac)");
    expect(text).toContain("p9");
    expect(shown()).toContain('videodraft agent start "<task>" --project p9');
    expect(asked.map(({ body }) => body.op)).toEqual([
      ...["ade_create_project", "ade_create_project"],
    ]);
    const [first, second] = asked.map(({ body }) => body.args);
    expect(first).toMatchObject({ name: "Launch site" });
    expect(first!.requestId).toMatch(/^[\w-]{8,100}$/);
    expect(second!.requestId).toBe(first!.requestId);
  });

  it("never takes the project that has the name already", async () => {
    answers = [
      refused(
        409,
        'There is a project called "Site" on this Mac already: p1. Take another name, or work in that one.',
      ),
    ];
    const error = await problem("project", "create", "Site");
    expect([error.message, error.exitCode]).toEqual([
      expect.stringContaining("p1"),
      1,
    ]);
    expect(asked).toHaveLength(1);
    expect((await problem("project", "create", " ")).exitCode).toBe(2);
    expect(asked).toHaveLength(1);
  });

  it("reads and searches the chats of this Mac", async () => {
    const turn = { index: 3, startedAt: 1_790_000_000_000, tools: [] };
    answers = [
      said({
        ...{ chatId: "c", title: "Login", workspaceName: "Trailer" },
        ...{ on: "here", nextCursor: "3" },
        turns: [{ ...turn, user: "Fix it", assistant: "Fixed in auth.ts" }],
      }),
    ];
    const text = await run("read", "c", "--limit", "1");
    expect(text).toContain("#3  The person");
    expect(text).toContain("Fixed in auth.ts");
    expect(shown()).toContain("Login (Trailer, this Mac)");
    expect(shown()).toContain("Older ones: --cursor 3");
    expect(asked[0]!.body).toMatchObject({
      ...{ op: "ade_read_chat", args: { chatId: "c", limit: 1 } },
    });
    answers = [
      said({
        hits: [
          {
            ...{ chatId: "c", chatTitle: "Login", workspaceName: "Trailer" },
            snippets: [{ turnIndex: 3, snippet: "…fixed in\n auth.ts…" }],
          },
        ],
      }),
    ];
    expect(await run("search", "auth", "--days", "7")).toContain(
      "Login (Trailer)\n  #3 …fixed in auth.ts…\n  videodraft agent read c",
    );
    expect(asked[1]!.body).toMatchObject({
      op: "ade_search_transcripts",
      args: { query: "auth", sinceDays: 7 },
    });
  });

  it("says what helps where the app has no answer for a terminal", async () => {
    for (const args of [
      ["project", "create", "--repo", "a/b"],
      ["list", "--mine"],
      ["start", "Cut it", "--then-sleep"],
    ]) {
      const error = await problem(...args);
      expect([error.exitCode, error.hint], args.join(" ")).toEqual([
        2,
        expect.stringContaining(
          "Run `videodraft login` first, and add --cloud",
        ),
      ]);
    }
    expect(asked).toEqual([]);
  });

  it("shows what waits for an answer, with its id and the choices", async () => {
    const ask = {
      ...{ id: "k1", kind: "question", text: "Which light?" },
      questions: [
        {
          ...{ key: "light", question: "Which light?" },
          options: [{ label: "Dusk" }, { label: "Dawn" }],
        },
      ],
      takes: ["answers", "deny"],
    };
    const command = `videodraft agent answer c k1 --text "<answer>"   or --deny`;
    answers = [
      said({
        ...{ chatId: "c", workspaceName: "Trailer", on: "here" },
        ...{ state: "needs-you", why: "answer", asks: [ask] },
      }),
    ];
    await run("result", "c");
    expect(process.exitCode).toBe(5);
    expect(shown()).toContain("light: Which light? (Dusk | Dawn)");
    expect(shown()).toContain(command);
    answers = [
      said({
        ...{ chatId: "c", title: "Login", on: "here", runStatus: "working" },
        ...{ turns: [], asks: [ask] },
      }),
    ];
    await run("read", "c");
    expect(shown()).toContain(command);
  });

  it("answers a card of this Mac once, also when the answer got lost", async () => {
    answers = [
      refused(504, "The app didn't answer in time."),
      said({ chatId: "c", askId: "k1", status: "answered" }),
    ];
    expect(await run("answer", "c", "k1", "--text", "Dusk")).toBe(
      "Answered.\n",
    );
    expect(asked).toHaveLength(2);
    const [first, second] = asked.map(({ body }) => body);
    expect(first).toMatchObject({
      op: "ade_answer_chat",
      args: { chatId: "c", askId: "k1", text: "Dusk" },
    });
    expect(second!.args.requestId).toBe(first!.args.requestId);
    answers = [said({ chatId: "c", askId: "k2", status: "denied" })];
    await run("answer", "c", "k2", "--deny", "--text", "Too dear");
    expect(asked.at(-1)!.body.args).toMatchObject({
      ...{ decision: "deny", text: "Too dear" },
    });
    answers = [
      refused(
        400,
        "Say the answer: `text`, or `answers` with one for each question.",
      ),
      said({
        ...{ chatId: "c", askId: "k3", status: "denied" },
        note: "Tell it why with `send`.",
      }),
    ];
    expect((await problem("answer", "c", "k3", "--allow")).message).toBe(
      "Say the answer: `--text`, or `--answer` with one for each question.",
    );
    await run("answer", "c", "k3", "--deny");
    expect(shown()).toContain("Tell it why with `videodraft agent send`.");
  });

  it("says how a project of this Mac is doing", async () => {
    const chat = { workspaceId: "w1", workspaceName: "Trailer", on: "here" };
    answers = [
      said({
        projects: [{ id: "p1", name: "Site", repo: "a/site", path: "/a/site" }],
      }),
      said({
        project: {
          ...{ id: "p1", name: "Site", source: "github", on: "here" },
          ...{ repos: ["a/site"], workspaceCount: 2, working: 1, waiting: 1 },
        },
        workspaces: [
          {
            ...{ id: "w1", name: "Trailer", state: "ready", waiting: 1 },
            git: {
              ...{ branch: "login", base: "main", repo: "a/site", pr: null },
              ...{ uncommitted: 1, unpushed: 0, ahead: 2 },
            },
          },
        ],
        ...{ more: 1, archived: 0 },
        working: [{ ...chat, id: "c1", title: "Build", runStatus: "working" }],
        waiting: [
          {
            ...chat,
            id: "c2",
            title: "Ask",
            runStatus: "working",
            needs: "answer",
          },
        ],
        recent: [],
      }),
    ];
    const text = await run("project", "show", "Site");
    expect(asked.at(-1)!.body).toMatchObject({
      ...{ op: "ade_project_overview", args: { projectId: "p1" } },
    });
    for (const part of [
      "Site (this Mac)",
      "a/site",
      "1 working, 1 waiting",
      "1 file not committed, 2 commits ahead of main",
    ])
      expect(text).toContain(part);
    expect(text).toMatch(/needs an answer +Ask/);
    expect(shown()).toContain("1 more workspace:");
    const json = JSON.parse(await run("project", "show", ID, "--json"));
    expect([json.working[0].state, json.waiting[0].state]).toEqual([
      ...["working", "needs-you"],
    ]);
  });

  it("shows what changed in a workspace of this Mac", async () => {
    const git = { branch: "login", base: "main", repo: null, pr: null };
    answers = [
      said({
        ...{ workspaceId: "w", on: "here" },
        git: { ...git, uncommitted: 1, unpushed: 0, ahead: 0 },
        files: [{ path: "notes.md", status: "modified", added: 1, removed: 0 }],
      }),
    ];
    expect(await run("changes", "w")).toMatch(/M +notes\.md +1 +0/);
    await run("changes", "w", "notes.md");
    expect(asked.map(({ body }) => [body.op, body.args.path])).toEqual([
      ["ade_workspace_changes", undefined],
      ["ade_workspace_changes", "notes.md"],
    ]);
  });

  it("names the other sign-in for what is not on this Mac", async () => {
    answers = [refused(409, "That is not on this Mac. This works here only.")];
    for (const args of [
      ["changes", "w"],
      ["answer", "mac:m1:c", "k", "--allow"],
      ["queue", "mac:m1:c", "--pause"],
      ["project", "show", ID],
    ])
      expect((await problem(...args)).hint, args.join(" ")).toBe(
        "Run `videodraft login` first, and add --cloud then.",
      );
    answers = [
      refused(
        409,
        "That is in the cloud, and this only works for what is on this Mac.",
      ),
    ];
    expect((await problem("queue", "c", "--resume")).hint).toContain("--cloud");
  });

  it("tells what a chat does from how far its workspace is", async () => {
    const workspace = { on: "here", state: "ready", chatCount: 2 };
    answers = [
      said({
        workspaces: [
          {
            ...{ ...workspace, id: "w1", name: "Trailer" },
            ...{ derivedStatus: "done", working: 1, waiting: 0 },
          },
          {
            ...{ ...workspace, id: "w2", name: "Docs" },
            ...{ derivedStatus: "in-review", working: 0, waiting: 0 },
          },
        ],
      }),
    ];
    const text = await run("list", "--workspaces");
    expect(text).toMatch(/STATE.*CHATS NOW +PROGRESS +WORKSPACE/);
    expect(text).toMatch(/ready .*Trailer.* 1 working +done +w1/);
    expect(text).toMatch(/ready .*Docs.* in review +w2/);
    answers = [
      said({
        chats: [
          { id: "a", runStatus: "working", needs: "answer" },
          { id: "b", runStatus: "idle", queuePaused: true, queuedCount: 2 },
          { id: "c", runStatus: "idle", queuedCount: 0 },
        ],
        nextCursor: null,
      }),
    ];
    const { chats } = JSON.parse(await run("list", "--json"));
    expect(chats.map(({ state }: { state: string }) => state)).toEqual([
      ...["needs-you", "paused", "idle"],
    ]);
  });

  it("holds the messages that wait in a chat, and goes on with them", async () => {
    answers = [said({ chatId: "c", status: "paused", paused: true })];
    expect(await run("queue", "c", "--pause")).toBe("It is on hold.\n");
    answers = [said({ chatId: "c", status: "resumed", paused: false })];
    expect(await run("queue", "c", "--resume")).toBe("It goes on.\n");
    expect(asked.map(({ body }) => [body.op, body.args.action])).toEqual([
      ["ade_manage_chat_queue", "pause"],
      ["ade_manage_chat_queue", "resume"],
    ]);
    expect((await problem("queue", "c", "--pause", "--resume")).exitCode).toBe(
      2,
    );
    answers = [refused(409, "Pass the queuedId of one queued message.")];
    for (const flag of ["--pause", "--resume"])
      expect((await problem("queue", "c", flag)).data).toMatchObject({
        reason: "old_app",
      });
  });

  it("looks after the messages that wait in a chat", async () => {
    const waiting = { queuedId: "q1", position: 2, preview: "Then the docs" };
    answers = [said({ chatId: "c", messages: [waiting], others: 1 })];
    expect(await run("queue", "c")).toContain("Then the docs");
    expect(shown()).toContain("1 more waits there from others.");
    answers = [said({ queuedId: "q1", message: "Then the docs, all." })];
    expect(await run("queue", "c", "--read", "q1")).toBe(
      "Then the docs, all.\n",
    );
    answers = [said({ queuedId: "q1" })];
    await run("queue", "c", "--edit", "q1", "--text", "Only the README");
    await run("queue", "c", "--remove", "q1");
    expect(
      asked.map(({ body: { args } }) => [
        args.action,
        args.queuedId,
        args.message,
      ]),
    ).toEqual([
      ["list", undefined, undefined],
      ["read", "q1", undefined],
      ["edit", "q1", "Only the README"],
      ["delete", "q1", undefined],
    ]);
    for (const wrong of [
      ["--read", "q1", "--remove", "q1"],
      ["--edit", "q1"],
      ["--text", "x"],
    ])
      expect((await problem("queue", "c", ...wrong)).exitCode).toBe(2);
    expect(asked).toHaveLength(4);
  });

  it("says who asks, and with what it would work", async () => {
    answers = [
      said({
        app: { version: "0.31.0", signedIn: true, privateMode: false },
        as: { kind: "terminal", name: "iTerm2" },
        places: { here: true, cloud: true, macs: ["Mac mini"] },
        ...{ projects: 4, agents: ["Claude", "Codex"], model: "opus" },
      }),
    ];
    const text = await run("about");
    for (const part of [
      'your terminal "iTerm2"',
      "the VideoDraft app 0.31.0 on this Mac",
      'here, cloud, "Mac mini"',
      "4 on this Mac",
      "Claude, Codex",
    ])
      expect(text).toContain(part);
    answers = [
      said({
        models: [
          {
            ...{ id: "opus", label: "Opus", efforts: ["low", "high"] },
            ...{ defaultEffort: "high", pays: "plan", default: true },
          },
          { id: "vd", label: "VD Code", efforts: [], pays: "credits" },
        ],
      }),
    ];
    const models = await run("models");
    expect(models).toMatch(/opus \(the usual one\).*low high\*.*own plan/);
    expect(models).toMatch(/vd +VD Code +credits/);
    // The app doesn't say how its agents ask.
    expect(models).not.toContain("ASKS WITH");
  });

  it("says which model, effort and mode an agent got", async () => {
    answers = [
      said({
        ...{ chatId: "c", workspaceId: "w", workspaceName: "Trailer" },
        ...{ model: "opus", effort: "high", permission: "ask" },
      }),
    ];
    expect(await run("start", "Cut it")).toContain("opus, high effort, ask");
    await run("send", "c", "Go on");
    expect(shown()).toContain("(opus, high effort, ask)");
  });

  it("says that the app is too old instead of a word that nobody knows", async () => {
    answers = [refused(500, "unknown sidecar op: ade_create_project")];
    for (const args of [
      ["project", "create", "Site"],
      ["show", "c"],
      ["queue", "c"],
      ["read", "c"],
      ["search", "x"],
      ["models"],
      ["about"],
      ["answer", "c", "k", "--allow"],
      ["changes", "w"],
      ["project", "show", ID],
    ]) {
      const error = await problem(...args);
      expect(error.message).toBe(
        "VideoDraft on this Mac is older than this command.",
      );
      expect([error.exitCode, error.data]).toMatchObject([
        1,
        { reason: "old_app" },
      ]);
      expect(error.hint).toContain("Update the app");
    }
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
