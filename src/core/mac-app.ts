/**
 * The way to the VideoDraft app on this Mac, for `videodraft agent`. Without the app it goes
 * over the server (`agent-cloud.ts`). To the app there are two ways:
 *
 * - The shell of a chat of the app has an address and a key bound to that chat, which the
 *   app put there. What it asks follows that chat's mode and shows its cards.
 * - Any other terminal of the person knocks on a socket file in the app's own folder, with
 *   a key that the app gave after the person's yes (`videodraft agent login`). It acts for
 *   the person. The app keeps only the key's hash, and Settings > Remote control ends it.
 *
 * The person's key stays in one file that only they can read. It never goes into the
 * environment, never on a command line and never into what is printed.
 */

import { randomInt } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { withCommands as withFlags } from "./agent-commands.js";
import { CliError, EXIT } from "./errors.js";
import { keyFile, readKeyFile, writeKeyFile } from "./key-file.js";

export type Reply = Record<string, any>;

/** The app could not be asked at all, so nothing is known of what became of the request. */
export class NoAnswer extends CliError {}

export const isLost = (error: CliError) =>
  (error.data as Reply | undefined)?.reason === "no_answer";

/** The app does this only for what is on this Mac, and says so. */
export const isElsewhere = (error: CliError) =>
  /^That is (not on this Mac|in the cloud, and this only works)\b/.test(
    error.message,
  );

/** A card waits two minutes for the person, and a slow step may follow. */
const ANSWER_MS = 250_000;
const MOST_FOLDERS = 64;

/** The shell of a chat, also of one that got no address. It never uses the person's own
 * key, which knows nothing of the chat's mode. */
export const isInChat = (env: NodeJS.ProcessEnv = process.env): boolean =>
  Boolean(env.VIDEODRAFT_BRIDGE_URL || env.VIDEODRAFT_BRIDGE_SECRET) ||
  (env.VIDEODRAFT_SESSION_SCOPE ?? "").startsWith("ade-chat:");

/** Whether `videodraft agent` can work here, as far as this can be told without asking. */
export const canAskApp = (env: NodeJS.ProcessEnv = process.env): boolean =>
  isInChat(env)
    ? Boolean(env.VIDEODRAFT_BRIDGE_URL && env.VIDEODRAFT_BRIDGE_SECRET)
    : savedKey(env) !== undefined;

/* ---- asking ------------------------------------------------------------------------------ */

interface Answer {
  status?: number;
  text: string;
}

/** With an agent of its own, so a proxy from the environment never sees it: `fetch` would
 * send the key there. */
const post = (
  to: http.RequestOptions,
  headers: Record<string, string>,
  body: string,
  withinMs: number,
) =>
  new Promise<Answer>((done, fail) => {
    const request = http.request(
      {
        ...to,
        method: "POST",
        agent: new http.Agent(),
        // For all of it, from the first byte to the last.
        signal: AbortSignal.timeout(withinMs),
        headers: {
          "content-type": "application/json",
          "content-length": String(Buffer.byteLength(body)),
          ...headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("error", fail);
        response.on("end", () =>
          done({
            status: response.statusCode,
            text: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    request.on("error", fail);
    request.end(body);
  });

interface Said {
  ok?: boolean;
  result?: Reply;
  error?: string;
}

const broke = () =>
  new NoAnswer(
    "The connection to the VideoDraft app broke before it answered.",
    EXIT.ERROR,
    undefined,
    { reason: "no_answer" },
  );

/** One request to the app. After `withinMs` it counts as one without an answer. */
export async function askApp(
  op: string,
  args: Reply = {},
  withinMs: number = ANSWER_MS,
): Promise<Reply> {
  const ask = isInChat() ? askFromChat : askFromTerminal;
  const reply = await ask(op, args, withinMs).catch((error) => {
    if (error instanceof CliError && isTooOld(op, args, error.message))
      throw new CliError(
        "VideoDraft on this Mac is older than this command.",
        EXIT.ERROR,
        "Update the app, then try again. `videodraft capabilities` says which version it is.",
        { reason: "old_app" },
      );
    throw error;
  });
  for (const field of ["note", "detail"])
    if (typeof reply[field] === "string")
      reply[field] = withCommands(reply[field]);
  return reply;
}

/** What the app learned to do for a terminal after the first version with a door for them, and
 * how an older one says that it can't. */
const LATER: ReadonlySet<string> = new Set([
  "ade_answer_chat",
  "ade_connection",
  "ade_create_project",
  "ade_list_models",
  "ade_manage_chat_queue",
  "ade_project_overview",
  "ade_read_chat",
  "ade_search_transcripts",
  "ade_show_chat",
  "ade_workspace_changes",
]);
const UNKNOWN_OP = /unknown sidecar op|can't do that\. Use the app/;
/** It knew the queue, but not how to hold all of it. */
const HOLDS: ReadonlySet<unknown> = new Set(["pause", "resume"]);
const UNKNOWN_HOLD = /^Pass the queuedId|^Unknown queue action/;
const isTooOld = (op: string, { action }: Reply, said: string): boolean =>
  (LATER.has(op) && UNKNOWN_OP.test(said)) ||
  (op === "ade_manage_chat_queue" &&
    HOLDS.has(action) &&
    UNKNOWN_HOLD.test(said));

const resultOf = (body: Said): Reply => {
  if (!body.ok)
    throw new CliError(
      withCommands(body.error ?? "The VideoDraft app gave no answer."),
    );
  return body.result ?? {};
};

/** The app answers a tool of an agent. Here its other tools are commands. */
const COMMANDS: Array<[string | RegExp, string]> = [
  // What is on another Mac.
  [
    /ade_list_workspaces with on (".+")/,
    "`videodraft agent list --workspaces --on $1`",
  ],
  [/list_chats with on (".+")/, "`videodraft agent list --on $1`"],
  ["projectId can be one of these", "--project can be one of these"],
  ["not where on says", "not where --on says"],
  // An app from before it knew other Macs.
  [
    'on must be "here" or "cloud"',
    'This VideoDraft app only takes "here" or "cloud" for --on. For another Mac, update the app.',
  ],
  [/^on (?=is|must be)/, "--on "],
  [
    "list_chats or search_transcripts",
    "`videodraft agent list` or `videodraft agent search`",
  ],
  ["ade_list_workspaces", "`videodraft agent list --workspaces`"],
  ["ade_list_projects", "`videodraft agent projects`"],
  ["list_chats", "`videodraft agent list`"],
  ["(stop_chat)", "(`videodraft agent stop <chat>`)"],
  [
    "Read the rest with read_chat",
    "Read the rest with `videodraft agent read <chat>`",
  ],
  ["read_chat reads one", "`videodraft agent read <chat>` reads one"],
  [
    "call list_models for the ones that can",
    "the app's model menu has the ones that can",
  ],
  ["use start_chat in it instead", "start a chat in it with --workspace"],
];
const withCommands = (text: string): string =>
  COMMANDS.reduce(
    (all, [tool, command]) => all.replace(tool, command),
    // What both say in the same words, such as of an answer to a card.
    withFlags(text),
  );

const AGAIN = "Send the chat a new message, then try again.";

async function askFromChat(
  op: string,
  args: Reply,
  withinMs: number,
): Promise<Reply> {
  const url = process.env.VIDEODRAFT_BRIDGE_URL;
  const secret = process.env.VIDEODRAFT_BRIDGE_SECRET;
  if (!url || !secret)
    throw new CliError(
      "This shell of a chat has no key for the VideoDraft app.",
      EXIT.ERROR,
      "Use the app's own tools in this chat instead.",
      { reason: "no_key" },
    );
  // The key never leaves this Mac, whatever the address says.
  if (!/^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(url))
    throw new CliError("The app's address in this shell is not on this Mac.");
  const { hostname, port } = new URL(url);
  let answer: Answer;
  let body: Said;
  try {
    answer = await post(
      { hostname: hostname.replace(/^\[|\]$/g, ""), port, path: "/browser" },
      { "x-videodraft-bridge-secret": secret },
      JSON.stringify({ op, args }),
      withinMs,
    );
    body = answer.status === 401 ? {} : JSON.parse(answer.text);
  } catch (error: any) {
    if (error?.code !== "ECONNREFUSED") throw broke();
    throw new NoAnswer(
      "The VideoDraft app doesn't answer. It was closed, or started again since this chat began.",
      EXIT.ERROR,
      AGAIN,
      { reason: "app_closed" },
    );
  }
  if (answer.status === 401)
    throw new CliError(
      "The VideoDraft app was started again since this chat began, so it doesn't know this shell any more.",
      EXIT.ERROR,
      AGAIN,
      { reason: "old_key" },
    );
  return resultOf(body);
}

async function askFromTerminal(
  op: string,
  args: Reply,
  withinMs: number,
): Promise<Reply> {
  const { file } = door();
  const key = savedKey();
  if (!key)
    throw new CliError(
      "This terminal may not use the VideoDraft app yet.",
      EXIT.AUTH,
      "Run `videodraft login`. A person says yes in the browser.",
      { reason: "not_allowed" },
    );
  const { status, body } = await knock(
    file,
    "/ask",
    key,
    { op, args: { ...args, ...whereThisIs() } },
    withinMs,
  );
  if (status === 401) {
    forget(key);
    throw new CliError(
      "This terminal is not allowed to use the VideoDraft app any more.",
      EXIT.AUTH,
      "Run `videodraft agent login` to allow it again.",
      { reason: "not_allowed" },
    );
  }
  return resultOf(body);
}

/** One knock on the app's door for terminals. */
async function knock(
  file: string,
  where: "/login" | "/ask" | "/logout",
  key: string | undefined,
  what: Reply,
  withinMs = ANSWER_MS,
): Promise<{ status?: number; body: Said }> {
  try {
    const { status, text } = await post(
      { socketPath: file, path: where },
      key ? { "x-videodraft-terminal-key": key } : {},
      JSON.stringify(what),
      withinMs,
    );
    // The app itself heard nothing back in time.
    if (status === 504) throw broke();
    return { status, body: JSON.parse(text) };
  } catch (error: any) {
    if (error instanceof CliError) throw error;
    if (error?.code !== "ENOENT" && error?.code !== "ECONNREFUSED")
      throw broke();
    throw new NoAnswer(
      "The VideoDraft app isn't open on this Mac, or it is older than this command needs.",
      EXIT.ERROR,
      "Open it with `open -a VideoDraft`, then try again. If it is open already, update it.",
      { reason: "app_closed" },
    );
  }
}

/** The folder of this terminal, which says the workspace and the project it means. */
function whereThisIs(): Reply {
  const cwd = process.cwd();
  // The app marks its workspaces. Read here, so it has no need to look into any folder.
  for (let folder = cwd, i = 0; i < MOST_FOLDERS; i++) {
    try {
      const mark = path.join(folder, ".context", ".workspace-id");
      const cwdWorkspaceId = fs.readFileSync(mark, "utf8").trim();
      if (cwdWorkspaceId) return { cwd, pwd: process.env.PWD, cwdWorkspaceId };
    } catch {
      // Not here.
    }
    const above = path.dirname(folder);
    if (above === folder) break;
    folder = above;
  }
  return { cwd, pwd: process.env.PWD };
}

/* ---- the person's key --------------------------------------------------------------------- */

/** Whether the app has ever been on this Mac. */
export function isAppHere(env: NodeJS.ProcessEnv = process.env): boolean {
  const folder = appFolder(env);
  return folder !== undefined && fs.existsSync(folder);
}

/** The app's folder on this Mac, and its door for terminals in it. */
function door(env: NodeJS.ProcessEnv = process.env): {
  folder: string;
  file: string;
} {
  const folder = appFolder(env);
  if (!folder)
    throw new CliError(
      "The VideoDraft app is only there on a Mac.",
      EXIT.ERROR,
      "Without it, use `videodraft login`.",
      { reason: "outside_app" },
    );
  return { folder, file: path.join(folder, "terminal.sock") };
}

/** Where the app keeps its things, also when it isn't installed. */
export function appFolder(
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  // The app's own terminals name it.
  if (env.VIDEODRAFT_APP_DATA) return path.resolve(env.VIDEODRAFT_APP_DATA);
  if (process.platform !== "darwin") return undefined;
  const support = path.join(os.homedir(), "Library", "Application Support");
  return path.join(support, "ai.videodraft");
}

interface Keys {
  version: 1;
  /** By the folder of the app that gave it. */
  apps: Record<string, { key: string }>;
}

const fileOfKeys = (env: NodeJS.ProcessEnv) => keyFile("agent.json", env);

function readKeys(env: NodeJS.ProcessEnv): Keys {
  const saved = readKeyFile(fileOfKeys(env)) as Keys | undefined;
  return saved?.apps && typeof saved.apps === "object"
    ? saved
    : { version: 1, apps: {} };
}

function savedKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const folder = appFolder(env);
  const key = folder ? readKeys(env).apps[folder]?.key : undefined;
  return typeof key === "string" && key ? key : undefined;
}

function saveKey(
  folder: string,
  key: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const { [folder]: _, ...others } = readKeys(env).apps;
  const keys: Keys = {
    version: 1,
    apps: key ? { ...others, [folder]: { key } } : others,
  };
  writeKeyFile(fileOfKeys(env), keys);
}

/** Unless another terminal has a new one by now. */
function forget(key: string): void {
  const { folder } = door();
  if (savedKey() === key) saveKey(folder, undefined);
}

export const notInChat = (what: string): void => {
  if (isInChat())
    throw new CliError(
      `${what} is for the person's own terminals. A chat of the app needs none.`,
      EXIT.USAGE,
      undefined,
      { reason: "in_chat" },
    );
};

/** What the person compares, in the terminal and in the app. */
const newCode = (): string => String(randomInt(10_000)).padStart(4, "0");

/** Asks the person in the app. `null`: this terminal was allowed already. */
export async function login(
  onAsk: (code: string) => void,
): Promise<{ name: string } | null> {
  notInChat("`videodraft agent login`");
  const { folder, file } = door();
  const key = savedKey();
  // Is the app there, and does it know the key?
  const { status } = await knock(file, "/ask", key, {
    op: "ade_list_projects",
    args: {},
  });
  if (status !== 401) return null;
  if (key) forget(key);
  const code = newCode();
  // The question in the app goes away when this terminal gives up.
  const asking = knock(file, "/login", undefined, {
    code,
    app: process.env.TERM_PROGRAM,
  });
  onAsk(code);
  const { body } = await asking;
  const { key: given, name } = resultOf(body);
  if (typeof given !== "string" || !given)
    throw new CliError("The VideoDraft app gave no key.");
  try {
    saveKey(folder, given);
  } catch (error) {
    // A right that nobody has the key of is no good in the person's list.
    await knock(file, "/logout", given, {}).catch(() => {});
    throw error;
  }
  return { name: String(name ?? "Terminal") };
}

/** Gives the key back. Says whether the app heard of it. */
export async function logout(): Promise<"none" | "done" | "only_here"> {
  notInChat("`videodraft agent logout`");
  const { folder, file } = door();
  const key = savedKey();
  if (!key) return "none";
  let isDone = false;
  try {
    const { status, body } = await knock(file, "/logout", key, {});
    isDone = status === 401 || body.ok === true;
  } catch (error) {
    if (!(error instanceof NoAnswer)) throw error;
  }
  // Also when the app is closed: without its key nobody comes in with that right.
  saveKey(folder, undefined);
  return isDone ? "done" : "only_here";
}
