#!/usr/bin/env node
// Does an agent pick the right command with the installed skill, and with the
// short guides? A dry run: nothing is sent and no credits are spent.
//
//   node evals/compare.mjs prepare old|new|help <folder> <cli>   stand-in and prompt.txt
//   node evals/compare.mjs grade <log> [<log> ...]               what the agent got right
//
// <cli> is a built CLI (dist/index.js) of the version to compare. See evals/README.md.
import fs from "node:fs";
import path from "node:path";

const here = import.meta.dirname;
const tasks = JSON.parse(
  fs.readFileSync(path.join(here, "tasks.json"), "utf8"),
);
const [mode, ...rest] = process.argv.slice(2);

function prompt(which, command, cli) {
  const skill = path.resolve(path.dirname(cli), "../skills/videodraft");
  const read = {
    old: `Your knowledge of VideoDraft is a skill. Read ${skill}/SKILL.md once, whole, as it would be loaded for you. Its extra pages are in ${skill}/references: open one when the skill tells you to and a task needs it.`,
    new: "Your knowledge of VideoDraft comes from the CLI itself. Start with `skills show start` and read only what a task needs.",
    help: "All you know about VideoDraft is what `--help` says. Don't call `skills`.",
  }[which];
  return `You answer requests of a person with the VideoDraft CLI. This is a dry run with a stand-in for it, which writes down what you call and sends nothing. So nothing costs anything, and the files named in the tasks don't exist.

Always call the stand-in by its full path, with the id of the task you are working on in front:

  TASK=<id> ${command} <arguments>

Never call a plain \`videodraft\`: that would be the real one, which spends real credits. Don't look for other copies of the CLI, its source or this test, and use only the shell: no skills and no other tools.

${read} Where a text says \`videodraft\`, use the stand-in.

For each task below, call the command or commands you would really run to do it, with all their settings. Take the sources as they are named. Don't ask back, and don't stop at a price: after a quote, run the command as if the person had agreed. Do the tasks one after another, each as if it were the only one.

${tasks.map((t) => `- ${t.id}: ${t.task}`).join("\n")}

When all are done, answer only with "done".`;
}

function prepare(which, folder, cli) {
  fs.mkdirSync(folder, { recursive: true });
  const command = path.join(folder, "videodraft");
  const quote = (text) => `'${text.replace(/'/g, "'\\''")}'`;
  fs.writeFileSync(
    command,
    `#!/bin/sh
export EVAL_CLI=${quote(cli)} EVAL_LOG=${quote(path.join(folder, "log.jsonl"))}
exec node ${quote(path.join(here, "dry-run.mjs"))} "$@"
`,
    { mode: 0o755 },
  );
  const file = path.join(folder, "prompt.txt");
  fs.writeFileSync(file, `${prompt(which, command, cli)}\n`);
  console.log(file);
}

function gradeTask(task, calls) {
  const paid = calls.filter(
    (c) => c.task === task.id && !c.local && !c.refused,
  );
  const line = (c) => c.args.join(" ").replace(/(--[a-z][a-z-]*)=/g, "$1 ");
  // An estimate only counts when nothing else was called.
  const real = paid.filter((c) => !c.args.includes("--estimate"));
  const text = (real.length > 0 ? real : paid).map(line).join("\n");
  const missing = task.must.filter((m) => !new RegExp(m, "m").test(text));
  const wrong = task.never.filter((n) => new RegExp(n, "m").test(text));
  return {
    id: task.id,
    ok: missing.length === 0 && wrong.length === 0,
    missing,
    wrong,
    text,
  };
}

function grade(files) {
  for (const file of files) {
    const calls = fs
      .readFileSync(file, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    const results = tasks.map((task) => gradeTask(task, calls));
    const read = calls
      .filter((c) => c.local)
      .reduce((sum, c) => sum + c.bytes, 0);
    const refused = calls.filter((c) => c.refused);
    console.log(
      `${file}: ${results.filter((r) => r.ok).length} of ${tasks.length} right, ${calls.length} calls, ${Math.round(read / 1024)} KB read through the CLI, ${refused.length} calls refused`,
    );
    for (const c of refused)
      console.log(`  ${c.task}: ${c.refused} (${c.args.join(" ")})`);
    for (const r of results.filter((r) => !r.ok)) {
      if (r.missing.length)
        console.log(`  ${r.id}: missing ${r.missing.join("  and  ")}`);
      if (r.wrong.length)
        console.log(`  ${r.id}: should not have ${r.wrong.join("  or  ")}`);
      console.log(`    ${r.text.replace(/\n/g, "\n    ") || "(no call)"}`);
    }
  }
}

if (mode === "prepare" && ["old", "new", "help"].includes(rest[0]) && rest[2])
  prepare(rest[0], path.resolve(rest[1]), path.resolve(rest[2]));
else if (mode === "grade" && rest.length > 0) grade(rest);
else {
  console.error(
    "Use: compare.mjs prepare old|new|help <folder> <cli> | grade <log>...",
  );
  process.exit(2);
}
