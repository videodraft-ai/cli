/**
 * `videodraft drive ...` and `videodraft storage`: VideoDraft Drive, private folders per
 * workspace (personal or team).
 *
 *   drive ls [path] [-R] [--trash]            list a folder (or everything under it)
 *   drive find <text>                         find by name
 *   drive push <paths...> [--to folder]       upload files and folders (unchanged ones are skipped)
 *   drive pull <path> [--out dir]             download a file or a folder (local edits are kept)
 *   drive mkdir <path> | mv <path> <folder> | rename <path> <name>
 *   drive rm <paths...>                       move to the trash (restorable for 30 days)
 *   drive restore <id> | versions <path> | url <path> | share <path>
 *   storage                                   allowance and usage
 *
 * No silent overwrites: the CLI remembers which version of each Drive file it last pulled or
 * pushed, per local copy, and sends that with every push. A file someone changed since then is saved as a
 * conflict copy next to it, unless --force. The other way, pull replaces a local file only when
 * it is still the copy this machine last pulled or pushed, unless --overwrite, and a download
 * lands only once it is whole and matches Drive's size and checksum (SHA-256, else Google's MD5
 * or CRC32C). Every command shows the workspace it acted on.
 */

import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Command } from "commander";
import { buildContext, compact, type CommandContext } from "../cli/context.js";
import { emit, fmt, kv, note, spinner, table } from "../cli/output.js";
import { configDir, withLock } from "../core/config.js";
import { downloadUrl } from "../core/download.js";
import { CliError, EXIT, UsageError } from "../core/errors.js";
import {
  UploadInterrupted,
  uploadResumable,
} from "../core/resumable-upload.js";
import { retrying } from "./session.js";

// Files per plan and commit call. The server handles each file with a few calls in turn, so 100
// keeps a call well inside its time limit.
const PLAN_BATCH = 100;
const URL_BATCH = 200;
const UPLOAD_PARALLEL = 4;
const DOWNLOAD_PARALLEL = 6;
const HASH_PARALLEL = 4;

// What pushes skip unless --include-junk: Finder and Windows litter, AppleDouble files, Blender
// backups, camera sidecars, partial downloads, and cache or tool folders.
const JUNK_NAMES = new Set([
  ".DS_Store",
  "Thumbs.db",
  "desktop.ini",
  ".localized",
  ".videodraft-drive.json",
]);
const JUNK_SUFFIXES = [
  ".blend1",
  ".blend2",
  ".blend@",
  ".lrv",
  ".thm",
  ".tmp",
  ".part",
  ".crdownload",
];
const JUNK_DIRS = new Set([
  ".git",
  "node_modules",
  "__pycache__",
  ".venv",
  ".cache",
  ".Trash",
  ".Spotlight-V100",
  ".fseventsd",
  ".TemporaryItems",
]);

export function isJunk(name: string, dir: boolean): boolean {
  if (dir) return JUNK_DIRS.has(name);
  if (JUNK_NAMES.has(name) || name.startsWith("._")) return true;
  const lower = name.toLowerCase();
  return JUNK_SUFFIXES.some((s) => lower.endsWith(s));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/** "Projects//Film/" -> "Projects/Film"; Windows separators too. */
export function drivePath(raw: string | undefined): string {
  return (raw ?? "")
    .replace(/\\/g, "/")
    .split("/")
    .map((p) => p.trim())
    .filter((p) => p && p !== ".")
    .join("/");
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (t: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        out[i] = await fn(items[i] as T);
      }
    }),
  );
  return out;
}

/** SHA-256 (hex) and MD5 (base64, which Google checks the upload against) in one read. */
export async function fileHashes(
  filePath: string,
): Promise<{ sha256: string; md5: string }> {
  const sha = createHash("sha256");
  const md5 = createHash("md5");
  for await (const chunk of fs.createReadStream(filePath, {
    highWaterMark: 4 * 1024 * 1024,
  })) {
    sha.update(chunk as Buffer);
    md5.update(chunk as Buffer);
  }
  return { sha256: sha.digest("hex"), md5: md5.digest("base64") };
}

export interface LocalFile {
  local: string;
  remote: string;
  size: number;
  /** Set when Drive can't store the file under this name; such files are reported, not pushed. */
  problem?: string;
}

/** Every file under the inputs, with its Drive path under `to`. */
export function collectLocal(
  inputs: readonly string[],
  to: string,
  includeJunk = false,
): LocalFile[] {
  const base = drivePath(to);
  const out: LocalFile[] = [];
  const seen = new Set<string>();
  const add = (local: string, rel: string) => {
    const name = path.basename(local);
    if (!includeJunk && isJunk(name, false)) return;
    const parts = rel.split(path.sep);
    const remote = [base, parts.join("/")]
      .filter(Boolean)
      .join("/")
      .normalize("NFC");
    // Drive trims spaces around names. A file it would store under another name couldn't be
    // matched back to this one (and a pull would bring a second copy), so it is reported instead.
    const spaced = parts.find((p) => p !== p.trim());
    if (spaced !== undefined) {
      out.push({
        local,
        remote,
        size: fs.statSync(local).size,
        problem: `"${spaced}" starts or ends with a space, which Drive names can't. Rename it, then push again.`,
      });
      return;
    }
    const key = foldName(remote);
    if (seen.has(key))
      throw new UsageError(
        `Two files would land on ${remote} (Drive names ignore case).`,
      );
    seen.add(key);
    out.push({ local, remote, size: fs.statSync(local).size });
  };
  for (const input of inputs) {
    const abs = path.resolve(input);
    if (!fs.existsSync(abs)) throw new UsageError(`${input} does not exist.`);
    const st = fs.statSync(abs);
    if (st.isFile()) {
      add(abs, path.basename(abs));
      continue;
    }
    if (!st.isDirectory())
      throw new UsageError(`${input} is not a file or folder.`);
    const top = path.basename(abs);
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (includeJunk || !isJunk(entry.name, true)) walk(full);
        } else if (entry.isFile()) {
          add(full, path.join(top, path.relative(abs, full)));
        }
      }
    };
    walk(abs);
  }
  return out;
}

// ---------- what this machine last saw ----------

type Seen = Record<string, { v: string; s: string | null; t: number }>;
const SEEN_FILE = "drive-seen.json";
const SEEN_MAX = 200_000;

/**
 * A local file as the system names it: symbolic links resolved and, on a Mac, the case and
 * accent encoding it was stored with. Two spellings of one file share a record; two files never
 * do (a path that doesn't exist yet is kept exactly as given).
 */
function localKey(local: string): string {
  try {
    return fs.realpathSync.native(local);
  } catch {
    return path.resolve(local);
  }
}

/**
 * A Drive path as Drive compares names (the database's lower(), one code point at a time): NFC,
 * then each letter lowercased on its own, so "ΟΔΟΣ" is "οδοσ" and "İ" is "i", while "i" plus a
 * combining dot stays another name. Matches `foldName` in the web app's lib/drive/names.ts.
 */
export function foldName(s: string): string {
  let out = "";
  for (const ch of s.normalize("NFC"))
    out += String.fromCodePoint(ch.toLowerCase().codePointAt(0) as number);
  return out;
}

// One record per local copy of a Drive file: pulling into one folder must never move the base
// that another folder's copy pushes against, and two Drive files never share one.
export const seenKey = (workspaceId: string, remote: string, local: string) =>
  `${workspaceId}:${foldName(remote)}:${localKey(local)}`;

function readSeen(): Seen {
  try {
    return JSON.parse(
      fs.readFileSync(path.join(configDir(), SEEN_FILE), "utf8"),
    ) as Seen;
  } catch {
    return {};
  }
}

async function rememberSeen(
  entries: Array<{ key: string; version: string; sha256: string | null }>,
): Promise<void> {
  if (!entries.length) return;
  await withLock("drive-seen", async () => {
    const seen = readSeen();
    const now = Date.now();
    for (const e of entries)
      seen[e.key] = { v: e.version, s: e.sha256, t: now };
    let keys = Object.keys(seen);
    if (keys.length > SEEN_MAX) {
      keys = keys.sort((a, b) => (seen[a]?.t ?? 0) - (seen[b]?.t ?? 0));
      for (const k of keys.slice(0, keys.length - SEEN_MAX)) delete seen[k];
    }
    const file = path.join(configDir(), SEEN_FILE);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(seen), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  });
}

// ---------- calls ----------

interface DriveOpts {
  workspace?: string;
}

function driveOpts(cmd: Command): DriveOpts {
  // --workspace may sit on `drive` or on the subcommand.
  const own = cmd.opts<DriveOpts>();
  const parent = cmd.parent?.opts<DriveOpts>() ?? {};
  return {
    workspace:
      own.workspace ?? parent.workspace ?? process.env.VIDEODRAFT_WORKSPACE,
  };
}

async function tool<T = any>(
  ctx: CommandContext,
  name: string,
  args: Record<string, unknown>,
  repeatable = true,
): Promise<T> {
  const callIt = () => ctx.client.callTool(name, compact(args)) as Promise<T>;
  return repeatable ? retrying(callIt) : callIt();
}

function workspaceLine(r: any): string {
  const w = r?.workspace;
  return w ? `${w.name}${w.personal ? "" : ` (${w.id})`}` : "";
}

async function uploadEmpty(uploadUrl: string): Promise<void> {
  const res = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "content-length": "0" },
    signal: AbortSignal.timeout(60_000),
  });
  await res.arrayBuffer().catch(() => undefined);
  if (res.status !== 200 && res.status !== 201)
    throw new CliError(`Could not upload an empty file (HTTP ${res.status}).`);
}

// ---------- push ----------

async function push(
  ctx: CommandContext,
  inputs: string[],
  o: DriveOpts & {
    to?: string;
    force?: boolean;
    includeJunk?: boolean;
    label?: string;
  },
) {
  const collected = collectLocal(inputs, o.to ?? "", o.includeJunk === true);
  if (!collected.length) throw new UsageError("Nothing to push.");
  const files = collected.filter((f) => !f.problem);
  const total = files.reduce((s, f) => s + f.size, 0);
  const hashing = spinner(
    ctx.out,
    `Hashing ${files.length} files (${formatBytes(total)})`,
  );
  let hashed = 0;
  const entries = await mapLimit(files, HASH_PARALLEL, async (f) => {
    const h = await fileHashes(f.local);
    hashing.update(`Hashing files: ${++hashed} of ${files.length}`);
    return { ...f, ...h };
  }).finally(() => hashing.stop());

  const seen = readSeen();
  let workspace: any = null;
  const saved: any[] = [];
  const conflicts: any[] = [];
  const problems: any[] = collected
    .filter((f) => f.problem)
    .map((f) => ({ path: f.remote, status: "refused", error: f.problem }));
  let unchanged = 0;
  let uploaded = 0;
  let uploadedBytes = 0;
  const remember: Array<{
    key: string;
    version: string;
    sha256: string | null;
  }> = [];

  for (let i = 0; i < entries.length; i += PLAN_BATCH) {
    const part = entries.slice(i, i + PLAN_BATCH);
    const plan = await tool<any>(ctx, "drive_upload", {
      action: "plan",
      workspace: o.workspace,
      files: part.map((e) => ({
        path: e.remote,
        size: e.size,
        sha256: e.sha256,
        md5: e.md5,
      })),
    });
    workspace = plan.workspace ?? workspace;
    const wsId = String(workspace?.id ?? "");
    const byPath = new Map(part.map((e) => [e.remote, e]));
    const toCommit: any[] = [];
    const uploads: Array<{ e: (typeof part)[number]; p: any }> = [];
    const answered = new Set<(typeof part)[number]>();
    for (const p of plan.files ?? []) {
      const e =
        byPath.get(p.path) ??
        part.find((x) => foldName(x.remote) === foldName(String(p.path)));
      if (!e || answered.has(e)) continue;
      answered.add(e);
      if (p.status === "unchanged") {
        unchanged++;
        if (p.version_id)
          remember.push({
            key: seenKey(wsId, e.remote, e.local),
            version: p.version_id,
            sha256: e.sha256,
          });
      } else if (p.status === "upload" || p.status === "stored") {
        if (p.status === "upload") uploads.push({ e, p });
        // The version this machine last saw; none means "I expect no file there".
        const last = seen[seenKey(wsId, e.remote, e.local)]?.v ?? null;
        toCommit.push({
          upload_id: p.upload_id,
          path: e.remote,
          base_version_id: o.force ? undefined : last,
          on_conflict: o.force ? "overwrite" : "copy",
          sha256: e.sha256,
          // Google's MD5 of the stored bytes must match it, or Drive won't keep the SHA-256.
          md5: e.md5,
        });
      } else {
        problems.push({ path: e.remote, status: p.status, error: p.error });
      }
    }
    // Never silent: a file Drive gave no answer for is a problem.
    for (const e of part)
      if (!answered.has(e))
        problems.push({
          path: e.remote,
          status: "failed",
          error: "Drive didn't answer for this file. Push it again.",
        });
    const failed = new Set<string>();
    if (uploads.length) {
      const spin = spinner(ctx.out, `Uploading ${uploads.length} files`);
      try {
        await mapLimit(uploads, UPLOAD_PARALLEL, async ({ e, p }) => {
          // A file that fails is reported and the rest carry on.
          try {
            if (e.size === 0) await uploadEmpty(String(p.upload_url));
            else await uploadResumable(String(p.upload_url), e.local);
          } catch (error) {
            failed.add(String(p.upload_id));
            // A dropped connection resumes on the next push. Anything else (Google refused the
            // bytes, the session died, the file changed) would fail the same way again, so the
            // upload is dropped and the next push starts a fresh one.
            if (!(error instanceof UploadInterrupted))
              await tool(ctx, "drive_upload", {
                action: "cancel",
                workspace: workspace?.id ?? o.workspace,
                upload_id: p.upload_id,
              }).catch(() => undefined);
            problems.push({
              path: e.remote,
              status: "failed",
              error: error instanceof Error ? error.message : String(error),
            });
            return;
          }
          uploaded++;
          uploadedBytes += e.size;
          spin.update(
            `Uploaded ${uploaded} of ${uploads.length} files (${formatBytes(uploadedBytes)})`,
          );
        });
      } finally {
        spin.stop();
      }
    }
    const ready = toCommit.filter((c) => !failed.has(String(c.upload_id)));
    if (ready.length) {
      // Not repeated blindly after a lost reply: a commit that landed would be committed again
      // against the new version and make a conflict copy. Committing is idempotent per upload.
      const done = await tool<any>(
        ctx,
        "drive_upload",
        {
          action: "commit",
          workspace: workspace?.id ?? o.workspace,
          files: ready,
          label: o.label,
        },
        false,
      );
      const results: any[] = done.files ?? [];
      // Each answer names the path it was asked for (a conflict copy lands under another one).
      const asked = (r: any) => String(r.requested_path ?? r.path);
      const confirmed = new Set(results.map(asked));
      for (const c of ready)
        if (!confirmed.has(c.path))
          problems.push({
            path: c.path,
            status: "failed",
            error: "Drive didn't confirm this file. Push it again.",
          });
      for (const r of results) {
        const e = entries.find((x) => x.remote === asked(r)) ?? null;
        if (r.status === "saved" || r.status === "conflict_copy") {
          (r.status === "saved" ? saved : conflicts).push(r);
          // A conflict copy has no local file yet: a pull brings it and records it then.
          if (r.status === "saved" && r.version_id && e)
            remember.push({
              key: seenKey(wsId, String(r.path), e.local),
              version: r.version_id,
              sha256: e.sha256,
            });
        } else {
          problems.push(r);
        }
      }
    }
  }
  await rememberSeen(remember);
  return {
    workspace,
    files: collected.length,
    saved: saved.length,
    unchanged,
    uploaded,
    uploaded_bytes: uploadedBytes,
    total_bytes: total,
    conflict_copies: conflicts,
    problems,
  };
}

// ---------- pull ----------

/** The local file changed while its replacement downloaded. */
class ChangedHere extends Error {}

/**
 * The first folder between `outDir` and `dest` that pull can't write into: a symbolic link (pull
 * never writes through one: the file would land outside --out) or a local file. Checked step by
 * step, since below a file some systems report "not a folder" and others "missing".
 */
function blockedFolder(
  outDir: string,
  dest: string,
): { at: string; link: boolean } | null {
  const rel = path.relative(outDir, path.dirname(dest));
  if (!rel) return null;
  let at = outDir;
  for (const part of rel.split(path.sep)) {
    at = path.join(at, part);
    const st = fs.lstatSync(at, { throwIfNoEntry: false });
    if (!st) return null; // the pull makes it, as a real folder
    if (st.isSymbolicLink()) return { at, link: true };
    if (!st.isDirectory()) return { at, link: false };
  }
  return null;
}

/** The first folder between `outDir` and `dest` that is a symbolic link, if any. */
function linkedFolder(outDir: string, dest: string): string | null {
  const blocked = blockedFolder(outDir, dest);
  return blocked?.link ? blocked.at : null;
}

const throughLink = (link: string) =>
  `${link} is a symbolic link, and pull doesn't write through links. Pull that folder with --out set to where it points.`;

/**
 * Something other than `before` is at `file` now: a file or link where there was none, an edited
 * one, or another file put in its place. Size and date alone can match by chance (or a copy that
 * keeps dates); the inode and change time can't be set back.
 */
function changedSince(file: string, before: fs.Stats | undefined): boolean {
  const now = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!now) return false; // nothing there to lose
  return (
    !before ||
    now.isSymbolicLink() !== before.isSymbolicLink() ||
    now.size !== before.size ||
    now.mtimeMs !== before.mtimeMs ||
    now.ino !== before.ino ||
    now.ctimeMs !== before.ctimeMs
  );
}

/** Pages a listing may take (Drive sends up to 5,000 entries a page). */
const TREE_PAGES = 200;
/** Times a listing that changed between its pages is started over before giving up. */
const TREE_TRIES = 3;
/** Entries per list page: the most the server hands out at once. */
const LIST_PAGE = 1000;

/**
 * Every entry of a folder, or of the trash, page by page, so a long listing never looks complete
 * when it isn't. Pages after the first name the folder by the id the first page found.
 */
async function listAll(
  ctx: CommandContext,
  args: { action: "list" | "trash_list"; path?: string; workspace?: string },
): Promise<any> {
  const first = await tool<any>(ctx, "drive_browse", {
    ...args,
    limit: LIST_PAGE,
  });
  const items: any[] = [...(first.items ?? [])];
  const folderId =
    typeof first.folder?.id === "string" ? first.folder.id : undefined;
  let offset = 0;
  let next = first.next_offset;
  while (typeof next === "number" && next > offset) {
    offset = next;
    const page = await tool<any>(ctx, "drive_browse", {
      ...args,
      ...(folderId ? { path: undefined, folder_id: folderId } : {}),
      limit: LIST_PAGE,
      offset,
    });
    items.push(...(page.items ?? []));
    next = page.next_offset;
  }
  return { ...first, items, next_offset: null };
}

/**
 * Everything below a Drive folder, page by page, all from one state of the folder. The folder is
 * named by its id once known (the caller's, from its stat, or the first page's), on every page
 * and every new try: a folder put at that path meanwhile is another folder. A page whose listing
 * differs from the first page's (something below was added, removed, renamed or moved) starts
 * the listing over. truncated is true only when the listing stopped before the end (over
 * TREE_PAGES pages).
 */
async function treeAll(
  ctx: CommandContext,
  args: { path?: string; workspace?: string; folderId?: string },
): Promise<any> {
  let folderId = args.folderId;
  for (let attempt = 0; attempt < TREE_TRIES; attempt++) {
    let first: any = null;
    const items: any[] = [];
    let after: string | undefined;
    let changed = false;
    for (let page = 0; page < TREE_PAGES; page++) {
      const t = await tool<any>(ctx, "drive_browse", {
        action: "tree",
        workspace: args.workspace,
        ...(folderId ? { folder_id: folderId } : { path: args.path }),
        ...(after ? { after } : {}),
      });
      if (first && t.listing !== first.listing) {
        changed = true;
        break;
      }
      first ??= t;
      if (!folderId && typeof t.folder?.id === "string") folderId = t.folder.id;
      items.push(...(t.items ?? []));
      const next = t.truncated ? t.next_after : null;
      if (typeof next !== "string" || !next || next === after)
        return { ...first, items, truncated: !!t.truncated };
      after = next;
    }
    if (!changed) return { ...first, items, truncated: true };
  }
  throw new CliError(
    "This folder kept changing while it was being listed, so nothing was done. Try again when it's quiet.",
  );
}

async function pull(
  ctx: CommandContext,
  remote: string,
  o: DriveOpts & { out?: string; overwrite?: boolean },
) {
  const outDir = path.resolve(o.out ?? ".");
  const st = await tool<any>(ctx, "drive_browse", {
    action: "stat",
    path: remote,
    workspace: o.workspace,
  });
  const workspace = st.workspace;
  const wsId = String(workspace?.id ?? "");
  let files: Array<{
    id: string;
    path: string;
    size: number;
    sha256: string | null;
    version_id: string;
    dest: string;
  }>;
  // A folder too big for one listing is reported as a problem (failing exit), never cut silently.
  let cut: { path: string; status: string; error: string } | null = null;
  if (st.item?.kind === "file") {
    files = [
      { ...st.item, path: st.item.path, dest: path.join(outDir, st.item.name) },
    ];
  } else {
    // By the id the stat found: a folder put at this path during the pull is not pulled instead.
    const t = await treeAll(ctx, {
      path: remote,
      workspace: wsId,
      folderId: typeof st.item?.id === "string" ? st.item.id : undefined,
    });
    const base = String(t.folder?.path ?? remote);
    if (t.truncated)
      cut = {
        path: base,
        status: "truncated",
        error: `Only the first ${(t.items ?? []).length} of ${t.total ?? "its"} entries were pulled. Pull its subfolders for the rest.`,
      };
    files = (t.items ?? [])
      .filter((i: any) => i.kind === "file")
      .map((i: any) => ({
        ...i,
        path: `${base}/${i.path}`,
        dest: path.join(outDir, ...String(i.path).split("/")),
      }));
  }
  // A local file that differs from Drive may hold edits. It is replaced only when it is still the
  // copy this machine last pulled or pushed (its SHA-256 is the one remembered), or with
  // --overwrite. Otherwise it is kept and reported.
  const seen = readSeen();
  const need: Array<(typeof files)[number] & { before: fs.Stats | undefined }> =
    [];
  const kept: string[] = [];
  const problems: any[] = cut ? [cut] : [];
  const remember: Array<{
    key: string;
    version: string;
    sha256: string | null;
  }> = [];
  let skipped = 0;
  for (const f of files) {
    // A file that can't be checked or written here is reported, and the rest are still pulled.
    let blocked: { at: string; link: boolean } | null = null;
    let before: fs.Stats | undefined;
    try {
      blocked = blockedFolder(outDir, f.dest);
      // lstat, not stat: a symbolic link there (even a broken one) is the user's, and is replaced
      // (never written through) only with --overwrite.
      if (!blocked) before = fs.lstatSync(f.dest, { throwIfNoEntry: false });
    } catch (error) {
      problems.push({
        path: f.path,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    if (blocked) {
      problems.push({
        path: f.path,
        status: "failed",
        error: blocked.link
          ? throughLink(blocked.at)
          : `A local file is in the way: ${blocked.at} needs to be a folder.`,
      });
      continue;
    }
    if (before?.isSymbolicLink()) {
      if (!o.overwrite) {
        kept.push(f.dest);
        continue;
      }
    } else if (before && !before.isFile()) {
      problems.push({
        path: f.path,
        status: "failed",
        error: `${f.dest} is not a file.`,
      });
      continue;
    } else if (before) {
      const sameSize = before.size === Number(f.size);
      const mem = seen[seenKey(wsId, f.path, f.dest)];
      const last = mem?.s ?? null;
      // This machine already holds exactly this version: how a file Drive has no SHA-256 for
      // (a big browser upload) is known to be unchanged without downloading it again.
      const sameVersion = !!last && mem?.v === f.version_id;
      // Hashed only when the hash can decide something.
      const sha =
        (sameSize && (f.sha256 || sameVersion)) || (last && !o.overwrite)
          ? (await fileHashes(f.dest)).sha256
          : null;
      if (
        sameSize &&
        sha &&
        (f.sha256 ? sha === f.sha256 : sameVersion && sha === last)
      ) {
        skipped++;
        remember.push({
          key: seenKey(wsId, f.path, f.dest),
          version: f.version_id,
          sha256: f.sha256 ?? sha,
        });
        continue;
      }
      if (!o.overwrite && !(last && sha === last)) {
        kept.push(f.dest);
        continue;
      }
    }
    need.push({ ...f, before });
  }
  const spin = spinner(ctx.out, `Downloading ${need.length} files`);
  let done = 0;
  try {
    for (let i = 0; i < need.length; i += URL_BATCH) {
      const part = need.slice(i, i + URL_BATCH);
      const r = await tool<any>(ctx, "drive_download", {
        workspace: wsId,
        items: part.map((f) => ({ id: f.id, version_id: f.version_id })),
      });
      const links = new Map<string, any>(
        (r.files ?? []).map((f: any) => [f.id, f]),
      );
      await mapLimit(part, DOWNLOAD_PARALLEL, async (f) => {
        const link = links.get(f.id);
        const url = typeof link?.url === "string" ? link.url : null;
        if (!url) {
          problems.push({
            path: f.path,
            status: "failed",
            error: "Drive sent no download link for it.",
          });
          return;
        }
        // A file that fails is reported and the rest carry on; the local file stays as it was.
        try {
          const saved = await downloadUrl(url, f.dest, fetch, {
            size: Number(f.size),
            sha256: f.sha256,
            // Google's checksums: what a file without a SHA-256 (a big browser upload) is checked by.
            md5: link.md5 ?? null,
            crc32c: link.crc32c ?? null,
            // Checked again right before it lands: an edit made during the download is kept.
            beforeReplace: () => {
              const link = linkedFolder(outDir, f.dest);
              if (link) throw new CliError(throughLink(link));
              if (!o.overwrite && changedSince(f.dest, f.before))
                throw new ChangedHere();
            },
          });
          remember.push({
            key: seenKey(wsId, f.path, f.dest),
            version: f.version_id,
            sha256: saved.sha256 ?? f.sha256,
          });
          spin.update(`Downloaded ${++done} of ${need.length} files`);
        } catch (error) {
          if (error instanceof ChangedHere) kept.push(f.dest);
          else
            problems.push({
              path: f.path,
              status: "failed",
              error: error instanceof Error ? error.message : String(error),
            });
        }
      });
    }
  } finally {
    spin.stop();
  }
  await rememberSeen(remember);
  return {
    workspace,
    files: files.length,
    downloaded: done,
    skipped,
    out: outDir,
    kept_local: kept,
    problems,
  };
}

// ---------- commands ----------

function openInBrowser(url: string): void {
  const opener =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "explorer"
        : "xdg-open";
  try {
    spawn(opener, [url], { stdio: "ignore", detached: true })
      .on("error", () => undefined)
      .unref();
  } catch {
    // printing the link is enough
  }
}

function itemRows(items: any[], showPath = false): string[][] {
  return items.map((i) => [
    i.kind === "folder"
      ? `${showPath ? i.path : i.name}/`
      : String(showPath ? i.path : i.name),
    i.kind === "folder" ? "" : formatBytes(Number(i.size ?? 0)),
    String(i.updated_at ?? "")
      .slice(0, 16)
      .replace("T", " "),
    i.trashed_at
      ? `${String(i.id)}${i.trash_note ? `  ${i.trash_note}` : ""}`
      : "",
  ]);
}

export function registerDriveCommands(program: Command): void {
  const d = program
    .command("drive")
    .description(
      "VideoDraft Drive: private folders for your files, shared by the web, your Mac and agents",
    )
    .option(
      "--workspace <id>",
      'workspace id or "personal" (env VIDEODRAFT_WORKSPACE; default: this sign-in\'s workspace)',
    );

  d.command("ls [path]")
    .description("List a folder (the top of the Drive by default)")
    .option("-R, --recursive", "everything under the folder")
    .option(
      "--trash",
      "what's in the trash (restore with `drive restore <id>`)",
    )
    .action(async function (this: Command, p: string | undefined) {
      const o = this.opts<{ recursive?: boolean; trash?: boolean }>();
      const ctx = buildContext(this);
      const ws = driveOpts(this).workspace;
      const r = o.trash
        ? await listAll(ctx, { action: "trash_list", workspace: ws })
        : o.recursive
          ? await treeAll(ctx, {
              path: drivePath(p) || undefined,
              workspace: ws,
            })
          : await listAll(ctx, {
              action: "list",
              path: drivePath(p) || undefined,
              workspace: ws,
            });
      emit(ctx.out, r, (out) => {
        note(
          out,
          fmt.dim(
            out,
            `Drive: ${workspaceLine(r)}${r.folder?.path ? ` / ${r.folder.path}` : ""}`,
          ),
        );
        const items = r.items ?? [];
        if (!items.length)
          return note(
            out,
            o.trash ? "The trash is empty." : "Nothing here yet.",
          );
        table(
          out,
          ["Name", "Size", "Updated", o.trash ? "Id" : ""],
          itemRows(items, o.recursive),
        );
      });
    });

  d.command("find <text>")
    .description("Find files and folders by name")
    .action(async function (this: Command, text: string) {
      const ctx = buildContext(this);
      const r = await tool<any>(ctx, "drive_browse", {
        action: "find",
        query: text,
        workspace: driveOpts(this).workspace,
      });
      emit(ctx.out, r, (out) => {
        note(out, fmt.dim(out, `Drive: ${workspaceLine(r)}`));
        if (!(r.items ?? []).length) return note(out, "No matches.");
        table(out, ["Path", "Size", "Updated", ""], itemRows(r.items, true));
      });
    });

  d.command("push <paths...>")
    .description(
      "Upload files and folders (unchanged files are skipped; nothing is silently overwritten)",
    )
    .option("--to <folder>", "Drive folder to put them in (default: the top)")
    .option(
      "--force",
      "replace files that changed in Drive since you last pulled them",
    )
    .option(
      "--include-junk",
      "also upload .DS_Store, ._ files, Blender backups and cache folders",
    )
    .option(
      "--label <text>",
      "who is pushing, used to name conflict copies (default: this sign-in)",
    )
    .action(async function (this: Command, paths: string[]) {
      const o = this.opts<{
        to?: string;
        force?: boolean;
        includeJunk?: boolean;
        label?: string;
      }>();
      const ctx = buildContext(this);
      const r = await push(ctx, paths, { ...o, ...driveOpts(this) });
      emit(ctx.out, r, (out) => {
        note(
          out,
          `Drive: ${workspaceLine(r)}. Saved ${r.saved} files, ${r.unchanged} unchanged; uploaded ${r.uploaded} (${formatBytes(r.uploaded_bytes)}).`,
        );
        for (const c of r.conflict_copies)
          note(out, fmt.bold(out, c.note ?? c.path));
        if (r.conflict_copies.length)
          note(
            out,
            fmt.dim(
              out,
              "Files changed in Drive since this machine last saw them were saved as copies. Use --force to replace them.",
            ),
          );
        for (const p of r.problems)
          note(out, fmt.red(out, `${p.path}: ${p.error ?? p.status}`));
      });
      if (r.problems.length) process.exitCode = EXIT.ERROR;
    });

  d.command("pull <path>")
    .description(
      "Download a file or a whole folder (files you already have are skipped; local edits are kept)",
    )
    .option("--out <dir>", "where to put it (default: here)")
    .option(
      "--overwrite",
      "replace local files that differ from Drive even if they changed here (their edits are lost)",
    )
    .action(async function (this: Command, p: string) {
      const o = this.opts<{ out?: string; overwrite?: boolean }>();
      const ctx = buildContext(this);
      const r = await pull(ctx, drivePath(p), { ...o, ...driveOpts(this) });
      emit(ctx.out, r, (out) => {
        const kept = r.kept_local.length ? `, ${r.kept_local.length} kept` : "";
        note(
          out,
          `Drive: ${workspaceLine(r)}. ${r.downloaded} downloaded, ${r.skipped} already here${kept}, into ${r.out}.`,
        );
        for (const k of r.kept_local) note(out, fmt.bold(out, k));
        if (r.kept_local.length)
          note(
            out,
            fmt.dim(
              out,
              "These differ from Drive and may hold local edits (or are symbolic links), so they were kept. Use --overwrite to replace them.",
            ),
          );
        for (const bad of r.problems)
          note(out, fmt.red(out, `${bad.path}: ${bad.error ?? bad.status}`));
        if (r.problems.length)
          note(
            out,
            fmt.dim(out, "Files with problems were left as they were."),
          );
      });
      if (r.problems.length) process.exitCode = EXIT.ERROR;
    });

  d.command("mkdir <path>")
    .description("Make a folder (and any missing parents)")
    .action(async function (this: Command, p: string) {
      const ctx = buildContext(this);
      const r = await tool<any>(ctx, "drive_files", {
        action: "mkdir",
        path: drivePath(p),
        workspace: driveOpts(this).workspace,
      });
      emit(ctx.out, r, (out) =>
        note(
          out,
          `Drive: ${workspaceLine(r)}. Folder ${r.folder?.path} is ready.`,
        ),
      );
    });

  d.command("mv <path> <folder>")
    .description('Move a file or folder into another folder ("/" for the top)')
    .option("--name <name>", "also rename it")
    .action(async function (this: Command, p: string, folder: string) {
      const o = this.opts<{ name?: string }>();
      const ctx = buildContext(this);
      const r = await tool<any>(
        ctx,
        "drive_files",
        {
          action: "move",
          path: drivePath(p),
          to_path: drivePath(folder),
          name: o.name,
          workspace: driveOpts(this).workspace,
        },
        false,
      );
      emit(ctx.out, r, (out) =>
        note(out, `Drive: ${workspaceLine(r)}. Moved to ${r.moved?.path}.`),
      );
    });

  d.command("rename <path> <name>")
    .description("Rename a file or folder")
    .action(async function (this: Command, p: string, name: string) {
      const ctx = buildContext(this);
      const r = await tool<any>(
        ctx,
        "drive_files",
        {
          action: "rename",
          path: drivePath(p),
          name,
          workspace: driveOpts(this).workspace,
        },
        false,
      );
      emit(ctx.out, r, (out) =>
        note(out, `Drive: ${workspaceLine(r)}. Now ${r.moved?.path}.`),
      );
    });

  d.command("rm <paths...>")
    .description("Move files or folders to the trash (restorable for 30 days)")
    .option("--label <text>", "who is deleting, shown in the trash")
    .action(async function (this: Command, paths: string[]) {
      const o = this.opts<{ label?: string }>();
      const ctx = buildContext(this);
      const results: any[] = [];
      for (const p of paths) {
        results.push(
          await tool<any>(
            ctx,
            "drive_files",
            {
              action: "trash",
              path: drivePath(p),
              label: o.label,
              workspace: driveOpts(this).workspace,
            },
            false,
          ),
        );
      }
      emit(ctx.out, results.length === 1 ? results[0] : { results }, (out) => {
        for (const r of results)
          note(
            out,
            `Drive: ${workspaceLine(r)}. Moved ${r.trashed?.path} to the trash. Undo: videodraft drive restore ${r.trashed?.id}`,
          );
      });
    });

  d.command("restore <id>")
    .description(
      "Bring something back from the trash (ids from `drive ls --trash`)",
    )
    .action(async function (this: Command, id: string) {
      const ctx = buildContext(this);
      const r = await tool<any>(
        ctx,
        "drive_files",
        { action: "restore", id, workspace: driveOpts(this).workspace },
        false,
      );
      emit(ctx.out, r, (out) =>
        note(out, `Drive: ${workspaceLine(r)}. Restored ${r.restored?.path}.`),
      );
    });

  d.command("versions <path>")
    .description(
      "A file's versions (kept 30 days; restoring one is done on the web)",
    )
    .action(async function (this: Command, p: string) {
      const ctx = buildContext(this);
      const r = await tool<any>(ctx, "drive_browse", {
        action: "versions",
        path: drivePath(p),
        workspace: driveOpts(this).workspace,
      });
      emit(ctx.out, r, (out) =>
        table(
          out,
          ["Version", "Size", "Saved", "By", ""],
          (r.versions ?? []).map((v: any) => [
            String(v.id),
            formatBytes(Number(v.size)),
            String(v.created_at).slice(0, 16).replace("T", " "),
            String(v.via ?? ""),
            v.current ? "current" : "",
          ]),
        ),
      );
    });

  d.command("url <path>")
    .description("A download link for a file (valid one hour)")
    .action(async function (this: Command, p: string) {
      const ctx = buildContext(this);
      const r = await tool<any>(ctx, "drive_download", {
        path: drivePath(p),
        workspace: driveOpts(this).workspace,
      });
      emit(ctx.out, r, () =>
        process.stdout.write(`${r.files?.[0]?.url ?? ""}\n`),
      );
    });

  d.command("share <path>")
    .description(
      "Open the file or folder in Drive on the web, where sharing is managed",
    )
    .action(async function (this: Command, p: string) {
      const ctx = buildContext(this);
      // The link names the workspace by id ("personal" resolved here), so it opens this Drive
      // whichever workspace is active on the web.
      const at = drivePath(p);
      const st = await tool<any>(ctx, "drive_browse", {
        // The Drive root is no item: listing it names the workspace just the same.
        action: at ? "stat" : "list",
        path: at,
        workspace: driveOpts(this).workspace,
      });
      const ws = st.workspace?.id;
      if (typeof ws !== "string" || !ws)
        throw new CliError("Drive didn't say which workspace this is in.");
      // The page lists folders: a file opens in its folder.
      const folder =
        st.item?.kind === "file" ? at.split("/").slice(0, -1).join("/") : at;
      const url = `${ctx.baseUrl.replace(/\/+$/, "")}/drive?${new URLSearchParams(
        compact({ path: folder, workspace: ws }) as Record<string, string>,
      ).toString()}`;
      if (!ctx.out.json) openInBrowser(url);
      emit(ctx.out, { url }, (out) =>
        note(out, `Sharing is managed on the web: ${url}`),
      );
    });

  program
    .command("storage")
    .description("Your storage allowance and what uses it")
    .option("--workspace <id>", 'workspace id or "personal"')
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const ws =
        this.opts<DriveOpts>().workspace ?? process.env.VIDEODRAFT_WORKSPACE;
      const r = await tool<any>(ctx, "storage_usage", { workspace: ws });
      emit(ctx.out, r, (out) => {
        const t = r.this_workspace ?? {};
        kv(out, [
          ["Workspace", workspaceLine(r)],
          ["Plan", r.plan ?? "unknown"],
          [
            "Used",
            r.allowance_bytes
              ? `${formatBytes(r.used_bytes)} of ${formatBytes(r.allowance_bytes)} (${Math.round((100 * r.used_bytes) / r.allowance_bytes)}%)`
              : formatBytes(r.used_bytes),
          ],
          [
            "Uploading",
            r.uploading_bytes ? formatBytes(r.uploading_bytes) : "",
          ],
          ["Drive", formatBytes(Number(t.drive_bytes ?? 0))],
          [
            "  old versions",
            t.drive?.old_version_bytes
              ? formatBytes(t.drive.old_version_bytes)
              : "",
          ],
          [
            "  trash",
            t.drive?.trash_bytes ? formatBytes(t.drive.trash_bytes) : "",
          ],
          ["Media library", formatBytes(Number(t.media_bytes ?? 0))],
          ["Exports", formatBytes(Number(t.export_bytes ?? 0))],
          ["Cloud sessions", formatBytes(Number(t.session_bytes ?? 0))],
          [
            "Cloud workspaces",
            t.cloud_bytes ? formatBytes(Number(t.cloud_bytes)) : "",
          ],
          [
            "Counted",
            t.counted_at
              ? String(t.counted_at).slice(0, 16).replace("T", " ")
              : "",
          ],
          ["Note", r.note ?? ""],
        ]);
      });
    });
}
