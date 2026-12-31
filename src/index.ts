#!/usr/bin/env node
/**
 * videodraft — the official VideoDraft CLI.
 *
 * A thin, agent-friendly client over the VideoDraft MCP endpoint
 * (POST /api/mcp, JSON-RPC 2.0, bearer auth). Curated commands cover the
 * common pipeline; `videodraft call <tool>` reaches every tool.
 */

import { CommanderError } from "commander";
import { CliError, EXIT } from "./core/errors.js";
import { fmt, makeOutput } from "./cli/output.js";
import { buildCommandPath } from "./cli/command-path.js";
import {
  capture,
  maybePrintFirstRunNotice,
  shutdown as telemetryShutdown,
} from "./cli/telemetry.js";
import {
  maybeSayUpdate,
  newerVersion,
  updateWords,
} from "./cli/update-check.js";
import { buildProgram } from "./program.js";
import { configureProxy } from "./core/proxy.js";

async function main(): Promise<void> {
  await configureProxy();
  maybePrintFirstRunNotice();

  const program = buildProgram();
  const startedAt = Date.now();

  // Telemetry command name comes from the RESOLVED command, set by commander's
  // preAction hook — never parsed from argv (which can't tell an option value
  // like a token from a positional). Stays "help" if parsing fails pre-action.
  let commandPath = "help";
  program.hook("preAction", (_thisCommand, actionCommand) => {
    commandPath = buildCommandPath(
      actionCommand as unknown as { name(): string; parent?: any },
    );
  });

  try {
    await program.parseAsync(process.argv);
    capture("cli_command", {
      command: commandPath,
      ok: true,
      duration_ms: Date.now() - startedAt,
    });
    await maybeSayUpdate(commandPath, process.argv.includes("--json"));
  } catch (err: any) {
    if (err instanceof CommanderError) {
      // Usage error / help / version. Map exit code; for real errors (non-zero)
      // honor the --json contract with a JSON envelope on stdout (commander has
      // already written a human message to stderr).
      const code = err.exitCode === 0 ? 0 : EXIT.USAGE;
      if (code !== 0) {
        const out = makeOutput({ json: process.argv.includes("--json") });
        // A command that an old version doesn't know looks like this.
        const newer = await newerVersion();
        const update = newer ? updateWords(newer) : undefined;
        if (out.json) {
          process.stdout.write(
            `${JSON.stringify({ error: err.message, exit_code: code, code: err.code, update }, null, 2)}\n`,
          );
        } else if (update) process.stderr.write(`${update}\n`);
        capture("cli_command", {
          command: commandPath,
          ok: false,
          error_class: "CommanderError",
          duration_ms: Date.now() - startedAt,
        });
      }
      process.exitCode = code;
    } else if (err instanceof CliError) {
      const out = makeOutput({ json: process.argv.includes("--json") });
      const newer = err.exitCode === EXIT.USAGE ? await newerVersion() : null;
      const update = newer ? updateWords(newer) : undefined;
      if (out.json) {
        process.stdout.write(
          `${JSON.stringify(
            {
              error: err.message,
              exit_code: err.exitCode,
              hint: err.hint,
              update,
              ...(err.data !== undefined ? { details: err.data } : {}),
            },
            null,
            2,
          )}\n`,
        );
      } else {
        process.stderr.write(`${fmt.red(out, "Error:")} ${err.message}\n`);
        if (err.hint) process.stderr.write(`${fmt.dim(out, err.hint)}\n`);
        if (update) process.stderr.write(`${update}\n`);
      }
      process.exitCode = err.exitCode;
      capture("cli_command", {
        command: commandPath,
        ok: false,
        error_class: err.name,
        duration_ms: Date.now() - startedAt,
      });
    } else {
      const out = makeOutput({ json: process.argv.includes("--json") });
      const message = err?.message ?? String(err);
      if (out.json) {
        process.stdout.write(
          `${JSON.stringify({ error: message, exit_code: EXIT.ERROR }, null, 2)}\n`,
        );
      } else {
        process.stderr.write(`${fmt.red(out, "Error:")} ${message}\n`);
      }
      process.exitCode = EXIT.ERROR;
      capture("cli_command", {
        command: commandPath,
        ok: false,
        error_class: err?.name ?? "Error",
        duration_ms: Date.now() - startedAt,
      });
    }
  } finally {
    await telemetryShutdown();
  }
}

void main();
