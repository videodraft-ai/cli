import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CATALOG, CATALOG_DATA, TOOL_GROUPS } from "../src/catalog/index.js";
import { fillGuide, sameText } from "../src/catalog/guide-blocks.js";
import { findCommand } from "../src/commands/discover.js";
import {
  GUIDES,
  findGuide,
  guidePages,
  guideText,
  pagesOf,
} from "../src/commands/guides.js";
import { buildProgram } from "../src/program.js";
import { problemsOf } from "./written-command.js";

const pages = guidePages();
const everything = [...pages.values()].join("\n");
const text = (name: string, ...topic: string[]) =>
  guideText(findGuide(name)!, topic);

describe("the guides", () => {
  it("has one for each group, the editor and creative apps", () => {
    expect(GUIDES.map((g) => g.name)).toEqual([
      "start",
      "generate",
      "cloud-gpus",
      "agents",
      "drive",
      "library",
      "models",
      "editor",
      "creative-apps",
      "web-projects",
    ]);
    for (const group of TOOL_GROUPS)
      expect(findGuide(group.skill), group.id).toBeDefined();
    for (const guide of GUIDES) {
      expect(pages.get(guide.name), guide.name).toMatch(
        /^---\nname: videodraft[a-z-]*\ndescription: .{40,}\n---\n/,
      );
    }
  });

  it("lists what the registry has", () => {
    const root = path.join(import.meta.dirname, "../guides");
    const files = fs.readdirSync(root, { recursive: true }) as string[];
    for (const file of [...files, "../README.md"]) {
      if (!file.endsWith(".md")) continue;
      const now = fs.readFileSync(path.join(root, file), "utf8");
      const filled = fillGuide(now, { groups: TOOL_GROUPS, entries: CATALOG });
      expect(sameText(filled, now), `${file}: run pnpm gen:guides`).toBe(true);
    }
  });

  it("starts small", () => {
    const size = (name: string) => Buffer.byteLength(pages.get(name)!);
    expect(size("start")).toBeLessThan(3_000);
    expect(size("generate")).toBeLessThan(11_000);
    expect(size("cloud-gpus")).toBeLessThan(8_000);
  });

  it("prints a page, a model or a topic", () => {
    expect(text("generate")!.section).toBe("generate");
    expect(text("generate", "image")!.section).toBe("generate/image");
    expect(
      text("generate/image".split("/")[0]!, "image")!.part,
    ).toBeUndefined();
    expect(text("generate", "happy-wan")!.part).toEqual([
      "happy-wan (HappyWan)",
    ]);
    expect(text("generate", "seedance-2.6")!.part).toEqual([
      "seedance-2.6 (Seedance 2.6)",
    ]);
    expect(text("gpu", "spot")!.part).toEqual(["Spot GPUs"]);
    expect(text("generate", "nothing-like-this")).toBeUndefined();
    expect(findGuide("constructor")).toBeUndefined();
  });

  it("has a section for every video model a person can choose", () => {
    for (const id of [
      "gemini-omni-1.2-flash",
      "seedance-2.6",
      "seedance-2.6-flash",
      "seedance-2",
      "happy-wan",
      "happy-wan-prime",
      "kling-4.5-preview",
      "kling-o3",
      "kling-3.0",
      "muse-video-2",
      "flux-3.1",
      "minimax-h3-max",
      "magi-2",
      "pixverse-v7",
      "wan-3.0",
    ]) {
      const found = text("generate", id);
      expect(found?.part?.length, id).toBe(1);
      expect(found!.content.length, id).toBeGreaterThan(200);
    }
  });

  it("says nothing with marks, old file names, dashes or prices", () => {
    expect(everything).not.toMatch(/<!-- \/?(commands|inputs)/);
    expect(everything).not.toMatch(
      /references\/|SKILL\.md|cloud-(render|sessions)\.md|(models|examples)\.md/,
    );
    expect(everything).not.toContain("—");
    // Every CLI version keeps its text, so a written price goes stale on older
    // installs. Prices come from `videodraft costs` and `--estimate` only.
    const price =
      /\b\d[\d.,/ -]*\s*(?:credits?|cr)\b(?! per dollar)|\bcr\/s\b|credits?\/(?:s|sec|second|image|minute)\b|\$\d/i;
    for (const line of everything.split("\n"))
      expect(line, line.slice(0, 120)).not.toMatch(price);
    expect(everything).not.toMatch(/(?<!VideoDraft )\bADE\b/u);
  });

  it("points only to guides, pages and commands that exist", () => {
    for (const [, topic] of everything.matchAll(
      /videodraft skills show ([a-z0-9 .-]+?)`/g,
    )) {
      const [name, ...rest] = topic!.trim().split(" ");
      const guide = findGuide(name!);
      expect(guide, topic).toBeDefined();
      expect(guideText(guide!, rest), topic).toBeDefined();
    }
    const program = buildProgram();
    const commands = [
      ...everything.matchAll(/(?:^|[`$(])videodraft ([a-z][^\n`]*)/gm),
    ].map((m) => m[1]!);
    expect(commands.length).toBeGreaterThan(300);
    for (const command of commands) {
      const words = command.split(/\s+/).map((w) => w.split("|")[0]!);
      expect(findCommand(program, words), command).toBeDefined();
    }
  });

  it("names only agent commands and options the program has", () => {
    const program = buildProgram();
    const written = [
      ...everything.matchAll(/(?:^|[`$(])(videodraft agent\b[^\n`]*)/gm),
      ...everything.matchAll(/`(agent [a-z][^\n`]*)`/g),
    ].map((m) => m[1]!);
    expect(written.length).toBeGreaterThan(20);
    expect(written.flatMap((one) => problemsOf(program, one))).toEqual([]);

    // Options that stand alone: `--on here`, `--workspace <id>`.
    const agent = program.commands.find((c) => c.name() === "agent")!;
    const alone = [...pages.get("agents")!.matchAll(/`(--[a-z][^\n`]*)`/g)].map(
      (m) => m[1]!,
    );
    expect(alone.length).toBeGreaterThan(8);
    const names = agent.commands.flatMap((command) => [
      command.name(),
      ...command.commands.map((one) => `${command.name()} ${one.name()}`),
    ]);
    for (const option of alone)
      expect(
        names.some(
          (name) => problemsOf(program, `agent ${name} ${option}`).length === 0,
        ),
        option,
      ).toBe(true);
  });

  it("lists pages for `skills list`", () => {
    expect(pagesOf(findGuide("generate")!)).toEqual([
      "3d",
      "audio",
      "avatar",
      "edit",
      "image",
      "jobs",
      "video",
      "video-models",
    ]);
    expect(CATALOG_DATA.groups.length).toBe(TOOL_GROUPS.length);
  });
});
