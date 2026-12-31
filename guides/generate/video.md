# Video: choosing a model, speech, frames, references

## Pick a video model

1. The user named one: use it. 2. Otherwise a Tier 1 model that takes the inputs, length and size, in this order: `gemini-omni-1.2-flash`, `seedance-2.6`, `happy-wan`, `seedance-2.6-flash`, `seedance-2`, `kling-4.5-preview`, `kling-3.0`, `kling-o3`, `muse-video-2`, `flux-3.1`, `minimax-h3-max`, `magi-2`. 3. Tier 2 only when none of them can do it, and say why.

| Need | Model |
| --- | --- |
| Most clips of 3 to 15s, also with first and last frame up to 10s | `gemini-omni-1.2-flash` |
| 16 to 30s, many references, or a voice from an audio clip alone | `seedance-2.6` |
| The same, cheaper, or 480p | `seedance-2.6-flash` |
| 31 to 45s in one take, an end frame without a start frame, editing or extending 2 to 45s | `happy-wan` |
| First and last frame over 10s, or quality steps with mixed references | `seedance-2` |
| Kling, from a prompt, a start frame or up to 9 pictures, up to 45s | `kling-4.5-preview` |
| Several shots in one clip, people and objects with their own pictures and voices, 4K | `kling-o3`, `kling-3.0` |
| Low-cost 720p clips, edits and extensions with sound | `muse-video-2` |
| 5 to 20s up to 4K from text, one frame or a few references | `flux-3.1` |
| Inexpensive pass or draft at 480p or 768p with sound | `minimax-h3-max` |
| Low-cost 1080p with sound, when nothing above fits | `magi-2` |
| 46 to 60s in one take (Tier 2) | `pixverse-v7` |
| Timed keyframes (Tier 2) | `flux-3-max` |
| A document or web page as reference (Tier 2) | `wan-3.0` |
| Several shots past 15s, or elements beside reference videos (Tier 2) | `kling-4.0` |
| A Seedance draft, or a seeded 480p take past 15s with many references (Tier 2) | `seedance-2.5` |

Everything about one model: `videodraft skills show generate <model id>`. Live limits: `videodraft models video --json`.

**No `--model` on `generate video`:** the server runs `gemini-omni-1.2-flash`, or the first Tier 1 model that takes every input, the length and the settings (`seedance-2.6` for 16-30s, `happy-wan` for 31-45s), then `pixverse-v7` for one take up to 60s. `--estimate` prices the same model, and `model_note` in the result says which one ran and why.

## Speech in a video

**Speech in video:** write the dialogue in the video prompt. `gemini-omni-1.2-flash`, `seedance-2.6`, `seedance-2.6-flash`, `seedance-2`, `kling-3.0` and `kling-o3` speak it natively. For a specific voice add a Seedance reference audio clip (`--ref-audio`) or a Kling bound voice. Do not plan silent video + TTS + lip-sync. Lip-sync tools are only for a portrait presenter talking to camera, or for re-syncing footage that already exists. Off-screen narration and voiceover are unaffected: keep using `generate voiceover` for those.

- A presenter who talks to the camera from a portrait is another job: `videodraft skills show generate avatar`.
- New speech for footage that exists already: `videodraft avatar lipsync`.

## First and last frame

- First and last frame control: every Tier 1 video model except Muse Video 2 and FLUX 3.1 supports it (Gemini Omni 1.2 Flash, Seedance, Kling 4.5 Preview, Kling O3, Kling 3.0, MiniMax H3 Max, MAGI-2); those two take a start frame only. For an end frame without a start frame, use HappyWan. For Gemini, every start/end frame counts toward the 10-image total, leaving up to 9 references with a start frame or 8 with both frames.
- Gemini makes at most 10s with both frames. For 11 to 15s with both, take another Tier 1 model.

## References: pictures, clips and sounds

- Reference inputs: `--ref <img>` (images, including up to 10 total for Gemini Omni 1.2 Flash and Wan 3.0, 7 for Grok 1.5, 20 for Muse Video 2, 30 for Seedance 2.6, 10 for Seedance 2.6 Flash, and 50 for HappyWan), `--source-video <v>` (Gemini, HappyWan or Muse Video 2 edit/extension source), `--ref-video <v>` (up to 3 creative videos <=15s each for Gemini Omni 1.2 Flash; also Wan 3.0, HappyWan, Muse Video 2, MiniMax H3, MiniMax H3 Max, and Seedance 2.0, 2.5, 2.6 and 2.6 Flash), `--ref-audio <a>` (Wan 3.0, HappyWan, Muse Video 2, MiniMax H3, MiniMax H3 Max, and Seedance 2.0, 2.5, 2.6 and 2.6 Flash), and `--element '<json>'` or `--element @elements.json` for Kling V3/O3. For an exact Seedance 2.x reference-video `--estimate`, add `--ref-video-seconds <combined-seconds>`; Seedance bills input seconds alongside output. HappyWan and Muse Video 2 bill every input video second, the source included; for an exact `--estimate` add `--source-seconds <source length>` and `--ref-video-seconds <reference clips combined>`. Wan 3.0 and MiniMax H3 do not bill input reference seconds; MiniMax H3 Max bills them as pooled reference tokens. The CLI uploads local media references and every structured element without flattening the source/reference roles. `--segment "<prompt>:<seconds>"` (repeatable) drives Kling 3.0, Kling 3.0 Turbo, and O3 multi-prompt generation. Use 1-6 segments of 1-15 whole seconds each, with 3-15 seconds total. `generate image --video-ref` is the one video reference that `nano-banana-3`, `nano-banana-2.1` and `nano-banana-2` take.
- Video supplied as a creative reference: Gemini Omni 1.2 Flash accepts up to 3 videos of at most 15 seconds each, including mixed image and video input. Creative video references are accepted on `--video-task generate` ONLY: edit and extend take exactly one input video, so `--ref-video` cannot accompany `--source-video` or `--previous-interaction-id`. Use Seedance 2.6 for more or longer video/audio references, or Seedance 2.0 when quality-tier control matters.
- MiniMax H3 and H3 Max reference mode and first-plus-last-frame mode are separate. Audio cannot be the only reference. Address references as `Image 1`, `Video 1`, and `Audio 1` in array order.
- Seedance reference mode and first-plus-last-frame mode are separate. Do not promise reference video/audio plus a last frame in one generation.
- The top-level prompt is OPTIONAL for Gemini Omni 1.2 Flash media-input or continuation calls, Wan 3.0 frame/reference modes, `generate video` with multi-prompt models, and Kling 3.0 Turbo (`--model kling-v3-turbo`) image-to-video. Text-only Gemini and Wan calls still require a prompt unless their live schema says otherwise. HappyWan and Muse Video 2 require a prompt in every mode.

Keep someone or something recognizable:

- Use a start frame or reference whenever a person, product, place, style or brand must stay the same. Never replace a given reference with words.
- No reference yet: make a still first with the image model the user named, or `nano-banana-3`. Wait for it, then animate it. Quote the picture and the clip together.
- Several shots that must match: make the shot pictures first and animate each one. Don't write each clip from text alone.
- Text alone is fine for generic footage where nothing has to stay the same.

## Several shots in one clip

- Multi-prompt sequencing: use Kling O3 or Kling 3.0 (shots of 1-15s, 3-15s total). A longer sequence needs Kling 4.0 (Tier 2; shots of 1-30s, 3-30s total). Kling 3.0 Turbo takes the same shots as Kling 3.0 when the user names it. Kling 4.5 Preview and Kling 4.0 Flash take one prompt.

## Extend a clip

- Extension with a 1-30s uploaded source uses Gemini Omni 1.2 Flash plus `--source-video` and `--video-task extend` (or `--extend`). Pass an explicit 3-10s output duration; the model appends it at the end, up to 40 seconds total. Creative `--ref-video` clips CANNOT accompany the source: edit and extend take exactly one input video. New dialogue is allowed only when the source video is silent; adding speech on top of a source that already has speech is refused with "the model is currently unable to process speech edits". Continuation uses `--previous-interaction-id <id>` and defaults to a conversational edit; `--video-task extend` lengthens it. A continuation is submitted as the prior turn's output video, so it obeys the same source limits (<=30s to extend, <=15s to edit) and the same silent-source dialogue rule. 40s total is reachable only by extending from a source of 30s or less, so a ladder dead-ends past 30s. Fal returns the video only, and its currently published callable v1.2 endpoints support uploaded-source extension through /v1.2/extend, but not Google interaction IDs or mixed source-edit references; never infer a route or silently fall back to paid Google.
- `happy-wan` and `muse-video-2` also extend with `--source-video <v> --extend`. They return only the new part, so join the two in the editing app.

## Over 15 seconds

- Longer than 15 seconds, or more than 9 image / 3 video / 3 audio references: use Seedance 2.6. It reaches 30s and 30/10/10 references (50 files total) at 720p/1080p/4k. It has no 480p or Draft mode: Seedance 2.6 Flash makes 480p, and Seedance 2.5 (Tier 2) makes drafts.

## Settings that differ by model

Kling 3.0 / 2.5 Pro accept `--cfg-scale 0..1` and `--negative ""` to clear a negative prompt. Seedance 2/2.5/2.6 (Flash included), Wan 3.0, HappyWan and HappyWan Prime (not their edits), Gemini Omni generation accept `--auto-duration`; do not combine it with `--duration`. Kling O3 reference/edit modes accept image-only `--element` objects, at most four combined with `--ref`.
- Most video models support only 16:9 / 9:16 / 1:1. A 3:4 request hard-fails on most.
- `--seed` gives the same result again on models that have it. `--num` already varies, so you don't need a seed for variety.
- A mode a model doesn't have is refused with a clear message. Check first, don't try paid calls.

## One clip for each row of a list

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

# Collect ALL results with ONE process (batched polling: one request per tick)
videodraft wait $(cut -d, -f2 outputs/jobs.csv) \
  --download "outputs/{job_id}_{index}.{ext}" --json > outputs/results.json
# map job ids back to product names via outputs/jobs.csv
```

Submit-then-collect parallelizes server-side generation; the single multi-id `wait` keeps it to one local process and one batched poll request per tick no matter how many jobs. Gemini Omni 1.2 Flash is selected because these are six-second first-frame product clips. Estimate first: `videodraft costs gemini-omni-1.2-flash --type video --duration 6 --resolution 720p --audio` × rows, and confirm with the user.
