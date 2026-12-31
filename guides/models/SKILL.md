---
name: videodraft-models
description: What each VideoDraft model can do, its settings, voices, styles and price. Use to compare models, check a limit before a paid job, find a voice or a style, or quote a cost.
---

# Models: limits, voices, styles and prices

Read the live catalog, not a list from memory: models change every week. Everything here is free to read.

<!-- commands: models -->

**Catalog and prices**

- `models image`: Image models
- `models video`, `models`: Video models
- `models audio`: Audio models
- `models 3d`: 3D models
- `costs`: What it costs
- `generate 3d`, `rig 3d`: What a 3D model costs

<!-- /commands -->

```bash
videodraft models image --json     # every image model + inputs (aspect ratios, resolutions, max refs)
videodraft models video --json     # every video model + inputs + per-second pricing metadata
videodraft models audio --json     # standalone audio/media models + pricing inputs
videodraft models voices --json    # TTS voices
videodraft models styles --json    # visual style presets
```

`models image` and `models video` say what each model takes and which command runs it. Video models are grouped: `generation`, `video_edit`, `motion_control`, `avatar_lipsync` and `upscale`. `videodraft models video --category video_edit` lists every model that can edit a clip, also those that edit through `generate video`. `models audio` lists Seed Audio, Google Lyria and the ElevenLabs tools. A voice ID the user gives doesn't have to be in the voice list.

## Pick a model

1. The user named a model: use it, never substitute.
2. Otherwise pick a **Tier 1** model from the inputs, length, sound, quality, speed and cost, and pass it with `--model`.
3. **Tier 2** only when no Tier 1 model supports the request, and say why. Never on your own for price, speed, novelty or variety.

Tier 1: images `nano-banana-3`, `nano-banana-2.1`, `nano-banana-2`, `nano-banana-pro`, `nano-banana-2-lite`, `gpt-image-2.6-flare`, `gpt-image-2.6-sunburst`, `muse-image-2` (never the default), and `recraft-v4` for vector/SVG only; videos `gemini-omni-1.2-flash`, `seedance-2.6`, `happy-wan` (single takes past 30s, never the default), `seedance-2.6-flash` (low-cost Seedance), `seedance-2`, `kling-4.5-preview`, `kling-3.0`, `kling-o3`, `muse-video-2` (never the default), `flux-3.1`, `minimax-h3-max`, `magi-2` (last); video edits `gemini-omni-1.2-flash`; talking-head portraits `veed-fabric`, `minimax-h3-max-lipsync`; motion transfer `kling-v3-motion-control`; audio ElevenLabs for speech tools, `lyria-4` for music, `elevenlabs-music-v2.5` for music under 45s or at an exact length.

Tier 2 is every other catalog model (`seedance-2.5`, `wan-3.0`, `flux-3-image`, `minimax-h3`, `kling-4.0`, `kling-4.0-flash`, `kling-v3-turbo`, `kling-2.6-pro`, `grok-imagine-video-1.5`, `happy-horse`, `happy-wan-prime`, `flux-3-max`, `pixverse-v7`, Veo 3.1, Seedream, Grok Imagine images, FLUX images, `sync-lipsync-2` and the rest). All of them stay available by name. Real Tier 2-only jobs: a Seedance draft, or a seeded 480p take past 15s with more references than `seedance-2.6-flash` allows (`seedance-2.5`), document or web-page references (`wan-3.0`), multi-prompt shots past 15s or Kling elements beside reference videos (`kling-4.0`), a single take past 45s (`pixverse-v7`, up to 60s), re-syncing existing footage (`sync-lipsync-2`).

Every `videodraft models image|video|audio --json` entry carries `tier` (1 or 2) plus `recommended` / `recommended_for`, and the top-level `recommended` array is Tier 1, best first. That catalog beats this page when they disagree. The CLI and the server are released separately: a server that doesn't have one of these models yet answers with an error and charges nothing, so tell the user and offer a model from its catalog.

The live catalogs show discoverable models. Historical IDs remain valid for explicit requests and recreating saved generations, subject to provider availability. Do not pick a hidden model unless the user explicitly requests it.

What each model is good at: `videodraft skills show generate <model id>`.

## Check before you pay

- Each model's `inputs` block is authoritative: supported `aspect_ratios`, `resolutions`, `quality_options`, `start_frame`/`end_frame`, `max_reference_images/videos/audio`, `multi_prompt`, `audio_toggle`. Passing an unsupported input fails with a clear error: check first, don't trial-and-error paid calls.

## What it costs

This guide lists no prices because they change with provider routing and sales. Get the current price from `videodraft costs <model> [settings]` or the command's `--estimate` flag; both read live prices from the server and spend nothing. Never quote a price from memory. What each kind of job is billed on:

- Images: per image (x `--num`). Matrix-priced models (GPT Image, Nano Banana 3, 2.1 and Pro, Seedream v5 Pro, Ideogram 4.6, Grok Imagine 2.0) vary by resolution and/or quality (Nano Banana 3 and 2.1 thinking and web search are free; Nano Banana 3 background and video references are free too); Grok Imagine 2.0 also charges per reference image (up to 3). Muse Image 2 costs the same at every size, with or without references.
- Video: per output second; the rate depends on model, resolution, quality and native audio on/off.
- Gemini Omni 1.2 Flash: per output second by resolution (720p default). Extend appends an explicit 3-10 seconds to a 1-30s source, whether uploaded or resolved from a prior interaction; 40 seconds total is reachable only while the source stays at or under 30s. Fal BYOK generation, basic source edits and extensions cost zero VideoDraft credits; interaction-ID continuation and separate edit/extend references are unavailable under Fal BYOK; uploaded-source extension is supported.
- MiniMax H3: per output second by resolution (768p default). The first 5 reference images are included, then each additional image adds a charge. Reference video and reference audio are NOT billed.
- MiniMax H3 Max: per output second at 480p or 768p (default), plus pooled reference tokens: a free allowance, then a charge per 1,000 tokens. An image is `(width x height) / 1024` tokens; a reference video is 2,886 tokens per second at 480p or 7,459 at 768p; reference audio is about 2,121 per second. Pass `--ref-audio-seconds` for an exact estimate with audio references. The server measures each reference image, so a quote that assumes 1024x1024 is a floor.
- Wan 3.0: per output second by resolution. Auto duration reserves 30 seconds and reconciles unused credits from the provider-reported output duration. Fal BYOK charges zero VideoDraft credits.
- HappyWan: per output second by resolution, plus every input video second (reference clips and the edit or extend source) at the same rate. An edit's output is as long as its source, so an edit bills the source twice plus any reference clips. Images and audio are free, and native audio does not change the price. Auto duration holds 45 seconds and refunds the unused seconds. Fal BYOK charges zero VideoDraft credits.
- HappyWan Prime: billed the same way, at about 40% more per output second; input video seconds cost less than its output rate.
- PixVerse V7: per output second by resolution, plus every reference video second at the same rate, added together and rounded up to a whole second. Images and audio are free, and native audio does not change the price. Fal BYOK charges zero VideoDraft credits.
- Muse Video 2: per output second, plus every input video second (reference clips and the edit or extend source, at most 30) at the same rate. Images and audio are free, and sound is always included. Fal BYOK charges zero VideoDraft credits.
- Grok Imagine Video 1.5: per output second by resolution, plus a small charge for each first-frame or reference image. Native generated audio is part of every output.
- Kling: per output second by tier and audio; voice control costs more. Kling 4.5 Preview: per output second by resolution. A 480p draft is the cheapest, and its 1080p final is charged again at the full 1080p rate.
- Seedance 2.0, 2.5, 2.6 and 2.6 Flash use one rate per quality and resolution, and bill reference video seconds alongside the output, with a minimum: never less than the output length divided by 0.6, so a 5s clip with a 2-4s reference bills 9 seconds. Pass `--ref-video-seconds` for an exact quote.
- Shot-image batches: one image per shot (+1 grid image per scene in `--grid` mode): the largest single spend in the pipeline.
- VEED Fabric avatar renders: per second, one rate. Avatar creation and its speech are bundled/free; only optional portrait generation/upscaling adds cost before the render.
- Direct VEED Fabric: per second. Audio mode has one rate; text mode depends on the resolution.
- MiniMax H3 Max Lip Sync: per output second by resolution (768P default). The video runs as long as the audio (at least 5s; only the first 14.8s is used; trim a longer M4A first), billed on the server-measured length rounded up, so at most 15 seconds. Use MP3, WAV, M4A (AAC), or AAC audio; other formats run only on the user's own Fal key.
- Sync Labs Lipsync 2: per verified audio second.
- Voiceover TTS: per character. ElevenLabs Turbo (Eleven v4 Turbo) costs less than Standard (Eleven v4), and cloned `custom-*` voices cost more; this applies to standalone voiceovers AND per-scene narration during `produce`. Quote Turbo with model id `voiceover-turbo` (CLI: `costs voiceover --mode turbo`) and cloned voices with `voiceover-cloned`. Silent tracks are free. Voice cloning itself is a flat fee per clone.
- Lyria music: one flat price per song at any length (Lyria 4, 3.5, Clip and legacy Pro differ), and a Lyria 4 edit costs the same as a new song. Fal BYOK runs Lyria 3.5 or older at zero VideoDraft credits.
- Seed Audio 1.5: per actual output minute, prorated and rounded up to a whole credit. VideoDraft reserves the maximum charge and refunds the unused portion after generation. Fal BYOK is free.
- ElevenLabs audio: sound effects are per second, dialogue is per character, music/voice-changer/dubbing are per started minute; estimate a composition plan with its total length. Voice changer and dubbing reject source media above 300s in the current synchronous flow.
- xAI bills refused requests, so failed Grok generations are not refunded.
- Upscales: priced by output size, mode, and (video) duration/fps; see `videodraft skills show generate image upscale` and `videodraft skills show generate edit upscale`.

Don't check `videodraft credits` before each job. A job the balance doesn't cover is refused before it starts (exit code 4). Look at the balance when the user asks, gives a budget, or plans something big. For expensive work say the model, the settings and the price, and get a go-ahead: shot pictures for a whole storyboard, long or high-resolution video, AI Production, long audio batches. Keep to what the user said about asking in this session.

## Quote examples

```bash
videodraft costs gemini-omni-1.2-flash --type video --duration 8 --resolution 720p --audio
videodraft costs topaz-upscale-video --type video --duration 10 --width 1920 --height 1080 --resolution 4k --mode generative
videodraft costs topaz-upscale --type image --width 2048 --height 2048 --scale 2x
videodraft costs topaz-interpolate-video --type video --duration 10 --width 1920 --height 1080 --fps 60 --topaz-model Apollo
videodraft costs minimax-h3 --type video --duration 10 --resolution 2K --ref-images 7
videodraft costs minimax-h3-max --type video --duration 10 --resolution 768p --ref-images 2
videodraft costs flux-3.1 --type video --duration 8 --resolution 1080p --quality fast # add --ref-images 1 (any reference) for the reference rate
videodraft costs flux-3-max --type video --duration 5 --resolution 720p
videodraft costs magi-2 --type video --duration 10 # 1080p with audio; references are free
videodraft costs kling-4.5-preview --type video --duration 10 # 1080p; add --resolution 480p for a draft, --ref-images <n> for reference images
videodraft finalize-draft <draft_id> --estimate # the 1080p final of a finished draft
videodraft costs kling-4.0 --type video --duration 10 --resolution 1080p --ref-video-seconds 6
videodraft costs kling-4.0-video-edit --type video --resolution 720p --ref-video-seconds 12 # source length; output matches it
videodraft costs kling-4.0-flash --type video --duration 10 --ref-video-seconds 6
videodraft costs kling-4.0-flash-video-edit --type video --ref-video-seconds 12 # source length; output matches it
videodraft costs happy-wan --type video --duration 20 --resolution 720p --ref-video-seconds 5 # 20s output plus a 5s reference clip
videodraft costs happy-wan --type video --duration 6 --ref-video-seconds 9 # edit of a 6s source with a 3s reference clip: output = source length, input = source + refs
videodraft costs happy-wan-prime --type video --duration 20 --resolution 720p --ref-video-seconds 5 # same job on the faster tier
videodraft costs pixverse-v7 --type video --duration 60 --resolution 720p # one 60s take
videodraft costs pixverse-v7 --type video --duration 10 --resolution 1080p --ref-video-seconds 6 # 10s output plus a 6s reference clip
videodraft costs muse-video-2 --type video --duration 10 --ref-video-seconds 8 # 10s output plus 8s of input video (source or reference clips)
videodraft costs muse-image-2 --type image --num 4 # every size costs the same
videodraft costs grok-imagine-video-1.5 --type video --duration 8 --resolution 720p --ref-images 4
videodraft costs seedance-2 --type video --duration 15 --resolution 720p --quality standard --audio
videodraft costs seedance-2.6 --type video --duration 10 --resolution 1080p --ref-video-seconds 8 # 10s output plus 8s of reference clips
videodraft costs seedance-2.6-flash --type video --duration 10 --resolution 480p
videodraft costs grok-imagine-2.0 --type image --resolution 2K --quality medium --num 2
videodraft costs elevenlabs-dubbing --type audio --duration 60
videodraft costs seed-audio-1.5 --type audio --duration 60 # scenario only; model controls actual length
videodraft costs lyria-4 --type audio # per song, and the same for an edit
videodraft costs elevenlabs-dialogue --type audio --chars 350
videodraft costs voiceover --type audio --chars 800    # TTS, per character
videodraft costs voiceover --type audio --chars 800 --mode turbo # ElevenLabs Turbo, cheaper per character
videodraft generate video "..." --model gemini-omni-1.2-flash --estimate # same quote, inline
videodraft generate video "..." --model minimax-h3-max --duration 8 --resolution 768p --prompt-expansion-mode balanced
```
