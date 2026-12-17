---
name: videodraft
description: Create and edit AI videos, images, 3D meshes, Seed Audio, voiceovers, music, sound effects, dialogue, dubbing, storyboards, avatar videos, media upscales, and product/ad videos with VideoDraft. Use whenever the user mentions VideoDraft; asks to generate a video, image, 3D asset, audio asset, ad, explainer, storyboard, avatar, upscale, or batch/CI workflow; wants to download a video from YouTube, Instagram, TikTok, X or another site; or wants to assemble, cut, caption, mix, lay out, inspect, or export a native VideoDraft Editor timeline. Covers cloud `videodraft` CLI/MCP, local `videodraft_editor` MCP, and creative-app routing. Honor the chosen app and existing project; otherwise prefer the native editor when available. Hosted production/export is an explicit choice or fallback when no local editing route is selected or available.
---

# VideoDraft

VideoDraft is an AI video creation platform where asset generation is the priority lane:

- **Asset generation**: standalone images, video clips, Seed Audio, voiceovers, music, sound effects, dialogue, voice-changed audio, dubbed media, upscales, and image descriptions. This is the fastest and most important lane. Treat these as complete deliverables when the user asks for assets.
- **Asset I/O**: upload local files, download outputs, auto-upload local references, and save generated media where the user can see it.
- **3D assets**: standalone Meshy 7.5 (the default), Tripo H3.1 and Seed3D 3.0 (cheaper for objects, from images) meshes, multi-view generation, complete artifact downloads, and Meshy humanoid rigging through MCP/CLI. Read [references/3d.md](references/3d.md), or `videodraft skills show 3d`. These assets have their own saved library and do not require an AI Studio session or web viewer.
- **Cloud render**: render the user's own Blender scenes on a cloud GPU with `videodraft render blender`. See [Cloud render](#cloud-render-blender-on-a-cloud-gpu) below and [references/cloud-render.md](references/cloud-render.md), or `videodraft skills show render`.
- **Cloud sessions**: a cloud GPU machine to build scenes and run Blender scripts on, one per project, with `videodraft render session`. Read [references/cloud-sessions.md](references/cloud-sessions.md), or `videodraft skills show sessions`.
- **Drive**: the user's private folders for their own files (projects, footage, scenes), shared by the web, the Mac app and agents, with `videodraft drive push/pull/ls/find/mv/rm` and `videodraft storage`. Pushes never silently overwrite a file someone changed. Read [references/drive.md](references/drive.md), or `videodraft skills show drive`.
- **Native editing**: local `.vdproject` timelines, cuts, layouts, captions, effects, audio, and exports through the headless VideoDraft Editor. Inside VideoDraft ADE, this is the default production and export lane when `videodraft_editor` is available and no chosen app or existing external project takes precedence.
- **Hosted project production**: idea → script → storyboard → hosted production timeline → exported MP4. Use the early stages for scripts, storyboards, and generated assets when useful. Treat hosted production and export as a fallback when the native editor is unavailable and no external app is selected, or as an explicit destination when the user asks for an editable web project or hosted workflow.

## How to connect

Generation billing is selected in VideoDraft Settings → API Keys on the web, or
Settings → Media providers in VideoDraft ADE. Where enabled,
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

Cloud generation has two equivalent surfaces (same backend, credits, and hosted projects). Native timeline editing is a separate local surface:

1. **CLI** (preferred when you have a shell): run `videodraft` if it's on PATH; otherwise `npx -y videodraft@latest` runs it with no install (needs Node ≥20; the `-y` skips npx's install prompt so it runs non-interactively; the package is fetched on first use and cached). For heavy use, `npm install -g videodraft`. If there's no Node/shell here but the MCP connector below is available, use that instead; if neither works, tell the user how to install (https://videodraft.ai/cli).
   - Auth — pick by context, don't guess:
     • INTERACTIVE (a human is in the session, e.g. Claude Code / Codex): on exit code 3 ("not authenticated"), tell the user to run `videodraft login` in their terminal — it opens their browser for a one-click VideoDraft sign-in (OAuth), no key to copy. Wait for them to confirm it succeeded, then retry the command. This is the preferred path when the user is present.
     • HEADLESS / CI (no browser): set `VIDEODRAFT_API_KEY=vd_mcp_...` (a token the user mints at https://app.videodraft.ai/mcp-keys).
     • SECURITY: never ask the user to paste a `vd_mcp_...` token into the chat — use browser `login` or the env var so the token never lands in the transcript.
   - Every command accepts `--json` (parse this, don't scrape text). Exit codes: 0 ok, 1 error, 2 usage, 3 auth (see Auth above), 4 insufficient credits (→ tell the user, don't retry).
   - Tool discovery: start with `videodraft tools list` for the grouped catalog, then narrow with `videodraft tools list --lane assets`, `--lane asset_io`, `--lane project_data`, or `--lane production`.
   - Asset lane: `videodraft generate ...`, `videodraft edit video|motion`, `videodraft avatar ...`, `videodraft upscale ...`, `videodraft interpolate ...`, `videodraft upload`, and `videodraft download`.
   - Full API access: `videodraft tools schema <name>`, `videodraft call <tool> --args '<json>'`.
2. **MCP connector**: if VideoDraft MCP tools (e.g. `generate_storyboard_from_idea`) are available, call them directly — the CLI's curated commands map 1:1 onto these tools.
3. **Native editor MCP** (`videodraft_editor`): prefer this for project production, timeline assembly, cutting, layouts, transitions, captions, audio placement, and final export when no chosen app or existing external project takes precedence. Inside VideoDraft ADE on a supported Mac, Claude, Codex, OpenCode and Grok receive it automatically in both Code and VideoDraft modes. It runs headlessly, so an Open Editor click is not required. Start with `project_manage` (`operation: "project"`, action `list`, `open`, or `create`); standalone asset generation remains in the cloud CLI or MCP.

Send native editor edits serially, batching everything a request needs into one `edit_apply` recipe. Pass the latest `context` when a person may be editing at the same time, so a stale write is refused. See [references/editor.md](references/editor.md) for project selection, media import, timing units, edit recipes, verification, export, and the `videodraft-editor` terminal bridge.

If you are reading this skill through `videodraft skills show skill`, run `videodraft skills show editor` before native editor work to load that reference.

**VideoDraft ADE routing rule:** honor the app named in the current request and the editing surface of an existing project. A `<creative_routes>` block selects the chat's routes and overrides this skill's generic tool defaults; an explicit current request takes precedence over that block. Work directly in the chosen app, combining its supported scripting, CLI, verified MCP and Computer Use wherever useful. Do not turn a chosen-app request into a native-editor handoff or silently switch destinations after an error. Keep the editable source and dependencies, preserve unsaved work, and verify the saved project and output. Generation model, payer and spending limits remain separate from the editing app.

When `creative_apps` is actually exposed, read the chosen app's bundled guide before using it. App topics include `after-effects`, `blender`, `resolve`, `premiere`, `final-cut`, `capcut`, `unity`, `remotion` and `hyperframes`. These app guides belong to VideoDraft ADE and describe installed-version setup and supported routes; users do not need personal per-app skills. When `creative_mcp` is also exposed, use its live discovery and the app guide for connected tools, and retain request IDs to recover uncertain operations. Computer Use is available only when its tools and permissions are present. These are VideoDraft ADE workspace tools, not public `videodraft` CLI commands. If they are absent, use the available app tools or explain the missing route without inventing commands or assuming a connector is installed.

With no chosen external app or existing external project, the presence of `videodraft_editor` means the native editor is ready, even when no editor window is visible. Use cloud tools to generate or source assets and, when helpful, scripts or storyboards. Do not call hosted `produce_project` / `videodraft produce` or `export_video` / `videodraft export` by default. Import the assets into the native project, assemble there, and export with native `delivery_manage` `submit`. Use hosted production/export when the user explicitly asks for the web workflow, or when the native editor is unavailable and no external app is selected. Do not silently fall back to hosted production after a local tool error.

## First decision: asset, hosted project, or native edit?

- **One standalone asset** (image, clip, voiceover, music track, sound effect, dialogue track, voice-changed file, dubbed media file, upscale, or description): generate it directly. Do NOT create a project.
  - `videodraft generate image "a red fox in snow, cinematic" --ar 16:9 --download ./out/`
  - `videodraft generate video "slow dolly over a misty lake" --model gemini-omni-1.2-flash --duration 6 --download ./out/`
- **A chosen creative app or existing external project**: continue in that app using the routing rule above. Keep its project editable; use handoff only for a requested transfer or accepted fallback.
- **Any final video, production timeline, existing footage, local `.vdproject`, or hands-on edit with no other app selected**: use `videodraft_editor` when available. List or open the intended local project, or create a native project for a new production. The editor can work without showing its UI.
- **Assemble the cut on the timeline, not in a script.** Build the edit on the native timeline (or in the user's chosen editing app) so the user can trim, reorder and retime it by hand afterwards. Do not stitch or render the deliverable with ffmpeg, Python or moviepy scripts unless the user asks for that; a script leaves them a flat file with nothing to adjust. Code-built video (Remotion, motion graphics, 3D renders) and file conversions the editor needs before import are fine.
- **A small set of related assets**: still stay in the asset lane. They are grouped automatically (see [AI Studio sessions](#ai-studio-sessions)); give the current group one useful task-specific name with `videodraft sessions name "<name>"`. Switch to a project only when the deliverable matches the project criteria below or the user asks to attach the assets to one.
- **A generated multi-scene video / ad / explainer**: use hosted tools for any needed script, storyboard, shot planning, or generated assets, then build/export in the selected editing app. With no app selected and the native editor available, stop before hosted production, import the assets, and build/export the native timeline. A hosted project is optional unless the user wants the web project or its storyboard workflow.
- **A hosted web project or hosted export**: use the hosted pipeline when the user explicitly asks for it, or the native editor is unavailable and no external app is selected.
- **Just a script** (no video asked for): A script-only request creates a script-stage project but stops at the script. Use `videodraft create "..." --script-only`; do not build a storyboard the user didn't ask for.
- **Iterating on existing work**: identify the surface first and preserve an external project's app unless the user requests a transfer. Use `project_manage` `project` with `action: "list"` for native projects and `videodraft projects list` only for hosted work. Never create a replacement project just to change an existing one.

## Choose the model from the task

If the user names a model, use it when compatible. If it cannot handle the request, explain why and recommend alternatives instead of silently switching. Otherwise inspect the inputs, duration, audio, quality, speed, and cost, check the live catalog, and pass an explicit model.

### Seedance 2.x pricing

Seedance 2.0 and 2.5 have one price per quality and resolution. Quote with `costs` and use `--estimate` for a specific request.

**How to pick a model. Follow this order every time:**

1. The user named a model: use it, never substitute.
2. Otherwise pick a **Tier 1** model.
3. Use a **Tier 2** model only when no Tier 1 model supports the request, and say why. Never pick Tier 2 on your own for price, speed, novelty or variety.

Tier 1: images `nano-banana-3`, `nano-banana-2.1`, `nano-banana-2`, `nano-banana-pro`, `nano-banana-2-lite`, `gpt-image-2.6-flare`, `gpt-image-2.6-sunburst`, `muse-image-2` (never the default), and `recraft-v4` for vector/SVG only; videos `gemini-omni-1.2-flash`, `seedance-2.5`, `happy-wan` (single takes past 30s, never the default), `seedance-2`, `kling-4.5-preview`, `kling-3.0`, `kling-o3`, `muse-video-2` (never the default), `flux-3.1`, `minimax-h3-max`, `magi-2` (last); video edits `gemini-omni-1.2-flash`; talking-head portraits `veed-fabric`, `minimax-h3-max-lipsync`; motion transfer `kling-v3-motion-control`; audio ElevenLabs for speech tools, `lyria-4` for music, `elevenlabs-music-v2.5` for music under 45s or at an exact length.

Tier 2 is every other catalog model (`wan-3.0`, `flux-3-image`, `minimax-h3`, `kling-4.0`, `kling-4.0-flash`, `kling-v3-turbo`, `kling-2.6-pro`, `grok-imagine-video-1.5`, `happy-horse`, `happy-wan-prime`, `flux-3-max`, `pixverse-v7`, Veo 3.1, Seedream, Grok Imagine images, FLUX images, `sync-lipsync-2` and the rest). All of them stay available by name. Real Tier 2-only jobs: document or web-page references (`wan-3.0`), multi-prompt shots past 15s or Kling elements beside reference videos (`kling-4.0`), a single take past 45s (`pixverse-v7`, up to 60s), re-syncing existing footage (`sync-lipsync-2`).

Every `videodraft models image|video|audio --json` entry carries `tier` (1 or 2), and the top-level `recommended` array is Tier 1, best first. That catalog beats this page when they disagree. The CLI and the server are released separately: a server that doesn't have one of these models yet answers with an error and charges nothing, so tell the user and offer a model from its catalog.

**No `--model` on `generate video`:** the server runs `gemini-omni-1.2-flash`, or the first Tier 1 model that takes every input, the length and the settings (`seedance-2.5` for 16-30s, `happy-wan` for 31-45s), then `pixverse-v7` for one take up to 60s. `--estimate` prices the same model, and `model_note` in the result says which one ran and why.

**Speech in video:** write the dialogue in the video prompt. `gemini-omni-1.2-flash`, `seedance-2.5`, `seedance-2`, `kling-3.0` and `kling-o3` speak it natively. For a specific voice add a Seedance reference audio clip (`--ref-audio`) or a Kling bound voice. Do not plan silent video + TTS + lip-sync. Lip-sync tools are only for a portrait presenter talking to camera, or for re-syncing footage that already exists. Off-screen narration and voiceover are unaffected: keep using `generate voiceover` for those.

**Images:**

- `nano-banana-3`: general default, editing, text, consistency, and references. Up to 14 `--ref` images plus one `--video-ref`. `--resolution 1K|2K|4K|8K` is priced by resolution (the same as 2.1 up to 4K; quote with `--estimate`). For 8K the CLI waits up to 20 minutes. 8K is for standalone images: `shots` and storyboard shots stop at 4K and take no `--background`. It takes the 2.1 ratios plus `4:1`, `1:4`, `8:1` and `1:8`, and `--background transparent` (a PNG cutout with alpha) or `opaque`. Add `--thinking-level medium` or `high` for complex layouts, infographics or dense text.
- `nano-banana-2.1`: the previous default, still Tier 1 at the same 1K-4K prices; use it when the user names it.
- `nano-banana-2`: an earlier default; use it when temperature control is wanted.
- `nano-banana-pro`: maximum quality. `nano-banana-2-lite`: fast, inexpensive drafts.
- `gpt-image-2.6-flare`: fast everyday generation and editing, and the pick for posters, logos, signs, title cards, readable text and precise composition. Use `gpt-image-2.6-sunburst` when extra precision, fine detail or edit consistency matters (it takes longer). GPT Image 2.6 replaces 2.5, so always pass a 2.6 id. Both use the same basic options as GPT Image 2: references (up to 16), aspect ratio, 1K/2K/4K resolution, image count (1-4), and quality, with PNG output and no seed. Quality adds xhigh/max; auto is charged at the max tier, so pass `--quality high` for a cheaper render (low and medium are only modestly cheaper than high). Other model recommendations are unchanged; explicit `gpt-image-2` requests still use GPT Image 2.
- Animated GIFs (stickers, loops, emoji, icons, short reactions): GPT Image 2.6 with `--gif`, plus `--frames 2-16` (default 8) and `--frame-ms 20-2000` (default 120). Describe the motion and a seamless loop in the prompt; `--ref` animates a given subject. Frame size follows `--ar`; `--resolution` does not apply. 2-8 frames cost the same, so prefer 8. GIFs are standalone outputs, not storyboard shots, batches or video start frames, and a personal Pika key cannot make them. For long or smooth motion use a video model.
- `muse-image-2` (Muse Image 2, Tier 1, never the default): Meta's low-cost image model, for new images and for edits with up to 10 `--ref` images, cited as @Image1, @Image2 in the order given. Say what each reference is for, and name each one once: every @Image mention counts toward the ten images. `--resolution 1K|1.5K|2K` (default 1.5K) with any `--ar` from `4:1` to `1:4`, or `--ar auto`, which reads the shape from the prompt and is the default with `--ref`, where it usually keeps the input's shape. `--image-width` and `--image-height` set an exact size instead. `--num 1..10`, `--format jpeg|png|webp` (default jpeg). Every size costs the same, and references are free. No seed, negative prompt, quality, transparency or web search. Runs on Fal only: VideoDraft credits or the user's own Fal key.

**Videos:**

- `gemini-omni-1.2-flash`: default for 3-15s generation and 3-15s source edits, at 360p/720p/1080p/4K with audio always on. Generation takes up to 10 total images including first/last frames, and 3 creative video references (<=15s each). First plus last frame caps output at 10s. Use `--video-task generate` for creative video references; one `--ref-video` without a source remains a legacy source edit. `--source-video` edits a 3-15s source; `--video-task extend` or `--extend` adds 3-10s to a 1-30s source, up to 40s total. Edit/extend accept exactly one source video and up to 2 image references on Google, with no creative video references. `--previous-interaction-id` resolves a completed Google output as the next source; the same source limits apply. Google supports `--seed`; Fal does not. Fal BYOK uses callable v1.2 text/image/reference/edit/extend endpoints at zero VideoDraft credits, requires a prompt, cannot mix frames with references, and cannot take edit/extend references or Google interaction IDs. Never fall back to paid Google under BYOK. Atlas Cloud, Pika and Higgsfield do not expose a verified 1.2 contract and must not list this model. Separate audio references are not available. For silent shots describe quiet ambience and mute the generated track in the editor.
- `grok-imagine-video-1.5` (Tier 2): 1-15s text, first-frame, or 1-7 reference-image generation with native audio. Text/first-frame modes support 480p, 720p, and 1080p; reference mode supports 480p/720p. Cite references as `<IMAGE_0>` through `<IMAGE_6>`. It has no last frame, seed, negative prompt, quality tier, reference video, or reference audio.
- `minimax-h3` (Tier 2): 480p/768p/2K/4K (768p default), native stereo audio, and 5-15s text, first/last-frame, or mixed-reference generation. Reference mode accepts up to 9 images, 3 videos, and 3 audio clips, with at most 12 files total. Cite them as `Image 1`, `Video 1`, and `Audio 1` in array order.
- `flux-3.1` (FLUX 3.1, Tier 1 before `minimax-h3-max`, never the default): Black Forest Labs on Fal, 5-20s or `--auto-duration` (holds 20s, refunds the unused seconds) at `--resolution 720p|1080p|1440p|2160p` (`4k` works), 24fps, audio always on. Text alone; one `--start-image`; or 1-8 references in total across `--ref`, `--ref-video` and `--ref-audio`, cited in the prompt as image 1, video 1, audio 1 (never beside `--start-image`; Fal uses the first 20s of each clip). `--quality quality` (default) or `--quality fast` (cheaper and quicker; `--model flux-3.1-fast` is the same). No end frame, keyframes, seed, negative prompt or `--no-audio`. References raise the per-second rate a little and are not billed themselves; quote with `videodraft costs flux-3.1 --type video --duration 5 --resolution 1080p --quality fast` or `--estimate`. Runs on Fal only: VideoDraft credits or the user's own Fal key; other provider keys are refused.
- `flux-3-max` (FLUX 3 Max, Tier 2 since FLUX 3.1, by name): 5-20s at 720p/1080p, optional native audio, text, first frame, first + last frame, or up to 10 timed keyframes (`--keyframe shot.png@2.5`, repeatable). `--reasoning-level high|low` (high default), `--seed`, and explicit whole-second duration (default 5s). No Draft/quality mode or auto duration. It is the only model with timed keyframes.
- `minimax-h3-max`: 480p/768p (768p default), native audio, and 5-15s text, first/last-frame, or mixed-reference generation. Reference mode accepts up to 9 images, 3 videos, and 3 audio clips, with at most 12 files total, cited as `Image 1`, `Video 1`, and `Audio 1` in array order. It supports a reproducibility seed and `disabled` / `balanced` / `quality` prompt expansion.
- `magi-2` (Tier 1, the last choice after every other Tier 1 video model): Sand AI's MAGI-2, 4-30s in whole seconds, always 1080p with native audio. Text mode with `--ar 16:9|9:16|21:9|4:3|3:4|1:1` (default 16:9); frames mode from `--start-image` with an optional `--end-image` (framing follows the image, so no `--ar`); or reference mode with up to 10 `--ref` images, 5 `--ref-video` clips and 5 `--ref-audio` clips (each clip 2-30s, 30s combined per type; audio-only references work). Frames and references cannot be combined. No `--resolution`, `--no-audio`, `--seed`, `--negative`, quality tier, Draft or auto duration. It runs on Atlas Cloud with VideoDraft credits or the user's own Atlas Cloud key, or on the user's own Fal key; Pika and Higgsfield keys are refused. One rate per second in every mode, references free: quote with `videodraft costs magi-2 --type video --duration 10` or `--estimate`. Every submission carries an idempotency key; after a lost response, retry with identical inputs and `--idempotency-key <same uuid>`.
- `wan-3.0` (Tier 2): unified 2-30s text, first/last-frame, or ordered mixed-reference generation at 480p/720p/1080p, with optional native audio. Reference mode accepts up to 10 images, 5 videos, and 5 audio clips, at most 20 media files total; video and audio each total at most 15 seconds. `--auto-duration` reserves 30 seconds and reconciles to the provider-reported output length. Document/web references use `--file-url` or `--web-url` and require `--thinking`.
- `seedance-2`: video/audio/mixed references, wider ratios, selectable audio, or 11-15s with both first and last frames. Duration alone up to 15s stays on Gemini Omni 1.2. `standard` is the default; use `mini` for a cheaper draft or `fast` for speed (both are 480p/720p only).
- `seedance-2.5-flash`: separate model, not a quality setting. 4-30s or `--auto-duration`, 480p/720p, first/last frames or up to 10 images + 5 videos + 5 audio references (20 total). Audio-only references work. One Atlas-based platform credit rate, BytePlus then Atlas Cloud only; Fal is BYOK only. Use `--estimate` for current pricing and `--ref-video-seconds` when estimating video references.
- `seedance-2.5`: 4-30s single takes and up to 50 references (30 image, 10 video, 10 audio). Same modes as 2.0, one quality tier, 480p/720p/1080p/4k. Reach for it when a shot must run past 15s or carry more references than 2.0 allows. For an explicitly requested 480p draft, use `generate video --model seedance-2.5 --draft`. Find drafts with `generations --drafts` and inspect `generation <id>` for supported final resolutions and expiry. Use `finalize-draft <id> --resolution 1080p --estimate` for the final quote, then submit without `--estimate` when requested. MCP uses `generate_video` with `draft:true` and `finalize_seedance_draft`.
- `happy-wan` (HappyWan, Tier 1 after Gemini and Seedance 2.5, never the default; the pick for one take past 30s, and it edits or extends a 2-45s source): 2-45s or `--auto-duration` at 480p/720p/1080p (720p default), optional native audio, prompt always required (up to 20,000 characters). The inputs pick the mode: text alone; `--start-image` and/or `--end-image` (a last frame works alone); up to 50 `--ref` images, 10 `--ref-video` and 10 `--ref-audio` clips, cited as Image 1, Video 1, Audio 1 (never with frames); or a 2-45s `--source-video` with `--video-task edit` (the output follows the source length: no `--duration` or `--ar`) or `--extend` (returns only the new segment, `--duration` seconds long: no `--ar`). Edit and extend take `--ref`, up to 9 more `--ref-video` (the source is Video 1, so they start at Video 2) and `--ref-audio`, but no frames; all input video together is at most 45s. No seed or negative prompt. It edits through `generate video`, not `videodraft edit video`. For an exact `--estimate` add `--source-seconds` (the source length) and `--ref-video-seconds`.
- `happy-wan-prime` (HappyWan Prime, Tier 2): the same model, modes, flags and limits as `happy-wan`, rendered faster. Output costs about 40% more per second and input video a little less than HappyWan's. Use it only when the user names it or asks for faster renders; never as a default. `happywanprime` also works.
- `pixverse-v7` (PixVerse V7, Tier 2, by name, or when the clip must be one take past 45s): 3-60 whole seconds (default 5, no auto) at `--resolution 480p|720p|1080p|2K` (720p default), with audio on by default and `--no-audio` at the same price. The inputs pick the mode: text with `--ar 16:9|9:16|1:1|4:3|3:4|3:2|2:3|21:9` (default 16:9); one `--start-image` (the prompt is optional, and the clip follows the image's shape, so no `--ar`); or up to 30 `--ref` images, 5 `--ref-video` and 5 `--ref-audio` clips with at least one image or video, cited as @Image1, @Video1, @Audio1 in the order given (never beside `--start-image`; a tag without its media is refused; `--ar auto` is the default). Each video or audio clip is 3-30s, 30s combined per type. Takes `--seed` (0 means random). No end frame, edit, extend, negative prompt or `--quality`. Reference video seconds are billed like output seconds; images and audio are free. Quote with `videodraft costs pixverse-v7 --type video --duration 60 --resolution 720p`, adding `--ref-video-seconds` for reference clips, or `--estimate`. Runs on Fal only: VideoDraft credits or the user's own Fal key; other provider keys are refused.
- `kling-4.5-preview` is the preferred Kling for a prompt, or a start frame with an optional end frame, after Gemini and Seedance (details below). It takes no elements, voices, multi-prompt, silent clips or 4K: those stay with `kling-3.0` and `kling-o3`. `kling-o3`: reference images plus structured image/video elements, first/last frames, multi-prompt, audio control, or 4K. O3 allows 7 combined image references and image-backed elements, reduced to 4 combined items when a video-backed element is present. `kling-3.0`: image-to-video can use structured image/video elements and bind a custom Kling voice ID to either element form. Tier 2, by name: `kling-v3-turbo` (fast polished 3-15s with first frame, multi-prompt, and audio, but no elements) and Kling 2.6 Pro (top-level voice IDs cited as `<<<voice_1>>>` and `<<<voice_2>>>`).
- `muse-video-2` (Muse Video 2, Tier 1 after the Klings, never the default; low-cost 720p clips, edits and extensions with sound): Meta's video model, 4-30 whole seconds (default 5, no auto), 720p only, audio always on, prompt always required (up to 10,000 characters). The inputs pick the mode: text alone; one `--start-image`; up to 20 `--ref` images, 5 `--ref-video` and 5 `--ref-audio` clips, cited as @Image1, @Video1, @Audio1 in the order given (never beside `--start-image`); a 4-30s `--source-video` with `--video-task edit` (the source is @Video1, so up to 4 more `--ref-video` clips start at @Video2); or a source of 4s or longer with `--extend` (uses its last 30s, returns only the new clip, takes no `--ref-video`; write "the previous video", never an @Video tag). Edit and extend also take `--ref` and `--ref-audio`. An edit keeps the source's length unless you pass `--duration`; with `--extend`, `--duration` is the new clip's length. Each input video is 4s or longer, and together at most 30s except in an extension. `--ar auto|21:9|16:9|4:3|1:1|3:4|9:16`; `auto`, the default, follows the start frame or input video, or is 16:9 when there is neither. No end frame (pass the image as `--ref` and write "End on @Image1"), seed, negative prompt, `--quality` or `--no-audio`. It edits through `generate video`, not `videodraft edit video`. For an exact `--estimate` add `--source-seconds` (the source length) and `--ref-video-seconds`. Runs on Fal only: VideoDraft credits or the user's own Fal key; other provider keys are refused.
- Existing-video edits use `videodraft edit video`, not generic generation. `gemini-omni-1.2-flash` is the preferred edit model and is chosen automatically when you omit `--model`: source from 3 to 15s, up to 2 reference images on Google, 360p/720p/1080p/4K with audio. Creative `--ref-video` inputs are NOT accepted on an edit, because an edit takes exactly one input video; use `generate video --video-task generate` to guide a new clip with video references instead. Omitting `--model` on a longer or unmeasurable source spends nothing and prints a priced menu (what each model edits, what it drops, what it costs) so you can put the choice to the user. **Truncation:** Gemini (15s), `kling-4.0-video-edit` (30s) and `kling-4.0-flash-video-edit` (20s) refuse an over-length source. Happy Horse silently edits just the first 15s, Kling O3 the first 10s, and Grok the first 8s. The command warns you when that will happen; always relay it to the user. `kling-4.0-video-edit` (Tier 2) can edit a whole source longer than 15s and up to 30s, so the priced menu offers it for long sources. Gemini regenerates the audio track, so use Happy Horse or Kling O3 with `--preserve-audio` when the source audio must survive. Choose Grok for the cheapest prompt-only edit, Happy Horse for up to 5 image references, or Kling O3 for controlled reference-image edits. HappyWan and Muse Video 2 are the exceptions: they edit through `generate video --video-task edit`, HappyWan a whole 2-45s source and Muse Video 2 a 4-30s one (see their bullets above).
- To edit a source longer than 15s without losing its tail, cut it into <=15s pieces in the selected editing app (`videodraft_editor` by default), edit each with Gemini, and reassemble in that app. VideoDraft has no server-side split/concat, so this path needs a local editing route.
- Kling O3 also has a reference-generation mode. Use `videodraft generate video --model kling-o3-video-ref-edit` with exactly one `--ref-video` to generate a new guided clip; use `videodraft edit video` when changing the source itself. For new mixed-reference generation use Seedance 2 / 2.5.
- Motion transfer uses `videodraft edit motion` with Kling V3 by default. It requires a subject image and a motion-reference video. For native Higgsfield, choose `--model genjutsu` or `--model genjutsu-light`: one source MP4 (4–30s or 4–15s), 1–8 ordered images (the positional subject plus repeatable `--ref`), optional prompt, and `--resolution 480p|720p|1080p` (default 720p). No quality/orientation/Element/audio/seed controls. Trim longer sources first. `--duration` is estimate-only. Light bills output seconds only; the reservation uses rounded-up source length and unused output time is refunded. Runs on VideoDraft credits or a selected Higgsfield API key only.
- `kling-4.5-preview` (Kling 4.5 Preview, Tier 1): one take of 3-45 whole seconds (default 5) with audio always on. Text mode with `--ar 16:9|9:16|1:1|4:3|3:4|21:9` (default 16:9), or image-to-video from `--start-image` with an optional `--end-image`, never `--end-image` alone (framing follows the start image, so no `--ar`; the prompt is optional, with `@image_1` for the start image and `@image_2` for the end image). `--resolution 1080p` (default) or `480p`. No references, elements, voices, `--segment`, seed, negative prompt, `--quality` or `--no-audio`, and it does not edit video. Every 480p clip is a draft (`--draft` is the same): for about an hour after it finishes, `videodraft finalize-draft <id>` renders it at 1080p with the same motion and composition, as a new paid job. When a draft finishes, show it and ask right away whether to render the final, with its `--estimate` price. Never promise the final for later: the CLI prints the exact deadline, and `--json` has it as `draft.expiresAt`. If the window has passed, make a new 1080p clip. A draft has one final, so running the command again returns that final and charges nothing. Drafting first and then finishing costs more in total than going straight to 1080p, so draft when trying ideas, not by default. A 1080p clip can take up to about 40 minutes: the CLI waits up to 45 for this model, and `videodraft wait` needs `--wait-timeout 45m`. Over MCP use `generate_video`, then `finalize_kling_draft` for a draft. Runs on VideoDraft credits or the user's own Fal, Atlas Cloud, Pika or Higgsfield key.
- `kling-4.0` (Tier 2, by name, or for the Tier 2-only jobs above): the previous Kling, with three modes like Kling O3. Text mode; image-to-video from `--start-image` with an optional `--end-image` (framing follows the image, so no `--ar`); or reference mode, chosen when you add `--ref`, `--ref-video` or `--element`, with an optional `--start-image` (no end frame), up to 10 images, 5 `--ref-video` clips and 7 `--element` entries (3 with voice, 3 video), cited as @Image1, @Video1, @Element1. 3-30s, 720p/1080p, multi-shot `--segment` up to 30s in total, audio always on; no seed or negative prompt. Reference and element videos are billed by their length plus the output, at least twice the output; quote with `videodraft costs kling-4.0 --type video --duration 10 --ref-video-seconds 6`.
- `kling-4.0-video-edit` (Tier 2, by name or for a long source): `videodraft edit video <source> "<prompt citing @Video1>" --model kling-4.0-video-edit` edits a whole 3-30s source with up to 10 `--ref` images and 7 image-only `--element` entries, 720p/1080p. The output matches the source unless you pass `--duration` (3-30). It bills the source plus the output, at least twice the output, and cannot keep the source audio; quote with `videodraft costs kling-4.0-video-edit --type video --ref-video-seconds <source seconds>`.
- `kling-4.0-flash` (Tier 2, by name): the faster, cheaper 720p tier of Kling 4.0, with the same three modes and inputs. Text mode; image-to-video from `--start-image` alone (no `--end-image`); or reference mode with an optional `--start-image`, up to 10 images, 5 `--ref-video` clips of 3-20s and 7 `--element` entries (up to 3 video-backed, 3-8s each; no `voice_id`), cited as @Image1, @Video1, @Element1. Reference and element videos share 5 clips and 20s; 15 inputs in total. 3-20s, 720p only, one prompt (no `--segment`), audio always on. It costs less per second than Kling 4.0 and bills reference and element videos the same way; quote with `videodraft costs kling-4.0-flash --type video --duration 10 --ref-video-seconds 6`. `kling-4.0` adds multi-shot, an end frame, voices, 1080p and clips past 20s.
- `kling-4.0-flash-video-edit` (Tier 2, by name): `videodraft edit video <source> "<prompt citing @Video1>" --model kling-4.0-flash-video-edit` edits a whole 3-20s source with the same inputs as `kling-4.0-video-edit` (up to 10 `--ref` images and 7 image-only `--element` entries) at 720p only. The output matches the source unless you pass `--duration` (3-20). It bills the source plus the output, at least twice the output, and cannot keep the source audio; quote with `videodraft costs kling-4.0-flash-video-edit --type video --ref-video-seconds <source seconds>`.
- Veo 3.1, Grok Video 1.5, Happy Horse and the other Tier 2 video models: only when explicitly requested or when no Tier 1 model fits.

**Audio and utilities:**

- Use Seed Audio 1.5 for open-ended text-to-audio: one track of speech (one or several speakers), music, ambience and sound effects, with up to six voice reference clips (`--ref-audio`, WAV or MP3, 2-30s each) or one image. Use `videodraft generate audio`. It has no voice IDs (`--voice` was removed): describe each speaker's age, gender, timbre, emotion and pace in the prompt and quote their lines. Clips are used in the order given; say in the prompt which speaker uses which (for example "the narrator uses the voice in reference audio 1"). There is no duration input; the prompt sets the length (optional timecodes such as `00:00-00:04` guide timing). Output runs up to about four minutes, about 600 words of speech: split longer scripts across several commands, because longer ones come back rushed with lines dropped, and asking for much longer music can be refused as flagged content. It is billed per actual output minute; the maximum charge is reserved during generation and the unused part refunded. The CLI automatically retries transient responses with one operation key. To recover after the CLI process itself is interrupted, set `--idempotency-key <uuid>` on the original command and reuse it.
- Prefer ElevenLabs for voiceover, dialogue, voice changing, dubbing, and sound effects. Honor an explicitly selected supported TTS voice/provider. Use `lyria-4` for music: songs of about 45 seconds to 5 minutes, with vocals/lyrics or instrumental, at one flat price per song. Put the lyrics, length and "instrumental only, no vocals" in the prompt, or pass `--length` and `--instrumental`, which are added to a new song's prompt (an edit ignores them). The length stays approximate. Use ElevenLabs Music for a track under 45 seconds, an exact length, composition plans, or a style reference track. `--ref-audio <url|file>` gives Lyria 4 one instrumental MP3 or WAV clip to follow (3-307s, up to 70 MB, no singing or speech), and `--format wav` returns WAV instead of MP3. To change a finished Lyria 4 song, describe one change: `videodraft generate music "add a guitar solo before the last chorus" --edit <generation_id>`. Each edit is a new song at the same price, the original stays, and a song can be edited for 54 days. MCP `generate_music` takes these as `reference_audio_url`, `output_format` and `edit_generation_id`. When `--model` is omitted the CLI sends no model and the server picks `lyria-4`, or `lyria-3.5` when there are `--ref` images (Lyria 4 takes none) or the user's own Fal key is on for audio (Fal has no Lyria 4, so a clip, WAV or an edit needs VideoDraft credits). Keep `lyria-3.5`, `lyria-3-clip-preview` (fixed ~30s) and `lyria-3-pro-preview` for explicit requests. Lyria 3.5 allows 10 reference images on Google, 1 on Fal BYOK; Fal 3.5 prompts are limited to 5000 characters. BYOK uses zero VideoDraft credits. ElevenLabs Music means `elevenlabs-music-v2.5` (`elevenlabs-music` is an alias for it); use `elevenlabs-music-v1` only when the user asks for v1 by name.
- On a personal ElevenLabs key, the user's ElevenLabs plan caps how many requests run at once (often 2 for music, a few for everything else). Run a few ElevenLabs jobs at a time. If one fails with "too many concurrent requests", rerun it once after the others finish; if it fails again, tell the user instead of retrying. Other ElevenLabs errors (quota, key, permissions) are for the user: report them as given.
- ElevenLabs voiceover runs on Eleven v4 in two modes. Standard is the default and the best quality. Turbo (Eleven v4 Turbo) is faster and cheaper. Both are billed per character. Keep Standard unless the user wants faster or cheaper speech. Pick it with `generate voiceover --mode standard|turbo`, `produce --voice-mode standard|turbo`, or MCP `generate_voiceover.mode` / `produce_project.voice_mode`, and quote Turbo with `costs voiceover --chars <n> --mode turbo`. Google, OpenAI and cloned `custom-*` voices ignore the mode (cloned voices cost more per character). v4 has no style or speed settings and no SSML `<break>` tags; audio tags such as `[whispers]` work. Dialogue stays on Eleven v3.
- For ElevenLabs voiceover, dialogue, and voice changing, accept a supplied raw voice ID (16-64 alphanumeric characters) or `elevenlabs-<id>`. The voice catalog is for discovery, not an allowlist. Do not reject or substitute a supplied ID because it is absent from `videodraft models voices` / `list_available_voices`. Use `--voice <id>` for voiceover and voice changing, or repeat `--line "<id>:Text"` for dialogue; for example, `--voice kPzsL2i3teMYv0FxEYQ6` and `--line "elevenlabs-kPzsL2i3teMYv0FxEYQ6:Hello."` use the same voice. The voice must be accessible to the provider account used for generation. Private or cloned voices may require the user's connected ElevenLabs key. Kling video-control IDs and MiniMax `custom-*` IDs are separate voice systems.
- Search the dynamic ElevenLabs catalogue with `videodraft models voices --search "warm narrator" --language en --source library --page-size 20 --json`. Repeat the same filters with `--page-token <next_page_token>` for more results. `--accent` and `--gender male|female` are optional. ElevenLabs BYOK defaults to the connected account's voices; `--source library` explores public voices on that key. Descriptions, previews and access scope help choose a voice. Public discovery does not guarantee Fal access; private voices require their owning/shared ElevenLabs account. Existing VideoDraft prices apply on direct platform generation and Fal fallback; BYOK remains zero VideoDraft credits.

- A character who needs to TALK:
  - **Speaking inside a scene**, or any ordinary clip with dialogue: `generate video` with the line in the prompt, in quotes, with who says it and how. `gemini-omni-1.2-flash`, `seedance-2.5`, `seedance-2`, `kling-3.0` and `kling-o3` all voice it natively. For a specific voice use a Seedance `--ref-audio` clip or a Kling voice bound per element. This is the default path; do not generate speech separately and lip-sync it on.
  - **Talking to camera from a portrait** (presenter, spokesperson, explainer): the avatar lane, and VEED Fabric is preferred. Use managed `avatar create` then `avatar render` for a reusable avatar record with bundled speech, `avatar fabric` for a one-off portrait plus text or existing audio, and `avatar h3-lipsync` for a short (5-14.8s) portrait clip from existing audio at up to 2K. Not for in-scene shots: Fabric animates a portrait facing the lens, so a cinematic request comes back as a head-on talking headshot.
  - **Footage that already exists plus replacement audio** (re-dub, translation): `avatar lipsync`. This is the only job for Sync Labs unless the user names it.
- Enhancement: use Topaz image/video upscaling only when the content is already correct. Use image 1x for cleanup, 2x by default, 4x when justified; use video 2x by default. Edit or regenerate creative errors.

See [references/models.md](references/models.md) for the detailed routing table and exact capability limits.

Provider routing uses a maintained local price catalog, with exact setting compatibility and account rules. Platform requests prefer Google's direct image/video APIs and BytePlus for Seedance 2.0/2.5 before comparing public prices. Other models retain their supported provider routing. Agents should keep using normal model IDs and `get_model_costs` / `--estimate` for customer credits. Do not choose a vendor from a marketing starting price or retry an accepted generation to chase a lower price. Unknown or expired comparable costs retain the existing route; a selected personal provider key stays exclusive and overrides platform-account preferences.

Temporary provider promotions are excluded from routing prices. With an Atlas personal key, H3 Max supports text or first/last-frame generation at 480P/768P only with `prompt_expansion_mode: "disabled"` and no seed. Balanced/quality expansion, reference generation and H3 Max Lip Sync require the existing Fal path. Atlas H3 Max is not selected automatically while its published price units remain inconsistent.

The live catalogs show discoverable models. Historical IDs remain valid for explicit requests and recreating saved generations, subject to provider availability. Do not pick a hidden model unless the user explicitly requests it.

## Matching AI Studio controls

Ideogram 4.6 (`ideogram-v4.6`, Tier 2) supports 1 to 8 images, a seed, and very_low, low, medium (default) or high quality. Very low supports up to 2K. Other qualities support 4K. Text generation supports `--prompt-expansion true|false`. Add `--source-image` followed by up to four `--ref` images for editing. A source-sized mask (`--mask`, black edits and white preserves) allows three additional references. High precision and masked edits require Auto size. Generation and unmasked regular edits accept `--image-width` and `--image-height` in multiples of 32 from 256 to 4096, within 6:1. Legacy v4.5 generation sizes and its longer, up-to-4MP regular edit sizes still deliver the requested dimensions. Generation and regular editing accept `--background transparent|opaque`. With `--edit-precision high`, use `--context-window auto` with a mask or set `--context-window-box xmin,ymin,xmax,ymax` in source pixels. Pricing depends on quality, operation and output area. An Auto edit quote can include a range until source dimensions are known. Saved v4.0 and v4.5 model IDs select v4.6 for new submissions.

FLUX 3 image (`flux-3-image`, separate from `flux-3-max` video) is Tier 2. It generates and edits with up to 10 `--ref` images, `--num 1..4`, `--resolution 1K|2K|4K` (default 1K), `--prompt-expansion true|false` (default true) and `--ar` with 14 ratios plus `auto`. Each image is priced by output size (resolution and ratio); `auto` is quoted at the tier's highest price. Without `--ar`, a new image is 16:9 and an edit follows its first reference. No seed.

Use `models image --json` / `models video --json` for the accepted options. Nano Banana 3 and 2.1 expose `--thinking-level minimal|medium|high` (default minimal; no extra charge) and `--google-search-grounding true|false` (free), but no temperature or seed. Nano Banana 3 also takes `--background auto|opaque|transparent`. On a personal Pika key it refuses `--video-ref` and web search; a personal Fal key runs every option, with videos of at most 15 MB. Nano Banana Pro/2 expose `--temperature 0..2` and `--google-search-grounding true|false`. Qwen uses one `--ref` plus `--horizontal-angle 0..360`, `--vertical-angle -30..90`, and `--zoom 0..10`; its text prompt is optional. Recraft generates SVG and accepts `--quality Normal|Pro`, repeatable `--recraft-color '#RRGGBB'`, and `--recraft-background '#RRGGBB'`. Original Nano Banana and VideoDraft Image use fixed 1K output.

Kling 3.0 / 2.5 Pro accept `--cfg-scale 0..1` and `--negative ""` to clear a negative prompt. Seedance 2/2.5, Wan 3.0, HappyWan and HappyWan Prime (not their edits), Gemini Omni generation accept `--auto-duration`; do not combine it with `--duration`. Kling O3 reference/edit modes accept image-only `--element` objects, at most four combined with `--ref`.

Topaz image results may be immediate or queued. The CLI waits by default and downloads either result with `--download`; `--no-wait` returns a queued job ID. Raw MCP callers must poll `check_generation_status` when `upscale_image` returns `job_id`.

## Remove image or video backgrounds

Use `videodraft remove-background image <url|file>` for a transparent PNG with Pixelcut, or `videodraft remove-background video <url|file>` for transparent VP9 WebM with VEED Fast. These preserve the existing subject and require no prompt. Local files upload automatically. Both commands wait by default and accept `--download`, `--no-wait`, `--session`, and `--idempotency-key <uuid>`. Keep `.png` / `.webm` extensions; do not name the video `.mp4`. To create a new image that already has a transparent background, generate it with `nano-banana-3 --background transparent` instead.

Video defaults to `--subject person` with refined edges. Use `--subject object` for products/animals, or `--no-refine-edges` for a cheaper pass. Video sources must be VideoDraft-hosted MP4/MOV, at most 100 MB, 5 minutes and 120 fps. Images support original public URLs up to 50 MB. Never send a thumbnail. Quote current pricing with `remove-background video clip.mp4 --estimate`; the server reads actual frames. `--max-credits <n>` caps the authorized charge; `0` requires BYOK.

Raw MCP tools are `remove_image_background` and `remove_video_background`; poll `check_generation_status` with their `job_id`. `get_model_costs` accepts `model_id: "pixelcut-background-removal"` or `"veed-background-removal"`, plus `source_url` for an exact quote (required for video) and optional `refine_edges`. Supply `max_credits` from the quote. These tools support VideoDraft credits or Fal BYOK only. After an uncertain submission, poll its job ID or reuse the same idempotency key; never start another paid job to recover a lost response.

For an existing native-editor clip, follow the guarded [background-removal handoff](references/editor.md#background-removal-handoff): prepare the original source, process it through the CLI/MCP, import the transparent result, then apply it while keeping the original linked sound. PNG works directly; VP9 WebM requires an alpha-preserving MOV conversion and verification before import. Check conversion availability before spending credits.

## Cloud render (Blender on a cloud GPU)

Use Cloud render when the user wants their own Blender scene, an animation or a frame range, rendered on a cloud GPU, for example because rendering locally is too slow. It renders a saved `.blend`; it does not generate or edit the scene.

```bash
videodraft render prices                              # live price per GPU-minute for each GPU size on offer
videodraft render blender scene.blend --frames 1-240  # upload, render, wait, download media/renders/<job_id>.mp4
videodraft render stop                                # every machine on the account off (only when the user asks)
```

- Pack the scene first (Blender: File > External Data > Pack Resources, then save). Files outside the `.blend` are missing on the GPU, and scripts inside it never run. The engine (Cycles or Eevee) is whatever the scene is set to.
- `videodraft render prices` lists the GPU sizes on offer. `--gpu auto` (the default) runs on `half` (48 GB), which costs less per frame than `full`, and moves to `full` by itself, keeping finished segments, if the scene runs out of memory. Use `--gpu full` (96 GB, fastest) when the user is waiting or the scene is heavy, `--gpu quarter` (24 GB) when it is cheapest and the scene is small. An explicit size never moves: run a render again on a bigger size if it fails for GPU memory. `--test` renders 3 frames and estimates the time and credits for the whole range (`--within <minutes>` adds how many machines meet a deadline). For one long range use `--machines <n>` (up to 8 machines on the one job, one clip) instead of splitting it by hand; `render batch <file>` submits many shots at once.
- Every job gets its own machine, so several renders run at the same time. A machine bills per second while it is on, at the rate `videodraft render prices` returns, and switches itself off 1 minute after its last job. State the rate and get a go-ahead before long renders; `render status` shows a job's cost so far and an estimate. `videodraft render stop` switches off every machine on the account, other agents' included, so run it only when the user asks.
- A job asks for a regular GPU and a Spot GPU of its size at once, Spot at Google's own Spot price where it lands, never more than the regular rate (`render prices` shows each size's range), and the first GPU found takes the job; a Spot machine that is already on can also take the next job at once. When you state the rate before a long render, say it may run on Spot at no more than that rate. Google can reclaim a Spot machine; the job then continues from its finished segments. Tell the user when a job runs on Spot, and use `--no-spot` when they want the regular rate only or the render must not be interrupted.
- Waiting for a GPU is never billed. A job waits for Google to hand over a machine (usually 1 to 10 minutes, longer at busy times), then pays for about 15 seconds of start-up, the rendering, and about a minute of idle time before its machine switches off (none when another job takes the machine over). Test renders cost a few credits, so run tests and proofs in the cloud too, and submit jobs together. A queued job may have a machine starting or charges from an earlier attempt; check its phase and cost. Its displayed machine is only a candidate until the job is claimed.
- Name jobs with `--name "S4 final"` (default: the scene's file name and frames); `render status`, `wait`, `cancel` and `resume` take the name, and `render list --name` finds it, so you need no file of job ids.
- Exit code 4 means credits ran low, before the job started or mid-render (the job pauses and keeps its finished segments; uploading and starting need a minimum balance). Tell the user; after they top up, run `videodraft render resume <job_id>`.
- Renders can take hours. For long jobs use `--no-wait`, then `videodraft render wait <job_id>`. Never submit the same render again to recover from a lost wait; check `videodraft render list`.

Flags, outputs and the MCP flow (`cloud_render_*` tools): [references/cloud-render.md](references/cloud-render.md), or `videodraft skills show render`.

For building scenes with scripts, look-dev stills and many short Blender runs, or several projects at once, use a Cloud session: a cloud GPU machine a project keeps while it works (`videodraft render session start --name <project>`, then `push`, `run`, `pull`, and `render session blender` for the final frames). It runs on `--gpu auto` by default, which is a half GPU (48 GB) and never moves a session up: start with `--gpu full` when the scene needs more than 48 GB, or `--gpu quarter` for scripts and stills that fit 24 GB. It pauses itself when idle and bills per second while on, at the rate of its size. Commands, limits and the MCP flow: [references/cloud-sessions.md](references/cloud-sessions.md), or `videodraft skills show sessions`.

## Prefer references when continuity matters

Pure text-to-image or text-to-video is fine for a generic one-off asset. When a specific character, product, location, style, composition, or brand identity must survive generation, use references instead of hoping the prompt recreates it.

- If the user supplies reference media, preserve and pass it. Never reduce the request to text alone.
- When continuity matters, generate/select a strong still first with the selected image model (`nano-banana-3` by default), wait for its URL, then animate it as a start frame/reference. Confirm the combined image and video cost.
- When using a hosted storyboard stage for multiple shots, use `videodraft shots <project_id> --model <selected-image-model> --grid`, then animate the decoded shots. Preserve explicit models. In VideoDraft ADE, import the resulting assets into the selected editing app (the native editor by default) instead of continuing into hosted production. A requested non-Seedance video model must use manual per-shot generation instead of Seedance full-video mode.

## Cost and credits

Do not call `videodraft credits` before routine generations. Paid endpoints validate and deduct atomically; if the balance is insufficient, the request is rejected before the provider job starts (CLI exit code 4). Check the balance only when the user asks, gives a credit budget, or a large workflow needs budget planning.

This skill lists no prices because they change with provider routing and sales. Get the current price from `videodraft costs <model> [settings]` or the command's `--estimate` flag; both read live prices from the server and spend nothing. Never quote a price from memory or from older notes. For expensive work, estimate first, state the selected model/settings/cost, and get a go-ahead. This matters most for shot-image batches, long or high-resolution video, AI Production, and paid audio batches. Honor the user's confirmation preference for the session.

Kling voice creation has a small charge on the platform Fal account and is free with Fal BYOK. Preview it with `videodraft kling-voices create <sample> --name <name> --estimate`; the estimate does not create a voice or require consent confirmation. Actual creation requires `--confirm-consent`.

MiniMax H3 is billed per output second by resolution (768p by default). In reference mode the first 5 images are included and each additional image adds a charge. Reference video and reference audio are NOT billed.

MiniMax H3 Max is billed per output second at 480p or 768p (default), plus pooled reference tokens in reference mode: a free allowance, then a charge per 1,000 tokens, where an image is `(width x height) / 1024` tokens, a reference video is 2,886 tokens per second at 480p or 7,459 at 768p, and reference audio is about 2,121 per second. Use `--prompt-expansion-mode disabled|balanced|quality`; balanced is the default. Fal's provider safety checker is OFF by default and is not exposed in the app — only pass `--safety-checker true` if the user explicitly asks for it.

Wan 3.0 is billed per output second by resolution. Auto duration reserves the 30-second maximum and refunds the unused reserve after the provider reports the actual whole-second output length. Fal BYOK runs on the connected user key and charges zero VideoDraft credits.

HappyWan is billed per output second by resolution plus every input video second (reference clips and the edit or extend source) at the same rate; HappyWan Prime bills input video seconds at a lower rate than its output. Images and audio are free, and native audio does not change the price. Auto duration holds 45 seconds and refunds the unused seconds. Fal BYOK runs on the connected user key and charges zero VideoDraft credits.

PixVerse V7 is billed per output second by resolution, plus every reference video second at the same rate. Images and audio are free, and native audio does not change the price. Fal BYOK runs on the connected user key and charges zero VideoDraft credits.

Muse Video 2 is billed per output second, plus every input video second (reference clips and the edit or extend source, at most 30 seconds) at the same rate. Images and audio are free. Muse Image 2 is billed per image, the same at every size and with references. Fal BYOK runs both on the connected user key and charges zero VideoDraft credits.

Grok Imagine Video 1.5 is billed per output second by resolution, plus a small charge for each first-frame or reference image. Native audio is always generated.

`videodraft models image|video` lists the live image and video catalogs with supported inputs. Video entries are grouped as `generation`, `video_edit`, `motion_control`, `avatar_lipsync`, and `upscale`, and each reports the exact tool. Use `videodraft models video --category video_edit` to narrow the list. `videodraft models audio` lists Seed Audio, Google Lyria, and ElevenLabs audio/media tools, while `videodraft models voices` helps discover TTS voices. Consult them for capabilities; a supplied ElevenLabs voice ID does not need to appear in the voice catalog.

## Async jobs

Image/video generation is asynchronous: commands submit a job and **wait by default**, printing output URLs (and saving files with `--download`). Large downloaded images also get a downscaled copy in `previews/` next to them (the `preview` field / "inspect via preview" line in the output) — **look at the preview, deliver the original**; viewing full-resolution images bloats the chat permanently. In scripts/CI prefer explicit control:

```bash
JOB=$(videodraft generate image "..." --no-wait --json | jq -r .job_id)
videodraft wait "$JOB" --download "./outputs/{job_id}_{index}.{ext}" --json
```

For MANY jobs: submit each with `--no-wait`, collect ALL with one command — `videodraft wait <id1> <id2> ...` polls every job from one process with one batched request per tick. Do NOT spawn parallel `wait`/`generate --wait` processes for a batch.

If a wait times out, the job is still running server-side — `videodraft status <job_id>` later. Never re-submit just because a wait timed out (that double-spends credits). `wait` stops after 10 minutes by default, so pass `--wait-timeout 45m` for a 1080p `kling-4.5-preview` job.

Waits keep going through failed status checks for up to 5 minutes. Once a job has started, any error names its ID and the `videodraft wait` command that picks it up again (`details.job_id` and `details.resume_command` in `--json`): run that command, not the original one. If your shell stops long commands, submit with `--no-wait` and then run `videodraft wait`.

If the reply to a paid command itself is lost, the job may have started and may be charged. The CLI says so and never starts it twice by itself. Run the command the error names, such as `videodraft generations --type video` (MCP: the tool in `check_with`, usually `list_recent_generations`), and look for the job before you submit again. The same goes for a scene marked `submission_unresolved` in `failed_scenes` or `failed_segments`.

For completed Wan 3.0 jobs, MCP `check_generation_status` and CLI `status`/`wait --json` include `outputMetadata` with Fal's returned `seed`, `duration`, and `actual_prompt` when present. HappyWan and HappyWan Prime jobs include `duration`.

## AI Studio sessions

Standalone image/video/audio generations are filed into an AI Studio session in the web app. 3D assets use `assets 3d list/get` separately. You do not have to create an AI Studio session:

- **MCP hosts** (Claude Code, claude.ai, Codex, VideoDraft ADE): on 2025-era MCP the server mints an `Mcp-Session-Id` on `initialize`; your host echoes it, and this conversation's generations land in their own session. On stateless MCP (2026-07-28) hosts that send a conversation id (ChatGPT) get the same. Otherwise `name_current_ai_studio_session` returns `pass_session_id: true` with a `session_id`: pass that `session_id` to every later standalone generation in the conversation. Tool results echo the session as `ai_studio_session_id`.
- **CLI**: the same handshake runs once per (profile, server, working directory) and is cached for 12 idle hours, so everything generated from one directory shares one session. `videodraft sessions current` shows it; `videodraft sessions reset` starts a new one.
- Project generations (`--project <id>` / `project_id`) always go to that project's session.

Once you understand the creative task, name the current automatic session before the first standalone generation:

```bash
videodraft sessions name "Purple Seal Rescue Short"
```

Choose a concise, specific 3-6 word title for the intended work. Do not copy the client name, date, or exact chat title. Name it once: the operation creates the session with that title. If generation, a user, or an earlier agent created the session first, its existing name is preserved.

Apart from the `pass_session_id: true` case above, pass `--session <id>` / `session_id` only to **continue earlier work** or create an explicit separate group:

```bash
SESSION=$(videodraft sessions create "Fox brand explorations" --json | jq -r '.session.id')
videodraft generate image "a red fox in snow, cinematic" --session "$SESSION"
videodraft generations --session "$SESSION"          # what is in it
videodraft sessions list --name fox                  # find it again later
```

`VIDEODRAFT_SESSION=<id>` sets the default for every command (ignored when `--project` is given). While it is set, `sessions name` refuses to run because that command names the current automatic connection session, not the pinned override; unset it first or rename the pinned session in AI Studio. `VIDEODRAFT_SESSION_SCOPE=<label>` groups several directories into one connection session; `VIDEODRAFT_CLIENT_NAME=<host>` labels the fallback placeholder used when generation creates the session before `sessions name`; `VIDEODRAFT_NO_SESSION=1` disables the handshake. Generations that reach the server with no session at all fall back to the account-wide "Agent (MCP)" session; if you see work landing there, pass `--session` explicitly.

To look up a single Studio session, call `list_ai_studio_sessions` with `session_id`. Set `studio_only: true` for the same project list and visual assets as Studio. Pass the same `session_id` to `check_generation_status` to restrict an image or video poll to that session. With `update_ai_studio_session`, pass that session ID and either `name` to rename a session you own or `is_pinned` to change only your own pin.

## Generation history

Past work is queryable — reuse a previous setup instead of guessing. `videodraft generations` lists recent generations; scope with `--session <id>` or `--project <id>` (includes collaborators' rows in shared scopes; pass one, project wins), and filter with `--type`, `--model`, `--favorites`. `--full --json` returns each row's exact parameters (aspect ratio, resolution, duration, references) — the human table stays compact, so pair `--full` with `--json`. `videodraft generation <id>` prints one generation's complete recipe (prompt, input image, parameters, outputs); `--favorite` / `--unfavorite` stars it. `videodraft sessions list` shows AI Studio sessions (owned + shared) with `--name` search — take a session id from there to read its history.

## Free stock footage and photos

Pexels and Pixabay are wired in through `search_stock_media` / `import_stock_media` (`videodraft stock search "<query>"`, `videodraft stock import <ref>`). Both libraries are free, watermark-free and cost **zero credits**, so use stock for b-roll, establishing shots, backgrounds and ordinary real-world footage, and spend credits on the shots that must be specific: the product, the character, the scripted action.

```bash
videodraft stock search "city skyline night" --min-duration 5 --orientation landscape
URL=$(videodraft stock import pexels:video:35379336 --quality hd --json | jq -r .url)
```

- Always two steps. A search result's `preview_url` is a thumbnail for judging the shot; never place it on a timeline, attach it to a shot or send it to a model. `import_stock_media` copies the file onto the VideoDraft CDN and returns the URL every other surface accepts, including the native editor's `library_manage` import.
- `--quality hd` (default) caps video at 1080p; `4k` caps at 2160p, `best` takes the largest the provider has, `sd` suits rough cuts. Stills ignore quality and import at full size. Use `--orientation portrait` for 9:16, and `--min-resolution 1920` to drop anything below HD on its long edge.
- Photos come from Pexels. Pixabay contributes video only, because its full-size image host refuses server-side downloads.
- Credit the creator and link the provider page when you show results or deliver the finished work; both come back on every result. Skip clips that imply a person or brand endorses the product, and avoid recognisable logos in ads.
- Search and import are rate limited per user (30 searches and 15 imports a minute) and searches are cached for 24h, so a burst of searches while planning a montage is fine. Bulk downloading a stock library is prohibited by both providers. A note saying Pixabay was skipped means its provider budget for that minute is spent; the Pexels results still stand.

## Downloading from YouTube, Instagram, TikTok and other sites

VideoDraft ships no downloader. When the user asks to pull a video from YouTube, Instagram, TikTok, X, LinkedIn or anywhere else, `yt-dlp` on the user's own machine does the work. Check for it with `command -v yt-dlp` before promising anything.

**Present:** pin the format. On its defaults yt-dlp takes the best stream, usually VP9 or AV1 in WebM, which the native editor's import rejects (mp4, mov and m4v only). This returns one pre-muxed H.264 + AAC MP4 and needs no ffmpeg:

```bash
yt-dlp -f "b[ext=mp4]" -o "media/%(title)s.%(ext)s" "<url>"
```

**Missing:** say so in one line, then offer `brew install yt-dlp` only where `brew` exists, and only after asking. With no Homebrew, say the tool is unavailable and stop.

- Never install Homebrew, never `sudo`, never write to `/usr/local/bin` or `/opt`, never pipe a script into a shell.
- `ffmpeg` is optional, matters only above 720p, and the selector above never needs it.
- Auth-gated content needs `--cookies-from-browser`; raise it only after a download fails on auth.
- Fetch only what was asked for, never a channel, playlist or back catalogue.

## Local files and reference images

Reference inputs must be public URLs. The CLI uploads local files automatically wherever a URL is expected (`--ref photo.jpg`, `--start-image frame.png`), or explicitly:

```bash
URL=$(videodraft upload ./product.png --json | jq -r .url)
```

Never silently drop a reference you couldn't upload — stop and tell the user. Never upload a user's file to a third-party host.

When the user attaches media for a native production, import actual footage into the editor by default. For hosted generation/storyboarding, classify each item before acting: a recurring **visual asset** (character/product/location/style), actual **footage to place as shots**, or **inspiration only**. See [references/pipeline.md](references/pipeline.md) for the hosted role mapping.

## Showing media to the user

Generated media is **not** displayed in the chat automatically — you decide what to show. To preview an asset inline, save it locally (use `--download` so it lands under `media/`) and reference its **local path** as a Markdown link with a **leading `./`**:

```
[ferrari shot](./media/ferrari_01.png)     ← image card
[the clip](./media/clip.mp4)               ← video player
[voiceover](./media/vo.mp3)                ← audio player
```

Put the Markdown link **in your message text** — video and audio embed exactly like images. Do **not** use `SendUserFile` (or other file-send tools) to display media: that renders inside a collapsible tool card and gets buried in the tool list. The Markdown link in your prose is what produces the inline card.

Use the path you saved to: a **workspace-relative** path (`./media/clip.mp4`, or `./<any-folder>/clip.mp4` — any folder in the workspace works), or the **absolute** path for a file outside the workspace (e.g. `/Users/you/Desktop/clip.mp4` or another workspace's path). Both render. Show the finished results worth showing (and only those — not every intermediate job). A bare CDN URL or a JSON dump of output URLs does **not** render; the local-path Markdown link is what produces an inline card.

## Native-first VideoDraft ADE pipeline (idea → MP4)

When `videodraft_editor` is present and no chosen app or existing external project takes precedence:

1. Generate or source the script, storyboard, shot images, clips, voiceovers, music, and other assets through the cloud CLI/MCP as needed.
2. Call native `project_manage` (`project`, action `open` or `create`) to open or create the `.vdproject`.
3. Call native `library_manage` `import`, wait for imports to become ready, then assemble and refine the timeline with `edit_apply` recipes.
4. Call native `delivery_manage` `submit` and use its `jobs` operation for progress and results.

Do not run the hosted production or export steps in this path unless the user explicitly asks for a web production.

## Hosted fallback pipeline (idea → MP4)

Use this when the user explicitly requests the hosted web workflow, or there is NO native editor
and no external app is selected. The native surface is not only the injected `videodraft_editor` MCP: a `videodraft-editor`
executable on PATH is the same editor reached through its terminal bridge, and
[references/editor.md](references/editor.md) covers driving it that way. Treating a missing MCP as
"no editor" sends sessions that have the binary into hosted production for no reason.

```bash
videodraft create "<idea>" --ar 9:16            # project: script → visual assets → storyboard
videodraft shots <project_id> --grid --estimate # cost preview, confirm with user
videodraft shots <project_id> --grid            # batch shot images (waits, writes onto shot cards)
videodraft produce <project_id>                 # voiceovers + captions + production timeline
videodraft export <project_id> --download final.mp4
```

Optional between produce and export: per-shot motion clips (`videodraft generate video ... --project <id>` then place it with `videodraft attach <project> --scene N --shot M --media <url|file> --type video --duration <s>`), music (`videodraft generate music "..." --attach <project_id>`), and standalone audio assets (`generate audio`, `generate sound-effect`, `generate dialogue`, `generate voice-changer`, `generate dub`). Details, per-step tools and editing rules: [references/pipeline.md](references/pipeline.md).

## Avatar and talking-head videos (both surfaces)

Avatar generation is cloud-only, so this applies whether or not `videodraft_editor` is present. Generate the avatar in the cloud; when a larger edit is requested, import the rendered clip into the selected editing app (the native editor by default) and cut it like any other footage.

Avatar/talking-head videos use dedicated commands. For a reusable managed avatar, obtain or generate a clear portrait → `videodraft avatar script` when needed → `videodraft avatar create` → `videodraft avatar render --resolution 720p`. For a one-off portrait, use `videodraft avatar fabric <portrait> --text "..."` or `--audio <file>`, or `videodraft avatar h3-lipsync <portrait> --audio <file>` for a short high-resolution clip from existing audio. For an existing video plus replacement audio, use `videodraft avatar lipsync <video> --audio <file>`. Managed script/creation is bundled/free; direct Fabric, H3 Max Lip Sync, Sync, the managed Fabric render, and optional portrait generation/upscaling are paid. Confirm expensive steps first.

## Working with hosted project data

A hosted project is one JSON blob (script, storyboard scenes, shot cards, visual assets, production timeline). To inspect: `videodraft projects get <id>`. To edit: fetch `--raw`, modify, then `videodraft call update_project` — objects deep-merge, **arrays replace wholesale** (send the complete `storyboard.scenes` array to change one scene). Snapshot first with `videodraft checkpoint create <id>` before risky edits. Schema reference: `videodraft call get_project_schema`. This does not replace the chosen app's project or the native editor's `.vdproject` for the production itself.

## More

- [references/pipeline.md](references/pipeline.md) — hosted fallback data model and production workflow
- [references/editor.md](references/editor.md) — native headless editor routing, project selection, import, timeline edits, verification, and export
- [references/models.md](references/models.md) — choosing image/video models, pricing patterns, voices and styles
- [references/examples.md](references/examples.md) — recipes: batch product videos from a CSV, talking-head from a script, changelog video in CI
- [references/cloud-render.md](references/cloud-render.md): Cloud render commands, flags, exit codes, cost and the MCP flow
- [references/cloud-sessions.md](references/cloud-sessions.md): Cloud sessions, a GPU machine to work on: when to use one, commands, the machine, files and storage
- [references/drive.md](references/drive.md): Drive, the user's private folders: commands, conflict copies, the trash, and the MCP flow
