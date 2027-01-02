/**
 * The way to coding agents without the VideoDraft app on this computer, for
 * `videodraft agent`: one address, and a key that a person gave this terminal in the browser. It
 * comes with `videodraft login` (`addAgents`), or with a code that the person allows on any device
 * (`loginToCloud`), for a computer without a browser and for an assistant.
 *
 * The key stays in one file that only the person can read, by the server that gave it. Only that
 * one gets it, and VideoDraft's web app for images, videos, sound and 3D (`media-key.ts`). It
 * never goes into what is printed, also not into an error.
 */

import { randomUUID } from "node:crypto";
import os from "node:os";

import {
  ASSISTANT_KEY,
  LONGEST_ASSISTANT_NAME,
  type AboutAssistant,
  type AssistantMethod,
  type AssistantMethods,
  type AssistantSignIn,
} from "./assistants.js";
import { DEFAULT_BASE_URL } from "./config.js";
import { CliError, EXIT, UsageError } from "./errors.js";
import { keyFile, readKeyFile, writeKeyFile } from "./key-file.js";
import { NoAnswer, notInChat } from "./mac-app.js";
import { neverReachedServer } from "./poll.js";
import { sleep } from "./sleep.js";
import { VERSION } from "../version.js";

/**
 * Our own server by all its names: the one to use first, then those that earlier versions
 * used. A new name goes in front, and the others stay, so it signs nobody out.
 * `tests/cli-assistants.test.ts` in the web app's repo compares it with what the apps use.
 */
export const OURS = ["https://agent-server-692646113637.us-central1.run.app"];
/** For everything but `task`, which says itself how long it waits. */
const ANSWER_MS = 120_000;
/** So long a call goes on when nobody answers, and when it is told to wait. */
const OUTAGE_MS = 20_000;
const LIMIT_MS = 120_000;
const LONGEST_PAUSE_MS = 10_000;
/** `logout` doesn't wait for long: the key is gone here already. */
const LEAVING: Patience = { withinMs: 5_000, outageMs: 3_000, limitMs: 5_000 };
const SIGN_IN_MS = 10 * 60_000;

/** The address. The setting is for tests: a server on this computer, or another one. */
export function serverAddress(env: NodeJS.ProcessEnv = process.env): string {
  const wanted = env.VIDEODRAFT_AGENT_URL?.trim();
  if (!wanted) return OURS[0]!;
  const url = URL.canParse(wanted) ? new URL(wanted) : undefined;
  const isHere =
    url && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  const isSafe =
    url?.protocol === "https:" || (url?.protocol === "http:" && isHere);
  if (!url || !isSafe || url.href !== `${url.origin}/`)
    throw new UsageError(
      "VIDEODRAFT_AGENT_URL has to be an https address without a path, or http on this computer.",
    );
  return url.origin;
}

/* ---- the key ------------------------------------------------------------------------- */

/** A sign-in that waits for the person's answer. */
interface Pending {
  name: string;
  secret: string;
  code: string;
  url: string;
  endsAt: number;
  everyMs: number;
}

interface SignIn {
  key?: string;
  /** What its person calls this assistant. Missing in sign-ins from before 0.57. */
  name?: string;
  pending?: Pending;
}

function readAll(): Record<string, SignIn> {
  const saved = readKeyFile(keyFile("agent-cloud.json")) as
    | { servers?: Record<string, SignIn> }
    | undefined;
  return saved?.servers && typeof saved.servers === "object"
    ? saved.servers
    : {};
}

/** What a sign-in is saved by: one word for our own server, whatever its name is in this
 * version, and the address for every other one. */
function place(): string {
  const address = serverAddress();
  return OURS.includes(address) ? "videodraft" : address;
}

const signIn = (): SignIn => readAll()[place()] ?? {};

function save(is: SignIn): void {
  const { [place()]: _, ...others } = readAll();
  const isEmpty = !is.key && !is.pending;
  writeKeyFile(keyFile("agent-cloud.json"), {
    version: 1,
    servers: isEmpty ? others : { ...others, [place()]: is },
  });
}

export const hasCloudKey = (): boolean => Boolean(signIn().key);

/** For the web app alone (`media-key.ts`). `isOurs`: our own server gave it, not one that
 * `VIDEODRAFT_AGENT_URL` names. */
export function cloudKey():
  | { key: string; name: string | undefined; isOurs: boolean }
  | undefined {
  const { key, name } = signIn();
  return isKey(key)
    ? { key: key!, name, isOurs: place() === "videodraft" }
    : undefined;
}

/** Whether this web app and the agents' server belong together: both ours, or both named. */
export const hasAgents = (baseUrl: string): boolean =>
  (place() === "videodraft") ===
  (baseUrl.replace(/\/+$/, "") === DEFAULT_BASE_URL);

/** Somebody was asked with a code, and it is still good. */
export const isCodeOpen = (): boolean =>
  (signIn().pending?.endsAt ?? 0) > Date.now();

/** One that fits into a header, too. */
const isKey = (key: unknown): boolean =>
  typeof key === "string" &&
  key.startsWith(ASSISTANT_KEY) &&
  /^[\x21-\x7e]+$/.test(key);

/** Unless another terminal has a new one by now. */
function forget(key: string): void {
  const { key: saved, ...others } = signIn();
  if (saved === key) save(others);
}

/* ---- asking -------------------------------------------------------------------------- */

export interface Patience {
  /** One try, from the first byte to the last. */
  withinMs?: number;
  /** While nobody answers. */
  outageMs?: number;
  /** While the server says that there were too many calls. */
  limitMs?: number;
  /** Hears why it takes longer. */
  tell?: (text: string) => void;
}

interface Said {
  status: number;
  retryAfter: number | undefined;
  body: any;
}

const addressOf = (method: string) =>
  `${serverAddress()}/v1/assistant/${method}`;

async function knock(
  address: string,
  what: unknown,
  key: string | undefined,
  withinMs: number,
): Promise<Said> {
  const response = await fetch(address, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "user-agent": `videodraft-cli/${VERSION}`,
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(what),
    // The key goes to this address and to no other.
    redirect: "error",
    signal: AbortSignal.timeout(withinMs),
  });
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    // Not from the server itself.
  }
  const seconds = Number(response.headers.get("retry-after") ?? undefined);
  return {
    status: response.status,
    retryAfter: Number.isFinite(seconds) ? Math.max(1, seconds) : undefined,
    body,
  };
}

/** The answers name the server's own calls. Here they are commands. */
const COMMANDS: Record<string, string> = {
  me: "about",
  computers: "computers",
  projects: "projects",
  project: "project show",
  newProject: "project create",
  models: "models",
  workspaces: "list --workspaces",
  chats: "list",
  read: "read",
  search: "search",
  task: "wait",
  changes: "changes",
  files: "files",
  file: "files --get",
  upload: "files --put",
  put: "files --put",
  start: "start",
  send: "send",
  answer: "answer",
  queue: "queue",
  stop: "stop",
  archive: "archive",
  delete: "delete",
  wake: "computers --wake",
  sleep: "computers --sleep",
};
export const withCommands = (text: string): string =>
  text
    .replace(/`([a-z]+)`/gi, (all, name: string) => {
      const command = Object.hasOwn(COMMANDS, name) && COMMANDS[name];
      return command ? `\`videodraft agent ${command}\`` : all;
    })
    .replaceAll("`requestId`", "`--request-id`")
    .replaceAll("`on`", "`--on`")
    .replaceAll("`projectId`", "`--project`")
    .replaceAll("`thenSleep`", "`--then-sleep`")
    .replaceAll("`decision` is allow or deny", "`--allow` or `--deny`")
    .replaceAll("`answers`", "`--answer`")
    .replaceAll("`text`", "`--text`")
    .replaceAll("`repo`", "`--repo`")
    .replaceAll("With `path`", "With a file's path after the workspace")
    .replaceAll("`resume`", "`--resume`")
    .replace(/\bvda_[\w-]+/g, "vda_…");

const inWords = (seconds: number): string =>
  seconds < 120
    ? `${Math.ceil(seconds)} seconds`
    : `${Math.ceil(seconds / 60)} minutes`;

const EXITS: Record<string, number> = {
  signed_out: EXIT.AUTH,
  needs_person: EXIT.NEEDS_PERSON,
  limit: EXIT.NEEDS_PERSON,
  credits: EXIT.NEEDS_PERSON,
};

/** What the server said no to, in its own sentence. */
function refusal({ status, body, retryAfter }: Said): CliError {
  const code = typeof body?.code === "string" ? body.code : undefined;
  const sentence =
    typeof body?.error === "string" && body.error
      ? withCommands(body.error)
      : `VideoDraft's server refused this (HTTP ${status}).`;
  const hint =
    code === "signed_out"
      ? "Run `videodraft login` to sign in again."
      : status === 429 && retryAfter
        ? `Try again in ${inWords(retryAfter)}.`
        : code === "not_allowed"
          ? "Only its person can change that, in VideoDraft, in Settings. `videodraft agent about` says what it may do and where."
          : undefined;
  return new CliError(sentence, EXITS[code ?? ""] ?? EXIT.ERROR, hint, {
    reason: code ?? (status === 429 ? "too_many" : "refused"),
    ...(retryAfter && status === 429 ? { retry_after: retryAfter } : {}),
  });
}

/** Errors after which nobody knows what came of the call. */
const openEnded = new WeakSet<Error>();
export const isOpenEnded = (error: Error): boolean => openEnded.has(error);

/**
 * One call, said again while nobody answers or while there were too many. All calls may be
 * repeated: what starts something carries an id of its own (`requestId`).
 */
async function ask(
  address: string,
  what: unknown,
  key: string | undefined,
  {
    withinMs = ANSWER_MS,
    outageMs = OUTAGE_MS,
    limitMs = LIMIT_MS,
    tell,
  }: Patience,
): Promise<any> {
  const began = Date.now();
  let quietSince: number | undefined;
  // Some try may have reached the server, and nobody knows what came of it.
  let isOpen = false;
  for (let tries = 0; ; ) {
    let said: Said | undefined;
    let isOffline = false;
    try {
      said = await knock(address, what, key, withinMs);
    } catch (error) {
      // Only its kind counts: some of these errors have the key in their words.
      isOffline = neverReachedServer(error);
    }
    if (said?.status === 200 && said.body && typeof said.body === "object")
      return said.body;

    const now = Date.now();
    if (said?.status === 429) {
      quietSince = undefined;
      const pause = (said.retryAfter ?? 5) * 1_000;
      if (now + pause > began + limitMs) {
        const error = refusal(said);
        if (isOpen) openEnded.add(error);
        throw error;
      }
      tell?.(
        `Those were too many calls. It goes on in ${inWords(pause / 1_000)}.`,
      );
      await sleep(pause);
      continue;
    }
    const isAway = !said || said.status === 200 || said.status >= 500;
    if (!isAway) {
      if (said?.body?.code === "signed_out" && key) forget(key);
      const error = refusal(said!);
      if (isOpen) openEnded.add(error);
      throw error;
    }
    isOpen ||= !isOffline;
    quietSince ??= now;
    const pause = Math.min(1_000 * 2 ** tries, LONGEST_PAUSE_MS);
    tries += 1;
    if (now + pause > quietSince + outageMs) {
      const sentence =
        said?.body?.code && typeof said.body.error === "string"
          ? withCommands(said.body.error)
          : isOffline
            ? "There is no connection to VideoDraft's server."
            : "VideoDraft's server didn't answer.";
      const error = new NoAnswer(
        sentence,
        EXIT.ERROR,
        isOffline
          ? "Check the internet connection, then try again."
          : undefined,
        { reason: said?.body?.code ?? (isOffline ? "offline" : "no_answer") },
      );
      if (isOpen) openEnded.add(error);
      throw error;
    }
    if (tries === 1)
      // It may have said what it waits for, like a computer that is starting.
      tell?.(
        said?.body?.code && typeof said.body.error === "string"
          ? `${withCommands(said.body.error)} Trying again.`
          : "VideoDraft's server doesn't answer. Trying again.",
      );
    await sleep(pause);
  }
}

/** One of the assistant's calls, with its key. */
export async function call<M extends AssistantMethod>(
  method: M,
  what: AssistantMethods[M]["in"],
  patience: Patience = {},
): Promise<AssistantMethods[M]["out"]> {
  const { key } = signIn();
  if (!key)
    throw new CliError(
      "This terminal may not use VideoDraft's agents yet.",
      EXIT.AUTH,
      "Run `videodraft login`. A person says yes in the browser.",
      { reason: "not_allowed" },
    );
  return ask(addressOf(method), what, key, patience);
}

/* ---- signing in ---------------------------------------------------------------------- */

const knockToSignIn = <M extends keyof AssistantSignIn>(
  method: M,
  what: AssistantSignIn[M]["in"],
  patience: Patience = {},
): Promise<AssistantSignIn[M]["out"]> =>
  ask(addressOf(method), what, undefined, patience);

export type SignedIn =
  | { state: "already"; assistant: AboutAssistant }
  | { state: "allowed"; assistant: AboutAssistant; account: string | null }
  /** Only when nobody wants to wait. */
  | { state: "waiting"; code: string; url: string; endsAt: number };

export interface LoginOptions {
  /** What the person sees who is asked. */
  name?: string;
  isWaiting: boolean;
  /** The address to open and the code to compare. */
  onAsk: (how: { code: string; url: string }) => void;
  /** What to run again. */
  command: string;
}

/** What a person sees when nobody said a name: several computers of theirs may be signed in. */
export function calledIn(name: string | undefined): string {
  if (name === undefined) {
    const host = os.hostname().replace(/\.(local|lan|home)$/i, "");
    return `${process.env.VIDEODRAFT_CLIENT_NAME?.trim() || "Terminal"} on ${host}`
      .slice(0, LONGEST_ASSISTANT_NAME)
      .trim();
  }
  const called = name.trim();
  if (!called || called.length > LONGEST_ASSISTANT_NAME)
    throw new UsageError(
      `--name takes 1 to ${LONGEST_ASSISTANT_NAME} letters.`,
    );
  return called;
}

/** Saves what the server gave, and makes it the only one of its sign-in. */
async function keep(key: unknown, { name }: AboutAssistant): Promise<void> {
  if (typeof key !== "string" || !isKey(key))
    throw new CliError("VideoDraft's server gave no key.");
  try {
    save({ key, name });
  } catch (error) {
    // An assistant that nobody has the key of is no good in the person's list.
    await leave(key).catch(() => {});
    throw error;
  }
  // From its first use on, the sign-in gives no other key.
  await call("me", {}).catch(() => {});
}

/**
 * The second half of `videodraft login`. The person has just said yes in the browser, and the page
 * named their agents, too. With the token of that login this terminal gets its key for them.
 */
export async function addAgents(
  baseUrl: string,
  token: string,
  name?: string,
): Promise<AboutAssistant> {
  const { key: had } = signIn();
  const { key, assistant } = await ask(
    `${baseUrl}/api/agent/terminal`,
    {
      name: calledIn(name),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      // The same one for every try, so a lost answer makes no second one.
      requestId: randomUUID(),
      ...(isKey(had) ? { had } : {}),
    },
    token,
    { withinMs: 30_000 },
  );
  // The one that is here does all of it already.
  if (key === null) return assistant;
  await keep(key, assistant);
  // It was for less, or for somebody else.
  if (had && had !== key) await leave(had).catch(() => {});
  return assistant;
}

/**
 * Asks a person in the browser. A sign-in that waits already goes on with the same code, so
 * the command can be stopped and run again.
 */
export async function loginToCloud({
  name,
  isWaiting,
  onAsk,
  command,
}: LoginOptions): Promise<SignedIn> {
  notInChat(command);
  const called = calledIn(name);
  if (hasCloudKey())
    try {
      return { state: "already", assistant: await call("me", {}) };
    } catch (error) {
      // Removed by its person: a new one, then. The key is gone by now.
      if (!(error instanceof CliError) || error.exitCode !== EXIT.AUTH)
        throw error;
    }

  let { pending } = signIn();
  // Another name is another question.
  if (name !== undefined && pending?.name !== called) pending = undefined;
  let state = pending && (await collect(pending));
  if (!pending || state?.state === "ended") {
    const begun = await knockToSignIn("begin", { name: called });
    pending = { name: called, ...begun };
    // Saved first, so a yes that nobody waited for isn't lost.
    save({ pending });
    state = undefined;
  }
  const { code, url, endsAt } = pending;
  const isOpen = () => !state || state.state === "waiting";
  if (isOpen()) {
    if (!isWaiting) return { state: "waiting", code, url, endsAt };
    onAsk({ code, url });
  }
  const until = Date.now() + SIGN_IN_MS + 60_000;
  while (isOpen() && Date.now() < until) {
    await sleep(Math.max(500, pending.everyMs || 0));
    // An outage in between ends nothing: the person may be reading right now.
    state = await collect(pending, { outageMs: SIGN_IN_MS });
  }
  if (state?.state === "allowed") {
    const { key, assistant, account } = state;
    await keep(key, assistant);
    return { state: "allowed", assistant, account };
  }
  save({});
  throw new CliError(
    state?.state === "refused"
      ? "The person said no."
      : "Nobody said yes in 10 minutes.",
    EXIT.ERROR,
    `Run ${command} to ask again.`,
    { reason: state?.state === "refused" ? "refused" : "ended" },
  );
}

const collect = ({ secret }: Pending, patience?: Patience) =>
  knockToSignIn("collect", { secret }, patience);

const leave = (key: string) => ask(addressOf("leave"), {}, key, LEAVING);

/** Deletes the key here in any case, then tells the server. Says whether it heard of it. */
export async function logoutOfCloud(
  command: string,
): Promise<"none" | "done" | "only_here"> {
  notInChat(command);
  const { key } = signIn();
  save({});
  if (!key) return "none";
  try {
    await leave(key);
    return "done";
  } catch (error) {
    // It doesn't know the key any more: that is the same.
    return error instanceof CliError && error.exitCode === EXIT.AUTH
      ? "done"
      : "only_here";
  }
}
