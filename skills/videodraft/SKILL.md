---
name: videodraft
description: Create and edit AI videos, images, ads, explainers, storyboards, 3D meshes, voiceovers, music, sound effects, dialogue, dubbing, avatar videos and upscales with VideoDraft; render Blender scenes on cloud GPUs; give work to coding agents, here or in the cloud; keep files in Drive; find earlier work and free stock; cut, caption and export in the VideoDraft Editor. Use whenever the user mentions VideoDraft, asks for one of these, or wants to download a video from YouTube, Instagram, TikTok, X or another site.
---

# VideoDraft: start here

Read the one guide that fits the task, not all of them. Each prints with `videodraft skills show <name>`.

| The task | Guide |
| --- | --- |
| Make or change an image, video, sound, presenter or 3D model | `generate` |
| Render a Blender scene, or work on a GPU machine | `cloud-gpus` |
| Give work to coding agents, here or in the cloud | `agents` |
| Keep, share out or fetch the user's own files | `drive` |
| Find earlier work, free stock, or a video from a website | `library` |
| Compare models, settings, voices and prices | `models` |
| Cut, caption, mix and export a video on this Mac | `editor` |
| Work in Blender, After Effects, Premiere or another app | `creative-apps` |
| A project in the VideoDraft web editor, only when asked for | `web-projects` |

Not sure? These are free and run nothing:

```bash
videodraft find "edit a video with HappyWan"   # the exact command for a task
videodraft tools show edit video               # one command: inputs, settings, price, examples
videodraft capabilities                        # what works here, with these rights
```

## Always

- A model or app the user names wins. If it can't do the job, say why and offer another. Never switch silently.
- One picture, clip or sound is a finished result. Don't make a project for it.
- Ask for the price first with `--estimate` or `videodraft costs`, say it, and get a go-ahead before expensive work. Never quote a price from memory.
- Never send a paid job twice. After a timeout, follow the first one: `videodraft wait <job_id>`.
- `--json` works on every command. Exit codes: 0 ok, 1 error, 2 wrong use, 3 not signed in, 4 not enough credits (tell the user, don't retry).
- Not signed in: ask the user to run `videodraft login` in their terminal. Never ask for a key in the chat.

## Showing media

Results don't show up in the chat by themselves. Save them with `--download` and link the file in your answer: `[the clip](./media/clip.mp4)`. Only a local path shows a picture or a player.

## If something is missing

- No `videodraft` command: `npx -y videodraft@latest` in its place, with the same words behind it. The same if it doesn't know a guide, because then it is too old.
- It says that a new version is out: run the update it names.
- No shell, only VideoDraft tools such as `generate_image`: start with `get_tool_catalog`.
- Sign-in, CI, MCP and own provider keys: `videodraft skills show start connect`.
