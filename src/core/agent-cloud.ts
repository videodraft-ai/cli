/**
 * What `videodraft agent` asks the VideoDraft app for, answered by the server instead: the
 * same questions (`ade_...`) and the same fields in the answers, so the commands print both
 * alike. `agent-server.ts` has the address, the key and the calls.
 */

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { withCommands } from "./agent-commands.js";
import { call, isOpenEnded, type Patience } from "./agent-server.js";
import { LONGEST_WAIT_MS, type AssistantMac } from "./assistants.js";
import { downloadUrl } from "./download.js";
import { CliError, EXIT, UsageError } from "./errors.js";
import type { Reply } from "./mac-app.js";
import { sleep } from "./sleep.js";
import { guessContentType } from "./upload.js";

const MOST_FILES = 20;
const MOST_BYTES = 2 * 1024 ** 3;
/** A `task` call may answer this much later than it was asked to. */
const SLACK_MS = 15_000;
/** A file that goes up may stand still for so long. */
const QUIET_MS = 120_000;
const TRIES = 3;

export interface CloudPatience extends Patience {
  /** How far a file is, 0 to 100. */
  progress?: (percent: number) => void;
}

type Way = (args: any, patience: CloudPatience) => Promise<Reply>;

const WAYS: Record<string, Way> = {
  ade_list_chats: (args, how) => call("chats", args, how),
  ade_list_workspaces: (args, how) => call("workspaces", args, how),
  ade_list_projects: (args, how) => call("projects", args, how),
  ade_create_project: (args, how) => call("newProject", args, how),
  ade_list_computers: computers,
  ade_create_workspace: start,
  ade_start_chat: start,
  ade_send_to_chat: async ({ files, report: _, ...args }, how) =>
    call("send", { ...args, ...(await sent(files, args.requestId, how)) }, how),
  ade_manage_chat_queue: (args, how) => call("queue", args, how),
  ade_agent_task: ({ id }, how) => call("task", { id }, how),
  ade_workspace_files: files,
  ade_stop_chat: (args, how) => call("stop", args, how),
  ade_archive_workspace: (args, how) => call("archive", args, how),
  ade_delete_workspace: (args, how) => call("delete", args, how),
  ade_read_chat: (args, how) => call("read", args, how),
  ade_search_transcripts: (args, how) => call("search", args, how),
  about: (_, how) => call("me", {}, how),
  project: (args, how) => call("project", args, how),
  changes: (args, how) => call("changes", args, how),
  answer: (args, how) => call("answer", args, how),
  models: (args, how) => call("models", args, how),
  wake: (args, how) => call("wake", args, how),
  sleep: (args, how) => call("sleep", args, how),
};

/** One question, and the answer as the app would give it. */
export async function askCloud(
  op: string,
  args: Reply = {},
  how: CloudPatience = {},
): Promise<Reply> {
  const reply = { ...(await WAYS[op]!(args, how)) };
  for (const field of ["note", "detail"])
    if (typeof reply[field] === "string")
      reply[field] = withCommands(reply[field]);
  return reply;
}

/** What starts something. After an error that leaves it open whether it did, the same id
 * makes it safe to ask again. */
export async function askCloudOnce(
  op: string,
  args: Reply,
  requestId: string,
  how: CloudPatience = {},
): Promise<Reply> {
  try {
    return await askCloud(op, { ...args, requestId }, how);
  } catch (error) {
    if (!(error instanceof CliError) || error instanceof UsageError)
      throw error;
    const mayHaveStarted = isOpenEnded(error);
    error.data = {
      ...(error.data as Reply),
      request_id: requestId,
      ...(mayHaveStarted ? { may_have_started: true } : {}),
    };
    if (mayHaveStarted)
      error.hint = [
        error.hint,
        `It may have started already. Run the same command again with --request-id ${requestId}: nothing starts twice.`,
      ]
        .filter(Boolean)
        .join(" ");
    throw error;
  }
}

/** How a task is doing. While it works the server answers at the next change, or after a
 * while. */
export const lookInCloud = (
  id: string,
  leftMs: number,
  how: CloudPatience,
): Promise<Reply> => {
  const waitMs = Math.round(Math.max(0, Math.min(leftMs, LONGEST_WAIT_MS)));
  return call(
    "task",
    { id, waitMs },
    // Whoever waits asks again anyway, so one try is enough here.
    { ...how, withinMs: waitMs + SLACK_MS, outageMs: 0, limitMs: leftMs },
  );
};

async function start(
  { files, report: _, ...args }: any,
  how: CloudPatience,
): Promise<Reply> {
  const uploads = await sent(files, args.requestId, how);
  return call("start", { ...args, ...uploads }, how);
}

/** Why it can't work on a Mac right now, and what helps. */
const NOT_READY: Record<
  Exclude<AssistantMac["state"], "ready">,
  (name: string) => string
> = {
  away: (name) =>
    `${name} can't be reached right now. VideoDraft has to be open there.`,
  not_allowed: (name) =>
    `Only the person can turn this assistant on at ${name}, in its Settings.`,
  old_app: (name) => `VideoDraft has to be updated on ${name} first.`,
};

/** Its Macs and its cloud computers in one list, like the app's. `kind` says which it is, and
 * a Mac's id has `mac:` in front, as there. */
async function computers(_: unknown, how: CloudPatience): Promise<Reply> {
  const {
    computers: inCloud = [],
    macs = [],
    ...reply
  } = await call("computers", {}, how);
  return {
    computers: [
      ...macs.map((mac: AssistantMac) => ({
        ...{ ...mac, id: `mac:${mac.id}`, kind: "mac" },
        ...(mac.state === "ready"
          ? {}
          : // A state that is new since this version still shows.
            { note: NOT_READY[mac.state]?.(mac.name) }),
      })),
      ...inCloud.map((one: Reply) => ({ ...one, kind: "cloud" })),
    ],
    ...reply,
  };
}

/* ---- files --------------------------------------------------------------------------- */

interface Local {
  path: string;
  name: string;
  size: number;
}

/** Everything that can be wrong here is said before the first byte goes out. */
function localFile(file: string): Local {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat) throw new UsageError(`There is no file ${file}.`);
  if (!stat.isFile()) throw new UsageError(`${file} is not a file.`);
  if (stat.size > MOST_BYTES)
    throw new UsageError(`${file} is larger than 2 GB.`);
  return { path: file, name: path.basename(file), size: stat.size };
}

/** Sends files ahead of the message that takes them. */
async function sent(
  paths: string[] | undefined,
  requestId: string,
  how: CloudPatience,
): Promise<{ files?: string[] }> {
  if (!paths?.length) return {};
  if (paths.length > MOST_FILES)
    throw new UsageError(`At most ${MOST_FILES} files go with a message.`);
  const files = paths.map(localFile);
  const ids: string[] = [];
  for (const [index, file] of files.entries())
    ids.push(await send(file, `${index}-${requestId}`, how));
  return { files: ids };
}

/** An id made from another one: the same file of the same request is the same upload. */
const idFrom = (what: string): string =>
  createHash("sha256").update(what).digest("hex").slice(0, 32);

async function send(
  file: Local,
  about: string,
  how: CloudPatience,
): Promise<string> {
  const { name, size } = file;
  const { fileId, url, headers } = await call(
    "upload",
    {
      requestId: idFrom(about),
      ...{ name, size },
      type: guessContentType(name) ?? "application/octet-stream",
    },
    how,
  );
  for (let tries = 1; ; tries++)
    try {
      await put(file, url, headers, how.progress);
      return fileId;
    } catch (error) {
      if (error instanceof CliError || tries === TRIES)
        throw error instanceof CliError
          ? error
          : new CliError(`${name} could not be sent: the connection broke.`);
      await sleep(1_000 * 2 ** tries);
    }
}

/** No error here has the address in it: whoever has it may write there. */
async function put(
  { path: file, name, size }: Local,
  url: string,
  headers: Record<string, string>,
  progress?: (percent: number) => void,
): Promise<void> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const isMoving = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), QUIET_MS);
  };
  let gone = 0;
  const count = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      isMoving();
      gone += chunk.length;
      progress?.(Math.floor((gone / size) * 100));
      done(null, chunk);
    },
  });
  isMoving();
  const from = fs.createReadStream(file);
  from.on("error", (error) => count.destroy(error));
  try {
    const { ok, status } = await fetch(url, {
      method: "PUT",
      headers: { ...headers, "content-length": String(size) },
      // Node needs `duplex` for a body that is a stream.
      ...(size > 0
        ? { body: Readable.toWeb(from.pipe(count)), duplex: "half" }
        : { body: "" }),
      redirect: "error",
      signal: abort.signal,
    } as RequestInit);
    if (ok) return;
    // It may pass. All else won't get better.
    if (status >= 500 || status === 408 || status === 429)
      throw new Error("busy");
    throw new CliError(`${name} could not be sent (HTTP ${status}).`);
  } finally {
    clearTimeout(timer);
    from.destroy();
  }
}

/** Lists a folder, or copies one file. */
async function files(
  { workspaceId, action, path: file, to }: any,
  how: CloudPatience,
): Promise<Reply> {
  if (action === "list") {
    const { asOf, ...reply } = await call(
      "files",
      { workspaceId, ...(file ? { path: file } : {}) },
      how,
    );
    return asOf === undefined ? reply : { ...reply, asOf, note: savedAt(asOf) };
  }
  if (action === "put") {
    const local = localFile(file);
    const requestId = crypto.randomUUID();
    const fileId = await send(local, requestId, how);
    const { files } = await call(
      "put",
      { requestId, workspaceId, files: [fileId] },
      how,
    );
    return { status: "copied", workspaceId, ...files[0] };
  }
  const { url, size } = await call("file", { workspaceId, path: file }, how);
  try {
    const { bytes } = await downloadUrl(url, to);
    return {
      status: "copied",
      workspaceId,
      path: file,
      to,
      size: bytes ?? size,
    };
  } catch (error) {
    // Whoever has the link gets the file, so it is in no error.
    const words = error instanceof Error ? error.message : String(error);
    throw new CliError(
      `${file} could not be copied: ${words.replaceAll(url, "").replace(/[\s:]+$/, "")}.`,
      EXIT.ERROR,
      "Try again: each try gets a new link.",
    );
  }
}

const savedAt = (asOf: number): string =>
  `Its computer is asleep. This is what was saved ${new Date(asOf).toLocaleString()}.`;
