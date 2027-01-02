/**
 * Who does what `videodraft agent` asks for: the VideoDraft app on this Mac (`mac-app.ts`),
 * or the server without it (`agent-cloud.ts`). It follows the sign-in that is there. With
 * both it is the app, and `--cloud` picks the other one.
 */

import { randomUUID } from "node:crypto";
import {
  askCloud,
  askCloudOnce,
  lookInCloud,
  type CloudPatience,
} from "./agent-cloud.js";
import { hasCloudKey } from "./agent-server.js";
import { CliError, EXIT } from "./errors.js";
import {
  askApp,
  canAskApp,
  isAppHere,
  isElsewhere,
  isInChat,
  isLost,
  NoAnswer,
  type Reply,
} from "./mac-app.js";

/** What the server calls by its own name, and the app by another. */
const IN_APP: Record<string, string> = {
  answer: "ade_answer_chat",
  changes: "ade_workspace_changes",
  models: "ade_list_models",
  project: "ade_project_overview",
};

/** No look at the app takes longer: the next one may get through. */
const LOOK_MS = 30_000;

export interface Door {
  via: "app" | "cloud";
  /** Both sign-ins are there. */
  isOneOfTwo: boolean;
  ask: (op: string, args?: Reply) => Promise<Reply>;
  /** What starts something: also after a lost answer it happens once. `repeats`: the id of
   * a call whose answer got lost. */
  once: (op: string, args: Reply, repeats?: string) => Promise<Reply>;
  /** How a task is doing, in time for somebody who has so long. */
  look: (id: string, leftMs: number) => Promise<Reply>;
}

/** Which one it is, without asking anybody. */
export function whichDoor(
  wantsCloud: boolean,
): Pick<Door, "via" | "isOneOfTwo"> {
  if (isInChat()) {
    if (wantsCloud)
      throw new CliError(
        "--cloud is for terminals outside of the VideoDraft app. In a chat of the app, use --on cloud.",
        EXIT.USAGE,
        undefined,
        { reason: "in_chat" },
      );
    return { via: "app", isOneOfTwo: false };
  }
  const isOneOfTwo = canAskApp() && hasCloudKey();
  if (wantsCloud) return { via: "cloud", isOneOfTwo };
  // Without any sign-in it is the one that `agent login` asks for.
  const isApp = canAskApp() || (!hasCloudKey() && isAppHere());
  return { via: isApp ? "app" : "cloud", isOneOfTwo };
}

export function openDoor(wantsCloud: boolean, how: CloudPatience): Door {
  const which = whichDoor(wantsCloud);
  if (which.via === "cloud")
    return {
      ...which,
      ask: (op, args) => askCloud(op, args, how),
      once: (op, args, repeats) =>
        askCloudOnce(op, args, repeats ?? randomUUID(), how),
      look: (id, leftMs) => lookInCloud(id, leftMs, how),
    };
  /** The other sign-in may help when the app doesn't. */
  const orCloud = async (asked: Promise<Reply>): Promise<Reply> =>
    asked.catch((error) => {
      if (which.isOneOfTwo && error instanceof NoAnswer)
        error.hint = [error.hint, "Or add --cloud to do it without the app."]
          .filter(Boolean)
          .join(" ");
      if (!isInChat() && error instanceof CliError && isElsewhere(error))
        error.hint ??= which.isOneOfTwo
          ? "Add --cloud."
          : "Run `videodraft login` first, and add --cloud then.";
      throw error;
    });
  return {
    ...which,
    ask: (op, args) => orCloud(askApp(IN_APP[op] ?? op, args)),
    once: (op, args, repeats) =>
      orCloud(askAppOnce(IN_APP[op] ?? op, args, repeats)),
    look: (id, leftMs) =>
      orCloud(askApp("ade_agent_task", { id }, Math.min(leftMs, LOOK_MS))),
  };
}

/**
 * Starts something in the app, once. The id goes along from the start, so asking again after
 * a lost answer finds what began the first time. Once one try got no answer, nobody knows if
 * it began, whatever a later try says: the error then always names the id.
 */
async function askAppOnce(
  op: string,
  args: Reply,
  repeats?: string,
): Promise<Reply> {
  const requestId = repeats ?? randomUUID();
  const ask = () => askApp(op, { ...args, requestId });
  // The person repeats a call that got lost.
  let mayHaveStarted = repeats !== undefined;
  const wasLost = (error: unknown) => {
    const isSo = error instanceof NoAnswer && isLost(error);
    mayHaveStarted ||= isSo;
    return isSo;
  };
  try {
    return await ask().catch((error) => {
      if (wasLost(error)) return ask();
      throw error;
    });
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    wasLost(error);
    error.data = {
      ...(error.data as Reply),
      request_id: requestId,
      ...(mayHaveStarted ? { may_have_started: true } : {}),
    };
    if (mayHaveStarted)
      error.hint = [
        error.hint,
        `It may have started already: look at \`videodraft agent list\` before you run it again, and then only with --request-id ${requestId}.`,
      ]
        .filter(Boolean)
        .join(" ");
    throw error;
  }
}
