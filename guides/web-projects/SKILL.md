---
name: videodraft-web-projects
description: Projects in the VideoDraft web editor, with script, storyboard, shot images, voiceover, timeline and a hosted MP4 export. Use only when the user asks for the web project or its storyboard, or when no editing app is available.
---

# Web projects: script, storyboard, timeline, export

A project in the web editor is one route, not the default. For a finished video on this Mac use the VideoDraft Editor (`videodraft skills show editor`) or the app the user chose.

## Is this the right place?

- **A generated multi-scene video / ad / explainer**: use hosted tools for any needed script, storyboard, shot planning, or generated assets, then build/export in the selected editing app. With no app selected and the native editor available, stop before hosted production, import the assets, and build/export the native timeline. A hosted project is optional unless the user wants the web project or its storyboard workflow.
- **A hosted web project or hosted export**: use the hosted pipeline when the user explicitly asks for it, or the native editor is unavailable and no external app is selected.
- **Just a script** (no video asked for): A script-only request creates a script-stage project but stops at the script. Use `videodraft create "..." --script-only`; do not build a storyboard the user didn't ask for.
- **Iterating on existing work**: identify the surface first and preserve an external project's app unless the user requests a transfer. Use `project_manage` `project` with `action: "list"` for native projects and `videodraft projects list` only for hosted work. Never create a replacement project just to change an existing one.

## From an idea to an MP4

Use this when the user explicitly requests the hosted web workflow, or there is NO native editor
and no external app is selected. The native surface is not only the injected `videodraft_editor` MCP: a `videodraft-editor`
executable on PATH is the same editor reached through its terminal bridge, and
`videodraft skills show editor` covers driving it that way. Treating a missing MCP as
"no editor" sends sessions that have the binary into hosted production for no reason.

```bash
videodraft create "<idea>" --ar 9:16            # project: script → visual assets → storyboard
videodraft shots <project_id> --grid --estimate # cost preview, confirm with user
videodraft shots <project_id> --grid            # batch shot images (waits, writes onto shot cards)
videodraft produce <project_id>                 # voiceovers + captions + production timeline
videodraft export <project_id> --download final.mp4
```

Optional between produce and export: per-shot motion clips (`videodraft generate video ... --project <id>` then place it with `videodraft attach <project> --scene N --shot M --media <url|file> --type video --duration <s>`), music (`videodraft generate music "..." --attach <project_id>`), and standalone audio assets (`generate audio`, `generate sound-effect`, `generate dialogue`, `generate voice-changer`, `generate dub`). Details, per-step tools and editing rules: `videodraft skills show web-projects pipeline`.

Stop after the storyboard and the assets when the user wants to finish in an editing app.

- When using a hosted storyboard stage for multiple shots, use `videodraft shots <project_id> --model <selected-image-model> --grid`, then animate the decoded shots. Preserve explicit models. In VideoDraft ADE, import the resulting assets into the selected editing app (the native editor by default) instead of continuing into hosted production. A requested non-Seedance video model must use manual per-shot generation instead of Seedance full-video mode.

- Hosted AI Production fallback: `videodraft produce <project> --mode full_video` generates one Seedance 2 video per scene. The MCP equivalent is `produce_project` with `mode: "full_video"`. Poll with `videodraft generations`, then `videodraft finalize <project>` swaps them into the hosted timeline before `export`. In VideoDraft ADE, do not choose this path while `videodraft_editor` is available unless the user explicitly requests hosted production. A selected external app or existing external project also takes precedence over this hosted fallback. Generate or download the scene assets, import them, and assemble/export in the selected app (the native editor by default). If the user explicitly requests another compatible video model for a hosted production, do not use this fixed Seedance path; generate the project shots manually with the requested model and attach them to the hosted timeline.

<!-- commands: web -->

**Projects**

- `projects list`: List web projects
- `projects get`, `projects open`: Read a web project
- `projects favorite`: Star a web project
- `projects delete`: Delete a web project

**Versions**

- `checkpoint list`: List checkpoints
- `checkpoint create`: Save a checkpoint
- `checkpoint restore`: Go back to a checkpoint

**Storyboard**

- `create`: Idea to storyboard project. Idea to script project (credits)
- `shots`: Make all shot images (credits)
- `video-prompts`: Motion prompts for shots

**Timeline**

- `attach`: Place a clip on a shot
- `generate music`: Set the music (credits)

**Production and export**

- `produce`: Produce a web project (credits)
- `finalize`: Put finished scene videos in
- `export`: Export a web project
- `export-status`: Follow an export

<!-- /commands -->

Stages and rules in full: `videodraft skills show web-projects pipeline`.

## Files the user gives you

Decide for each file what it is: a **visual asset** that comes back (character, product, location, style), **footage** to place as shots, or **inspiration only**. The page `pipeline` says how to pass each one. For an edit in an app, import footage there instead.

## Look at or change project data

A hosted project is one JSON blob (script, storyboard scenes, shot cards, visual assets, production timeline). To inspect: `videodraft projects get <id>`. To edit: fetch `--raw`, modify, then `videodraft call update_project`: objects deep-merge, **arrays replace wholesale** (send the complete `storyboard.scenes` array to change one scene). Snapshot first with `videodraft checkpoint create <id>` before risky edits. Schema reference: `videodraft call get_project_schema`. This does not replace the chosen app's project or the native editor's `.vdproject` for the production itself.

## Examples

A full marketing video from one idea:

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

A changelog video in CI, with `VIDEODRAFT_API_KEY` set as a secret:

```bash
NOTES=$(git log --oneline v1.2.0..HEAD | head -20)
videodraft create "Weekly product update video. Energetic, 20 seconds. Changes: ${NOTES}" --ar 16:9 --json > p.json
PROJECT=$(jq -r .project_id p.json)
videodraft shots "$PROJECT" && videodraft produce "$PROJECT"
videodraft export "$PROJECT" --download changelog.mp4 --wait-timeout 30m
```
