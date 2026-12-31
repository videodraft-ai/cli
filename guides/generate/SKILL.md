---
name: videodraft-generate
description: Make or change images, video, audio, presenters and 3D models with VideoDraft. Use for a new picture or clip, an edit, an upscale, a cutout, a voiceover, music, a sound effect, dubbing, lip-sync, motion transfer or a mesh.
---

# Generate: image, video, audio, avatar, 3D

One picture, clip or sound is a finished result: make it directly, without a project. Related pieces are kept together by themselves; give the group a name once, before the first one: `videodraft sessions name "Purple Seal Rescue Short"` (3 to 6 words about the work).

```bash
videodraft generate image "a red fox in snow, cinematic" --ar 16:9 --download ./media/
videodraft generate video "slow dolly over a misty lake" --model gemini-omni-1.2-flash --duration 6 --download ./media/
```

## Pick the command

<!-- commands: generate -->

**Image**

- `generate image`: Make or edit an image (credits)
- `remove-background image`: Remove an image's background (credits)
- `upscale image`: Upscale or clean up an image (credits)
- `describe`: Describe an image

**Video**

- `generate video`: Make a video clip (credits)
- `edit video`: Edit an existing video (credits)
- `edit motion`: Move a picture like another video (credits)
- `upscale video`: Upscale a video (credits)
- `interpolate`: Slow down a video, or make it smoother (fps) (credits)
- `remove-background video`: Remove a video's background (credits)
- `finalize-draft`: Finish a Seedance draft. Finish a Kling draft (credits)

**Audio**

- `generate voiceover`: Voiceover (credits)
- `generate dialogue`: Dialogue with several voices (credits)
- `generate audio`: Speech, music and sound in one track (credits)
- `generate music`: Music and songs (credits)
- `generate sound-effect`: Sound effect (credits)
- `generate voice-changer`: Change a voice (credits)
- `generate dub`: Dub: translate speech into another language (credits)

**Avatar**

- `avatar script`: Write a presenter script
- `avatar create`: Set up a presenter
- `avatar render`: Render the presenter (credits)
- `avatar fabric`: Make a portrait talk (credits)
- `avatar h3-lipsync`: Portrait lip-sync up to 2K (credits)
- `avatar lipsync`: Match lips to new audio (credits)

**3D**

- `generate 3d`: Make a 3D model (credits)
- `rig 3d`: Rig a 3D character (credits)

**Voices**

- `models voices`: Find a voice
- `kling-voices list`: Your Kling voices
- `kling-voices create`: Clone a voice for Kling videos (credits)
- `kling-voices delete`: Delete a Kling voice

**Files in and out**

- `upload`: Upload a file
- `download`: Download a result

**Jobs**

- `wait`, `status`: Follow a generation

<!-- /commands -->

`videodraft tools show <command>` prints one command's inputs, settings and examples. `videodraft find "<task>"` finds it by task.

## Give each input to the right setting

<!-- inputs: generate image, edit video, generate video, edit motion -->

| Command | What it is for | Setting | Note |
| --- | --- | --- | --- |
| `generate image` | source to change | `--source-image` (Ideogram) or `--ref` | The image to edit. Most models take it as the first reference image. |
| `generate image` | mask | `--mask` | Black is edited, white stays. Ideogram only. |
| `generate image` | reference images | `--ref` | A person, product, place or style to keep. Say in the prompt what each one is for. |
| `generate image` | reference video | `--video-ref` | One clip to take a look or subject from. Nano Banana 3, 2.1 and 2 only. |
| `edit video` | source to change | `<url\|file>` | One clip. Some models use only its first seconds: read the warning. |
| `edit video` | reference images | `--ref` | A person, product, place or style to keep. Say in the prompt what each one is for. |
| `edit video` | characters and objects | `--element` | Kling only. |
| `generate video` | first frame | `--start-image` | The clip begins with exactly this picture. |
| `generate video` | last frame | `--end-image` | The clip ends with this picture. Not every model takes it. |
| `generate video` | reference images | `--ref` | A person, product, place or style to keep. Say in the prompt what each one is for. |
| `generate video` | reference videos | `--ref-video` | Motion, camera or look to follow. The result is a new clip. |
| `generate video` | reference audio | `--ref-audio` | A voice or sound to follow. |
| `generate video` | source to change | `--source-video` with `--video-task` edit or `--extend` | The clip to edit or to continue. Say which with the task. Only some models: gemini-omni-1.2-flash, happy-wan, happy-wan-prime, muse-video-2. |
| `generate video` | characters and objects | `--element` | Kling only. A person or thing with its own pictures and voice. |
| `edit motion` | person or character | `<image>` | Who moves. |
| `edit motion` | motion | `--motion-video` | The video with the movement. |

<!-- /inputs -->

Local files are uploaded by the CLI wherever a URL is expected. If one can't be uploaded, stop and say so: never drop it, never describe it in words instead, never put a user's file on another host.

## Pick the model

1. The user named a model: use it. If it can't do the job, say why and offer another.
2. Otherwise take a **Tier 1** model that takes the inputs, length and size. Pass it with `--model`.
3. **Tier 2** only when no Tier 1 model can do it, and say why. Never for price, speed or novelty on your own.

| Work | Start with | Instead when |
| --- | --- | --- |
| Image, new or edited | `nano-banana-3` | Posters, logos and text: `gpt-image-2.6-flare`. Fine detail or exact edits: `gpt-image-2.6-sunburst`. SVG: `recraft-v4`. Moving GIF: `gpt-image-2.6-flare --gif` |
| Video up to 15s | `gemini-omni-1.2-flash` | More or longer references, or a voice from a clip: `seedance-2.6` |
| Video of 16 to 30s | `seedance-2.6` | Cheaper: `seedance-2.6-flash` |
| Video of 31 to 45s | `happy-wan` | 46 to 60s in one take: `pixverse-v7` (Tier 2) |
| Edit a video of 3 to 15s | `edit video`, no `--model` | Longer: `generate video --model happy-wan --source-video <v> --video-task edit` (2 to 45s) |
| Presenter to camera | `avatar fabric` | A sharp short clip from audio: `avatar h3-lipsync` |
| Voiceover, dialogue, effects | ElevenLabs, the default | One track with everything: `generate audio` |
| Music | `lyria-4`, the default | Under 45s or an exact length: `elevenlabs-music-v2.5` |

A line spoken in a scene goes into the video prompt, in quotes, with who says it. Don't make silent video plus speech plus lip-sync.

HappyWan, HappyWan Prime and Muse Video 2 edit through `generate video`, not `edit video`.

## Price first

Add `--estimate` to the same command, or use `videodraft costs <model>`. Both are free. Say model, settings and price, and get a go-ahead for expensive work: long or high-resolution video, many shots, long audio. Don't check `videodraft credits` before each job: a job that isn't covered is refused before it starts (exit code 4).

## Keep a person, product or place the same

Text alone is fine for a generic one-off. When something must stay recognizable, use references:

- Pass every reference the user gives, and say in the prompt what each one is for.
- No reference yet: make a strong still first (`nano-banana-3` unless the user named another), wait for it, then use it as `--start-image` or `--ref`. Quote the picture and the clip together.

## While it runs, and after

Commands wait and save with `--download`. Never send a job again after a timeout: `videodraft wait <job_id>`. Many jobs, scripts and lost replies: `videodraft skills show generate jobs`.

Generated media is **not** displayed in the chat automatically: you decide what to show. To preview an asset inline, save it locally (use `--download` so it lands under `media/`) and reference its **local path** as a Markdown link with a **leading `./`**:

```
[ferrari shot](./media/ferrari_01.png)     ← image card
[the clip](./media/clip.mp4)               ← video player
[voiceover](./media/vo.mp3)                ← audio player
```

Put the Markdown link **in your message text**: video and audio embed exactly like images. Do **not** use `SendUserFile` (or other file-send tools) to display media: that renders inside a collapsible tool card and gets buried in the tool list. The Markdown link in your prose is what produces the inline card.

Use the path you saved to: a **workspace-relative** path (`./media/clip.mp4`, or `./<any-folder>/clip.mp4`: any folder in the workspace works), or the **absolute** path for a file outside the workspace (e.g. `/Users/you/Desktop/clip.mp4` or another workspace's path). Both render. Show the finished results worth showing (and only those: not every intermediate job). A bare CDN URL or a JSON dump of output URLs does **not** render; the local-path Markdown link is what produces an inline card.

For anything longer than one clip, put the pieces together on a timeline (`videodraft skills show editor`), not in an ffmpeg script.

## More pages

| Page | What is in it |
| --- | --- |
| `videodraft skills show generate image` | Every image model, edits, cutouts, GIFs, upscales |
| `videodraft skills show generate video` | Choosing a video model, speech, frames, references, extending |
| `videodraft skills show generate happy-wan` | One model: write its id |
| `videodraft skills show generate edit` | Editing a clip, long sources, motion, upscale, slow motion, cutouts |
| `videodraft skills show generate audio` | Voices, dialogue, music, effects, dubbing |
| `videodraft skills show generate avatar` | Presenters and lip-sync |
| `videodraft skills show generate 3d` | Meshes, rigs, files |
| `videodraft skills show generate jobs` | Waiting, batches, lost replies |
