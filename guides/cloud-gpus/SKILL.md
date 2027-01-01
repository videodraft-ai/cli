---
name: videodraft-cloud-gpus
description: Render the user's own Blender scenes on VideoDraft's cloud GPUs, or keep a GPU machine while building scenes with scripts. Use when the user asks for a cloud GPU or a cloud render, or says yes to one: for a frame range, an animation, look-dev stills or many Blender runs.
---

# Cloud GPUs: render jobs and GPU machines

These render or run the user's own Blender scenes. They don't generate pictures or change a scene. They cost credits, so use them only when the user asks for it, or a rule of theirs does. When a render is slow here, offer it with the rate and wait for a yes. `videodraft gpu …` is a second name for `videodraft render …`.

| Work | Use |
| --- | --- |
| A finished `.blend` and a range of frames | a **render job**: `videodraft render blender` |
| Several shots at once | `videodraft render batch` |
| Building a scene with scripts, stills to look at, many short runs | a **session**: `videodraft render session` |

<!-- commands: gpu -->

**Render jobs**

- `render blender`, `render batch`: Render a Blender scene (credits)
- `render wait`, `render status`: Follow a render
- `render list`: List renders
- `render cancel`: Cancel one render
- `render resume`: Resume a render (credits)

**Sessions**

- `render session start`, `render session list`, `render session status`, `render session pause`, `render session resume`, `render session release`, `render session delete`, `render session scene`: Work on a GPU machine (credits)
- `render session run`, `render session logs`: Run a command or script on a GPU machine (credits)
- `render session push`, `render session pull`, `render session sync`: Move files to and from a GPU machine
- `render session snapshot`, `render session snapshots`, `render session snapshot-delete`: Snapshots of a session
- `render session blender`: Render a session's scene (credits)

**Machines and prices**

- `render prices`: GPU prices
- `render machine`: What is running now
- `render stop`: Switch every GPU machine off

<!-- /commands -->

## A render job

```bash
videodraft render prices                              # live price per GPU-minute for each GPU size on offer
videodraft render blender scene.blend --frames 1-240  # upload, render, wait, download media/renders/<job_id>.mp4
```

- Pack the scene first (Blender: File > External Data > Pack Resources, then save). Files outside the `.blend` are missing on the GPU, and scripts inside it never run. The engine (Cycles or Eevee) is whatever the scene is set to.
- `videodraft render prices` lists the GPU sizes on offer. `--gpu auto` (the default) runs on `half` (48 GB), which costs less per frame than `full`, and moves to `full` by itself, keeping finished segments, if the scene runs out of memory. Use `--gpu full` (96 GB, fastest) when the user is waiting or the scene is heavy, `--gpu quarter` (24 GB) when it is cheapest and the scene is small. An explicit size never moves: run a render again on a bigger size if it fails for GPU memory. `--test` renders 3 frames and estimates the time and credits for the whole range (`--within <minutes>` adds how many machines meet a deadline). For one long range use `--machines <n>` (up to 8 machines on the one job, one clip) instead of splitting it by hand; `render batch <file>` submits many shots at once.
- Every job gets its own machine, so several renders run at the same time. A machine bills per second while it is on, at the rate `videodraft render prices` returns, and switches itself off 1 minute after its last job. State the rate and get a go-ahead before long renders; `render status` shows a job's cost so far and an estimate. `videodraft render stop` switches off every machine on the account, other agents' included, so run it only when the user asks.
- A job asks for a regular GPU and a Spot GPU of its size at once, Spot at Google's own Spot price where it lands, never more than the regular rate (`render prices` shows each size's range), and the first GPU found takes the job; a Spot machine that is already on can also take the next job at once. When you state the rate before a long render, say it may run on Spot at no more than that rate. Google can reclaim a Spot machine; the job then continues from its finished segments. Tell the user when a job runs on Spot, and use `--no-spot` when they want the regular rate only or the render must not be interrupted.
- Waiting for a GPU is never billed. A job waits for Google to hand over a machine (usually 1 to 10 minutes, longer at busy times), then pays for about 15 seconds of start-up, the rendering, and about a minute of idle time before its machine switches off (none when another job takes the machine over). Test renders cost a few credits, so once the user wants the cloud for a scene, run its tests and proofs there too, and submit jobs together. A queued job may have a machine starting or charges from an earlier attempt; check its phase and cost. Its displayed machine is only a candidate until the job is claimed.
- Name jobs with `--name "S4 final"` (default: the scene's file name and frames); `render status`, `wait`, `cancel` and `resume` take the name, and `render list --name` finds it, so you need no file of job ids.
- Exit code 4 means credits ran low, before the job started or mid-render (the job pauses and keeps its finished segments; uploading and starting need a minimum balance). Tell the user; after they top up, run `videodraft render resume <job_id>`.
- Renders can take hours. For long jobs use `--no-wait`, then `videodraft render wait <job_id>`. Never submit the same render again to recover from a lost wait; check `videodraft render list`.

All flags, batches, GPU sizes, Spot, cost and the MCP flow: `videodraft skills show cloud-gpus render`.

## A session

A GPU machine that one project keeps while it works. Start it, move files, run scripts, render the final frames, let it go:

```bash
videodraft render session start --name <project>
videodraft render session push <files or folder>
videodraft render session run "<command>"
videodraft render session pull <file or folder>
videodraft render session blender <scene in the session> --frames 1-240
```

It uses `--gpu auto`, which is a half GPU (48 GB) and never moves a session up. Start with `--gpu full` when the scene needs more than 48 GB, or `--gpu quarter` for scripts and stills that fit 24 GB. It pauses itself when idle and bills per second while it is on, at the rate of its size.

Commands, limits, files and the MCP flow: `videodraft skills show cloud-gpus sessions`.

## Three rules

1. Say the rate (`videodraft render prices`) and get a go-ahead before a long render. Quote with `--test`.
2. Never run `videodraft render stop` to clean up. It switches off every machine on the account, also those of other agents. Only when the user asks.
3. Never submit the same render again because a wait ended. Look with `videodraft render list`.
