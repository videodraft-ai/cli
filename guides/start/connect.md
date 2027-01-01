# Connect: CLI, MCP, keys and who pays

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
