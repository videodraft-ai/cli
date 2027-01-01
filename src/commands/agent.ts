/**
 * `videodraft agent ...`: give work to coding agents on the person's Macs or in the cloud.
 *
 *   agent list [--on <place>] [--workspaces]         what there is, and how it is doing
 *   agent start <task> [--on cloud] [--workspace id] a new workspace, or a new chat in one
 *   agent send <chat> <message>                      go on with a chat
 *   agent wait <id> | result <id>                    a task or a chat: until it ends or needs the person
 *   agent files <workspace> [folder]                 look, --get one file, --put one file
 *   agent stop <chat> | archive | delete <workspace>
 *   agent computers | models                         where work can run, and with what
 *   agent computer sleep <name>                      … and wake, restart, rename, resize, move
 *   agent login | logout | about                     who may do it
 *
 * The VideoDraft app on this Mac does it, with the same code as the tools its chats have
 * (`core/mac-app.ts`). In the shell of a chat it follows that chat's mode and shows its
 * cards. In a terminal of the person it acts for them, once they allowed that in the app.
 * It also knows the person's other Macs and says what agents may do there: `--on` takes
 * their names, and their ids begin with `mac:`.
 * Without the app the server does it, for a terminal or an assistant that a person allowed in the
 * browser (`core/agent-cloud.ts`): in the cloud, and on those of their Macs that they picked.
 * `videodraft login` gives that sign-in, too.
 * `core/agent-door.ts` picks one of the two. No key is ever printed.
 */

import fs from "node:fs";
import path from "node:path";
import { InvalidArgumentError, Option, type Command } from "commander";
import { parseDuration, type GlobalFlags } from "../cli/context.js";
import {
  emit,
  fmt,
  kv,
  makeOutput,
  note,
  spinner,
  table,
  type OutputContext,
  type Spinner,
} from "../cli/output.js";
import { openDoor, whichDoor, type Door } from "../core/agent-door.js";
import {
  hasCloudKey,
  loginToCloud,
  logoutOfCloud,
  type SignedIn,
} from "../core/agent-server.js";
import type { AboutAssistant, AssistantModel } from "../core/assistants.js";
import { CliError, EXIT, TimeoutError, UsageError } from "../core/errors.js";
import {
  canAskApp,
  isAppHere,
  isInChat,
  login,
  logout,
  NoAnswer,
  type Reply,
} from "../core/mac-app.js";
import { nextPollDelay } from "../core/poll.js";
import { sleep } from "../core/sleep.js";

/** Any other word for `--on` is the name of a computer: of another Mac in the app, with the
 * cloud sign-in of a Mac or of a computer in the cloud. Only they know which there are. */
const PLACES = ["here", "cloud"];
const DEFAULT_WAIT_MS = 600_000;
/** `wait` rides out a restart of the app or a short outage this long. */
const OUTAGE_MS = 60_000;
/** The first look of a `wait` gets this long, also when the whole wait is shorter. */
const FIRST_LOOK_MS = 1_000;
/** What a `wait` keeps of its time for one last look. */
const LAST_LOOK_MS = 2_000;
/** Between two looks, also when the server took its time for the first one. */
const SHORTEST_PAUSE_MS = 500;

/** What stands in `args` only when it was given. */
const given = (args: Reply): Reply =>
  Object.fromEntries(
    Object.entries(args).filter(([, value]) => value !== undefined),
  );

type Flags = GlobalFlags & { cloud?: boolean };

const outputOf = (command: Command) => {
  const flags = command.optsWithGlobals<Flags>();
  return { out: makeOutput(flags), flags };
};

/** Says which of two sign-ins it is, where there are two. */
const sayWhich = (
  out: OutputContext,
  { via, isOneOfTwo }: Pick<Door, "via" | "isOneOfTwo">,
) => {
  if (isOneOfTwo)
    note(
      out,
      fmt.dim(
        out,
        via === "app"
          ? "With the VideoDraft app on this Mac. --cloud picks the cloud sign-in."
          : "With the cloud sign-in.",
      ),
    );
};

/** Who does it, and how to print what came out. */
const begin = (command: Command) => {
  const { out, flags } = outputOf(command);
  let doing: { what: string; turning: Spinner } | undefined;
  /** How far a file is that goes up or comes down. */
  const progress = (percent: number) =>
    doing?.turning.update(`${doing.what} ${percent}%`);
  const busy = async <T>(what: string, work: () => Promise<T>): Promise<T> => {
    const turning = spinner(out, what);
    doing = { what, turning };
    try {
      return await work();
    } finally {
      turning.stop();
      doing = undefined;
    }
  };
  const door = openDoor(flags.cloud === true, {
    progress,
    tell: (text) => note(out, text),
    ...(flags.waitTimeout
      ? { limitMs: parseDuration(flags.waitTimeout, DEFAULT_WAIT_MS) }
      : {}),
  });
  sayWhich(out, door);
  const show = (reply: Reply, human: (o: OutputContext) => void) =>
    emit(out, door.isOneOfTwo ? { ...reply, via: door.via } : reply, human);
  return { out, flags, door, show, busy, progress };
};

/** The app has no answer to it. */
const cloudOnly = ({ via }: Door, what: string) => {
  if (via === "cloud") return;
  throw new UsageError(
    `${what} works with the cloud sign-in only.`,
    isInChat()
      ? "In a chat of the app, use the app's own tools."
      : hasCloudKey()
        ? "Add --cloud."
        : "Run `videodraft login` first. On a Mac with the app, add --cloud then.",
  );
};

/** The server doesn't know which computer this is, and a name is never a guess. */
const notHere = ({ via }: Door, place: string | undefined) => {
  if (via === "cloud" && place === "here")
    throw new UsageError(
      "The cloud sign-in doesn't know which Mac is here. Name it.",
      "`videodraft agent computers` lists the names.",
    );
};

const say = (text: string) => process.stdout.write(`${text}\n`);

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Of something on another Mac. The app says it with `cloud:` in front of a project. */
const MAC_ID = /^(cloud:)?mac:/;

/** The id of the one that is meant by its id or its name. */
function projectIn(projects: Reply[], wanted: string): string | undefined {
  if (projects.some(({ id }) => id === wanted)) return wanted;
  const name = wanted.trim().toLowerCase();
  const found = projects.filter((one) => one.name?.toLowerCase() === name);
  if (found.length > 1)
    throw new UsageError(
      `${found.length} projects are called "${wanted}".`,
      `Name one by its id: ${found.map((one) => `${one.id} (${[one.path ?? one.repo ?? one.repository ?? "no repository", placeOf(one)].filter(Boolean).join(", ")})`).join(", ")}`,
    );
  return found[0]?.id;
}

const noProject = (
  wanted: string,
  on: string | undefined,
  projects: Reply[],
  more?: string,
) => {
  const names = projects.map((one) =>
    [one.name, one.on && `(${placeOf(one)})`].filter(Boolean).join(" "),
  );
  return new UsageError(
    `There is no project "${wanted}"${on === "cloud" ? " in the cloud" : on ? ` on ${on}` : ""}.`,
    [names.length > 0 ? `There are: ${names.join(", ")}` : "", more]
      .filter(Boolean)
      .join(". ") || undefined,
  );
};

/** A project by its id or its name. `on`: where it is wanted, `isNew`: for new work. */
async function projectOf(
  door: Door,
  wanted: string | undefined,
  on: string | undefined,
  isNew: boolean,
): Promise<string | undefined> {
  if (wanted === undefined || ID.test(wanted) || MAC_ID.test(wanted))
    return wanted;
  if (door.via === "cloud") return projectAtServer(door, wanted, on, isNew);
  const { ask } = door;
  const isOnMac = on !== undefined && !PLACES.includes(on);
  let there: Reply[] = [];
  if (isOnMac) {
    const its = await ask("ade_list_workspaces", { on, limit: 1 });
    there = its.projects ?? [];
    const id = projectIn(there, wanted);
    if (id) return id;
  }
  // One of this Mac also does for another one: the app takes the one with the same
  // repository there, or says that there is none.
  const all = await ask("ade_list_projects");
  if (all.onlyInCloud?.projectId === wanted) return wanted;
  const here: Reply[] = all.projects ?? [];
  const id = projectIn(here, wanted);
  if (id) return id;
  throw noProject(wanted, isOnMac ? on : undefined, isOnMac ? there : here);
}

/** macOS writes "Maya’s Mac mini", and hardly anybody types that sign. */
const plain = (name: unknown) =>
  typeof name === "string" ? name.toLowerCase().replaceAll("’", "'") : name;

/** The same with the cloud sign-in: it knows the projects of the cloud and of its Macs at
 * once, and only those on a Mac say where they are. */
async function projectAtServer(
  { ask }: Door,
  wanted: string,
  on: string | undefined,
  isNew: boolean,
): Promise<string> {
  // New work can go to one computer of the cloud. Projects know only the whole cloud.
  const isNamed = isNew && on !== undefined && on !== "cloud";
  const reply = await ask(
    "ade_list_projects",
    given({ on: isNamed ? undefined : on }),
  );
  const all: Reply[] = reply.projects ?? [];
  const inCloud = all.filter((one) => one.on === undefined);
  const onIt = all.filter(
    (one) => plain(one.on) === plain(on) || one.id.startsWith(`mac:${on}:`),
  );
  // Without a place new work goes to a Mac first. And a Mac takes a project of the cloud
  // when it has the same repository.
  const onMacs = all.filter((one) => one.on !== undefined);
  const places = !isNew
    ? [all]
    : isNamed
      ? [onIt, inCloud]
      : on === "cloud"
        ? [inCloud]
        : [onMacs, inCloud];
  for (const some of places) {
    const id = projectIn(some, wanted);
    if (id) return id;
  }
  throw noProject(wanted, on, all, reply.note);
}

/** Where a file of a workspace goes on this Mac. A chat's workspace has a top, and the app
 * knows it. In a terminal it is as with `cp`: from this folder, and into a folder that is
 * there. */
function placeFor(file: string, to: string | undefined): string | undefined {
  if (isInChat()) return to;
  const place = path.resolve(to ?? ".");
  const isFolder =
    to === undefined ||
    to.endsWith("/") ||
    fs.statSync(place, { throwIfNoEntry: false })?.isDirectory();
  return isFolder ? path.join(place, path.posix.basename(file)) : place;
}

async function textOf(words: string[], what: string): Promise<string> {
  let text = words.join(" ");
  if (text === "-") {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    text = Buffer.concat(chunks).toString("utf8");
  }
  if (!text.trim()) throw new UsageError(`Say what ${what}.`);
  return text.trim();
}

/** What to wait for. A chat can get other work meanwhile, a task stays the same. */
const waitFor = (reply: Reply, chat?: string) =>
  `videodraft agent wait ${reply.taskId ?? reply.chatId ?? chat}`;

const WHERE: Record<string, string> = { here: "this Mac", cloud: "cloud" };
const placeOf = (row: Reply) => WHERE[row.on] ?? String(row.on ?? "");

const NEEDS: Record<string, string> = {
  "sign-in": "needs a sign-in",
  "github-sign-in": "needs a GitHub sign-in",
  credits: "needs credits",
  "plan-approval": "needs a yes to its plan",
  approval: "needs an approval",
  answer: "needs an answer",
};

/** How a chat of the list is doing, in a few words. */
export function chatState(chat: Reply): string {
  if (chat.needs) return NEEDS[chat.needs] ?? `needs ${chat.needs}`;
  if (chat.runStatus && chat.runStatus !== "idle") return chat.runStatus;
  if (chat.failed) return "failed";
  if (chat.queuePaused) return "paused";
  return chat.queuedCount > 0 ? "waiting" : "idle";
}

/** The same for a workspace. */
export function workspaceState(workspace: Reply): string {
  if (workspace.state === "archived") return "archived";
  if (workspace.needs)
    return NEEDS[workspace.needs] ?? `needs ${workspace.needs}`;
  if (workspace.failed) return "failed";
  return String(workspace.computer ?? workspace.state ?? "");
}

const short = (text: unknown, most = 48) => {
  const line = String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > most ? `${line.slice(0, most - 1)}…` : line;
};

/** What was said about it that isn't in the fields shown. */
const notes = (out: OutputContext, reply: Reply) => {
  if (reply.detail) say(String(reply.detail));
  if (reply.note) note(out, String(reply.note));
};

const WAITS = new Set(["starting", "working"]);

const STATES: Record<string, string> = {
  starting: "Starting",
  working: "Working",
  "needs-you": "Needs you",
  finished: "Finished",
  failed: "Failed",
  stopped: "Stopped",
};

/** An agent reads it in a chat and in the cloud: there it is not "you" whose turn it is. */
const stateOf = ({ via }: Door, { state }: Reply): string =>
  state === "needs-you" && (isInChat() || via === "cloud")
    ? "Needs the person"
    : (STATES[state] ?? String(state));

function showTask({ door, show }: ReturnType<typeof begin>, task: Reply): void {
  show(task, (o) => {
    const state = stateOf(door, task);
    const where = [task.workspaceName, placeOf(task)].filter(Boolean);
    note(o, fmt.bold(o, `${state} (${where.join(", ")})`));
    if (task.detail) note(o, String(task.detail));
    if (task.answer) say(String(task.answer));
    if (task.note) note(o, String(task.note));
  });
  if (task.state === "needs-you") process.exitCode = EXIT.NEEDS_PERSON;
  else if (task.state === "failed" || task.state === "stopped")
    process.exitCode = EXIT.ERROR;
}

export function registerAgentCommands(program: Command): void {
  const agent = program
    .command("agent")
    .description(
      "Give work to coding agents on your Macs or in the cloud, and read what came out. `videodraft login` covers it. To let the VideoDraft app on this Mac do it instead, run `videodraft agent login`. A chat of the app needs no login",
    )
    .option(
      "--cloud",
      "do it without the VideoDraft app on this Mac, with the sign-in of `videodraft login`",
    )
    .addHelpText(
      "after",
      `\nExit codes: ${EXIT.NEEDS_PERSON} when the person has to do something (answer, approve, sign in, add credits), 1 when the work failed or was stopped.`,
    );
  /** Without this, an empty one (`--on "$MAC"`) would mean this Mac. */
  const on = (what: string) =>
    new Option("--on <place>", what).argParser((said: string) => {
      const place = said.trim();
      if (place) return place;
      throw new InvalidArgumentError(
        "It takes here, cloud or a name of `videodraft agent computers`.",
      );
    });

  agent
    .command("list")
    .description("Chats and how they are doing, or workspaces")
    .addOption(
      on(
        "only there: here (this Mac), cloud, or the name of another Mac (default: this Mac and the cloud, with the cloud sign-in all its places)",
      ),
    )
    .option("--workspaces", "list workspaces instead of chats")
    .option("--workspace <id>", "only chats of this workspace")
    .option("--project <id or name>", "only this project")
    .option("--archived", "with --workspaces: archived ones too")
    .option("--mine", "cloud sign-in only: what this assistant started")
    .option("--limit <n>", "how many, at most 100")
    .option("--cursor <cursor>", "the next page, from nextCursor")
    .action(async function (this: Command, opts) {
      const { door, show } = begin(this);
      const limit = opts.limit === undefined ? undefined : Number(opts.limit);
      if (limit !== undefined && !(Number.isInteger(limit) && limit > 0))
        throw new UsageError("--limit takes a whole number.");
      notHere(door, opts.on);
      if (opts.mine) cloudOnly(door, "--mine");
      const projectId = await projectOf(door, opts.project, opts.on, false);
      const common = given({ on: opts.on, projectId, limit, mine: opts.mine });
      if (opts.workspaces) {
        const reply = await door.ask("ade_list_workspaces", {
          ...common,
          includeArchived: opts.archived === true,
        });
        show(reply, (o) => {
          const rows: Reply[] = reply.workspaces ?? [];
          if (rows.length === 0) {
            note(o, "No workspaces.");
            return notes(o, reply);
          }
          table(
            o,
            ["STATE", "WHERE", "NAME", "BRANCH", "CHATS", "WORKSPACE"],
            rows.map((row) => [
              workspaceState(row),
              placeOf(row),
              short(row.name),
              short(row.branch, 32),
              String(row.chatCount ?? ""),
              `${row.id}${row.isThisWorkspace ? " (this one)" : ""}`,
            ]),
          );
          if (reply.truncated) note(o, "There are more: use --limit.");
          notes(o, reply);
        });
        return;
      }
      const reply = await door.ask(
        "ade_list_chats",
        given({ ...common, workspaceId: opts.workspace, cursor: opts.cursor }),
      );
      show(reply, (o) => {
        const rows: Reply[] = reply.chats ?? [];
        if (rows.length === 0) {
          note(o, "No chats.");
          return notes(o, reply);
        }
        table(
          o,
          ["STATE", "WHERE", "CHAT", "IN", "ID"],
          rows.map((row) => [
            chatState(row),
            placeOf(row),
            short(row.title),
            short(row.workspaceName, 28),
            `${row.id}${row.isThisChat ? " (this one)" : ""}`,
          ]),
        );
        // It has a | in it.
        if (reply.nextCursor) note(o, `More: --cursor '${reply.nextCursor}'`);
        notes(o, reply);
      });
    });

  /** What `start` and `send` have in common. */
  const withMessage = (command: Command) =>
    command
      .option(
        "--file <path>",
        "to the cloud or another Mac: a file of this computer to send along, repeatable. In the cloud it lands in uploads/",
        (file: string, files: string[] = []) => [...files, file],
      )
      .option(
        "--request-id <id>",
        "only to repeat a call whose answer got lost; nothing starts twice",
      );
  const filesOf = (opts: Reply): Reply =>
    given({ files: opts.file?.map((file: string) => path.resolve(file)) });

  withMessage(
    agent
      .command("start <task...>")
      .description(
        "Give an agent a task, in a new workspace with its own branch or in a new chat of one (- reads the task from stdin)",
      )
      .addOption(
        on(
          "where the new workspace runs: here (this Mac, default), cloud, the name of another Mac or of a cloud computer, or own for a new cloud computer of its own. With the cloud sign-in: a name of `agent computers` (default: the person's Mac, or the cloud when none is picked)",
        ),
      )
      .option(
        "--workspace <id>",
        'a new chat in this workspace instead ("this" is the one you are in)',
      )
      .option(
        "--project <id or name>",
        "the new workspace's project (default: the one you are in)",
      )
      .option("--base <branch>", "the branch the new workspace starts from")
      .option("--name <name>", "the new workspace's name")
      .option("--title <title>", "the chat's title")
      .option("--model <id>", "the model (default: this chat's, or your own)")
      .option("--effort <level>", "the model's effort")
      .addOption(
        new Option(
          "--permission <mode>",
          "the new chat's mode (default: this chat's, or your own)",
        ).choices(["auto", "ask", "plan"]),
      )
      .option("--no-report", "in a chat: don't tell it how this ends")
      .option(
        "--then-sleep",
        "cloud sign-in only: its cloud computer sleeps when nothing works there any more",
      ),
  ).action(async function (this: Command, words: string[], opts) {
    const { door, show, busy } = begin(this);
    const message = await textOf(words, "the agent should do");
    const inOne = opts.workspace !== undefined;
    for (const [flag, value] of [
      ["--on", opts.on],
      ["--project", opts.project],
      ["--base", opts.base],
      ["--name", opts.name],
    ])
      if (inOne && value !== undefined)
        throw new UsageError(
          `${flag} is for a new workspace. Leave it out with --workspace.`,
        );
    notHere(door, opts.on);
    if (opts.thenSleep) cloudOnly(door, "--then-sleep");
    if (door.via === "cloud" && opts.workspace === "this")
      throw new UsageError(
        "--workspace this is for chats of the VideoDraft app. Name a workspace by its id.",
      );
    const args = given({
      message,
      title: opts.title,
      model: opts.model,
      effort: opts.effort,
      permission: opts.permission,
      ...(opts.report === false ? { report: false } : {}),
      thenSleep: opts.thenSleep,
      ...filesOf(opts),
      ...(inOne
        ? {
            workspaceId: opts.workspace === "this" ? undefined : opts.workspace,
          }
        : {
            on: opts.on,
            projectId: await projectOf(door, opts.project, opts.on, true),
            baseBranch: opts.base,
            name: opts.name,
          }),
    });
    const reply = await busy("Starting", () =>
      door.once(
        inOne ? "ade_start_chat" : "ade_create_workspace",
        args,
        opts.requestId,
      ),
    );
    show(reply, (o) => {
      kv(o, [
        [
          "Started",
          `${reply.workspaceName ?? ""} (${placeOf(reply) || "this Mac"})`,
        ],
        ...(reply.taskId ? [["Task", reply.taskId] as [string, string]] : []),
        ["Chat", reply.chatId],
        ["Workspace", reply.workspaceId],
      ]);
      notes(o, reply);
      note(o, fmt.dim(o, waitFor(reply)));
    });
  });

  withMessage(
    agent
      .command("send <chat> <message...>")
      .description(
        "Send a chat a message; a running answer reads it at its next step (- reads it from stdin)",
      )
      .option("--queue", "wait until the running answer ends")
      .option("--no-report", "in a chat, cloud: don't tell it how this ends"),
  ).action(async function (this: Command, chat: string, words: string[], opts) {
    const { door, show, busy } = begin(this);
    const args = {
      chatId: chat,
      message: await textOf(words, "the message is"),
      ...(opts.queue ? { delivery: "queue" } : {}),
      ...(opts.report === false ? { report: false } : {}),
      ...filesOf(opts),
    };
    const reply = await busy("Sending", () =>
      door.once("ade_send_to_chat", args, opts.requestId),
    );
    show(reply, (o) => {
      note(o, `Sent to ${reply.chatTitle ?? reply.chatId ?? chat}.`);
      notes(o, reply);
      note(o, fmt.dim(o, waitFor(reply, chat)));
    });
  });

  agent
    .command("wait <id>")
    .description(
      "Wait until a task ends or needs the person, then print its answer. <id> is the task's, or a chat's for the last work it got (--wait-timeout, default 10m)",
    )
    .action(async function (this: Command, wanted: string) {
      const how = begin(this);
      const { out, flags, door } = how;
      const interval = parseDuration(flags.waitInterval, 3_000);
      const timeout = parseDuration(flags.waitTimeout, DEFAULT_WAIT_MS);
      const began = Date.now();
      const end = began + timeout;
      const lastLook = Math.min(LAST_LOOK_MS, timeout / 10);
      const turning = spinner(out, "Waiting for the agent");
      let id = wanted;
      let last: Reply | undefined;
      let silence: NoAnswer | undefined;
      let answered = began;
      let left = Math.max(timeout, FIRST_LOOK_MS);
      try {
        for (;;) {
          const looked = Date.now();
          const task = await door.look(id, left).catch((error) => {
            // The work goes on without the app when it is in the cloud, and the app may
            // be back in a moment.
            const now = Date.now();
            if (
              !(error instanceof NoAnswer) ||
              (now < end && now - answered >= OUTAGE_MS)
            )
              throw error;
            silence = error;
            return null;
          });
          if (task) {
            last = task;
            answered = Date.now();
            // From here on it is this task, also when the chat gets another one.
            id = task.taskId ?? id;
            turning.update(
              `${stateOf(door, task)}: ${task.workspaceName ?? ""}`,
            );
            if (!WAITS.has(task.state)) {
              turning.stop();
              return showTask(how, task);
            }
          }
          // Less and less often, unless --wait-interval says how often. The server holds a
          // look back until something changes, and that time counts.
          const delay = Math.max(
            SHORTEST_PAUSE_MS,
            nextPollDelay(interval, Date.now() - began, !flags.waitInterval) -
              (door.via === "cloud" ? Date.now() - looked : 0),
          );
          left = end - Date.now();
          if (left <= lastLook) {
            const seconds = `${Math.round(timeout / 1000)} seconds`;
            const late = new TimeoutError(
              last
                ? `It is still going after ${seconds}.`
                : `${door.via === "app" ? "The VideoDraft app" : "VideoDraft's server"} didn't answer in ${seconds}.`,
            );
            late.hint = [
              last ? "It goes on by itself." : silence?.hint,
              `Wait again: videodraft agent wait ${id}`,
            ]
              .filter(Boolean)
              .join(" ");
            late.data = given({ timed_out: true, state: last?.state });
            throw late;
          }
          // However long the pauses are, there is one look right before the end.
          await sleep(Math.min(delay, left - lastLook));
          left = Math.max(1, end - Date.now());
        }
      } finally {
        turning.stop();
      }
    });

  agent
    .command("result <id>")
    .description(
      "A task's answer and how it is doing, at once. With a chat's id: the last work it got",
    )
    .action(async function (this: Command, id: string) {
      const how = begin(this);
      showTask(how, await how.door.ask("ade_agent_task", { id }));
    });

  agent
    .command("files <workspace> [folder]")
    .description(
      "Files of a cloud workspace: list a folder, or copy one file with --get or --put",
    )
    .option(
      "--get <file>",
      "copy this file there to this chat's workspace, or to the folder you are in",
    )
    .option(
      "--to <path>",
      "with --get: where to, from the top of this chat's workspace or from the folder you are in",
    )
    .option(
      "--put <file>",
      "copy this file of this computer into uploads/ there",
    )
    .action(async function (
      this: Command,
      workspaceId: string,
      folder: string | undefined,
      opts,
    ) {
      const { door, show, busy, progress } = begin(this);
      if ([folder, opts.get, opts.put].filter((one) => one).length > 1)
        throw new UsageError("One at a time: a folder, --get or --put.");
      if (opts.to !== undefined && !opts.get)
        throw new UsageError("--to goes with --get.");
      if (!opts.get && !opts.put) {
        const reply = await door.ask(
          "ade_workspace_files",
          given({ workspaceId, action: "list", path: folder }),
        );
        show(reply, (o) => {
          for (const file of (reply.files ?? []) as Reply[]) say(file.path);
          if (reply.left) note(o, `${reply.left} more. Name a folder in it.`);
          notes(o, reply);
        });
        return;
      }
      const args = given({
        workspaceId,
        action: opts.get ? "get" : "put",
        path: opts.get ?? path.resolve(opts.put),
        to: opts.get && placeFor(opts.get, opts.to),
      });
      const reply = await busy("Copying", async () => {
        let copied = await door.ask("ade_workspace_files", args);
        // A big one goes on in the app, and the same request says how far it is.
        while (copied.status === "copying") {
          progress(copied.percent ?? 0);
          await sleep(1_000);
          copied = await door.ask("ade_workspace_files", args);
        }
        return copied;
      });
      show(reply, (o) => {
        say(String(reply.to ?? reply.path));
        notes(o, reply);
      });
    });

  /** One id, one request, and what came of it. */
  const simple = (
    name: string,
    what: "chat" | "workspace",
    description: string,
    op: string,
  ) =>
    agent
      .command(`${name} <${what}>`)
      .description(description)
      .action(async function (this: Command, id: string) {
        const { door, show } = begin(this);
        const reply = await door.ask(op, { [`${what}Id`]: id });
        show(reply, (o) => {
          const title = reply.workspaceName ?? reply.chatTitle ?? reply.title;
          say([title, reply.status ?? "done"].filter(Boolean).join(": "));
          notes(o, reply);
        });
      });
  simple("stop", "chat", "Stop a chat's running answer", "ade_stop_chat");
  simple(
    "archive",
    "workspace",
    "Put a workspace away; it can come back",
    "ade_archive_workspace",
  );
  simple(
    "delete",
    "workspace",
    "Delete a workspace for good. The app asks the person, unless this chat made it in the cloud and nothing gets lost. With the cloud sign-in it works only when nothing gets lost",
    "ade_delete_workspace",
  );

  agent
    .command("computers")
    .description("Where work can run: this Mac, your other Macs and the cloud")
    .option(
      "--wake [name]",
      "turn this cloud computer on (cloud sign-in: default is the usual one)",
    )
    .option(
      "--sleep [name]",
      "put a cloud computer to sleep; it stays on while something works there",
    )
    .action(async function (this: Command, opts) {
      const { door, show } = begin(this);
      if (opts.wake && opts.sleep)
        throw new UsageError("One at a time: --wake or --sleep.");
      if (opts.wake || opts.sleep) {
        const name = opts.wake ?? opts.sleep;
        const op = opts.wake ? "wake" : "sleep";
        const reply = await changeComputer(
          door,
          op,
          name === true ? {} : { computer: name },
        );
        show(reply, (o) => showChange(o, op, reply));
        return;
      }
      const reply = await door.ask("ade_list_computers");
      const computers: Reply[] = reply.computers ?? [];
      show(reply, (o) => {
        table(
          o,
          ["NAME", "STATE", "WORKSPACES", "WORKING", "--on"],
          computers.map((one) => [
            String(one.name ?? one.id),
            String(one.state ?? "").replace("_", " "),
            String(one.workspaces ?? ""),
            String(one.working ?? ""),
            `${one.on ?? ""}${one.usual ? " (the usual one)" : ""}`,
          ]),
        );
        // Why agents may not work there.
        for (const { name, note: why } of computers)
          if (why)
            note(o, String(why).includes(name) ? why : `${name}: ${why}`);
        notes(o, reply);
      });
    });

  agent
    .command("computer <action> <name> [value]")
    .description(
      "Change a cloud computer, by its name in `agent computers`: sleep, wake, restart, `rename <name> <new name>`, `resize <name> <size>`, or `move <workspace> <name>` to bring a workspace there. It never stops any work. With the cloud sign-in: sleep and wake",
    )
    .option(
      "--when-done",
      "for sleep, restart and resize: as soon as nothing works there",
    )
    .action(async function (
      this: Command,
      action: string,
      name: string,
      value: string | undefined,
      opts,
    ) {
      const { door, show } = begin(this);
      const its = COMPUTER_ACTIONS[action];
      if (!its)
        throw new UsageError(
          `There is no "${action}". It is one of: ${Object.keys(COMPUTER_ACTIONS).join(", ")}.`,
        );
      if ((its.value === undefined) !== (value === undefined))
        throw new UsageError(
          its.value === undefined
            ? `${action} takes only the computer's name.`
            : `Say ${its.value}.`,
          `videodraft agent computer ${its.usage}`,
        );
      if (opts.whenDone && !its.canWait)
        throw new UsageError(
          "--when-done goes with sleep, restart and resize.",
        );
      const reply = await changeComputer(
        door,
        action,
        given({
          ...its.args(name, value ?? ""),
          when: opts.whenDone ? "done" : undefined,
        }),
      );
      show(reply, (o) => showChange(o, action, reply));
    });

  agent
    .command("models")
    .description("Cloud sign-in only: what --model of `agent start` takes")
    .addOption(on("for this computer, by its name in `agent computers`"))
    .option("--workspace <id>", "for a new chat in this workspace")
    .action(async function (this: Command, opts) {
      const { door, show } = begin(this);
      cloudOnly(door, "`videodraft agent models`");
      notHere(door, opts.on);
      const reply = await door.ask(
        "models",
        given({ on: opts.on, workspaceId: opts.workspace }),
      );
      show(reply, (o) => {
        table(
          o,
          ["MODEL", "NAME", "EFFORT", "PAID WITH"],
          ((reply.models ?? []) as AssistantModel[]).map((model) => [
            model.id,
            model.label,
            model.efforts
              .map((one) => (one === model.defaultEffort ? `${one}*` : one))
              .join(" "),
            model.pays === "credits" ? "credits" : "the person's own plan",
          ]),
        );
        note(o, fmt.dim(o, "* without --effort"));
        notes(o, reply);
      });
    });

  agent
    .command("about")
    .description(
      "Cloud sign-in only: what this assistant may do, where, and what it has used today",
    )
    .action(async function (this: Command) {
      const { door, show } = begin(this);
      cloudOnly(door, "`videodraft agent about`");
      const reply = await door.ask("about");
      show(reply, () => showAbout(reply as AboutAssistant));
    });

  agent
    .command("login")
    .description(
      "Let the VideoDraft app on this Mac do the work of this terminal: it asks you once. Without the app, or with --cloud, it is for an assistant: a person says yes in the browser and picks what it may do and where. Your own terminal needs only `videodraft login`, and a chat of the app needs nothing",
    )
    .option("--cloud", "in the browser, also when the app is on this Mac")
    .option(
      "--name <name>",
      "cloud only: who asks, as the person will see it, like your assistant's name",
    )
    .option(
      "--no-wait",
      "cloud only: print the address and the code and end. Run login again to go on",
    )
    .action(async function (this: Command, opts) {
      const { out, flags } = outputOf(this);
      if (isInChat() || (!flags.cloud && isAppHere())) {
        if (opts.name !== undefined || opts.wait === false)
          throw new UsageError("--name and --no-wait go with --cloud.");
        return loginToApp(out);
      }
      await loginWithCode(out, {
        name: opts.name,
        isWaiting: opts.wait,
        command: isAppHere()
          ? "`videodraft agent login --cloud`"
          : "`videodraft agent login`",
      });
    });

  agent
    .command("logout")
    .description("End what `videodraft agent login` allowed")
    .action(async function (this: Command) {
      const { out, flags } = outputOf(this);
      const door = whichDoor(flags.cloud === true);
      sayWhich(out, door);
      if (door.via === "cloud") {
        const how = await logoutOfCloud("`videodraft agent logout`");
        const words = {
          none: "Nobody was signed in.",
          done: "Done. The key is deleted and works nowhere any more. What it started goes on.",
          only_here: ONLY_HERE,
        };
        emit(out, { allowed: false, server_told: how !== "only_here" }, (o) =>
          note(o, words[how]),
        );
        return;
      }
      const how = await logout();
      const words = {
        none: "No terminal of yours was allowed.",
        done: "Done. Your terminals can't use the app any more.",
        only_here:
          "Done. The key is deleted. The app isn't open, so its line in Settings > Remote control stays until you remove it there.",
      };
      emit(out, { allowed: false, app_told: how !== "only_here" }, (o) =>
        note(o, words[how]),
      );
    });
}

/** After signing out while the server couldn't be told. */
export const ONLY_HERE =
  "The key is deleted here, but VideoDraft's server couldn't be reached. Until its person removes the assistant in VideoDraft, in Settings, the key would still work.";

const CHANGES: Record<string, Record<string, string>> = {
  wake: { going: "turning on", done: "on" },
  sleep: {
    going: "going to sleep",
    done: "asleep",
    waits: "sleeps when the work there is done",
    busy: "stays on, because something works there",
  },
  restart: {
    going: "restarting",
    done: "asleep, so nothing had to restart",
    waits: "restarts when the work there is done",
    busy: "not restarted, because something works there",
  },
  rename: { done: "that is its name now" },
  resize: {
    going: "getting its new size",
    done: "has its new size",
    waits: "gets its new size when the work there is done",
    busy: "keeps its size, because something works there",
  },
  move: {
    done: "the workspace is there",
    waits: "the workspace moves there when nothing works in it",
  },
};

interface ComputerAction {
  usage: string;
  /** What comes after the name, if anything. */
  value?: string;
  canWait?: boolean;
  args: (name: string, value: string) => Reply;
}
const named = (computer: string): Reply => ({ computer });
const COMPUTER_ACTIONS: Record<string, ComputerAction> = {
  sleep: { usage: "sleep <name>", canWait: true, args: named },
  wake: { usage: "wake <name>", args: named },
  restart: { usage: "restart <name>", canWait: true, args: named },
  rename: {
    usage: "rename <name> <new name>",
    value: "what it is called from now on",
    args: (computer, name) => ({ computer, name }),
  },
  resize: {
    usage: "resize <name> <size>",
    value: "which size: standard, large, xl or max",
    canWait: true,
    args: (computer, size) => ({ computer, size }),
  },
  move: {
    usage: "move <workspace> <name>",
    value: "which computer it moves to",
    args: (workspaceId, to) => ({ workspaceId, to }),
  },
};

/** The app has one op for all of them. The server lets assistants do two. */
async function changeComputer(
  door: Door,
  action: string,
  args: Reply,
): Promise<Reply> {
  if (door.via === "cloud") {
    if (action !== "sleep" && action !== "wake")
      throw new UsageError(
        `With the cloud sign-in there is no ${action}: only sleep and wake.`,
        "The person does the rest in VideoDraft, in the Computer tab.",
      );
    return door.ask(action, args);
  }
  if (action !== "move" && !args.computer)
    throw new UsageError(
      `Say which computer: --${action} <name>.`,
      "`videodraft agent computers` lists the names.",
    );
  return door.ask("ade_computer", { op: action, ...args });
}

function showChange(o: OutputContext, action: string, reply: Reply): void {
  say(`${reply.computer}: ${CHANGES[action]?.[reply.status] ?? reply.status}`);
  for (const work of (reply.works ?? []) as string[]) say(`  ${work}`);
  notes(o, reply);
}

const MAY: Record<string, string> = {
  watch: "see the work and how it is doing",
  read: "see the work and read its results",
  delegate: "start work and read its results",
};

const PLACE_NAMES: Record<string, string> = {
  cloud: "the person's cloud computers",
  own: "a cloud computer of its own",
};

/** A Mac is only an id here. Its name is in `videodraft agent computers`. */
function placesOf(places: string[]): string {
  const macs = places.filter((place) => MAC_ID.test(place)).length;
  const others = places.filter((place) => !MAC_ID.test(place));
  return [
    ...(macs > 0 ? [macs === 1 ? "a Mac" : `${macs} Macs`] : []),
    ...others.map((place) => PLACE_NAMES[place] ?? place),
  ].join(", ");
}

function showAbout({
  name,
  may,
  projects,
  places,
  personChats,
  media,
  today,
}: AboutAssistant) {
  const o = makeOutput({});
  kv(o, [
    ["Name", name],
    ["May", MAY[may] ?? may],
    [
      "Projects",
      projects === "all" ? "all" : projects.map((one) => one.name).join(", "),
    ],
    ["Places", placesOf(places)],
    [
      "Own chats",
      personChats === undefined
        ? undefined
        : personChats
          ? "may write in the person's own chats, too"
          : "only reads in the person's own chats",
    ],
    [
      "Media",
      media === undefined
        ? undefined
        : media
          ? "makes images, videos, sound and 3D itself, too"
          : "only through agents",
    ],
    ["Credits", today && `${today.credits} used today`],
  ]);
}

async function loginToApp(out: OutputContext): Promise<void> {
  let turning: Spinner | undefined;
  try {
    const allowed = await login((code) => {
      // Also with --json: without the number nobody can compare it.
      process.stderr.write(
        `VideoDraft asks you now if this terminal may start and read work.\nAllow it there only if it shows the same number: ${code}\n`,
      );
      turning = spinner(out, "Waiting for your answer in the app");
    });
    turning?.stop();
    emit(out, { allowed: true, already: allowed === null }, (o) => {
      note(
        o,
        allowed
          ? "Allowed, for every terminal of yours on this Mac. End it with `videodraft agent logout`, or in the app in Settings > Remote control."
          : "Your terminal may use the app already.",
      );
      note(o, fmt.dim(o, "videodraft agent list"));
    });
  } catch (error) {
    if (error instanceof NoAnswer)
      error.hint = [error.hint, "Without the app: `videodraft login`."]
        .filter(Boolean)
        .join(" ");
    throw error;
  } finally {
    turning?.stop();
  }
}

/** With an address and a code, which a person allows on any device. */
export async function loginWithCode(
  out: OutputContext,
  how: { name?: string; isWaiting: boolean; command: string },
): Promise<SignedIn> {
  let turning: Spinner | undefined;
  /** Also with --json: the person needs it, and that is on stdout only at the end. */
  const ask = ({ code, url }: { code: string; url: string }) =>
    process.stderr.write(
      `Open this address, and allow it only if the page shows the same code:\n\n  ${url}\n  ${code}\n\n`,
    );
  try {
    const signedIn = await loginToCloud({
      ...how,
      onAsk: (asked) => {
        ask(asked);
        turning = spinner(out, "Waiting for the person's answer");
      },
    });
    turning?.stop();
    if (signedIn.state === "waiting") {
      const { code, url, endsAt } = signedIn;
      emit(
        out,
        {
          allowed: false,
          waiting: true,
          ...{ url, code },
          ends_at: new Date(endsAt).toISOString(),
        },
        (o) => {
          ask(signedIn);
          note(
            o,
            `Then run ${how.command} again. The code is good for 10 minutes.`,
          );
        },
      );
      return signedIn;
    }
    const { state, assistant } = signedIn;
    const account = state === "allowed" ? signedIn.account : undefined;
    emit(
      out,
      given({
        allowed: true,
        already: state === "already",
        account,
        assistant,
      }),
      (o) => {
        showAbout(assistant);
        note(
          o,
          state === "already"
            ? "This terminal is signed in already."
            : `Allowed by ${account ?? "a VideoDraft account without an email"}. If you don't know this account, run ${how.command.replace("login", "logout")}.`,
        );
        if (canAskApp()) sayWhich(o, { via: "app", isOneOfTwo: true });
      },
    );
    return signedIn;
  } finally {
    turning?.stop();
  }
}
