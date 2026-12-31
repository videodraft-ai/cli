/**
 * The order of `videodraft --help`: the groups of the registry, Web projects last.
 *
 * Only the help changes. Commands keep their names, options and output, and where
 * they are registered doesn't matter: a command's group comes from its entry in
 * src/catalog/registry.ts.
 */

import type { Command } from "commander";
import { CATALOG, TOOL_GROUPS, type GroupId } from "../catalog/index.js";

/** Second names: `videodraft gpu …` is `render …`, `teams` is `workspaces`. */
export const SECOND_NAMES: Record<string, string> = {
  render: "gpu",
  workspaces: "teams",
};

/** The group a top-level command is shown in. Its first home in the registry decides. */
export function groupOfCommand(name: string): GroupId | undefined {
  // `projects`, `checkpoint`, … have subcommands: match on the first word.
  return CATALOG.find((entry) =>
    entry.commands.some((command) => command.split(" ")[0] === name),
  )?.group;
}

function rank(name: string): number {
  const group = groupOfCommand(name);
  const groupAt = TOOL_GROUPS.findIndex((g) => g.id === group);
  const entryAt = CATALOG.findIndex((entry) =>
    entry.commands.some((command) => command.split(" ")[0] === name),
  );
  return groupAt === -1 ? Number.MAX_SAFE_INTEGER : groupAt * 10_000 + entryAt;
}

/** Call once, after every command is registered. */
export function arrangeHelp(program: Command): void {
  for (const command of program.commands) {
    const second = SECOND_NAMES[command.name()];
    if (second && !command.aliases().includes(second)) command.alias(second);
    const group = TOOL_GROUPS.find(
      (g) => g.id === groupOfCommand(command.name()),
    );
    if (group) command.helpGroup(`${group.title}: ${group.summary}`);
  }
  // Commander lists groups in the order it first meets them.
  (program.commands as Command[]).sort(
    (a, b) => rank(a.name()) - rank(b.name()),
  );
}
