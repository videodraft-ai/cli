# Recipes

Working patterns for common asks. All assume auth (`videodraft login` once, or `VIDEODRAFT_API_KEY` in the environment) and use `--json` for parsing.

Inside VideoDraft ADE, use these recipes for asset generation and optional script/storyboard stages.
Honor the chosen app, existing project and `<creative_routes>` as described in SKILL.md. Hand the
results to that app for production and export ONLY when the user asked for a composed production;
the native editor is the default when available and no other app takes precedence. A standalone
output, such as the batch product clips in recipe 1 or the upscale in recipe 7, is finished when
generated. Recipes below that call `videodraft produce` or `videodraft export` are hosted fallbacks
only. Use them when explicitly requested, or when the native editor is unavailable and no external
app is selected. Do not switch an external-app request to a hosted or native production silently.

## 1. Batch product videos from a CSV

One 9:16 product clip per row of `products.csv` (`name,image_url,tagline`):

```bash
#!/usr/bin/env bash
set -euo pipefail
mkdir -p outputs

while IFS=, read -r name image tagline; do
  job=$(videodraft generate video \
    "Premium product shot of ${name}: ${tagline}. Slow orbit, studio lighting." \
    --model gemini-omni-1.2-flash --ar 9:16 --duration 6 \
    --start-image "$image" \
    --no-wait --json | jq -r .job_id)
  echo "$name,$job" >> outputs/jobs.csv
done < <(tail -n +2 products.csv)

# Collect ALL results with ONE process (batched polling — one request per tick)
videodraft wait $(cut -d, -f2 outputs/jobs.csv) \
  --download "outputs/{job_id}_{index}.{ext}" --json > outputs/results.json
# map job ids back to product names via outputs/jobs.csv
```

Submit-then-collect parallelizes server-side generation; the single multi-id `wait` keeps it to one local process and one batched poll request per tick no matter how many jobs. Gemini Omni 1.2 Flash is selected because these are six-second first-frame product clips. Estimate first: `videodraft costs gemini-omni-1.2-flash --type video --duration 6 --resolution 720p --audio` × rows, and confirm with the user.

Extend an uploaded clip or conversationally edit an official Google interaction with Gemini Omni 1.2 Flash:

Each extension appends 3-10 seconds at the end. Edit and extend accept EXACTLY ONE input video, so `--ref-video` cannot accompany `--source-video` or `--previous-interaction-id`; only `--ref` images can. New dialogue is allowed only when the source video is silent, so a chain of spoken beats must carry its speech in the first turn. A continuation is submitted as the prior turn's output, so 40 seconds total is reachable only by extending from a source of 30s or less, and a ladder dead-ends past 30s.

```bash
# Google uploaded-video extension. Up to two reference images are allowed; reference videos are not.
videodraft generate video --model gemini-omni-1.2-flash \
  --source-video ./ending.mp4 --ref ./wardrobe.png \
  --extend --duration 6 --resolution 1080p \
  --download ./media/extended.mp4

# Conversational edit from the interaction_id of an earlier generation. Add --extend to lengthen instead.
videodraft generate video --model gemini-omni-1.2-flash \
  --previous-interaction-id "$INTERACTION_ID" \
  --resolution 720p \
  --download ./media/continued.mp4
```

Fal BYOK supports the currently callable Gemini Omni 1.2 generation, basic source-edit and source-extension endpoints at zero VideoDraft credits. Its published callable v1.2 endpoints support uploaded-source extension, but not Google interaction IDs or separate edit/extend references. Do not infer a Fal route or retry on paid Google while Fal BYOK is active.

## 2. Hosted full marketing video from one idea (fallback)

```bash
videodraft create "30-second launch video for Solace, a sleep-tracking ring. Calm, premium, dark palette." \
  --ar 9:16 --style cinematic --json > project.json
PROJECT=$(jq -r .project_id project.json)

videodraft shots "$PROJECT" --grid --estimate          # show the user the cost; get a go-ahead
videodraft shots "$PROJECT" --grid
videodraft produce "$PROJECT"
videodraft generate music "minimal ambient, warm pads, 60 BPM" --attach "$PROJECT"
videodraft generate audio "A warm narrator, using the voice in reference audio 1, says: 'Welcome back.' Soft piano under the line." --ref-audio ./narrator.wav --format wav --download ./intro.wav
videodraft export "$PROJECT" --download solace-launch.mp4
```

Use this complete hosted path only when the user requested a web project, or the native editor is unavailable and no external app is selected. Otherwise stop after the storyboard/assets and finish in the selected editing app; for the default native `.vdproject`, export with `delivery_manage`. The hosted project stays editable at the URL in `project.json` (`.urls`).

## 3. Talking-head (avatar) video

When the user has no portrait, generate a clear front-facing avatar image first. Skip this step when they supplied one or an existing character should be reused.

```bash
videodraft generate image \
  "Front-facing head-and-shoulders portrait of a friendly coffee expert, direct eye contact, natural expression, clean studio background" \
  --model nano-banana-3 --ar 9:16 --download ./media/avatar.png

SCRIPT=$(videodraft avatar script "why our espresso subscription saves you money" --style ad-style --json | jq -r .script)
AVATAR=$(videodraft avatar create ./media/avatar.png --script "$SCRIPT" --voice elevenlabs-kPzsL2i3teMYv0FxEYQ6 --ar 9:16 --json | jq -r .avatar_video_id)
videodraft avatar render "$AVATAR" --resolution 720p   # VEED Fabric paid step; check the cost first with --estimate
```

`avatar script` and `avatar create` (including speech) are bundled/free. In this example only the optional portrait generation and Fabric render spend credits.

If the portrait is low resolution, enhance it before `avatar create`:

```bash
videodraft upscale image ./founder-small.jpg --scale 2x --download ./media/founder-upscaled.png
```

For a one-off portrait animation without creating a managed avatar record:

```bash
videodraft avatar fabric ./founder.jpg \
  --text "Welcome to the weekly product update." \
  --voice-description "warm, confident American presenter" \
  --resolution 720p --download ./media/presenter.mp4
```

For a short, sharp clip from speech or a song the user already has (5-14.8s of audio is used):

```bash
videodraft avatar h3-lipsync ./singer.png --audio ./chorus.mp3 \
  --resolution 1080P --audio-duration 12 --estimate
videodraft avatar h3-lipsync ./singer.png --audio ./chorus.mp3 \
  --resolution 1080P --download ./media/singer-lipsync.mp4
```

When the user already has both the video and replacement speech:

```bash
videodraft avatar lipsync ./presenter.mp4 \
  --audio ./localized-voiceover.mp3 \
  --sync-mode loop --download ./media/presenter-localized.mp4
```

Edit an existing video with a dedicated edit model. Image references in the Gemini example require Google; Fal BYOK source edits accept no additional reference media:

```bash
videodraft models video --category video_edit
videodraft edit video ./product-demo.mp4 \
  "Preserve the product and camera motion, and match the reference lighting" \
  --model gemini-omni-1.2-flash --ref ./evening-style.jpg \
  --resolution 1080p \
  --download ./media/product-demo-reframed.mp4

videodraft edit video ./product-demo.mp4 \
  "Turn the room into a warm evening scene while preserving the product and camera motion" \
  --model kling-o3-video-ref-edit --ref ./evening-style.jpg \
  --preserve-audio --download ./media/product-demo-evening.mp4
```

Transfer motion from a reference clip onto a character image:

```bash
videodraft edit motion ./character.png \
  "Apply the dancer's movement to this character while preserving identity" \
  --motion-video ./dance-reference.mp4 \
  --model kling-v3-motion-control --quality pro \
  --download ./media/character-dance.mp4
```

## 4. Hosted changelog video in CI

In a GitHub Action with `VIDEODRAFT_API_KEY` set as a secret:

```bash
NOTES=$(git log --oneline v1.2.0..HEAD | head -20)
videodraft create "Weekly product update video. Energetic, 20 seconds. Changes: ${NOTES}" --ar 16:9 --json > p.json
PROJECT=$(jq -r .project_id p.json)
videodraft shots "$PROJECT" && videodraft produce "$PROJECT"
videodraft export "$PROJECT" --download changelog.mp4 --wait-timeout 30m
```

## 5. Variations and picking a winner

```bash
videodraft generate image "logo concept: minimalist fox, geometric" --num 4 --download "./concepts/{job_id}_{index}.{ext}" --json
# Show all 4 to the user; regenerate the chosen one at higher res:
videodraft generate image "<same prompt>" --model nano-banana-pro --resolution 4K
```

For a cutout to layer over other footage, ask Nano Banana 3 for a transparent background (a PNG with alpha):

```bash
videodraft generate image "matte black espresso grinder, product shot" \
  --model nano-banana-3 --background transparent --download ./media/grinder.png
```

## 6. Reaching tools without a curated command

```bash
videodraft tools list --json | jq -r '.[].name'
videodraft tools schema attach_media_to_shot --json
videodraft call attach_media_to_shot --args '{"project_id":"...","scene_index":0,"shot_index":1,"media_url":"https://...","media_type":"video","duration_seconds":6}'
```

Anything the hosted VideoDraft MCP exposes, including character studio, product studio, and hosted project data, is reachable this way even before it gets a curated command. Native `.vdproject` editing uses the separate `videodraft_editor` MCP described in SKILL.md.

## 7. Enhance an existing asset without changing it

```bash
# Light image cleanup, no enlargement
videodraft upscale image ./poster.png --scale 1x --download ./media/poster-enhanced.png

# General image and video enlargement
videodraft upscale image ./frame.png --scale 2x --download ./media/frame-2x.png
videodraft upscale video ./clip.mp4 --resolution 1080p --download ./media/clip-1080p.mp4

# Rebuild detail in a tiny/blurry source (generative), or reimagine it (creative)
videodraft upscale image ./tiny.jpg --scale 4x --mode generative --model "Wonder 3.5" --download ./media/tiny-4x.png
videodraft upscale video ./ai-clip.mp4 --resolution 4k --mode generative --download ./media/ai-clip-4k.mp4

# Smoother motion or slow motion (resolution unchanged)
videodraft interpolate ./clip.mp4 --fps 60 --download ./media/clip-60fps.mp4
videodraft interpolate ./clip.mp4 --model Chronos --slowdown 4 --download ./media/clip-slowmo.mp4
```

Use these when the content is correct and only quality or resolution needs improvement. If the poster text, composition, subject, or motion is wrong, edit or regenerate instead.
