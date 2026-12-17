/**
 * The next step for a finished Kling 4.5 Preview draft. Kling keeps a draft
 * for only about an hour, so the deadline is printed with the command that has
 * to beat it.
 */

/** What the server reports about a draft. Only a Kling 4.5 draft that can
 * still be finished names finalize_kling_draft. */
export interface DraftReport {
  canFinalize: boolean;
  resolutions?: string[];
  /** ISO time, or null when the provider gave no deadline. */
  expiresAt?: string | null;
  reason?: string;
  finalizeTool?: string;
}

/** "5:19 AM" in local time, with the date when it falls on another day. */
export function localDeadline(iso: string, now = new Date()): string {
  const deadline = new Date(iso);
  const sameDay = deadline.toDateString() === now.toDateString();
  return (
    deadline
      .toLocaleString("en-US", {
        ...(sameDay ? {} : { month: "short", day: "numeric" }),
        hour: "numeric",
        minute: "2-digit",
      })
      // Some Node versions put a narrow no-break space before AM and PM.
      .replace(/\s/g, " ")
  );
}

/** When a Kling 4.5 draft has to be finished: "by 5:19 AM", or "within about
 * an hour" without a deadline. Null for anything that can't be finished with
 * finalize_kling_draft. */
export function klingFinalDeadline(
  draft: DraftReport | null | undefined,
): string | null {
  if (!draft?.canFinalize || draft.finalizeTool !== "finalize_kling_draft")
    return null;
  return draft.expiresAt
    ? `by ${localDeadline(draft.expiresAt)}`
    : "within about an hour";
}

/** The line to print after such a draft, or null. */
export function klingFinalHint(
  draft: DraftReport | null | undefined,
  generationId: string,
): string | null {
  const deadline = klingFinalDeadline(draft);
  return deadline
    ? `Render the 1080p final ${deadline}: videodraft finalize-draft ${generationId}`
    : null;
}
