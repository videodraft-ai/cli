# Old skill or new guides?

Until 0.53 the installed skill was one large text of 80 KB. The guides (`guides/`, printed by `videodraft skills show <group>`) are short and read one at a time. The guides were to replace the skill only when an agent did at least as well with them. They did, so since 0.54 the installed skill is the guide `start`:

| Agent | Old skill | Guides |
| --- | --- | --- |
| Codex, 2026-12-31, two runs | 14 of 14, 14 of 14 | 14 of 14, 14 of 14 |
| Gemini, 2026-12-31, two runs | 14 of 14, 14 of 14 | 14 of 14, 14 of 14 |

Claude, compared on 2026-12-30, did at least as well with the guides, too. Run it again after larger changes to the guides, with 0.53 as the old side.

This kit checks that with the tasks in `tasks.json`. It is a dry run: a stand-in for `videodraft` writes down each call and sends nothing. No sign-in, no credits.

1. Prepare a folder for each run. The last argument is the built CLI of the version to compare:

   ```bash
   pnpm build
   node evals/compare.mjs prepare new /tmp/vd-eval/new-1 dist/index.js
   node evals/compare.mjs prepare old /tmp/vd-eval/old-1 <an older checkout>/cli/dist/index.js
   ```

   `help` in place of `new` or `old` prepares an agent that only has `--help`. It shows how much the texts add at all.

2. Give each `prompt.txt` to an agent in a new chat. Use the same model for both sides.

3. Read the result: `node evals/compare.mjs grade /tmp/vd-eval/*/log.jsonl`.

A task counts when every command in `must` was called and nothing from `never`. Run each side more than once: agents differ from run to run.

`scenarios.md` has longer situations to check by hand.
