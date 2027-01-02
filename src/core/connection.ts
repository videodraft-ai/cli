/**
 * Who asks here, through what, and whether it answers: for `videodraft capabilities`, which is
 * `videodraft doctor`, too. Everything is only looked at. Nothing is started, signed in or
 * spent, and no key is ever in what comes out.
 *
 * Three sign-ins are easily taken for each other, and each can be there without the others:
 * the one that makes media, the app on this Mac, and the cloud sign-in for agents.
 */

import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { updateCommand } from "../cli/update-check.js";
import { VERSION } from "../version.js";
import { call, hasCloudKey } from "./agent-server.js";
import type { AboutAssistant } from "./assistants.js";
import { CliError, EXIT } from "./errors.js";
import {
  askApp,
  canAskApp,
  isAppHere,
  isInChat,
  type Reply,
} from "./mac-app.js";

/** So long somebody waits for each of them. */
const LOOK_MS = 6_000;

/* ---- this command, and the one that a shell finds ------------------------------------------ */

/** The first program of this name on PATH. */
export function onPath(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const ends =
    process.platform === "win32"
      ? (env.PATHEXT ?? ".EXE;.CMD").split(";").concat("")
      : [""];
  for (const dir of (env.PATH ?? "").split(path.delimiter))
    for (const end of ends)
      try {
        const file = path.join(dir, name + end);
        if (dir !== "" && fs.statSync(file).isFile()) return file;
      } catch {
        // Not here.
      }
  return undefined;
}

const real = (file: string): string => {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
};

/** The version of an installed copy, from its package. It is never run for that. */
function versionOf(file: string): string | undefined {
  for (
    let folder = path.dirname(real(file)), i = 0;
    i < 4;
    folder = path.dirname(folder), i++
  )
    try {
      const text = fs.readFileSync(path.join(folder, "package.json"), "utf8");
      const its = JSON.parse(text);
      if (its.name === "videodraft" && typeof its.version === "string")
        return its.version;
    } catch {
      // Higher up, or nowhere.
    }
  return undefined;
}

export interface ThisCommand {
  version: string;
  path: string;
  /** What `videodraft` means in this shell, when that is another copy. */
  on_path?: { path: string; version?: string; note: string };
}

/** An old copy on PATH looks like a broken login: it doesn't know newer commands. */
export function thisCommand(
  env: NodeJS.ProcessEnv = process.env,
  at = fileURLToPath(import.meta.url),
): ThisCommand {
  const running = { version: VERSION, path: at };
  const found = onPath("videodraft", env);
  const rootOf = (file: string) => path.dirname(path.dirname(real(file)));
  if (!found || real(at).startsWith(rootOf(found) + path.sep)) return running;
  const version = versionOf(found);
  // The app's own copy is no package, and it comes with the app.
  if (!version || version === VERSION) return running;
  // A chat of the app has a copy that fits the app, and nothing needs to be installed for it.
  const update = updateCommand(real(found));
  const help = isInChat(env)
    ? ' In this chat use "$VIDEODRAFT_CLI_BIN".'
    : update
      ? ` Update it: ${update}`
      : "";
  return {
    ...running,
    on_path: {
      path: found,
      version,
      note: `In this shell \`videodraft\` is version ${version}, and this one is ${VERSION}. An older one doesn't know newer commands.${help}`,
    },
  };
}

/* ---- the sign-ins -------------------------------------------------------------------------- */

export interface SignIn {
  works: boolean | null;
  /** Whose rights it has. */
  as?: string;
  /** What it says of itself. */
  details?: Reply;
  note?: string;
  /** What helps. */
  next?: string;
}

const MODE: Record<string, string> = { auto: "Auto", ask: "Ask", plan: "Plan" };

/** Who asks through the app on this Mac. Settings > Remote control has the same terminal. */
export const whoAsks = (as: Reply = {}): string =>
  as.kind === "chat"
    ? `the chat "${as.title || "Untitled"}", in ${MODE[as.permission] ?? as.permission}`
    : `your terminal "${as.name ?? "Terminal"}"`;

const problemOf = (error: unknown): { reason?: string; note: string } => {
  const note = error instanceof Error ? error.message : String(error);
  const data = error instanceof CliError ? (error.data as Reply) : undefined;
  return { reason: data?.reason, note };
};

/** The app on this Mac. */
export async function signInOfApp(
  env: NodeJS.ProcessEnv = process.env,
): Promise<SignIn> {
  if (!canAskApp(env))
    return isInChat(env)
      ? {
          works: false,
          note: "This shell of a chat has no key for the app. Use the app's own tools in this chat.",
        }
      : isAppHere(env)
        ? {
            works: false,
            note: "The VideoDraft app is on this Mac, and this terminal has not been allowed to use it.",
            next: "videodraft agent login",
          }
        : {
            works: false,
            note: "There is no VideoDraft app on this computer.",
          };
  try {
    const its = await askApp("ade_connection", {}, LOOK_MS);
    return { works: true, as: whoAsks(its.as), details: its };
  } catch (error) {
    const { reason, note } = problemOf(error);
    if (reason === "old_app")
      return {
        works: true,
        note: "It is allowed. The app is from before 0.31 and can't say more, and newer commands need an update of it.",
      };
    const hint = error instanceof CliError ? error.hint : undefined;
    return { works: false, note, ...(hint ? { next: hint } : {}) };
  }
}

const CAN: Record<string, string> = {
  watch: "sees the work",
  read: "reads results",
  delegate: "starts work and reads results",
};

/** The cloud sign-in for agents, which also reaches the Macs that its person picked. */
export async function signInOfCloud(
  env: NodeJS.ProcessEnv = process.env,
): Promise<SignIn> {
  if (isInChat(env))
    return { works: false, note: "A chat of the app works through the app." };
  if (!hasCloudKey())
    return {
      works: false,
      note: "No cloud sign-in for agents here.",
      next: "videodraft login",
    };
  try {
    const me = (await call(
      "me",
      {},
      { withinMs: LOOK_MS, outageMs: 0, limitMs: 0 },
    )) as AboutAssistant;
    const { name, may, projects, places, media, personChats, today } = me;
    const where =
      projects === "all"
        ? "in all projects that its person shows"
        : `in ${projects.length} picked ${projects.length === 1 ? "project" : "projects"}`;
    return {
      works: true,
      as: `the assistant "${name}", which ${CAN[may] ?? may} ${where}`,
      details: {
        ...{ name, may, projects, places, media, personChats, today },
      },
    };
  } catch (error) {
    const { note } = problemOf(error);
    const isOver = error instanceof CliError && error.exitCode === EXIT.AUTH;
    return {
      // No answer says nothing about the sign-in.
      works: isOver ? false : null,
      note,
      ...(isOver ? { next: "videodraft login" } : {}),
    };
  }
}

/* ---- the editor ------------------------------------------------------------------------------ */

export interface EditorNow {
  status: "running" | "stopped" | "unknown";
  version?: string;
  mode?: string;
  /** This command and the running editor are from different builds. */
  compatible?: false;
  note?: string;
}

/** `status` of the editor's command starts nothing and opens no project. */
export const editorNow = (command: string): Promise<EditorNow> =>
  new Promise((done) => {
    const child = execFile(
      command,
      ["status"],
      { timeout: LOOK_MS, maxBuffer: 1 << 20 },
      (error, stdout) => {
        let its: Reply | undefined;
        try {
          its = JSON.parse(stdout.trim().split("\n").at(-1) ?? "").result;
        } catch {
          // It said something else.
        }
        if (!its)
          return done({
            status: "unknown",
            note: error
              ? "The editor's command gave no answer."
              : "The editor's command said nothing that this version knows.",
          });
        const isApart = String(its.compatible) === "false";
        done({
          status: its.status === "running" ? "running" : "stopped",
          ...(its.editorVersion ? { version: String(its.editorVersion) } : {}),
          ...(its.mode ? { mode: String(its.mode) } : {}),
          ...(isApart ? { compatible: false as const } : {}),
          ...(isApart && its.message ? { note: String(its.message) } : {}),
        });
      },
    );
    child.stdin?.end();
  });

export const thisMachine = () => ({
  name: os.hostname().replace(/\.(local|lan|home)$/i, ""),
  system: `${process.platform} ${os.release()} ${process.arch}`,
  node: process.versions.node,
});
