#!/usr/bin/env tsx
/**
 * Write the lists of cli/guides, README.md and docs/MCP_CONNECTOR.md from the
 * registry (src/catalog/registry.ts), and the installed skill from the guide `start`.
 *
 *   tsx scripts/build-guides.ts           # rewrite the lists
 *   tsx scripts/build-guides.ts --check   # exit 1 if one is out of date
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOG, TOOL_GROUPS } from "../src/catalog/index.js";
import {
  fillGuide,
  sameText,
  stripMarks,
} from "../src/catalog/guide-blocks.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const stale: string[] = [];

const files = (
  fs.readdirSync(path.join(ROOT, "guides"), { recursive: true }) as string[]
)
  .filter((name) => name.endsWith(".md"))
  .map((name) => path.join("guides", name))
  // The public copy of the CLI has no docs folder beside it.
  .concat("README.md", "../docs/MCP_CONNECTOR.md")
  .filter((name) => fs.existsSync(path.join(ROOT, name)));

for (const name of files) {
  const file = path.join(ROOT, name);
  const before = fs.readFileSync(file, "utf8");
  const after = fillGuide(before, { groups: TOOL_GROUPS, entries: CATALOG });
  if (sameText(after, before)) continue;
  stale.push(name);
  if (!check) fs.writeFileSync(file, after);
}

const SKILL = "skills/videodraft/SKILL.md";
const start = stripMarks(
  fs.readFileSync(path.join(ROOT, "guides/start/SKILL.md"), "utf8"),
);
if (fs.readFileSync(path.join(ROOT, SKILL), "utf8") !== start) {
  stale.push(SKILL);
  if (!check) fs.writeFileSync(path.join(ROOT, SKILL), start);
}

if (check && stale.length > 0) {
  console.error(
    `Guides are out of date: ${stale.join(", ")}. Run: pnpm gen:guides`,
  );
  process.exit(1);
}
console.log(
  check ? "Guides are up to date." : `Guides written: ${stale.length} changed.`,
);
