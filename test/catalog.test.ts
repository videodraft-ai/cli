import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { describe, expect, it } from "vitest";
import {
  CATALOG,
  CATALOG_DATA,
  TASKS,
  TOOL_GROUPS,
  findByTask,
} from "../src/catalog/index.js";
import { findCommand, groupsText } from "../src/commands/discover.js";
import { buildProgram } from "../src/program.js";
import { problemsOf } from "./written-command.js";

const program = buildProgram();

/** Every command that does something, as "generate image". */
function leaves(at: Command, prefix: string[] = []): string[] {
  return at.commands.flatMap((command) => {
    const name = [...prefix, command.name()];
    return command.commands.length > 0
      ? leaves(command, name)
      : [name.join(" ")];
  });
}

describe("the registry", () => {
  it("has every command of the CLI", () => {
    const known = new Set(CATALOG.flatMap((entry) => entry.commands));
    // `models voices` is `models [kind]` with a word, so the plain name counts.
    const missing = leaves(program).filter(
      (command) =>
        !known.has(command) &&
        ![...known].some((k) => k.startsWith(`${command} `)),
    );
    expect(missing).toEqual([]);
  });

  it("names only commands that exist", () => {
    for (const entry of CATALOG)
      for (const name of entry.commands) {
        const words = name.split(" ");
        const command = findCommand(program, words);
        expect(command, name).toBeDefined();
        if (command!.commands.length > 0)
          expect(command!.name()).toBe(words.at(-1));
      }
  });

  it("gives examples whose command and settings exist", () => {
    const examples = CATALOG.flatMap((entry) => entry.examples).concat(
      TASKS.map((task) => task.command),
    );
    expect(examples.length).toBeGreaterThan(80);
    for (const example of examples) {
      expect(example).toMatch(/^videodraft /);
      expect(problemsOf(program, example)).toEqual([]);
    }
  });

  it("would notice a command, an option or a choice that isn't there", () => {
    expect(problemsOf(program, "videodraft agent computers")).toEqual([]);
    expect(
      problemsOf(program, 'videodraft agent start "x" --on cloud'),
    ).toEqual([]);
    for (const wrong of [
      "videodraft agent machine <id>",
      "videodraft agent pair",
      "videodraft agent start x --permission main",
      'videodraft agent start "x" --nope',
      "videodraft nope",
    ])
      expect(problemsOf(program, wrong), wrong).toHaveLength(1);
  });

  it("has the seven groups in order, and Web projects last", () => {
    expect(TOOL_GROUPS.map((g) => g.title)).toEqual([
      "Generate",
      "Cloud GPUs",
      "Agents",
      "Drive",
      "Library",
      "Models",
      "Account",
      "Web projects",
    ]);
    expect(
      TOOL_GROUPS[0]!.sections.slice(0, 5).map((section) => section.title),
    ).toEqual(["Image", "Video", "Audio", "Avatar", "3D"]);
    expect(Buffer.byteLength(groupsText())).toBeLessThan(1024);
  });
});

describe("the help", () => {
  it("shows the groups in that order", () => {
    const help = program.helpInformation();
    const at = TOOL_GROUPS.map((g) => help.indexOf(`${g.title}: ${g.summary}`));
    expect(at.every((n) => n > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The first command of the first group.
    expect(help.indexOf("  generate ")).toBeLessThan(help.indexOf("  upload "));
  });

  it("has second names for render and workspaces", () => {
    expect(findCommand(program, ["gpu", "blender"])).toBe(
      findCommand(program, ["render", "blender"]),
    );
    expect(findCommand(program, ["teams"])).toBe(
      findCommand(program, ["workspaces"]),
    );
  });
});

describe("older scripts", () => {
  const before = JSON.parse(
    fs.readFileSync(
      path.join(import.meta.dirname, "fixtures/commands-0.52.0.json"),
      "utf8",
    ),
  ) as Record<string, { usage: string; options: string[] }>;

  it("find every command of 0.52.0 with its arguments and options", () => {
    expect(Object.keys(before).length).toBe(150);
    for (const [name, was] of Object.entries(before)) {
      const command =
        name === "(root)" ? program : findCommand(program, name.split(" "));
      expect(command, name).toBeDefined();
      if (name !== "(root)")
        expect(command!.name(), name).toBe(name.split(" ").at(-1));
      const now = command!
        .createHelp()
        .visibleOptions(command!)
        .map((option) => option.flags);
      for (const option of was.options)
        expect(now, `${name} ${option}`).toContain(option);
      // More arguments may follow, none may change.
      expect(
        command!.usage().startsWith(was.usage),
        `${name}: ${command!.usage()}`,
      ).toBe(true);
    }
  });
});

describe("finding a command for a task", () => {
  const first = (task: string) =>
    findByTask(CATALOG_DATA, task)[0]?.command ?? "";

  it.each([
    [
      "edit a video with HappyWan",
      "generate video",
      "--model happy-wan",
      "--video-task edit",
    ],
    [
      "edit a video with HappyWan Prime",
      "generate video",
      "--model happy-wan-prime",
      "--video-task edit",
    ],
    [
      "change a clip with Muse Video 2",
      "generate video",
      "--model muse-video-2",
      "--video-task edit",
    ],
    ["render my blender scene", "render blender"],
    ["make an image", "generate image"],
    ["remove the background of a photo", "remove-background image"],
    ["find an old file in drive", "drive find"],
    ["back up my project folder", "drive push"],
    ["delete a file from drive", "drive rm"],
    ["how many credits do I have", "credits"],
    ["make a voiceover", "generate voiceover"],
    ["dub my video into Spanish", "generate dub"],
    ["free stock footage of a city", "stock search"],
    ["slow motion", "interpolate"],
  ])("%s", (task, ...parts) => {
    const command = first(task);
    for (const part of parts) expect(command).toContain(part);
  });

  it("only gives commands that exist", () => {
    for (const task of [
      "edit video",
      "music",
      "render",
      "upload",
      "3d",
      "avatar",
      "delete a file from drive",
    ])
      for (const hit of findByTask(CATALOG_DATA, task, { limit: 10 })) {
        const words = hit.command.replace(/^videodraft /, "").split(/\s+/);
        expect(findCommand(program, words), hit.command).toBeDefined();
      }
  });
});
