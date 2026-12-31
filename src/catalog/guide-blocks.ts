/**
 * The lists inside the guides (cli/guides), the README and docs/MCP_CONNECTOR.md
 * that come from the registry, so none of them can name a command or tool that
 * doesn't exist:
 *
 *   <!-- commands: generate -->   every command of a group, by section
 *   <!-- inputs: generate image, edit video -->   which input goes where
 *   <!-- groups: all -->   one line for each group, with its commands
 *   <!-- tools: all -->    one line for each group, with its MCP tools
 *
 * `scripts/build-guides.ts` writes them into the files, a test compares them,
 * and `stripMarks` takes the marks out before a guide is printed.
 */

import type { CatalogEntry, ToolGroup } from "./registry.js";
import { commandFor, costOf } from "./search.js";

type Catalog = { groups: ToolGroup[]; entries: CatalogEntry[] };

const BLOCK =
  /<!-- (commands|inputs|groups|tools): ([^>]*?) -->\n[\s\S]*?<!-- \/\1 -->/g;

function commandList({ groups, entries }: Catalog, id: string): string {
  const group = groups.find((g) => g.id === id);
  if (!group) throw new Error(`Guides: no group "${id}"`);
  const rows: string[] = [];
  for (const section of group.sections) {
    const inside = entries.filter(
      (e) =>
        e.group === id && e.section === section.id && e.commands.length > 0,
    );
    const seen = new Set<string>();
    const lines = inside.flatMap((entry) => {
      if (seen.has(entry.commands[0]!)) return [];
      for (const command of entry.commands) seen.add(command);
      const names = entry.commands.map((c) => `\`${c}\``).join(", ");
      // One command can stand for several tools: a Seedance and a Kling draft.
      // Steps of one ("Upload a file, step 1") are not named apart.
      const same = inside.filter((e) => e.commands[0] === entry.commands[0]);
      const whole = same.filter((e) => !/, step \d$/.test(e.title));
      const titles = new Set(
        (whole.length > 0 ? whole : same).map((e) =>
          e.title.replace(/, step \d$/, ""),
        ),
      );
      const cost = same.some((e) => costOf(entries, commandFor(e), e).spends)
        ? " (credits)"
        : "";
      return [`- ${names}: ${[...titles].join(". ")}${cost}`];
    });
    if (lines.length > 0) rows.push(`**${section.title}**`, "", ...lines, "");
  }
  return rows.join("\n").trim();
}

function inputTable({ entries }: Catalog, commands: string[]): string {
  const rows = commands.flatMap((command) => {
    const entry = entries.find((e) => e.commands.includes(command));
    if (!entry?.inputs?.length)
      throw new Error(`Guides: "${command}" has no inputs`);
    return entry.inputs.map(
      (input) =>
        `| \`${command}\` | ${input.role} | ${(input.cli ?? "")
          .replaceAll("|", "\\|")
          .replace(
            /(--[a-z-]+|<[^>]+>)/g,
            "`$1`",
          )} | ${input.note.replaceAll("|", "\\|")} |`,
    );
  });
  return [
    "| Command | What it is for | Setting | Note |",
    "| --- | --- | --- | --- |",
    ...rows,
  ].join("\n");
}

const unique = (names: string[]) => [...new Set(names)];
const code = (names: string[]) => names.map((n) => `\`${n}\``).join(" ");

// Lists and not tables: a formatter would pad every row to the longest one.
function groupList({ groups, entries }: Catalog): string {
  return groups
    .map((group) => {
      const commands = entries
        .filter((e) => e.group === group.id)
        .flatMap((e) => e.commands);
      return `- **${group.title}**: ${group.summary}<br>${code(unique(commands))}`;
    })
    .join("\n");
}

function toolList({ groups, entries }: Catalog): string {
  return groups
    .flatMap((group) => {
      const tools = unique(
        entries.flatMap((e) =>
          e.group === group.id && e.tool ? [e.tool] : [],
        ),
      );
      if (tools.length === 0) return [];
      return [`- **${group.title}** (${tools.length}): ${code(tools)}`];
    })
    .join("\n");
}

/** The guide with its lists filled in from the registry. */
export function fillGuide(text: string, catalog: Catalog): string {
  return text.replace(BLOCK, (_all, kind: string, what: string) => {
    const names = what.split(",").map((n) => n.trim());
    const body =
      kind === "commands"
        ? names.map((id) => commandList(catalog, id)).join("\n\n")
        : kind === "inputs"
          ? inputTable(catalog, names)
          : kind === "groups"
            ? groupList(catalog)
            : toolList(catalog);
    return `<!-- ${kind}: ${what} -->\n\n${body}\n\n<!-- /${kind} -->`;
  });
}

/** Equal, apart from how wide a formatter made the tables. */
export function sameText(a: string, b: string): boolean {
  const plain = (text: string) =>
    text.replace(/-{3,}/g, "---").replace(/ {2,}/g, " ");
  return plain(a) === plain(b);
}

/** The guide as it is printed: without the marks. */
export function stripMarks(text: string): string {
  return text
    .replace(/<!-- \/?(commands|inputs)[^>]*-->\n?/g, "")
    .replace(/\n{3,}/g, "\n\n");
}
