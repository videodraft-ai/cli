# Audio: voices, dialogue, music, effects, dubbing

## Which command

- One voice: `videodraft generate voiceover "..."`. Several speakers: `generate dialogue`. Everything in one track, with ambience, music and effects: `generate audio`.
- Music and songs: `generate music`. One effect: `generate sound-effect`. Another voice on a recording: `generate voice-changer`. Another language: `generate dub`.
- ElevenLabs is preferred for voiceover, dialogue, voice changing, dubbing and effects. Another supported voice or provider only when the user picks it.

## Voiceover

- **Voiceover/TTS**: prefer ElevenLabs. Brittney is the platform default voice; under ElevenLabs BYOK, use a compatible voice from the user's account. Honor another supported voice/provider when the user explicitly selects it. ElevenLabs voices run on Eleven v4 in one of two modes: Standard (the default, best quality) or Turbo (Eleven v4 Turbo, faster and half the price). Keep Standard unless the user wants faster or cheaper speech. Pick the mode with `generate voiceover --mode standard|turbo` or `produce --voice-mode standard|turbo`; over MCP, pass `mode` to `generate_voiceover` or `voice_mode` to `produce_project`. Google and cloned `custom-*` voices ignore it. v4 takes no style or speed settings and no SSML `<break>` tags; audio tags such as `[whispers]` work. Dialogue stays on Eleven v3.
- Quote Turbo with `videodraft costs voiceover --chars <n> --mode turbo`.

## Voice IDs

**User-supplied ElevenLabs voice IDs:** voiceover, dialogue, and voice changing accept raw IDs (16-64 alphanumeric characters) or `elevenlabs-<id>`. `videodraft models voices` / MCP `list_available_voices` is for discovery, not an allowlist. Pass a supplied ID directly even when it is absent from the catalog; do not reject it or substitute a catalog voice. The voice must be accessible to the provider account used for generation. Private or cloned voices may require the user's connected ElevenLabs key. A failed voice listing does not prove that a supplied ID cannot generate; a connected key with generation access may still work. If the provider rejects generation access, report that error rather than silently changing the voice.

Use `--voice <id>` for voiceover and voice changing, and repeat `--line "<id>:Text"` for dialogue. These examples show both ID forms; replace the sample IDs with the user's supplied IDs:

```bash
videodraft generate voiceover "Hello there." --voice kPzsL2i3teMYv0FxEYQ6 --download ./media/voiceover.mp3
videodraft generate dialogue --line "kPzsL2i3teMYv0FxEYQ6:Hello." --line "elevenlabs-kmSVBPu7loj4ayNinwWM:Welcome back." --download ./media/dialogue.mp3
videodraft generate voice-changer ./media/source.wav --voice elevenlabs-kPzsL2i3teMYv0FxEYQ6 --duration 12 --download ./media/changed-voice.mp3
```

For MCP, use `generate_voiceover.voice_id`, `generate_dialogue.lines[].voice_id`, or `change_voice.voice_id` with either form. ElevenLabs IDs are separate from Kling video-control voice IDs and MiniMax `custom-*` cloned-voice IDs. Do not convert IDs from those systems into ElevenLabs IDs.

- Search the dynamic ElevenLabs catalogue with `videodraft models voices --search "warm narrator" --language en --source library --page-size 20 --json`. Repeat the same filters with `--page-token <next_page_token>` for more results. `--accent` and `--gender male|female` are optional. ElevenLabs BYOK defaults to the connected account's voices; `--source library` explores public voices on that key. Descriptions, previews and access scope help choose a voice. Public discovery does not guarantee Fal access; private voices require their owning/shared ElevenLabs account. Existing VideoDraft prices apply on direct platform generation and Fal fallback; BYOK remains zero VideoDraft credits.
- Kling voices for speech inside Kling clips: `videodraft kling-voices list|create|delete`. Kling voice creation has a small charge on the platform Fal account and is free with Fal BYOK. Preview it with `videodraft kling-voices create <sample> --name <name> --estimate`; the estimate does not create a voice or require consent confirmation. Actual creation requires `--confirm-consent`.

## Dialogue, voice changer, dubbing

- **Dialogue, voice changing, and dubbing**: ElevenLabs only.
- Voice Changer and Dubbing require the source media duration and currently accept source media up to 300 seconds.

## Sound effects

- **Sound effects**: ElevenLabs Sound Effects v3 only, 0.5-30 seconds.

## Music

- **Music**: use `lyria-4` for songs of about 45 seconds to 5 minutes, with vocals/lyrics or instrumental. Length and structure are prompt-guided, not exact: ask for the lyrics, language, length and "instrumental only, no vocals" in the prompt. `--length` and `--instrumental` (MCP `length_seconds` and `force_instrumental`) are added to the prompt of a new Lyria song, so the length stays approximate, and an edit ignores both. Use `elevenlabs-music-v2.5` for a track under 45 seconds, an exact 3-300 second length, a composition plan, or a style reference track.
- **Lyria 4 inputs**: a prompt, plus one optional instrumental clip with `--ref-audio <url|file>` (MP3 or WAV, 3-307 seconds, up to 70 MB; local files are uploaded). Google blocks clips with singing, speech or humming. Say in the prompt how to use the clip: a new song in its style, or the clip itself with a band, vocals or a longer ending added. `--format mp3` is the default and `--format wav` returns WAV. Lyria 4 takes no `--ref` images. `--idempotency-key <uuid>` makes a rerun with the same inputs and the same key return the same song instead of a second paid one. A local clip can be uploaded again: the server knows it by its content.
- **Editing a Lyria 4 song**: `videodraft generate music "<one change>" --edit <generation_id>`. Describe one change: a section or time window ("0:45 to 1:05"), a longer ending, new lyrics, another style, or one instrument. Each edit is a new song at the same price, the original stays, and edits can be edited again. Only Lyria 4 songs can be edited, for 54 days, and an edit takes no reference clip. The result says `editable: true` and `editExpiresAt`. Over MCP, `generate_music` takes `edit_generation_id`, `reference_audio_url` and `output_format`.
- **Which Lyria runs**: with no `--model` the CLI sends none and the server picks `lyria-4`, or `lyria-3.5` when there are `--ref` images or the user's own Fal key is on for audio. Fal has no Lyria 4, so on that key a reference clip, WAV, an edit or `--model lyria-4` is refused; the user can turn the key off for audio to use VideoDraft credits. `--edit` and `--ref-audio` without a plan always ask for `lyria-4`. A server that doesn't have a model yet answers with an error and charges nothing: tell the user, or rerun without `--model`, `--edit` and `--ref-audio`. `lyria-3.5` (up to ~3 minutes), `lyria-3-clip-preview` (fixed ~30s) and `lyria-3-pro-preview` still run by name. They take up to 10 `--ref` images on Google, 1 on Fal BYOK; 3.5 Fal prompts are 1-5000 characters (an image-only request gets a neutral prompt).
- **ElevenLabs Music v2.5 inputs**: either a prompt (`--length`, `--instrumental`) or a composition plan, never both. A plan is 1-30 sections of 3-120 seconds each, up to 300 seconds in total, and `--plan`/`--section` pick v2.5 when `--model` is omitted. Empty section parts default to 20 seconds and an instrumental part. Build one with repeatable `--section "<seconds>|<style, style>|<text>"` (use `\n` for line breaks) or pass `--plan plan.json` with `{"chunks":[{"text","duration_ms","positive_styles","negative_styles","context_adherence","audio_reference"}]}`. Section text is an optional `[Section name]`, lyric lines, and `{inline directions}`. Put 6-7 specific English styles on the first section; it sets the genre. With a plan, `--ref-audio <url|file>` is a style reference clip for the first section, not a Lyria 4 clip (window up to 30 seconds via `--ref-start`/`--ref-end` in ms, `--ref-strength low|medium|high|xhigh`); local files are uploaded, including relative `audio_reference.audio_url` paths in a plan file. `--seed` works only with a plan. `--format` picks the output (`mp3_48000_192` default on v2.5; `pcm_*`, `ulaw_8000` and `alaw_8000` arrive as stereo WAV files). Style references don't run on the user's own ElevenLabs key; with that key connected, drop the reference or ask the user to turn the key off. The CLI retries transient responses with one idempotency key; set `--idempotency-key <uuid>` to recover after an interruption.

## One track with speech, music and effects (Seed Audio 1.5)

- **Seed Audio 1.5**: use `videodraft generate audio` for open-ended speech (one or several speakers), music, ambience and sound effects in one track. It accepts up to six voice reference clips (`--ref-audio`, WAV or MP3, 2-30 seconds and 15 MB each) or one image (JPEG, PNG or WebP, 300-6000 px per side). It has no preset or cloned voice IDs: describe each voice in the prompt and quote the lines, and say which speaker uses which clip by order ("reference audio 1"). There is no requested-duration input; the prompt sets the length. Output runs up to about four minutes, about 600 words of speech: split longer scripts across several commands, because longer ones come back rushed with lines dropped, and asking for much longer music can be refused as flagged content. Output formats: mp3 (default), wav, pcm, ogg_opus; the sample rate defaults to 44100 Hz, and ogg_opus is 48000 Hz only. The CLI automatically retries transient responses with one idempotency key. To recover after the CLI process itself is interrupted, set `--idempotency-key <uuid>` on the original command and reuse it.
- Say who uses which clip in the prompt, for example "the narrator uses the voice in reference audio 1". Timecodes such as `00:00-00:04` guide the timing. Describe each speaker's age, gender, timbre, emotion and pace. `--voice` was removed.
- Billed per real output minute. The most it can cost is held while it runs, and the rest comes back.

## Own ElevenLabs key: a few at a time

- On a personal ElevenLabs key, the user's ElevenLabs plan caps how many requests run at once (often 2 for music, a few for everything else). Run a few ElevenLabs jobs at a time. If one fails with "too many concurrent requests", rerun it once after the others finish; if it fails again, tell the user instead of retrying. Other ElevenLabs errors (quota, key, permissions) are for the user: report them as given.
