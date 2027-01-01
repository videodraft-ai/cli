/**
 * Error taxonomy + stable exit codes.
 *
 *   0  success
 *   1  generic / server / network error
 *   2  usage error (bad flags/args — commander's default)
 *   3  authentication required or invalid
 *   4  insufficient credits
 *   5  `videodraft agent` only: the person has to do something
 *
 * Agents and scripts can branch on these; they are part of the CLI contract
 * and documented in the README.
 */

export const EXIT = {
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  AUTH: 3,
  CREDITS: 4,
  NEEDS_PERSON: 5,
} as const;

export class CliError extends Error {
  exitCode: number;
  /** One-line remediation shown under the error (human mode only). */
  hint?: string;
  /** Optional machine-readable server recovery contract. */
  data?: unknown;

  constructor(
    message: string,
    exitCode: number = EXIT.ERROR,
    hint?: string,
    data?: unknown,
  ) {
    super(message);
    this.name = "CliError";
    this.exitCode = exitCode;
    this.hint = hint;
    this.data = data;
  }
}

/** Invalid user-supplied flags or arguments. */
export class UsageError extends CliError {
  constructor(message: string, hint?: string) {
    super(message, EXIT.USAGE, hint);
    this.name = "UsageError";
  }
}

export class AuthError extends CliError {
  constructor(message = "Not authenticated.") {
    super(
      message,
      EXIT.AUTH,
      "Run `videodraft login` (or set VIDEODRAFT_API_KEY to a vd_mcp_... token from /mcp-keys). Without a browser here: `videodraft agent login --cloud --no-wait`.",
    );
    this.name = "AuthError";
  }
}

/** JSON-RPC layer error (the envelope, not the tool). */
export class RpcError extends CliError {
  code: number;
  data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(`RPC error ${code}: ${message}`);
    this.name = "RpcError";
    this.code = code;
    this.data = data;
  }
}

const CREDIT_ERROR_RE =
  /insufficient credits|not enough credits|credit balance/i;

/** A tools/call result that came back isError:true. */
export class ToolError extends CliError {
  toolName: string;

  constructor(toolName: string, message: string, data?: unknown) {
    const isCredits = CREDIT_ERROR_RE.test(message);
    super(
      message,
      isCredits ? EXIT.CREDITS : EXIT.ERROR,
      isCredits
        ? "Check your balance with `videodraft credits` or top up at https://app.videodraft.ai/pricing"
        : undefined,
      data,
    );
    this.name = "ToolError";
    this.toolName = toolName;
  }
}

/**
 * A hosted retry the route refused BEFORE charging or submitting anything
 * (insufficient credits, provider not configured) can simply be run again.
 * Without saying so, a user who sees "failed" assumes the attempt is spent and
 * stops.
 */
export function seedanceRetryPreservedHint(value: unknown): string | undefined {
  const segments = (value as any)?.failed_segments;
  if (!Array.isArray(segments)) return undefined;
  if (!segments.some((segment: any) => segment?.retry_preserved === true)) {
    return undefined;
  }
  return "Nothing was charged or submitted for those. Fix the reported error and run the same command again.";
}

/**
 * A submission whose response was lost may still be running and billed, so the
 * one thing the caller must NOT do is resubmit. A retry keeps its claim on the
 * server and a later produce reattaches it. A first run has no claim: its
 * segments name the place to look, and producing again pays for every scene.
 */
export function seedanceUnresolvedSubmissionHint(
  value: unknown,
): string | undefined {
  const segments = (value as any)?.failed_segments;
  if (!Array.isArray(segments)) return undefined;
  const lost = segments.filter(
    (segment: any) => segment?.submission_unresolved === true,
  );
  if (lost.length === 0) return undefined;
  if (lost.some((segment: any) => segment.check_with))
    return `Some submissions were never acknowledged and may be running and charged. Look for them with: videodraft generations --type video --project ${(value as any).project_id}. Do not produce again for them: that would make and charge every scene again.`;
  return "Some submissions were never acknowledged and may still be running. Re-run produce to reattach them before retrying — do not resubmit.";
}

/**
 * An error that ended the wait for work the server had already accepted. That
 * work goes on, and stays charged, so the error says how to get it back: in
 * the hint for people, and as job_id and resume_command under --json.
 */
export function withJobRecovery(
  error: unknown,
  jobIds: string[],
  resumeCommand: string,
  lead = jobIds.length === 1
    ? "The job keeps running on VideoDraft. Pick it up with:"
    : "The jobs keep running on VideoDraft. Pick them up with:",
): CliError {
  const known =
    error instanceof CliError
      ? error
      : new CliError(error instanceof Error ? error.message : String(error));
  if (known.hint?.includes(resumeCommand)) return known;
  const recovery = `${lead} ${resumeCommand}`;
  known.hint = known.hint ? `${known.hint} ${recovery}` : recovery;
  known.data = {
    ...(known.data && typeof known.data === "object" ? known.data : {}),
    ...(jobIds.length === 1 ? { job_id: jobIds[0] } : { job_ids: jobIds }),
    resume_command: resumeCommand,
  };
  return known;
}

export class TimeoutError extends CliError {
  constructor(message: string) {
    super(message, EXIT.ERROR);
    this.name = "TimeoutError";
  }
}
