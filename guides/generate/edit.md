# Change an existing video: edit, motion, upscale, slow motion, cutout

## Edit a video

`videodraft edit video <video> "<what changes>"` changes the clip itself. Leave `--model` out for a 3-15s clip.

| Need | Command/model | Important limits |
| --- | --- | --- |
| Most edits of a source from 3 to 15s (DEFAULT) | `videodraft edit video <video> "..."` (auto-selects `gemini-omni-1.2-flash`) | Source 3-15s or it REFUSES; up to 2 image refs on Google, no creative video refs; 360p/720p/1080p/4K; audio always regenerated (no `--preserve-audio`) |
| Cheapest simple prompt edit | `videodraft edit video <video> "..." --model grok-imagine-video-edit` | No image refs; source silently truncated to 8s; auto/480p/720p |
| Edit with several image references | `--model happy-horse-video-edit --ref ...` | Up to 5 refs; 720p/1080p; source silently truncated to 15s; highest rate |
| Controlled Kling edit | `--model kling-o3-video-ref-edit --ref ...` | Up to 4 refs; Standard/Pro; source silently clamped to 3-10s |
| Whole source over 15s and up to 30s, or 7 elements | `--model kling-4.0-video-edit --ref ...` | Tier 2. Up to 10 refs and 7 image elements; 720p/1080p; edits a whole 3-30s source; `--duration` 3-30 sets a new length |
| Whole source over 30s and up to 45s (Tier 1) | `generate video --model happy-wan --source-video <v> --video-task edit` | Tier 1 for sources past 30s, never the default. Runs through `generate video`, not `edit video`; 50 image, 9 video, 10 audio refs; output keeps the source length; 480p/720p/1080p |
| Source of 4-30s with a new length or extra clips | `generate video --model muse-video-2 --source-video <v> --video-task edit` | Tier 1, never the default. Uses `generate video`, not `edit video`; 20 image, 4 video, 5 audio refs; same length without `--duration`; new sound unless the prompt keeps it; 720p |
| Kling 4.0 Flash edit, when the user names it | `--model kling-4.0-flash-video-edit --ref ...` | Tier 2, by name: the faster, cheaper Kling 4.0 edit. Up to 10 refs and 7 image elements; 720p only; edits a whole 3-20s source; `--duration` 3-20 sets a new length |
| Transfer reference motion to an image | `videodraft edit motion <image> [direction] --motion-video <video>` | Prompt/direction is optional; Kling V3 default; optional one image-only `--element`; element requires video orientation |

`videodraft models video --category video_edit` lists every model that edits, with the command for each. If the user names one, use it.

- To guide a **new** clip with a video, don't edit: use `generate video --model gemini-omni-1.2-flash --video-task generate --ref-video <v>`.
- Gemini makes new sound. When the source sound must stay, use Happy Horse or Kling O3 with `--preserve-audio`, or Muse Video 2 with "Keep @Video1's original audio unchanged." at the end of the prompt.

**Omit `--model` and the SERVER chooses**, because only it can measure the source. It picks `gemini-omni-1.2-flash` for any source from 3 to 15s. When that is not safe (source longer than 15s, unmeasurable duration, `--preserve-audio`, more than 2 refs, or Fal BYOK with refs) it spends nothing and returns a priced menu: per model, the seconds it would edit, the seconds it would drop, and the credit cost. The CLI prints that table and exits 2. Show it to the user, then re-run with `--model`.

## Long sources and cut-off ends

**Truncation is the trap here.** Gemini, Kling 4.0 Video Edit (up to 30s) and Kling 4.0 Flash Video Edit (up to 20s) refuse sources they cannot fully consume. Other edit models accept a 30s clip but return only its first 8-15 seconds. `videodraft edit video` now warns when this will happen and the tool response carries `source.truncated` / `source.dropped_seconds`; relay it to the user rather than letting them discover it in the output.

- Happy Horse edits only the first 15s, Kling O3 the first 10s, Grok the first 8s.

To edit a longer source without losing its tail, cut it into <=15s pieces in the selected editing app (`videodraft_editor` by default), edit each with Gemini, then reassemble and export in that app. VideoDraft has no server-side split/concat, so this needs a local editing route.

Kling O3 is also exposed for reference generation. `videodraft generate video --model kling-o3-video-ref-edit` requires exactly one `--ref-video` and generates a new reference-guided clip. Wan 3.0 handles new text, frame, and mixed-reference generation, but is not an existing-source edit model. HappyWan is: `videodraft generate video "<prompt>" --model happy-wan --source-video <video> --video-task edit` edits a whole 2-45s source (the output keeps its length), and `--extend --duration <2-45>` continues it, returning only the new segment. `--model happy-wan-prime` does the same, faster. Muse Video 2 works the same way with a 4-30s source to edit, or one of 4s or longer to extend, and its edit can also take another length with `--duration`. `videodraft edit video` takes none of them.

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

## kling-4.0-video-edit

- `kling-4.0-video-edit` (Tier 2, by name or for a long source): `videodraft edit video <source> "<prompt citing @Video1>" --model kling-4.0-video-edit` edits a whole 3-30s source with up to 10 `--ref` images and 7 image-only `--element` entries, 720p/1080p. The output matches the source unless you pass `--duration` (3-30). It bills the source plus the output, at least twice the output, and cannot keep the source audio; quote with `videodraft costs kling-4.0-video-edit --type video --ref-video-seconds <source seconds>`.

## kling-4.0-flash-video-edit

- `kling-4.0-flash-video-edit` (Tier 2, by name): `videodraft edit video <source> "<prompt citing @Video1>" --model kling-4.0-flash-video-edit` edits a whole 3-20s source with the same inputs as `kling-4.0-video-edit` (up to 10 `--ref` images and 7 image-only `--element` entries) at 720p only. The output matches the source unless you pass `--duration` (3-20). It bills the source plus the output, at least twice the output, and cannot keep the source audio; quote with `videodraft costs kling-4.0-flash-video-edit --type video --ref-video-seconds <source seconds>`.

## Move a picture like another video (motion transfer)

`videodraft edit motion <image> "<optional direction>" --motion-video <video>`. Kling V3 (`kling-v3-motion-control`) is the default. It can take one image-only `--element`, which needs the video's orientation. `--category motion_control` lists the models.

```bash
videodraft edit motion ./character.png \
  "Apply the dancer's movement to this character while preserving identity" \
  --motion-video ./dance-reference.mp4 \
  --model kling-v3-motion-control --quality pro \
  --download ./media/character-dance.mp4
```

## genjutsu and genjutsu-light (GenJutsu motion transfer)

`genjutsu` and `genjutsu-light` are two separate native Higgsfield models. Use `videodraft edit motion` with one subject image, a required `--motion-video`, and up to seven additional `--ref` images. Prompt text is optional. Resolution is `480p`, `720p` (default), or `1080p`. GenJutsu accepts 4–30 seconds; Light accepts 4–15 seconds. Use MP4 under 100 MB and trim longer sources before submission.

```bash
videodraft edit motion character.png 'Use this character throughout the performance' --model genjutsu --motion-video performance.mp4 --ref outfit.png --resolution 720p --download ./result.mp4
videodraft edit motion character.png --model genjutsu-light --motion-video performance.mp4 --resolution 480p --duration 4.208333 --estimate
videodraft generate video --model genjutsu-light --ref character.png --ref-video performance.mp4 --resolution 480p --no-wait
```

For the CLI, `--duration` only feeds the estimate. It runs on VideoDraft credits or a selected Higgsfield API key only.

MCP uses `generate_motion_control_video` with `model`, `motion_video_url`, `reference_images` (1–8 URLs), optional `prompt`, and `resolution`. A single `image_url` is accepted instead of `reference_images`; do not send both. `idempotency_key` is an optional UUID for an identical retry. Poll `check_generation_status` with `job_id` and attach completed output to a project shot when required.

No provider settings exist for duration, aspect ratio, seed, FPS, quality tier, orientation, Elements, or audio toggles. Existing Kling flags remain Kling-only. Output follows source motion; Motion Transfer can rebuild the scene rather than preserving every background detail. Both modes use Higgsfield directly; unsupported personal-provider selection returns an error without switching payer.

GenJutsu bills each rounded-up source second, priced by resolution. Light bills output seconds only, rounded up to whole seconds. Quote with `videodraft costs` or `--estimate`; `get_model_costs` and `--estimate` take the source duration. The server measures the source and rounds the total credit charge up once; Light refunds unused output time. No promotional discount is assumed.

## Upscale a video

- **Videos**: Topaz via `videodraft upscale video <url-or-file> --resolution 720p|1080p|4k` (preferred) or `--scale 2x`, plus `--mode precision|generative|creative` and `--model <name>`. `generative` (default; Starlight Precise 2.6, Topaz's recommended model for AI-generated footage; Starlight Fast 2 at half price) is billed per second, more at 4K. `precision` (Proteus, Proteus Natural, Iris, Gaia 2 for animation, Rhea, Theia, Artemis, Dione) is much cheaper, billed per second by output resolution; use it for real footage or when cost matters. `creative` (Astra 2, `--prompt`, `--creativity`, `--realism`, `--sharp`) always renders 4K and costs the most. `--fps 60` delivers 60fps on the same pass; any output above 30fps (including a 50/60fps source) doubles every rate; the server must verify duration, dimensions, and frame rate from an MP4/MOV source of at most 100 MB. `--duration`, `--width`, `--height`, and `--source-fps` are compatibility hints and cannot override billing or bypass a failed probe. The same source-verification requirement applies to frame interpolation. `--scale` also accepts intermediate factors such as `1.5x`. Max source length 5 minutes. The job is asynchronous; the CLI waits by default, while MCP callers poll `check_generation_status`. MCP video input must be VideoDraft-hosted, so upload local or external sources first.
- Use upscaling to preserve the image/video while improving detail, resolution, or cleanup. It cannot fix the wrong subject, misspelled text, bad framing, unwanted objects, broken continuity, or incorrect motion. Use an edit or regeneration for those problems. Keep `generative` for AI-generated sources; switch to `precision` for clean real photos/footage or a cheap pass, and `creative` only when the user wants an artistic reinterpretation.
- 2x is the usual step for a video.

## Slow motion and frame rate

- **Frame interpolation / slow motion**: `videodraft interpolate <url-or-file> --fps 60 [--model Apollo|Chronos|Aion] [--slowdown 1-8]` (MCP `interpolate_video`). Resolution is unchanged. Apollo (default) for smooth general conversion, Chronos for natural slow motion, Aion for extreme slow motion. Apollo/Chronos are billed per output second (more at 4K); Aion costs more. These rates cover targets up to 60fps; above 60fps multiply by target FPS / 60 (120fps doubles the rate). Output seconds = source seconds × slowdown. The final charge rounds up to a whole credit.

## Remove the background of an image or a video

Use `videodraft remove-background image <url|file>` for a transparent PNG with Pixelcut, or `videodraft remove-background video <url|file>` for transparent VP9 WebM with VEED Fast. These preserve the existing subject and require no prompt. Local files upload automatically. Both commands wait by default and accept `--download`, `--no-wait`, `--session`, and `--idempotency-key <uuid>`. Keep `.png` / `.webm` extensions; do not name the video `.mp4`. To create a new image that already has a transparent background, generate it with `nano-banana-3 --background transparent` instead.

Video defaults to `--subject person` with refined edges. Use `--subject object` for products/animals, or `--no-refine-edges` for a cheaper pass. Video sources must be VideoDraft-hosted MP4/MOV, at most 100 MB, 5 minutes and 120 fps. Images support original public URLs up to 50 MB. Never send a thumbnail. Quote current pricing with `remove-background video clip.mp4 --estimate`; the server reads actual frames. `--max-credits <n>` caps the authorized charge; `0` requires BYOK.

Raw MCP tools are `remove_image_background` and `remove_video_background`; poll `check_generation_status` with their `job_id`. `get_model_costs` accepts `model_id: "pixelcut-background-removal"` or `"veed-background-removal"`, plus `source_url` for an exact quote (required for video) and optional `refine_edges`. Supply `max_credits` from the quote. These tools support VideoDraft credits or Fal BYOK only. After an uncertain submission, poll its job ID or reuse the same idempotency key; never start another paid job to recover a lost response.

For an existing native-editor clip, follow the guarded background-removal handoff (`videodraft skills show editor background-removal`): prepare the original source, process it through the CLI/MCP, import the transparent result, then apply it while keeping the original linked sound. PNG works directly; VP9 WebM requires an alpha-preserving MOV conversion and verification before import. Check conversion availability before spending credits.
