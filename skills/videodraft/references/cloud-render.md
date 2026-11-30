# Cloud render: Blender scenes on a cloud GPU

Cloud render renders the user's own `.blend` scene on cloud GPUs (NVIDIA RTX PRO 6000). Every job gets its own machine, so several jobs render at the same time; a machine starts on demand, takes the user's next job of its size when one is waiting, and switches itself off 1 minute after its last job. Waiting for a GPU is never billed. It generates nothing. Build or change the scene in Blender itself (in VideoDraft ADE, the `blender` app guide covers that); Cloud render only renders a saved file.

To build or change scenes with scripts, make look-dev stills, or run many short Blender jobs, use a Cloud session instead: a GPU machine a project keeps while it works. See [cloud-sessions.md](cloud-sessions.md).

## Commands

```bash
videodraft render prices                          # live price per GPU-minute for each GPU size
videodraft render blender scene.blend --frames 1-240
videodraft render blender scene.blend --frames 1-240 --blender 4.5 --out ./media/renders/ --json
videodraft render blender scene.blend --frames 1001-1500 --name "S4 final" --no-wait --json
videodraft render blender scene.blend --frames 1-240 --test      # 3 paid frames, then a time and cost estimate for 1-240
videodraft render batch shots.csv --wait                           # many ranges from one file, 4 submits at a time
videodraft render wait "S4 final" --out ./media/renders/   # a job id works everywhere a name does
videodraft render status "S4 final" --json
videodraft render list --limit 10                  # names, status, cost, and what each machine is doing
videodraft render list --name "S4 final"
videodraft render list --since 2h --offset 20      # jobs made in the last 2 hours, second page of 20 (a job that finishes between pages can move)
videodraft render cancel JOB_ID
videodraft render resume JOB_ID
videodraft render machine                          # each machine's phase, what you pay now, 24 h and all-time spend
videodraft render stop                             # every machine on the account off now, other agents' too
```

`render blender` flags:

- `--frames <first>-<last>` (required): the inclusive frame range, or one frame such as `--frames 42`.
- `--name <label>`: what to call the job, up to 80 characters (default: the scene's file name and the frames, such as `main_v8 845-1350`). `render status`, `wait`, `cancel` and `resume` accept the name instead of the job id (the newest job with it; cancel and resume refuse when two jobs of that name qualify), and `render list --name` finds them. Name each job after its shot or purpose and you never need your own file of job ids.
- `--fps <n>`: frame rate of the output MP4, 1 to 240 (default: the scene's own). Higher is refused before anything uploads.
- `--chunk <n>`: frames per segment. Segments render in order, and finished ones are kept when a job pauses, fails or is cancelled.
- `--procs <n>`: Blender processes running in parallel on the GPU, 1-4.
- `--blender 5.2|4.5`: Blender version (default 5.2).
- `--gpu auto|full|half|quarter`: GPU size (default `auto`: half, moving to full by itself if the scene runs out of memory). See [Choosing a GPU size](#choosing-a-gpu-size).
- `--no-spot`: wait for a regular GPU only. See [Spot GPUs](#spot-gpus).
- `--machines <n>`: machines rendering this one job at once, 1 to 8 (default 1). Each takes the next segment nobody has, finished segments are never redone, a Spot machine Google reclaims gives its segment back to the others, and the machine that finishes the last segment joins the clip, so you still get one job id and one MP4. Each machine is billed for its own time (`render status` sums them) and counts toward your GPU limit. A server that does not offer it yet refuses values above 1.
- `--test`: render the first 3 frames of `--frames` as a normal paid job (a few credits), then print the first frame's time (it includes the BVH build, or Eevee's shader compile), the steady time per frame, and an estimate of the rendering time and credits for the whole range at that size. With `--machines <n>` it also quotes that many machines, and `--within <minutes>` names the fewest machines that finish the range in that time. It always waits; the name gets " test". Use it before a long render whose cost you must quote.
- `--out <dir|file.mp4>`: where the clip goes (default `media/renders/<job_id>.mp4`).
- `--no-wait`: submit, print the job id and return. Resume with `videodraft render wait <job_id>`.

## Many ranges at once: `render batch`

```bash
cat > shots.csv <<'EOF'
# scene, frames, name, gpu, machines (all but scene and frames optional; tabs work too)
shots/s1.blend, 1-240, S1
shots/s2.blend, 1-120, S2, full
shots/s3.blend, 1-2400, S3 long, half, 4
EOF
videodraft render batch shots.csv              # submit all, print a table of line, frames, job id, status
videodraft render batch shots.csv --wait       # and wait for every job, downloading each clip
videodraft render batch - --session film76 < ranges.tsv   # scenes are .blend paths inside the session
```

Local scene paths are from the current folder; each scene uploads once. Lines without a gpu use `--gpu` (default `auto`), lines without machines use `--machines` (default 1); `--no-spot`, `--blender`, `--fps`, `--chunk` and `--procs` apply to every line. It submits 4 at a time (`--concurrency`, up to 8). When 100 of your jobs are already queued it waits for room (up to `--queue-wait` minutes, default 180; waiting is not billed), and it retries network and server errors: a retry can never start a second copy, because an identical submit returns the job already queued or running. Then it checks that every line has a job, finding one whose reply was lost, and prints the table; lines without a job make it exit 1. Two lines with the same scene, frames and size are refused before anything is sent, since they would come back as one job. Without `--wait`, follow the jobs with `render list --since <the time it prints>`.

## What the CLI does

1. Hashes the file (SHA-256). A scene with the same bytes is uploaded only once, so re-rendering other frames skips the upload.
2. Uploads a new scene to its upload session in resumable 64 MiB chunks; after a dropped connection it asks the session what arrived and continues from there.
3. Submits the job. It waits for Google to hand over a GPU: usually 1 to 10 minutes, 15 or more at busy times. This wait is not billed, and the job keeps its place in the queue.
4. Polls every 10 seconds with no time limit (renders can take hours), printing each change: `waiting for a free GPU (not billed)`, `a GPU is starting for queued jobs (billed)`, `rendering (2/4 segments)`. After 5 minutes queued with a candidate still waiting for a GPU it says once that this can take longer. `--wait-timeout` and `--wait-interval` still apply when given.
5. Downloads the finished MP4, then says what the job cost and where the billed time went, for example `Billed 2m 18s of GPU time (start-up 15s, rendering 38s, idle before switch-off 1m 25s). Waited 8m 19s for a GPU, not billed.` Then the peak GPU memory (`Peak GPU memory: 31.4 GB of 48 GB.`), whether it ran on a Spot or a regular GPU and the credits per minute it paid, a warning when Blender reported missing files (as soon as the first segment is done; the job still runs), a note when an auto job moved up a size, and after a job on auto that stayed on half: `Ran on half (auto). --gpu full is faster, --gpu quarter cheaper for scenes under 24 GB.`

`--json` prints one document: the job (`job_id`, `name`, `status`, `gpu`, `gpu_auto`, `gpu_note`, `message`, `queued_seconds`, `wait_seconds`, `segments_done`, `segments_total`, `timing` with `peak_vram_gb`, `vram_total_gb` and `missing_files`, `cost` with `machines` (each `spot`, `credits_per_minute`, `seconds`), `clip_url`) plus `scene_sha`, `uploaded`, `downloaded_files`, and with `--test` a `test.estimate`. A queued job's machine is only a candidate and can change; `queued_seconds` can include billed start-up, while `wait_seconds` is the unbilled wait once known. With `--no-wait` it is the submitted job: `job_id`, `name`, `status`, `message`, `machine`, `credits_per_minute` and `segments`.

Exit codes: 0 done; 1 failed, cancelled or another error; 2 bad flags; 3 not signed in; 4 out of credits. Code 4 comes either before the job starts (the balance is below the minimum a job needs) or mid-render: the job pauses, keeps its finished segments, and waits. Tell the user, and after they add credits run `videodraft render resume <job_id>`. A failed job carries its error; `render resume` retries its unfinished segments, but fix the scene first when the error points at it.

## Choosing a GPU size

`videodraft render prices` lists the sizes on offer and each one's rate:

| `--gpu`          | GPU memory | Speed                  | Cost per frame                                        |
| ---------------- | ---------- | ---------------------- | ----------------------------------------------------- |
| `auto` (default) | 48 GB      | as half                | as half; moves to full if the scene needs more memory |
| `full`           | 96 GB      | fastest                | highest                                               |
| `half`           | 48 GB      | about 1.5x full's time | about 13 to 16% lower on Cycles, 29% on Eevee         |
| `quarter`        | 24 GB      | about 2.5x full's time | about 26% lower                                       |

All bill per second. A smaller GPU is cheaper overall, not just per minute, because one render rarely uses a whole RTX PRO 6000. `auto` runs on half; if the scene runs out of memory there (the GPU's, or more often with heavy geometry the machine's own: half has 90 GB, full 180 GB), the job moves to full by itself and continues from its finished segments (`render status` shows `moved`, `gpu_note` in `--json`). Cycles can also spill into the computer's memory and slow down instead of failing; then the job stays on half. Use `--gpu full` when the user is waiting, has a deadline or the scene is heavy, and `--gpu quarter` when they want it cheapest and the scene fits in 24 GB (`render status` shows a finished job's peak GPU memory). An explicit size never moves: a render on one that fails for memory goes again on a bigger size. `render status` shows a job's cost so far and, while it renders, an estimate for the whole job; `--test` gives one before the render.

## Spot GPUs

A job asks for a regular GPU and a Spot GPU of its size at once. Whichever GPU comes first takes the job, and a Spot machine that is already on (one that just finished a job) can also take the next job at once. A Spot machine costs Google's own Spot price in the region it lands in, kept for the machine's life: never more than the regular rate, and often 10 to 40% less (the `spot credits/min` column of `render prices` shows each size's range; `spot.sizes` in `--json`). The cheapest regions are asked first. When you state the rate and get a go-ahead before a long render, say it may run on Spot at no more than that rate, and tell the user when a job runs on Spot (`render status` shows the machine and the rate it paid, also after it finished). Spot itself needs no further go-ahead.

Google can reclaim a Spot machine at any time. The job then goes back to the queue and continues from its finished segments, so only the segment in progress renders again; a Spot machine reclaimed in its first minute is not billed. `render wait` says when a job starts asking for Spot and when Google reclaims its machine; `render status` has a `spot` line, and `render machine` marks Spot machines.

Use `--no-spot` (MCP: `spot: "never"`) when the user wants the regular rate only, or a render must not be interrupted, for example close to a deadline where a restart costs more time than a wait.

## Scenes must be self-contained

Pack external files before rendering: in Blender, File > External Data > Pack Resources, then save. Linked libraries, simulation caches and images outside the `.blend` are missing on the machine, and the machine has no internet. Blender runs in background mode with auto-run off, so scripts and drivers that need Python inside the file do not run.

## Cost and machine time

What a job is billed for, at its GPU size's rate from `videodraft render prices` (MCP `cloud_render_prices`), per second:

| Part                                         | Billed | Typical                                                                                                 |
| -------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------- |
| Waiting for Google to hand over a GPU        | **No** | 1 to 10 minutes; 15 or more at busy times                                                               |
| Start-up, once Google hands the machine over | Yes    | about 15 seconds, only on a machine's first job                                                         |
| Rendering                                    | Yes    | the frames                                                                                              |
| Idle wait and power-off after the job        | Yes    | about 85 seconds, only when no job of its size is waiting; a waiting job takes the machine over at once |

Each start has a one-minute minimum, and a machine with no job of its size waiting stays on for about a minute after its last job. So a job that renders for only a minute or two is mostly start-up and idle time. Time the scene with `--test`, then aim for about 10 to 15 minutes of rendering per machine. A longer range is one job with `--machines <n>` (up to 8): each machine takes the job's next segment and one joins the clip, so it finishes in about 1/n of the time for about the same GPU time plus each machine's start-up; `--test --within <minutes>` says how many machines reach a deadline. This replaces splitting one range into several jobs by hand. Keep `render batch` for many shots (separate scenes or ranges you want as separate clips). Keep a full-length motion preview to a few machines, or render it on a Cloud session that is already on. Submit all the jobs you have at once (`render batch` does this): each gets its own machines, and jobs that wait for the same GPU size take over finished machines with no start-up or idle time.

`render status` and `render wait` show the split: `waited` (not billed), then `billed` as start-up, rendering and idle. A job's cost can still grow for about a minute after it is done, while its machine waits for more work; `cost.final` says when it is settled, and until then `cost.estimated_total_credits` says what it will be. `render machine` shows what each machine is doing: `waiting for a GPU (not billed)`, `starting up`, `rendering`, `idle` or `switching off`, and `billing now` adds up only the machines Google has handed over.

Waiting for a GPU is free. A queued job may also have a machine starting, which is billed, or charges from an earlier attempt; check its phase and cost. If a GPU takes long, say Google is short of GPUs at the moment and the job keeps its place.

Uploading and starting need a minimum balance; when only about two minutes of credit are left, every machine stops and the jobs pause. State the rate and get a go-ahead before long renders. Machines switch themselves off 1 minute after their last job, so there is nothing to stop when your task is done. `render stop` switches off every machine on the account, other agents' jobs and sessions included: run it only when the user asks.

Never submit the same render twice to recover from a lost wait or a timeout: the first job keeps running and billing. Check `videodraft render list` (or `render list --name <name>`) and continue with `render wait`.

## Without the CLI (MCP)

1. `cloud_render_upload_scene` with the file's `sha256` and `size`. `exists: true` means skip to step 3.
2. PUT the bytes to `upload_url`: one PUT of the whole file, or chunks that are multiples of 256 KiB with `Content-Range: bytes <first>-<last>/<size>` (308 means send the next chunk from the Range header, 200 or 201 means complete). Then `cloud_render_finalize_scene` with the same `sha256`.
3. `cloud_render_submit` with `scene_sha`, `start`, `end` and optional `name`, `gpu` (`auto` by default, or `full`, `half`, `quarter`), `fps` (1 to 240), `chunk`, `procs`, `blender_version`, `spot` (`auto` by default, or `never`).
4. Poll `cloud_render_status` every 10 seconds or more. `message` and `machine.phase` distinguish a free GPU wait from billable start-up; a queued job's machine is a candidate that can change. `queued_seconds` includes time queued; `wait_seconds` gives the free wait when known. `machine.spot` is true on a Spot machine, `spot_note` explains Spot when the job asks for or runs on one, and `spot_reclaims` counts the times Google reclaimed its machine. `gpu` is the size the job runs on; `gpu_auto` is true for an auto job, and `gpu_note` says when it moved up a size. `timing.peak_vram_gb` (of `vram_total_gb`) and `timing.missing_files` appear when the worker reports them; `cost.machines` says whether its machines were Spot and what they cost per minute. `clip_url` is the finished MP4; `segment_urls` lists finished pieces before then; `cost` has the credits so far, `start_up_seconds`, `render_seconds` and `idle_seconds`, and `estimated_total_credits` (plus `estimated_minutes_left` while rendering).
5. `cloud_render_stop` only when the user asks: it switches off every machine on the account, other agents' included. `cloud_render_list` (with `name` to find jobs by name, `since` for jobs made at or after an ISO time, and `offset` from the last page's `next_offset`), `cloud_render_cancel`, `cloud_render_resume` and `cloud_render_machine` (each machine's `phase` and `billing`) match the CLI commands above.
