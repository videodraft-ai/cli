import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  chatState,
  registerAgentCommands,
  workspaceState,
} from "../src/commands/agent.js";
import { CATALOG } from "../src/catalog/index.js";
import { CliError } from "../src/core/errors.js";
import { buildProgram } from "../src/program.js";

/** The app's side: what it was asked, and what it says to each request in turn. */
interface Asked {
  op: string;
  args: Record<string, any>;
}
type Answer = object | string | "hang up" | "gone" | "silence" | number;
const HANG_UP = "hang up";
/** It answers nothing and is closed from then on. */
const GONE = "gone";
const SILENCE = "silence";

let asked: Asked[];
let answers: Answer[];
let keys: unknown[];
let app: http.Server;
let stdout: string[];
let stderr: string[];

beforeEach(async () => {
  asked = [];
  answers = [];
  keys = [];
  stdout = [];
  stderr = [];
  app = http.createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    expect([request.method, request.url]).toEqual(["POST", "/browser"]);
    keys.push(request.headers["x-videodraft-bridge-secret"]);
    asked.push(JSON.parse(body));
    const answer = answers.length > 1 ? answers.shift()! : (answers[0] ?? {});
    if (answer === SILENCE) return;
    if (answer === GONE) app.close();
    if (answer === HANG_UP || answer === GONE)
      return void request.socket.destroy();
    if (typeof answer === "number") {
      response.statusCode = answer;
      return void response.end("unauthorized\n");
    }
    const refused = typeof answer === "string";
    response.statusCode = refused ? 500 : 200;
    response.end(
      JSON.stringify(
        refused ? { ok: false, error: answer } : { ok: true, result: answer },
      ),
    );
  });
  await new Promise<void>((done) => app.listen(0, "127.0.0.1", done));
  const { port } = app.address() as AddressInfo;
  vi.stubEnv("VIDEODRAFT_BRIDGE_URL", `http://127.0.0.1:${port}`);
  vi.stubEnv("VIDEODRAFT_BRIDGE_SECRET", "the-key");
  vi.spyOn(process.stdout, "write").mockImplementation((text: any) => {
    stdout.push(String(text));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((text: any) => {
    stderr.push(String(text));
    return true;
  });
  process.exitCode = undefined;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  app.closeAllConnections();
  await new Promise((done) => app.close(done));
});

async function run(...args: string[]): Promise<string> {
  stdout.length = 0;
  const program = new Command();
  program
    .option("--json")
    .option("--wait-interval <d>")
    .option("--wait-timeout <d>")
    .exitOverride();
  registerAgentCommands(program);
  await program.parseAsync(["agent", ...args], { from: "user" });
  return stdout.join("");
}
const json = async (...args: string[]) =>
  JSON.parse(await run(...args, "--json"));
const problem = async (...args: string[]): Promise<CliError> =>
  run(...args).then(
    () => expect.unreachable("it should have failed"),
    (error) => error,
  );

const PROJECT = "0b9d5a52-3a0e-4c4e-9a43-6d2f5a0c7b11";
const TASK = { chatId: "c", workspaceId: "w", workspaceName: "Trailer" };

describe("asking the app", () => {
  it("says when the shell of a chat got no key, and asks nobody", async () => {
    vi.stubEnv("VIDEODRAFT_BRIDGE_SECRET", "");
    const error = await problem("list");
    expect(error.message).toContain("no key for the VideoDraft app");
    expect(error.hint).toContain("the app's own tools");
    expect([error.exitCode, error.data]).toEqual([1, { reason: "no_key" }]);
    expect(asked).toEqual([]);
  });

  it("gives the chat's key to the app on this Mac, and never to another address", async () => {
    await json("computers");
    expect(keys).toEqual(["the-key"]);
    vi.stubEnv("VIDEODRAFT_BRIDGE_URL", "http://example.com:80");
    expect((await problem("computers")).message).toContain("not on this Mac");
    vi.stubEnv("VIDEODRAFT_BRIDGE_URL", "http://127.0.0.1@example.com");
    expect((await problem("computers")).message).toContain("not on this Mac");
    expect(asked).toHaveLength(1);
  });

  it("passes on what the app says when it refuses", async () => {
    answers = ["workspace Trailer is archived"];
    const error = await problem("archive", "w");
    expect(error.message).toBe("workspace Trailer is archived");
    expect(error.exitCode).toBe(1);
  });

  it("says when the app was closed or started again", async () => {
    answers = [401];
    expect((await problem("list")).message).toContain("was started again");
    const { port } = app.address() as AddressInfo;
    await new Promise((done) => app.close(done));
    vi.stubEnv("VIDEODRAFT_BRIDGE_URL", `http://127.0.0.1:${port}`);
    const error = await problem("start", "Cut it");
    expect(error.message).toContain("doesn't answer");
    expect(error.hint).toBe("Send the chat a new message, then try again.");
    app = http.createServer();
    await new Promise<void>((done) => app.listen(0, "127.0.0.1", done));
  });
});

describe("agent list", () => {
  it("lists chats of one place, project and workspace", async () => {
    answers = [{ chats: [], nextCursor: null }];
    expect(
      await json(
        ...["list", "--on", "cloud", "--project", PROJECT, "--workspace", "w"],
        ...["--limit", "5", "--cursor", "n"],
      ),
    ).toEqual({ chats: [], nextCursor: null });
    expect(asked).toEqual([
      {
        op: "ade_list_chats",
        args: {
          ...{ on: "cloud", projectId: PROJECT, workspaceId: "w" },
          ...{ limit: 5, cursor: "n" },
        },
      },
    ]);
  });

  it("shows how each is doing and where it is", async () => {
    answers = [
      {
        chats: [
          {
            id: "a",
            title: "Cut",
            workspaceName: "Film",
            on: "here",
            runStatus: "working",
          },
          {
            id: "b",
            title: "Grade",
            workspaceName: "Film",
            on: "cloud",
            needs: "approval",
            runStatus: "working",
          },
        ],
      },
    ];
    const text = await run("list");
    expect(text).toMatch(/working +this Mac +Cut +Film +a *\n/);
    expect(text).toMatch(/needs an approval +cloud +Grade +Film +b *\n/);
    answers = [
      {
        workspaces: [
          {
            id: "w",
            name: "Film",
            on: "cloud",
            state: "ready",
            computer: "off",
            branch: "cut-2",
            chatCount: 2,
          },
        ],
      },
    ];
    expect(await run("list", "--workspaces", "--archived")).toMatch(
      /off +cloud +Film +cut-2 +2 +w *\n/,
    );
    expect(asked.at(-1)).toEqual({
      op: "ade_list_workspaces",
      args: { includeArchived: true },
    });
  });

  it("knows every state", () => {
    expect(chatState({ needs: "sign-in" })).toBe("needs a sign-in");
    expect(chatState({ runStatus: "idle", failed: true })).toBe("failed");
    expect(chatState({ runStatus: "idle", queuedCount: 1 })).toBe("waiting");
    expect(chatState({ queuePaused: true, queuedCount: 1 })).toBe("paused");
    expect(chatState({ runStatus: "idle", queuedCount: 0 })).toBe("idle");
    expect(workspaceState({ state: "archived", computer: "off" })).toBe(
      "archived",
    );
    expect(workspaceState({ state: "ready", needs: "credits" })).toBe(
      "needs credits",
    );
    expect(workspaceState({ state: "ready" })).toBe("ready");
  });

  it("refuses an empty place and a limit that is no number", async () => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    // As from `--on "$MAC"` without a MAC: that would be this Mac.
    for (const command of [["list"], ["start", "Cut it"]])
      expect((await problem(...command, "--on", " ")).message).toContain(
        "It takes here, cloud or a name of",
      );
    expect((await problem("list", "--limit", "many")).exitCode).toBe(2);
    expect(asked).toEqual([]);
  });
});

describe("agent start", () => {
  const started = {
    ...{ ...TASK, status: "starting", on: "cloud", taskId: "t" },
    note: "It starts now.",
  };

  it("makes a workspace in the cloud with everything that was said", async () => {
    answers = [started];
    const reply = await json(
      ...["start", "Cut", "the trailer", "--on", "cloud", "--project", PROJECT],
      ...["--base", "main", "--name", "Trailer", "--title", "Cut"],
      ...["--model", "m", "--effort", "high", "--permission", "ask"],
      ...["--file", "a.mp4", "--file", "/b/c.mp4", "--no-report"],
    );
    expect(reply).toEqual(started);
    const { op, args } = asked[0]!;
    expect(op).toBe("ade_create_workspace");
    expect(args).toEqual({
      ...{ message: "Cut the trailer", on: "cloud", projectId: PROJECT },
      ...{ baseBranch: "main", name: "Trailer", title: "Cut" },
      ...{ model: "m", effort: "high", permission: "ask", report: false },
      files: [path.resolve("a.mp4"), path.resolve("/b/c.mp4")],
      requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it("sends files along with a message, wherever the chat is", async () => {
    answers = [started];
    await run("start", "Read it", "--workspace", "this", "--file", "a.md");
    await run(
      "send",
      "c",
      "See the report",
      "--file",
      "a.md",
      "--file",
      "b.md",
    );
    expect(asked.map(({ args }) => args.files)).toEqual([
      [path.resolve("a.md")],
      [path.resolve("a.md"), path.resolve("b.md")],
    ]);
  });

  it("starts a chat in a workspace that is there", async () => {
    answers = [started];
    await run("start", "Check it", "--workspace", "w");
    await run("start", "Check it", "--workspace", "this");
    expect(asked.map(({ op, args }) => [op, args.workspaceId])).toEqual([
      ["ade_start_chat", "w"],
      ["ade_start_chat", undefined],
    ]);
    const error = await problem(
      ...["start", "Check it", "--workspace", "w", "--on", "cloud"],
    );
    expect(error.exitCode).toBe(2);
    expect(asked).toHaveLength(2);
  });

  it("prints the ids and how to wait", async () => {
    answers = [started];
    const text = await run("start", "Cut it", "--on", "cloud");
    expect(text).toMatch(
      /Started +Trailer \(cloud\)\nTask +t\nChat +c\nWorkspace +w\n/,
    );
    expect(stderr.join("")).toContain("It starts now.");
  });

  it("says to wait for the task, so a later message in that chat changes nothing", async () => {
    const hints = async (reply: object, ...args: string[]) => {
      stderr.length = 0;
      answers = [reply];
      await run(...args);
      return stderr.join("");
    };
    const { taskId: _, ...here } = { ...started, on: "here" };
    expect(await hints(started, "start", "Cut it")).toContain(
      "videodraft agent wait t",
    );
    expect(await hints(started, "send", "c", "Shorter")).toContain(
      "videodraft agent wait t",
    );
    // Work on this Mac has no id of its own.
    expect(await hints(here, "start", "Cut it")).toContain(
      "videodraft agent wait c",
    );
    expect(await hints(here, "send", "c", "Shorter")).toContain(
      "videodraft agent wait c",
    );
  });

  it("asks again with the same id when the answer got lost", async () => {
    answers = [HANG_UP, started];
    expect(await json("start", "Cut it")).toEqual(started);
    expect(asked).toHaveLength(2);
    expect(asked[1]!.args.requestId).toBe(asked[0]!.args.requestId);
  });

  it("names that id when no answer comes at all, and takes it back", async () => {
    answers = [HANG_UP];
    const error = await problem("start", "Cut it");
    const { requestId } = asked[0]!.args;
    expect(asked).toHaveLength(2);
    expect(error.hint).toContain(`--request-id ${requestId}`);
    expect(error.data).toEqual({
      reason: "no_answer",
      request_id: requestId,
      may_have_started: true,
    });
    answers = [started];
    await run("start", "Cut it", "--request-id", requestId);
    expect(asked[2]!.args.requestId).toBe(requestId);
  });

  it.each([
    ["the app is closed by then", [GONE], "doesn't answer"],
    ["the app was started again", [HANG_UP, 401], "was started again"],
    ["the app refuses the second try", [HANG_UP, "It is busy."], "It is busy."],
  ])("keeps saying that it may have started: %s", async (_, said, message) => {
    answers = said;
    const error = await problem("start", "Cut it");
    const { requestId } = asked[0]!.args;
    expect(error.message).toContain(message);
    expect(error.hint).toContain("may have started already");
    expect(error.hint).toContain("videodraft agent list");
    expect(error.hint).toContain(`only with --request-id ${requestId}`);
    expect(error.data).toMatchObject({
      request_id: requestId,
      may_have_started: true,
    });
  });

  it("says the same when the person repeats a call that got lost", async () => {
    answers = [401];
    const error = await problem("send", "c", "Go on", "--request-id", "r-1");
    expect(error.hint).toContain("only with --request-id r-1");
    expect(error.data).toMatchObject({ may_have_started: true });
  });

  it("asks only once when the app refuses", async () => {
    answers = ["The user declined this action."];
    const error = await problem("start", "Cut it");
    expect(error.message).toBe("The user declined this action.");
    expect(error.hint).toBeUndefined();
    expect(asked).toHaveLength(1);
  });
});

describe("agent send", () => {
  it("joins the running answer, or waits for its end", async () => {
    answers = [{ chatId: "c", chatTitle: "Cut", status: "steering" }];
    await run("send", "c", "Shorter,", "please");
    await run("send", "c", "Then", "grade", "--queue");
    expect(asked.map(({ op, args }) => [op, args])).toEqual([
      [
        "ade_send_to_chat",
        expect.objectContaining({ message: "Shorter, please" }),
      ],
      [
        "ade_send_to_chat",
        expect.objectContaining({ message: "Then grade", delivery: "queue" }),
      ],
    ]);
    expect(asked[0]!.args).not.toHaveProperty("delivery");
    expect(stderr.join("")).toContain("Sent to Cut.");
  });
});

describe("agent wait and result", () => {
  const at = (state: string, more = {}) => ({
    ...TASK,
    on: "cloud",
    state,
    ...more,
  });

  it("waits until it is over and prints the answer", async () => {
    answers = [
      at("starting"),
      at("working"),
      at("finished", { answer: "Done." }),
    ];
    expect(await run("wait", "c", "--wait-interval", "1ms")).toBe("Done.\n");
    expect(asked).toHaveLength(3);
    expect(asked[0]).toEqual({ op: "ade_agent_task", args: { id: "c" } });
    expect(process.exitCode).toBeUndefined();
    expect(stderr.join("")).toContain("Finished (Trailer, cloud)");
  });

  it("has an exit code of its own for what only the person can do", async () => {
    answers = [at("needs-you", { detail: "It asks the person a question." })];
    const reply = await json("wait", "c");
    expect(reply.detail).toBe("It asks the person a question.");
    expect(process.exitCode).toBe(5);
  });

  it("ends with 1 for work that failed or was stopped", async () => {
    for (const state of ["failed", "stopped"]) {
      process.exitCode = undefined;
      answers = [at(state)];
      await run("wait", "c");
      expect(process.exitCode).toBe(1);
    }
  });

  it("gives up after its time and says how to go on", async () => {
    answers = [at("working")];
    const error = await problem(
      ...["wait", "c", "--wait-interval", "5ms", "--wait-timeout", "20ms"],
    );
    expect(error.hint).toContain("videodraft agent wait c");
    expect([error.exitCode, error.data]).toEqual([
      1,
      { timed_out: true, state: "working" },
    ]);
  });

  it("takes a last look when the time is nearly up, whatever the interval", async () => {
    answers = [at("working"), at("finished", { answer: "Done." })];
    const began = Date.now();
    expect(
      await run("wait", "c", "--wait-interval", "10s", "--wait-timeout", "1s"),
    ).toBe("Done.\n");
    expect(asked).toHaveLength(2);
    expect(Date.now() - began).toBeGreaterThan(700);
    expect(Date.now() - began).toBeLessThan(2_000);
  });

  it("ends in time when the app says nothing any more", async () => {
    answers = [at("working"), SILENCE];
    const began = Date.now();
    const error = await problem(
      ...["wait", "c", "--wait-interval", "10ms", "--wait-timeout", "500ms"],
    );
    expect(Date.now() - began).toBeLessThan(2_000);
    expect([error.exitCode, error.data]).toEqual([
      1,
      { timed_out: true, state: "working" },
    ]);
    // It never said a word: nobody knows that it is still going.
    answers = [SILENCE];
    const silent = await problem("wait", "c", "--wait-timeout", "500ms");
    expect(silent.message).toContain("didn't answer");
    expect(silent.data).toEqual({ timed_out: true });
  });

  it("stays with the task it began with", async () => {
    answers = [
      at("working", { taskId: "t" }),
      at("finished", { taskId: "t", answer: "Done." }),
    ];
    await run("wait", "c", "--wait-interval", "1ms");
    expect(asked.map(({ args }) => args.id)).toEqual(["c", "t"]);
    answers = [at("working", { taskId: "t" })];
    const error = await problem(
      ...["wait", "c", "--wait-interval", "5ms", "--wait-timeout", "20ms"],
    );
    expect(error.hint).toContain("videodraft agent wait t");
  });

  it("rides out a lost connection", async () => {
    answers = [HANG_UP, at("finished", { answer: "Done." })];
    expect(await run("wait", "c", "--wait-interval", "1ms")).toBe("Done.\n");
  });

  it("result says at once how it is", async () => {
    answers = [at("working", { answer: "So far" })];
    expect((await json("result", "c")).state).toBe("working");
    expect(asked).toHaveLength(1);
    expect(process.exitCode).toBeUndefined();
  });
});

describe("another Mac", () => {
  const MAC = "Sam\u2019s Mac mini";
  const film = { id: "mac:m1:p1", name: "Film", repository: "sam/film" };
  const started = {
    ...{ chatId: "mac:m1:c", workspaceId: "mac:m1:w", taskId: "t" },
    ...{ status: "starting", on: MAC, workspaceName: "New workspace" },
  };
  const ops = () => asked.map(({ op }) => op);

  it("goes by its name, in lists and for a start", async () => {
    answers = [{ chats: [{ id: "mac:m1:c", title: "Cut", on: MAC }] }];
    expect(await run("list", "--on", MAC)).toContain(MAC);
    answers = [{ workspaces: [], projects: [film] }];
    await run("list", "--workspaces", "--on", ` ${MAC} `);
    answers = [started];
    const text = await run("start", "Cut it", "--on", MAC, "--file", "/a.mp4");
    expect(text).toContain(`Started    New workspace (${MAC})`);
    expect(asked).toEqual([
      { op: "ade_list_chats", args: { on: MAC } },
      { op: "ade_list_workspaces", args: { on: MAC, includeArchived: false } },
      {
        op: "ade_create_workspace",
        args: {
          ...{ message: "Cut it", on: MAC, files: [path.resolve("/a.mp4")] },
          requestId: expect.any(String),
        },
      },
    ]);
  });

  it("knows the projects there first, then those here", async () => {
    answers = [{ workspaces: [], projects: [film] }, started];
    await run("start", "Cut it", "--on", MAC, "--project", "film");
    expect(asked[0]).toEqual({
      op: "ade_list_workspaces",
      args: { on: MAC, limit: 1 },
    });
    expect(asked[1]!.args.projectId).toBe("mac:m1:p1");
    expect(asked).toHaveLength(2);

    // The app takes the one with the same repository there.
    asked = [];
    answers = [
      { workspaces: [], projects: [film] },
      { projects: [{ id: PROJECT, name: "Site" }] },
      { chats: [] },
    ];
    await run("list", "--on", MAC, "--project", "site");
    expect(ops()).toEqual([
      ...["ade_list_workspaces", "ade_list_projects", "ade_list_chats"],
    ]);
    expect(asked[2]!.args).toEqual({ on: MAC, projectId: PROJECT });

    asked = [];
    answers = [{ projects: [film] }, { projects: [{ id: "p", name: "Site" }] }];
    const none = await problem("start", "x", "--on", MAC, "--project", "Ad");
    expect(none.message).toBe(`There is no project "Ad" on ${MAC}.`);
    expect(none.exitCode).toBe(2);
    // It names what is there, and doesn't say "take that one".
    expect(none.hint).toBe(
      "There are: Film. Is it meant to be a new one: `videodraft agent project create`. Don't take another project instead.",
    );

    answers = [{ projects: [film, { ...film, id: "mac:m1:p2" }] }];
    expect(
      (await problem("start", "x", "--on", MAC, "--project", "Film")).hint,
    ).toContain("mac:m1:p1 (sam/film), mac:m1:p2 (sam/film)");
    expect(ops()).not.toContain("ade_create_workspace");
  });

  it("looks up nothing for an id, nor there for the cloud", async () => {
    answers = [started];
    for (const id of ["mac:m1:p1", "cloud:mac:m1:p1", PROJECT])
      await run("start", "Cut it", "--on", MAC, "--project", id);
    await run("list", "--project", "mac:m1:p1");
    expect(asked.map(({ args }) => args.projectId)).toEqual([
      ...["mac:m1:p1", "cloud:mac:m1:p1", PROJECT, "mac:m1:p1"],
    ]);
    asked = [];
    answers = [{ projects: [{ id: "p", name: "Site" }] }, started];
    await run("start", "Cut it", "--on", "cloud", "--project", "site");
    expect(ops()).toEqual(["ade_list_projects", "ade_create_workspace"]);
  });

  it("takes its ids everywhere as they are", async () => {
    answers = [{ state: "finished", answer: "Done.", on: MAC }];
    await run("wait", "mac:m1:c");
    await run("result", "mac:m1:c");
    await run("send", "mac:m1:c", "Shorter", "--file", "/a.mp4");
    await run("stop", "mac:m1:c");
    await run("start", "Check it", "--workspace", "mac:m1:w");
    expect(
      asked.map(({ op, args }) => [
        op,
        args.id ?? args.chatId ?? args.workspaceId,
      ]),
    ).toEqual([
      ["ade_agent_task", "mac:m1:c"],
      ["ade_agent_task", "mac:m1:c"],
      ["ade_send_to_chat", "mac:m1:c"],
      ["ade_stop_chat", "mac:m1:c"],
      ["ade_start_chat", "mac:m1:w"],
    ]);
  });

  it("says why agents may not work there", async () => {
    const why = `Agents of this Mac may not work on ${MAC}. The person can allow it on ${MAC}, in Settings > Remote control.`;
    const mac = { id: "mac:m1", name: MAC, on: MAC, state: "connected" };
    const reply = {
      computers: [
        { ...mac, note: why },
        { ...mac, name: "Studio", on: "Studio", note: "Try again soon." },
        { ...mac, name: "Air", on: "Air", workspaces: 2, working: 1 },
      ],
    };
    answers = [reply];
    const text = await run("computers");
    expect(text).toMatch(/Air +connected +2 +1 +Air *\n/);
    expect(stderr.join("")).toBe(`${why}\nStudio: Try again soon.\n`);
    expect(await json("computers")).toEqual(reply);
  });

  it.each([
    // What only the person can do there.
    [
      ["archive", "mac:m1:w"],
      `that is on ${MAC}, where agents can only list, read, start, message and stop chats. The person can do the rest there`,
      undefined,
    ],
    [
      ["list", "--on", "studio"],
      `There is no other Mac called "studio" here. The person's other Macs: ${MAC}.`,
      undefined,
    ],
    [
      ["result", "mac:m1:x"],
      `unknown chat; use list_chats with on "${MAC}"`,
      `unknown chat; use \`videodraft agent list --on "${MAC}"\``,
    ],
    [
      ["start", "x", "--workspace", "mac:m1:x"],
      `unknown workspace; use ade_list_workspaces with on "${MAC}"`,
      `unknown workspace; use \`videodraft agent list --workspaces --on "${MAC}"\``,
    ],
    [
      ["start", "x", "--on", MAC],
      `the project Site is not on ${MAC}, and only the person can bring it there. projectId can be one of these: Film (mac:m1:p1)`,
      `the project Site is not on ${MAC}, and only the person can bring it there. --project can be one of these: Film (mac:m1:p1)`,
    ],
    [
      ["list", "--on", "Cloud"],
      'on must be "here", "cloud" or the name of another Mac of the person',
      '--on must be "here", "cloud" or the name of another Mac of the person',
    ],
    // An app that knows no other Macs, also when it is asked for a project there.
    ...[
      ["list", "--on", MAC],
      ["start", "x", "--on", MAC],
      ["start", "x", "--on", MAC, "--project", "Film"],
    ].map((args) => [
      args,
      'on must be "here" or "cloud"',
      'This VideoDraft app only takes "here" or "cloud" for --on. For another Mac, update the app.',
    ]),
  ] as Array<[string[], string, string | undefined]>)(
    "%j ends with what the app says (%s)",
    async (args, said, shown) => {
      answers = [said];
      const error = await problem(...args);
      expect([error.message, error.exitCode]).toEqual([shown ?? said, 1]);
      expect(asked).toHaveLength(1);
    },
  );

  it("quotes the cursor of the next page, which has a | in it", async () => {
    answers = [{ chats: [{ id: "a" }], nextCursor: "17|mac:m1:c" }];
    await run("list", "--on", MAC);
    expect(stderr.join("")).toContain("More: --cursor '17|mac:m1:c'\n");
  });
});

describe("agent files", () => {
  it("lists a folder", async () => {
    answers = [
      { files: [{ path: "out/" }, { path: "a.mp4", size: 3 }], left: 4 },
    ];
    expect(await run("files", "w")).toBe("out/\na.mp4\n");
    expect(stderr.join("")).toContain("4 more");
    await run("files", "w", "out");
    expect(asked.map(({ args }) => args)).toEqual([
      { workspaceId: "w", action: "list" },
      { workspaceId: "w", action: "list", path: "out" },
    ]);
  });

  it("follows a long copy to its end", async () => {
    answers = [
      { status: "copying", percent: 40 },
      { status: "copied", path: "out/film.mp4", to: "/me/film.mp4" },
    ];
    const text = await run(
      "files",
      "w",
      "--get",
      "out/film.mp4",
      "--to",
      "cuts/",
    );
    expect(text).toBe("/me/film.mp4\n");
    const same = {
      workspaceId: "w",
      action: "get",
      path: "out/film.mp4",
      to: "cuts/",
    };
    expect(asked.map(({ args }) => args)).toEqual([same, same]);
  });

  it("sends a file of this folder by its full path", async () => {
    answers = [{ status: "copied", path: "uploads/take.mp4" }];
    expect(await run("files", "w", "--put", "take.mp4")).toBe(
      "uploads/take.mp4\n",
    );
    expect(asked[0]!.args.path).toBe(path.resolve("take.mp4"));
  });

  it("does one thing at a time", async () => {
    for (const args of [
      ["out", "--get", "a"],
      ["--get", "a", "--put", "b"],
      ["--to", "x"],
    ])
      expect((await problem("files", "w", ...args)).exitCode).toBe(2);
    expect(asked).toEqual([]);
  });
});

describe("stop, archive, delete and computers", () => {
  it.each([
    ["stop", "ade_stop_chat", { chatId: "x" }],
    ["archive", "ade_archive_workspace", { workspaceId: "x" }],
    ["delete", "ade_delete_workspace", { workspaceId: "x" }],
  ])("%s", async (name, op, args) => {
    answers = [{ status: "done", workspaceName: "Film", note: "All is kept." }];
    expect(await run(name, "x")).toBe("Film: done\n");
    expect(asked).toEqual([{ op, args }]);
    expect(stderr.join("")).toContain("All is kept.");
  });

  it("computers", async () => {
    answers = [
      {
        computers: [
          {
            id: "here",
            name: "This Mac",
            on: "here",
            state: "connected",
            workspaces: 3,
            working: 1,
          },
        ],
      },
    ];
    expect(await run("computers")).toMatch(/This Mac +connected +3 +1 +here\n/);
    expect(asked[0]!.op).toBe("ade_list_computers");
  });

  it.each([
    [["sleep", "Films"], { op: "sleep", computer: "Films" }],
    [
      ["sleep", "Films", "--when-done"],
      { op: "sleep", computer: "Films", when: "done" },
    ],
    [["wake", "Films"], { op: "wake", computer: "Films" }],
    [["restart", "Films"], { op: "restart", computer: "Films" }],
    [
      ["rename", "Films", "Renders"],
      { op: "rename", computer: "Films", name: "Renders" },
    ],
    [
      ["resize", "Films", "large", "--when-done"],
      { op: "resize", computer: "Films", size: "large", when: "done" },
    ],
    [["move", "w1", "Films"], { op: "move", workspaceId: "w1", to: "Films" }],
  ])("computer %j", async (words, args) => {
    answers = [
      { computer: "Films", status: "done", note: "All is kept.", works: [] },
    ];
    expect(await run("computer", ...words)).toMatch(/^Films: .+\n$/);
    expect(asked).toEqual([{ op: "ade_computer", args }]);
    expect(stderr.join("")).toContain("All is kept.");
  });

  it("says what works on a computer that stays on", async () => {
    answers = [
      {
        ...{ computer: "Films", status: "busy" },
        works: ["Claude is working in Cut it (Opening scene)"],
      },
    ];
    expect(await run("computers", "--sleep", "Films")).toBe(
      "Films: stays on, because something works there\n  Claude is working in Cut it (Opening scene)\n",
    );
    expect(asked[0]!.args).toEqual({ op: "sleep", computer: "Films" });
  });

  it("asks nothing when a computer or what it gets isn't named", async () => {
    for (const args of [
      ["computers", "--sleep"],
      ["computers", "--wake", "--sleep"],
      ["computer", "explode", "Films"],
      ["computer", "delete", "Films"],
      ["computer", "sleep", "Films", "now"],
      ["computer", "resize", "Films"],
      ["computer", "rename", "Films", "Renders", "--when-done"],
    ])
      expect((await problem(...args)).exitCode, args.join(" ")).toBe(2);
    expect(asked).toEqual([]);
  });
});

describe("what a chat may", () => {
  it("make a project, which follows its mode like the rest", async () => {
    answers = ["The user said no."];
    expect((await problem("project", "create", "Site")).message).toBe(
      "The user said no.",
    );
    expect(asked.map(({ op }) => op)).toEqual(["ade_create_project"]);
  });

  it("not bring another chat to the front", async () => {
    const error = await problem("show", "c");
    expect([error.exitCode, error.hint]).toEqual([
      2,
      "Tell the person which chat it is.",
    ]);
    expect(asked).toEqual([]);
  });

  it("not use what its own tools do, and hears which ones", async () => {
    for (const [tool, ...args] of [
      ["ade_chat with op answer", "answer", "c", "k", "--allow"],
      ["ade_chat with op queue_pause", "queue", "c", "--pause"],
      ["ade_chat with op queue_resume", "queue", "c", "--resume"],
      ["get_workspace_diff", "changes", "w"],
      ["ade_list_workspaces", "project", "show", "p"],
    ] as const) {
      const error = await problem(...args);
      expect([error.exitCode, error.hint], args.join(" ")).toEqual([
        2,
        expect.stringContaining(tool),
      ]);
    }
    expect(asked).toEqual([]);
  });
});

describe("the whole program", () => {
  const program = buildProgram();
  const agent = program.commands.find((c) => c.name() === "agent")!;

  it("has them in the help, and every one takes --json", async () => {
    expect(agent.commands.map((c) => c.name())).toEqual([
      ...["list", "projects", "project", "start", "send", "queue", "show"],
      ...["wait", "result", "read", "search", "answer", "changes", "files"],
      ...["stop", "archive", "delete", "computers", "computer"],
      ...["models", "about"],
      ...["login", "logout"],
    ]);
    expect(program.helpInformation()).toContain("agent");
    answers = [{ computers: [], chats: [], files: [], status: "copied" }];
    for (const args of [
      ["list"],
      ["projects"],
      ["project", "create", "x"],
      ["start", "x"],
      ["send", "c", "x"],
      ["queue", "c"],
      ["models"],
      ["about"],
      ["wait", "c"],
      ["result", "c"],
      ["read", "c"],
      ["search", "x"],
      ["files", "w"],
      ["stop", "c"],
      ["archive", "w"],
      ["delete", "w"],
      ["computers"],
      ["computer", "sleep", "x"],
    ])
      expect(await json(...args)).toHaveProperty("computers");
  });

  it("is in the registry", () => {
    const known = CATALOG.flatMap((entry) => entry.commands);
    for (const command of agent.commands)
      for (const one of command.commands.length > 0
        ? command.commands.map((c) => `${command.name()} ${c.name()}`)
        : [command.name()])
        expect(known).toContain(`agent ${one}`);
  });
});
