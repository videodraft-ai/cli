import type { Command, Option } from "commander";
import { findCommand } from "../src/commands/discover.js";

/**
 * What the program doesn't have of a command written in a guide or the registry:
 * the command itself, an option, or a fixed choice of one. Empty when it is right.
 */
export function problemsOf(program: Command, written: string): string[] {
  // Quoted text can have anything in it, and a comment may follow.
  const words = written
    .replace(/"[^"]*"|'[^']*'/g, "<text>")
    .replace(/\s#.*$/, "")
    .replace(/^videodraft\s+/, "")
    .replace(/<[^>]*>/g, "<it>")
    .trim()
    .split(/\s+/);
  const command = findCommand(program, words);
  // A group is named alone (`videodraft agent`) or with one of its commands.
  const alone = words.length === 1 || words[1]!.startsWith("-");
  if (
    !command ||
    (command.commands.length > 0 && !alone && !hasAction(command))
  )
    return [`no command: ${written}`];
  const options: Option[] = [];
  for (let at: Command | null = command; at; at = at.parent)
    options.push(...at.options);
  const problems: string[] = [];
  words.forEach((word, i) => {
    const [, name, joined] = /^(--[a-z][a-z0-9-]*)(?:=(.+))?/.exec(word) ?? [];
    if (!name || name === "--help") return;
    const option = options.find((o) => o.long === name);
    if (!option) return void problems.push(`no ${name}: ${written}`);
    for (const value of (joined ?? words[i + 1] ?? "").split("|"))
      if (option.argChoices && value && !/^[<[]/.test(value))
        if (!option.argChoices.includes(value))
          problems.push(`no ${name} ${value}: ${written}`);
  });
  return problems;
}

/** `videodraft models` does something itself and has commands too. */
const hasAction = (command: Command): boolean =>
  Boolean((command as unknown as { _actionHandler?: unknown })._actionHandler);
