# Connect: CLI, MCP, keys and who pays

## Where you are decides what you have

Look first, before you sign in to anything: `videodraft capabilities` (or `videodraft doctor`). It starts nothing and costs nothing. It names the version that runs, the computer, and three sign-ins that are easily taken for each other: the one for media, the app on this Mac, and the cloud sign-in for agents. One can work while another doesn't.

| You are                                                      | Sign-in                                                                                                      | You reach                                                                    | Not from here                                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| A chat of the VideoDraft Mac app                             | None. It has the chat's own rights and mode                                                                  | This Mac, the user's other Macs, the cloud, and the editor through its tools | Saying yes to a card, also to your own                                  |
| A terminal on the user's Mac, or a chat of another app there | `videodraft login`. Only for the app itself to do the work: `videodraft agent login`, and the user allows it | The same, as the user's own terminal. The editor through `videodraft-editor` | The same                                                                |
| An assistant on a computer of its own                        | `videodraft login --name "<your name>" --no-wait`, and the user allows it                                    | The projects and places that the user picked                                 | The user's files and the editor. An agent on their Mac works with those |

A guide says how something works, not that it works here. `capabilities` says that, with `how`: `here`, `through_an_agent`, `after_sign_in` or `needs_a_mac`.

## When something fails, in this order

1. **`unknown command`, or a guide that isn't there:** the version is too old, not the sign-in. `videodraft --version` says which one runs, and `capabilities` names another copy on PATH. Run `npx -y videodraft@latest` with the same words behind it, or the update that `capabilities` names.
2. **`npx` itself fails with `ENOENT` or `EACCES`:** it can't write its cache. Give it a folder of yours: `npm_config_cache="$(mktemp -d)" npx -y videodraft@latest capabilities`.
3. **Exit code 3:** nobody is signed in here. Use the sign-in of your row above, and wait for the user. If it was there before, your computer may be a new one: `videodraft skills show agents assistants` says how to keep a sign-in.
4. **`not_allowed`, or a project that isn't in the list:** the sign-in works, and the user didn't allow this. Signing in again changes nothing. `videodraft agent about` says what is allowed. Tell the user what is missing and where they can change it. Never take another project instead.
5. **Exit code 5:** the user has to do something: `videodraft skills show agents`.
6. **No answer in time** is no failure of the work. Ask again with the same id, and never start it a second time.

## Command line

Best when there is a shell. Run `videodraft` if it is on PATH. Otherwise `npx -y videodraft@latest` runs it without an install (Node 20 or newer; `-y` skips the npx question, the package is fetched once and kept). For heavy use: `npm install -g videodraft`. No Node and no shell: use the MCP connector. If neither works, tell the user how to install it: https://videodraft.ai/cli.

- **A person is there:** on exit code 3, ask them to run `videodraft login` in their terminal. It opens the browser for a one-click VideoDraft sign-in (OAuth), with no key to copy. This one sign-in covers media, Drive and agents, for every terminal and coding agent of theirs on this computer. Wait until they say it worked, then run the command again.
- **Nobody sits at a browser here**, like on a server, over SSH or when you are an assistant on a computer of your own: `videodraft login --name "<your name>" --no-wait` prints an address and a code. The user allows it on any device, then run `videodraft login` again. It covers media and agents: `videodraft skills show agents assistants`.
- **CI:** set `VIDEODRAFT_API_KEY=vd_mcp_...`, a key the user makes at https://app.videodraft.ai/mcp-keys.
- **Never** ask the user to paste a `vd_mcp_...` key into the chat. Browser sign-in or the variable keeps it out of the transcript.
- Read `--json`, don't scrape text. Exit codes: 0 ok, 1 error, 2 wrong use, 3 not signed in, 4 not enough credits (tell the user, don't retry).

## Every tool, also without a command

The CLI and the MCP connector use the same account, credits and tools, and most commands match one MCP tool.

```bash
videodraft tools list --json | jq -r '.[].name'
videodraft tools schema attach_media_to_shot --json
videodraft call attach_media_to_shot --args '{"project_id":"...","scene_index":0,"shot_index":1,"media_url":"https://...","media_type":"video","duration_seconds":6}'
```

Everything the VideoDraft MCP has, such as saved characters, products and web project data, works this way before it gets its own command. The lists by lane from earlier versions still work: `videodraft tools list --lane assets`, `asset_io`, `projects`, `project_data`, `production`, `library`, `account`. The VideoDraft Editor has its own tools: `videodraft skills show editor`.

## MCP connector

If VideoDraft MCP tools such as `generate_image` are there, call them directly. For an app without a command line, connect `https://app.videodraft.ai/api/mcp/connect`: a short list without web projects. The older address `https://app.videodraft.ai/api/mcp` keeps every tool, web projects included. Start with `get_tool_catalog`: without arguments it lists the groups, `task` finds the tool for a task, `group` lists one group and `tool` gives one tool with all its settings.

## Who pays: VideoDraft credits or the user's own key

Generation billing is selected in VideoDraft Settings → API Keys on the web, or
Settings → Creative tools in VideoDraft ADE (Media providers before 0.30). Where enabled,
**VideoDraft routing** chooses an equivalent provider internally without changing
the quoted customer credit price. A selected personal key is exclusive: never
switch to VideoDraft credits or another key after an unsupported-model or
provider error. Keep the canonical VideoDraft model ID in CLI/MCP calls. Poll
the original generation after a timeout instead of starting another paid job.
New provider connections can support only a subset of models and settings;
follow the server's availability response. ElevenLabs remains audio-only.
For Pika GPT Image 2.6, supply an explicit quality (`low`, `medium`, `high`,
`xhigh`, or `max`); `auto` is not supported by that connection. Nano Banana 2
Lite is 1K only. Never remove requested controls or substitute a different
model merely to make a personal connection accept the job.

Provider routing uses a maintained local price catalog, with exact setting compatibility and account rules. Platform requests prefer Google's direct image/video APIs and BytePlus for Seedance 2.0/2.5/2.6 before comparing public prices. Seedance 2.6 Flash runs on BytePlus alone. Other models retain their supported provider routing. Agents should keep using normal model IDs and `get_model_costs` / `--estimate` for customer credits. Do not choose a vendor from a marketing starting price or retry an accepted generation to chase a lower price. Unknown or expired comparable costs retain the existing route; a selected personal provider key stays exclusive and overrides platform-account preferences.

Temporary provider promotions are excluded from routing prices. With an Atlas personal key, H3 Max supports text or first/last-frame generation at 480P/768P only with `prompt_expansion_mode: "disabled"` and no seed. Balanced/quality expansion, reference generation and H3 Max Lip Sync require the existing Fal path. Atlas H3 Max is not selected automatically while its published price units remain inconsistent.

- An own ElevenLabs key: `videodraft elevenlabs set`, `status`, `enable`, `disable`, `remove` and `voices`.
