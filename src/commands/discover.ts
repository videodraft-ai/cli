/**
 * Finding the right command, without a connection and without spending anything:
 *
 *   videodraft find "edit a video with HappyWan"   the exact command for a task
 *   videodraft tools groups                        the groups, under 1 KB
 *   videodraft tools group generate                what is in one group
 *   videodraft tools show edit video               one command: inputs, settings, price
 *   videodraft capabilities                        what works here, with these rights
 *
 * All of it comes from src/catalog/registry.ts. `tools list`, `tools schema` and
 * `call` (tools.ts) still ask the server and are unchanged.
 */

import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { buildContext, parseDuration } from "../cli/context.js";
import { emit, fmt, note, type OutputContext } from "../cli/output.js";
import { newerVersion } from "../cli/update-check.js";
import {
  CATALOG,
  CATALOG_DATA,
  TOOL_GROUPS,
  commandFor,
  costOf,
  entriesFor,
  findByTask,
  questionFor,
  groupByName,
  type CatalogEntry,
  type ToolGroup,
} from "../catalog/index.js";
import { AuthError, CliError, EXIT, UsageError } from "../core/errors.js";
import { getProfile } from "../core/config.js";
import { hasCloudKey } from "../core/agent-server.js";
import {
  editorNow,
  onPath,
  signInOfApp,
  signInOfCloud,
  thisCommand,
  thisMachine,
  type SignIn,
} from "../core/connection.js";
import { MEDIA_OFF } from "../core/media-key.js";
import { appFolder, canAskApp, isInChat } from "../core/mac-app.js";
import { VERSION } from "../version.js";

function line(text: string): void {
  process.stdout.write(`${text}\n`);
}

/** Walk the real command tree, so settings are always this version's. */
export function findCommand(
  program: Command,
  words: string[],
): Command | undefined {
  let at: Command | undefined = program;
  for (const word of words) {
    const next: Command | undefined = at?.commands.find(
      (c) => c.name() === word || c.aliases().includes(word),
    );
    // `models voices`: the last word is an argument, not a command.
    if (!next) return at === program ? undefined : at;
    at = next;
  }
  return at === program ? undefined : at;
}

function rootOf(command: Command): Command {
  let at = command;
  while (at.parent) at = at.parent;
  return at;
}

export function groupsText(groups: ToolGroup[] = TOOL_GROUPS): string {
  const width = Math.max(...groups.map((g) => g.id.length)) + 2;
  return groups.map((g) => `${g.id.padEnd(width)}${g.summary}`).join("\n");
}

/** Some cost only sometimes, and say when. */
const costLine = (price?: string): string =>
  price?.startsWith("Costs ")
    ? price
    : ["Costs credits.", price && `Price first: ${price}`]
        .filter(Boolean)
        .join(" ");

function entryRow(entry: CatalogEntry) {
  return {
    title: entry.title,
    command: entry.commands[0] ? `videodraft ${entry.commands[0]}` : undefined,
    more_commands:
      entry.commands.length > 1
        ? entry.commands.slice(1).map((c) => `videodraft ${c}`)
        : undefined,
    tool: entry.tool,
    summary: entry.summary,
    spends_credits:
      costOf(CATALOG, commandFor(entry), entry).spends || undefined,
    destructive: entry.effects.destructive || undefined,
  };
}

function commandLabel(entry: CatalogEntry): string {
  return entry.commands[0]
    ? `videodraft ${entry.commands[0]}`
    : `videodraft call ${entry.tool}`;
}

export function toolDetail(
  program: Command,
  entry: CatalogEntry,
  name?: string,
) {
  // A name that is one of its commands wins over the main one.
  const asked = name
    ?.trim()
    .toLowerCase()
    .replace(/^videodraft\s+/, "");
  const main =
    asked && entry.commands.includes(asked) ? asked : entry.commands[0];
  const command = main ? findCommand(program, main.split(" ")) : undefined;
  const settings = command
    ? command
        .createHelp()
        .visibleOptions(command)
        .filter((option) => option.long !== "--help")
        .map((option) => ({
          flags: option.flags,
          description: option.description,
        }))
    : [];
  const group = TOOL_GROUPS.find((g) => g.id === entry.group);
  const cost = costOf(CATALOG, commandFor(entry, main), entry);
  return {
    title: entry.title,
    group: entry.group,
    section: entry.section,
    summary: entry.summary,
    command: main
      ? `videodraft ${main}${command ? ` ${command.usage()}` : ""}`
      : undefined,
    other_commands: entry.commands
      .filter((c) => c !== main)
      .map((c) => `videodraft ${c}`),
    inputs: (entry.inputs ?? []).map((input) => ({
      what_for: input.role,
      cli: input.cli,
      mcp: input.args,
      note: input.note,
    })),
    settings,
    examples: entry.examples,
    note: entry.note,
    price: cost.price,
    spends_credits: cost.spends,
    read_only: entry.effects.readOnly,
    destructive: entry.effects.destructive,
    mcp_tool: entry.tool,
    mcp_schema: entry.tool
      ? `videodraft tools schema ${entry.tool}`
      : undefined,
    skill: group ? `videodraft skills show ${group.skill}` : undefined,
  };
}

function printDetail(
  o: OutputContext,
  detail: ReturnType<typeof toolDetail>,
): void {
  line(fmt.bold(o, detail.title));
  line(detail.summary);
  if (detail.command) line(`\n${detail.command}`);
  for (const other of detail.other_commands) line(other);
  if (detail.inputs.length > 0) {
    line("\nWhat each input is for:");
    for (const input of detail.inputs)
      line(
        `  ${input.cli ?? input.mcp.join(", ")}: ${input.what_for}. ${input.note}`,
      );
  }
  if (detail.settings.length > 0) {
    line("\nSettings:");
    for (const setting of detail.settings)
      line(`  ${setting.flags}: ${setting.description}`);
  }
  if (detail.examples.length > 0) {
    line("\nExamples:");
    for (const example of detail.examples) line(`  ${example}`);
  }
  line("");
  if (detail.note) line(detail.note);
  if (detail.spends_credits) line(costLine(detail.price));
  else line("Spends no credits.");
  if (detail.destructive)
    line(
      "Can remove, replace or stop something. Be sure it is what the person wants.",
    );
  if (detail.mcp_tool)
    line(`MCP tool: ${detail.mcp_tool} (${detail.mcp_schema})`);
  if (detail.skill) line(`More: ${detail.skill}`);
}

type Access = "full" | "drive" | "agents" | "none" | "unknown";

/** What the parts that depend on this computer can do. */
export function localParts(env: NodeJS.ProcessEnv = process.env) {
  // The Mac app and cloud workspaces set this for every chat they run.
  const insideApp = Boolean(env.VIDEODRAFT_CLI_BIN);
  // The app puts it into its folder and on PATH in its own terminals, not in others.
  const folder = appFolder(env);
  const installed = folder && path.join(folder, "bin", "videodraft-editor");
  const editor =
    env.VIDEODRAFT_EDITOR_CLI_BIN ||
    (onPath("videodraft-editor", env) && "videodraft-editor") ||
    (installed && fs.existsSync(installed) && installed);
  const app = canAskApp(env);
  const agents = app || (!isInChat(env) && hasCloudKey());
  return {
    editorCommand: editor || undefined,
    app: {
      works: insideApp,
      note: insideApp
        ? "This command runs inside a VideoDraft app chat."
        : "Not inside a VideoDraft app chat.",
    },
    editor: {
      works: Boolean(editor),
      note: editor
        ? `Use the videodraft_editor tools, or ${editor === installed ? `"${installed}"` : "videodraft-editor"} in the terminal. Guide: videodraft skills show editor.`
        : "The native editor is not installed here. It comes with VideoDraft for Mac.",
    },
    creative_apps: {
      works: insideApp && process.platform === "darwin",
      note:
        insideApp && process.platform === "darwin"
          ? "If this chat has the creative_apps tool, read the app's guide there first. Guide: videodraft skills show creative-apps."
          : "Blender, After Effects and other apps are driven from VideoDraft for Mac.",
    },
    agents: {
      works: agents,
      note: agents
        ? `${app ? "" : "With the cloud sign-in, without the VideoDraft Mac app. "}Guide: videodraft skills show agents${app ? "" : " assistants"}.`
        : isInChat(env)
          ? "This shell has no key for the VideoDraft Mac app. Use the app's own tools in this chat."
          : getProfile(undefined, env).profile
            ? "The login here is from before it covered agents. Ask the user to run videodraft login once more."
            : "Run videodraft login once: it covers agents, too. A chat of the app needs no login.",
    },
  };
}

/** Why a command that fits can't run from here, and who can run it instead. */
function notHere(
  hit: { command: string },
  here: ReturnType<typeof localParts>,
): string | undefined {
  if (/^videodraft skills show editor$/.test(hit.command) && !here.editor.works)
    return here.agents.works
      ? 'There is no editor on this computer. An agent on the Mac with the project can do it: videodraft agent start "<task, with the exact path>" --on <Mac> --project <id>'
      : "There is no editor on this computer. It comes with VideoDraft for Mac.";
  if (/^videodraft agent /.test(hit.command) && !here.agents.works)
    return here.agents.note;
  return undefined;
}

export function registerDiscoverCommands(program: Command): void {
  program
    .command("find <task...>")
    .description(
      'Find the exact command for a task, e.g. find "edit a video with HappyWan" (no sign-in, no credits)',
    )
    .option("--limit <n>", "how many to show (default 3)")
    .action(async function (this: Command, task: string[]) {
      const ctx = buildContext(this);
      const opts = this.opts<{ limit?: string }>();
      const limit = opts.limit === undefined ? 3 : Number(opts.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 20)
        throw new UsageError("--limit must be a whole number from 1 to 20.");
      const query = task.join(" ");
      const ask = questionFor(query);
      const here = localParts();
      const found = findByTask(CATALOG_DATA, query, { limit }).map(
        ({ score: _score, ...hit }) => ({ ...hit, here: notHere(hit, here) }),
      );
      emit(
        ctx.out,
        {
          task: query,
          ...(ask ? { ask } : {}),
          found,
          ...(found.length === 0 ? { next: "videodraft tools groups" } : {}),
        },
        (o) => {
          if (ask) {
            line(ask.question);
            for (const answer of ask.answers) {
              line(`\n${fmt.bold(o, answer.title)}`);
              line(`  ${answer.command}`);
              line(`  ${answer.note}`);
            }
            note(o, fmt.dim(o, "\nNothing was run."));
            return;
          }
          if (found.length === 0) {
            line("Nothing fits those words. The groups are:\n");
            line(groupsText());
            return;
          }
          found.forEach((hit, i) => {
            if (i > 0) line("");
            line(fmt.bold(o, hit.title));
            line(`  ${hit.command}`);
            if (hit.spends) line(`  ${costLine(hit.price)}`);
            if (hit.note) line(`  ${hit.note}`);
            else if (hit.destructive) line(`  Careful: ${hit.summary}`);
            if (hit.here) line(`  ${hit.here}`);
          });
          note(
            o,
            fmt.dim(
              o,
              "\nAll settings of one: videodraft tools show <command>. Nothing was run.",
            ),
          );
        },
      );
    });

  const tools = program.commands.find((c) => c.name() === "tools");
  if (!tools) throw new Error("tools command is not registered");

  tools
    .command("groups")
    .description("The groups of commands, in one short list")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      emit(
        ctx.out,
        {
          groups: TOOL_GROUPS.map((g) => ({ id: g.id, summary: g.summary })),
        },
        (o) => {
          line(groupsText());
          note(o, fmt.dim(o, "\nNext: videodraft tools group <group>"));
        },
      );
    });

  tools
    .command("group <group>")
    .description(
      `What is in one group: ${TOOL_GROUPS.map((g) => g.id).join(" | ")}`,
    )
    .action(async function (this: Command, name: string) {
      const ctx = buildContext(this);
      const group = groupByName(TOOL_GROUPS, name);
      if (!group)
        throw new CliError(
          `Unknown group "${name}". Groups: ${TOOL_GROUPS.map((g) => g.id).join(", ")}.`,
          EXIT.USAGE,
        );
      const entries = CATALOG.filter((entry) => entry.group === group.id);
      const sections = group.sections.map((section) => ({
        id: section.id,
        title: section.title,
        summary: section.summary,
        tools: entries.filter((e) => e.section === section.id).map(entryRow),
      }));
      emit(
        ctx.out,
        {
          group: group.id,
          title: group.title,
          summary: group.summary,
          skill: `videodraft skills show ${group.skill}`,
          sections,
        },
        (o) => {
          line(`${fmt.bold(o, group.title)}: ${group.summary}`);
          for (const section of group.sections) {
            line(`\n${fmt.bold(o, section.title)}: ${section.summary}`);
            // One line per command: MCP's separate steps are one command here.
            const shown = new Set<string>();
            for (const entry of entries.filter(
              (e) => e.section === section.id,
            )) {
              const label = commandLabel(entry);
              if (shown.has(label)) continue;
              shown.add(label);
              line(`  ${label}: ${entry.title.replace(/, step \d+$/, "")}`);
            }
          }
          note(
            o,
            fmt.dim(
              o,
              `\nOne of them: videodraft tools show <command>. Guide: videodraft skills show ${group.skill}`,
            ),
          );
        },
      );
    });

  tools
    .command("show <command...>")
    .description(
      "One command or tool: what its inputs are for, settings, price, examples",
    )
    .action(async function (this: Command, words: string[]) {
      const ctx = buildContext(this);
      const name = words.join(" ");
      const matches = entriesFor(CATALOG, name);
      const entry = matches[0];
      if (!entry) {
        const near = findByTask(CATALOG_DATA, name.replace(/[_-]/g, " "), {
          limit: 3,
        });
        throw new CliError(
          `Unknown command or tool: ${name}.`,
          EXIT.USAGE,
          near.length > 0
            ? `Did you mean: ${near.map((hit) => hit.command.split(/ ["<.]/)[0]).join(", ")}?`
            : "See videodraft tools groups.",
        );
      }
      const detail = toolDetail(rootOf(this), entry, name);
      const related = matches.slice(1).map((other) => other.title);
      emit(
        ctx.out,
        related.length > 0 ? { ...detail, also: related } : detail,
        (o) => printDetail(o, detail),
      );
    });

  program
    .command("capabilities")
    .alias("doctor")
    .description(
      "What works here and why not: this version and the one on PATH, who is signed in to what, which projects and places, the app, the editor and creative apps. It only looks: nothing starts and nothing is spent",
    )
    .option("--offline", "ask nobody: not the server, the app or the editor")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const opts = this.opts<{ offline?: boolean }>();

      let access: Access = "unknown";
      let account: Record<string, unknown> | undefined;
      let problem: string | undefined;
      let only: string | undefined;
      if (!opts.offline) {
        try {
          const who: any = await withLimit(
            ctx.client.callTool("whoami"),
            parseDuration("15s", 15_000),
          );
          access = "full";
          account = {
            email: who?.email ?? null,
            name: who?.display_name ?? null,
            team: who?.workspace_id ?? null,
          };
        } catch (err: any) {
          const message = String(err?.message ?? err);
          if (err instanceof AuthError || err?.exitCode === EXIT.AUTH)
            access = "none";
          // An assistant whose person lets it give tasks, and nothing else.
          else if (err?.data?.reason === MEDIA_OFF) {
            access = "agents";
            only = `${err.message} ${err.hint}`;
          }
          // Keys made for one workspace's files say so themselves.
          else if (/can only use VideoDraft Drive/.test(message))
            access = "drive";
          else problem = message;
        }
      }

      const { editorCommand, ...local } = localParts();
      const offline: SignIn = { works: null, note: "Not asked (--offline)." };
      const [update, app, cloud, editor] = await Promise.all([
        ctx.out.json && !opts.offline ? newerVersion() : null,
        opts.offline ? offline : signInOfApp(),
        opts.offline ? offline : signInOfCloud(),
        opts.offline || !editorCommand ? undefined : editorNow(editorCommand),
      ]);
      const media: SignIn = {
        works: access === "unknown" ? null : access === "full",
        // A key that was refused is nobody's.
        ...(ctx.signIn && access !== "none"
          ? { as: HOW_SIGNED_IN[ctx.signIn] }
          : {}),
        ...(access === "none"
          ? {
              note: "Nobody is signed in.",
              next: isInChat() ? IN_THE_APP : "videodraft login",
            }
          : access === "drive"
            ? { note: "This key is for Drive only." }
            : access === "agents"
              ? { note: only }
              : problem
                ? { note: problem }
                : opts.offline
                  ? { note: offline.note }
                  : {}),
      };
      const hasAgents = local.agents.works;
      // The editor and creative apps are on Macs. An agent reaches those that it may use.
      const macs: string[] = [
        ...(app.details?.places?.macs ?? []),
        ...(cloud.details?.places ?? []).filter((one: string) =>
          one.startsWith("mac:"),
        ),
      ];
      const onMac = (isHere: boolean) =>
        isHere
          ? "here"
          : app.works || macs.length > 0
            ? "through_an_agent"
            : "needs_a_mac";
      const groups = TOOL_GROUPS.map((group) => {
        const rights =
          access === "none" && group.id !== "account"
            ? isInChat()
              ? "Nobody is signed in to the app."
              : "Sign in first: videodraft login."
            : access === "drive" && group.id !== "drive"
              ? "This key can only use Drive."
              : access === "agents" && group.id !== "account"
                ? "This sign-in is only for agents."
                : undefined;
        // Agents have sign-ins of their own.
        const agents = group.id === "agents" ? local.agents : undefined;
        const why = agents ? (agents.works ? undefined : agents.note) : rights;
        return {
          id: group.id,
          title: group.title,
          works: why ? false : access === "unknown" && !agents ? null : true,
          // What makes media works for every agent of this person, too.
          ...(why
            ? {
                note: why,
                how:
                  hasAgents && !agents ? "through_an_agent" : "after_sign_in",
              }
            : {}),
          skill: `videodraft skills show ${group.skill}`,
        };
      });
      const result = {
        version: VERSION,
        // Without --json it is said below, as after every guide.
        ...(update ? { update } : {}),
        command: thisCommand(),
        machine: thisMachine(),
        server: ctx.baseUrl,
        // Three that are easily taken for each other. Agents need `app` or `cloud`.
        sign_ins: { media, app, cloud },
        // Of these it is `media` alone.
        signed_in: access === "unknown" ? null : access !== "none",
        access,
        ...(account ? { account } : {}),
        ...(problem ? { problem } : {}),
        ...(only ? { note: only } : {}),
        groups,
        here: {
          ...local,
          editor: {
            ...local.editor,
            how: onMac(local.editor.works),
            ...(editor ? { now: editor } : {}),
          },
          creative_apps: {
            ...local.creative_apps,
            how: onMac(local.creative_apps.works),
          },
        },
        spending:
          "Generation and Cloud GPUs spend credits. Look at the price first: --estimate, videodraft costs, videodraft render prices.",
        never:
          "No key can buy credits, change a plan, delete Drive files for good, or share.",
      };
      emit(ctx.out, result, (o) => {
        line(`VideoDraft CLI ${VERSION} on ${result.machine.name}`);
        if (result.command.on_path) line(result.command.on_path.note);
        line("");
        line(
          access === "none"
            ? `no   Media sign-in: nobody is signed in. ${isInChat() ? IN_THE_APP : "Run: videodraft login"}`
            : access === "drive"
              ? "yes  Media sign-in: a key for Drive only."
              : access === "agents"
                ? `no   Media sign-in: ${only}`
                : access === "full"
                  ? `yes  Media sign-in${account?.email ? `: ${account.email}` : ""}${media.as ? ` (${media.as})` : ""}`
                  : problem
                    ? `?    Media sign-in: could not ask the server: ${problem}`
                    : "?    Media sign-in: not checked.",
        );
        for (const [title, its] of [
          ["Agents through the app on this Mac", app],
          ["Agents with the cloud sign-in", cloud],
        ] as const)
          line(
            `${its.works ? "yes" : its.works === null ? "?  " : "no "}  ${title}: ${[its.as && `as ${its.as}${its.note ? "." : ""}`, its.note, its.next && (its.next.startsWith("videodraft ") ? `Run: ${its.next}` : its.next)].filter(Boolean).join(" ") || "ready"}`,
          );
        const { app: theApp, projects, places } = app.details ?? {};
        if (theApp)
          line(
            `     VideoDraft ${theApp.version ?? "?"}${theApp.signedIn === false ? ", not signed in" : ""}${theApp.privateMode ? ", in Private mode" : ""}. ${projects} ${projects === 1 ? "project" : "projects"} here. Also reaches: ${[...(places?.cloud ? ["cloud"] : []), ...(places?.macs ?? [])].join(", ") || "no other place"}.`,
          );
        line("");
        for (const group of groups)
          line(
            `${group.works === false ? "no " : group.works ? "yes" : "?  "}  ${group.title}${"note" in group && group.note ? `: ${group.note}` : ""}`,
          );
        line("");
        line(
          `${local.editor.works ? "yes" : "no "}  Editor: ${editor?.compatible === false ? editor.note : `${editor && editor.status !== "unknown" ? `${editor.status === "running" ? `running${editor.version ? ` (${editor.version})` : ""}` : "not open"}. ` : ""}${local.editor.note}`}`,
        );
        line(
          `${local.creative_apps.works ? "yes" : "no "}  Creative apps: ${local.creative_apps.note}`,
        );
        note(o, fmt.dim(o, `\n${result.spending}\n${result.never}`));
      });
    });
}

/** A chat makes media with the sign-in of the app, which is the person's to do. */
const IN_THE_APP =
  "The person signs in to VideoDraft in the app. This chat needs no login of its own.";

const HOW_SIGNED_IN: Record<string, string> = {
  flag: "with the key of --token",
  env: "with the key in VIDEODRAFT_API_KEY",
  profile: "signed in with videodraft login",
  assistant: "with the cloud sign-in for agents, which makes media, too",
};

async function withLimit<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error("The server took too long to answer.")),
          ms,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
