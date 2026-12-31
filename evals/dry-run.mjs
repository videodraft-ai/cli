#!/usr/bin/env node
// Stands in for `videodraft` during a comparison. It writes down every call and
// sends nothing: no sign-in, no network, no credits.
//
//   EVAL_CLI  the built CLI that may answer what is free and local (help,
//             skills, find, tools groups|group|show), without anybody's sign-in
//   EVAL_LOG  the file the calls are written to, one JSON line each
//   TASK      the id of the task (evals/tasks.json)
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const args = process.argv.slice(2);
const { EVAL_CLI, EVAL_LOG, TASK = "" } = process.env;
if (!EVAL_CLI || !EVAL_LOG) {
  console.error("Set EVAL_CLI and EVAL_LOG (see evals/README.md).");
  process.exit(2);
}

const words = args.filter((a) => !a.startsWith("-"));
const local =
  args.length === 0 ||
  args.includes("--help") ||
  args.includes("-h") ||
  args.includes("--version") ||
  ["help", "skills", "find"].includes(words[0]) ||
  (words[0] === "tools" && ["groups", "group", "show"].includes(words[1])) ||
  (words[0] === "capabilities" && args.includes("--offline"));

const home = path.join(os.tmpdir(), "videodraft-eval-home");
fs.mkdirSync(home, { recursive: true });

const cli = (list) =>
  spawnSync(process.execPath, [EVAL_CLI, ...list], {
    encoding: "utf8",
    env: {
      PATH: process.env.PATH,
      HOME: home,
      NO_COLOR: "1",
      VIDEODRAFT_TELEMETRY: "0",
    },
  });

/** What the real CLI would refuse: a command or an option that doesn't exist. */
function refusal() {
  const root = cli(["--help"]).stdout;
  const names = [];
  let help = root;
  // Follow the words as long as the command has commands of its own.
  while (/^Usage: .*\[command\]/.test(help)) {
    const next = args[names.length];
    if (!next || next.startsWith("-")) break;
    const text = cli([...names, next, "--help"]).stdout;
    // The usage line may show another name of a group: "gpu" is "render".
    const usage = text.split("\n")[0].split(/[ |]/);
    if (!usage.includes(next)) return `error: unknown command '${next}'`;
    names.push(next);
    help = text;
  }
  const option = args
    .slice(names.length)
    .filter((a) => /^--[a-z]/.test(a))
    .map((a) => a.split("=")[0])
    .find((f) => !new RegExp(`${f}(?![a-z0-9-])`).test(help + root));
  return option ? `error: unknown option '${option}'` : undefined;
}

let out = "";
let code = 0;
const refused = local ? undefined : refusal();
if (local && !args.includes("install")) {
  const run = cli(args);
  out = run.stdout + run.stderr;
  code = run.status ?? 1;
} else if (refused) {
  out = `${refused}\n`;
  code = 2;
} else {
  // Enough of an answer to take the next step.
  const answers = {
    "drive find": { items: [{ path: "Projects/Spring/final_cut_v3.mov" }] },
    "stock search": { results: [{ ref: "pexels:video:1234567" }] },
    "render prices": { note: "Dry run: a price per GPU-minute for each size." },
    models: { note: "Dry run: no live catalog. Go by what you have read." },
  };
  const key = Object.keys(answers).find((k) => words.join(" ").startsWith(k));
  out = `${JSON.stringify({ dry_run: true, note: "Written down. Nothing was sent.", ...(key ? answers[key] : { job_id: "job_dry" }) })}\n`;
}
fs.appendFileSync(
  EVAL_LOG,
  `${JSON.stringify({ task: TASK, args, local, refused, bytes: Buffer.byteLength(out) })}\n`,
);
process.stdout.write(out);
process.exit(code);
