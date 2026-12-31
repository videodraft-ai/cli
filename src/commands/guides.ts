/**
 * The short guides: one for each group, printed by `videodraft skills list` and
 * `videodraft skills show <group> [page or words]`.
 *
 * They live in cli/guides. Only `start` is installed as the skill, too
 * (cli/skills, written by scripts/build-guides.ts): it names the others, and agents
 * read those here when a task needs one. The files are baked in at build time, so
 * the text always fits the version that prints it.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stripMarks } from "../catalog/guide-blocks.js";
import { TOOL_GROUPS } from "../catalog/index.js";
import { CliError } from "../core/errors.js";

export interface Guide {
  name: string;
  /** When to read it, in a few words. */
  summary: string;
  /** Other names that work, besides the group's own. */
  also: string[];
}

const groupSummary = (id: string): string =>
  TOOL_GROUPS.find((g) => g.id === id)?.summary ?? "";

/** In the order they are listed. */
export const GUIDES: Guide[] = [
  {
    name: "start",
    summary: "Which guide to read, and what always applies.",
    also: ["account"],
  },
  { name: "generate", summary: groupSummary("generate"), also: ["gen"] },
  {
    name: "cloud-gpus",
    summary: groupSummary("gpu"),
    also: ["gpu", "gpus", "cloud-gpu"],
  },
  { name: "agents", summary: groupSummary("agents"), also: ["agent"] },
  { name: "drive", summary: groupSummary("drive"), also: [] },
  { name: "library", summary: groupSummary("library"), also: [] },
  { name: "models", summary: groupSummary("models"), also: ["model"] },
  {
    name: "editor",
    summary: "Cut, caption, mix and export in the native VideoDraft Editor.",
    also: [],
  },
  {
    name: "creative-apps",
    summary: "Work in Blender, After Effects, Premiere or another chosen app.",
    also: ["creative-app", "apps"],
  },
  {
    name: "web-projects",
    summary: groupSummary("web"),
    also: ["web", "web-project"],
  },
];

export function findGuide(name: string): Guide | undefined {
  const key = name.trim().toLowerCase();
  return GUIDES.find((g) => g.name === key || g.also.includes(key));
}

function guidesDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const up of ["../guides", "../../guides"]) {
    const dir = path.resolve(here, up);
    if (fs.existsSync(path.join(dir, "start", "SKILL.md"))) return dir;
  }
  throw new CliError("The guides are missing from this package.");
}

let cached: Map<string, string> | undefined;

/** `<group>/<page>` (the group's front page is just `<group>`) to its text. */
export function guidePages(): Map<string, string> {
  if (cached) return cached;
  const pages = new Map<string, string>();
  const add = (file: string, text: string) =>
    pages.set(file.replace(/(\/SKILL)?\.md$/, ""), stripMarks(text));
  if (typeof __GUIDE_ASSETS__ !== "undefined" && __GUIDE_ASSETS__) {
    for (const [file, text] of Object.entries(
      JSON.parse(__GUIDE_ASSETS__) as Record<string, string>,
    ))
      add(file, text);
  } else {
    const root = guidesDir();
    for (const file of fs.readdirSync(root, { recursive: true }) as string[])
      if (file.endsWith(".md"))
        add(
          file.split(path.sep).join("/"),
          fs.readFileSync(path.join(root, file), "utf8"),
        );
  }
  cached = pages;
  return pages;
}

/** The pages of one guide besides its front page, by name. */
export function pagesOf(guide: Guide): string[] {
  return [...guidePages().keys()]
    .filter((key) => key.startsWith(`${guide.name}/`))
    .map((key) => key.slice(guide.name.length + 1))
    .sort();
}

interface Section {
  page: string;
  heading: string;
  text: string;
}

/** A page cut at its `## ` headings. Text in code blocks is left alone. */
function sectionsOf(page: string, text: string): Section[] {
  const out: Section[] = [];
  let fence = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) fence = !fence;
    if (!fence && line.startsWith("## "))
      out.push({ page, heading: line.slice(3), text: line });
    else if (out.length > 0) out[out.length - 1]!.text += `\n${line}`;
  }
  return out.map((s) => ({ ...s, text: s.text.trim() }));
}

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z0-9.-]+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ""))
    .filter(Boolean);

/** Sections for some words: whole words of a heading first ("happy-wan" is not
 *  "happy-wan-prime"), then parts of a heading, then the text. */
function matchSections(sections: Section[], asked: string[]): Section[] {
  const whole = sections.filter((s) => {
    const heading = new Set(words(s.heading));
    return asked.every((w) => heading.has(w));
  });
  if (whole.length > 0) return whole;
  const part = sections.filter((s) =>
    asked.every((w) => s.heading.toLowerCase().includes(w)),
  );
  if (part.length > 0) return part;
  return sections
    .map((section) => {
      const text = section.text.toLowerCase();
      const counts = asked.map((w) => text.split(w).length - 1);
      return { section, score: counts.includes(0) ? 0 : Math.min(...counts) };
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map((hit) => hit.section);
}

export interface GuideText {
  /** `generate`, `generate/image`, … */
  section: string;
  content: string;
  /** Set when only some sections of it were asked for. */
  part?: string[];
}

/** What `skills show <guide> [page] [words...]` prints. Undefined: no match. */
export function guideText(
  guide: Guide,
  topic: string[] = [],
): GuideText | undefined {
  const pages = guidePages();
  // `generate/image` and `generate image` are the same.
  const asked = topic
    .flatMap((t) => t.toLowerCase().split(/[\s/]+/))
    .filter(Boolean);
  let page = guide.name;
  if (asked[0] && pages.has(`${guide.name}/${asked[0]}`))
    page = `${guide.name}/${asked.shift()}`;
  if (asked.length === 0) {
    const content = pages.get(page);
    return content === undefined ? undefined : { section: page, content };
  }
  const from =
    page === guide.name
      ? [...pages].filter(
          ([key]) => key === guide.name || key.startsWith(`${guide.name}/`),
        )
      : [[page, pages.get(page)!] as const];
  const hits = matchSections(
    from.flatMap(([key, text]) => sectionsOf(key, text)),
    asked,
  );
  if (hits.length === 0) return undefined;
  const found = [...new Set(hits.map((h) => h.page))];
  return {
    section: found.length === 1 ? found[0]! : guide.name,
    part: hits.map((h) => h.heading),
    content: hits.map((h) => h.text).join("\n\n"),
  };
}
