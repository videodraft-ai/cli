---
name: videodraft-creative-apps
description: Work in the creative app the user chose, such as Blender, After Effects, DaVinci Resolve, Premiere, Final Cut, CapCut, Unity, Remotion or HyperFrames, from a VideoDraft ADE chat, with media made by VideoDraft.
---

# Creative apps: Blender, After Effects, Premiere and others

## The chosen app wins

**VideoDraft ADE routing rule:** honor the app named in the current request and the editing surface of an existing project. A `<creative_routes>` block selects the chat's routes and overrides this guide's generic tool defaults; an explicit current request takes precedence over that block. Work directly in the chosen app, combining its supported scripting, CLI, verified MCP and Computer Use wherever useful. Do not turn a chosen-app request into a native-editor handoff or silently switch destinations after an error. Keep the editable source and dependencies, preserve unsaved work, and verify the saved project and output. Generation model, payer and spending limits remain separate from the editing app.

## How to work in it

When `creative_apps` is actually exposed, read the chosen app's bundled guide before using it. App topics include `after-effects`, `blender`, `resolve`, `premiere`, `final-cut`, `capcut`, `unity`, `remotion` and `hyperframes`. These app guides belong to VideoDraft ADE and describe installed-version setup and supported routes; users do not need personal per-app skills. When `creative_mcp` is also exposed, use its live discovery and the app guide for connected tools, and retain request IDs to recover uncertain operations. Computer Use is available only when its tools and permissions are present. These are VideoDraft ADE workspace tools, not public `videodraft` CLI commands. If they are absent, use the available app tools or explain the missing route without inventing commands or assuming a connector is installed.

## Media for the app

- Make or find the media first: `videodraft skills show generate` and `videodraft skills show library`. Import the full file, never a preview or thumbnail.
- **Assemble the cut on the timeline, not in a script.** Build the edit on the native timeline (or in the user's chosen editing app) so the user can trim, reorder and retime it by hand afterwards. Do not stitch or render the deliverable with ffmpeg, Python or moviepy scripts unless the user asks for that; a script leaves them a flat file with nothing to adjust. Code-built video (Remotion, motion graphics, 3D renders) and file conversions the editor needs before import are fine.
- An app the user chose, or a project that already lives in one: continue there and keep it editable. Hand it over to another app only when the user asks for that or agrees to it.

## Heavy renders

A Blender scene that is slow here could render on a cloud GPU, for credits. Offer that, and start it only when the user says yes: `videodraft skills show cloud-gpus`. Pack the scene first.

No app chosen: `videodraft skills show editor`.
