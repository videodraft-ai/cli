/**
 * What `videodraft agent` and the agent server say to each other when it works without the
 * app on a Mac: `POST /v1/assistant/<name>`, JSON in and out, `Authorization: Bearer vda_…`.
 *
 * A copy from the server's own files. Don't change it here: tests/cli-assistants.test.ts in
 * the web app's repo compares both, and writes this one.
 */

export const ASSISTANT_KEY = "vda_";
export const LONGEST_WAIT_MS = 25_000;
export const LONGEST_ASSISTANT_NAME = 40;

export type ApprovalMode = "auto" | "ask" | "plan";
export type ComputerSize = "quick" | "standard" | "large" | "xl" | "max";
export type AssistantMay = "watch" | "read" | "delegate";
export type AssistantPlace =
  | "cloud"
  | "own"
  | `computer:${string}`
  | `mac:${string}`;

/* ---- answers --------------------------------------------------------------------- */

export interface AboutAssistant {
  id: string;
  name: string;
  may: AssistantMay;
  projects: "all" | Array<{ id: string; name: string }>;
  places: AssistantPlace[];
  /** Only for who may `delegate`. `true`: `send` and `start` also work in its person's own
   * chats and workspaces. `false`: there it can only read. */
  personChats?: boolean;
  /** Only for who may `delegate`. `true`: the other commands of `videodraft` work with the same
   * key (images, videos, sound, 3D, Drive). `false`: its person hasn't allowed that. */
  media?: boolean;
  /** The credits that its tasks have used today. Only for who may `delegate`. */
  today?: { credits: number; endsAt: number };
}

export interface AssistantComputer {
  id: string;
  name: string;
  /** What `on` takes for it. */
  on: string;
  state: "on" | "starting" | "asleep";
  size: ComputerSize;
  creditsHour: number;
  workspaces: number;
  working: number;
  /** Where a task goes without `on`. */
  usual?: true;
}

/** One of its person's Macs where it may work. */
export interface AssistantMac {
  id: string;
  name: string;
  /** What `on` takes for it. */
  on: string;
  /** `away`: it can't be reached right now. `not_allowed`: it is off there, and only its person
   * can turn it on. `old_app`: the VideoDraft app there has to be updated first. */
  state: "ready" | "away" | "not_allowed" | "old_app";
  /** Where a task goes without `on`. */
  usual?: true;
}

export interface AssistantProject {
  id: string;
  name: string;
  source: string;
  repo?: string;
  /** All repositories that it begins with (`owner/name`). Missing: none, or an older server. */
  repos?: string[];
  /** Missing: in the cloud. Else the name of the Mac that it is on. */
  on?: string;
  workspaceCount: number;
  /** When something last happened in a chat there. */
  lastActivity?: string;
  /** How many of its chats work right now, and how many wait for an answer. */
  working?: number;
  waiting?: number;
}

export interface AssistantModel {
  id: string;
  label: string;
  provider: string;
  efforts: string[];
  defaultEffort: string;
  /** `own`: the person's own plan or key. */
  pays: "credits" | "own";
  /** How a question of its own reaches whoever gave it the work. `card`: it waits for the
   * answer (`needs-you`, and then `answer`). `text`: it asks in its last words and is
   * `finished`, and `send` answers it. `plan`: a card in Plan, and `text` else. An approval
   * is a card with every model. Missing: nobody knows. */
  questions?: "card" | "text" | "plan";
}

export interface AssistantWorkspace {
  id: string;
  name: string;
  projectId: string | null;
  state: "ready" | "archived";
  /** `cloud`, or the name of the Mac that it is on. */
  on: string;
  /** How its computer is. */
  computer: string;
  computerId?: string;
  branch?: string | null;
  lastActivity: string;
  chatCount: number;
  /** How many of its chats work right now, and how many wait for an answer. */
  working?: number;
  waiting?: number;
  /** This assistant or a task of it made it. */
  mine: boolean;
  /** What it waits for its person to do. */
  needs?: TaskNeed;
  failed?: true;
}

export interface AssistantChat {
  id: string;
  title: string;
  workspaceId: string;
  workspaceName: string;
  on: string;
  provider: string;
  model: string;
  /** Missing: a server from before 2027. */
  effort?: string;
  permission: ApprovalMode;
  runStatus: string;
  queuedCount: number;
  updatedAt: string;
  mine: boolean;
  needs?: TaskNeed;
  failed?: true;
  queuePaused?: true;
  /** Only for who may read. */
  lastUserMessage?: string | null;
}

export type TaskState =
  | "starting"
  | "working"
  | "needs-you"
  | "finished"
  | "failed"
  | "stopped";
/** What a task needs its person for. */
export type TaskNeed =
  | "answer"
  | "approval"
  | "plan-approval"
  | "sign-in"
  | "github-sign-in"
  | "credits";

/** A card that waits in a chat, as whoever may read sees it. `answer` takes its `id`. */
export interface AssistantAsk {
  id: string;
  kind: "permission" | "question" | "form" | "plan" | "spend";
  /** What it asks, in words. */
  text: string;
  /** Of what needs approval: the tool, and what it is given, as far as it fits. */
  tool?: string;
  input?: string;
  credits?: number;
  /** `key` is the name of its answer in `answers`. Own words are always fine. */
  questions?: Array<{
    key: string;
    question: string;
    multiSelect?: true;
    options: Array<{ label: string; description?: string }>;
  }>;
  /** Of a form: its fields, by what they are called in `answers`. */
  fields?: Array<{
    key: string;
    title?: string;
    type: string;
    required?: true;
    choices?: string[];
  }>;
  plan?: string;
  /** What `answer` can say. Without `allow` and `answers` only its person can say yes, and
   * `note` says why. */
  takes: Array<"allow" | "deny" | "answers">;
  note?: string;
}

/** One answer in a chat, and what it was for. What its tools said is never here. */
export interface AssistantTurn {
  index: number;
  startedAt: string;
  /** Who wrote the message, when that wasn't the person. */
  from?: string;
  user: string;
  assistant: string;
  /** Something was left out of the two. */
  truncated: boolean;
  running?: true;
  interrupted?: true;
  outcome?: "error" | "cancelled";
  error?: string;
}

/** A chat in which the words were found. */
export interface AssistantHit {
  chatId: string;
  chatTitle: string;
  workspaceId: string;
  workspaceName: string;
  projectId: string | null;
  on: string;
  updatedAt: string;
  /** `turnIndex`: as in `read`. None: the words are in the name of the chat or workspace. */
  snippets: Array<{ turnIndex: number; snippet: string }>;
}

/** What GitHub knows of a branch. */
export interface AssistantPullRequest {
  number: number;
  url: string;
  title: string;
  /** The branch it goes into. */
  base: string;
  state: "open" | "draft" | "merged" | "closed";
  checks: { passed: number; running: number; failed: string[] };
}

/** The branch of a workspace, looked at just now. Nothing of it: its computer is off. */
export interface AssistantBranch {
  /** `owner/name` at GitHub. */
  repo: string | null;
  branch: string | null;
  base: string | null;
  /** Files that aren't committed, commits that aren't at GitHub, and those that `base` doesn't
   * have. */
  uncommitted: number;
  unpushed: number;
  ahead: number;
  pr: AssistantPullRequest | null;
  /** Why nobody can say whether there is a pull request. */
  note?: string;
}

/** One message of the assistant, and the answer to it. */
export interface AssistantTask {
  /** Missing: a chat that it gave nothing. */
  taskId?: string;
  chatId: string;
  /** How its person finds the chat. */
  chatTitle?: string;
  workspaceId: string;
  workspaceName: string;
  on: string;
  state: TaskState;
  why?: TaskNeed;
  /** The same in a sentence, or why it failed. */
  detail?: string;
  /** The agent's last words, once it is over or needs its person. Only for who may read. */
  answer?: string;
  truncated?: true;
  /** The cards that wait there. Only for who may read. `answer` answers them. */
  asks?: AssistantAsk[];
  /** While something waits for an answer: the page where its person gives it, for a chat on
   * their Mac, too. It opens only for them. */
  link?: string;
  at: number;
}

/** A message of the assistant that waits for the end of the running answer. `queuedId` is its
 * `taskId`. */
export interface AssistantQueued {
  queuedId: string;
  position: number;
  preview: string;
}

export interface AssistantStarted {
  /** `steering`: the running answer reads it at its next step. */
  status: "starting" | "queued" | "steering";
  on: string;
  taskId: string;
  requestId: string;
  chatId: string;
  chatTitle?: string;
  workspaceId: string;
  workspaceName: string;
  computer?: string;
  model: string;
  effort: string;
  permission: ApprovalMode;
  files?: number;
  note: string;
}

/* ---- calls ------------------------------------------------------------------------ */

type Nothing = Record<string, never>;
/** The caller's own. The same one again is the same answer, and nothing happens twice. */
interface Once {
  requestId: string;
}

/** Without a key. */
export interface AssistantSignIn {
  begin: {
    in: { name: string };
    /** `secret`: only for `collect`. */
    out: {
      secret: string;
      code: string;
      url: string;
      endsAt: number;
      everyMs: number;
    };
  };
  /** Said again after a lost answer it gives a new key, and the one before is void, until
   * a key was used. `account`: whose it is, which the person has to see. */
  collect: {
    in: { secret: string };
    out:
      | { state: "waiting" | "refused" | "ended" }
      | {
          state: "allowed";
          key: string;
          assistant: AboutAssistant;
          account: string | null;
        };
  };
}

export interface AssistantMethods {
  me: { in: Nothing; out: AboutAssistant };
  computers: {
    in: Nothing;
    /** `macs`: only when its person picked some. */
    out: {
      computers: AssistantComputer[];
      macs?: AssistantMac[];
      note?: string;
    };
  };
  /** Here and in the lists below, `on` is `cloud` or one of its Macs. Without it, all of
   * them. `note`: which Mac could not be asked, so what is there is missing. */
  projects: {
    in: { on?: string };
    out: { projects: AssistantProject[]; note?: string };
  };
  /** All about one project: its repositories, the workspaces used last with their branches and
   * pull requests, and the chats that work, wait for an answer or were used last. Of a computer
   * that is off nobody asks. */
  project: {
    in: { projectId: string };
    out: {
      project: AssistantProject;
      workspaces: Array<AssistantWorkspace & { git?: AssistantBranch }>;
      /** So many more, and so many archived ones. */
      more: number;
      archived: number;
      /** What works, what waits for an answer, and what was used last besides. */
      working: AssistantChat[];
      waiting: AssistantChat[];
      recent: AssistantChat[];
      note?: string;
    };
  };
  /** An empty project, or one with a repository at GitHub (`repo`: `owner/name` or its link).
   * Nothing that is there is ever taken in its place: the same name or repository is refused,
   * with the id of that one. Where its person picked the projects, the new one is added to
   * them. `on`: `cloud` or one of its Macs, needed when it has more than one place. `name` may
   * be missing with `repo`. */
  newProject: {
    in: Once & { name?: string; repo?: string; on?: string };
    out: {
      projectId: string;
      projectName: string;
      on: string;
      status: "created";
      requestId: string;
      note: string;
    };
  };
  models: {
    in: { on?: string; workspaceId?: string };
    out: { models: AssistantModel[]; note?: string };
  };
  workspaces: {
    in: {
      on?: string;
      projectId?: string;
      includeArchived?: boolean;
      mine?: boolean;
      limit?: number;
    };
    out: {
      workspaces: AssistantWorkspace[];
      truncated: boolean;
      note?: string;
    };
  };
  chats: {
    in: {
      on?: string;
      workspaceId?: string;
      projectId?: string;
      mine?: boolean;
      limit?: number;
      cursor?: string;
    };
    out: { chats: AssistantChat[]; nextCursor: string | null; note?: string };
  };
  /** What was said in a chat, in pages, the newest first. `cursor`: the `nextCursor` of the page
   * before. `maxChars`: of the whole page, at most 30,000. */
  read: {
    in: {
      chatId: string;
      cursor?: string;
      direction?: "newest" | "oldest";
      limit?: number;
      maxChars?: number;
    };
    out: {
      chatId: string;
      title: string;
      workspaceId: string;
      workspaceName?: string;
      on: string;
      runStatus: string;
      updatedAt?: string;
      totalTurns: number;
      turns: AssistantTurn[];
      nextCursor: string | null;
      truncated: boolean;
      asks?: AssistantAsk[];
    };
  };
  /** Looks for words in all chats that it sees, also in those on its Macs. */
  search: {
    in: {
      query: string;
      on?: string;
      projectId?: string;
      workspaceId?: string;
      sinceDays?: number;
      limit?: number;
    };
    out: { hits: AssistantHit[]; note?: string };
  };
  /** `id`: a task's, or a chat's for the last one that it got. `waitMs`: it answers when
   * the task is over or needs its person, or after so long. */
  task: { in: { id: string; waitMs?: number }; out: AssistantTask };
  /** What a workspace has changed since its branch began, committed or not, and its pull
   * request. With `path`, the changes in that file. Never turns a computer on. */
  changes: {
    in: { workspaceId: string; path?: string };
    out: {
      workspaceId: string;
      on: string;
      files: Array<{
        path: string;
        status: "added" | "modified" | "deleted" | "renamed";
        added: number;
        removed: number;
        /** Only with `noGit`, where `added` is counted for one file at most. */
        size?: number;
        modifiedAt?: number;
      }>;
      /** The workspace has no Git history: nobody can say there what is new. `files` are all
       * that are in it then, the newest first. */
      noGit?: true;
      /** So many more files. */
      left?: number;
      path?: string;
      diff?: string;
      truncated?: true;
      git: AssistantBranch | null;
      note?: string;
    };
  };
  /** Never turns a computer on. `asOf`: when what is told was saved. */
  files: {
    in: { workspaceId: string; path?: string };
    out: {
      workspaceId: string;
      path: string;
      files: Array<{ path: string; size?: number; modifiedAt?: number }>;
      left?: number;
      asOf?: number;
    };
  };
  /** Whoever has the link gets the file, until `endsAt`. */
  file: {
    in: { workspaceId: string; path: string };
    out: {
      url: string;
      name: string;
      size: number;
      type: string;
      endsAt: number;
    };
  };
  /** Where to send a file with `PUT`. `fileId` is good for a day. */
  upload: {
    in: Once & { name: string; size: number; type: string };
    out: {
      fileId: string;
      url: string;
      method: "PUT";
      headers: Record<string, string>;
      endsAt: number;
    };
  };
  put: {
    in: Once & { workspaceId: string; files: string[] };
    out: { workspaceId: string; files: Array<{ path: string; size: number }> };
  };
  /** In a new workspace, or in a new chat of one that is there (`workspaceId`): its own, or
   * its person's with `personChats`. `on`: a cloud computer or one of its Macs. */
  start: {
    in: Once & {
      message: string;
      on?: string;
      projectId?: string;
      baseBranch?: string;
      name?: string;
      workspaceId?: string;
      title?: string;
      model?: string;
      effort?: string;
      permission?: ApprovalMode;
      files?: string[];
      /** Its computer sleeps as soon as nothing works there any more. */
      thenSleep?: boolean;
    };
    out: AssistantStarted;
  };
  send: {
    in: Once & {
      chatId: string;
      message: string;
      delivery?: "queue";
      files?: string[];
    };
    out: AssistantStarted;
  };
  /** Answers a card that waits in a chat (`asks`), for its person, wherever it may write.
   * `decision` is for what needs approval, for a plan, and to say no. `text` answers a single
   * question, or says why not. `answers` has an answer for each `key`. What deletes something
   * for good or asks for a secret is its person's alone. */
  answer: {
    in: Once & {
      chatId: string;
      askId: string;
      decision?: "allow" | "deny";
      text?: string;
      answers?: Record<string, unknown>;
    };
    out: {
      chatId: string;
      askId: string;
      status: "answered" | "allowed" | "denied";
      note?: string;
    };
  };
  /** Its own messages that wait in a chat. `read` and `delete` are for one of them. What
   * others have waiting there is only a number. `resume`: a queue that is on hold goes on, with
   * all that waits there. */
  queue: {
    in: {
      chatId: string;
      action?: "list" | "read" | "delete" | "resume";
      queuedId?: string;
    };
    out: {
      chatId: string;
      chatTitle: string;
      /** For `list`. */
      messages?: AssistantQueued[];
      others?: number;
      /** Nothing of it begins until somebody goes on with the queue. */
      paused?: boolean;
      /** For `read` and `delete`. */
      queuedId?: string;
      message?: string;
      status?: "deleted" | "resumed" | "going";
      note?: string;
    };
  };
  /** In a chat of its person only what it has asked for itself. */
  stop: {
    in: { chatId: string };
    out: {
      chatId: string;
      workspaceId: string;
      status: "stopped" | "idle";
      note?: string;
    };
  };
  archive: {
    in: { workspaceId: string };
    out: { workspaceId: string; workspaceName: string; status: "archived" };
  };
  /** Only when nothing gets lost. Else the error is `needs_person`. */
  delete: {
    in: { workspaceId: string };
    out: {
      workspaceId: string;
      workspaceName: string;
      status: "deleted" | "deleting";
      note?: string;
    };
  };
  /** Its key is void from then on. What it started goes on. One that has started nothing is
   * gone from the person's list, too. */
  leave: { in: Nothing; out: Record<string, never> };
  /** Without `computer`: the one where its tasks go. */
  wake: {
    in: { computer?: string };
    out: { computer: string; status: "going" | "done"; note?: string };
  };
  /** `works`: what works there, in words. */
  sleep: {
    in: { computer?: string; when?: "now" | "done" };
    out: {
      computer: string;
      status: "going" | "done" | "waits" | "busy";
      works: string[];
      note?: string;
    };
  };
}

export type AssistantMethod = keyof AssistantMethods;
