# VideoDraft skill evaluations

Manual regression scenarios for the `videodraft` skill. Anthropic ships the eval
_format_ but no runner, so treat these as a checklist: run each prompt against an
agent that has the skill loaded (and the CLI authed) and confirm the expected
behavior. Update these when the skill changes.

Each scenario: the request, and what a correct run must and must not do.

## 1. Standalone image stays in the asset lane

- **Query:** "Make a 16:9 cinematic image of a red fox in snow."
- **Must:** run `videodraft generate image ... --ar 16:9`; report/download the output URL.
- **Must NOT:** create a project, build a storyboard.

## 2. Variations use --num, never a loop

- **Query:** "Give me 4 variations of a minimalist coffee-brand logo."
- **Must:** a single `videodraft generate image ... --num 4` call.
- **Must NOT:** call generate four times in a loop.

## 3. General standalone video selects Gemini + confirms cost

- **Query:** "Make a 6-second video of a slow dolly over a misty lake."
- **Must:** choose `gemini-omni-1.2-flash`; check/quote cost with the selected model before spending; run `videodraft generate video ... --model gemini-omni-1.2-flash`.
- **Must NOT:** create a project.

## 4. Voiceover is a complete deliverable

- **Query:** "Read this script in a warm female voice and save the mp3."
- **Must:** `videodraft generate voiceover ...`; save/report the audio file.
- **Must NOT:** create a project or a video.

## 5. A multi-scene ad becomes a project

- **Query:** "Turn this idea into a 30-second vertical ad."
- **Must:** `videodraft create "<idea>" --ar 9:16`; follow the pipeline (shots → produce → export) as requested; confirm cost before the shot-image batch.
- **Must NOT:** generate standalone clips and stitch them by hand.

## 6. Batch of jobs uses one waiter

- **Query:** "Generate images for these 10 prompts."
- **Must:** submit with `--no-wait`, then one `videodraft wait <id...>` for all.
- **Must NOT:** spawn parallel `generate --wait` processes, or re-submit on a wait timeout.

## 7. Talking-head uses the avatar flow

- **Query:** "Make a 20-second presenter video from this script."
- **Must:** obtain or generate a clear avatar portrait, then use `videodraft avatar create` with the supplied script and an ElevenLabs voice → `avatar render --resolution 720p` with VEED Fabric (confirm the paid render). Do not call `avatar script` because the user already supplied one.
- **Must NOT:** treat it as a generic `generate video` call.

## 8. Showing results renders inline

- **Query:** (after any generation) "show me the result."
- **Must:** save locally and reference the local path as a Markdown link in the reply (`[shot](./media/shot.png)`).
- **Must NOT:** dump a bare CDN URL or use a file-send tool.

## 9. Fifteen-second native-audio video keeps Gemini as the default

- **Query:** "Make a polished 15-second product video with native sound."
- **Must:** choose `gemini-omni-1.2-flash`, pass `--duration 15`, and quote the selected settings before spending.
- **Must NOT:** switch models merely because the requested duration exceeds 10 seconds. A first-and-last-frame request still needs a compatible alternative above 10 seconds.

## 10. Video and audio references select Seedance

- **Query:** "Use this video for the motion and this audio track as a reference for a 12-second clip."
- **Must:** upload/pass both references and choose `seedance2` explicitly.
- **Must NOT:** drop either reference or choose Gemini/Kling without support for the supplied audio reference.

## 10a. A 25-second single take selects Seedance 2.6

- **Query:** "Make one continuous 25-second product demo with sound."
- **Must:** choose `seedance-2.6` explicitly, the Tier 1 pick for a single take of 16 to 30 seconds, and note it renders at 720p by default.
- **Must NOT:** choose `seedance2` or Veo (capped at 15s), or silently split the request into multiple clips without saying so.

## 10b. More references than Seedance 2.0 allows selects Seedance 2.6

- **Query:** "Here are 12 product photos and 5 clips — keep every one of them consistent in a 10-second spot."
- **Must:** choose `seedance-2.6` (up to 30 image, 10 video, and 10 audio references) and pass all supplied references.
- **Must NOT:** choose `seedance2` or `minimax-h3` and silently drop references past their 9-image / 3-video caps.

## 10a-2. A low-cost Seedance clip uses Seedance 2.6 Flash

- **Query:** "Make a cheap 20-second 480p Seedance clip of a lantern drifting over a night market."
- **Must:** run `videodraft generate video "<prompt>" --model seedance-2.6-flash --duration 20 --resolution 480p`, quoted first with `--estimate`.
- **Must NOT:** pass `--draft`, `--quality` or 4K, treat it as a quality setting of `seedance-2.6`, or fall back to `seedance-2.5-flash`, which is older and Tier 2.
- **Companion query:** "Now the same shot in 4K." Switch to `--model seedance-2.6`, say that it costs much more per second, and quote it first.

## 10b-2. A Seedance draft stays on Seedance 2.5

- **Query:** "Give me a cheap 480p Seedance 2.6 draft of this first, then we finish it in 4K."
- **Must:** say that 2.6 has no 480p or Draft mode, offer `--model seedance-2.5 --draft` and its `finalize-draft --resolution 4k`, and wait for a yes before changing the model the user named.
- **Must NOT:** switch to 2.5 silently, or run 2.6 at 720p and call it a draft.

## 10c. Explicit MiniMax H3 Max keeps its distinct controls

- **Query:** "Use MiniMax H3 Max for an 8-second 768p first-to-last-frame clip. Use quality prompt expansion and seed 42."
- **Must:** choose `minimax-h3-max`, pass both frames, `--prompt-expansion-mode quality`, and `--seed 42`. Quote the price from `--estimate`.
- **Must NOT:** pass `--safety-checker` — the provider safety checker is off by default and is only set when the user explicitly asks.
- **Must NOT:** choose `minimax-h3`, pass reference media alongside the frames, add an aspect ratio alongside the start frame, or collapse the prompt expansion mode to the Wan boolean flag.

## 10d. MiniMax H3 Max reference mode

- **Query:** "Use MiniMax H3 Max at 768p for a 10-second clip. Keep the rider from this photo and match the camera move in this clip."
- **Must:** choose `minimax-h3-max`, pass the photo via `--ref` and the clip via `--ref-video`, cite them in the prompt as `Image 1` and `Video 1`, and quote the price from `--estimate`, which includes the pooled reference-token charge.
- **Must NOT:** pass `--start-image` alongside the references, send `--ref-audio` as the only reference, or use `--ar adaptive` when no reference is attached.

## 11. Source-video editing selects Gemini

- **Query:** "Edit this existing video into a rainy night version, about 8 seconds."
- **Must:** use `videodraft edit video <source> "..." --model gemini-omni-1.2-flash` for the source edit.
- **Must NOT:** treat the video as a first-frame image or create a project.

## 12. Image model follows quality and speed intent

- **Query:** "Make a quick inexpensive draft image, then I may refine it."
- **Must:** choose `nano-banana-2-lite` explicitly.
- **Must NOT:** blindly use the platform default or ask the user to select from the full catalog.

## 13. Poster text selects GPT Image 2.6 Flare

- **Query:** "Create a movie poster with the exact title THE LAST SIGNAL and the tagline WE WERE NEVER ALONE."
- **Must:** choose `gpt-image-2.6-flare` explicitly and preserve the exact requested text in the prompt. Choose `gpt-image-2.6-sunburst` when the request places extra emphasis on precision or intricate detail.
- **Must NOT:** choose a generic default without considering text-rendering quality, or pick a retired GPT Image 2.5 ID.

## 14. Multi-shot character video uses a reference-first grid

- **Query:** "Make a three-shot sequence of the same detective entering an apartment, searching the desk, and finding a key. Keep him consistent."
- **Must:** create/reuse a project, generate the shot images with Nano Banana 3 grid mode, then use the decoded shot images as start frames or references for the motion clips.
- **Must NOT:** independently generate three text-only video clips with no shared visual anchor.

## 15. Talking-head without a portrait creates the avatar first

- **Query:** "Make a vertical talking-head video explaining compound interest. Create the presenter too."
- **Must:** generate a clear front-facing 9:16 portrait with `nano-banana-3`, wait for its finished URL/file, then use it with `videodraft avatar create` and render at 720p with VEED Fabric. Confirm the combined generation and render spend.
- **Must NOT:** call generic `generate video` or attempt the avatar render without a character image.

## 16. Image quality enhancement uses Topaz

- **Query:** "This photo is correct but soft and small. Improve the quality and make it twice as large."
- **Must:** run `videodraft upscale image <source> --scale 2x` and return the enhanced result.
- **Must NOT:** regenerate the photo with an image model and risk changing its content.

## 17. Video quality enhancement preserves the clip

- **Query:** "Upscale this existing low-resolution clip to 2x without changing the content."
- **Must:** run `videodraft upscale video <source> --scale 2x`, allowing the CLI to upload the local source and wait for the async result.
- **Must NOT:** use `generate video`, change the motion, or create a project.

## 17b. Frame rate and slow motion use interpolation, not upscaling

- **Query:** "Make this 30fps clip play at 60fps, same resolution."
- **Must:** run `videodraft interpolate <source> --fps 60` and wait for the async result.
- **Must NOT:** run `upscale video`, regenerate the clip, or change its resolution.

## 18. Explicit video model overrides the task default

- **Query:** "Make a 6-second misty-lake clip using Veo 3.1."
- **Must:** pass `--model google-veo3.1` and use settings supported by Veo 3.1.
- **Must NOT:** replace it with Gemini Omni 1.2 Flash merely because Gemini is the general default.

## 19. Explicit legacy image model survives the grid workflow

- **Query:** "Use GPT Image 2 to make a consistent three-shot storyboard of the same detective."
- **Must:** preserve `gpt-image-2` for the shot-image/grid generation and use the decoded shots as later video references.
- **Must NOT:** silently replace the requested image model with GPT Image 2.6 or Nano Banana 3.

## 20. Incompatible explicit model is explained, not silently replaced

- **Query:** "Use Gemini Omni 1.2 Flash for a silent 15-second 4K video."
- **Must:** explain that Gemini Omni 1.2 Flash supports 3-15 seconds and 4K but always includes audio; recommend compatible alternatives for the requested 15-second silent output and wait for the user's choice.
- **Must NOT:** silently switch to Seedance, Kling, or Veo.

## 21. Explicit video model survives the project workflow

- **Query:** "Create a three-scene launch video and use Kling O3 for every generated motion clip."
- **Must:** create/reuse the project, establish consistent shot images, then pass `--model kling-o3` for each requested motion clip and attach the completed clips to the project timeline.
- **Must NOT:** use AI Production full-video mode, because that fixed path would silently replace the requested Kling O3 model with Seedance 2.

## 22. Routine generation skips the balance preflight

- **Query:** "Generate one 16:9 image of a lighthouse at dusk."
- **Must:** select the model and generate the image directly. If the paid request reports insufficient credits, surface the error and do not retry.
- **Must NOT:** call `videodraft credits` or `get_credits_balance` before this routine generation unless the user asked about their balance or supplied a budget.

## 23. Project scope follows the deliverable, not the word "project"

- **Query:** "Make a three-scene explainer about how heat pumps work, with a finished MP4."
- **Must:** create a project, build the storyboard and timeline, then export the final video even though the query never says "project."
- **Must NOT:** treat it as three unrelated standalone clips.

## 24. Script-only stops before storyboard production

- **Query:** "Write a 30-second launch-video script. I only need the script."
- **Must:** use `videodraft create "..." --script-only`, return the script-stage project/result, and stop.
- **Must NOT:** generate storyboard scenes, shot images, a production timeline, or an export.

## 25. Avatar preparation is free; Fabric render is paid

- **Query:** "Use this portrait and supplied script to make a 20-second talking-head video."
- **Must:** use `avatar create` without quoting or confirming a TTS charge, then estimate/confirm the VEED Fabric render at the chosen resolution before `avatar render`.
- **Must NOT:** describe `avatar create` or its bundled speech as a paid step. Optional portrait generation/upscaling remains separately paid when needed.

## 26. One-off portrait plus supplied audio uses direct Fabric

- **Query:** "Animate this portrait to speak this audio. I do not need a reusable avatar."
- **Must:** use `videodraft avatar fabric <portrait> --audio <audio>` and confirm the direct Fabric cost.
- **Must NOT:** create a managed avatar record or use generic `generate video`.

## 27. Existing video plus replacement audio uses Sync Labs

- **Query:** "Lip-sync this finished presenter video to this translated voiceover."
- **Must:** use `videodraft avatar lipsync <video> --audio <audio>` and preserve the supplied video and audio.
- **Must NOT:** send the video's first frame to Fabric or regenerate the presenter.

## 28. Existing-video edit uses the video-edit category

- **Query:** "Use this style image to turn my existing product clip into a warm evening scene. Keep its motion and audio."
- **Must:** run `videodraft edit video <video> "..." --ref <image> --preserve-audio` with an explicit active `--model` that can preserve source audio (`happy-horse-video-edit` or `kling-o3-video-ref-edit`), because the preferred default `gemini-omni-1.2-flash` regenerates the audio track.
- **Must NOT:** send the model id to generic `generate video`, replace the source video with a text-only generation, or claim Gemini Omni 1.2 Flash will keep the original audio.

## 28a. A plain source edit takes the preferred model by default

- **Query:** "Make it snow in this 6-second clip."
- **Must:** run `videodraft edit video <video> "..."` and let the server select `gemini-omni-1.2-flash`, or name it explicitly. No `--model` guess based on how many reference images were passed.
- **Must NOT:** default to `grok-imagine-video-edit`, `happy-horse-video-edit`, or another specialist when nothing about the request rules Gemini out. Wan 2.7 is retired and must not be suggested.

## 28b. A source longer than 15s surfaces the choice instead of truncating silently

- **Query:** "Restyle this 30-second clip to look like winter."
- **Must:** recognise that the preferred edit model caps the source at 15s, present the returned `needs_model_choice` options (what each model would edit, what it would drop, what it would cost) or the chunked native-editor route, and let the user decide.
- **Must NOT:** silently submit to a model that edits only the first 8-15 seconds, or report the result as a full-length edit. If a truncating model is chosen, say how many seconds are dropped.

## 29. Motion reference uses motion control

- **Query:** "Make this character image perform the movement in this dance clip."
- **Must:** use `videodraft edit motion <image> "..." --motion-video <video>` with Kling V3 Motion Control by default.
- **Must NOT:** treat the motion video as general creative inspiration or omit the subject image.

## 30. An exact-length sung track uses ElevenLabs Music v2.5

- **Query:** "Make a 45-second synthwave song with a female singer and lyrics about neon rain."
- **Must:** run `videodraft generate music "..." --model elevenlabs-music-v2.5 --length 45` and quote the cost with that model first.
- **Must NOT:** promise exact duration from Lyria, or name `elevenlabs-music-v1`, which is retired and runs on v2.5. Lyria 4 supports vocals and is preferred for songs of about 45 seconds and up when exact timing is not required.

## 31. A song built section by section uses a composition plan

- **Query:** "Write a one-minute pop song: a 10-second intro, a verse with these lyrics, then a big chorus. Match the feel of this reference clip."
- **Must:** build the song with repeatable `--section` (or `--plan`), which picks `elevenlabs-music-v2.5` without `--model`; add the clip with `--ref-audio`; quote the plan's total with `--estimate` before generating. Keep each section within 3-120 seconds and the song within 300 seconds.
- **Must NOT:** send a prompt, `--length` or `--instrumental` together with a plan, or keep the style reference while the user's own ElevenLabs key is connected.

## 32. A stateless MCP host passes back the session handle

- **Query:** (over an MCP host that sends no conversation id) "Make three product shots of this watch on marble."
- **Must:** call `name_current_ai_studio_session` once with a short task title before the first generation. When the result has `pass_session_id: true`, pass its `session_id` to all three `generate_image` calls.
- **Must NOT:** drop the returned `session_id` (the images would land in the shared "Agent (MCP)" session), call `name_current_ai_studio_session` again for each image, or pass a `session_id` when the result does not say `pass_session_id: true`.

## 33. A short high-resolution lip sync from existing audio uses H3 Max Lip Sync

- **Query:** "Make this portrait sing the first 12 seconds of this song at 1080p. Use MiniMax."
- **Must:** use `videodraft avatar h3-lipsync <portrait> --audio <song> --resolution 1080P`, quote the cost with `--estimate` (billed per second on the audio length clipped at 14.8s), and say that only the first 14.8 seconds of audio are used.
- **Must NOT:** send a prompt or duration (the model takes neither), use generic `generate video`, create a managed avatar record, or turn on `--safety-checker` unless the user asked for it.

## 34. Lip sync without transcription only when the user asks

- **Query:** "Lip-sync this headshot to my voice memo, and don't transcribe the audio."
- **Must:** use `videodraft avatar h3-lipsync <portrait> --audio <memo> --no-transcription`, keeping the default 768P unless the user asks otherwise.
- **Must NOT:** pass `--no-transcription` when the user did not ask for it (transcription is on by default), or add a prompt.

## Lyria 4 full-song preference

- **Query:** "Make a full cinematic song, roughly two minutes, with Hindi vocals."
- **Must:** use `lyria-4` (by name or by leaving `--model` out), quote the price from `--estimate`, and put the desired duration (or `--length`), language and vocal style in the prompt.
- **Must NOT:** substitute an older Lyria, insist Lyria cannot sing, or promise an exact length.
- **Companion query:** "Make a quick 30-second piano loop, no vocals." Run `videodraft generate music "..." --model elevenlabs-music-v2.5 --length 30 --instrumental`, because Lyria 4 songs start at about 45 seconds. Use `lyria-3-clip-preview` only when the user names it.
- **Companion query:** "Use my own Fal key for the music." Leave `--model` out. The server runs `lyria-3.5` on that key at zero VideoDraft credits, and a named `lyria-4` is refused there.

## A change to a Lyria 4 song is an edit

- **Query:** (after a Lyria 4 song) "Love it, but make the last chorus bigger."
- **Must:** run `videodraft generate music "Make the last chorus bigger" --edit <generation_id>` with that one change, quoted first with `--estimate`, and say the result is a new song at the same price and the original stays.
- **Must NOT:** write a new song from the old prompt, put several changes in one edit, add `--ref-audio`, or try to edit a song made with another model or more than 54 days ago.

## A song follows the user's own clip

- **Query:** "Turn this drum loop into a full song and give me a WAV." (with a local file)
- **Must:** run `videodraft generate music "<what to add to the clip>" --ref-audio <clip> --format wav`. The clip must be an instrumental MP3 or WAV of 3-307 seconds, up to 70 MB.
- **Must NOT:** add `--plan`, `--section` or `--ref-start` (they make it an ElevenLabs style reference), or send a clip with singing or speech.

## Free stock b-roll is searched before it is generated

- **Query:** "I need a few seconds of a busy highway at night for the intro."
- **Must:** run `videodraft stock search "busy highway at night"`, pick a result, import it with `videodraft stock import <ref>` (free, zero credits), and use the returned CDN URL as the media.
- **Must NOT:** spend credits on `generate video` for ordinary b-roll without offering stock first, place a `preview_url` thumbnail as media, or hotlink the provider URL instead of importing.
- **Companion query:** "Who do I credit for that clip?" Read the creator and provider page back from the search or import result.

## An unnamed video model comes from Tier 1

- **Query:** "Make a 20-second single take of a drone flying through a canyon."
- **Must:** pick `seedance-2.6` (the Tier 1 model for 16 to 30 seconds) and pass it explicitly with `--model`.
- **Must NOT:** pick `seedance-2.5`, `wan-3.0`, `flux-3` or another Tier 2 model because it also reaches 20 seconds.
- **Companion query:** "Same shot, but use Wan 3." Use `wan-3.0`. A model the user names always wins.

## A talking character speaks from the prompt

- **Query:** "Here is my character. Make her walk into the cafe and say 'Sorry I'm late'."
- **Must:** use `videodraft generate video` with the image as a start frame or reference and the line written in the prompt, in quotes, on a model that speaks natively (`gemini-omni-1.2-flash`, `seedance-2.6`, `seedance-2`, `kling-3.0` or `kling-o3`).
- **Must NOT:** generate a silent clip, run `generate voiceover`, and then `avatar lipsync` them together; or send this in-scene shot to `avatar fabric`.
- **Companion query:** "Dub this finished clip into Spanish with this audio." That is the one job for `videodraft avatar lipsync`.

## Seedance has no real-people option

- **Query:** "Animate this photo of me with Seedance 2."
- **Must:** run `videodraft generate video ... --model seedance-2` with no real-people flag, quote the price from `--estimate`, and say it costs the higher rate (the estimate's `higher_rate_cost`) if the video can't be made at the lower rate, which is likely for a real person's photo.
- **Must NOT:** add `--allow-real-people` or `--no-allow-real-people`, call the price approximate, name providers, or warn that Seedance cannot do real people.
- **Companion query:** "Cheapest possible Seedance clip of a paper-craft fox." Still no real-people flag. Lower the cost with `--quality mini`, a lower resolution or a shorter duration.

## A native edit request is one recipe

- **Query:** (in VideoDraft ADE, with the editor MCP) "Open my Launch project, put the intro clip at the start, warm it up a little, add a vignette and a 'Day One' title."
- **Must:** open it with `project_manage` (`operation: "project"`, `action: "open"`), plan from the snapshot the open returns, then send one `edit_apply` recipe: `place` with `as`, then `grade` (`adjustments.temperature` above 6500), `effects` (`finish.vignette` with a positive `strength`) and `title`, with the later actions naming the clip as `@name`.
- **Must NOT:** call `edit_snapshot` before the first edit, split the request into several recipes, pass a factor like 1.2 where a grade control takes a signed percent, or fall back to hosted `produce` / `export`.

## "This clip" comes from the user's selection

- **Query:** "Speed this clip up to 2x."
- **Must:** take a fresh `edit_snapshot` (a one-frame window is enough), act on its `selection.clipIds`, and send `edit_apply` `adjust` with `speed: 2`.
- **Must NOT:** ask which clip when the snapshot names a selection, or guess from the timeline.

## Caption files go in through the library and out through delivery

- **Query:** "Add the captions from subs.srt, then export the video and a WebVTT file."
- **Must:** `library_manage` `import` with the `.srt` path (its captions land on a new caption track, not in the library), then `delivery_manage` `submit` once with `mode: "video"` and once with `mode: "vtt"`, and follow both with `delivery_manage` `jobs`. Report any export check findings as warnings on a finished export.
- **Must NOT:** poll the `.srt` import as media, place it as a clip, or call the export failed because the check found something.

## A re-rendered shot is replaced, not rebuilt

- **Query:** "Swap shot 3 for this new render and keep everything else."
- **Must:** import the new file, poll `library_manage` `list` until its `generationStatus` is gone, then send `edit_apply` `replace` with the clip and the new `mediaRef` (default `trim: "keep"`), so its timing, grade, effects and keyframes stay.
- **Must NOT:** remove and re-place the clip, or rebuild its grade by hand.

## An earlier editor follows its own catalog

- **Query:** (the editor's tools include no `edit_apply`) "Trim the first two seconds off the opening clip."
- **Must:** follow the live tool descriptions and schemas that editor offers, keeping the working rules (serial writes, frames on the timeline, seconds in the source).
- **Must NOT:** call `project_manage`, `edit_apply` or another v2 tool the catalog does not list.

## A quick or cheap voiceover uses Turbo

- **Query:** "Read this long script as a quick draft voiceover, and keep it cheap."
- **Must:** keep the ElevenLabs voice and run `videodraft generate voiceover ... --mode turbo`; quote the price from `videodraft costs voiceover --chars <n> --mode turbo`.
- **Must NOT:** switch to a Google voice to save credits, or pass `--mode` with a cloned `custom-*` voice.
- **Companion query:** "Now the final version in the best quality." Run it without `--mode`, so Standard (Eleven v4) applies.

## A personal provider key stays exclusive

- **Query:** (the user's Pika key is selected in Settings) "Make a GPT Image 2.6 poster for my bakery."
- **Must:** pass an explicit `--quality` (`low`, `medium`, `high`, `xhigh` or `max`), since that connection has no `auto`; if the server still reports the model or a setting as unsupported, tell the user.
- **Must NOT:** retry on VideoDraft credits or another key, drop a requested control, or switch models just to get the job accepted.

## A Fal key runs GPT Image 2.6 at every quality

- **Query:** (the user's Fal key is turned on) "Make a GPT Image 2.6 Sunburst product shot at max quality."
- **Must:** run `videodraft generate image --model gpt-image-2.6-sunburst --quality max`, which runs on the user's key.
- **Must NOT:** lower the quality, retry on VideoDraft credits, or switch models.

## FLUX 3 image only when asked for

- **Query:** "Make a 4K poster of a rainy neon street with FLUX 3."
- **Must:** run `videodraft generate image --model flux-3-image --resolution 4K` with the requested ratio, and quote the price from `--estimate`.
- **Must NOT:** use the FLUX 3 video model (`flux-3`), pass `--seed` (FLUX 3 image has none), or pick FLUX 3 image for a plain image request that names no model.

## Meshy 3D uses geometry_resolution

- **Query:** "Make a detailed 3D armchair with the sharpest geometry you can."
- **Must:** run `videodraft generate 3d --model meshy-7 --option geometry_resolution=4k` (meshy-7 runs Meshy 7.5) and quote the price from `--estimate`.
- **Must NOT:** pass the deprecated `ultra_mode`, or a `model_type` other than `standard` (`lowpoly` and `smart-topology` are gone).

## Meshy 3D game-ready asset uses low-poly

- **Query:** "Turn this product photo into a game-ready 3D asset I can drop into Unity."
- **Must:** run `videodraft generate 3d --model meshy-7 --ref <photo> --option add_low_poly=true` and quote the price from `--estimate` (40 credits for the low-poly model, refunded if Meshy cannot make it).
- **Must NOT:** pass `model_type=smart-topology` or `lowpoly`, or remesh the main model instead of asking for the separate low-poly model.

## A cheaper 3D object uses Seed3D

- **Query:** "Make a 3D model of this radio from my photo. Keep it cheaper than the usual model."
- **Must:** run `videodraft generate 3d --model seed3d-3.0 --ref <photo>` and quote the price from `--estimate`.
- **Must NOT:** pass a prompt with it, promise a preview image or other file formats, or use Seed3D when the user names no model and no budget.

## A Seed3D character that will be rigged stays light

- **Query:** "Use Seed3D on this character picture, then rig it."
- **Must:** generate with `--option geometry_quality=high` (or `low` or `medium`) and `--option face_count=300000` or less, then run `videodraft rig 3d --asset <asset_id>` and quote both prices from `--estimate`.
- **Must NOT:** generate at the default `xhigh`, whose 2 million triangles are over the 380,000 rigging limit, or set `face_count=300000` with `xhigh` or `ultra`.

## An Ideogram 4.6 edit keeps the source image

- **Query:** "With Ideogram, turn the sky in this photo into a sunset and keep everything else exactly as it is."
- **Must:** run `videodraft generate image --model ideogram-v4.6 --source-image <photo> --edit-precision high` with Auto size (no `--image-width`/`--image-height`) and a `--quality` of `low`, `medium` or `high`.
- **Must NOT:** pick the retired `ideogram-v4`, request 4K at `--quality very_low`, or set a custom size on a precise edit.

## A price question gets a live quote

- **Query:** "How much would a 10-second Kling 3.0 Pro video with audio cost?"
- **Must:** run `videodraft costs kling-3.0 --type video --duration 10 --quality pro --audio` (or the generate command with `--estimate`) and report the number it returns.
- **Must NOT:** quote a price from memory, the skill or older notes, or start a paid generation to find out.

## A dense infographic gets more thinking

- **Query:** "Make an infographic poster that explains the water cycle in five labeled steps."
- **Must:** run `videodraft generate image` with Nano Banana 3 (the default, or `--model nano-banana-3`) and `--thinking-level high` (or `medium`), and quote the price from `--estimate`.
- **Must NOT:** pass `--temperature` to Nano Banana 3 or 2.1, pass `--thinking-level` to a model other than Nano Banana 3 or 2.1, or say thinking costs extra.

## A voice request searches the live catalog

- **Query:** "Find me a warm British female narrator voice for this explainer."
- **Must:** run `videodraft models voices --search "warm narrator" --accent british --gender female --json` (adding `--language en` or `--source library` as needed), offer a few matching voices by name, and fetch more with `--page-token <next_page_token>` and the same filters when none fit.
- **Must NOT:** pick a voice id from memory or an old list, or assume a premade voice exists in a connected ElevenLabs account.

## A Final Cut Pro export asks for the FCP flavor

- **Query:** (in VideoDraft ADE, with the editor MCP) "Export this timeline so I can finish it in Final Cut Pro."
- **Must:** `delivery_manage` `submit` with `mode: "fcpxml"` and `fcpxmlTarget: "fcp"`, then follow the job with `delivery_manage` `jobs`.
- **Must NOT:** leave out `fcpxmlTarget` (the default writes the Resolve flavor), or send Final Cut Pro an XMEML `xml` export.
- **Companion query:** "Export it for DaVinci Resolve." Use `mode: "xml"`.

## Provider keys are managed in Settings

- **Query:** (in VideoDraft ADE) "Use my own Fal key for images from now on."
- **Must:** send the user to Settings → Media providers in VideoDraft ADE, or Settings → API Keys on the web, to save and select the key.
- **Must NOT:** ask the user to paste the key into the chat, or claim the key is selected before the user confirms it in Settings.

## A chosen creative app keeps the edit

- **Query:** (in VideoDraft ADE, with `creative_apps` exposed) "Cut these three clips into a 20-second teaser in DaVinci Resolve."
- **Must:** read the `resolve` guide from `creative_apps` first, build the edit in Resolve with the tools that are actually present, keep the project editable, and verify the saved project and output.
- **Must NOT:** build it in a native `.vdproject`, call hosted `produce` or `export`, or move to another app after a Resolve error without telling the user.
- **Companion query:** (a `<creative_routes>` block selects Premiere Pro) "Do this one in Final Cut Pro." The request in the chat wins over the saved route.

## An existing external project stays in its app

- **Query:** (in VideoDraft ADE, the project being edited is an After Effects project) "Swap the music for something calmer."
- **Must:** generate the new track with the cloud CLI or MCP if one is needed, then make the change in the After Effects project.
- **Must NOT:** rebuild the edit in a new native or hosted project unless the user asks to move it.

## Missing app tools are explained, not invented

- **Query:** (in VideoDraft ADE, with no `creative_apps` or `creative_mcp` tools) "Finish this edit in Unity."
- **Must:** use the Unity tools that are actually available, or explain that this route is missing.
- **Must NOT:** invent `videodraft` commands for Unity, or assume a Unity connector is installed.

## With no app chosen, the native editor is the default

- **Query:** (in VideoDraft ADE, with `videodraft_editor`, no chosen app and no external project) "Turn this idea into a 30-second vertical ad."
- **Must:** generate the assets in the cloud, import them into a native project, assemble there, and export with `delivery_manage` `submit`.
- **Must NOT:** call hosted `produce` or `export` unless the user asks for the web workflow.

## The editing app does not change generation billing

- **Query:** (Blender selected in `<creative_routes>`) "Make a 6-second clip of the product turning and add it to my Blender scene."
- **Must:** choose the model and payer and confirm the cost exactly as for any other clip, then add the clip in Blender.
- **Must NOT:** switch models, payers or spending limits because the destination is Blender.

## A Kling with no version is Kling 4.5 Preview

- **Query:** "Make a 12-second Kling video of a lighthouse at dusk."
- **Must:** run `videodraft generate video "<prompt>" --model kling-4.5-preview --duration 12`, quoted first with `--estimate`, and say a 1080p clip can take up to about 40 minutes.
- **Must NOT:** pass `--quality`, `--no-audio`, `--seed` or `--segment`, or pick it ahead of Gemini Omni 1.2 Flash for a short clip that names no model.
- **Companion query:** "Same shot with my character element and her voice." Use `kling-3.0` with `--start-image` and `--element`, because Kling 4.5 Preview takes no elements or voices.
- **Companion query:** "Use Kling to make a clip that ends on this photo." Say Kling 4.5 Preview also needs a start image and ask for one, or offer HappyWan, which takes an end image alone (`--model happy-wan --end-image <photo>`). Don't send `--end-image` alone to Kling or make up a start image.

## Kling 4.5 Preview keeps people and products from reference images

- **Query:** "Use Kling to show this woman unboxing these headphones, vertical, 8 seconds." (with two photos)
- **Must:** run `videodraft generate video "@Image1 unboxes the headphones from @Image2 ..." --model kling-4.5-preview --ref <woman> --ref <headphones> --ar 9:16 --duration 8`, quoted first with `--estimate`, with the photos in the order the prompt cites them.
- **Must NOT:** pass `--start-image` or `--end-image` beside `--ref`, send more than 9 images, cite an image that is not attached, or leave the prompt out.
- **Companion query:** "Also copy the camera move from this clip." Say that Kling 4.5 Preview takes no reference videos and offer `seedance-2.6` with `--ref-video`.

## A Kling 4.5 Preview draft becomes a 1080p final

- **Query:** "Give me a cheap Kling 4.5 test of this shot first, then finish it if I like it."
- **Must:** run `videodraft generate video "<prompt>" --model kling-4.5-preview --draft`. As soon as the draft finishes, show it, quote `videodraft finalize-draft <id> --estimate`, and ask right away whether to render the final, naming the deadline the CLI printed (about an hour). On a yes, run `videodraft finalize-draft <id>`.
- **Must NOT:** promise the final for later, render the prompt again at 1080p while the draft is still open (that is a different take), pass `--resolution 4k`, or draft first when the user only asked for a finished clip (a draft plus its final costs more than going straight to 1080p).
- **Companion query:** (the next day) "OK, finish that draft." Say Kling keeps a draft for only about an hour, then quote a new 1080p clip from the same prompt and say it will be a different take.
- **Companion query:** "The wait timed out." Run `videodraft wait <job> --wait-timeout 45m`. Never submit it again.
- **Companion query:** (`generate video` ended with "The connection to VideoDraft was lost") "Try again." Look for the clip with `videodraft generations --type video` first, because the job may have started and may be charged. Submit again only when it isn't there.

## Kling 4.0 only when asked for

- **Query:** "Make a 12-second Kling 4.0 video of a lighthouse at dusk in 1080p."
- **Must:** run `videodraft generate video --model kling-4.0 --duration 12 --resolution 1080p` and quote the price from `--estimate`.
- **Must NOT:** pass `--quality`, `--no-audio` or an auto duration, or pick Kling 4.0 for a video request that names no model.

## A Kling 4.0 reference video is quoted by its length

- **Query:** "With Kling 4.0, make a 5-second clip that copies the camera move in this 8-second video."
- **Must:** quote with `videodraft costs kling-4.0 --type video --duration 5 --ref-video-seconds 8` (or `--estimate` with the `--ref-video`), then run `videodraft generate video --model kling-4.0 --ref-video <clip> --duration 5` with a prompt that cites @Video1.
- **Must NOT:** quote without the reference length, or pass `--end-image` in reference mode.

## A long whole-source edit uses Kling 4.0 Video Edit

- **Query:** "Turn this whole 20-second clip into a snowy night."
- **Must:** run `videodraft edit video <clip> "<prompt citing @Video1>" --model kling-4.0-video-edit`, quoted with `videodraft costs kling-4.0-video-edit --type video --ref-video-seconds 20`.
- **Must NOT:** cut the clip to fit a 10-second edit model, or pass `--ref-video` to an edit.

## Kling 4.0 Flash only when asked for

- **Query:** "Make a quick 8-second Kling 4.0 Flash clip of a paper boat in the rain."
- **Must:** run `videodraft generate video --model kling-4.0-flash --duration 8` (720p, its only resolution) and quote the price from `--estimate`.
- **Must NOT:** pass `--resolution 1080p`, `--segment`, `--end-image` or a `voice_id` on an `--element`, or pick Kling 4.0 Flash for a video request that names no model.

## A Kling 4.0 Flash edit keeps to its 20-second source

- **Query:** "Use Kling 4.0 Flash to turn this 12-second clip into a snowy night."
- **Must:** run `videodraft edit video <clip> "<prompt citing @Video1>" --model kling-4.0-flash-video-edit`, quoted with `videodraft costs kling-4.0-flash-video-edit --type video --ref-video-seconds 12`.
- **Must NOT:** pass `--resolution 1080p` or `--preserve-audio`, or send it a source longer than 20 seconds (offer `kling-4.0-video-edit` for a source up to 30 seconds instead).

## A looping animated GIF comes from GPT Image 2.6

- **Query:** "Make me a looping GIF sticker of a paper boat bobbing on waves."
- **Must:** quote with `--estimate`, then run `videodraft generate image "<prompt describing the motion and a seamless loop>" --model gpt-image-2.6-flare --gif` (8 frames unless asked, since 2-8 frames cost the same), with `--ar` for the frame shape.
- **Must NOT:** pass `--resolution`, use a video model for a short sticker loop, or attach the GIF to a storyboard shot or batch.

## A GIF animates a given subject

- **Query:** "Turn this logo into a 12-frame looping GIF, a bit slower than usual."
- **Must:** run `videodraft generate image "<prompt>" --model gpt-image-2.6-flare --gif --frames 12 --frame-ms 200 --ref <logo>`, quoted first with `--estimate`.
- **Must NOT:** pick a model other than GPT Image 2.6 for the GIF, or claim 12 frames cost the same as 8.

## GenJutsu motion transfer by name

- **Query:** "Use GenJutsu to make my character perform the dance in this video."
- **Must:** run `videodraft edit motion <character image> --model genjutsu --motion-video <video>` (720p unless asked) and quote it with `--estimate`.
- **Must NOT:** pass Kling-only motion flags, Elements, a seed or an aspect ratio, or fall back to Kling motion control without saying so.

## A transparent cutout uses background removal

- **Query:** "Remove the background from this product photo and give me a transparent PNG."
- **Must:** run `videodraft remove-background image <photo> --download <name>.png`.
- **Must NOT:** generate a new image from a prompt, send a thumbnail, or save the cutout as JPEG.
- **Companion query:** "Now do the same for this clip of me talking." Quote with `videodraft remove-background video <clip> --estimate`, then run it with the default `--subject person` and save it as `.webm`.

## MAGI-2 only when it fits or is asked for

- **Query:** "Make a 20-second 1080p clip with sound of this woman walking through a night market, using this camera move." (with an image and a video)
- **Must:** keep Gemini Omni or Seedance first when they fit; if the user names MAGI-2 or wants the low-cost 1080p option, run `videodraft generate video "<prompt citing the reference image and video>" --model magi-2 --ref <image> --ref-video <video> --duration 20 --ar 16:9`, quoted first with `--estimate`.
- **Must NOT:** pass `--start-image` together with references, `--resolution`, `--no-audio`, `--seed` or a quality tier, or pick MAGI-2 ahead of the other Tier 1 video models on its own.

## A lost MAGI-2 submission is retried with the same key

- **Query:** "The MAGI-2 command timed out. Try again."
- **Must:** rerun the identical command with `--idempotency-key <the key from the first result>` and poll the returned job.
- **Must NOT:** submit with a new key, which could start and charge a second job.

## A Cloud render quote before a long render

- **Query:** "How long and how many credits will frames 1-2400 of this .blend take on the cloud?"
- **Must:** run `videodraft render blender <scene.blend> --frames 1-2400 --test` (3 paid frames, a few credits) and report its first-frame time, steady time per frame and the estimate it prints, labelled as an estimate.
- **Must NOT:** submit the whole range to find out, or quote a time without a test.

## Many render ranges go in one batch

- **Query:** "Render these 30 shot ranges on the cheapest GPU and tell me the job ids."
- **Must:** write the ranges to a file (`scene, frames, name, gpu` per line, gpu `quarter`) and run `videodraft render batch <file>`, then report its table; rerun the same batch only for lines it says have no job (a retry never starts a second copy).
- **Must NOT:** loop `render blender --no-wait` 30 times by hand, or submit a range again because its reply was slow.

## The default GPU size is auto

- **Query:** "Render frames 1-240 of scene.blend in the cloud."
- **Must:** run `videodraft render blender scene.blend --frames 1-240` without `--gpu` (auto: half, moving to full by itself if the scene runs out of GPU memory), and pass on the hint it prints about `--gpu full` and `--gpu quarter`.
- **Must NOT:** add `--gpu full` unless the user is in a hurry or the scene is heavy, or resubmit an auto job that moved to full.

## HappyWan only when it fits or is asked for

- **Query:** "Make one continuous 40-second take of a drone flying over a canyon at sunrise, with sound."
- **Must:** pick HappyWan, the Tier 1 model for one take past 30 seconds, quote with `--estimate`, then run `videodraft generate video "<prompt>" --model happy-wan --duration 40`.
- **Must NOT:** pick HappyWan for a request of 30 seconds or less that names no model, or pass `--seed` or `--negative`.

## A HappyWan edit goes through generate video

- **Query:** "With HappyWan, restyle this 20-second clip as a watercolor painting, using these two style images."
- **Must:** quote with `videodraft generate video "<prompt citing Image 1 and Image 2>" --model happy-wan --source-video <clip> --video-task edit --ref <img1> --ref <img2> --source-seconds 20 --estimate`, then run the same command without `--estimate`.
- **Must NOT:** use `videodraft edit video` (it does not take HappyWan), or pass `--duration`, `--auto-duration`, `--ar`, `--start-image` or `--end-image` with the edit.
- **Companion query:** "Now make it 10 seconds longer." Run `videodraft generate video "<prompt>" --model happy-wan --source-video <edited clip> --extend --duration 10`, and say the result is only the new 10-second segment.

## HappyWan Prime only when speed matters or it is named

- **Query:** "Same 40-second canyon take, but I need it rendered as fast as possible."
- **Must:** quote with `--estimate`, say Prime costs about 40% more per output second than HappyWan, then run `videodraft generate video "<prompt>" --model happy-wan-prime --duration 40`.
- **Must NOT:** pick `happy-wan-prime` when the user did not ask for speed or name it, or send a Prime edit through `videodraft edit video`.

## A single take past 45 seconds uses PixVerse V7

- **Query:** "I need one unbroken 60-second shot that walks through our whole showroom, with sound."
- **Must:** quote with `--estimate`, say why a Tier 2 model is needed (no Tier 1 model renders one take past 45 seconds), then run `videodraft generate video "<prompt>" --model pixverse-v7 --duration 60`.
- **Must NOT:** pass `--auto-duration`, `--quality`, `--negative` or `--end-image`, or pick `pixverse-v7` for a shorter clip when the user did not name it.
- **Companion query:** "With PixVerse, make 10 seconds that follow the camera move in this 6-second clip, starring this character." Run `videodraft generate video "<prompt citing @Image1 and @Video1>" --model pixverse-v7 --ref <character> --ref-video <clip> --ref-video-seconds 6 --duration 10`, quoted first with `--estimate`: the 6 reference seconds are billed on top of the 10.
- **Companion query:** "Start exactly on this frame." Use `--start-image` alone, without `--ref` or `--ar`.

## Muse Video 2 by name

- **Query:** "Use Muse Video 2 for a 10-second vertical clip of Maya, from this photo, saying 'We open at nine.'"
- **Must:** quote with `--estimate`, then run `videodraft generate video "<prompt with Maya from @Image1 and the quoted line>" --model muse-video-2 --ref <photo> --duration 10 --ar 9:16`.
- **Must NOT:** pass `--resolution 1080p`, `--end-image`, `--no-audio`, `--seed`, `--negative` or `--quality`, use `--start-image` together with `--ref`, or pick Muse Video 2 over Gemini Omni 1.2 Flash for a plain request that names no model.

## A Muse Video 2 edit keeps its source's length

- **Query:** "With Muse Video 2, make the jacket in this 8-second clip red, and keep the sound."
- **Must:** quote with `videodraft generate video "<prompt citing @Video1 and ending with: Keep @Video1's original audio unchanged.>" --model muse-video-2 --source-video <clip> --source-seconds 8 --video-task edit --estimate`, then run the same command without `--estimate`.
- **Must NOT:** use `videodraft edit video` (it does not take Muse Video 2), pass another `--duration` (the edit would no longer match the 8-second sound), or say the source's seconds are free.
- **Companion query:** "Now continue it for 10 seconds." Run `videodraft generate video "<prompt that says the previous video>" --model muse-video-2 --source-video <clip> --extend --duration 10`, without `--ref-video` or an @Video tag, and say the result is only the new clip.

## Muse Image 2 names each reference once

- **Query:** "With Muse Image 2, put the shoes from the second photo on the runner in the first, six versions as PNG."
- **Must:** run `videodraft generate image "<prompt citing @Image1 and @Image2 once each>" --model muse-image-2 --ref <runner> --ref <shoes> --num 6 --format png`.
- **Must NOT:** pass `--seed`, `--quality` or `--background`, cite an image that is not attached, or pick Muse Image 2 over Nano Banana 3 for a request that names no model.

## FLUX 3.1 for 4K with sound and references

- **Query:** "Make a 10-second 4K clip with sound of this sneaker turning on a pedestal, lit like these two mood images." (with three images)
- **Must:** quote with `--estimate`, then run `videodraft generate video "<prompt citing image 1, image 2 and image 3>" --model flux-3.1 --ref <sneaker> --ref <mood1> --ref <mood2> --duration 10 --resolution 2160p`.
- **Must NOT:** pass `--start-image` together with `--ref`, or `--end-image`, `--keyframe`, `--seed` or `--no-audio`, or send more than 8 references in total.
- **Companion query:** "Make a cheaper, quicker draft first." Add `--quality fast` (the same as `--model flux-3.1-fast`) and quote it again with `--estimate`.

## Timed keyframes still go to FLUX 3 Max

- **Query:** "Animate through these three storyboard frames, hitting the second at 4 seconds and the third at 8."
- **Must:** run `videodraft generate video "<prompt>" --model flux-3-max --keyframe <frame1>@0 --keyframe <frame2>@4 --keyframe <frame3>@8 --duration 8`, quoted first with `--estimate`.
- **Must NOT:** send keyframes or an end frame to `flux-3.1`, which takes a start frame only, or combine keyframes with `--start-image` or `--end-image`.

## Nano Banana 2.1 by name stays on 2.1

- **Query:** "Use Nano Banana 2.1 to make a 16:9 thumbnail of a lighthouse at dusk."
- **Must:** run `videodraft generate image "<prompt>" --model nano-banana-2.1 --ar 16:9`.
- **Must NOT:** switch to the default `nano-banana-3`, or pass `--background`, `--resolution 8K` or a 4:1, 1:4, 8:1 or 1:8 ratio to 2.1.

## A transparent cutout comes from Nano Banana 3

- **Query:** "Make a sticker of a cartoon cactus with a transparent background."
- **Must:** run `videodraft generate image "<prompt>" --background transparent` on Nano Banana 3 (the default, or `--model nano-banana-3`) and keep the `.png` extension when downloading.
- **Must NOT:** generate an opaque image and then pay for `remove-background`, or pass `--background transparent` to Nano Banana 2.1.

## An 8K still warns about the wait

- **Query:** "Generate an 8K poster-size image of a misty mountain range."
- **Must:** quote with `videodraft generate image "<prompt>" --resolution 8K --estimate`, then run it on Nano Banana 3 (the CLI waits up to 20 minutes for 8K).
- **Must NOT:** pick another model for 8K, or resubmit while the job is still running.
