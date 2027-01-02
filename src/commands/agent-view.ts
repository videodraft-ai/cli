/** What `videodraft agent` prints of a chat, a project and a workspace's changes. */

import { fmt, kv, note, table, type OutputContext } from "../cli/output.js";
import type {
  AssistantAsk,
  AssistantBranch,
  AssistantHit,
  AssistantMethods,
  AssistantPullRequest,
  AssistantTurn,
} from "../core/assistants.js";

const say = (text: string) => process.stdout.write(`${text}\n`);

/** For a shell. */
export const quoted = (word: string): string =>
  /^[\w.:-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`;

const indented = (text: string): string => text.replace(/^(?=.)/gm, "  ");

/* ---- what waits for an answer ---------------------------------------------------------- */

const KINDS: Record<string, string> = {
  permission: "Approval",
  question: "Question",
  form: "Form",
  plan: "Plan",
  spend: "Credits",
};
const oneOf = (all: string[] | undefined): string =>
  all?.length ? ` (${all.join(" | ")})` : "";

/** What says yes and no to it. */
function waysToAnswer(ask: AssistantAsk): string[] {
  const keys = [...(ask.questions ?? []), ...(ask.fields ?? [])].map(
    ({ key }) => key,
  );
  const ways: Record<string, string> = {
    allow: "--allow",
    deny: "--deny",
    answers:
      keys.length > 1
        ? keys.map((key) => `--answer ${quoted(key)}="<answer>"`).join(" ")
        : keys.length === 1
          ? '--text "<answer>"'
          : "--allow",
  };
  // A way that is new since this version says nothing here.
  return ask.takes.flatMap((way) => ways[way] ?? []);
}

/** Each card that waits in a chat, and the command that answers it. */
export function showAsks(
  o: OutputContext,
  chatId: string,
  asks: AssistantAsk[] = [],
): void {
  for (const ask of asks) {
    note(o, `\n${fmt.bold(o, KINDS[ask.kind] ?? "Waits")}: ${ask.text}`);
    if (ask.tool)
      note(o, indented([ask.tool, ask.input].filter(Boolean).join(": ")));
    if (ask.credits !== undefined) note(o, `  ${ask.credits} credits`);
    if (ask.plan) note(o, indented(ask.plan));
    for (const { key, question, options, multiSelect } of ask.questions ?? [])
      note(
        o,
        `  ${key}: ${question}${oneOf(options.map(({ label }) => label))}${multiSelect ? ", or several of them" : ""}`,
      );
    for (const { key, title, type, required, choices } of ask.fields ?? [])
      note(
        o,
        `  ${key}: ${title ?? type}${oneOf(choices)}${required ? "" : ", optional"}`,
      );
    if (ask.note) note(o, `  ${ask.note}`);
    const ways = waysToAnswer(ask).join("   or ");
    if (ways)
      note(
        o,
        fmt.dim(
          o,
          `  videodraft agent answer ${quoted(chatId)} ${quoted(ask.id)} ${ways}`,
        ),
      );
  }
}

/* ---- what was said --------------------------------------------------------------------- */

const ENDS: Record<string, string> = {
  error: "It ended with an error.",
  cancelled: "It was stopped.",
};

/** A page of a chat, the oldest first as it was said. */
export function showTurns(
  o: OutputContext,
  turns: AssistantTurn[],
  agent: string,
): void {
  for (const turn of turns) {
    const at = new Date(turn.startedAt);
    const when = Number.isNaN(at.getTime()) ? "" : at.toLocaleString();
    say(
      fmt.bold(
        o,
        [`#${turn.index}`, turn.from ?? "The person", when]
          .filter(Boolean)
          .join("  "),
      ),
    );
    say(turn.user);
    say(fmt.bold(o, `\n${agent}`));
    say(turn.assistant || (turn.running ? "…" : "(no words)"));
    const end =
      turn.error ??
      ENDS[turn.outcome ?? ""] ??
      (turn.running
        ? "It is still working."
        : turn.interrupted
          ? "It was cut off."
          : undefined);
    if (end) say(fmt.dim(o, end));
    if (turn.truncated)
      say(fmt.dim(o, "Shortened. --max-chars 30000 shows more."));
    say("");
  }
}

/** Where words were found. */
export function showHits(
  o: OutputContext,
  hits: Array<Partial<AssistantHit>>,
): void {
  for (const hit of hits) {
    const where = [
      hit.workspaceName,
      hit.on && PLACES[hit.on] !== undefined ? PLACES[hit.on] : hit.on,
    ]
      .filter(Boolean)
      .join(", ");
    say(`${fmt.bold(o, hit.chatTitle || "Untitled")} (${where})`);
    for (const { turnIndex, snippet } of hit.snippets ?? [])
      say(
        `  ${turnIndex === null ? "" : `#${turnIndex} `}${snippet.replace(/\s+/g, " ").trim()}`,
      );
    say(fmt.dim(o, `  videodraft agent read ${hit.chatId}`));
  }
}
const PLACES: Record<string, string> = { here: "this Mac", cloud: "cloud" };

/* ---- what was done ------------------------------------------------------------------- */

const count = (many: number, one: string, more = `${one}s`) =>
  `${many} ${many === 1 ? one : more}`;

/** "#12 open, 3 checks passed, failed: lint" */
export function pullRequestOf(pr: AssistantPullRequest | null): string {
  if (!pr) return "";
  const { passed, running, failed } = pr.checks;
  return [
    `#${pr.number} ${pr.state}`,
    passed > 0 && `${count(passed, "check")} passed`,
    running > 0 && `${running} running`,
    failed.length > 0 && `failed: ${failed.join(", ")}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** What of the work isn't at GitHub yet, or isn't in the branch where it goes. */
const openWork = ({ uncommitted, unpushed, ahead, base }: AssistantBranch) =>
  [
    uncommitted > 0 && `${count(uncommitted, "file")} not committed`,
    unpushed > 0 && `${count(unpushed, "commit")} not pushed`,
    ahead > 0 && `${count(ahead, "commit")} ahead of ${base ?? "its base"}`,
  ]
    .filter(Boolean)
    .join(", ");

type Changes = AssistantMethods["changes"]["out"];
const LETTERS: Record<Changes["files"][number]["status"], string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
};

const sizeOf = (bytes: number): string => {
  if (bytes < 1_000) return `${bytes} B`;
  const steps = ["KB", "MB", "GB", "TB"];
  let size = bytes / 1_000;
  let at = 0;
  for (; size >= 999.5 && at < steps.length - 1; at++) size /= 1_000;
  return `${size < 9.95 ? size.toFixed(1) : Math.round(size)} ${steps[at]}`;
};

export function showChanges(o: OutputContext, its: Changes): void {
  const { git, files, diff, left, noGit } = its;
  // Of a folder without Git history there are only its files to show.
  if (diff !== undefined && !(noGit && !diff)) {
    say(diff || "Nothing changed in it.");
    if (its.truncated) note(o, "Shortened: it is longer than this.");
    return;
  }
  if (git)
    kv(o, [
      [
        "Branch",
        [git.branch, git.repo && `(${git.repo})`].filter(Boolean).join(" "),
      ],
      ["Open work", openWork(git) || "none"],
      [
        "Pull request",
        git.pr ? `${pullRequestOf(git.pr)}  ${git.pr.url}` : "none",
      ],
    ]);
  // Without Git history nobody knows if something changed, and its note says so.
  if (noGit) {
    if (files.length > 0)
      table(
        o,
        ["FILE", "SIZE", "LAST CHANGED"],
        files.map(({ path, size, modifiedAt }) => [
          path,
          size === undefined ? "" : sizeOf(size),
          modifiedAt ? new Date(modifiedAt).toLocaleString() : "",
        ]),
      );
  } else if (files.length === 0) note(o, "No file changed.");
  else
    table(
      o,
      ["", "FILE", "ADDED", "REMOVED"],
      files.map((file) => [
        LETTERS[file.status] ?? "?",
        file.path,
        String(file.added),
        String(file.removed),
      ]),
    );
  if (left) note(o, `${count(left, "more file")}.`);
  if (git?.note) note(o, git.note);
}

type Project = AssistantMethods["project"]["out"];

/** How the lists say it. */
interface Words {
  place: string;
  activityOf: (one: { working?: number; waiting?: number }) => string;
  workspaceState: (one: Project["workspaces"][number]) => string;
  chatState: (one: Project["recent"][number]) => string;
}

export function showProject(
  o: OutputContext,
  its: Project,
  { place, activityOf, workspaceState, chatState }: Words,
): void {
  const { project, workspaces, more, archived } = its;
  const repos = project.repos ?? (project.repo ? [project.repo] : []);
  kv(o, [
    ["Project", `${project.name} (${place})`],
    [
      repos.length > 1 ? "Repositories" : "Repository",
      repos.join(", ") || "none",
    ],
    [
      "Workspaces",
      `${project.workspaceCount}${archived ? `, and ${archived} archived` : ""}`,
    ],
    [
      "Chats now",
      // An older server doesn't count them.
      project.working === undefined
        ? undefined
        : activityOf(project) || "none works or waits",
    ],
    ["Id", project.id],
  ]);
  if (workspaces.length > 0) {
    say("");
    const isBusy = workspaces.some((one) => activityOf(one));
    table(
      o,
      [
        ...["STATE", ...(isBusy ? ["CHATS NOW"] : []), "WORKSPACE", "BRANCH"],
        ...["OPEN WORK", "PULL REQUEST", "ID"],
      ],
      workspaces.map((one) => [
        workspaceState(one),
        ...(isBusy ? [activityOf(one)] : []),
        one.name,
        one.git?.branch ?? one.branch ?? "",
        one.git ? openWork(one.git) : "",
        pullRequestOf(one.git?.pr ?? null),
        one.id,
      ]),
    );
    if (more)
      note(
        o,
        `${count(more, "more workspace")}: videodraft agent list --workspaces --project ${project.id}`,
      );
  }
  const chats = [...its.waiting, ...its.working, ...its.recent];
  if (chats.length === 0) return;
  say("");
  table(
    o,
    ["STATE", "CHAT", "IN", "ID"],
    chats.map((chat) => [
      chatState(chat),
      chat.title,
      chat.workspaceName,
      chat.id,
    ]),
  );
}
