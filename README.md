# videodraft

The official [VideoDraft](https://videodraft.ai) CLI creates AI videos, images, audio and 3D assets from your terminal. Built for humans **and** coding agents: every command supports `--json`, exit codes are stable, async jobs are first-class.

```bash
npx videodraft login
npx videodraft generate image "a red fox in snow, cinematic" --download ./out/
npx videodraft create "30s launch video for our espresso machine" --ar 9:16
```

## Background removal

```sh
videodraft remove-background image portrait.png --download cutout.png
videodraft remove-background video clip.mp4 --estimate
videodraft remove-background video clip.mp4 --subject person --download cutout.webm
videodraft remove-background video product.mp4 --subject object --no-refine-edges --no-wait
```

Image removal uses Pixelcut and returns transparent PNG. Video removal uses VEED Fast and returns transparent WebM, preserving source resolution and timing. Video sources must be uploaded MP4/MOV files, up to 100 MB, five minutes and 120 fps; local files upload automatically. Use `--max-credits` to cap spending, `--session` to group results, and `--idempotency-key <uuid>` to safely retry the same request. VideoDraft credits and Fal BYOK are supported.

## Install

```bash
npm install -g videodraft     # global: adds the `videodraft` command to your PATH
videodraft --version          # → confirms it's installed

# …or run without installing — npx fetches and runs the latest each time:
npx videodraft <command>
```

Requires Node ≥ 20.18.1. (Publishing to npm doesn't put `videodraft` on your PATH — `npm i -g` or `npx` does. A Homebrew tap and a `curl | sh` installer are on the way.)

## Authenticate

```bash
videodraft login                    # opens your browser: media, Drive and your agents in one
videodraft login --code             # no browser here: an address and a code for your phone or laptop
videodraft login --token vd_mcp_…   # personal access token from https://app.videodraft.ai/mcp-keys
export VIDEODRAFT_API_KEY=vd_mcp_…  # headless / CI — no login command needed
```

Credentials are stored in `~/.config/videodraft/` in files that only you can read. `videodraft logout` revokes and clears them. Signed in before 0.58? Run `videodraft login` once more to add your agents. Your browser login keeps working until then.

## Asset generation first

Standalone images, clips, audio and 3D models are complete deliverables. They do not need a VideoDraft project unless you want to attach them to an existing project or turn them into a multi-scene production.

```bash
videodraft generate image "isometric workspace, warm light" --num 4 --download "./out/{job_id}_{index}.{ext}"
videodraft generate video "slow dolly over a misty lake" --model google-veo3.1 --duration 6 --estimate
videodraft generate video "A cyclist races through rain at night" --model minimax-h3-max --duration 8 --resolution 768p --prompt-expansion-mode balanced
videodraft generate video "Image 1 is the rider. Video 1 sets the camera move." --model minimax-h3-max --duration 8 --ar adaptive --ref rider.png --ref-video camera.mp4
videodraft generate video "Keep the product and match these camera moves" --model gemini-omni-1.2-flash --duration 8 --resolution 1080p --video-task generate --ref ./product.png --ref-video ./move-1.mp4 --ref-video ./move-2.mp4
videodraft edit video ./source.mp4 "Keep the subject and turn the scene into a rainy night" --model gemini-omni-1.2-flash --resolution 1080p
videodraft generate video "The scene continues as the camera follows her outside" --model gemini-omni-1.2-flash --source-video ./source.mp4 --extend --duration 8 --resolution 720p --download ./extended.mp4
videodraft generate video "Make the lighting warmer" --model gemini-omni-1.2-flash --previous-interaction-id INTERACTION_ID --resolution 4K --download ./edited-turn.mp4 # Google conversational edit; add --extend --duration 8 to lengthen
videodraft generate video "A lighthouse keeper climbs a spiral stair at dusk" --model kling-4.5-preview --duration 10 --draft # 480p draft
videodraft finalize-draft GENERATION_ID --download final.mp4 # render a Seedance or Kling 4.5 Preview draft at 1080p (Kling: within about an hour)
videodraft generate audio "A calm documentary narrator, mid-40s, low and warm, says: 'The river starts here.'" --download narration.mp3
videodraft generate audio "Two speakers: the host uses reference audio 1, the guest reference audio 2. Host: 'Welcome.' Guest: 'Glad to be here.'" --ref-audio ./host.wav --ref-audio ./guest.mp3 --download interview.wav --format wav
videodraft generate voiceover "Welcome to VideoDraft" --download welcome.mp3
videodraft generate voiceover "Welcome to VideoDraft" --mode turbo --download welcome.mp3 # Eleven v4 Turbo: faster and cheaper
videodraft generate music "minimal ambient, 60 BPM" --download bgm.mp3
videodraft generate music "a full band playing along with this groove" --ref-audio ./drums.wav --format wav --download band.wav # Lyria 4 follows your clip
videodraft generate music "make the last chorus bigger" --edit GENERATION_ID --download song-v2.mp3 # change a Lyria 4 song
videodraft generate sound-effect "cinematic whoosh, sub hit" --duration 3 --download sfx.mp3
videodraft generate dialogue --line "elevenlabs-kPzsL2i3teMYv0FxEYQ6:Ready?" --line "elevenlabs-s3TPKV1kjDlVtZbl4Ksh:Let's go." --download dialogue.mp3
videodraft generate voice-changer ./speech.wav --voice elevenlabs-kPzsL2i3teMYv0FxEYQ6 --duration 12 --download changed.mp3
videodraft generate dub ./clip.mp4 --to es --duration 30 --download dubbed.mp4
videodraft upscale image ./photo.png --scale 4x --download ./photo-4x.png
videodraft upscale video ./clip.mp4 --resolution 1080p --mode generative --download ./clip-1080p.mp4
videodraft interpolate ./clip.mp4 --fps 60 --download ./clip-60fps.mp4
videodraft avatar create ./founder.jpg --script "$(videodraft avatar script 'our launch' --json | jq -r .script)"
videodraft edit video ./clip.mp4 "Add falling snow" --model grok-imagine-video-edit --download ./clip-snow.mp4
videodraft edit motion ./character.png "Apply the reference dance" --motion-video ./dance.mp4 --download ./character-dance.mp4
videodraft generate video "Match this performance" --model kling-o3-video-ref-edit --ref-video ./performance.mp4 --ref ./wardrobe.png --download ./guided.mp4
videodraft kling-voices create ./speaker.wav --name "Narrator" --confirm-consent
videodraft kling-voices create ./speaker.wav --name "Narrator" --estimate
videodraft generate video "@Element1 says welcome" --model kling-3.0 --start-image ./scene.png --audio --element '{"video_url":"./speaker.mp4","voice_id":"VOICE_ID"}'
videodraft generate video "<<<voice_1>>> Welcome" --model kling-2.6-pro --start-image ./host.png --audio --voice-id VOICE_ID
```

`generate audio` automatically retries transient and lost responses with one
stable operation key. To recover after stopping or losing the CLI process, set
your own UUID up front and reuse it if needed:

```bash
videodraft generate audio "..." --idempotency-key "$(uuidgen)"
```

The server then returns the existing result or in-progress operation without
generating or charging twice.

Discover the full asset lane:

```bash
videodraft tools list
videodraft tools list --lane assets
videodraft tools list --lane asset_io
videodraft models image
videodraft models video
videodraft models video --category video_edit
videodraft models audio
```

Asset I/O is part of the asset workflow: `videodraft upload`, `videodraft download`, generation `--download`, and local refs like `--ref ./image.png` make files usable by agents and visible in local workspaces.

### 3D model generation and rigging

Meshy 7.5 (`--model meshy-7`, or `meshy-7.5`) is the default. Meshy and Tripo H3.1 support text, image, and multi-image inputs through Fal. Seed3D 3.0 (`--model seed3d-3.0`, or `seed3d`) starts from images only and costs less than Meshy, which suits props, products, vehicles and other hard-surface objects. Meshy's `geometry_resolution` option sets the geometry detail: `standard`, `2k` or `4k` in every mode. Text and image default to `2k`; multi-image defaults to `standard`. 2k and 4k cost the same, 20 credits more than standard. Meshy 7.5 also takes `texture_resolution` (`8k` adds 20 credits), `add_low_poly` (a separate low-poly model for 40 credits, refunded if Meshy cannot make it), `target_formats` (for example 3MF), `auto_size`, `decimation_mode` and extra preview renders.

Seed3D's `geometry_quality` is `low`, `medium`, `high`, `xhigh` (default) or `ultra`, with `texture_resolution` `4k` (default) or `8k`. `face_count` picks the number of triangles, from 10,000 with `low` to 3,500,000 with `ultra`, at no extra cost. It returns one GLB without a preview image. Extra views are free: give up to six `--ref` images, or name one, such as `--option back_image_url=./back.png`.

Saved 3D assets are independent of AI Studio sessions. Inspect the live catalog for each endpoint's exact options, view order, limits, default settings, output formats, and pricing:

```bash
videodraft models 3d --json
videodraft generate 3d "a weathered brass telescope" --model meshy-7 --estimate
videodraft generate 3d "a weathered brass telescope" --model meshy-7 --option geometry_resolution=4k --estimate
videodraft generate 3d --model meshy-7 --ref ./prop.png --option add_low_poly=true --option 'target_formats=["glb","3mf"]' --estimate
videodraft generate 3d --model meshy-7 --ref ./character.png --download
videodraft generate 3d --model seed3d-3.0 --ref ./radio.png --download
videodraft generate 3d --model seed3d-3.0 --ref ./character.png --option geometry_quality=high --option face_count=300000 --estimate
videodraft generate 3d --model tripo-h3.1 --input-mode multi_image --ref ./front.png --ref ./left.png --ref ./back.png --ref ./right.png --options @model-options.json --no-wait --json
videodraft wait JOB_ID --download ./media/3d --json
videodraft assets 3d list --status completed --json
videodraft assets 3d get ASSET_ID --download
videodraft rig 3d --asset ASSET_ID --estimate
videodraft rig 3d ./character.glb --download
```

The positional prompt is for text mode. Image modes do not accept a geometry prompt; Meshy has a separate `texture_prompt` option for texture guidance. `--input-mode` defaults to text without references, image with one reference, and multi-image with two or more. Meshy multi-image accepts 1-4 views; use explicit `--input-mode multi_image` for a single view. Tripo accepts 2-4 views in front, left, back, right order, and Seed3D 1-6 in front, left, back, right, top, bottom order. Rigging accepts a compatible textured humanoid GLB as a saved asset, public URL, or local file, with at most 380,000 triangles; a heavier one is refused before anything is charged. It does not promise a facial/dialogue rig. Local GLBs use the separate 3D upload lane.

`--options '{...}'` or `--options @file.json` passes exact provider fields. Repeat `--option key=value` to override individual fields; values preserve JSON objects, arrays, numbers, and booleans. Image options such as `texture_image_url` also take a local file. Read the live schemas instead of assuming the models share option names. `--estimate` uses the same server pricing calculation as submission and does not upload local inputs. Charges are whole VideoDraft credits at 100 credits per dollar. Fal BYOK uses your connected Fal account and zero VideoDraft credits.

3D `--download` saves **all returned model files, textures, materials, animations, and previews**, plus `manifest.json`, under `media/3d/<asset_id>/`. A custom directory receives a per-asset subdirectory; `{job_id}` or `{asset_id}` can specify the directory layout. A single `.glb` filename or image/video `{index}.{ext}` template is rejected because it would discard the rest of the package. Existing downloads are preserved by adding a directory suffix. GLB/FBX/ZIP bytes are retained; glTF/OBJ/MTL dependency links are adjusted to their downloaded filenames. Provider-supplied dependency aliases restore texture paths required by original FBX files. Inspect `package_warnings` and the manifest's `complete` field before treating packages as self-contained. A failed download leaves no completed manifest.

Each submission includes a UUID `request_id`. Retry interrupted submissions with the **same arguments and `--request-id UUID`**. A local request journal in the CLI config directory reuses the originally uploaded references. Reusing a UUID with changed inputs fails. The journal contains the submitted prompt/options and public asset URLs and is stored with owner-only permissions. If a wait times out, use `status` or `wait` with the existing job ID; do not submit a new request.

Machine output preserves `artifacts` and adds `output_files`, `downloaded_files`, `manifest_path`, and `package_warnings`. Only rendered previews appear in `output_media`; meshes and texture maps never masquerade as playable images or videos. Use external 3D software to view/edit the meshes. This release does not add an AI Studio 3D viewer.

## Cloud render (Blender on a cloud GPU)

Render your own Blender scene on a cloud GPU (an RTX PRO 6000). Every job gets its own machine, so several renders run at the same time; a machine starts on demand and switches itself off 1 minute after its last job. Waiting for a GPU is never billed; once Google hands a machine over, it bills per second while it is on, at the rate `videodraft render prices` shows. `render status` shows a job's cost so far, an estimate, and where the billed time went.

```bash
videodraft render prices
videodraft render blender scene.blend --frames 1-240                  # hash, upload once, render, download media/renders/<job_id>.mp4
videodraft render blender scene.blend --frames 1-240 --name "S4 final" --no-wait --json
videodraft render wait "S4 final" --out ./renders/                   # a job id works too
videodraft render status "S4 final"
videodraft render list                                                # names, status, cost, and what each machine is doing
videodraft render machine                                             # each machine's phase and what you pay now
videodraft render stop                                                # switch every machine off when you are done
```

Pack the scene first (Blender: File > External Data > Pack Resources): the machine has no internet and sees only the `.blend`, and scripts inside it never run. The CLI uploads each scene once, in resumable 64 MiB chunks that survive a dropped connection, and polls every 10 seconds with no time limit. When credits run out mid-render, the job pauses with its finished segments kept and the command exits with code 4; after a top-up, `videodraft render resume JOB_ID` carries on.

## The project pipeline

Use projects when the user asks for a story, storyboard, editable web project, timeline, production flow, or exported MP4.

```bash
videodraft credits                              # know your budget
videodraft create "<idea>" --ar 9:16            # idea → script → visual assets → storyboard
videodraft shots <project> --grid --estimate    # preview the cost…
videodraft shots <project> --grid               # …then batch-generate every shot image
videodraft produce <project>                    # voiceovers + captions + production timeline
videodraft produce <project> --voice-mode turbo  # ElevenLabs narration on Eleven v4 Turbo (faster, cheaper)
videodraft produce <project> --mode full_video   # one Seedance video per scene
videodraft export <project> --download final.mp4
```

Seedance 2.0, 2.5, 2.6 and 2.6 Flash have one price per quality and resolution. The project
pipeline defaults to Seedance 2.0 Mini.

## Commands

`videodraft tools groups` prints these groups, `videodraft tools group <name>` what is in one, and `videodraft tools show <command>` one command with its settings, price and examples. `videodraft find "<task>"` gives the command for a task, for example `videodraft find "edit a video with HappyWan"`. `videodraft capabilities` says what works here: your CLI version, your account, and the apps on this computer. `videodraft <command> --help` lists every option.

<!-- groups: all -->

- **Generate**: Make or edit images, video, audio, avatars and 3D with AI.<br>`generate image` `remove-background image` `upscale image` `describe` `generate video` `edit video` `edit motion` `upscale video` `interpolate` `remove-background video` `finalize-draft` `generate voiceover` `generate dialogue` `generate audio` `generate music` `generate sound-effect` `generate voice-changer` `generate dub` `avatar script` `avatar create` `avatar render` `avatar fabric` `avatar h3-lipsync` `avatar lipsync` `generate 3d` `rig 3d` `models voices` `kling-voices list` `kling-voices create` `kling-voices delete` `upload` `download` `wait` `status`
- **Cloud GPUs**: Render your own Blender scenes, or work on a GPU machine.<br>`render blender` `render batch` `render wait` `render status` `render list` `render cancel` `render resume` `render session start` `render session list` `render session status` `render session pause` `render session resume` `render session release` `render session delete` `render session scene` `render session run` `render session logs` `render session push` `render session pull` `render session sync` `render session snapshot` `render session snapshots` `render session snapshot-delete` `render session blender` `render prices` `render machine` `render stop`
- **Agents**: Give work to coding agents, here or in the cloud, and read results.<br>`agent list` `agent projects` `agent project show` `agent project create` `agent start` `agent send` `agent answer` `agent read` `agent search` `agent queue` `agent show` `agent wait` `agent result` `agent changes` `agent files` `agent stop` `agent archive` `agent delete` `agent computers` `agent computer` `agent models` `agent login` `agent logout` `agent about`
- **Drive**: Your private folders: push, pull, find, move, trash.<br>`drive ls` `drive find` `drive versions` `drive share` `drive push` `drive pull` `drive url` `drive mkdir` `drive mv` `drive rename` `drive rm` `drive restore` `storage`
- **Library**: Earlier work to reuse, characters, products, free stock.<br>`generations` `generation` `media list` `sessions list` `sessions current` `sessions name` `sessions create` `sessions reset` `models styles` `avatar list` `avatar get` `assets 3d list` `assets 3d get` `stock search` `stock import`
- **Models**: What each model can do, its settings and its price.<br>`models image` `models video` `models` `models audio` `models 3d` `costs` `generate 3d` `rig 3d`
- **Account**: Sign in, teams, credits, settings and help.<br>`whoami` `workspaces` `credits` `login` `logout` `elevenlabs status` `elevenlabs set` `elevenlabs enable` `elevenlabs disable` `elevenlabs remove` `elevenlabs voices` `find` `tools groups` `tools group` `tools show` `tools list` `tools schema` `call` `capabilities` `doctor` `skills list` `skills show` `skills install` `skills path` `config get` `config set` `config path` `completion` `version` `docs`
- **Web projects**: Projects in the web editor: storyboard, timeline, export.<br>`projects list` `projects get` `projects open` `projects favorite` `projects delete` `checkpoint list` `checkpoint create` `checkpoint restore` `create` `shots` `video-prompts` `attach` `generate music` `produce` `finalize` `export` `export-status`

<!-- /groups -->

`gpu` is a second name for `render`, and `teams` for `workspaces`.

`call` reaches **every** VideoDraft API tool (the full MCP catalog), including ones without a curated command — new platform features work in the CLI the day they ship.

Kling voice creation has a small charge on the platform Fal account and is free
with Fal BYOK. `--estimate` checks the active account without creating
a voice. Samples must be MP3, WAV, MP4, or MOV, 5-30 seconds, and no larger
than 50 MB. Voice IDs are opaque strings scoped to the Fal account that created
them; keep a `voice_id` inside its image-backed or video-backed element so the binding is preserved.

## For agents and scripts

- `--json` on any command prints a single JSON document on stdout.
- Exit codes: `0` ok · `1` error · `2` usage · `3` auth required · `4` insufficient credits. `videodraft agent` also has `5`: you have to do something (answer, approve, sign in, add credits).
- Async generations wait by default; `--no-wait` returns `{job_id}` immediately, `videodraft wait <job...>` resumes, `--wait-timeout 30m --wait-interval 5s` tune polling. A wait ends after 10 minutes by default (20 for an 8K image, 45 for a Kling 4.5 Preview clip) and the job keeps running. `videodraft wait` uses 10 minutes for every job, so pass `--wait-timeout 45m` for a 1080p Kling 4.5 Preview clip.
- A wait keeps going through failed status checks for up to 5 minutes. Once a job has started, every error names its ID and the command that picks it up again (`details.job_id` and `details.resume_command` under `--json`). Scripts also get both on stderr as soon as the job starts.
- If the reply to a paid command is lost, the job may have started and may be charged, so the CLI never starts it twice by itself. The error names the command that shows it, such as `videodraft generations --type video`: look there before you run the command again.
- **Many jobs at once?** Submit them all with `--no-wait`, then `videodraft wait <id1> <id2> ...` — one process polls every job with ONE batched request per tick (don't spawn N parallel `wait` processes). Polling backs off adaptively (3s → 15s with jitter) on long jobs unless you pin `--wait-interval`.
- `--download` templates: `{job_id}`, `{index}`, `{ext}`, `{name}`. Downloads are echoed as `downloaded_files[]` in `--json` output.
- Local file → public URL anywhere a URL is expected (`--ref photo.jpg`), or explicitly via `videodraft upload`.
- `NO_COLOR` and `--no-color` are respected; output is uncolored when piped.

Install the VideoDraft skill so your agent knows the workflow:

```bash
npx videodraft skills install                  # zero-install: npx fetches the CLI and installs the skill
videodraft skills install                      # if the CLI is on PATH — auto-detects your installed agents
videodraft skills install --agent claude,codex # target specific agents (repeatable/comma; --all for every agent)
videodraft skills install --project            # into ./.claude/skills for just this repo (else global)
videodraft skills show                         # print the installed skill

# Or install straight from the repo — no CLI on PATH needed first:
npx -y skills add videodraft-ai/cli -g         # vercel-labs skills tool; npx -y skips npx's install prompt; -g = user scope
gh skill install videodraft-ai/cli videodraft --scope user   # GitHub CLI; name the skill + user scope (else it lists / installs project-scoped)
# Claude Code:  /plugin marketplace add videodraft-ai/cli   then  /plugin install videodraft@videodraft
# Codex:        codex plugin marketplace add videodraft-ai/cli   then  codex plugin add videodraft@videodraft
```

The skill is short: it says which guide to read for which task. The guides come from the CLI itself, so they always fit its version, and an agent reads only what a task needs:

```bash
videodraft skills list                         # the guides
videodraft skills show start                   # which one to read
videodraft skills show generate                # one group
videodraft skills show generate happy-wan      # one model, page or topic in it
```

## Environment variables

| Variable                                  | Purpose                                             |
| ----------------------------------------- | --------------------------------------------------- |
| `VIDEODRAFT_API_KEY`                      | Bearer token (`vd_mcp_…`) — skips the login flow    |
| `VIDEODRAFT_BASE_URL`                     | Target server (default `https://app.videodraft.ai`) |
| `VIDEODRAFT_CONFIG_DIR`                   | Config location (default `~/.config/videodraft`)    |
| `VIDEODRAFT_TELEMETRY=0`                  | Disable telemetry                                   |
| `DO_NOT_TRACK=1`                          | Disable telemetry (and the update check)            |
| `VIDEODRAFT_NO_UPDATE_CHECK=1`            | Disable the update notice                           |
| `HTTPS_PROXY` / `HTTP_PROXY` / `NO_PROXY` | Proxy support                                       |

## Telemetry

The CLI sends anonymous usage events (command name, CLI version, OS, duration, success/error class — **never prompts, file contents, or arguments**) to help us improve it. Opt out any time:

```bash
videodraft config set telemetry false   # or VIDEODRAFT_TELEMETRY=0 / DO_NOT_TRACK=1
```

## Embedding (`videodraft/client`)

The CLI's core is exported for programmatic use (Node ≥ 20 and Bun):

```ts
import { VideoDraftClient, resolveAuth } from "videodraft/client";

const { tokenProvider, baseUrl } = resolveAuth({}); // flag/env/config-store resolution
const client = new VideoDraftClient({ tokenProvider, baseUrl });
const me = await client.callTool("whoami");
```

## License

MIT © VideoDraft

Nano Banana 3 (`nano-banana-3`) is the default image model. It takes up to 14 references and one `--video-ref`, `--resolution 1K|2K|4K|8K`, the usual aspect ratios plus `4:1`, `1:4`, `8:1` and `1:8`, `--background auto|opaque|transparent` and `--thinking-level minimal|medium|high`. For 8K the CLI waits up to 20 minutes. Nano Banana 2.1 (`nano-banana-2.1`) stays available by name.

```bash
videodraft generate image "A cartoon cactus sticker" --background transparent --download ./out/cactus.png
```

GPT Image 2.6 Flare (`gpt-image-2.6-flare`) and Sunburst (`gpt-image-2.6-sunburst`) replace GPT Image 2.5 and stay Tier 1: Flare for fast everyday generation and editing, readable text and precise composition, Sunburst when extra precision or detail matters. Both take up to 16 references, 1-4 outputs, 1K/2K/4K, 10 aspect ratios and quality auto/low/medium/high/xhigh/max (auto is priced at max; low and medium are only modestly cheaper than high). PNG output, no seed. A Pika key needs an explicit quality. Older scripts that pass a 2.5 id run on the matching 2.6 model. MCP uses `reference_images`, `num_images`, `resolution`, `aspect_ratio` and `quality`; the CLI uses `--ref`, `--num`, `--resolution`, `--ar` and `--quality`.

GPT Image 2.6 also makes looping animated GIFs: add `--gif` (MCP `output_format: "gif"`), with `--frames 2-16` (`frame_count`, default 8) and `--frame-ms 20-2000` (`frame_duration_ms`, default 120). Frame size follows `--ar`, and `--resolution` does not apply. 2-8 frames cost the same; check with `--estimate`. Downloads keep the `.gif` extension. A Pika key cannot make GIFs.

```bash
videodraft generate image "A neon OPEN sign flickering on, seamless loop" --model gpt-image-2.6-flare --gif --frames 12 --ar 21:9 --quality high --download ./out/
```

Muse Image 2 (`muse-image-2`, by Meta) is Tier 1 and never the default. Every image costs 1 credit at any size, edits included. It generates from a prompt, or edits up to 10 `--ref` images cited as @Image1, @Image2 in the order you pass them. Name each image once, because Meta counts every mention toward the ten. It takes `--ar auto` or any ratio from 1:4 to 4:1, `--resolution 1K|1.5K|2K` (default 1.5K) or an exact `--image-width` and `--image-height`, `--format jpeg|png|webp` (default jpeg) and `--num 1-10`. No seed, quality, transparent background or mask. It runs on VideoDraft credits or your own Fal key.

```bash
videodraft generate image "Put the jacket from @Image2 on the man in @Image1" --model muse-image-2 --ref man.png --ref jacket.png --resolution 2K --format png --download ./out/
```

Ideogram 4.6 (`ideogram-v4.6`, Tier 2) supports 1 to 8 images, a seed, and very_low, low, medium (default) or high quality. Very low supports up to 2K. Other qualities support 4K. Text generation supports `--prompt-expansion true|false`. Add `--source-image` followed by up to four `--ref` images for editing. A source-sized mask (`--mask`, black edits and white preserves) allows three additional references. High precision and masked edits require Auto size. Generation and unmasked regular edits accept `--image-width` and `--image-height` in multiples of 32 from 256 to 4096, within 6:1. Legacy v4.5 generation sizes and its longer, up-to-4MP regular edit sizes still deliver the requested dimensions. Generation and regular editing accept `--background transparent|opaque`. With `--edit-precision high`, use `--context-window auto` with a mask or set `--context-window-box xmin,ymin,xmax,ymax` in source pixels. Pricing depends on quality, operation and output area. An Auto edit quote can include a range until source dimensions are known. Saved v4.0 and v4.5 model IDs select v4.6 for new submissions.

FLUX 3 image (`flux-3-image`, separate from `flux-3-max` video) is Tier 2. It generates and edits with up to 10 references, 1-4 outputs, 1K/2K/4K (default 1K), prompt expansion (default on) and 14 aspect ratios plus auto. Each image is priced by output size (resolution and ratio); auto is quoted at the tier's highest price. Without an aspect ratio, a new image is 16:9 and an edit follows its first reference. No seed. MCP uses `reference_images`, `num_images`, `resolution`, `aspect_ratio` and `enable_prompt_expansion`; the CLI uses `--ref`, `--num`, `--resolution`, `--ar` and `--prompt-expansion`.

### Gemini Omni 1.2 Flash

`gemini-omni-1.2-flash` replaces 1.1 in every picker and catalog. Old model IDs upgrade on new submissions. Generate 3-15s at 360p/720p/1080p/4K with audio; first-and-last-frame interpolation and extension remain 3-10s. Edit sources are 3-15s, with at most two image references on Google and no creative video references. Generation keeps ten total images and three reference videos, each <=15s. Google supports seed; Fal's five generation/edit/extend endpoints support generation, basic editing and uploaded-source extension, with no seed or interaction-ID continuation. Unsupported personal providers hide Omni. Rates are 2/6/9/18 credits per second; Fal BYOK costs zero VideoDraft credits. MCP: `generate_video` / `edit_video`; CLI: `generate video --model gemini-omni-1.2-flash --duration 15` / `edit video --model gemini-omni-1.2-flash`. [Model capabilities and provider guidance](skills/videodraft/references/models.md).

### Seedance 2.6 video

`seedance-2.6` is the newest Seedance and the Tier 1 pick, after Gemini Omni 1.2 Flash, for one take of 16-30 seconds or a large set of references. It makes 4-30 whole seconds (default 5), or `--auto-duration`, at 720p (default), 1080p or 4K for 26/64/103 credits per second. Sound is on unless you pass `--no-audio`, at the same price. It runs on VideoDraft credits or your own Fal or Pika key.

- **Text**: the prompt, with `--ar 16:9` (default), `9:16`, `4:3`, `3:4`, `1:1` or `21:9`.
- **Frames**: `--start-image` with an optional `--end-image`. The clip follows the start image's shape, so there is no `--ar`.
- **References**: up to 30 `--ref` images, 10 `--ref-video` clips and 10 `--ref-audio` clips, 50 in total, cited as @Image1, @Video1 and @Audio1 in the order you pass them. Audio clips work alone. Each video or audio clip is 2-30 seconds, 30 seconds combined per type.

Reference videos are billed by their length along with the output, so add `--ref-video-seconds` to `--estimate`. It takes `--seed`, but no 480p, `--draft` or `--quality`. For a 480p clip use Seedance 2.6 Flash, and for a draft `--model seedance-2.5`.

```bash
videodraft generate video "One unbroken shot: a chef plates a dessert, then carries it through a crowded dining room" --model seedance-2.6 --duration 20 --resolution 1080p --estimate
videodraft generate video '@Image1 stops at a stall in @Video1 and says, in the voice of @Audio1, "Two, please."' --model seedance-2.6 --ref woman.png --ref-video market.mp4 --ref-audio voice.mp3 --ref-video-seconds 6 --duration 10 --estimate
```

### Seedance 2.6 Flash video

`seedance-2.6-flash` is the low-cost Seedance 2.6: the same modes, lengths, sound, `--auto-duration` and `--seed`, at 480p, 720p (default) or 1080p for 6/11/21 credits per second. Until January 14, 2027, 16:00 UTC it is 20% off, at 5/9/17. It takes up to 10 `--ref` images, 5 `--ref-video` clips and 5 `--ref-audio` clips, 20 in total, and has no 4K, `--draft` or `--quality`. A job the provider fails is refunded. It also runs on your own Fal, Pika, Atlas Cloud or Higgsfield key, at 720p and 1080p.

```bash
videodraft generate video "A paper lantern drifts over a night market, crowd murmur below" --model seedance-2.6-flash --duration 12 --resolution 480p --estimate
```

### Kling 4.5 Preview video

`kling-4.5-preview` is Kling's newest model and the Tier 1 Kling for a prompt, a start frame with an optional end frame, or up to 9 reference images. It makes one take of 3-45 whole seconds (default 5) with audio always on. Text to video takes `--ar 16:9` (default), `9:16`, `1:1`, `4:3`, `3:4` or `21:9`. Image to video takes `--start-image` with an optional `--end-image`; an end image alone is refused. The clip follows the shape of the start frame, so there is no `--ar`, and the prompt is optional. It can name the frames as `@image_1` (start) and `@image_2` (end). Reference to video takes 1-9 `--ref` images and a prompt that cites them as `@Image1`, `@Image2` in order, with `--ar` as in text to video; frames and `--ref` images can't be combined. `--resolution` is `1080p` (default) or `480p`. It has no `--ref-video`, `--ref-audio`, elements, voices, `--segment`, seed, negative prompt, `--quality` or `--no-audio`. Use Kling 3.0 or O3 for elements, voices, multi-prompt shots, silent clips or 4K. It runs on VideoDraft credits or your own Fal, Atlas Cloud, Pika or Higgsfield key. `--ref` images need VideoDraft credits or a Fal key.

```bash
videodraft generate video "@Image1 unboxes the headphones from @Image2 at a sunlit desk" --model kling-4.5-preview --ref woman.jpg --ref headphones.jpg --ar 9:16 --duration 8
```

Every 480p clip is a draft (`--draft` means the same as `--resolution 480p`). Kling keeps it for about an hour, and until then you can render it at 1080p with the same length, motion and composition:

```bash
videodraft generate video "A lighthouse keeper climbs a spiral stair at dusk" --model kling-4.5-preview --duration 10 --draft
videodraft generations --drafts
videodraft finalize-draft GENERATION_ID --estimate
videodraft finalize-draft GENERATION_ID --download final.mp4
```

When a draft finishes, the CLI prints the exact deadline in your local time with the command to run. `--json` has it as `draft.expiresAt`. After the deadline, make a new 1080p clip.

The final is a new paid job at the 1080p rate, so a draft plus its final costs more than going straight to 1080p. A draft has one final: running the command again returns it and charges nothing. `finalize-draft` finishes Seedance 2.5 drafts too, and `--resolution 4k` is only for those.

A 1080p clip can take up to about 40 minutes. `generate video` and `finalize-draft` wait up to 45 minutes for this model; after `--no-wait`, use `videodraft wait JOB_ID --wait-timeout 45m`. MCP uses `generate_video`, then `finalize_kling_draft`. See the [model guide](skills/videodraft/references/models.md).

### Kling 4.0 video

`kling-4.0` is the previous Kling. Kling 4.5 Preview took its Tier 1 place, so it is Tier 2: use it by name, for multi-prompt shots past 15 seconds, or for elements beside reference videos. It runs on Atlas Cloud first, with Fal, Higgsfield and Pika as backups. Three modes, like Kling O3: text to video; image to video from a start image (`start_image_url`) with an optional end image (`end_image_url`), where framing follows the image; and reference to video, chosen when references are given, with an optional start image, up to 10 images including it (`reference_images`, cited as @Image1), up to 5 reference videos (`reference_videos`, cited as @Video1, 3-30s each) and up to 7 `elements` (cited as @Element1; up to 3 with `voice_id`, up to 3 video-backed). Reference and element videos share 5 clips and 30 seconds, and 15 inputs is the total. Duration is 3-30 whole seconds (default 5), or 1-6 `multi_prompt` shots of 1-30s each and 3-30s in total. 720p/1080p, audio always on, aspect ratio 16:9/9:16/1:1/21:9 plus auto with references (none in image to video). Reference mode has no end frame. No seed, negative prompt or quality tier. Reference and element videos are billed by length plus the output, at least twice the output; quote with `videodraft costs kling-4.0 --type video --duration 10 --ref-video-seconds 6` or `--estimate`. CLI: `--model kling-4.0` with `--start-image`, `--end-image`, `--ref`, `--ref-video`, `--element`, `--segment`, `--resolution`. `kling-4.0-video-edit` edits a whole 3-30s source with `videodraft edit video <source> "<prompt citing @Video1>" --model kling-4.0-video-edit`, up to 10 `--ref` images and 7 image-only `--element` entries, and an optional output `--duration` (3-30; default the source length). It bills the source plus the output, at least twice the output; quote with `videodraft costs kling-4.0-video-edit --type video --ref-video-seconds <source seconds>`. See the [model guide](skills/videodraft/references/models.md).

`kling-4.0-flash` is the faster, cheaper tier of Kling 4.0. It runs on Fal and Higgsfield (personal Fal and Higgsfield keys work; personal Atlas Cloud and Pika keys can't run it) and is Tier 2, so use it by name. It has the same three modes and inputs as Kling 4.0, at 720p only and 3-20 whole seconds (default 5), with audio always on: one prompt (no `multi_prompt` shots), image to video from a start image alone (no end image), and elements without `voice_id`. Reference mode takes an optional start image, up to 10 images including it, up to 5 reference videos of 3-20s each and up to 7 `elements` (up to 3 video-backed, 3-8s each). Reference and element videos share 5 clips and 20 seconds, and 15 inputs is the total. It costs less per second than Kling 4.0 and bills reference and element videos the same way; quote with `videodraft costs kling-4.0-flash --type video --duration 10 --ref-video-seconds 6` or `--estimate`. CLI: `--model kling-4.0-flash` with `--start-image`, `--ref`, `--ref-video`, `--element` and `--duration`; it refuses `--segment`, `--end-image`, element voices and any resolution but 720p. `kling-4.0-flash-video-edit` edits a whole 3-20s source at 720p with the same inputs as Kling 4.0 Video Edit: `videodraft edit video <source> "<prompt citing @Video1>" --model kling-4.0-flash-video-edit`, up to 10 `--ref` images and 7 image-only `--element` entries, and an optional output `--duration` (3-20; default the source length). It bills the source plus the output, at least twice the output; quote with `videodraft costs kling-4.0-flash-video-edit --type video --ref-video-seconds <source seconds>`.

### Muse Video 2 video

`muse-video-2` (Meta) is Tier 1 and never the default. It makes 4-30 whole seconds (default 5) at 720p with sound always on. It runs on Fal with VideoDraft credits or your own Fal key; Pika, Atlas Cloud and Higgsfield keys can't run it. The flags pick one of five modes, and every mode needs a prompt:

- **Text**: the prompt alone. Put each spoken line in quotes and name the speaker.
- **Start image**: one `--start-image`. There is no end frame, so pass a closing image as `--ref` and write "End on @Image1".
- **References**: up to 20 `--ref` images, 5 `--ref-video` clips and 5 `--ref-audio` clips, cited as @Image1, @Video1 and @Audio1 in the order you pass them.
- **Edit**: `--source-video` with `--video-task edit`. The source is @Video1, and up to 4 `--ref-video` clips start at @Video2. An edit keeps the source's length and shape unless you pass `--duration` or `--ar`.
- **Extend**: `--source-video` with `--extend`. It continues from the last 30 seconds of the source and returns only the new clip. It takes `--ref` and `--ref-audio`, but no `--ref-video`.

`--ar` is `auto` (default), 21:9, 16:9, 4:3, 1:1, 3:4 or 9:16. Auto follows the start image or the input video, and is 16:9 without one. Each input video is 4 seconds or longer, and all of them together are at most 30 seconds (an extension takes a longer source). There is no seed, negative prompt, `--quality`, `--no-audio` or `--auto-duration`.

```bash
videodraft generate video "A baker pulls bread from a stone oven at dawn. She says, \"First batch of the day.\"" --model muse-video-2 --duration 8 --ar 16:9
videodraft generate video "Maya from @Image1 walks through the market, filmed with the camera move of @Video1" --model muse-video-2 --ref maya.png --ref-video move.mp4 --duration 10
videodraft generate video "Turn the street in @Video1 into a snowy night" --model muse-video-2 --source-video street.mp4 --video-task edit
videodraft generate video "Continue from the previous video: she turns the corner and reaches the river" --model muse-video-2 --source-video street.mp4 --extend --duration 8
```

It costs 8 credits per second of output, and the same per second of input video, up to 30 seconds (half until 2027-01-01 00:00 UTC; quotes show the current price). Images and audio are free. Quote an edit with `--estimate --source-seconds 12` (add `--ref-video-seconds` for reference clips), or use `videodraft costs muse-video-2 --type video --duration 10 --ref-video-seconds 12`.

### FLUX 3.1 video

`flux-3.1` (Black Forest Labs) replaces FLUX 3 Max in discovery. It is Tier 1 immediately before MiniMax H3 Max; Gemini Omni remains the default. It runs on Fal with VideoDraft credits or your own Fal key; Pika, Atlas Cloud and Higgsfield keys can't run it. Three modes: text to video; image to video from one start image (`start_image_url`, `--start-image`); and reference to video with 1-8 references in total across images, videos and audio (`reference_images`, `reference_videos`, `reference_audio`; `--ref`, `--ref-video`, `--ref-audio`), cited in the prompt as image 1, video 1, audio 1. A start image and references can't be combined. 5-20 whole seconds (default 5) or auto duration (20 seconds held, unused seconds refunded), 720p/1080p/1440p/2160p (`4k` works), aspect ratio auto (default), 21:9, 2:1, 16:9, 4:3, 1:1, 3:4, 9:16 or 9:21, and audio always on. `quality` is `quality` (default) or `fast`, the cheaper, quicker endpoint; the model id `flux-3.1-fast` is the same as `--quality fast`. No end frame, keyframes, seed or negative prompt. Quote with `videodraft costs flux-3.1 --type video --duration 8 --resolution 1080p --quality fast` (add `--ref-images 1` for the reference rate) or `--estimate`.

### PixVerse V7 video

`pixverse-v7` is Tier 2: use it by name, or when a clip must be one take longer than 45 seconds. It makes 3-60 whole seconds (default 5) at 480p, 720p (default), 1080p or 2K, with optional native audio at no extra cost. It runs on Fal with VideoDraft credits or your own Fal key; Pika, Atlas Cloud and Higgsfield keys can't run it. Three modes: text to video with `--ar 16:9` (default), `9:16`, `1:1`, `4:3`, `3:4`, `3:2`, `2:3` or `21:9`; image to video from one `--start-image`, where the clip follows the image's shape and the prompt is optional; and reference to video with up to 30 `--ref` images, 5 `--ref-video` clips and 5 `--ref-audio` clips, with at least one image or video, cited in the prompt as @Image1, @Video1 and @Audio1. Each reference clip is 3-30 seconds and 30 seconds combined per type. A start image and references can't be combined. It takes `--seed` and `--no-audio`, and has no end frame, edit, extend, negative prompt or `--quality`. Reference video seconds are billed like output seconds; images and audio are free. Quote with `videodraft costs pixverse-v7 --type video --duration 60 --resolution 720p` (add `--ref-video-seconds` for reference clips) or `--estimate`.

```bash
videodraft generate video "One unbroken shot through a night market, up a stairwell and onto a rooftop at dawn" --model pixverse-v7 --duration 60 --ar 21:9
videodraft generate video "@Image1 walks through the market, matching the camera move of @Video1" --model pixverse-v7 --ref woman.png --ref-video move.mp4 --duration 12 --resolution 1080p
```

### FLUX 3 Max video

`flux-3-max` is Tier 2 since FLUX 3.1 replaced it in discovery; it still runs by name and is the only model with timed keyframes. It accepts a prompt, first/last frames, or up to 10 timed keyframes, at 720p/1080p for 5-20 whole seconds (default 5). Audio is optional. MCP uses `reasoning_level: "low" | "high"` (high default) and `seed`; CLI uses `--reasoning-level`, `--seed`, `--duration`, `--start-image`, `--end-image`, and repeatable `--keyframe image.png@2.5`. No Draft/quality option or auto duration. Get current pricing with `videodraft costs flux-3-max --type video --duration 5 --resolution 720p` or `--estimate`. See the [model guide](skills/videodraft/references/models.md).

### Lyria 4 music

`generate music` runs on Lyria 4 unless you pass `--model`. It makes songs of about 45 seconds to 5 minutes, with vocals or instrumental, at one flat price per song. Ask for the lyrics, language and length in the prompt. `--length 90` and `--instrumental` also work: they are added to the prompt of a new song, so the length is approximate.

```bash
videodraft generate music "a two-minute synthpop song about night trains, female vocals" --download song.mp3
videodraft generate music "a full band playing along with this groove" --ref-audio ./drums.wav --format wav --download band.wav
videodraft generate music "make the last chorus bigger" --edit GENERATION_ID --download song-v2.mp3
```

- `--ref-audio` takes one instrumental MP3 or WAV clip of 3-307 seconds, up to 70 MB, with no singing or speech. With `--plan` or `--section` it is an ElevenLabs style reference instead.
- `--format` is `mp3` (default) or `wav`.
- `--edit` changes a finished Lyria 4 song. Describe one change. The result is a new song at the same price, and the original stays. A song can be edited for 54 days.
- `--ref` images run on Lyria 3.5, because Lyria 4 takes none. So does music on your own Fal key, because Fal has no Lyria 4.
- A song can take a few minutes. If the reply is lost, the track may still finish, and the error says how to find it. To repeat a request without paying twice, use the same inputs and the `--idempotency-key` it names.

For a track under 45 seconds or an exact length, use `--model elevenlabs-music-v2.5 --length 30`.
