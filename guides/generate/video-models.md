# Video models, one by one

Read one: `videodraft skills show generate <model id>`. Tier 1 is for your own pick, Tier 2 only by name or when no Tier 1 model can do it. The live catalog (`videodraft models video --json`) wins when it differs. Prices: `videodraft costs <model id> --type video --duration <s>` or `--estimate`.

## gemini-omni-1.2-flash (Gemini Omni 1.2 Flash)

Tier 1, the default: new clips of 3-15s, edits of a 3-15s source, and extensions. 360p, 720p (default), 1080p or 4K. Sound is always on; for a silent shot describe quiet ambience and mute the track in the editor.

- **New clip:** up to 10 images in total, first and last frame included, so 9 references with a start frame and 8 with both. Up to 3 reference videos of at most 15s each: add `--video-task generate`. First plus last frame: at most 10s. The prompt is optional when there is media. `--auto-duration` works here.
- **Edit:** `--source-video` of 3-15s and up to 2 reference images on Google. `videodraft edit video` does this and picks the model by itself. One `--ref-video` without `--video-task` is still read as an edit.
- **Extend:** `--video-task extend` or `--extend` with `--duration 3` to `10` adds that much at the end of a 1-30s source. 40s in total is the most, and only from a source of 30s or less, so a chain of extensions ends there.
- **Edit and extend take exactly one input video.** `--ref-video` can't go with `--source-video` or `--previous-interaction-id`.
- **New speech only on a silent source.** Speech on top of speech is refused: "the model is currently unable to process speech edits". Put the speech of a chain into its first clip.
- **Continue a finished Google clip:** `--previous-interaction-id <id>`. It edits by default and gets longer with `--video-task extend`. The earlier clip counts as the source, with the same limits (15s or less to edit, 30s or less to extend).
- No separate reference audio. `--seed` works on Google, not on Fal.
- **Own Fal key:** text, image, reference, edit and extend work for zero VideoDraft credits. A prompt is required, frames and references can't be mixed, edit and extend take no references, there are no interaction IDs, and only the video comes back. Never switch to paid Google while that key is on. Atlas Cloud, Pika and Higgsfield keys don't have this model.
- Billed per output second by resolution.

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

## seedance-2.6 (Seedance 2.6)

`seedance-2.6` is Tier 1 right after Gemini Omni 1.2 Flash, in the place Seedance 2.5 had. Pick it for a single take of 16-30s, for more references than Seedance 2.0 allows, or when an audio clip is the only reference. `seedance-2.6-flash` is the cheaper pick and has 480p; `seedance-2.5` stays for drafts and by name. It runs with VideoDraft credits or the user's own Fal or Pika key; Atlas Cloud and Higgsfield keys are refused.

- Modes follow the inputs. Text: `--ar` one of 16:9 (default), 9:16, 4:3, 3:4, 1:1, 21:9. Frames: `--start-image` with an optional `--end-image`; the clip follows the start image's shape, so omit `--ar`. References: up to 30 `--ref` images, 10 `--ref-video` and 10 `--ref-audio` clips, 50 in total, and one kind alone is enough; without `--ar` the model picks the shape from them. Frames and references cannot be combined: pass the image as the first `--ref` and write "Open on @Image1".
- Cite references as @Image1, @Video1 and @Audio1 in the order given, and say what each one is for. Each video or audio clip is 2-30s, 30s combined per type.
- `--duration` is a whole number from 4 to 30 (default 5). `--auto-duration` holds 30 seconds of credits and refunds the unused ones. `--resolution 720p|1080p|4k` (default 720p). Sound is on; `--no-audio` makes a silent clip at the same price. `--seed` works in every mode, but with a personal Fal key only beside references.
- To change a 4-30s reference clip by prompt ("replace the jacket in @Video1"), pass `--auto-duration` and no `--ar`. To continue one, leave out `--ar`. With a fixed length or shape such a job can fail after it starts; the credits are then refunded.
- No 480p, Draft mode, `--quality`, keyframes, `--segment`, elements or voice IDs, and it ignores `--negative`, so write what to avoid in the prompt.
- Billed per output second by resolution; images and reference audio are free. Reference video seconds are added to the output at about 60% of the rate, and the total billed is never less than the output length divided by 0.6: a 5s clip with a 2-4s reference bills 9 seconds. Pass `--ref-video-seconds` (combined) to `costs` or `--estimate`; without it the estimate covers the output only and says so.

```bash
videodraft generate video "One unbroken shot: a chef plates a dessert, then carries it through a crowded dining room. Kitchen noise, low chatter." --model seedance-2.6 --duration 20 --resolution 1080p --ar 21:9 --estimate
videodraft generate video '@Image1 stops at a stall in @Video1 and says, in the voice of @Audio1, "Two, please."' --model seedance-2.6 --ref woman.png --ref-video market.mp4 --ref-audio voice.mp3 --ref-video-seconds 6 --duration 10 --estimate
videodraft generate video 'A night-shift radio host says, in the voice of @Audio1, "You are not alone out there."' --model seedance-2.6 --ref-audio voice.mp3 --duration 8
videodraft generate video "The paper boat drifts across the pond and touches the far bank" --model seedance-2.6 --start-image first.png --end-image last.png --duration 12
```

## seedance-2.6-flash (Seedance 2.6 Flash)

`seedance-2.6-flash` is Tier 1 after HappyWan: the low-cost Seedance 2.6. It is a separate model, not a quality setting, and it doesn't replace `seedance-2.5-flash`. Pick it when price or speed matters more than 4K or a large set of references.

- Same modes, `--ar` choices, lengths (4-30s, default 5), `--auto-duration`, `--no-audio`, `--seed` and @Image1 citations as Seedance 2.6.
- `--resolution 480p|720p|1080p` (default 720p). No 4K.
- References: up to 10 `--ref` images, 5 `--ref-video` and 5 `--ref-audio` clips, 20 in total; audio clips alone work.
- Much cheaper per second than Seedance 2.6, with a launch offer until January 14, 2027, 16:00 UTC. `costs` and `--estimate` always give the current price. A job keeps the price it was submitted at.
- Reference video seconds are billed with the output at about 60% of the rate, with the same minimum as Seedance 2.6. Pass `--ref-video-seconds` for an exact quote.
- VideoDraft credits run it on one provider with no backup: a job that provider refuses or fails is refunded. The user's own Fal, Pika, Atlas Cloud or Higgsfield key runs it at 720p and 1080p, never 480p. A Higgsfield key takes no `--seed` or `--auto-duration` and needs `--ar` beside references; a Fal key uses `--seed` only beside references.
- No Draft mode, `--quality`, keyframes, `--segment`, elements or voice IDs, and it ignores `--negative`.

```bash
videodraft generate video "A paper lantern drifts over a night market, crowd murmur below" --model seedance-2.6-flash --duration 12 --resolution 480p --estimate
videodraft generate video "@Image1 walks into the shop in @Video1" --model seedance-2.6-flash --ref woman.png --ref-video shop.mp4 --ref-video-seconds 6 --duration 8 --resolution 1080p
```

## seedance-2 (Seedance 2.0)

Tier 1 for video, audio and mixed references, wide shapes, sound on or off, or 11-15s with first and last frame. Length alone, up to 15s, stays on Gemini Omni 1.2.

- 4-15s or `--auto-duration`. Up to 9 image, 3 video and 3 audio references. References and first plus last frame are separate modes: never promise reference video or audio together with a last frame.
- `--quality standard` (default, the best, and the only one for 1080p and 4K), `fast` (quicker) or `mini` (cheapest). `fast` and `mini` are 480p/720p only.
- One rate per quality and resolution. Reference video seconds are billed with the output, never less than the output length divided by 0.6: a 5s clip with a 2-4s reference bills 9 seconds. Add `--ref-video-seconds` for an exact quote.

## seedance-2.5 (Seedance 2.5)

Tier 2: by name, for drafts, or for a seeded 480p take past 15s with more references than 2.6 Flash allows.

- Lengths, modes and reference limits as `seedance-2.6`, at 480p/720p/1080p/4k. Reference audio needs an image or video beside it. One tier: no `--quality`.
- **Draft:** `generate video --model seedance-2.5 --draft` at 480p. Find drafts with `videodraft generations --drafts`; `videodraft generation <id>` shows which final sizes it can have and when it expires. Then `videodraft finalize-draft <id> --resolution 1080p --estimate` for the price, and without `--estimate` to make it. MCP: `generate_video` with `draft:true`, then `finalize_seedance_draft`.

## seedance-2.5-flash (Seedance 2.5 Flash)

Tier 2, by name. A model of its own, not a quality setting, and older than 2.6 Flash. 4-30s or `--auto-duration`, 480p/720p, first and last frame, or up to 10 images, 5 videos and 5 audio references (20 in total). Audio alone works. No quality tiers or Draft mode.

`--model seedance-2.5-flash` selects a separate model. VideoDraft credits run BytePlus first, then Atlas Cloud, and stop if both cannot serve the request. There is no platform Fal, Pika, or Higgsfield fallback. A selected Fal key runs on that key exclusively and spends zero VideoDraft credits.

Use `generate video --model seedance-2.5-flash --estimate` for current credits. Output-only prices follow the active Atlas-based tariff, including its configured promotion expiry. Reference videos count input plus output seconds, with a minimum billed duration, so pass `--ref-video-seconds` for a reference estimate. Auto duration reserves 30 output seconds and reconciles unused duration at the original rate. Do not supply `--quality`, 1080p, or 4K.

## happy-wan (HappyWan)

Tier 1 after Gemini and Seedance 2.6, never the default. The pick for one take of 31-45s, and it edits or extends a 2-45s source. 2-45s or `--auto-duration`, at 480p, 720p (default) or 1080p, sound on or off. The prompt is always required (up to 20,000 characters).

- **The inputs pick the mode.** Text alone. Or `--start-image` and/or `--end-image` (a last frame alone works). Or references: up to 50 `--ref` images, 10 `--ref-video` and 10 `--ref-audio` clips, named Image 1, Video 1, Audio 1 in the prompt. Frames and references can't be mixed.
- **Edit:** `--source-video <v> --video-task edit`. The output is as long as the source, so no `--duration` or `--auto-duration`.
- **Extend:** `--source-video <v> --extend`. Only the new part comes back, `--duration` 2-45 or `--auto-duration` long.
- Edit and extend keep the source's shape (no `--ar`) and take no frames. They do take `--ref`, `--ref-audio` and up to 9 more `--ref-video` clips. The source is Video 1, so those start at Video 2.
- Each video clip is 2-45s, and all input video together at most 45s.
- No `--seed` or `--negative`. It edits through `generate video`, not `videodraft edit video`.
- Billed per output second by resolution, plus every input video second at the same rate, so an edit bills its source twice. Images, audio and native sound are free. `--auto-duration` holds 45 seconds and refunds the rest. For an exact `--estimate` add `--source-seconds` (the source length) and `--ref-video-seconds` (all reference clips). Your own Fal key: zero VideoDraft credits.

```bash
videodraft generate video "Make it a rainy night, neon reflections" --model happy-wan --source-video ./clip.mp4 --video-task edit --source-seconds 20 --estimate
videodraft generate video "She walks on and opens the door" --model happy-wan --source-video ./clip.mp4 --extend --duration 10
```

## happy-wan-prime (HappyWan Prime)

Tier 2, never the default. The same as `happy-wan` in every mode, setting and limit, but made faster. Output costs about 40% more per second, input video a little less than its own output rate and than HappyWan's. Only when the user names it or asks for speed. `happywanprime` also works as the name.

## pixverse-v7 (PixVerse V7)

`pixverse-v7` is Tier 2. Pick it when the user names PixVerse, or when the clip must be one unbroken take of 46-60s, which no other model renders. It runs on Fal with VideoDraft credits or the user's own Fal key; Atlas Cloud, Pika and Higgsfield keys are refused.

- Modes follow the inputs. Text: `--ar` one of 16:9 (default), 9:16, 1:1, 4:3, 3:4, 3:2, 2:3, 21:9. Image: one `--start-image`; the clip follows its shape, so omit `--ar`, and the prompt is optional. References: up to 30 `--ref` images, 5 `--ref-video` and 5 `--ref-audio` clips, with at least one image or video; `--ar` also takes `auto`, the default. A start image and references cannot be combined: pass the image as the first `--ref` and cite it as @Image1.
- Cite references as @Image1, @Video1 and @Audio1 in the order given; a tag without its media is refused before any charge. Reference videos are MP4 or MOV, 3-30s each and 30s combined, up to 50 MB and 1920 px per side. Reference audio is MP3, M4A or WAV, 3-30s each and 30s combined, up to 15 MB.
- `--duration` is a whole number from 3 to 60 (default 5), with no auto. `--resolution 480p|720p|1080p|2K` (default 720p). Audio is on by default; `--no-audio` makes a silent clip at the same price. `--seed` takes 0 to 2147483647, where 0 means random. Prompts can run to 20,000 characters.
- No end frame, keyframes, source edit, extend, `--segment`, elements, voices, negative prompt, `--quality` or Draft. The CLI refuses these before uploading anything.
- Billed on the output plus every reference video second. Pass `--ref-video-seconds` (combined) to `costs` or `--estimate`: without it the estimate counts the 3s minimum per clip and says so.

```bash
videodraft generate video "One unbroken shot: a courier runs through a night market, up a stairwell and onto a rooftop at dawn. Footsteps, crowd noise, wind." --model pixverse-v7 --duration 60 --ar 21:9 --estimate
videodraft generate video "@Image1 walks through the market, matching the camera move of @Video1" --model pixverse-v7 --ref woman.png --ref-video move.mp4 --ref-video-seconds 6 --duration 12 --resolution 1080p --estimate
videodraft generate video --model pixverse-v7 --start-image first.png --duration 8 --no-audio
```

## kling-4.5-preview (Kling 4.5 Preview)

Tier 1, the preferred Kling: one take of 3-45 whole seconds (default 5) from a prompt, a start frame or up to 9 pictures. 1080p (default) or a 480p draft. Sound is always on.

- **Text:** `--ar 16:9|9:16|1:1|4:3|3:4|21:9` (default 16:9).
- **Start frame:** `--start-image` with an optional `--end-image`, never the end alone. The clip follows the start image's shape (no `--ar`). The prompt is optional and can say `@image_1` for the start and `@image_2` for the end.
- **Pictures:** 1-9 `--ref` images of people, products or places, cited as `@Image1`, `@Image2` in order, with `--ar` as in text mode. Never with a start or end image.
- No `--ref-video`, `--ref-audio`, elements, voices, `--segment`, seed, negative prompt, `--quality`, `--no-audio`, 720p or 4K, and it doesn't edit video. For those use `kling-3.0` or `kling-o3`.
- **Drafts:** every 480p clip is one (`--draft` is the same). For about an hour after it is done, `videodraft finalize-draft <id>` makes it at 1080p with the same length, motion and composition. Show the draft and ask right away whether to make the final, with its `--estimate` price. Never promise it for later. The CLI prints the exact deadline in local time, and `--json` has it as `draft.expiresAt` (null means none was given, so count on about an hour). Too late: make a new 1080p clip, which is another take. The final is a new paid job, so draft plus final costs more than 1080p at once: draft to try ideas, not by default. A draft has one final: running it again returns that one with `alreadyStarted: true` and charges nothing. The final runs on the account that made the draft, so a draft on the user's own key needs that key. `videodraft generations --drafts` lists open ones. MCP: `generate_video`, then `finalize_kling_draft`.
- **It is slow:** up to about 40 minutes at 1080p. `generate video` and `finalize-draft` wait up to 45 minutes. After `--no-wait`: `videodraft wait <job_id> --wait-timeout 45m`.
- Runs on VideoDraft credits or the user's own Fal, Atlas Cloud, Pika or Higgsfield key. `--ref` images need VideoDraft credits or a Fal key.

## kling-o3 and kling-3.0 (Kling O3, Kling 3.0)

Tier 1. 3-15s, Standard, Pro or 4K, sound on or off.

- `kling-o3`: reference images, image or video elements, first and last frame, several shots, 4K. Up to 7 reference images and image elements together, 4 when one element is a video.
- `kling-3.0`: from a start image, with first and last frame, elements, several shots, 4K. Elements need a start image.
- Kling 3.0 image-to-video and Kling O3 reference-to-video accept repeatable structured `--element` JSON. Each element is image-backed (`frontal_image_url` plus 1-3 `reference_image_urls`) or video-backed (`video_url`). Either form may include `voice_id`. Keep the voice ID inside the same element so the association is preserved. Reference them as `@Element1`, `@Element2`. Kling V3 Turbo rejects elements.
- In Kling O3's reference and edit modes, elements are image-only, at most four together with `--ref`.
- `kling-3.0` and Kling 2.5 Pro take `--cfg-scale 0..1`, and `--negative ""` clears a negative prompt.
- Kling V3 voice control (Standard and Pro) also costs more per second than plain generation.
- `videodraft generate video --model kling-o3-video-ref-edit` with exactly one `--ref-video` makes a new clip guided by it. To change the clip itself use `videodraft edit video`. For new clips from mixed references use Seedance 2.6 or 2.0.

## kling-v3-turbo and Kling 2.6 Pro

- `kling-v3-turbo` (Tier 2, by name): fast, polished 3-15s with a first frame, several shots and sound (always on), Pro by default. No end frame, references or elements. The prompt is optional with a start image.
- Kling 2.6 Pro image-to-video accepts one or two repeatable `--voice-id` values. Cite them as `<<<voice_1>>>` and `<<<voice_2>>>` in the prompt. Voice control costs more per second. Use `videodraft kling-voices list|create|delete` to manage the separate Kling video-control voice library. Creating a voice requires a clean 5-30 second, up-to-50MB single-speaker `.mp3`, `.wav`, `.mp4`, or `.mov` sample plus `--confirm-consent`. Creation has a small charge on the platform Fal account and is free with Fal BYOK; use the create command's `--estimate` flag to check without creating.

## kling-4.0 (Kling 4.0)

- Kling 4.0 (`kling-4.0`, Tier 2) is the previous Kling, for multi-prompt shots past 15s, elements beside reference videos, or when the user names it. It has three modes, like Kling O3: text; image-to-video from `--start-image` with an optional `--end-image` (framing follows the image, so no `--ar`); and reference mode, chosen when you add `--ref`, `--ref-video` or `--element`. Reference mode takes an optional `--start-image`, up to 10 images including it (`--ref`, cited as @Image1), up to 5 `--ref-video` clips (cited as @Video1, 3-30s each), and up to 7 `--element` entries (cited as @Element1; up to 3 with `voice_id`, up to 3 video-backed). Reference and element videos share 5 clips and 30 seconds, and 15 inputs is the total. Reference mode has no end frame. Audio is always on. With any reference or element video it bills the video length plus the output, at least twice the output, so pass `--ref-video-seconds` to `costs` or `--estimate` for an exact quote.
- 3-30s, 720p or 1080p. Several shots with `--segment`, up to 30s in total. No seed or negative prompt.
- To change a whole clip: `videodraft skills show generate kling-4.0-video-edit`.

## kling-4.0-flash (Kling 4.0 Flash)

- Kling 4.0 Flash (`kling-4.0-flash`, Tier 2, by name) is the faster, cheaper tier of Kling 4.0, with the same three modes and inputs, at 720p only and 3-20 whole seconds (default 5). It takes one prompt (no `--segment`), no `--end-image` (image-to-video uses `--start-image` alone) and no `voice_id` on elements. Reference mode takes an optional `--start-image`, up to 10 images including it, up to 5 `--ref-video` clips of 3-20s each, and up to 7 `--element` entries (up to 3 video-backed, 3-8s each); reference and element videos share 5 clips and 20 seconds, and 15 inputs is the total. Audio is always on. It costs less per second than Kling 4.0 and bills reference and element videos the same way (`--ref-video-seconds`, up to 20). Kling 4.0 adds multi-shot prompts, an end frame, voices, 1080p and clips past 20s.

## muse-video-2 (Muse Video 2)

`muse-video-2` is Tier 1 after the Klings and before FLUX 3.1, never the default. Pick it for low-cost 720p clips with sound, or for an edit or extension that needs a new length or reference images, clips or voices beside the source. It runs on Fal with VideoDraft credits or the user's own Fal key; Pika, Atlas Cloud and Higgsfield keys are refused.

- Modes follow the inputs. Text alone. One `--start-image`. References: up to 20 `--ref` images, 5 `--ref-video` and 5 `--ref-audio` clips; a start image and references cannot be combined, so pass the image as a `--ref` and write "Open on @Image1". Edit: a 4-30s `--source-video` with `--video-task edit`, plus up to 20 images, 4 more videos and 5 audio clips. Extend: a source of 4s or longer with `--extend`, plus images and audio but no other video; Fal uses the last 30s of the source and returns only the new clip, so join the two in the editing app.
- Cite media in the order given as @Image1, @Video1 and @Audio1. In an edit the source is @Video1, so extra clips start at @Video2. In an extension write "the previous video", never an @Video tag. A tag whose media is missing is refused before any charge.
- `--duration` is a whole number from 4 to 30 (default 5), with no auto. Leave it out of an edit to keep the source's length, to the nearest second. `--ar auto|21:9|16:9|4:3|1:1|3:4|9:16`; `auto`, the default, follows the start frame or input video, or is 16:9 when there is neither. Always 720p at 24 fps with sound. The prompt is always required, up to 10,000 characters.
- Input videos are 4s or longer, up to 100 MB each, MP4 or MOV, and together at most 30s except in an extension. Audio clips are up to 15 MB, and the first 30s are used.
- No end frame (pass the image as a `--ref` and write "End on @Image1"), keyframes, `--segment`, elements, voice IDs, seed, negative prompt, `--quality`, `--no-audio` or other resolution. Write "no speech" or "no music" in the prompt for a quieter clip.
- Billed on the output plus every input video second, the source included. Pass `--source-seconds` (the source length) and `--ref-video-seconds` (reference clips combined) for an exact `--estimate`.

Prompt tips from Meta's guide:

- Write what happens, who speaks and what is heard. Put each spoken line in quotes once and name its speaker. About 10 seconds works best; for a longer unbroken take, ask for "one continuous shot, no cuts".
- Tie a name to its image once ("Maya from @Image1"), then use the name. Character sheets work better than one photo. Use a reference video for a camera move, a dance or a previs, and say which.
- Voices: "Maya from @Image1 speaks with the voice of @Audio1 and says, ...". A 10-12s sample works best, and describing the voice as well weakens the match.
- Edits: say what changes in plain words, without a list of what to keep. For a full restyle write "restyle @Video1, do not continue it". An edit makes new sound unless the prompt ends with "Keep @Video1's original audio unchanged."
- Extensions: attach the character images again each time, and say what happens next or start with "Hard cut to ...".
- To use a clip as the exact soundtrack, end with "Copy the audio from @Audio1 as is." This works for new clips and edits, not extensions.
- Well-known celebrities, national politicians and famous studio characters are blocked. The check also runs on the finished clip, so a blocked one fails late and its credits are refunded.

```bash
videodraft generate video 'A baker pulls bread from a stone oven and says, "First batch of the day." Oven crackle, no music.' --model muse-video-2 --duration 8 --ar 16:9 --estimate
videodraft generate video 'Maya from @Image1 dances the routine in @Video1 on a rooftop at dusk' --model muse-video-2 --ref maya.png --ref-video routine.mp4 --ref-video-seconds 8 --duration 10 --ar 9:16 --estimate
videodraft generate video "Make the jacket in @Video1 red. Keep @Video1's original audio unchanged." --model muse-video-2 --source-video clip.mp4 --source-seconds 8 --video-task edit --estimate
videodraft generate video 'Continue the previous video: Maya from @Image1 opens the door and steps into the rain' --model muse-video-2 --source-video clip.mp4 --extend --ref maya.png --duration 10
```

## flux-3.1 (FLUX 3.1)

`flux-3.1` is Tier 1 before MiniMax H3 Max, never the default. It runs on Fal with VideoDraft credits or the user's own Fal key; Pika, Atlas Cloud and Higgsfield keys are refused because none of them carries FLUX 3.1 video yet.

- Modes follow the inputs. Text alone; one `--start-image` (image-to-video); or references: 1-8 in total across `--ref`, `--ref-video` and `--ref-audio`, cited in the prompt as image 1, video 1, audio 1 in the order given. A start image and references cannot be combined: pass the image as the first `--ref` instead. Fal uses the first 20s of each reference clip.
- 5-20 whole seconds (default 5) or `--auto-duration`, which holds 20 seconds of credits and refunds the unused whole seconds once the clip is done. `--resolution 720p|1080p|1440p|2160p` (`4k` works; Fal renders 720p and upscales). `--ar auto|21:9|2:1|16:9|4:3|1:1|3:4|9:16|9:21` (default auto). Audio is always on, at 24fps.
- `--quality quality` (default) or `--quality fast`, the cheaper and quicker endpoint; `--model flux-3.1-fast` is the same as `--quality fast`. References raise the per-second rate a little and are not billed themselves; quote exact costs with `videodraft costs`.
- No end frame, keyframes, seed, negative prompt or `--no-audio`: use FLUX 3 Max (`flux-3-max`, Tier 2) for timed keyframes, or another Tier 1 model for first/last frames.

```bash
videodraft generate video "A lighthouse keeper climbs a spiral stair at dusk" --model flux-3.1 --duration 8 --resolution 1080p --estimate
videodraft generate video "The woman from image 1 walks through the market in video 1" --model flux-3.1 --quality fast --ref woman.png --ref-video market.mp4 --auto-duration
```

## flux-3-max (FLUX 3 Max)

Tier 2, by name. The only model with timed keyframes: up to 10 with `--keyframe shot.png@2.5` (repeatable). Also text, a first frame, or first and last frame. 5-20 whole seconds (default 5), 720p or 1080p, sound on or off, `--reasoning-level high|low` (default high), `--seed`. No Draft, quality or auto length.

## minimax-h3-max (MiniMax H3 Max)

Tier 1, and the inexpensive pass or draft with sound. 5-15s at 480p or 768p (default), sound always made.

- Text, or first and last frame, or references: up to 9 images, 3 videos and 3 audio clips, 12 files in total, named `Image 1`, `Video 1`, `Audio 1` in order. References and first plus last frame are separate modes. Audio can't be the only reference.
- It takes a seed and `--prompt-expansion-mode disabled|balanced|quality` (default balanced).
- Fal's safety checker is off by default and not shown in the app. Pass `--safety-checker true` only when the user asks for it.
- Billed per output second, plus reference tokens: a free allowance, then a charge per 1,000. An image is `(width x height) / 1024` tokens, a reference video 2,886 tokens per second at 480p or 7,459 at 768p, reference audio about 2,121 per second. Add `--ref-audio-seconds` for an exact estimate with audio. The server measures each image, so a quote that assumes 1024x1024 is the least it can cost.
- On an own Atlas Cloud key: text or frames only, `--prompt-expansion-mode disabled`, no seed.

## minimax-h3 (MiniMax H3)

Tier 2. 5-15s at 480p, 768p (default), 2K or 4K with stereo sound. Text, first and last frame, or references: up to 9 images, 3 videos and 3 audio clips, 12 files in total, named `Image 1`, `Video 1`, `Audio 1` in order. Reference video and audio each total at most 15s, and audio can't be the only reference. References and first plus last frame are separate modes. Billed per output second by resolution. The first 5 reference images are included and each further one adds a charge. Reference video and audio are not billed.

## magi-2 (MAGI-2)

`magi-2` is Tier 1 but the last video choice: pick it only when no other Tier 1 model fits better, or when the user asks for it or for low-cost 1080p with sound. It runs on Atlas Cloud with VideoDraft credits or the user's own Atlas Cloud key, or on the user's own Fal key; with a Pika or Higgsfield key selected, the server refuses it and says so.

- Modes follow the inputs. Text: `--ar` one of 16:9 (default), 9:16, 21:9, 4:3, 3:4, 1:1. Frames: `--start-image` with an optional `--end-image`; the output follows the first frame's shape, so omit `--ar`. References: up to 10 `--ref` images, 5 `--ref-video` and 5 `--ref-audio` clips, at least one of any kind; each video or audio clip is 2-30s and each kind totals at most 30s. Frames and references cannot be combined.
- Output is always 1080p-class H.264 at 25 fps with stereo audio (16:9 is 1920x1080, 9:16 is 1080x1920, 1:1 is 1440x1440). There is no resolution, audio, seed, negative-prompt, quality or Draft control.
- `--duration` is a whole number from 4 to 30 (default 5). Price is per requested second and the same in every mode; references are free. Quote with `videodraft costs magi-2 --type video --duration <s>` or `--estimate`.
- Prompts can run to 15,000 characters. Describe subject, motion, camera and sound, and say how each reference is used (for example "the woman from the reference image", "the camera move of the reference video").
- Generation takes a few minutes, longer for long clips. The CLI always sends an idempotency key; after a lost response, rerun the identical command with `--idempotency-key <the returned key>`, never a new key.

```bash
videodraft generate video "At blue hour a red fox trots toward the camera. Slow dolly-in. Forest ambience, no music." --model magi-2 --duration 8 --ar 16:9
videodraft generate video "The biplane banks and flies into the clouds. Wind and engine sound." --model magi-2 --start-image first.png --end-image last.png --duration 6
videodraft generate video "The woman from the reference image walks through the night market, matching the camera move of the reference video." --model magi-2 --ref woman.png --ref-video move.mp4 --ar 9:16 --duration 10 --estimate
```

## wan-3.0 (Wan 3.0)

Tier 2, for documents or web pages as references, or by name. 2-30s or `--auto-duration` (not with `--duration`), at 480p, 720p or 1080p, sound on or off.

- Text, or first and last frame, or references: up to 10 images, 5 videos and 5 audio clips, 20 files in total. Video and audio each total at most 15 seconds. Frames and references are separate modes. The prompt is optional with frames or references, required for text only.
- `--file-url` (a document) and `--web-url` (a page) need `--thinking`.
- It makes new clips. It doesn't edit a source video.
- Billed per output second by resolution; reference seconds are not billed. `--auto-duration` holds 30 seconds and refunds the rest once the real length is known. Your own Fal key: zero VideoDraft credits.
- When it is done, MCP `check_generation_status` and `videodraft status` or `wait --json` give `outputMetadata` with the `seed`, `duration` and `actual_prompt` when there are any. HappyWan and HappyWan Prime give `duration`.

## grok-imagine-video-1.5 (Grok Imagine Video 1.5)

Tier 2, by name. 1-15s with sound always on.

- Text or one `--start-image`: 480p, 720p or 1080p. The clip takes the picture's shape. No `--end-image`.
- 1-7 reference images: 480p or 720p, cited in order as `<IMAGE_0>` to `<IMAGE_6>`. Never together with `--start-image`, `--end-image`, `--ref-video` or `--ref-audio`.
- Don't pass `--no-audio`, `--seed`, `--negative` or `--quality`.
- Billed per output second by resolution, plus a small charge for each first frame or reference image.
- xAI bills refused requests, so failed Grok generations are not refunded.

## google-veo3.1 and other video models

Veo 3.1 (`google-veo3.1`), Happy Horse and the other Tier 2 models: only when the user asks for one, or when no Tier 1 model fits.
