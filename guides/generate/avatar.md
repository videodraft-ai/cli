# Avatar: presenters and lip-sync

## Is it a presenter, or a person in a scene?

**First decide the framing, not just "someone talks".** This lane animates a PORTRAIT facing the lens. A character delivering a line inside a real scene, with blocking, framing or camera movement, belongs to `generate video` instead: write the dialogue in the prompt and `gemini-omni-1.2-flash`, `seedance-2.6`, `seedance-2.6-flash`, `seedance-2`, `kling-3.0` or `kling-o3` voices it natively (add a Seedance `--ref-audio` clip or a Kling voice bound per element for a specific voice). That is the default for any talking character; never plan silent video + TTS + lip-sync. Sending a cinematic shot to Fabric returns a head-on talking headshot, not the shot that was asked for. `videodraft models video --json` lists these under `recommended.in_scene_dialogue`.

## Pick the command by what you have

For a presenter, spokesperson or explainer speaking to camera, VEED Fabric is the preferred model. Choose the dedicated path from the media the user already has:

| Starting media | Command | Use |
| --- | --- | --- |
| Portrait + script, reusable avatar record | `videodraft avatar create <portrait> --script "..."` then `avatar render` | Managed avatar flow with bundled speech preparation |
| Portrait + text | `videodraft avatar fabric <portrait> --text "..."` | One-off direct VEED Fabric text mode |
| Portrait + existing audio | `videodraft avatar fabric <portrait> --audio <audio>` | One-off direct VEED Fabric audio lip sync |
| Portrait + existing audio, short and sharp | `videodraft avatar h3-lipsync <portrait> --audio <audio>` | MiniMax H3 Max Lip Sync, 5-14.8s at up to 2K |
| Existing video + existing audio | `videodraft avatar lipsync <video> --audio <audio>` | Sync Labs Lipsync 2 (Tier 2): re-dub existing footage only |

The managed renderer is VEED Fabric. Direct Fabric, MiniMax H3 Max Lip Sync, and Sync Labs are paid AI Studio generations and return async job IDs.

Avatars are made in the cloud, also when the edit happens in the VideoDraft Editor: import the finished clip and cut it like any other footage.

## A presenter you can use again

1. Obtain the avatar image. Prefer the user's supplied portrait or an existing character. If none exists, use the user's explicitly requested compatible image model, otherwise generate a front-facing head-and-shoulders portrait with `nano-banana-3`, direct eye contact, a natural expression, and a clean background. Match the intended video aspect ratio when practical.
2. If the portrait is visibly soft or too small, run Topaz image enhancement/upscaling before animation.
3. Generate a script only if needed: `videodraft avatar script "<idea>"`.
4. Create the avatar record and speech: `videodraft avatar create <portrait-url-or-file> --script "..." --voice <id> --ar 9:16`. Prefer ElevenLabs when unspecified, but honor another explicitly selected supported voice/provider.
5. Render with VEED Fabric: `videodraft avatar render <avatar_video_id>`.

The portrait is passed as the avatar's character image, not as a generic video's start frame. Every render is 720p, for up to 5 minutes of audio. Avatar script generation and `avatar create` (including speech) are bundled/free. Confirm the Fabric render cost, plus portrait generation or upscaling when needed.

```bash
videodraft generate image \
  "Front-facing head-and-shoulders portrait of a friendly coffee expert, direct eye contact, natural expression, clean studio background" \
  --model nano-banana-3 --ar 9:16 --download ./media/avatar.png

SCRIPT=$(videodraft avatar script "why our espresso subscription saves you money" --style ad-style --json | jq -r .script)
AVATAR=$(videodraft avatar create ./media/avatar.png --script "$SCRIPT" --voice elevenlabs-kPzsL2i3teMYv0FxEYQ6 --ar 9:16 --json | jq -r .avatar_video_id)
videodraft avatar render "$AVATAR"   # VEED Fabric, the paid step; first: videodraft costs veed-fabric --type video --duration <s> --resolution 720p
```

`avatar script` and `avatar create` (including speech) are bundled/free. In this example only the optional portrait generation and Fabric render spend credits.

If the portrait is low resolution, enhance it before `avatar create`:

```bash
videodraft upscale image ./founder-small.jpg --scale 2x --download ./media/founder-upscaled.png
```

- For a new Fabric avatar, upscale the source portrait first only when the portrait itself is low quality.

## A portrait that talks, once

Direct Fabric text/audio, H3 Max Lip Sync, and Sync Labs do not use the managed avatar record. The CLI uploads local portrait, video, and audio files automatically. `avatar fabric` audio mode is always 720p and takes up to 5 minutes of audio; `--resolution 480p|720p` applies only to text mode. `avatar h3-lipsync` takes no prompt: pick `--resolution 480P|768P|1080P|2K` (default 768P), an optional `--seed`, `--no-transcription` to sync without transcribing the audio (transcription is on by default), and `--safety-checker` only when the user asks for Fal's checker. The portrait's width / height must be 0.4-2.5, and audio shorter than 5 seconds is refused before any charge. Sync is billed per verified audio second; under Fal BYOK, `sync_mode` remains available but `temperature` and `active_speaker` are ignored by the provider.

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

## New speech for existing footage

```bash
videodraft avatar lipsync ./presenter.mp4 \
  --audio ./localized-voiceover.mp3 \
  --sync-mode loop --download ./media/presenter-localized.mp4
```
