# Changelog

All notable changes to the `videodraft` CLI. Format loosely follows
[Keep a Changelog](https://keepachangelog.com); versions follow semver.

## [0.61.0] - 2027-01-02

### Added

- With the VideoDraft app on this Mac, `videodraft agent answer`, `agent changes`, `agent project show`
  and `agent queue --resume` work without the cloud sign-in. `agent wait`, `agent result` and
  `agent read` show what waits there, with its id and the choices. The app has to be newer than 0.31.0.
- `videodraft agent queue <chat> --pause` holds the messages that wait in a chat on this Mac. The
  running answer goes on to its end.
- `videodraft agent projects` names the GitHub repositories of the projects on this Mac, and says how
  many chats work or wait in each project.
- `videodraft agent list --json` gives each chat one `state`, such as `needs-you` or `paused`.

### Changed

- `videodraft agent list --workspaces` shows what the chats of a workspace do right now apart from
  the progress that you gave the workspace, such as done.

## [0.60.1] - 2027-01-02

### Changed

- The guides tell an assistant on a computer of its own how to keep its sign-in when that computer
  is replaced: in a private folder that stays, named by `VIDEODRAFT_CONFIG_DIR`.

## [0.60.0] - 2027-01-02

### Added

- `videodraft agent models` says how each model asks a question: with a card that waits for
  `agent answer`, or in its last words, which `agent send` answers. What `agent start` prints
  says it too, when the model has no card.

### Changed

- `videodraft agent changes` lists the files of a workspace without Git history, the newest first,
  with their size. It no longer looks as if nothing had changed there.
- `agent changes` and `agent files` wait for a cloud computer that is starting, and say so when it
  takes longer. They no longer call it asleep.

## [0.59.0] - 2027-01-02

### Added

- `videodraft agent projects` lists the projects that work can go into, and
  `videodraft agent project create <name>` makes a new empty one, in the cloud or on a Mac. A
  project that doesn't exist is never taken for another one: the answer says what there is.
- `videodraft agent project create --repo <owner/name>` makes a project with a GitHub repository. An
  assistant whose person picked its projects can make one, too: it is added to them.
- `videodraft agent project show <project>` says how a project is doing: its repositories, the
  workspaces used last with branch and pull request, and the chats that work or wait.
- `videodraft agent read <chat>` reads a whole chat, page by page, and `videodraft agent search` finds
  the chats where something was said or decided.
- `videodraft agent changes <workspace>` shows what came out of the work: the changed files, the
  branch, and the pull request with its checks.
- `videodraft agent answer <chat> <ask>` answers a question, a form, a plan or an approval that waits
  in a chat. What deletes something for good only its person can allow. `agent wait`, `agent
  result` and `agent read` show what waits, with the command that answers it.
- `videodraft agent queue <chat>` shows what waits in a chat, and takes your own messages back.
  `--resume` goes on with a queue that is on hold.
- `videodraft agent show <chat>` brings a chat to the front in the app on this Mac, like one
  that waits for your approval. It answers nothing there.
- `--file` on `agent start` and `agent send` also works for agents on the same Mac, when you ask
  from a terminal: the agent gets a copy in its workspace. It needs the next version of the
  Mac app.
- `videodraft doctor` checks the version and the three sign-ins (media, agents, the app on this
  Mac), says what each one may do, and gives one command for what is missing.

### Changed

- The guides tell agents to keep a message short: reports, logs and notes go along as files, and
  limits such as "don't publish" stay in the message.
- `videodraft find` puts the command for the whole task first, and asks when two would fit.
- A wait that runs out of time says that the task goes on, and how to go on waiting for it.
- A task that waits for the person's approval on a Mac says where they give it, with the
  address for a phone or another computer.

### Fixed

- An answer that was cut off because the app was closed no longer counts as still at work.
- `agent list`, `agent result` and `agent wait` agree about a chat that is at work.

## [0.58.0] - 2027-01-02

### Added

- One login for everything: `videodraft login` now also lets your terminals, and the coding
  agents in them, give work to your agents in the cloud and on your Macs. Signed in before?
  Run `videodraft login` once more to add it. Until then your login works as it did.
- No browser on this computer? `videodraft login` prints an address and a code there, and you
  allow it on your phone or laptop. It does so by itself over SSH and on servers, and
  `--code` asks for it. `--no-wait` prints them and ends.
- `videodraft login --name` says what this terminal is called in your settings.

### Changed

- `videodraft logout` signs out of agents, too.
- `videodraft agent login` is only needed when the VideoDraft app on your Mac should do the
  work, or for an assistant with its own rights.

## [0.57.0] - 2027-01-02

### Added

- One sign-in for everything: after `videodraft agent login --cloud`, an assistant can also
  make images, videos, sound and 3D with the usual commands, when its person lets it. No
  browser is needed on its own computer. `videodraft login` still comes first where both
  are there. `capabilities` and `agent about` say whether it works. An assistant can't
  delete projects, saved voices or Cloud session files for good: its person does that.

### Changed

- The guide for assistants says what to make directly and what to give to an agent.

## [0.56.0] - 2027-01-01

### Changed

- An assistant can go on with the person's own chats: `agent send` and
  `agent start --workspace` work there, too, in the projects and places that the person
  picked. They can turn that off. On a Mac it needs VideoDraft 0.30.
- The guides say it plainly: work stays on this computer. Agents use the cloud, a cloud
  GPU or another Mac only when the user asks for it, or when a rule of theirs does.

## [0.55.1] - 2026-12-31

### Changed

- The guide for assistants: from the next VideoDraft for Mac on, a task on a Mac works
  like the person's own chats there, with every model, their connected tools and
  VideoDraft credits. `agent models --on <Mac>` says who pays. An assistant can work
  there as soon as the person picks that Mac, and they can turn it off there.

## [0.55.0] - 2026-12-31

### Added

- Agents hear of a new version, too. Until now only a person at a terminal did, once
  a day. `skills show`, `find`, `capabilities` and the other guides name the update
  for the way the CLI was installed, and so does a command that this version doesn't
  know. With `--json` it is the field `update`, only in `capabilities` and in such an
  error. The copies in the Mac app and on cloud computers still come with those.

### Changed

- With the cloud sign-in new work goes to the person's Mac first, where it costs no
  credits. `--on cloud` runs it in the cloud. A Mac that isn't ready is never replaced
  by the cloud without a word: the answer says why, and what to do.
- Assistants have no daily credit limit any more. `agent about` says what was used
  today.
- `agent computers` lists the Macs first.

## [0.54.0] - 2026-12-31

### Changed

- `skills install` writes a short skill now: under 3 KB in place of 80 KB, so
  agents start faster and read only what a task needs. It says which guide to
  open, and the CLI prints that with `skills show <name>`. Agents did every task
  of our comparison as well with it. `skills install --force` replaces the older
  skill and takes its extra pages away.
- `skills show` keeps the older page names, such as `render`, `sessions` or
  `references/editor.md`, and prints the guide that has them now. `skills show
  --all` prints every guide.

### Fixed

- `capabilities` finds the VideoDraft Editor in every terminal of a Mac that has
  the app, and says how to call it. It used to say that it wasn't installed.

## [0.53.0] - 2026-12-31

### Added

- `find "<task>"` gives the exact command for a task, such as
  `videodraft find "edit a video with HappyWan"`.
- `tools groups`, `tools group <name>` and `tools show <command>` go step by
  step: the groups, one group, then one command with its settings, price and
  examples.
- `capabilities` says what works here, with this version, this account and the
  apps on this computer.
- `skills list` and `skills show <group>`: a short guide for each group, and
  `skills show <group> <words>` for one page, model or topic in it.
  `skills install` installs the same skill as before, with a new page about
  agents.
- `gpu` is a second name for `render`, and `teams` for `workspaces`.
- `videodraft agent` gives work to coding agents on this Mac or in the cloud,
  through the VideoDraft Mac app: `start`, `send`, `wait`, `result`, `list`,
  `files`, `stop`, `archive`, `delete` and `computers`. It works in the chats of
  the app without any setup. `wait` ends with exit code 5 when you have to do
  something, such as answer or sign in.
- `videodraft agent` reaches your other Macs, too: `--on "Mac mini"` lists or
  starts work there, once you allow it on that Mac in Settings > Remote control.
  `agent computers` shows your Macs, and says why agents may not work on one.
- `videodraft agent login` lets your own terminal use the app, too. The app asks
  you once and shows the same number as the terminal. `videodraft agent logout`
  ends it, and so does the app in Settings > Remote control. It needs a Mac app
  newer than 0.27.0.
- `videodraft agent` works without the Mac app, too, for a server, another
  computer or an assistant of its own. `videodraft agent login` prints an address
  and a code, and you say in the browser what it may do, where, and how many
  credits it can use in a day. It works in the cloud, and on the Macs that you
  pick and turn it on at, in Settings > Remote control. On a Mac with the app,
  `--cloud` picks this sign-in, and `agent logout` ends it. `agent about` shows
  its rights and today's credits, and `agent models` what it can work with.
- `videodraft agent computer sleep "Launch film"` puts a cloud computer to sleep,
  so it stops costing. `wake`, `restart`, `rename`, `resize` and `move` work the
  same way, and `--when-done` waits until nothing works there. Work is never
  stopped. With the cloud sign-in there are `sleep` and `wake`. `agent start
  --on "Launch film"` starts a new workspace on that computer, and `--on own` on
  a new one of its own.

### Changed

- `--help` lists the commands in groups: Generate, Cloud GPUs, Agents, Drive,
  Library, Models, Account and Web projects. Every command, option, output and
  exit code stays.
- `models video --category video_edit` also lists HappyWan, HappyWan Prime and
  Muse Video 2, with the command that edits with them.
- `skills show models` prints the new short guide. The full table is at
  `skills show references/models.md`.

### Fixed

- MiniMax H3 renders the `--resolution` you ask for, and 768p without one. It
  always made 2K before, at 13 credits a second instead of 6. This is fixed on
  the server, so older versions get it, too.
- `costs` counts `--ref-images` for FLUX.2 Max and Ideogram 3, so the price it
  shows is the price you pay.

## [0.52.0] - 2026-12-24

### Added

- `generate video --model seedance-2.6-flash` (Seedance 2.6 Flash;
  `seedance26flash`, `seedance-2-6-flash` and `seedance2.6-flash` also work): the
  low-cost Seedance 2.6. 4-30 whole seconds (default 5) or `--auto-duration` at
  `--resolution 480p`, `720p` (default) or `1080p`, with sound unless you pass
  `--no-audio`. It takes a prompt, a start image with an optional end image, or
  up to 10 `--ref` images, 5 `--ref-video` clips and 5 `--ref-audio` clips. It
  costs 5, 9 and 17 credits a second until January 14, 2027, 16:00 UTC, then 6,
  11 and 21. Your own Fal, Pika, Atlas Cloud or Higgsfield key runs it at 720p
  and 1080p.
- The CLI refuses 4K, `--draft`, `--quality` and too many references on Seedance
  2.6 Flash before anything is uploaded or charged.
- `generate video --model kling-4.5-preview` takes 1-9 `--ref` images of people,
  products or places, with a prompt that cites them as @Image1, @Image2 in order
  and the same `--ar` choices as text to video. References can't be combined with
  `--start-image` or `--end-image`, and need VideoDraft credits or a Fal key.
- `storage` shows how much your cloud workspaces use.

### Changed

- Without `--model`, a 480p clip of 4-30 seconds with `--seed` or `--negative`
  runs on Seedance 2.6 Flash instead of Seedance 2.0 or 2.5, and `--estimate`
  quotes it. More than 10 `--ref` images or 5 `--ref-video` clips still go to
  Seedance 2.5.
- The skill lists Seedance 2.6 Flash as Tier 1 after HappyWan. Gemini Omni 1.2
  Flash stays the default.
- `avatar render` and `avatar fabric --audio` always make 720p video at one
  price per second, for up to 5 minutes of audio. `--speed`, and `--resolution`
  on both, are still accepted but change nothing on VideoDraft credits or a Fal
  key. `avatar fabric --text` still takes `--resolution 480p|720p`.
- New prices, already live. Kling 4.5 Preview costs 6 credits a second for a
  480p draft and 23 at 1080p from text or frames (it was 7 and 25), and 7 and 25
  with `--ref` images, which `--estimate` and `costs --ref-images` quote.
  `avatar render` and `avatar fabric --audio` cost 10 credits a second (they were
  20 and 15 at 720p, and 10 and 8 at 480p).
- ElevenLabs Music has one model, `elevenlabs-music-v2.5`. Requests that name
  `elevenlabs-music-v1` run on it at the same price, so they now take `--plan`
  and `--section` too.
- The help and the skill no longer name OpenAI voices. Old `openai-*` voice IDs
  still work and speak in a similar ElevenLabs voice.

### Compatibility

- The VideoDraft backend release that these changes need went live on December
  24, 2026.
- Older CLIs keep working. Without `--model`, their `--estimate` for a 480p clip
  with `--seed` or `--negative` still quotes Seedance 2.0 or 2.5, which costs more
  than the Seedance 2.6 Flash clip that runs.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.51.0] - 2026-12-18

### Added

- `generate video --model seedance-2.6` (Seedance 2.6; `seedance26`,
  `seedance-2-6` and `seedance2.6` also work): 4-30 whole seconds (default 5)
  or `--auto-duration`, at `--resolution 720p` (default), `1080p` or `4K`, with
  sound unless you pass `--no-audio`. It takes a prompt with
  `--ar 16:9|9:16|4:3|3:4|1:1|21:9`; `--start-image` with an optional
  `--end-image`; or up to 30 `--ref` images, 10 `--ref-video` clips and 10
  `--ref-audio` clips cited as @Image1, @Video1 and @Audio1. Audio clips work
  alone. It also takes `--seed`.
- Seedance 2.6 bills reference video seconds with the output, so `--estimate`
  takes `--ref-video-seconds`. Without it the quote covers the output only and
  says so.
- The CLI refuses 480p, `--draft`, `--quality`, frames beside references, a
  shape or seed it can't take and `--ar` beside a start image on Seedance 2.6
  before anything is uploaded or charged. For 480p and drafts the message names
  `seedance-2.5`.

### Changed

- `generate video` without `--model` runs on Seedance 2.6 where it used to run
  on 2.5: 16-30 seconds, more than 10 `--ref` images, more than one
  `--ref-video` without `--video-task generate`, or `--ar 1:1`, `4:3`, `3:4` or
  `21:9`. It is also the pick when audio clips are the only reference.
  `--estimate` quotes the same model.
- `--auto-duration` without `--model` still starts at Wan 3.0. When Wan can't
  take the other flags (21:9, 4K, more than 10 `--ref` images, an end image
  alone), the CLI now leaves the model to the server, which picks one that can,
  instead of refusing. `--estimate` quotes the same model.
- `generate video --resolution 480p` without `--model` runs on HappyWan, because
  2.6 has no 480p. With `--seed` it runs on Seedance 2.0, or on 2.5 past 15
  seconds.
- The skill lists `seedance-2.6` as Tier 1 in the place `seedance-2.5` held.
  `seedance-2.5` is now Tier 2: by name, for drafts, or for a 480p take past 15
  seconds that needs a seed. Gemini Omni 1.2 Flash stays the default.
- New prices, live once the VideoDraft backend release deploys. Seedance 2.5
  costs 11, 24, 58 and 93 credits a second at 480p, 720p, 1080p and 4K (it was
  12, 25, 61 and 102). FLUX 3 image costs 5, 10 and 61 credits at 1K, 2K and 4K
  whatever the ratio (it was 5-10, 20-24 and 77-82). Seedream 5.5 costs one
  credit more at 2K.
- Short reference videos on Seedance 2.0 and 2.5 now bill at least the output
  length divided by 0.6, like 2.6. `--estimate` with `--ref-video` and no
  `--ref-video-seconds` says the quote covers the output only.
- `avatar h3-lipsync` refuses an M4A well over 14.8 seconds before anything is
  charged. Trim it, or send an MP3 or WAV, which the server cuts for you.

### Fixed

- Seedance 2.5 Flash refuses more than 10 `--ref` images, and `--ar` beside a
  start image, before anything is uploaded. The server used to refuse them after
  the upload.

### Compatibility

- Seedance 2.6 needs the VideoDraft backend release that adds it, which deploys
  separately. Until then the server refuses `--model seedance-2.6` as an unknown
  model before anything is charged. The clips without `--model` that move to 2.6
  (the first point under Changed) still run, on Seedance 2.5, or on HappyWan when
  audio clips are the only reference. Their `--estimate` is refused unless you
  add that model: `--model seedance-2.5` or `--model happy-wan`. A 480p clip
  without `--model` also still runs on Seedance 2.5, while `--estimate` quotes
  HappyWan, which costs less. Name the model until then.
- Older CLIs keep working against the new backend, which picks the model as
  above when there is no `--model`. Their `--estimate` without `--model` still
  quotes Seedance 2.5: a little less than 2.6 costs, and more than HappyWan
  costs at 480p. With only `--ref-audio` clips they quote HappyWan, which costs
  much less than the Seedance 2.6 job that runs, so name the model there.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.50.0] - 2026-12-17

### Added

- `generate video --model kling-4.5-preview` (Kling 4.5 Preview; `kling45`,
  `kling4.5`, `kling-4.5`, `kling-4-5`, `kling-v4.5` and `kling_4_5` also
  work): a prompt, or `--start-image` with an optional `--end-image`, 3-45 whole
  seconds (default 5), `--resolution 1080p` (default) or `480p`, and
  `--ar 16:9|9:16|1:1|4:3|3:4|21:9` in text mode. Audio is always on. With a
  start image the prompt is optional, and it can cite the start image as
  `@image_1` and the end image as `@image_2`. The CLI refuses `--end-image`
  without `--start-image`, references, elements, voices, `--segment`,
  `--seed`, `--negative`, `--quality` and `--no-audio` before anything is
  uploaded or charged.
- Kling 4.5 Preview drafts. Every 480p clip is a draft, and `--draft` picks
  480p. For about an hour after it finishes, `finalize-draft <id>` renders it
  at 1080p with the same length, motion and composition, as a new paid job. A
  draft has one final: running the command again returns it and charges nothing.
- The deadline for that final, in local time with the command to run:
  `Render the 1080p final by 5:19 AM: videodraft finalize-draft <id>`.
  `generate video`, `wait`, `status` and `generation` print it, and `--json`
  keeps the ISO time in `draft.expiresAt`.
- `generate video --model pixverse-v7` (PixVerse V7; `pixverse`, `pixverse7`,
  `pixversev7`, `pixverse-7` and `pixverse_v7` also work): one take of 3-60
  whole seconds (default 5) at `--resolution 480p|720p|1080p|2K` (720p
  default), with audio unless you pass `--no-audio`. It takes a prompt, one
  `--start-image` (the prompt is optional then), or up to 30 `--ref` images,
  5 `--ref-video` clips and 5 `--ref-audio` clips cited as @Image1, @Video1
  and @Audio1. Reference video seconds are billed, so `--estimate` takes
  `--ref-video-seconds`. The CLI refuses end frames, edits, extensions,
  `--negative`, `--quality` and `--auto-duration` before anything is uploaded
  or charged.
- `generate video --model muse-video-2` (Meta Muse Video 2; `muse-video`,
  `musevideo2` and `muse_video_2` also work): 4-30 whole seconds (default 5)
  at 720p with sound always on. The flags pick the mode: a prompt; one
  `--start-image`; up to 20 `--ref` images, 5 `--ref-video` clips and 5
  `--ref-audio` clips cited as @Image1, @Video1 and @Audio1; or a
  `--source-video` with `--video-task edit` (change it) or `--extend`
  (continue it, returning only the new clip). An edit keeps the source's
  length and shape unless you pass `--duration` or `--ar`. Input video seconds
  are billed, so `--estimate` takes `--source-seconds` and
  `--ref-video-seconds`. The CLI refuses end frames, `--seed`, `--negative`,
  `--quality`, `--no-audio` and `--auto-duration` before anything is uploaded
  or charged.
- `generate 3d --model seed3d-3.0` (Seed3D 3.0 by ByteDance; `seed3d` also
  works): a cheaper choice than Meshy for props, products, vehicles and other
  objects. `meshy-7` stays the default. It starts from images only: one
  `--ref`, or up to 6 in the order front, left, back, right, top, bottom. Its
  options are `geometry_quality` (`low` to `ultra`), `face_count`,
  `geometry_detail`, `texture` and `texture_resolution` (`4k` or `8k`). It
  returns one GLB without a preview image.
- The image options of `generate 3d` take local files, such as
  `--option back_image_url=./back.png` for Seed3D or
  `--option texture_image_url=./look.png` for Meshy. `--estimate` uploads
  nothing.
- `generate image --model muse-image-2` (Meta Muse Image 2): 1 credit per image
  at any size. Up to 10 `--ref` images cited as @Image1, `--ar auto` or any
  ratio from 1:4 to 4:1, `--resolution 1K|1.5K|2K` or an exact
  `--image-width` and `--image-height`, `--num 1-10`, and
  `--format jpeg|png|webp`. `shots` takes the same format and size flags.
- Lyria 4 in `generate music` (`--model lyria-4`, and the server's new
  default): songs of about 45 seconds to 5 minutes, with vocals or
  instrumental.
- `generate music "<one change>" --edit <generation_id>` changes a finished
  Lyria 4 song. The result is a new song and the original stays.
- `generate music --ref-audio <url|file>` without a plan gives Lyria 4 one
  instrumental MP3 or WAV clip to follow. With `--plan` or `--section` it is
  still the ElevenLabs style reference.
- `generate music --format mp3|wav` and `--idempotency-key` work with Lyria 4.
- `generate music --length` and `--instrumental` work with Lyria. They are added
  to the prompt of a new song, so the length is approximate. An edit ignores
  them.

### Changed

- `finalize-draft` looks the draft up first and finishes Seedance 2.5 and
  Kling 4.5 Preview drafts. `--resolution` is now optional and defaults to
  `1080p`; `4k` is for Seedance drafts only.
- `generate video` and `finalize-draft` wait up to 45 minutes for Kling 4.5
  Preview unless `--wait-timeout` is set, because a 1080p clip can take about 40. `videodraft wait` still stops after 10 minutes by default, so pass
  `--wait-timeout 45m` there.
- `generate music --estimate` without `--model` quotes the model the server
  will pick: Lyria 4, or Lyria 3.5 with `--ref` images or on your own Fal key.
- `generate music` waits as long as the server works on a song. Songs that took
  more than 5 minutes used to end in an error.
- When the reply for a song is lost, the error says how to find that song and,
  when it is safe, how to repeat the request without paying twice. With
  `--model lyria-4`, `--edit`, `--ref-audio`, ElevenLabs Music or your own
  `--idempotency-key`, the CLI first keeps asking by itself.
- A wait for a job keeps going through failed status checks for up to 5
  minutes. One failed check used to end it. `wait` with several jobs no longer
  reports a job as failed when only its status check failed.
- Once a job has started, every error names its ID and the command that picks it
  up again, also under `--json` (`details.job_id` and `details.resume_command`).
  When stderr is not a terminal, both are printed there as soon as the job
  starts.
- When the reply to a paid command is lost, the error says that the job may have
  started and may be charged, and names the command that shows it, such as
  `videodraft generations --type video`. This covers images, videos, edits,
  motion control, lip-sync, upscales, sounds, `shots`, `produce`, avatar
  renders, Kling voices and `call`. The CLI never starts a job twice by itself.
- `create` says that the project was probably made after any lost answer, not
  only after a timeout. `shots` names the scenes that got no job, and `produce`
  no longer says to run it again when a new scene video's reply was lost, because
  that would pay for every scene again.
- `generate video` without `--model` runs on a model that can make the request:
  Gemini Omni 1.2 Flash first, then Seedance 2.5 for 16-30 seconds, HappyWan for
  31-45 and PixVerse V7 for one take up to 60. Requests over 15 seconds used to
  be refused. `--estimate` quotes the same model. Long extensions, and
  extensions with many references, run on HappyWan.
- `generate video` prints which model ran and why, and what happened to the
  sound, after a wait too. `--json` has them in `model_note` and `audio_note`.
- `rig 3d` refuses a GLB over 380,000 triangles before anything is charged, and
  says how to make a lighter one. These jobs used to start, fail and be
  refunded.
- Meshy's `enable_rigging=true` now makes a model of 300,000 triangles unless
  you set the remesh options. Full-detail models were usually too heavy for the
  rigger, so the whole job failed. Keep the full model with
  `should_remesh=false`.
- `generate 3d --model seed3d-3.0` waits up to 25 minutes unless
  `--wait-timeout` is set.
- `models 3d` says what each 3D model is best for and how many triangles rigging
  takes.
- `--negative` help names the models that use it: Kling 3.0, 2.6 Pro and 2.5 Pro,
  Luma Ray Flash and Wan 2.7. It used to say all Kling models.
- The skill lists `kling-4.5-preview` as Tier 1 in the slot `kling-4.0` held,
  for a prompt, or a start frame with an optional end frame. `kling-4.0` is now
  Tier 2: by name, or for multi-prompt shots past 15 seconds and elements beside
  reference videos. Kling 3.0 and O3 stay Tier 1 for elements, voices,
  multi-prompt shots and 4K.
- The skill lists `pixverse-v7` as Tier 2: by name, or for one take longer than
  45 seconds, which no other model renders.
- The skill lists `muse-video-2` and `muse-image-2` as Tier 1, and never as a
  default.
- The skill keeps `meshy-7` as the 3D default and offers `seed3d-3.0` when the
  user wants a cheaper object from photos.
- The skill lists `lyria-4` as the music default, and `elevenlabs-music-v2.5`
  for tracks under 45 seconds or an exact length. `lyria-3.5` is now Tier 2: it
  runs for music from images, on the user's own Fal key, or by name.

### Compatibility

- Kling 4.5 Preview and the `finalize_kling_draft` tool need the VideoDraft
  backend release that adds them, which deploys separately. Until then the
  server refuses `--model kling-4.5-preview` as an unsupported model before
  anything is charged. Seedance drafts work as before.
- Muse Video 2, Muse Image 2 and PixVerse V7 need the same backend release, and
  so does `generate video` over 15 seconds without `--model`. Until then the
  server refuses them before anything is charged.
- Seed3D 3.0 and the two rigging changes need the same backend release. Until
  then the server refuses `seed3d-3.0` before anything is charged.
- Lyria 4 needs the same backend release. Until then plain `generate music`
  runs on Lyria 3.5. `--model lyria-4`, `--edit`, `--ref-audio` without a plan,
  and `--format` or `--idempotency-key` with Lyria are refused before anything
  is charged, and `--length` and `--instrumental` do nothing with Lyria.
- Older CLIs keep working against the new backend, where plain
  `generate music` runs on Lyria 4. Their `--estimate` without `--model` still
  quotes Lyria 3.5, which costs a little less.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.49.0] - 2026-12-14

### Added

- `videodraft drive`: the user's private Drive folders, shared by the web,
  the Mac app and agents. `drive push` uploads files and folders (unchanged
  files are skipped, big files resume after a dropped connection), `drive
pull` downloads a file or a folder, and `ls`, `find`, `mkdir`, `mv`,
  `rename`, `rm`, `restore`, `versions`, `url` and `share` manage what is
  there. `--workspace` picks a team's Drive.
- `videodraft storage`: storage used and allowed for the user's plan.
- `videodraft skills show drive` prints the new Drive reference.

### Changed

- `drive push` never silently overwrites a file someone else changed: it is
  saved as a conflict copy next to it, unless `--force`.
- `drive pull` keeps local files that differ from Drive and may hold edits,
  and any symbolic link where a file would land, and lists them.
  `--overwrite` replaces them. It never writes into a folder that is a
  symbolic link.
- `drive push` lists a file whose name starts or ends with a space instead
  of uploading it under another name.
- `drive push` and `drive pull` keep a separate record for each local
  folder, so pulling into one folder never hides changes from another.
- `drive share` links open the same workspace on the web, whichever one is
  active there, and a file opens in its folder.
- Downloads land only once complete and checked, so a dropped connection
  never leaves a cut-off file or damages the one that was there. Long
  downloads no longer stop after 10 minutes; only one that stalls for 2
  minutes does.
- Media uploads ask for a write-once link, so storage refuses an oversized
  file or a second write. Older servers keep working as before.

## [0.48.0] - 2026-12-09

### Added

- `generate video --model happy-wan-prime` (HappyWan Prime; `happywanprime`,
  `happy_wan_prime` and `happywan-prime` also work). It is HappyWan rendered
  faster: the same modes, flags and limits, including edit and extend through
  `--source-video` with `--video-task edit` or `--extend`. Output costs about
  40% more per second than HappyWan and input video seconds cost a little
  less. `--estimate`, `--source-seconds` and `costs happy-wan-prime
--ref-video-seconds` quote it, and `edit video --model happy-wan-prime`
  points to the matching `generate video` command.
- `generate video --model flux-3.1` (FLUX 3.1 by Black Forest Labs; `flux31`
  also works): text, one `--start-image`, or 1-8 references in total across
  `--ref`, `--ref-video` and `--ref-audio`, 5-20s or `--auto-duration`,
  `--resolution 720p|1080p|1440p|2160p` (`4k` works), audio always on.
  `--quality quality` (default) or `--quality fast`; `--model flux-3.1-fast`
  is the same as `--quality fast`. The CLI refuses an end frame, keyframes,
  `--seed`, `--no-audio`, a start image with references, or more than 8
  references before anything is charged. `--estimate` sends the reference
  count so references get their own rate.

### Changed

- The skill lists `happy-wan-prime` as Tier 2: agents use it only when the
  user names it or asks for faster renders, never as a default.
- The skill lists `flux-3.1` as Tier 1 before `minimax-h3-max`, in the slot
  `flux-3-max` held. `flux-3-max` is now Tier 2: it still runs by name and is
  the only model with timed keyframes, now at 17/29 credits per second.
- The skill says `magi-2` also runs on the user's own Fal key (zero credits),
  besides Atlas Cloud. Pika and Higgsfield keys are still refused.
- `generate 3d --model meshy-7` runs Meshy 7.5 instead of 7.1, and
  `--model meshy-7.5` is accepted (`meshy-7.1` still works and runs 7.5).
  `geometry_resolution=4k` now costs the same as 2k (20 credits over
  standard) and works for multi-image too. Text prompts and `texture_prompt`
  take up to 800 characters. Meshy 7.5 has no Smart Topology or seed:
  `model_type` accepts only `standard`, and a text-mode `seed` is ignored.
- Meshy 7.5 options, all through `--option`: `texture_resolution`
  (`2k`, `4k` at the same price, `8k` for 20 more credits), `add_low_poly`
  (a separate low-poly model for 40 credits, refunded automatically when
  Meshy cannot make it) with `low_poly_detail` and
  `low_poly_target_formats`, `target_formats` (must include `glb`; adds
  3MF), `auto_size` and `origin_at`, `decimation_mode`, `alpha_thumbnail`,
  `thumbnail_resolution`, and for image inputs `multi_view_thumbnails`,
  `image_enhancement` and `save_pre_remeshed_model`. Downloads put the
  low-poly files in `low_poly/` and the extra renders in `views/` and
  `alpha/`.
- Meshy OBJ files are delivered again. Fal never hosts the `model.mtl` the OBJ
  names, which used to drop the whole OBJ; it is now saved without that line
  (geometry and UVs intact) and the job lists a warning.

### Compatibility

- HappyWan Prime needs the VideoDraft backend release that adds it, which
  deploys separately. Until then the server refuses `--model happy-wan-prime`
  as an unsupported model before anything is charged.
- FLUX 3.1 needs the same backend release. Until then the server refuses
  `--model flux-3.1` as an unsupported model before anything is charged.
- MAGI-2 on the user's own Fal key needs the same backend release. Until then
  the server refuses MAGI-2 while a Fal key is selected, before anything is
  charged; VideoDraft credits and Atlas Cloud keys work as before.
- Meshy 7.5 is chosen by the server, so older CLIs move to it with the same
  backend release, and `--model meshy-7.5` needs this CLI. Until then
  `meshy-7` (and `--model meshy-7.5`) still runs Meshy 7.1, and 7.5-only
  options such as `texture_resolution` or `add_low_poly` are refused before
  anything is charged. The low-poly refund needs migration
  `20261210100000_three_d_low_poly_partial_refund` applied before that
  release.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.47.0] - 2026-12-09

### Added

- Nano Banana 3 (`nano-banana-3`) is the default image model for
  `generate image`, its `--estimate`, and the `shots --estimate` fallback.
  It takes up to 14 `--ref` images and one `--video-ref`, `--resolution
1K|2K|4K|8K`, the 2.1 aspect ratios plus `4:1`, `1:4`, `8:1` and `1:8`,
  `--background auto|opaque|transparent` (transparent returns a PNG with
  alpha), `--thinking-level minimal|medium|high` and
  `--google-search-grounding`. Thinking, web search and backgrounds cost
  nothing extra.
- For an 8K `generate image` run the CLI waits up to 20 minutes instead of
  10, unless `--wait-timeout` is set. 8K is for standalone images: `shots`,
  storyboard shots and Elements stop at 4K, and shots take no `--background`.

### Changed

- Nano Banana 2.1 is no longer the default but stays Tier 1, and
  `--model nano-banana-2.1` still runs it.
- A personal Pika key refuses Nano Banana 3 with `--video-ref` or web search;
  a personal Fal key runs every option, with videos of at most 15 MB.
- The skill puts `nano-banana-3` first in Tier 1, uses it for continuity
  stills, grids and avatar portraits, and points transparent-background
  requests at `--background transparent` instead of a paid background
  removal.
- The editor reference says volume keyframes, like clip volume, boost up to
  `5.62` (+15 dB).

### Compatibility

- Nano Banana 3 needs the VideoDraft backend release that adds it, which
  deploys separately. Until then the server keeps Nano Banana 2.1 as its
  default: plain `generate image` runs on 2.1, `--estimate` without
  `--model` fails with an unsupported model error (add
  `--model nano-banana-2.1` for a quote), and `--model nano-banana-3`,
  `--resolution 8K` or `--background opaque|transparent` on the default are
  refused before anything is charged.
- Older CLIs keep working against the new backend, where plain
  `generate image` runs on Nano Banana 3. Their `--estimate` without
  `--model` still quotes Nano Banana 2.1, which costs the same up to 4K.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.46.0] - 2026-12-08

### Added

- `generate video --model happy-wan` (HappyWan; `happywan` and `happy_wan`
  also work). The inputs pick the mode: text alone; `--start-image` and/or
  `--end-image` (a last frame alone works); up to 50 `--ref` images, 10
  `--ref-video` and 10 `--ref-audio` clips; or a 2-45 second
  `--source-video` with `--video-task edit` (the output follows the source
  length) or `--extend` (returns only the new segment). 2-45 seconds or
  `--auto-duration`, 480p/720p/1080p (720p default), optional audio. All
  input video together is at most 45 seconds. Seeds, negative prompts,
  quality tiers, frames mixed with references, and `--duration` or `--ar` on
  an edit are refused before anything is charged.
- `generate video --source-seconds <seconds>`: the source length for an
  exact HappyWan `--estimate`. HappyWan bills every input video second at the
  output rate, so a quote without `--source-seconds` or `--ref-video-seconds`
  is a lower bound and says so.
- `edit video --model happy-wan` exits with a usage error that points to
  `generate video --source-video <video> --video-task edit`.

### Changed

- `generate audio` runs on ByteDance Seed Audio 1.5, which replaced Seed
  Audio 1.0 on the server (`seed-audio-1.5`; `--estimate` quotes it). Output
  runs up to about four minutes (about 600 words of speech; split longer
  scripts), prompts up to 10,000 characters, and up to six
  `--ref-audio` clips (WAV or MP3, 2-30 seconds and 15 MB each) set speaker
  voices in the order given. Describe each voice in the prompt and say which
  speaker uses which clip ("reference audio 1").
- `--sample-rate` defaults to 44100 Hz. `--format ogg_opus` is 48000 Hz only:
  that is its default, and any other rate is refused.
- The skill puts `happy-wan` in Tier 1, after Gemini Omni Flash and Seedance
  2.5, but never as the default: agents pick it for single takes longer than
  30 seconds (up to 45) or to edit or extend a 2-45 second source. Its
  aspect ratio defaults to 16:9; `--ar adaptive` follows the frames or
  references.

### Removed

- `generate audio --voice`: Seed Audio 1.5 has no preset or cloned voice IDs.
  The flag now exits with a usage error that says to describe the voice in the
  prompt or pass `--ref-audio`. Older CLIs that send a voice get the same
  message from the server.

### Compatibility

- HappyWan needs the VideoDraft backend release that adds it. Until then the
  server refuses `happy-wan` before charging anything.
- Seed Audio 1.5 needs the VideoDraft backend release that adds it, which
  deploys separately. Until then the server still runs 1.0: `--estimate` and
  `costs seed-audio-1.5` fail with an unsupported model error, and more than
  three `--ref-audio` clips or prompts over 2,048 characters are refused
  before anything is charged.
- Older CLIs keep working against the new backend and run on 1.5, except
  that the server refuses `--voice` and PCM or Ogg reference clips before
  charging anything.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.45.0] - 2026-11-30

### Added

- `render blender --machines <n>` and `render session blender --machines <n>`
  (1 to 8): one job on several machines at once. Each takes the next segment,
  finished segments are never redone, a reclaimed Spot machine's segment goes
  back to the others, and one machine joins the clip: one job id, one MP4.
  Each machine is billed and counts toward the GPU limit. `render status`
  shows `machines` (how many work on it now). A server without it refuses
  values above 1.
- `render batch` reads a fifth column, `machines`, and takes `--machines` for
  lines without one.
- `--test --machines <n>` also quotes that many machines; `--test --within
<minutes>` names the fewest machines that finish the range in that time.
- `render list --name-prefix <prefix>`: every job whose name starts with it,
  with a totals line (jobs, GPU time, credits) over all of them, not just the
  page. An older server's page is totalled locally, and says so.

### Fixed

- Behind a proxy (`HTTPS_PROXY`/`HTTP_PROXY`), uploads failed on Node 20 and
  22: the CLI set npm undici's proxy agent but used Node's own `fetch`. It now
  uses undici's `fetch` with that agent. Without a proxy nothing changes.

### Compatibility

- Leaving out `--machines` sends nothing new: jobs run exactly as with 0.44.3.
- The bundled skill sizes jobs at 10 to 15 minutes per machine and uses
  `--machines` instead of splitting one long range into jobs by hand; `render
batch` stays for many shots.

## [0.44.3] - 2026-11-30

### Changed

- The bundled skill says a Cloud session runs on `--gpu auto` (half, 48 GB) by
  default and never moves up, so start with `--gpu full` for scenes over 48 GB
  or `--gpu quarter` for scripts and stills that fit 24 GB. It no longer says
  sessions default to the full GPU.
- The Cloud sessions guide's first example starts the session with
  `--idle-minutes 5`, as its prose advises for agent-driven sessions.

### Compatibility

- Skill text only; no command changes. The CLI bundled inside an installed
  VideoDraft macOS app updates with the desktop app.

## [0.44.2] - 2026-11-30

### Fixed

- `render wait` and `render blender` say a job asks for a regular and a Spot
  GPU at once only when the server does; with a head start set on the server
  they say it asks for Spot after waiting, as before 0.44.0.
- `render list --offset` help and the guide say that a job finishing between
  two pages can move in the list, so a page can repeat or skip one.

### Compatibility

- Reads the server's `spot_after_seconds`; older servers are judged by their
  Spot note. The CLI bundled inside an installed VideoDraft macOS app updates
  with the desktop app.

## [0.44.1] - 2026-11-30

### Changed

- The Cloud render guide sizes jobs to about 10 to 15 minutes of rendering
  (time the scene with `--test` first), because a job that renders for only a
  minute or two is mostly start-up and idle time; it keeps full-length motion
  previews to a few jobs or a Cloud session that is already on, and points to
  `render batch` for submitting many jobs at once.
- The Cloud sessions guide says to start an agent-driven session with
  `--idle-minutes 5`, since a session bills while it waits between commands,
  and to release a session when its project is done.

### Compatibility

- Skill text only; no command changes. The CLI bundled inside an installed
  VideoDraft macOS app updates with the desktop app.

## [0.44.0] - 2026-11-29

### Added

- `render blender --test`: renders the first 3 frames of `--frames` as a normal
  paid job, then prints the first frame's time (it includes the BVH build, or
  Eevee's shader compile), the steady time per frame and an estimate of the
  time and credits for the whole range. Also on `render session blender`.
- `render batch <file|->`: many renders from one file, one `scene, frames,
name, gpu` line each (`--session <name>` for .blend paths in a Cloud
  session). It submits 4 at a time (`--concurrency`), waits for room while 100
  jobs are queued (`--queue-wait`), retries network and server errors (an
  identical submit returns the job already queued, so a retry never pays
  twice), checks that every line has a job, and prints a table. `--wait`
  waits for every job and downloads the clips.
- `render list --since <when>` (an ISO date or time, or 45m, 2h, 3d, 1w) and
  `--offset <n>` to page; the last line names the next page.
- `render session blender --chunk <n>`.
- After a render, `render wait`, `render blender` and `render status` show the
  peak GPU memory, whether the job ran on a Spot or a regular GPU and the
  credits per minute it paid, a warning when Blender reported missing files
  (as soon as the first segment is done), and a note when an auto job moved up
  a size.

### Changed

- `--gpu` defaults to `auto` on `render blender`, `render session blender` and
  `render session start`: half (48 GB), and for render jobs a move to full by
  itself, keeping finished segments, when the scene runs out of memory. A
  session started on auto keeps half. After a job on auto that stayed on half:
  "Ran on half (auto). --gpu full is faster, --gpu quarter cheaper for scenes
  under 24 GB." An explicit `--gpu` is unchanged.
- Jobs and sessions ask for a regular and a Spot GPU at once; the help and the
  guides say so. `--no-spot` is unchanged.
- `--fps` above 240 is refused before anything uploads (the service caps it).

### Compatibility

- `--gpu auto` needs the GPU service release that adds it. An older service
  refuses it; the CLI then submits again without `--gpu`, which means full
  there, and says so.
- Older CLIs that leave `--gpu` out keep getting full: the server only
  defaults agents that call the MCP tools directly to auto.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.43.0] - 2026-11-27

### Added

- `generate video --model magi-2` (alias `magi2`): Sand AI's MAGI-2, 4-30s at
  1080p with native audio, from text (six aspect ratios), `--start-image` with
  an optional `--end-image`, or up to 10 `--ref` images, 5 `--ref-video` and 5
  `--ref-audio` clips. Frames and references cannot be combined. The CLI checks
  these limits before uploading and always sends an idempotency key;
  `--idempotency-key <uuid>` now also works with `--model magi-2` to retry a
  lost submission safely. Quote with `costs magi-2` or `--estimate`. MAGI-2 runs
  on Atlas Cloud only and requires a VideoDraft server with MAGI-2 support.

### Changed

- The bundled skill and model guide list MAGI-2 as the last Tier 1 video model.
- The Cloud sessions guide explains that `--budget` covers a session's whole
  life: a session that reached its budget cannot resume, so snapshot it and
  start a new session from the snapshot with a bigger budget.

### Compatibility

- MAGI-2 needs the VideoDraft backend release that adds it, which deploys
  separately. Until then the server rejects `--model magi-2` before charging
  anything.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.42.0] - 2026-11-25

### Added

- Create a 480p Seedance 2.5 preview with `generate video --draft`, find it
  with `generations --drafts`, and render a supported final resolution with
  `finalize-draft <generation_id>`. Draft and final have separate cost estimates.
  These commands require a VideoDraft server with draft support.
- Use Ideogram 4.6 with up to 4K output, transparent or opaque backgrounds,
  and precise edits with a mask or an explicit region. Image generation,
  storyboard image commands, and cost estimates accept the new controls.

### Changed

- Updated the bundled skill and model guide for Seedance drafts and Ideogram 4.6.
  Auto-sized Ideogram edit estimates can show a range until the source size is known.
- Corrected the cloud-session retention guidance for paused and released sessions.

## [0.41.1] - 2026-11-21

### Changed

- The bundled skill and CLI docs describe one platform price per quality and
  resolution for Seedance 2.0 and 2.5. Get a live quote with `costs` or
  `generate video --estimate`.
- The bundled skill lists 4K output for Seedance 2.5 and clarifies that the
  hosted project pipeline defaults to Seedance 2.0 Mini.

### Tests

- Cover single-rate estimates for Seedance 2.0 Standard, Mini and Fast, and
  Seedance 2.5 at 4K.

## [0.41.0] - 2026-11-16

### Added

- Seedance 2.5 Flash as a separate video model, with aliases, 4-30 second or
  automatic duration, 480p/720p output, first/last frames, and image, video,
  or audio references. The CLI validates Flash limits before submission and
  supports reference-video duration estimates.

### Changed

- Bundled model guidance documents Flash's reference limits, audio-only mode,
  and Atlas-based credit pricing, and updates Genjutsu pricing and Light's
  output-only billing. Model availability and credit quotes follow the
  connected VideoDraft server.

## [0.40.0] - 2026-11-16

### Changed

- Spot GPUs now cost Google's own Spot price in the region they land in,
  never more than the regular rate and often 10 to 40% less; the cheapest
  regions are asked first. `render prices` shows each size's Spot range, and
  `render status` a Spot machine's own rate.
- `render prices` shows the Cloud session rate of each size (a session's
  bigger disk adds about a cent an hour).
- Half and quarter GPUs can now get a regular GPU in 8 more zones.

## [0.39.0] - 2026-11-16

### Added

- `render session start --gpu half|quarter`: a Cloud session on half the
  GPU (48 GB) or a quarter (24 GB), at a lower rate. `render session status`
  and `list` show each session's size.
- `render prices` shows each size's Spot rate.

### Changed

- Half and quarter GPU jobs and sessions keep their full speed on long
  renders, and fall back to Spot GPUs like the full size when regular ones
  run out.

## [0.38.1] - 2026-11-16

### Changed

- `render session status` says when a session's machine is on Spot, shows
  short GPU time in seconds, and a GPU search prints one line instead of
  one per zone.
- `render session blender` names the job (with `--name`) when it submits.
- The Cloud sessions guide is clearer about cost: start-up is billed before
  a session is ready, each render job has about a minute and a half of idle
  time before its machine switches off, and files a snapshot also holds stay
  counted until the snapshot is deleted.

## [0.38.0] - 2026-11-16

### Added

- Cloud sessions for every account: `videodraft render session` starts a
  cloud GPU machine to work on, one per project. Push files once (unchanged
  files are not uploaded again), run shell commands and Blender scripts on
  it, pull results back, and render from it without another upload. It
  pauses itself when idle, resumes on a new machine with its files, and
  keeps named snapshots for 30 days. The machine reaches the web for
  downloads and `pip install --user`, and what commands install in its home
  folder stays with the session. `videodraft skills show sessions` has the
  guide.
- `render session delete` frees a paused or released session's stored
  files, and `render session list` shows the storage used and the cap.

### Changed

- `render session pull <folder>` puts that folder's files straight into
  `--out`, accepts a trailing `/`, and leaves the session's home folder out
  unless you name it.
- Session commands ride out a dropped connection, status lines name the
  zone once, and `render session blender` prints the job id when it
  submits. A failed `render session run` exits 1, with the command's own
  exit code in the output.
- Agents are no longer told to run `render stop` when their task is done:
  it switches off every machine on the account, other agents' sessions and
  jobs included. Sessions now save before it switches them off.

## [0.37.0] - 2026-11-15

### Added

- Cloud sessions, in early access for accounts that have them:
  `videodraft render session ...` starts a cloud GPU machine to work on.
  Push files once (unchanged files are not uploaded again), run shell
  commands and Blender scripts on it, pull results back, render from it
  without another upload, and keep named snapshots for 30 days. A session
  pauses itself when idle and resumes on a new machine with its files.
  The commands stay out of `--help` until sessions open to every account.

## [0.36.0] - 2026-11-14

### Added

- Seedream 5.5 (`--model seedream-v5.5`): `generate image` takes
  `--background auto|opaque|transparent`, `--format png|jpeg` and
  `--watermark`, plus `--resolution 1.5K` and up to 6 outputs with `--num`.
  `--image-width` and `--image-height` set an exact size; they need
  VideoDraft credits or a Fal key, as `--watermark` does. `--seed` needs a
  selected Pika personal key.
- `shots` takes the same `--background`, `--format`, `--image-width`,
  `--image-height` and `--watermark` options, and its `--estimate` quotes a
  grid's decoded shots with their grid reference.
- `costs` takes `--image-width` and `--image-height`.
- Spot GPUs as a fallback: when Google has no regular GPU for a few
  minutes, a full-GPU job also asks for a Spot GPU at a higher rate, and
  the first GPU found takes it. Google can reclaim a Spot machine at any
  time; the job then continues from its finished segments. `render wait`
  says when a job starts asking for Spot and when Google reclaims its
  machine, `render status` has a `spot` line, `render machine` marks Spot
  machines, and `render prices` shows the Spot rate.
- `render blender --no-spot` keeps a job on regular GPUs.

## [0.35.0] - 2026-11-14

### Added

- `render blender --name <label>` names a job; without it, a job is named
  after its scene file and frames (`main_v8 845-1350`). `render status`,
  `wait`, `cancel` and `resume` take a name as well as a job id, and
  `render list --name` finds jobs by name, so scripts no longer need their
  own list of job ids.
- `render status` and the end of `render wait` say where a job's billed
  time went (start-up, rendering, and the idle minute before its machine
  switches off) and how long it waited for a GPU, which is never billed.
  A finished job whose machine is still on shows what its cost will be.
- `render cancel` says what the cancelled job cost.

### Changed

- Waiting for a GPU now reads as free everywhere. `render wait` shows
  "waiting for a free GPU (not billed)" and, after 5 minutes, says that
  long waits are normal at busy times and the job keeps its place.
- `render machine` shows what each machine is doing (waiting for a GPU,
  starting up, rendering, idle, switching off) and counts only machines
  Google has handed over in "billing now". It replaces "burning", which
  counted machines still waiting for a GPU, and shows spend for the last
  24 hours next to the all-time total.
- `render list` shows each job's name, GPU size and cost, and what your
  machines are doing.

## [0.34.0] - 2026-11-13

### Added

- `render blender --gpu <size>` picks the GPU size from those `render
prices` lists with their rates; `full` (96 GB, the default) is fastest,
  and smaller sizes cost less per frame when they are offered. The skill
  explains how to choose.
- Every job gets its own machine, so several renders run in parallel.
  `render machine` lists the machines and what they cost per minute.
- `render status` and the waiting spinner show a job's cost so far and,
  while it renders, an estimate for the whole job, including the minute
  its machine waits before it switches off. A settled cost no longer says
  "so far".

### Changed

- A machine switches itself off 1 minute after its last job (was 2), so a
  short render costs less.

## [0.33.3] - 2026-11-13

### Changed

- Cloud render has no daily GPU-time, open-job or frames-per-job limits,
  and any signed-in account with credits can use it; credits are the only
  limit. The skill no longer mentions a daily limit or a paid plan, and
  `render machine` shows GPU time used in the last 24 hours.

## [0.33.2] - 2026-11-13

### Fixed

- `render blender` and `render wait` only report a pause as running out of
  credits (exit code 4) when that is the reason. A pause for the daily
  Cloud render limit or a stopped machine exits 1 with the reason and the
  `render resume` command.
- Cloud render examples no longer pass `--fps`, which overrides the scene's
  own frame rate.

## [0.33.1] - 2026-11-12

### Fixed

- Cloud render docs: `--fps` defaults to the scene's own frame rate, not 30.
  Pass it only to change the output frame rate.
- `render blender` says "1 segment" instead of "1 segments".

## [0.33.0] - 2026-11-12

### Added

- `render blender <scene.blend> --frames <first>-<last>` renders a Blender
  scene on your cloud GPU (Cloud render) and downloads the MP4 to
  `media/renders/<job_id>.mp4`, or wherever `--out` says. It hashes the file
  and uploads each scene only once, in resumable 64 MiB chunks that carry on
  after a dropped connection, then submits, polls every 10 seconds with no
  time limit and prints each status change and the segments done. `--fps`,
  `--chunk`, `--procs` (1-4) and `--blender 5.2|4.5` set the render, and
  `--no-wait` returns the job id.
- `render wait`, `status`, `list`, `cancel`, `resume`, `machine`, `stop` and
  `prices` manage jobs and the machine. The machine bills per second while it
  is on, at the rate `render prices` shows, and switches itself off 2 minutes
  after its last job; `render stop` switches it off at once.
- A submit refused for credits, or a render that pauses because credits ran
  out, exits with code 4. `render resume` continues a paused or failed job
  from its unfinished segments.
- Agent skill: a Cloud render section and `references/cloud-render.md`
  (`skills show render`) on when to use it, packing scenes, cost, and running
  `render stop` when the task is done.

### Compatibility

- Cloud render needs a paid plan or a past credit purchase, and the VideoDraft
  backend release with the `cloud_render_*` MCP tools, which deploys
  separately. Servers without it reject `render` commands before charging
  anything.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.32.1] - 2026-11-11

### Changed

- Agent skill: cuts are assembled on the editor timeline instead of being
  stitched with ffmpeg or Python scripts, so users can adjust them by hand.
- Agent skill: on a personal ElevenLabs key, agents run a few ElevenLabs jobs
  at a time, rerun a "too many concurrent requests" failure once after the
  others finish, and report other ElevenLabs errors as given.

## [0.32.0] - 2026-11-07

### Added

- `generate image --model gpt-image-2.6-flare --gif` (or Sunburst) returns a
  looping animated GIF. `--frames` sets 2-16 frames (default 8) and
  `--frame-ms` the milliseconds per frame (20-2000, default 120); either one
  implies `--gif`. Frame size follows `--ar`, and `--resolution` does not
  apply. `--ref` images guide the animation. Downloads keep the `.gif`
  extension, and `--estimate` quotes the GIF price (2-8 frames cost the
  same). Not available on a personal Pika key.
- `generate video --model kling-4.0-flash` (aliases `kling4-flash`,
  `kling-4-flash`, `kling-v4-flash`) runs Kling 4.0 Flash, the faster and
  cheaper 720p tier of Kling 4.0. It takes the same inputs as Kling 4.0: text
  to video; image to video from `--start-image`; or reference to video with
  an optional `--start-image`, up to 10 images, 5 `--ref-video` clips of
  3-20 s and 7 `--element` entries (3 video-backed, 3-8 s each), cited as
  @Image1, @Video1 and @Element1. 3-20 s at 720p, audio always on.
- `edit video --model kling-4.0-flash-video-edit` edits a whole 3-20 s source
  at 720p with up to 10 `--ref` images and 7 image-only `--element` entries.
  The output matches the source unless `--duration` (3-20) sets a new length.
  `generate video --model kling-4.0-flash-video-edit` with one `--ref-video`
  source routes there too.
- `--estimate` and `costs` bill Flash reference and element videos by length
  (`--ref-video-seconds`, up to 20 s); without it the quote assumes 3 s per
  clip and says so. For `kling-4.0-flash-video-edit`, `--ref-video-seconds`
  is the source length.

### Changed

- Reject Kling 4.0 Flash `--segment` shots, `--end-image`, element voices,
  resolutions other than 720p, durations outside 3-20 s, quality tiers, auto
  duration and `--no-audio` before calling MCP.
- Kling 4.0 Flash and Kling 4.0 Flash Video Edit are Tier 2: agents use them
  only when the user names them. Kling 4.0 stays the preferred Kling, and no
  request without `--model` picks Flash.
- The bundled skill and model guide cover both Flash models. Prices still
  come only from `videodraft costs` and `--estimate`.

### Compatibility

- Kling 4.0 Flash, its video edit and GPT Image 2.6 GIF output need the
  VideoDraft backend release of November 7, 2026, which is live. Backends
  without it reject both Flash models and `--gif`, `--frames` and
  `--frame-ms` before charging; other commands are unchanged.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.31.1] - 2026-11-06

### Changed

- Gemini Omni 1.2 Flash replaces 1.1 as the preferred Tier 1 model for
  generation and source editing. Generation and source edits support 3-15
  seconds; first-and-last-frame generation and extensions remain 3-10 seconds.
- Old Omni model IDs upgrade on new requests. CLI validation, cost estimates,
  help, recipes and the bundled agent skill now use the 1.2 capabilities.
- Creative reference generation accepts up to ten total images and three
  videos of up to 15 seconds each. Source edits/extensions accept up to two
  images on Google, including a supplied start image, and no extra video refs.
- Google supports reproducibility seeds. Fal BYOK supports generation,
  basic source edits and uploaded-source extension, with no seed, separate
  edit/extend references or Google interaction IDs. The model is unavailable
  with unsupported personal providers.

### Fixed

- Keep Omni as the default for 11-15-second estimates, preserve old explicit
  model aliases, count all source-edit images before uploading, and describe
  chunked edits using the new 15-second source limit.
- Correct source-edit and continuation examples so they do not pass creative
  video references to operations that cannot accept them.

### Compatibility

- Omni 1.2 requires the matching VideoDraft backend deployment, which is
  released separately. Publishing the CLI does not deploy the web app or MCP.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; this npm release does not replace that binary.

## [0.31.0] - 2026-11-05

### Changed

- `generate sound-effect` runs on ElevenLabs Sound Effects v3, and `--duration`
  now goes up to 30 s (was 22 s) at the same price per second.
- GPT Image 2.6 Flare (`gpt-image-2.6-flare`) and Sunburst
  (`gpt-image-2.6-sunburst`) replace GPT Image 2.5 in help, the bundled skill
  and the model guide, with the same controls: up to 16 `--ref` images, 10
  aspect ratios, `--resolution 1K|2K|4K`, `--num 1-4` and
  `--quality auto|low|medium|high|xhigh|max` (auto is priced at max). Flare
  takes the Flare recommendation for readable text and precise composition;
  Sunburst is the option when extra precision or detail matters. On 2.6, low
  and medium cost only a little less than high.

### Compatibility

- Commands, scripts and older skills that still pass a GPT Image 2.5 id or
  name keep working: the server runs and quotes them on the matching 2.6
  model. GPT Image 2.6 needs the matching VideoDraft backend release, which
  deploys separately.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.30.0] - 2026-10-24

### Added

- `edit motion --model genjutsu` and `--model genjutsu-light` use native
  Higgsfield motion transfer with a source video, ordered character references,
  and resolution controls. Explicit idempotency keys preserve uploaded inputs
  across retries. `generate video` also dispatches both models.
- `remove-background image` and `remove-background video` return transparent
  PNG or WebM results, with verified quotes, spending caps, retry keys, downloads,
  and video subject/edge-refinement controls.
- `generate video --model kling-4.0` (aliases `kling4`, `kling-4`, `kling-v4`)
  runs Kling 4.0 in three modes, like Kling O3: text to video; image to
  video from `--start-image` with an optional `--end-image`; or reference
  to video when you add `--ref`, `--ref-video` or `--element`, with an
  optional `--start-image`, up to 10 images, 5 `--ref-video` clips and 7
  `--element` entries (3 with a voice, 3 video-backed), cited as @Image1,
  @Video1 and @Element1. 3-30 s at 720p or 1080p, audio always on, and
  `--segment` shots of up to 30 s in total.
- `edit video --model kling-4.0-video-edit` edits a whole 3-30 s source
  with up to 10 `--ref` images and 7 image-only `--element` entries at
  720p or 1080p. The output matches the source unless `--duration` (3-30)
  sets a new length. `generate video --model kling-4.0-video-edit` with one
  `--ref-video` source routes there too.
- `--estimate` and `costs` bill Kling 4.0 reference and element videos by
  length (pass `--ref-video-seconds`); without it the quote assumes 3 s per
  clip and says so. For `kling-4.0-video-edit`, `--ref-video-seconds` is the
  source length.

### Changed

- Reject Kling 4.0 quality tiers, auto duration, `--no-audio`, an
  `--end-image` without `--start-image` or beside references, `--ar` in
  image-to-video, and inputs past its limits before calling MCP.
- `costs` takes `--source-url` and `--no-refine-edges` for exact background
  removal quotes, and `models video --category background_removal` lists the
  background removal models.
- Kling 4.0 is a Tier 1 video model: agents pick it as the preferred Kling,
  after Gemini Omni 1.1 Flash and Seedance and ahead of Kling 3.0 and O3,
  which keep 4K. Kling 4.0 Video Edit stays Tier 2 and is offered for whole
  10-30 s sources.
- The bundled skill covers Kling 4.0, Kling 4.0 Video Edit, GenJutsu and
  background removal, and the native-editor guide adds a background-removal
  handoff. Prices still come only from `videodraft costs` and `--estimate`.

### Compatibility

- Kling 4.0, Kling 4.0 Video Edit, GenJutsu and background removal require
  the matching VideoDraft backend release, which deploys separately. Until it
  is live, the server rejects these models and commands; other commands are
  unchanged.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.29.0] - 2026-10-20

### Added

- `generate video --model flux-3-max --reasoning-level high|low` controls
  FLUX 3 Max prompt reasoning. High is the default; low is faster.

### Changed

- CLI help and the bundled agent skill recommend FLUX 3 Max as a Tier 1
  model above MiniMax H3 Max. Gemini Omni 1.1 Flash remains the default.
  Max supports 5-20 whole seconds at 720p or 1080p, optional audio, a seed,
  first/last frames, and up to 10 timed keyframes.
- Reject unsupported Max quality tiers, automatic duration, invalid reasoning
  levels, and durations outside its whole-second range before calling MCP.
  Explicit requests for original FLUX 3 remain supported for compatibility.
- Sync the public repository with the current branding assets and generated
  skill index.
- Keep Max pricing guidance live through `videodraft costs` and `--estimate`,
  so installed documentation does not retain expired promotional prices.

### Compatibility

- FLUX 3 Max generation and reasoning require the matching VideoDraft backend
  release, which deploys separately. Model discovery and estimates continue
  to read the live server catalog.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.28.2] - 2026-10-12

### Changed

- Agent skill: editing work goes to the app the user picked, or to the app an
  existing project already lives in (After Effects, Blender, DaVinci Resolve,
  Premiere Pro, Final Cut Pro, CapCut, Unity, Remotion or HyperFrames),
  before the native VideoDraft editor. A request in the current chat wins
  over a `<creative_routes>` block from VideoDraft ADE, and that block wins
  over the skill's defaults. The agent keeps the project editable and does
  not silently switch apps after an error.
- Agent skill: when VideoDraft ADE exposes `creative_apps` or `creative_mcp`,
  the agent reads the chosen app's bundled guide first and uses only the
  tools that are actually present. These are VideoDraft ADE tools, not
  `videodraft` CLI commands.
- Agent skill: with no app chosen, the native editor stays the default when
  it is available. Hosted production and export (`videodraft produce`,
  `videodraft export`) stay an explicit choice, or a fallback when the native
  editor is unavailable and no other app is selected. Steps that import
  storyboard shots, avatar clips or the pieces of a long source edit now go
  to the selected app.
- Agent skill: the generation model, payer and spending limits don't change
  with the editing app.

### Compatibility

- Text only; no command changes. `creative_apps`, `creative_mcp` and
  `<creative_routes>` arrive with a VideoDraft desktop release that has not
  shipped yet; until then, agents keep using the native editor or hosted
  tools as before.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.28.1] - 2026-10-11

### Changed

- Agent skill: generation billing and personal provider keys are managed in
  Settings → API Keys on the web, or in Settings → Media providers in
  VideoDraft ADE.
- Agent skill, editor reference: a Final Cut Pro handoff uses
  `delivery_manage` with `mode: "fcpxml"` and `fcpxmlTarget: "fcp"`, because
  the default target writes the Resolve flavor. New DaVinci Resolve handoffs
  use `mode: "xml"`; `fcpxmlTarget: "resolve"` stays for older Resolve
  workflows.

### Compatibility

- Text only; no command changes. Settings → Media providers arrives with a
  VideoDraft desktop release that has not shipped yet; until then, keys are
  managed on the web. `fcpxmlTarget` already works in current editor builds.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.28.0] - 2026-10-07

### Added

- Nano Banana 2.1 (`nano-banana-2.1`) is the new default image model and
  Tier 1. `generate image --thinking-level minimal|medium|high` sets how much
  it plans before drawing: `minimal` is the default, and `medium` or `high`
  help with complex layouts, infographics and dense text but are slower. There
  is no extra charge for thinking. `--google-search-grounding` works with it,
  `--temperature` does not, and `--video-ref` accepts it as well as Nano
  Banana 2.
- ElevenLabs voice search. `videodraft models voices` takes `--search`,
  `--language`, `--accent`, `--gender male|female`,
  `--source account|library` and `--page-size 1-100`, and prints the
  `--page-token` that fetches the next page with the same filters. With your
  own ElevenLabs key it lists that account's voices by default; `--source
library` explores the public library on that key.

### Changed

- `generate image --estimate` quotes `nano-banana-2.1` when no `--model` is
  given, and `shots --estimate` does the same for a project with no default
  image model. Generating without `--model` still lets the server choose.
- The bundled skill recommends Nano Banana 2.1 for general images, shot grids
  and avatar portraits, keeps Nano Banana 2 for when temperature control is
  wanted, and teaches voice search.

### Compatibility

- Needs the matching VideoDraft backend release, which deploys separately.
  Older servers don't know `nano-banana-2.1`, `thinking_level` or the voice
  search filters.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.27.1] - 2026-10-03

### Changed

- The bundled skill, README and `--help` text no longer list credit prices,
  which now change with provider routing and sales. They describe how each
  job is billed and point to `videodraft costs` or `--estimate`, which read
  current prices from the server, so an older CLI never quotes a stale price.

### Compatibility

- No backend change is needed: `videodraft costs` and `--estimate` already
  read prices from the server.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.27.0] - 2026-10-03

### Added

- FLUX 3 image (`flux-3-image`) in `generate image`, Tier 2: generation and
  edits with up to 10 `--ref` images, `--num 1-4`,
  `--resolution 1K|2K|4K`, `--prompt-expansion true|false` and 14 aspect
  ratios plus `auto`. Priced by output size, 5 to 82 credits per image.
- Ideogram 4.5 (`ideogram-v4.5`) in `generate image`, replacing the visible
  Ideogram 4.0 entry: `--quality low|medium|high` (`very_low` for regular
  edits), `--num 1-8`, `--seed`, `--source-image` with up to four `--ref`
  references (three with `--mask`), `--edit-precision regular|high`,
  `--prompt-expansion true|false`, and `--image-width`/`--image-height`.
  Precise and masked edits need Auto size.
- Provider key notes. `videodraft models` says when your selected Pika, Atlas
  or Higgsfield key shortens the list, and `generate` keeps the server's
  `key_note` (for example, a key that runs GPT Image at High instead of Auto)
  in its output, including `--json`.

### Changed

- The `videodraft models` table shows each model's tier and lists the
  recommended (Tier 1) models first. `--json` output is unchanged.
- Seedance no longer has a real-people option. A video that can't be made at
  the listed rate, usually one showing a real person, costs a higher rate, and
  the difference is charged before it starts. `--allow-real-people` and
  `--no-allow-real-people` are still accepted and ignored.
- Seedance 2.0 runs at Standard quality when `--quality` is omitted (it was
  Mini), and Kling O3 generates audio unless you pass `--no-audio`, like the
  other models with an audio option. Both cost more than the old defaults;
  pass `--quality mini` or `--no-audio` for the cheaper run.
- `generate 3d --model meshy-7` runs Meshy 7.1, and `--model meshy-7.1` is
  accepted as the same model. `models 3d` shows each model's name. Meshy's
  `geometry_resolution` option (`standard`, `2k`, `4k`) replaces the
  deprecated `ultra_mode`: text and image keep the 2k default at 140 credits,
  4k costs 160, and multi-image adds 2k (140 credits) and untextured output
  (80). Meshy's `lowpoly` model type is gone because Meshy retires it on
  October 30, 2026; use `smart-topology`.

### Removed

- The nightly schema-drift CI job and its tool-name snapshot. It needed a
  stored production key; the tools the CLI calls are now checked against the
  server's tool list before each release instead.

### Compatibility

- FLUX 3 image, Ideogram 4.5, provider key notes, the new Seedance pricing and
  Meshy 7.1 need the matching VideoDraft backend release, which ships
  separately.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.26.0] - 2026-09-30

### Added

- ElevenLabs voiceover modes. ElevenLabs voices run on Eleven v4, and
  `generate voiceover --mode standard|turbo` picks the variant: Standard (the
  default, best quality, 10 credits per 1000 characters) or Turbo (Eleven v4
  Turbo, faster, 5 credits per 1000 characters). `produce --voice-mode
standard|turbo` does the same for production narration, and `costs voiceover
--chars <n> --mode turbo` quotes the Turbo rate (model id `voiceover-turbo`).
  Google, OpenAI and cloned `custom-*` voices ignore the mode, and
  `costs voiceover-cloned --mode turbo` is refused. Each flag is sent only when
  given, so the server default applies otherwise.
- AI Studio controls on `generate image`: `--temperature 0..2` and
  `--google-search-grounding true|false` for Nano Banana Pro and 2;
  `--horizontal-angle`, `--vertical-angle` and `--zoom` for Qwen multi-angle,
  whose text prompt is now optional; `--recraft-color` (up to five) and
  `--recraft-background` for Recraft.
- `generate video`: `--cfg-scale 0..1` for Kling 3.0 and 2.5 Pro.
  `--auto-duration` now also covers Seedance 2 and 2.5, FLUX 3 text and
  first-frame generation, and Gemini Omni; it reserves the model's maximum and
  returns unused credits. `--safety-checker` also covers Happy Horse.
- `edit video`: `--element` for Kling O3 Video Ref/Edit (image-only elements, at
  most four together with `--ref`), plus `--seed` and `--safety-checker` for
  Happy Horse Video Edit.
- `upscale image` waits for a queued result and downloads it with `--download`;
  `--no-wait` returns the job ID to poll with `status` or `wait`.

### Changed

- Agent skill: generation billing follows VideoDraft Settings, API keys.
  VideoDraft routing may run an equivalent provider without changing the quoted
  credit price, and a selected personal key is exclusive, so agents never switch
  payer or model after a provider error. Pika's GPT Image 2.5 needs an explicit
  quality, and Nano Banana 2 Lite is 1K only.
- Agent skill: ElevenLabs voiceover runs on Eleven v4 in Standard or Turbo mode.
  v4 has no style or speed settings and no SSML, and dialogue stays on
  Eleven v3.
- Agent skill: covers the new AI Studio controls and queued Topaz image results.

### Compatibility

- Voiceover modes need the VideoDraft backend deployment with Eleven v4. Until
  it is live, the server ignores `mode` and `voice_mode` and runs its standard
  voiceover, and `costs ... --mode turbo` reports `voiceover-turbo` as
  unsupported. The other additions work against the current backend.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.25.2] - 2026-09-28

### Changed

- Agent skill: the native editor reference now teaches the editor's eight
  workflow tools (`project_manage`, `edit_snapshot`, `edit_apply`, `edit_undo`,
  `library_manage`, `inspect`, `speech_apply`, `delivery_manage`). Every edit a
  request needs goes into one recipe that applies as a single undo step, and
  opening a project already returns the timeline, so editing starts at once.
  `context` and `requestId` are optional: send `context` to be refused if the
  project changed, and a `requestId` when a retry must not edit twice. Editor ids
  are short handles to pass back unchanged, and a refused call is marked
  `rejected` with nothing changed.
- Agent skill, editor reference: covers the editor abilities that arrive with
  the next VideoDraft desktop release. `edit_snapshot` reports what the user
  selected in the project window and the playhead, so "this clip" and "here"
  resolve without asking. `library_manage` imports SRT and WebVTT caption
  files as captions, and `delivery_manage` exports captions as `srt` or `vtt`.
  The `edit_apply` action `replace` swaps a clip's media while keeping its
  timing and links. A finished video export gets a background check, and
  `delivery_manage` `jobs` lists each job's finding count and first three
  findings, or every finding for one `jobId`.
- Agent skill, editor reference: after a project closes, editor calls answer
  `no_project` with how to recover, and the reference says so, including for
  terminal-bridge calls made without `--project`.

### Compatibility

- Works with earlier VideoDraft Editor builds too: agents follow whichever tool
  catalog the editor offers, and earlier editors simply lack the new abilities.
- Text only; no command changes. The CLI bundled inside an installed VideoDraft
  macOS app updates with the desktop app; publishing this npm package does not
  replace that binary.

## [0.25.1] - 2026-09-20

### Fixed

- `generate music` without `--model` no longer names a model. The server
  default applies, so a backend that knows Lyria 3.5 runs it (10 credits) and an
  older one keeps running Lyria 3 Clip instead of rejecting an unknown id.
  0.25.0 always sent Lyria 3 Clip here. `--estimate` reads the catalog and
  quotes whichever model the server will run. Explicit model choices are
  unchanged, and a composition plan without a model still selects ElevenLabs
  Music v2.5.
- Agent skill: when the server reports `lyria-3.5` as an unknown model, agents
  rerun without `--model`, or use `lyria-3-pro-preview` for a longer track,
  instead of failing the music request. 0.25.0 told agents to always pass
  `--model lyria-3.5`, which a backend without Lyria 3.5 rejects.

### Compatibility

- Works against both the current VideoDraft backend and the one that adds
  Lyria 3.5; nothing here waits for a deployment. The 0.25.0 notes about the
  `stock` commands and the Seedance real-people default still apply.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.25.0] - 2026-09-20

### Added

- Free stock footage and photos: `stock search "<query>"` and `stock import <ref>`
  pull watermark-free media from Pexels and Pixabay for zero credits. Import
  copies the file onto the VideoDraft CDN, so the URL works with shots,
  timelines, references and the native editor. Results carry the creator and
  provider page for attribution. Video comes from both libraries; photos come
  from Pexels, because Pixabay's full-size image host refuses server-side
  downloads. `--quality` selects a video rendition, stills import at full size.
- Lyria 3.5 music generation via `generate music --model lyria-3.5`: vocals or
  instrumental tracks up to about three minutes, 10 VideoDraft credits per track,
  or zero credits on the user's Fal key. Use 3.5 for music at any length; Lyria 3
  Clip (fixed 30 seconds) and legacy Pro remain available when requested.
- `--no-allow-real-people` on `generate video`, `costs` and `produce`: pins a
  Seedance 2.x job to the lower Byteplus-only rate.

### Changed

- Seedance 2.0 / 2.5 allow real people by default, the same as AI Studio:
  Byteplus first, a submit-time Fal fallback, and Fal's higher tier-specific
  rate. `--allow-real-people` still works and is what retries failed scene
  videos after `SEEDANCE_REAL_PERSON_OPT_IN_REQUIRED`.
- `generate video --estimate` with `--no-audio` and no `--model` now quotes
  `gemini-omni-1.1-flash` instead of Veo 3.1, matching the server's routing.
  Omni always generates an audio track; the result carries an `audio_note`.
- Agent skill: models are picked by tier. A model the user names always wins;
  otherwise agents choose a Tier 1 model, and every other model only when no
  Tier 1 model supports the request. Catalog entries carry `tier`.
- Agent skill: a character's dialogue is written into the video prompt of a
  model that speaks it natively. Lip-sync tools are for a portrait presenter or
  for re-syncing footage that already exists. Off-screen voiceover is unchanged.
- Agent skill: `lyria-3.5` is the music default at every length, and Seedance 2
  moves from Mini to Standard when the user asks for high quality.
- Agent skill: downloading from YouTube, Instagram, TikTok and other sites uses
  `yt-dlp` on the user's machine, with a pinned MP4 format the editor accepts.
- Updated music model help, catalog guidance and the bundled skill for Lyria's
  prompt-guided duration, vocals and provider-specific reference-image limits.

### Compatibility

- The `stock` commands, the real-people default, the `tier` catalog field and
  the Omni routing for silent requests require the matching VideoDraft
  MCP/backend deployment. The CLI release alone does not deploy them. Until
  then the server still treats an omitted `allow_real_people` as false, and
  `--no-allow-real-people` behaves exactly as omitting the flag did before.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.24.0] - 2026-09-19

### Added

- `videodraft avatar h3-lipsync <portrait> --audio <file>` runs MiniMax H3 Max
  Lip Sync: the portrait lip-syncs to existing speech or music and the video
  keeps that soundtrack. Supports `--resolution 480P|768P|1080P|2K` (default
  768P, 5 / 8 / 16 / 32 credits per second), `--seed`, `--no-transcription`
  (sync without transcribing the audio), `--safety-checker`,
  `--audio-duration` (estimate hint), `--estimate`, `--download`, and
  `--no-wait`. Audio (MP3, WAV, M4A, or AAC) must be at least 5 seconds; only
  the first 14.8 seconds are used. Maps to the new
  `generate_minimax_h3_lipsync_video` MCP tool.
- Agent skill: the avatar/lip-sync routing now covers the MiniMax H3 Max Lip
  Sync lane.

### Compatibility

- `generate_minimax_h3_lipsync_video` requires the matching VideoDraft
  MCP/backend deployment (with its credit-reservation migration applied). The
  CLI release alone does not deploy it.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.23.1] - 2026-09-17

### Changed

- Agent skill: the AI Studio sessions guidance now covers hosts on stateless
  MCP (protocol 2026-07-28). When `name_current_ai_studio_session` returns
  `pass_session_id: true`, pass its `session_id` to every later standalone
  generation in that conversation. The CLI itself still uses the 2025-era
  handshake, so its commands behave exactly as in 0.23.0.

### Compatibility

- `pass_session_id` is returned only by the matching VideoDraft MCP/backend
  deployment, and only to stateless (2026-07-28) MCP hosts. The CLI release
  alone does not deploy it. Every earlier CLI version keeps working against
  that deployment.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.23.0] - 2026-09-16

### Added

- ElevenLabs Music v2.5 in `generate music`: `--model elevenlabs-music-v2.5`
  (the new default ElevenLabs model; `elevenlabs-music` is an alias for it).
  Composition plans via `--plan <file|json>` or repeatable
  `--section "<seconds>|<styles>|<text>"`, style reference audio via
  `--ref-audio` with `--ref-start`, `--ref-end` and `--ref-strength`, plus
  `--seed`, `--format`, `--idempotency-key` and `--estimate`. Local reference
  files, including relative paths inside a plan file, are uploaded first.
- `--model elevenlabs-music-v1` keeps the previous ElevenLabs model available
  when asked for by name.

### Changed

- ElevenLabs Music `--length` now accepts 3-300 seconds (was 10-120), and
  ElevenLabs calls retry transient responses with one idempotency key.
- `generate music` rejects unknown models and the new ElevenLabs-only flags
  on Lyria. `--length` and `--instrumental` are still ignored by Lyria, now
  with a warning.
- `--plan` and `--section` use `elevenlabs-music-v2.5` when `--model` is
  omitted, and empty `--section` parts default to 20 seconds and an
  instrumental part.

### Compatibility

- ElevenLabs Music v2.5, composition plans and the new length range require
  the matching VideoDraft MCP/backend deployment. The CLI release alone does
  not deploy it.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.22.0] - 2026-09-09

### Added

- `shots --resolution` and `shots --quality` for normal and grid image
  generation. `costs --ar` selects the image aspect ratio for credit quotes.
- GPT Image 2.5 Flare and Sunburst guidance in the bundled skill, including
  `xhigh` and `max` quality, up to 16 references, and 1-4 output images.

### Changed

- Image estimates forward aspect ratio, resolution and quality. Shot estimates
  use the project's image model and aspect ratio when overrides are omitted.
- Flare replaces the previous GPT Image 2 recommendation. Other preferred
  models and explicit GPT Image 2 selections remain supported.
- GPT Image 2.5 uses the existing basic image controls. The skill documents
  direct OpenAI generation, Fal BYOK routing, and Auto pricing at the Max tier.

### Compatibility

- GPT Image 2.5 generation and its tier-aware pricing require the corresponding
  VideoDraft MCP/backend deployment. The CLI release alone does not deploy it.
- The CLI bundled inside an installed VideoDraft macOS app updates with the
  desktop app; publishing this npm package does not replace that binary.

## [0.21.0] - 2026-09-09

### Added

- Standalone 3D generation with Meshy 7 and Tripo H3.1 through Fal:
  `generate 3d`, `models 3d`, `rig 3d`, and `assets 3d list/get`.
  Text, image and multi-image inputs support provider options through
  `--options` and repeatable `--option`; `--estimate` quotes without uploads.
- Complete 3D package downloads through generation, rigging, asset lookup,
  `status` and `wait`, including models, textures, materials, previews and
  a manifest with dependency warnings. Local GLB uploads use the 3D lane.
- Safe 3D submission retries through `--request-id`, a private local request
  journal and reuse of previously uploaded references. History includes job
  IDs for unfinished requests.
- Topaz Precision, Generative and Creative modes for image/video upscaling,
  with mode-specific model and quality controls. `interpolate` adds frame-rate
  conversion and slow motion with Apollo, Chronos and Aion.

### Changed

- Updated agent skills, examples and model guidance for 3D packages, Topaz
  enhancement/interpolation and asset-first workflows. Supplied ElevenLabs
  voice IDs can be used directly without treating catalog lookup as an allowlist.
- Plugin descriptions include 3D assets, and all plugin manifest versions
  match the npm package version.

### Fixed

- MiniMax H3 Max estimates with reference images are marked as a lower bound
  because the server measures their pixel area for the final charge.
- Topaz only forwards explicitly supplied face-enhancement options, avoiding
  incompatible hidden controls when another mode is selected.

### Compatibility

- The new 3D tools and Topaz modes require the corresponding VideoDraft MCP
  backend update. Publishing or installing the CLI alone does not deploy it.
- The npm release does not replace the CLI bundled inside an installed
  VideoDraft macOS app; that binary updates with the desktop app.

## [0.20.0] - 2026-09-01

### Added

- `--ref-audio-seconds <seconds>` for exact `--estimate` quotes. MiniMax H3
  Max bills reference audio as pooled tokens, so an audio-bearing estimate
  that cannot see the combined duration quotes short.
- MiniMax H3 Max now accepts `--ref`, `--ref-video` and `--ref-audio` for its
  new reference-to-video mode: up to 9 images, 3 videos and 3 audio clips, 12
  files total, each video/audio clip 2-15s and 15s combined per modality.
  Reference audio cannot be the only reference, and `--ar adaptive` is
  reference-mode only. Frame mode and reference mode are separate provider
  endpoints, so `--start-image`/`--end-image` alongside references is refused
  up front rather than by the API.

### Changed

- The bundled `videodraft` skill documents H3 Max reference mode and its
  pooled-token pricing: the first 4,096 reference tokens are free and each
  additional 1,000 costs 2 credits, where an image is `(width x height) / 1024`
  tokens, a reference video is 2,886 tokens per second at 480p or 7,459 at
  768p, and reference audio is about 2,121 per second. The server measures
  each reference image, so a quote assuming 1024x1024 is a floor.
- An `--estimate` for H3 Max with reference media but no `--ref-video-seconds`
  / `--ref-audio-seconds` now returns `lower_bound: true` and names the flag
  needed for an exact quote, instead of silently omitting the surcharge.
- `--safety-checker` is documented as off by default. VideoDraft does not
  surface a provider safety checker on any model, so it is only sent when a
  caller explicitly opts in.

## [0.19.4] - 2026-08-30

### Changed

- Corrected the bundled `videodraft` skill's `edit video` entry, which still
  offered "up to 3 creative reference videos of at most 3s each" on an edit.
  An edit accepts exactly one input video, so `--ref-video` is refused there;
  the skill now says so and points at `generate video --video-task generate`
  for guiding a new clip with video references. 0.19.3 corrected this rule for
  `generate video` but missed the `edit video` paragraph.

## [0.19.3] - 2026-08-30

### Fixed

- `generate video` and `edit video` now reject a creative `--ref-video`
  alongside `--source-video` or `--previous-interaction-id` on Gemini Omni
  1.1 Flash. Google accepts exactly one input video for edit and extend and
  refuses the combination, so the CLI had been forwarding a request that could
  only fail. Reference videos remain supported on `--video-task generate`.

### Changed

- Corrected the bundled `videodraft` skill's Gemini Omni 1.1 Flash extension
  rules. It claimed uploaded-video extensions could not add new dialogue while
  previous-interaction extensions could; both halves were wrong. New dialogue
  is allowed only when the SOURCE video is silent, regardless of how the
  extension was requested. The skill also advertised reference videos
  alongside a source, and both of its extension examples were guaranteed to
  fail. The 40s ceiling is now stated with its real constraint: reachable only
  by extending from a source of 30s or less.

## [0.19.2] - 2026-08-30

### Changed

- Updated the bundled `videodraft` skill's audio pricing reference: Lyria 3
  music is now 4 credits for the clip model and 8 for pro, matching Google's
  per-song price. The skill previously stated 10 / 15.

## [0.19.1] - 2026-08-28

### Fixed

- Accepted canonical lowercase `4k` for Gemini Omni 1.1 Flash generation,
  estimates, and video edits while continuing to accept uppercase `4K` as an
  alias. Both spellings now route to Gemini and are sent to the server as
  canonical `4k`.

## [0.19.0] - 2026-08-28

### Changed

- Replaced Gemini Omni Flash with Gemini Omni 1.1 Flash as the recommended
  generation and edit model. The CLI now exposes 360p, 720p, 1080p, and 4K
  pricing, first/last frames, up to 10 total image inputs, up to 3 short video
  references, source edit, uploaded-video extension, and official Google
  conversational edit through `--previous-interaction-id`, plus explicit
  extension with `--extend`. Creative reference durations are measured by the
  server and can be supplied explicitly with repeatable `--ref-video-duration`.
- Fal BYOK uses the Gemini Omni 1.1 endpoints at zero VideoDraft credits for
  supported generation and edit modes. Continuation and extension remain
  unavailable with Fal BYOK and never fall back to paid Google.

## [0.18.0] - 2026-08-27

### Added

- MiniMax H3 Max video generation as a separate model for 5 to 15 second text
  or first/last-frame clips at 480p or 768p. The CLI exposes seeds, the safety
  checker, and disabled/balanced/quality prompt expansion without advertising
  unsupported reference media.
- H3 Max estimates use Fal's post-launch rates of 5 credits per second at
  480p and 8 credits per second at 768p.

## [0.17.0] - 2026-08-25

### Added

- `videodraft sessions name "<title>"` lets an agent create the current
  connection session with one concise, task-specific title before its first
  generation. Existing session names are always preserved, so later calls
  cannot rename the user's work unexpectedly. The command refuses to run while
  `VIDEODRAFT_SESSION` pins an explicit session.
- The bundled skill now asks agents to name the automatic session once from
  the creative intent instead of creating a second session and passing
  `--session` to every generation.

## [0.16.0] - 2026-08-24

### Added

- Wan 3.0 video generation with text, first and last frames, mixed image,
  video, and audio references, document and webpage references, 2 to 30 second
  clips, automatic duration, 480p to 1080p output, prompt expansion, and
  provider thinking controls.
- Wan 3.0 cost estimates now understand automatic duration. Completed jobs
  expose the provider-reported output metadata used for final credit
  reconciliation.

### Changed

- Retired Wan 2.7 from current generation and video-edit commands, bundled
  agent guidance, model routing examples, and evaluation scenarios. Existing
  generation history remains readable in the VideoDraft app.
- Video-edit duration remains available for cost estimates but is rejected on
  submission because active edit models follow the source and model duration.

## [0.15.1] - 2026-08-24

### Fixed

- Session-store concurrency hardening from adversarial review: the entire
  save (including the first-time claim) runs under the per-scope lock; lock
  release is ownership-verified; stale-lock takeover is atomic; contended
  reads never race an active writer; a read-only config dir degrades to the
  shared stateless fallback (or keeps a readable token stable) instead of
  minting a session per command; `sessions reset` reports a declined reset;
  `sessions current` paginates the session lookup and re-describes after
  the verification RPC.
- Connection-session scopes are partitioned by authentication identity:
  bare `--token` / `VIDEODRAFT_API_KEY` callers get a one-way token
  fingerprint instead of all sharing one "default" scope, so accounts
  alternating in the same directory no longer evict each other's session.

## [0.15.0] - 2026-08-24

### Added

- Connection sessions: the CLI now performs the MCP `initialize` handshake
  once per (profile, server, working directory), keeps the server's
  `Mcp-Session-Id`, and replays it on every call. Project-less generations
  from one directory are filed into their own AI Studio session (named after
  the client and date, e.g. "VideoDraft CLI · Aug 22, 2026") instead of the
  account-wide "Agent (MCP)" bucket. Sessions idle out after 12 hours.
- `videodraft sessions current` shows the directory's connection session
  (session id, web URL, expiry); `videodraft sessions reset [--all]` starts a
  fresh one. Two CLI processes racing in one directory converge on one
  session; the handshake negotiates MCP 2025-03-26 and completes the
  lifecycle (`notifications/initialized`, `MCP-Protocol-Version`).
- `--session <id>` on every generate/edit/avatar command and `generations`
  now also reads `VIDEODRAFT_SESSION` (the env default is ignored when
  `--project` is given, since project work uses the project's session); `VIDEODRAFT_SESSION_SCOPE=<label>` groups work across
  directories; `VIDEODRAFT_CLIENT_NAME=<host>` labels the auto session after
  the calling agent; `VIDEODRAFT_NO_SESSION=1` restores the stateless
  behaviour. An unverifiable cached session id is re-minted by the server and
  adopted automatically.
- `get_tool_catalog` replies now carry the full VideoDraft agent guidance for
  the requested lane (`guidance`), plus a `guidance_topics` index and a
  `guidance:"all"|"none"|<topic>` selector. The server's MCP `instructions`
  field is a short routing card (hosts truncate it at ~2 KB); the complete
  document is also the `videodraft://guidance` resource.

## [0.14.0] - 2026-08-19

### Added

- `videodraft produce --mode full_video --allow-real-people` now exposes the
  Seedance real-person routing choice in the curated hosted-production command.
- `videodraft costs --allow-real-people` now quotes the same Fal-tier price
  used by the generation and hosted-production opt-in.
- Seedance likeness refusals expose a stable
  `SEEDANCE_REAL_PERSON_OPT_IN_REQUIRED` recovery contract with an exact
  one-retry flag for MCP and JSON-mode CLI callers.
- A partial `produce` run now says whether the one real-person retry was
  actually spent. A retry the server refused before charging or submitting
  anything reports `retry_preserved`, and `produce` tells you the attempt is
  still available instead of leaving you to assume it is gone.
- A submission whose response was lost reports `submission_unresolved`, and
  `produce` warns not to resubmit it: the job may be running and billed, and
  re-running `produce` reattaches it.

### Fixed

- Submit-time Seedance route errors no longer hide the actionable likeness
  message behind a generic failure, and async `status` / `wait` output keeps
  the same structured retry fields.
- A partially submitted hosted `full_video` run can be retried with real-person
  support without duplicating scene jobs. The retry resubmits failed
  placeholders only and preserves jobs that already started or completed.
- A hosted retry rejected for insufficient credits, or because the provider was
  unconfigured, no longer consumes the single real-person retry. Topping up and
  re-running the same command now works instead of reporting the attempt spent.
- A hosted retry whose submission was never acknowledged keeps its claim, so a
  later `produce` reattaches the generation to the timeline rather than
  stranding a job that was charged for.
- Video generations on Replicate-backed models (Seedance 1.5 Pro, Ray 2, Kling
  v2.1/v1.6, Wan 2.2/2.6, Runway Gen-4 Turbo) submitted with an MCP token are
  recorded again. They were failing to write their tracking row under bearer
  auth, which refunded the request while the provider kept running it and the
  finished video was discarded.
- A video submission whose provider response is lost is no longer reported as a
  failure. The generation id comes back so `status` / `wait` can resolve it,
  because the job may be running.

### Changed

- The bundled VideoDraft skill, model catalog, MCP instructions, and public
  CLI/MCP docs now explain the Byteplus-only default, tier-specific Fal
  pricing, proactive opt-in, one-retry limit, and late-failure refund behavior.
- Failure refunds for generations settle on a server-side ledger, so a dropped
  webhook, a retried callback, or a sweep running alongside one another can no
  longer refund the same generation twice or leave it unrefunded.

## [0.13.3] - 2026-08-18

### Fixed

- `--ref-video-seconds` was capped at 15 for every model, so a valid Seedance
  2.5 command (`--model seedance-2.5 --ref-video clip.mp4 --ref-video-seconds
20 --estimate`) exited with a usage error before it was ever priced. Seedance
  2.5 accepts a 30-second combined reference window; 2.0 and Wan 2.7 accept 15.
  The flag now parses against the widest window and applies the exact limit
  once the model is resolved.
- Seedance 2.x and Wan 2.7 both bill reference-video seconds as INPUT seconds
  on top of the output duration, but `--estimate` only forwarded the value for
  Seedance. A Wan 2.7 reference estimate therefore quoted an output-only cost
  against a route charging `(input + output)`. Both models forward it now.

### Changed

- Bundled skill documents the reference-video window (30s on Seedance 2.5, 15s
  on Seedance 2.0 and Wan 2.7) and names Wan 2.7 alongside Seedance as a model
  that bills reference-video seconds.

## [0.13.2] - 2026-08-18

### Fixed

- Bundled skill still quoted MiniMax H3 at a flat **26 credits per output
  second** and claimed reference video costs 26 credits per input second, in
  both `SKILL.md` and `references/models.md`. 0.13.1 corrected the capability
  statements but not the pricing ones, so agents could still quote a cost up
  to 5x wrong and bill for reference video that is not charged. H3 is
  5 / 6 / 13 / 16 cr/s at 480p / 768p / 2K / 4K, and reference video and audio
  are not billed.
- `--ref-video-seconds` only ever reached MiniMax H3 estimates, which no
  longer bill reference video, so the flag was a no-op while its help text
  claimed otherwise. It now also feeds Seedance 2.x, which genuinely bills
  input seconds alongside output — those `--estimate` quotes were short by the
  whole reference duration.

## [0.13.1] - 2026-08-18

### Fixed

- Bundled skill contradicted itself and the shipped capabilities in three
  places, all of which went out in 0.13.0: it told agents Seedance 2.5 "has no
  1080p or 4K" (it has 1080p, and three other lines in the same file said so),
  and described MiniMax H3 as "fixed 2K" twice after it gained the
  480p/768p/2K/4K ladder. Agents reading those lines would refuse or misprice
  supported requests. The skill only reaches agents through a publish, so a
  release is the only way to correct it.

## [0.13.0] - 2026-08-18

### Added

- `videodraft generate video --allow-real-people` for Seedance 2.0 / 2.5.
  Without it a job runs on Byteplus alone, which refuses real-person
  likenesses and fails with a content-filter error rather than silently
  falling back. With it the Fal fallback is permitted and the job is priced at
  Fal's rate for that tier. Threaded through both the submit and `--estimate`
  paths.
- New image model `grok-imagine-2.0` (xAI Grok Imagine 2.0), alongside the
  existing `grok-imagine`, which is unchanged. Adds `--resolution 1K|2K` and
  `--quality low|medium`: 1K 4/6 cr, 2K 6/8 cr, plus 1 cr per reference image
  (up to 3 on edit), and 13 aspect ratios including 20:9 and 9:20.
- `seedance-2.5` accepts `--resolution 1080p` (57 cr/s, 114 with
  `--allow-real-people`). The provider added the tier on 2026-08-17.
- `minimax-h3` accepts `--resolution 480p|768p|2K|4K`. It was pinned to 2K.

### Changed

- **Seedance 2.x rates re-derived from each provider's published per-token
  rate.** Byteplus-routed jobs are priced at Byteplus cost and the
  `--allow-real-people` path at Fal cost, as a per-tier lookup rather than a
  flat 2x — Fal is about 2x on most tiers but 1.82x at both 1080p rows.
  Current per-second rates, Byteplus / Fal:

  | tier         | 480p    | 720p    | 1080p    | 4K       |
  | ------------ | ------- | ------- | -------- | -------- |
  | 2.0 Mini     | 4 / 8   | 8 / 16  | –        | –        |
  | 2.0 Fast     | 6 / 11  | 13 / 25 | –        | –        |
  | 2.0 Standard | 7 / 14  | 16 / 31 | 38 / 69  | 78 / 156 |
  | 2.5          | 11 / 23 | 24 / 48 | 57 / 114 | –        |

  Rates are pegged to Byteplus LIST prices, deliberately NOT to its
  limited-time promos (2.5 1080p is 28% off through 2026-09-17; 2.0 Mini and
  Fast through 2026-09-07), because pricing against a promo goes underwater
  the day it expires.

- **MiniMax H3 is priced at exact Fal cost and is no longer 2K-only:** 5 / 6 /
  13 / 16 cr/s at 480p / 768p / 2K / 4K, against a previous flat 26 (exactly
  2x cost). The first 5 reference images stay free with 8 credits each after,
  matching Fal. Reference VIDEO seconds are no longer charged at all, because
  Fal does not bill them.
- Wan 2.7 is resolution-aware (10 cr/s at 720p, 15 at 1080p) and
  reference-to-video now bills input video seconds alongside output, matching
  how Fal charges, capped at 3 reference videos and 15 combined seconds.
- Seedance reference-video pricing multiplier is per version: `seedance-2`
  uses 0.62 and `seedance-2.5` 0.60. A flat 0.60 (taken from Fal) left 2.0
  Standard 1080p and 4K reference-video jobs under cost.

### Fixed

- `generate image --estimate` counts `--ref` images for `grok-imagine-2.0`,
  which bills 1 credit per reference on top of the resolution x quality
  matrix. Two 2K-medium outputs with three references were quoted 16 credits
  and 22 were deducted.
- Bundled skill guidance no longer tells agents that Seedance 2.5 is
  480p/720p-only or that MiniMax H3 is fixed at 2K, so they stop refusing
  supported requests.

## [0.12.0]

### Added

- Added `videodraft kling-voices list/create/delete` for creating and managing
  Kling video-control voices. Local MP3, WAV, MP4, and MOV samples upload
  automatically; creation supports a no-write cost estimate and requires an
  explicit consent confirmation.
- Added repeatable structured `--element` inputs for Kling 3.0 and Kling O3.
  Elements may use a frontal image with 1-3 references or one reference video,
  and either source form can keep its own `voice_id`. Nested local media uploads
  automatically before generation.
- Added repeatable `--voice-id` inputs for Kling 2.6 Pro, including validation
  for the matching `<<<voice_1>>>` and `<<<voice_2>>>` prompt markers.
- Added optional image-backed elements to Kling V3 motion control.

### Changed

- Kling generation estimates now use the dedicated known voice-control rates
  for Kling 2.6 Pro and Kling 3.0 Standard/Pro.
- Model inference and validation now reject unsupported Kling Turbo elements,
  mixed image/video element sources, invalid reference counts, missing audio,
  and malformed or unreferenced voice IDs before submission.
- The bundled VideoDraft skill now documents Kling voice creation, elements,
  voice binding, prompt markers, local upload behavior, and current pricing.

## [0.11.0]

### Added

- AI Studio generation history is now queryable from the CLI. `videodraft
generations` gains `--session <id>` and `--project <id>` scoping (shared
  scopes include collaborators' generations), `--model` and `--favorites`
  filters, `--offset` pagination, `--full` (pair with `--json`) for each
  row's exact generation parameters, and a favorite (★) column.
- New `videodraft generation <id>` prints one generation's complete recipe —
  prompt, model, input image, parameters, and output URLs — and stars or
  unstars it with `--favorite` / `--unfavorite`.
- `videodraft sessions list` now shows shared sessions you are a member of
  (with role and image/video/sound counts) and gains `--name` search,
  `--limit`, and `--offset`.
- The bundled `videodraft` skill gains a "Generation history" section so
  agents reuse a previous generation's exact settings instead of guessing.

### Changed

- `videodraft generation <id>` output URLs are normalized from legacy rows
  that store structured objects instead of plain URL strings.

### Notes

- The history commands need the VideoDraft API's generation-history tools
  (rolling out mid-August 2026). Against an older server, `generation` and
  the new `generations` filters report the tool or argument as unknown or
  are ignored; everything else is unaffected.

## [0.10.0]

### Added

- Added ByteDance Seedance 2.5 (`--model seedance-2.5`) to video generation,
  model selection, and cost estimates: 4-30 second clips at 480p (23 cr/s) or
  720p (48 cr/s) with native audio, from a prompt, a first frame, first + last
  frames, or up to 50 references (30 image, 10 video, 10 audio). Seedance 2.0
  is unchanged; 2.5 has a single quality tier and no 1080p/4K.
- Automatic model selection now picks `seedance-2.5` when the requested clip
  runs past 15 seconds or carries more references than Seedance 2.0 accepts
  (more than 9 image, 3 video, or 3 audio). Clips of exactly 15 seconds or
  fewer keep routing to Seedance 2.0.

### Changed

- The bundled `videodraft` skill now covers Seedance 2.5 model selection, its
  4-30s range, and its expanded reference budget. Agents only pick up skill
  changes through a published release, so this is the release that ships it.
- `--ref-video` / `--ref-audio` help text now names Seedance 2.5 alongside the
  other reference-capable models.

## [0.9.0]

### Added

- Added Black Forest Labs FLUX 3 to video generation, model selection, and cost
  estimates: 5-20 second clips at 720p (17 cr/s) or 1080p (29 cr/s) with native
  audio, from a prompt, a first frame, first + last frames, or keyframes.
- Added `--keyframe <url|file@seconds>` to `generate video` (repeatable, up to 10) for FLUX 3 keyframes mode, which pins images to exact moments in the
  generated clip. Local files are uploaded like `--ref`, and the position is
  parsed off the last `@` so signed URLs containing one still work.
- Added the FLUX 3 draft tier via `--quality draft`, which renders the same shot
  at 720p for 6 cr/s. Useful for checking blocking before committing to a
  Standard render. `--estimate` reflects the tier.

### Changed

- The bundled `videodraft` skill now covers FLUX 3 model selection, its 5-20s
  range, the keyframes workflow, and when to reach for the draft tier.

## [0.8.0]

### Added

- Added Grok Imagine Video 1.5 text, first-frame, and 1-7 reference-image
  generation with 1-15 second durations, native audio, 480p/720p/1080p
  text/first-frame output, 480p/720p reference output, and image-aware cost
  estimates.
- Added MiniMax H3 to video generation and model-cost estimates, including
  text, first/last-frame, and mixed-reference inputs. H3 estimates account for
  output duration, reference-image count, and combined reference-video duration.
- Added `--ref-video-seconds` to `generate video --estimate` and
  `videodraft costs` for exact H3 reference-video estimates before upload.

## [0.7.1]

### Changed

- The bundled `videodraft` skill's editor reference now matches the shipped
  native editor surface: the noun-first tool names (`timeline_read`,
  `clips_place`, `canvas_arrange`, `color_grade`, `project_control`, ...),
  the `ifRevision` concurrency guard (formerly `expectedRevision`), and the
  renamed mutation-delta keys.

### Removed

- The editor reference no longer describes beat times (the native editor's
  `detect_beats` tool is withdrawn for now) or the `search_media` tool, which
  dated from the withdrawn smart-search preview; transcript lookup belongs to
  `get_transcript`.

## [0.7.0]

### Added

- New `references/editor.md` skill reference covering the native VideoDraft
  Editor (headless `videodraft_editor` MCP): project selection, media import,
  timing units, revision-guarded mutations, verification, export, and the
  `videodraft-editor` terminal bridge.
- `videodraft skills show editor` prints the new reference (alongside the
  existing `skill | examples | models | pipeline` sections).

### Changed

- The `videodraft` skill now routes ADE-first: when the native editor MCP is
  exposed, production, timeline assembly, and export default to the native
  editor, with hosted production/export reserved for explicit requests or as a
  fallback. Fixed four routing errors that could misdirect agents into the
  hosted pipeline.
- Renamed "VideoDraft desktop app" to "VideoDraft ADE" across CLI copy,
  comments, and skill content.

## [0.6.0]

### Added

- Downloaded images over 500KB now also get a downscaled copy in a `previews/`
  directory beside them, surfaced as a `preview` field in JSON output and an
  "inspect via preview" line in human output. Agents should inspect the preview
  and deliver the original: viewing a full-resolution image re-sends it with
  every later message of the chat. Applies to `generate`, `jobs`, `pipeline`,
  and `media download`. Previews are downscaled locally with `sips` on macOS,
  falling back to the image optimizer for `cdn.videodraft.ai` sources.

### Fixed

- Previews keyed off the basename alone, so `shot.png` and `shot.jpg` resolved
  to the same preview file. The original's full name is now preserved
  (`shot.png` → `previews/shot.png.jpg`).
- A preview could outlive the original it described. Every preview variant for
  a path is now dropped when a new file lands there, including when the
  replacement is too small to earn one or generation fails.
- Preview generation is bounded: `sips` gets a 10s timeout, the optimizer fetch
  drops from 30s to 10s, and the optimizer route is skipped after two
  consecutive failures so multi-output jobs don't pay a timeout per file.

## [0.5.0]

### Added

- Added `videodraft generate audio` for ByteDance Seed Audio 1.0, including preset/custom voices, up to three local or remote audio references, image conditioning, output format and sample-rate controls, speed, volume, pitch, estimates, downloads, and AI Studio project/session grouping.
- Added retry-safe audio idempotency across the CLI, MCP tool, in-app agent, AI Studio, credit reservation, provider execution, and generation persistence.

## [0.4.1]

### Fixed

- Added `--scene` and `--shot` to specialized video edit and motion commands,
  validated them as non-negative indices, and forwarded the scope so project
  outputs stay attached to the requested shot.

## [0.4.0]

### Added

- Added first-class `videodraft edit video` commands for Gemini Omni 1.1 Flash,
  Kling O3, Grok Imagine, Happy Horse, and Wan 2.7 reference editing, including
  local source/reference uploads, project/scene/shot scope, JSON output, cost
  estimates, and downloads.
- Added specialized avatar and lip-sync commands for VEED Fabric and Sync Labs,
  with audio/text modes, resolution and sync controls, and async job polling.
- Exposed AI Studio's video-editing, avatar, lip-sync, motion-control, audio,
  image/video upscaling, and exact generation model choices through CLI help
  and the grouped tool catalog.

### Changed

- Model-free image and video generation now chooses a model from the requested
  task and inputs. Explicit model selections still pass through unchanged.
- Expanded generation flags for start/end frames, image/video/audio references,
  scene and shot placement, native audio, quality tiers, multi-prompt video,
  and model-specific duration and resolution controls.
- Reworked the bundled VideoDraft skill and model references around concise,
  task-aware defaults: Nano Banana and GPT Image 2 for images, Gemini Omni
  Flash for most video work, Seedance 2 for multimodal references, Kling or
  Seedance for longer native-audio clips, ElevenLabs for speech and effects,
  and VEED Fabric for talking avatars.
- Clarified that standalone asset requests use asset tools directly, while
  projects are used when the requested outcome needs an editable story,
  storyboard, production timeline, or final export.

### Fixed

- Preserved `--scene` and `--shot` scope across specialized edit and motion
  commands so completed media remains attached to the requested project shot.
- Aligned cost previews with runtime defaults, including Veo durations and
  reference-aware estimates.
- Restored documented exit code 2 for invalid CLI arguments and kept generated
  skill manifests and the exact-content skill index in sync.

## [0.3.8]

### Changed

- `videodraft credits` now shows your plan and monthly reset dates (last and
  next reset) alongside the balance, matching the richer balance snapshot the
  platform returns. JSON output already carried these fields; the
  human-readable table now displays them too.

## [0.3.7]

### Changed

- Audio pricing is now documented in the skill reference and cost tooling:
  voiceover TTS bills 10 credits per 1000 characters (30 per 1000 for cloned
  `custom-*` voices, min 1, pro-rated), Lyria music is a flat 10 credits
  (clip) / 15 credits (pro) per track, and voice cloning is a flat 150
  credits per clone. Silent tracks stay free, and BYOK keys (ElevenLabs/Fal)
  keep audio free on your own account.
- `videodraft costs` now quotes voiceover TTS: pass model id `voiceover`
  (or `voiceover-cloned` for cloned voices) with `--chars <n>` for an exact
  estimate; the `--chars` flag help text covers both uses.

## [0.3.6]

### Fixed

- Removed unsupported `argument-hint` and `allowed-tools` frontmatter from the
  packaged VideoDraft skill so stricter Codex skill loaders can discover it.

## [0.3.5]

### Changed

- Image model arguments now accept exposed display names as well as canonical
  model ids across generation, shot-image generation, visual assets, storyboard
  creation, and cost estimates.
- Cost estimates now treat Lyria music as a first-class audio model, including
  Fal BYOK zero-credit estimates when applicable.

## [0.3.2]

### Fixed

- Retry CLI requests with a newly-rotated profile PAT after a stale-token 401,
  so desktop-managed MCP key rotation can recover without restarting the CLI.

## [0.3.1]

### Fixed

- Synced the public CLI repo with the latest monorepo CLI source and npm line.
- Updated the schema-drift tool snapshot for the live MCP catalog, including
  `get_tool_catalog` and `list_cloned_voices`.
- Updated packaged CLI/agent help for Gemini Omni 1.1 Flash, Nano Banana 2 Lite,
  Kling O3, and Wan 2.7 reference-video support.

## [0.3.0]

### Added

- Added `videodraft elevenlabs` commands for ElevenLabs BYOK status, set,
  enable, disable, remove, and cloned/professional voice listing.
- Added authenticated REST request support in the CLI client for non-MCP
  account routes such as `/api/elevenlabs-key`.
- Added bundled agent guidance for Nano Banana 2 Lite and Gemini Omni 1.1 Flash.

## [0.2.1]

### Added

- `videodraft tools list` now uses the grouped VideoDraft tool catalog and
  supports `--lane` / `--category` filters, making asset generation, asset I/O,
  project data, and production tools easier for agents to discover.
- The bundled VideoDraft agent skill now leads with standalone asset generation
  and keeps projects reserved for scripts, storyboards, timelines, and exports.

### Fixed

- Fixed the typed options call in `tools list` so the CLI package compiles with
  the grouped catalog changes.

## [0.2.0]

### Added

- Added ElevenLabs audio commands: `generate sound-effect`, `generate dialogue`,
  `generate voice-changer`, and `generate dub`, with local media upload,
  JSON output, downloads, and AI Studio session/project linking.
- Added audio model discovery/cost guidance to the bundled VideoDraft agent
  skill so CLI users and agents can choose the right sound generation flow.

### Fixed

- **`--version` now reports the real version in the single-file (compiled)
  binary.** The version is baked in at build time via an esbuild `define`
  instead of being read from `package.json` at runtime — inside a compiled
  binary that read resolved a path in the embedded virtual filesystem and fell
  back to `0.0.0`. The `tsx` dev and `node dist/` paths still read
  `package.json` as before.

## [0.1.2]

### Added

- JSON output for media-producing commands now includes `output_media` descriptors
  with explicit `{ kind, url }` entries, so desktop and agent clients can render
  generated images, videos and audio without scraping human text or guessing from
  file extensions.

## [0.1.1]

### Fixed

- **Config writes are now serialized** under a lock with a re-read, so a
  concurrent process stamping `last_update_check` or a telemetry preference can
  no longer clobber freshly-rotated OAuth tokens (forced re-login).
- **`login` / `open` / `docs` no longer crash** on headless machines without a
  browser opener (e.g. `xdg-open` missing) — the printed URL fallback works.
- **Local uploads stream to GCS** instead of buffering — a few-hundred-MB
  `--ref-video` / `upscale video` clip no longer risks OOM.
- Node engine raised to **`>=20.18.1`** to match the `undici` dependency floor
  (advertised `>=20` could fail on 20.0–20.17).
- `logout` now targets the **active profile** (not literal `default`), so it
  can't leave the in-use credentials behind in a multi-profile setup.
- **Token refresh no longer clobbers a newer grant**: if a concurrent `login`
  replaced the profile mid-refresh, the rotation is skipped (the live token is
  kept) instead of restoring the old grant.
- File locks carry a **per-acquisition owner token** and only release the lock
  if it's still theirs — a holder that stalled past the stale window can't
  delete a lock another process has since acquired.
- **Telemetry can never fail a command**: `capture()` (and `anonymousId`'s
  persist) are fully best-effort, so a read-only config dir no longer turns a
  successful invocation into an error.
- **`/api/mcp` caps JSON-RPC batches at 50 items** so a single batch can't fan
  out unbounded concurrent work or smuggle many calls past the rate limit.

## [0.1.0]

First public release.

### Added

- Auth: `login` (browser OAuth, RFC 8252 loopback + PKCE) / `logout` / `whoami`;
  PAT and `VIDEODRAFT_API_KEY` for CI. Multi-process-safe OAuth refresh.
- Account: `credits`, `costs`, `models`, `workspaces`, `sessions list/create`.
- Projects: `projects list/get/delete/favorite/open`, `checkpoint create/list/restore`.
- Pipeline: `create`, `shots`, `produce` (`--mode full_video`), `attach`,
  `finalize`, `export`, `export-status`, `video-prompts`.
- Generate: `generate image/video/voiceover/music` (every model input surfaced —
  reference images/videos/audio, multi-prompt segments, video reference,
  rendering speed, prompt-optional for Kling 3.0 Turbo), `upscale image/video`,
  `avatar script/create/render/get/list`, `describe`.
- Jobs/media: `status`, `wait` (batched multi-job polling + adaptive backoff),
  `generations`, `upload`, `media list`, `download`.
- Full passthrough: `tools list/schema`, `call <tool>` — covers every MCP tool.
- Agent skill: `skills install` (auto-detects installed agents; `--agent`/`--all`),
  bundled and installable via `npx videodraft skills install` or
  `npx skills add videodraft-ai/cli`.
- Embeddable `videodraft/client` (Bun-compatible) for the desktop app sidecar.
- Agent ergonomics: `--json` everywhere, stable exit codes (0/1/2/3/4),
  `--no-wait`/`--wait`, `--download` templates, `NO_COLOR`, proxy support,
  opt-out telemetry, daily update notifier.
