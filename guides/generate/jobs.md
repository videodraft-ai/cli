# Jobs: waiting, batches, lost replies

## Waiting

Image/video generation is asynchronous: commands submit a job and **wait by default**, printing output URLs (and saving files with `--download`). Large downloaded images also get a downscaled copy in `previews/` next to them (the `preview` field / "inspect via preview" line in the output): **look at the preview, deliver the original**; viewing full-resolution images bloats the chat permanently. In scripts/CI prefer explicit control:

```bash
JOB=$(videodraft generate image "..." --no-wait --json | jq -r .job_id)
videodraft wait "$JOB" --download "./outputs/{job_id}_{index}.{ext}" --json
```

For MANY jobs: submit each with `--no-wait`, collect ALL with one command: `videodraft wait <id1> <id2> ...` polls every job from one process with one batched request per tick. Do NOT spawn parallel `wait`/`generate --wait` processes for a batch.

## A wait ends too early

If a wait times out, the job is still running server-side: `videodraft status <job_id>` later. Never re-submit just because a wait timed out (that double-spends credits). `wait` stops after 10 minutes by default, so pass `--wait-timeout 45m` for a 1080p `kling-4.5-preview` job.

Waits keep going through failed status checks for up to 5 minutes. Once a job has started, any error names its ID and the `videodraft wait` command that picks it up again (`details.job_id` and `details.resume_command` in `--json`): run that command, not the original one. If your shell stops long commands, submit with `--no-wait` and then run `videodraft wait`.

## The reply of a paid command is lost

If the reply to a paid command itself is lost, the job may have started and may be charged. The CLI says so and never starts it twice by itself. Run the command the error names, such as `videodraft generations --type video` (MCP: the tool in `check_with`, usually `list_recent_generations`), and look for the job before you submit again. The same goes for a scene marked `submission_unresolved` in `failed_scenes` or `failed_segments`.

## Files in and out

Reference inputs are public URLs. The CLI uploads local files by itself wherever a URL is expected (`--ref photo.jpg`, `--start-image frame.png`), or on request:

```bash
URL=$(videodraft upload ./product.png --json | jq -r .url)
```

If an upload fails, stop and tell the user. Never drop a reference silently and never upload a user's file to a third-party host.
