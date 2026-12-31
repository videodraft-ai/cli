---
name: videodraft-library
description: Earlier work and ready material in VideoDraft. Use to find an old generation with its exact settings, keep work in a session, reuse saved characters, products and styles, get free stock footage and photos, or download a video from YouTube, Instagram, TikTok, X and other sites.
---

# Library: earlier work, sessions, stock, downloads

<!-- commands: library -->

**History**

- `generations`: Find earlier generations
- `generation`: One generation's full recipe. Star a generation
- `media list`: Your uploads

**AI Studio sessions**

- `sessions list`, `sessions current`: Find a session
- `sessions name`: Name this conversation's session
- `sessions create`, `sessions reset`: Start a separate session

**References**

- `models styles`: Built-in styles

**Saved assets**

- `avatar list`: Saved presenters
- `avatar get`: One presenter video
- `assets 3d list`: Saved 3D models
- `assets 3d get`: One 3D model

**Stock**

- `stock search`: Search free stock
- `stock import`: Use a stock clip

<!-- /commands -->

The user's own files in folders are in Drive: `videodraft skills show drive`.

## Generation history

Past work is queryable: reuse a previous setup instead of guessing. `videodraft generations` lists recent generations; scope with `--session <id>` or `--project <id>` (includes collaborators' rows in shared scopes; pass one, project wins), and filter with `--type`, `--model`, `--favorites`. `--full --json` returns each row's exact parameters (aspect ratio, resolution, duration, references): the human table stays compact, so pair `--full` with `--json`. `videodraft generation <id>` prints one generation's complete recipe (prompt, input image, parameters, outputs); `--favorite` / `--unfavorite` stars it. `videodraft sessions list` shows AI Studio sessions (owned + shared) with `--name` search: take a session id from there to read its history.
- `videodraft media list` lists uploads.

## AI Studio sessions

Standalone image/video/audio generations are filed into an AI Studio session in the web app. 3D assets use `assets 3d list/get` separately. You do not have to create an AI Studio session:

- **MCP hosts** (Claude Code, claude.ai, Codex, VideoDraft ADE): on 2025-era MCP the server mints an `Mcp-Session-Id` on `initialize`; your host echoes it, and this conversation's generations land in their own session. On stateless MCP (2026-07-28) hosts that send a conversation id (ChatGPT) get the same. Otherwise `name_current_ai_studio_session` returns `pass_session_id: true` with a `session_id`: pass that `session_id` to every later standalone generation in the conversation. Tool results echo the session as `ai_studio_session_id`.
- **CLI**: the same handshake runs once per (profile, server, working directory) and is cached for 12 idle hours, so everything generated from one directory shares one session. `videodraft sessions current` shows it; `videodraft sessions reset` starts a new one.
- Project generations (`--project <id>` / `project_id`) always go to that project's session.

Once the task is clear, name the automatic session before the first standalone generation:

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

## Saved characters, products and styles

These have no command of their own yet: `videodraft call list_characters`, `create_character`, `list_products`, `create_product` and `list_user_styles`. `videodraft tools schema <name>` shows the settings. Built-in styles: `videodraft models styles`.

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

## Download a video from YouTube, Instagram, TikTok and other sites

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
