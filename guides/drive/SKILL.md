---
name: videodraft-drive
description: The user's private folders in VideoDraft Drive, for footage, projects, scenes and notes. Use to push or pull files, find an old file, move, rename, trash or restore, and to see how much storage is left.
---

# Drive: private folders for the user's files

VideoDraft Drive keeps the user's own files (projects, footage, Blender scenes, notes) in private folders per workspace, personal or team. The web app, the Mac app, the CLI and agents all see the same Drive. It is separate from the media library: generations and uploads to the library stay there.

Every command and tool names the workspace it acted on. Pass `--workspace <id>` (or `personal`) to pick one; the default is this sign-in's workspace.

## Commands

```bash
videodraft drive ls                                  # the top of the Drive
videodraft drive ls Projects/Film -R                 # everything under a folder
videodraft drive push footage scripts --to Projects/Film    # folders and files; unchanged files are skipped
videodraft drive pull Projects/Film --out ./film     # a folder or one file; files you already have are skipped
videodraft drive pull Projects/Film --overwrite      # also replace local files you changed (their edits are lost)
videodraft drive find "final"                        # by name
videodraft drive mkdir Projects/Film/renders
videodraft drive mv Projects/Film/old.mov Archive --name old-cut.mov
videodraft drive rename Projects/Film/a.mov intro.mov
videodraft drive rm Projects/Film/test-renders       # to the trash, restorable for 30 days
videodraft drive ls --trash                          # what's in the trash, with ids
videodraft drive restore <id>
videodraft drive versions Projects/Film/edit.vdproject.zip
videodraft drive url Projects/Film/intro.mov         # a download link, valid one hour
videodraft drive share Projects/Film                 # opens it on the web (same workspace); sharing is managed there
videodraft storage                                   # allowance, usage and what uses it
```

## Rules

- **No silent overwrites.** The CLI remembers which version of each Drive file it last pulled or pushed, separately for each local folder, and sends it with every push. If someone (a person or another agent) changed the file since, the push saves `name (conflict from <who>, <when> UTC).ext` next to it instead, and says so. `--force` replaces the file; the old content stays in its versions for 30 days.
- **Pull keeps local edits.** A local file that differs from Drive is replaced only when it is unchanged since it was last pulled or pushed there. Otherwise pull leaves it alone and lists it (`kept_local` in `--json`); `--overwrite` replaces it. Downloads are checked against Drive's size and checksum (SHA-256, else Google's MD5 or CRC32C) and land whole or not at all. A symbolic link where a file would land is kept unless `--overwrite`, and pull never writes into a folder that is a symbolic link (that file is listed in `problems`). A file that fails is listed in `problems`, the rest carry on, and the command exits 1.
- Pull before you push a folder another agent may change.
- **Deletes go to the trash** for 30 days, labeled with who deleted them (`--label` names the chat or workspace). Nobody with a key can delete forever, empty the trash, restore an old version or share: those need the web.
- Pushes skip `.DS_Store`, `._` files, Blender backups (`.blend1`), camera sidecars (`.LRV`, `.THM`), partial downloads and cache folders. `--include-junk` uploads them anyway.
- Names ignore case (as on a Mac), can't contain `< > : " / \ | ? *`, and can't start or end with a space (push lists such files in `problems`; uploads refuse them). A file can be up to 50 GiB.
- Storage counts against the workspace owner's plan. At the plan's limit, uploads stop with a clear message; `videodraft storage` shows what uses the space, including old versions and the trash.

## MCP tools

- `drive_browse`: list, tree (relative paths with sha256), stat, find, versions, trash_list.
- `drive_files`: mkdir, move, rename, trash, restore, restore_version (web session only).
- `drive_upload`: plan with each file's `sha256` (hex, which names it) and its `md5` or `crc32c` (base64, which storage checks the upload against), then PUT each `upload_url` (a Google Cloud Storage resumable upload), then commit with the same checksums and the `base_version_id` you last saw. `stored` means the bytes are already there: commit without uploading. `unchanged` means skip. After a dropped connection, `status` with the `upload_id` says where to resume: `partial` with the byte `offset`, `done` (commit it) or `gone` (plan again).
- `drive_download`: links valid one hour with the file's real name, size, `md5` and `crc32c` to check the bytes.
- `storage_usage`: the allowance and what uses it.

<!-- commands: drive -->

**Files and folders**

- `drive ls`, `drive find`, `drive versions`, `drive share`: Look into Drive
- `drive push`: Put files into Drive
- `drive pull`, `drive url`: Get files from Drive
- `drive mkdir`, `drive mv`, `drive rename`, `drive rm`, `drive restore`: Organize Drive
- `storage`: Storage left

<!-- /commands -->
