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
  /** Missing: in the cloud. Else the name of the Mac that it is on. */
  on?: string;
  workspaceCount: number;
}

export interface AssistantModel {
  id: string;
  label: string;
  provider: string;
  efforts: string[];
  defaultEffort: string;
  /** `own`: the person's own plan or key. */
  pays: "credits" | "own";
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

/** One message of the assistant, and the answer to it. */
export interface AssistantTask {
  /** Missing: a chat that it gave nothing. */
  taskId?: string;
  chatId: string;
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
  at: number;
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
  /** `id`: a task's, or a chat's for the last one that it got. `waitMs`: it answers when
   * the task is over or needs its person, or after so long. */
  task: { in: { id: string; waitMs?: number }; out: AssistantTask };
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
