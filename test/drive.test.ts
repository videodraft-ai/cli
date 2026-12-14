import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ callTool: vi.fn() }));

vi.mock("../src/cli/context.js", async () => {
  const actual = await vi.importActual<typeof import("../src/cli/context.js")>(
    "../src/cli/context.js",
  );
  return {
    ...actual,
    buildContext: () => ({
      client: { callTool: mocks.callTool },
      out: { json: true, color: false, isTTY: false },
      flags: { json: true },
      baseUrl: "https://example.test",
      intervalMs: 1,
      timeoutMs: 600_000,
      adaptive: true,
    }),
  };
});

import {
  collectLocal,
  drivePath,
  fileHashes,
  foldName,
  isJunk,
  registerDriveCommands,
  seenKey,
} from "../src/commands/drive.js";
import { crc32c, crc32cBase64 } from "../src/core/crc32c.js";

const WS = "00000000-0000-4000-8000-000000000001";
let tmp: string;
let stdout: string[];

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vd-drive-"));
  process.env.VIDEODRAFT_CONFIG_DIR = path.join(tmp, "config");
  mocks.callTool.mockReset();
  stdout = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk: any) => {
    stdout.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.VIDEODRAFT_CONFIG_DIR;
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function run(args: string[]) {
  const program = new Command();
  program.option("--json");
  registerDriveCommands(program);
  await program.parseAsync(args, { from: "user" });
  return JSON.parse(stdout.join(""));
}

function write(rel: string, content: string) {
  const full = path.join(tmp, "src", rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

describe("drive paths and junk", () => {
  it("normalizes Drive paths", () => {
    expect(drivePath("/Projects//Film/")).toBe("Projects/Film");
    expect(drivePath("a\\b\\c.mov")).toBe("a/b/c.mov");
    expect(drivePath(undefined)).toBe("");
  });

  it("skips Finder litter, AppleDouble files, Blender backups and camera sidecars", () => {
    for (const n of [
      ".DS_Store",
      "._shot.mov",
      "scene.blend1",
      "GX010.LRV",
      "GX010.THM",
    ])
      expect(isJunk(n, false)).toBe(true);
    expect(isJunk("scene.blend", false)).toBe(false);
    expect(isJunk("node_modules", true)).toBe(true);
    expect(isJunk("footage", true)).toBe(false);
  });

  it("collects a folder under --to and refuses names that differ only by case", () => {
    write("film/a.mov", "a");
    write("film/.DS_Store", "x");
    write("film/sub/b.txt", "b");
    const files = collectLocal([path.join(tmp, "src", "film")], "/Projects/");
    expect(files.map((f) => f.remote).sort()).toEqual([
      "Projects/film/a.mov",
      "Projects/film/sub/b.txt",
    ]);
    write("x/A.txt", "1");
    write("y/A.txt", "2");
    expect(() =>
      collectLocal(
        [
          path.join(tmp, "src", "x", "A.txt"),
          path.join(tmp, "src", "y", "A.txt"),
        ],
        "",
      ),
    ).toThrow(/ignore case/);
  });

  it("hashes SHA-256 hex and MD5 base64 in one read", async () => {
    const f = write("h.txt", "hello");
    expect(await fileHashes(f)).toEqual({
      sha256:
        "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824",
      md5: "XUFAKrxLKna5cZ2REBfFkg==",
    });
  });
});

describe("drive push", () => {
  function plan(status: string, extra: Record<string, unknown> = {}) {
    return (_name: string, args: any) =>
      Promise.resolve({
        workspace: { id: WS, name: "Personal", personal: true },
        files: args.files.map((f: any) => ({
          path: f.path,
          status,
          upload_id: "u-1",
          ...extra,
        })),
      });
  }

  it("expects no file when this machine never saw one, so a changed Drive file becomes a copy", async () => {
    write("a.txt", "new");
    mocks.callTool.mockImplementation((name: string, args: any) => {
      if (args.action === "plan")
        return plan("stored", { base_version_id: "v-remote" })(name, args);
      return Promise.resolve({
        workspace: { id: WS },
        files: [
          {
            path: "a.txt",
            status: "conflict_copy",
            version_id: "v-copy",
            note: "copied",
          },
        ],
      });
    });
    const r = await run(["drive", "push", path.join(tmp, "src", "a.txt")]);
    const commit = mocks.callTool.mock.calls.find(
      (c) => c[1].action === "commit",
    )?.[1];
    expect(commit.files[0]).toMatchObject({
      upload_id: "u-1",
      path: "a.txt",
      base_version_id: null,
      on_conflict: "copy",
      // Drive keeps the SHA-256 only when Google's MD5 of the bytes matches this one.
      md5: createHash("md5").update("new").digest("base64"),
    });
    expect(r.conflict_copies).toHaveLength(1);
  });

  it("sends the version it last saw, and --force replaces without one", async () => {
    write("a.txt", "v2");
    fs.mkdirSync(process.env.VIDEODRAFT_CONFIG_DIR as string, {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(process.env.VIDEODRAFT_CONFIG_DIR as string, "drive-seen.json"),
      JSON.stringify({
        [seenKey(WS, "a.txt", path.join(tmp, "src", "a.txt"))]: {
          v: "v-seen",
          s: null,
          t: 1,
        },
      }),
    );
    mocks.callTool.mockImplementation((name: string, args: any) => {
      if (args.action === "plan") return plan("stored")(name, args);
      return Promise.resolve({
        workspace: { id: WS },
        files: [{ path: "a.txt", status: "saved", version_id: "v-new" }],
      });
    });
    await run(["drive", "push", path.join(tmp, "src", "a.txt")]);
    let commit = mocks.callTool.mock.calls.find(
      (c) => c[1].action === "commit",
    )?.[1];
    expect(commit.files[0].base_version_id).toBe("v-seen");
    const seen = JSON.parse(
      fs.readFileSync(
        path.join(
          process.env.VIDEODRAFT_CONFIG_DIR as string,
          "drive-seen.json",
        ),
        "utf8",
      ),
    );
    expect(seen[seenKey(WS, "a.txt", path.join(tmp, "src", "a.txt"))].v).toBe(
      "v-new",
    );

    mocks.callTool.mockClear();
    stdout = [];
    await run(["drive", "push", "--force", path.join(tmp, "src", "a.txt")]);
    commit = mocks.callTool.mock.calls.find(
      (c) => c[1].action === "commit",
    )?.[1];
    expect(commit.files[0].on_conflict).toBe("overwrite");
    expect(commit.files[0].base_version_id).toBeUndefined();
  });

  it("skips unchanged files without committing, and reports refusals with a failing exit", async () => {
    write("same.txt", "same");
    write("big.bin", "x");
    mocks.callTool.mockImplementation((_name: string, args: any) =>
      Promise.resolve({
        workspace: { id: WS, name: "Personal", personal: true },
        files: args.files.map((f: any) =>
          f.path === "same.txt"
            ? { path: f.path, status: "unchanged", version_id: "v1" }
            : {
                path: f.path,
                status: "over_limit",
                error: "Not enough storage",
              },
        ),
      }),
    );
    const prev = process.exitCode;
    const r = await run([
      "drive",
      "push",
      path.join(tmp, "src", "same.txt"),
      path.join(tmp, "src", "big.bin"),
    ]);
    expect(r.unchanged).toBe(1);
    expect(r.problems).toEqual([
      { path: "big.bin", status: "over_limit", error: "Not enough storage" },
    ]);
    expect(
      mocks.callTool.mock.calls.some((c) => c[1].action === "commit"),
    ).toBe(false);
    expect(process.exitCode).toBe(1);
    process.exitCode = prev;
  });

  it("reports a file Google refuses, drops its upload, and still commits the others", async () => {
    write("good.txt", "good");
    write("bad.txt", "bad");
    mocks.callTool.mockImplementation((_name: string, args: any) => {
      if (args.action === "plan")
        return Promise.resolve({
          workspace: { id: WS, name: "Personal", personal: true },
          files: args.files.map((f: any) => ({
            path: f.path,
            status: "upload",
            upload_id: `u-${f.path}`,
            upload_url: `https://storage.test/${f.path}`,
          })),
        });
      if (args.action === "cancel") return Promise.resolve({ cancelled: 1 });
      return Promise.resolve({
        workspace: { id: WS },
        files: args.files.map((f: any) => ({
          path: f.path,
          status: "saved",
          version_id: `v-${f.path}`,
        })),
      });
    });
    // Google's final check refuses bad.txt, the way it refuses bytes that don't match their hash.
    vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string) =>
      url.endsWith("bad.txt")
        ? new Response("checksum mismatch", { status: 400 })
        : new Response("", { status: 200 })) as unknown as typeof fetch);
    const prev = process.exitCode;
    const r = await run([
      "drive",
      "push",
      path.join(tmp, "src", "good.txt"),
      path.join(tmp, "src", "bad.txt"),
    ]);
    const calls = mocks.callTool.mock.calls.map((c) => c[1]);
    // Dropped, so the next push gets a fresh upload instead of this refused one back.
    expect(calls.filter((a) => a.action === "cancel")).toEqual([
      expect.objectContaining({ upload_id: "u-bad.txt", workspace: WS }),
    ]);
    expect(
      calls.find((a) => a.action === "commit").files.map((f: any) => f.path),
    ).toEqual(["good.txt"]);
    expect(r.saved).toBe(1);
    expect(r.problems).toEqual([
      expect.objectContaining({ path: "bad.txt", status: "failed" }),
    ]);
    expect(process.exitCode).toBe(1);
    process.exitCode = prev;
  });

  it("reports a name Drive would change, and any file Drive gives no answer for, never skipping silently", async () => {
    write(" Take 1.mov", "spaced");
    write("ok.txt", "fine");
    write("odd.txt", "odd");
    mocks.callTool.mockImplementation((_name: string, args: any) => {
      if (args.action === "plan")
        return Promise.resolve({
          workspace: { id: WS, name: "Personal", personal: true },
          // A server that answers for odd.txt under another path.
          files: args.files.map((f: any) => ({
            path: f.path === "odd.txt" ? "renamed.txt" : f.path,
            status: "stored",
            upload_id: `u-${f.path}`,
          })),
        });
      return Promise.resolve({
        workspace: { id: WS },
        files: args.files.map((f: any) => ({
          path: f.path,
          status: "saved",
          version_id: `v-${f.path}`,
        })),
      });
    });
    const prev = process.exitCode;
    try {
      const r = await run([
        "drive",
        "push",
        path.join(tmp, "src", " Take 1.mov"),
        path.join(tmp, "src", "ok.txt"),
        path.join(tmp, "src", "odd.txt"),
      ]);
      const planned = mocks.callTool.mock.calls.find(
        (c) => c[1].action === "plan",
      )?.[1];
      expect(planned.files.map((f: any) => f.path)).toEqual([
        "ok.txt",
        "odd.txt",
      ]);
      expect(r).toMatchObject({ files: 3, saved: 1 });
      expect(r.problems).toEqual([
        {
          path: " Take 1.mov",
          status: "refused",
          error: expect.stringContaining("starts or ends with a space"),
        },
        {
          path: "odd.txt",
          status: "failed",
          error: expect.stringContaining("didn't answer"),
        },
      ]);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = prev;
    }
  });

  it("reports exactly the file Drive didn't confirm, matching answers by the path asked for", async () => {
    write("a.txt", "a");
    write("b.txt", "b");
    write("c.txt", "c");
    mocks.callTool.mockImplementation((_name: string, args: any) => {
      if (args.action === "plan")
        return Promise.resolve({
          workspace: { id: WS, name: "Personal", personal: true },
          files: args.files.map((f: any) => ({
            path: f.path,
            status: "stored",
            upload_id: `u-${f.path}`,
          })),
        });
      // a.txt saved, b.txt left out, c.txt saved as a conflict copy under another name.
      return Promise.resolve({
        workspace: { id: WS },
        files: [
          {
            path: "a.txt",
            requested_path: "a.txt",
            status: "saved",
            version_id: "v-a",
          },
          {
            path: "c (conflict).txt",
            requested_path: "c.txt",
            status: "conflict_copy",
            version_id: "v-c",
          },
        ],
      });
    });
    const prev = process.exitCode;
    try {
      const r = await run([
        "drive",
        "push",
        path.join(tmp, "src", "a.txt"),
        path.join(tmp, "src", "b.txt"),
        path.join(tmp, "src", "c.txt"),
      ]);
      expect(r.saved).toBe(1);
      expect(r.conflict_copies).toHaveLength(1);
      expect(r.problems).toEqual([
        {
          path: "b.txt",
          status: "failed",
          error: expect.stringContaining("didn't confirm"),
        },
      ]);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = prev;
    }
  });

  it("passes --workspace through to every call", async () => {
    write("a.txt", "x");
    mocks.callTool.mockImplementation((_n: string, args: any) =>
      Promise.resolve({
        workspace: { id: WS },
        files: args.files.map((f: any) => ({
          path: f.path,
          status: "unchanged",
          version_id: "v",
        })),
      }),
    );
    await run([
      "drive",
      "--workspace",
      "personal",
      "push",
      path.join(tmp, "src", "a.txt"),
    ]);
    expect(mocks.callTool.mock.calls[0]?.[1].workspace).toBe("personal");
  });
});

describe("drive pull", () => {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const workspace = { id: WS, name: "Personal", personal: true };
  let out: string;
  let fetched: string[];

  beforeEach(() => {
    out = path.join(tmp, "film");
    fetched = [];
  });

  /** Drive's folder Film holds `remote` (path inside Film -> content). A stubbed fetch serves each
   *  file's content, or what `serve` returns for it. */
  function driveHas(
    remote: Record<string, string>,
    serve?: (rel: string, content: string) => Response,
    treeExtra: Record<string, unknown> = {},
    opts: {
      noSha?: boolean;
      checksums?: (content: string) => Record<string, unknown>;
    } = {},
  ) {
    const items = Object.entries(remote).map(([rel, content], i) => ({
      kind: "file",
      id: `id-${i}`,
      name: path.posix.basename(rel),
      path: rel,
      size: Buffer.byteLength(content),
      // Browser uploads over 32 MiB have no SHA-256.
      sha256: opts.noSha ? null : sha(content),
      version_id: `v-${rel}`,
    }));
    // Google's checksums of the stored bytes, as drive_download returns them.
    const checksums =
      opts.checksums ??
      ((content: string) => ({
        md5: createHash("md5").update(content).digest("base64"),
        crc32c: null,
      }));
    mocks.callTool.mockImplementation((name: string, args: any) => {
      if (name === "drive_browse" && args.action === "stat")
        return Promise.resolve({
          workspace,
          item: { kind: "folder", name: "Film", path: "Film" },
        });
      if (name === "drive_browse" && args.action === "tree")
        return Promise.resolve({
          workspace,
          folder: { path: "Film" },
          items,
          ...treeExtra,
        });
      if (name === "drive_download")
        return Promise.resolve({
          workspace,
          files: args.items.map((i: any) => {
            const item = items.find((x) => x.id === i.id);
            return {
              id: i.id,
              url: `https://storage.test/${i.id}`,
              ...checksums(remote[item?.path ?? ""] ?? ""),
            };
          }),
        });
      return Promise.reject(new Error(`unexpected ${name}`));
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((async (url: string) => {
      const item = items.find((i) => url === `https://storage.test/${i.id}`);
      if (!item) throw new Error(`unexpected fetch ${url}`);
      fetched.push(item.path);
      const content = remote[item.path] as string;
      return serve ? serve(item.path, content) : new Response(content);
    }) as unknown as typeof fetch);
  }

  /** A response that sends `first`, then drops the connection. */
  function cutShort(first: string) {
    let sent = false;
    return new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          if (sent) return controller.error(new Error("connection reset"));
          sent = true;
          controller.enqueue(new TextEncoder().encode(first));
        },
      }),
    );
  }

  function put(rel: string, content: string) {
    const full = path.join(out, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }

  const read = (rel: string) => fs.readFileSync(path.join(out, rel), "utf8");
  const seenFile = () =>
    path.join(process.env.VIDEODRAFT_CONFIG_DIR as string, "drive-seen.json");
  /** The record for Drive's `p` as pulled into `out` (Film's files land directly in it). */
  const key = (p: string, into = out) =>
    seenKey(WS, p, path.join(into, ...p.replace(/^Film\//, "").split("/")));

  /** What this machine last pulled or pushed: Drive path -> that content. */
  function lastSynced(
    entries: Record<string, string>,
    version = () => "v-old",
  ) {
    fs.mkdirSync(path.dirname(seenFile()), { recursive: true });
    const seen = Object.entries(entries).map(([p, content]) => [
      key(p),
      { v: version(), s: sha(content), t: 1 },
    ]);
    fs.writeFileSync(seenFile(), JSON.stringify(Object.fromEntries(seen)));
  }

  it("skips files already here, downloads new ones, and replaces copies unchanged since the last pull", async () => {
    driveHas({ "same.txt": "same", "new.txt": "fresh", "sub/old.txt": "v2" });
    put("same.txt", "same");
    put("sub/old.txt", "v1");
    lastSynced({ "Film/sub/old.txt": "v1" });
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({
      files: 3,
      downloaded: 2,
      skipped: 1,
      out,
      kept_local: [],
      problems: [],
    });
    expect(fetched.sort()).toEqual(["new.txt", "sub/old.txt"]);
    expect(read("new.txt")).toBe("fresh");
    expect(read("sub/old.txt")).toBe("v2");
    // No temp files left next to them.
    expect(fs.readdirSync(out).sort()).toEqual(["new.txt", "same.txt", "sub"]);
    expect(fs.readdirSync(path.join(out, "sub"))).toEqual(["old.txt"]);
    const seen = JSON.parse(fs.readFileSync(seenFile(), "utf8"));
    expect(seen[key("Film/sub/old.txt")]).toMatchObject({
      v: "v-sub/old.txt",
      s: sha("v2"),
    });
    expect(seen[key("Film/new.txt")]).toMatchObject({
      v: "v-new.txt",
      s: sha("fresh"),
    });
  });

  it("reports a folder too big for one listing with a failing exit, after pulling what was listed", async () => {
    driveHas({ "a.txt": "a" }, undefined, { truncated: true, total: 20001 });
    const prev = process.exitCode;
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r.downloaded).toBe(1);
    expect(r.problems).toEqual([
      expect.objectContaining({ path: "Film", status: "truncated" }),
    ]);
    expect(r.problems[0].error).toMatch(/first 1 of 20001 entries/);
    expect(process.exitCode).toBe(1);
    process.exitCode = prev;
  });

  it("reports a local file in the way of a folder, and still pulls the rest", async () => {
    driveHas({ "assets/a.png": "a", "deep/er/c.txt": "c", "b.txt": "b" });
    put("assets", "a file, not a folder");
    put("deep", "another file");
    const prev = process.exitCode;
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r.downloaded).toBe(1);
    expect(read("b.txt")).toBe("b");
    expect(read("assets")).toBe("a file, not a folder");
    expect(read("deep")).toBe("another file");
    expect(fetched).toEqual(["b.txt"]);
    expect(r.problems).toEqual([
      expect.objectContaining({ path: "Film/assets/a.png", status: "failed" }),
      expect.objectContaining({
        path: "Film/deep/er/c.txt",
        status: "failed",
      }),
    ]);
    expect(r.problems[0].error).toContain(
      `${path.join(out, "assets")} needs to be a folder`,
    );
    expect(r.problems[1].error).toContain(
      `${path.join(out, "deep")} needs to be a folder`,
    );
    expect(process.exitCode).toBe(1);
    process.exitCode = prev;
  });

  it("pulls a big folder a page at a time", async () => {
    const remote = Object.fromEntries(
      Array.from({ length: 5 }, (_, i) => [`f${i}.txt`, `content ${i}`]),
    );
    driveHas(remote);
    const whole = mocks.callTool.getMockImplementation() as (
      name: string,
      args: any,
    ) => Promise<any>;
    const afters: unknown[] = [];
    mocks.callTool.mockImplementation(async (name: string, args: any) => {
      const r = await whole(name, args);
      if (name !== "drive_browse" || args.action !== "tree") return r;
      // Drive sends two entries a page here, each page after the path it was given.
      afters.push(args.after);
      const all = r.items as Array<{ path: string }>;
      const from = args.after
        ? all.findIndex((i) => i.path === args.after) + 1
        : 0;
      const items = all.slice(from, from + 2);
      const more = from + 2 < all.length;
      return {
        ...r,
        items,
        total: all.length,
        truncated: more,
        next_after: more ? items[items.length - 1]?.path : null,
      };
    });
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({ files: 5, downloaded: 5, problems: [] });
    expect(afters).toEqual([undefined, "f1.txt", "f3.txt"]);
    expect(read("f4.txt")).toBe("content 4");
  });

  /** Drive answering tree two entries a page, with the listing value `listing(call)` gives. */
  function pagedTree(listing: (call: number) => string, statId?: string) {
    const whole = mocks.callTool.getMockImplementation() as (
      name: string,
      args: any,
    ) => Promise<any>;
    const asked: Array<{ path?: string; folder_id?: string; after?: string }> =
      [];
    mocks.callTool.mockImplementation(async (name: string, args: any) => {
      const r = await whole(name, args);
      if (name === "drive_browse" && args.action === "stat" && statId)
        return { ...r, item: { ...r.item, id: statId } };
      if (name !== "drive_browse" || args.action !== "tree") return r;
      asked.push({
        path: args.path,
        folder_id: args.folder_id,
        after: args.after,
      });
      const all = r.items as Array<{ path: string }>;
      const from = args.after
        ? all.findIndex((i) => i.path === args.after) + 1
        : 0;
      const items = all.slice(from, from + 2);
      const more = from + 2 < all.length;
      return {
        ...r,
        folder: { id: "folder-1", path: "Film" },
        items,
        total: all.length,
        truncated: more,
        next_after: more ? items[items.length - 1]?.path : null,
        listing: listing(asked.length),
      };
    });
    return asked;
  }

  it("lists a folder again when it changes between pages, naming it by id after the first page", async () => {
    driveHas(
      Object.fromEntries(
        Array.from({ length: 5 }, (_, i) => [`f${i}.txt`, `content ${i}`]),
      ),
    );
    // Something below the folder changes after the first listing's second page.
    const asked = pagedTree((call) => (call <= 2 ? "before" : "after"));
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({ files: 5, downloaded: 5, problems: [] });
    const byId = { path: undefined, folder_id: "folder-1" };
    expect(asked).toEqual([
      { path: "Film", folder_id: undefined, after: undefined },
      { ...byId, after: "f1.txt" },
      { ...byId, after: "f3.txt" },
      // That page came from another state of the folder: start over, still by its id.
      { ...byId, after: undefined },
      { ...byId, after: "f1.txt" },
      { ...byId, after: "f3.txt" },
    ]);
  });

  it("pulls the folder its stat found, by id, on every page and every new try", async () => {
    driveHas(
      Object.fromEntries(
        Array.from({ length: 5 }, (_, i) => [`f${i}.txt`, `content ${i}`]),
      ),
    );
    // Film is renamed during the pull and another folder takes its path: a new try that looked
    // the path up again would pull that other folder.
    const asked = pagedTree(
      (call) => (call <= 2 ? "before" : "after"),
      "folder-A",
    );
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({ files: 5, downloaded: 5, problems: [] });
    expect(asked).toHaveLength(6);
    for (const a of asked)
      expect(a).toMatchObject({ path: undefined, folder_id: "folder-A" });
  });

  it("pulls nothing from a folder that keeps changing while it is listed", async () => {
    driveHas(
      Object.fromEntries(
        Array.from({ length: 5 }, (_, i) => [`f${i}.txt`, `content ${i}`]),
      ),
    );
    const asked = pagedTree((call) => `state ${call}`);
    await expect(run(["drive", "pull", "Film", "--out", out])).rejects.toThrow(
      /kept changing/,
    );
    expect(asked).toHaveLength(6);
    expect(
      mocks.callTool.mock.calls.some((c) => c[0] === "drive_download"),
    ).toBe(false);
    expect(fs.existsSync(path.join(out, "f0.txt"))).toBe(false);
  });

  it("keeps a local file that was edited, or that it never pulled, and reports it", async () => {
    driveHas({ "edited.txt": "theirs", "unknown.txt": "theirs too" });
    put("edited.txt", "mine");
    put("unknown.txt", "mine too");
    lastSynced({ "Film/edited.txt": "base" });
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({
      files: 2,
      downloaded: 0,
      skipped: 0,
      problems: [],
    });
    expect(r.kept_local).toEqual([
      path.join(out, "edited.txt"),
      path.join(out, "unknown.txt"),
    ]);
    expect(read("edited.txt")).toBe("mine");
    expect(read("unknown.txt")).toBe("mine too");
    expect(fetched).toEqual([]);
    expect(
      mocks.callTool.mock.calls.some((c) => c[0] === "drive_download"),
    ).toBe(false);
    // The record still holds what was last synced, so pushing the edit makes a conflict copy.
    const seen = JSON.parse(fs.readFileSync(seenFile(), "utf8"));
    expect(seen[key("Film/edited.txt")]).toEqual({
      v: "v-old",
      s: sha("base"),
      t: 1,
    });
  });

  it("replaces local edits with --overwrite", async () => {
    driveHas({ "edited.txt": "theirs", "unknown.txt": "theirs too" });
    put("edited.txt", "mine");
    put("unknown.txt", "mine too");
    lastSynced({ "Film/edited.txt": "base" });
    const r = await run(["drive", "pull", "Film", "--out", out, "--overwrite"]);
    expect(r).toMatchObject({
      files: 2,
      downloaded: 2,
      kept_local: [],
      problems: [],
    });
    expect(read("edited.txt")).toBe("theirs");
    expect(read("unknown.txt")).toBe("theirs too");
  });

  it("leaves local files as they were when a download fails or is cut off, with no temp file behind", async () => {
    driveHas(
      { "cut.txt": "the whole file", "new.txt": "fresh", "gone.txt": "gone" },
      (rel, content) =>
        rel === "gone.txt"
          ? new Response("unavailable", { status: 503 })
          : cutShort(content.slice(0, 4)),
    );
    put("cut.txt", "old");
    put("gone.txt", "old");
    lastSynced({ "Film/cut.txt": "old", "Film/gone.txt": "old" });
    const prev = process.exitCode;
    try {
      const r = await run(["drive", "pull", "Film", "--out", out]);
      expect(r).toMatchObject({ files: 3, downloaded: 0, kept_local: [] });
      expect(r.problems.map((p: any) => p.path).sort()).toEqual([
        "Film/cut.txt",
        "Film/gone.txt",
        "Film/new.txt",
      ]);
      expect(
        r.problems.every((p: any) => p.status === "failed" && p.error),
      ).toBe(true);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = prev;
    }
    expect(read("cut.txt")).toBe("old");
    expect(read("gone.txt")).toBe("old");
    expect(fs.readdirSync(out).sort()).toEqual(["cut.txt", "gone.txt"]);
    const seen = JSON.parse(fs.readFileSync(seenFile(), "utf8"));
    expect(seen[key("Film/cut.txt")].s).toBe(sha("old"));
  });

  it("rejects a download whose bytes don't match Drive's SHA-256", async () => {
    // Same length, other bytes: only the SHA-256 can tell.
    driveHas({ "a.txt": "right" }, () => new Response("wrong"));
    put("a.txt", "old");
    lastSynced({ "Film/a.txt": "old" });
    const prev = process.exitCode;
    try {
      const r = await run(["drive", "pull", "Film", "--out", out]);
      expect(r.downloaded).toBe(0);
      expect(r.problems).toEqual([
        {
          path: "Film/a.txt",
          status: "failed",
          error: expect.stringContaining("SHA-256"),
        },
      ]);
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = prev;
    }
    expect(read("a.txt")).toBe("old");
    expect(fs.readdirSync(out)).toEqual(["a.txt"]);
  });

  it("keeps a local file that appears or changes while its replacement downloads", async () => {
    driveHas({ "a.txt": "theirs", "b.txt": "theirs" }, (rel, content) => {
      put(rel, "written during the pull");
      return new Response(content);
    });
    put("a.txt", "old");
    lastSynced({ "Film/a.txt": "old" });
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({ files: 2, downloaded: 0, problems: [] });
    expect(r.kept_local.sort()).toEqual([
      path.join(out, "a.txt"),
      path.join(out, "b.txt"),
    ]);
    expect(read("a.txt")).toBe("written during the pull");
    expect(read("b.txt")).toBe("written during the pull");
    expect(fs.readdirSync(out).sort()).toEqual(["a.txt", "b.txt"]);
  });

  it("keeps a local file replaced or rewritten during the download, even with the same size and date", async () => {
    const when = new Date("2026-01-02T03:04:05Z");
    driveHas({ "a.txt": "theirs", "b.txt": "theirs" }, (rel, content) => {
      const full = path.join(out, rel);
      if (rel === "a.txt") {
        // Another file of the same size moved into its place, with the same date.
        const other = path.join(tmp, "other.txt");
        fs.writeFileSync(other, "new");
        fs.utimesSync(other, when, when);
        fs.renameSync(other, full);
      } else {
        // Rewritten in place, its date set back.
        fs.writeFileSync(full, "new");
        fs.utimesSync(full, when, when);
      }
      return new Response(content);
    });
    put("a.txt", "old");
    put("b.txt", "old");
    for (const rel of ["a.txt", "b.txt"])
      fs.utimesSync(path.join(out, rel), when, when);
    lastSynced({ "Film/a.txt": "old", "Film/b.txt": "old" });
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({ files: 2, downloaded: 0, problems: [] });
    expect(r.kept_local.sort()).toEqual([
      path.join(out, "a.txt"),
      path.join(out, "b.txt"),
    ]);
    expect(read("a.txt")).toBe("new");
    expect(read("b.txt")).toBe("new");
  });

  it("checks a file Drive has no SHA-256 for against Google's MD5, else its CRC32C", async () => {
    const prev = process.exitCode;
    try {
      // One byte off, same length: a big browser upload is checked all the same.
      for (const checksums of [
        undefined,
        (content: string) => ({
          md5: null,
          crc32c: crc32cBase64(crc32c(new TextEncoder().encode(content))),
        }),
      ]) {
        stdout.length = 0;
        driveHas(
          { "big.mov": "right" },
          () => new Response("wrohg"),
          {},
          { noSha: true, checksums },
        );
        put("big.mov", "old");
        lastSynced({ "Film/big.mov": "old" });
        const r = await run(["drive", "pull", "Film", "--out", out]);
        expect(r.downloaded).toBe(0);
        expect(r.problems).toEqual([
          {
            path: "Film/big.mov",
            status: "failed",
            error: expect.stringMatching(checksums ? /CRC32C/ : /MD5/),
          },
        ]);
        expect(read("big.mov")).toBe("old");
      }
      stdout.length = 0;
      driveHas({ "big.mov": "right" }, undefined, {}, { noSha: true });
      const r = await run(["drive", "pull", "Film", "--out", out]);
      expect(r).toMatchObject({ downloaded: 1, problems: [] });
      expect(read("big.mov")).toBe("right");
    } finally {
      process.exitCode = prev;
    }
  });

  it("doesn't download again a file it holds at this version, even without a SHA-256", async () => {
    driveHas(
      { "big.mov": "same", "other.mov": "theirs" },
      undefined,
      {},
      { noSha: true },
    );
    put("big.mov", "same");
    put("other.mov", "old");
    // big.mov was pulled at Drive's current version; other.mov at an older one.
    const versions = ["v-big.mov", "v-old"];
    lastSynced(
      { "Film/big.mov": "same", "Film/other.mov": "old" },
      () => versions.shift() as string,
    );
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({
      files: 2,
      downloaded: 1,
      skipped: 1,
      kept_local: [],
      problems: [],
    });
    expect(fetched).toEqual(["other.mov"]);
    expect(read("other.mov")).toBe("theirs");
  });

  it("never writes through a folder that is a symbolic link, even with --overwrite", async () => {
    driveHas({ "linked/a.txt": "drive", "real/b.txt": "fine" });
    const outside = path.join(tmp, "outside");
    fs.mkdirSync(outside, { recursive: true });
    fs.mkdirSync(out, { recursive: true });
    fs.symlinkSync(outside, path.join(out, "linked"));
    const prev = process.exitCode;
    try {
      for (const args of [[], ["--overwrite"]]) {
        stdout.length = 0;
        const r = await run(["drive", "pull", "Film", "--out", out, ...args]);
        expect(r.problems).toEqual([
          {
            path: "Film/linked/a.txt",
            status: "failed",
            error: expect.stringContaining("symbolic link"),
          },
        ]);
        expect(process.exitCode).toBe(1);
      }
    } finally {
      process.exitCode = prev;
    }
    expect(fs.readdirSync(outside)).toEqual([]);
    expect(read("real/b.txt")).toBe("fine");
    expect(fetched).toEqual(["real/b.txt"]);
  });

  it("keeps a symbolic link there, even a broken one, unless --overwrite", async () => {
    driveHas({ "broken.txt": "drive", "linked.txt": "drive too" });
    fs.mkdirSync(out, { recursive: true });
    const target = path.join(tmp, "elsewhere.txt");
    fs.writeFileSync(target, "outside");
    fs.symlinkSync(path.join(tmp, "missing.txt"), path.join(out, "broken.txt"));
    fs.symlinkSync(target, path.join(out, "linked.txt"));
    lastSynced({ "Film/linked.txt": "outside" });
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({ files: 2, downloaded: 0, problems: [] });
    expect(r.kept_local.sort()).toEqual([
      path.join(out, "broken.txt"),
      path.join(out, "linked.txt"),
    ]);
    expect(fs.lstatSync(path.join(out, "broken.txt")).isSymbolicLink()).toBe(
      true,
    );
    expect(fs.lstatSync(path.join(out, "linked.txt")).isSymbolicLink()).toBe(
      true,
    );
    expect(fetched).toEqual([]);

    // --overwrite replaces the links themselves, never writing through them.
    stdout.length = 0;
    const o = await run(["drive", "pull", "Film", "--out", out, "--overwrite"]);
    expect(o).toMatchObject({ downloaded: 2, kept_local: [], problems: [] });
    expect(fs.lstatSync(path.join(out, "broken.txt")).isFile()).toBe(true);
    expect(read("broken.txt")).toBe("drive");
    expect(read("linked.txt")).toBe("drive too");
    expect(fs.readFileSync(target, "utf8")).toBe("outside");
    expect(fs.existsSync(path.join(tmp, "missing.txt"))).toBe(false);
  });

  it("keeps a local copy of another Drive file whose name only looks the same", async () => {
    // Drive keeps "İ" and "i" + U+0307 apart; both files are pulled into one local folder.
    const files: Record<string, string> = {
      "İ/clip.mov": "first",
      "i\u0307/clip.mov": "second",
    };
    mocks.callTool.mockImplementation((name: string, args: any) => {
      if (name === "drive_browse" && args.action === "stat") {
        const content = files[args.path] as string;
        return Promise.resolve({
          workspace,
          item: {
            kind: "file",
            id: args.path,
            name: "clip.mov",
            path: args.path,
            size: Buffer.byteLength(content),
            sha256: sha(content),
            version_id: `v-${args.path}`,
          },
        });
      }
      if (name === "drive_download")
        return Promise.resolve({
          workspace,
          files: args.items.map((i: any) => ({
            id: i.id,
            url: `https://storage.test/${encodeURIComponent(i.id)}`,
          })),
        });
      return Promise.reject(new Error(`unexpected ${name}`));
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(
      (async (url: string) =>
        new Response(
          files[decodeURIComponent(url.replace("https://storage.test/", ""))],
        )) as unknown as typeof fetch,
    );
    await run(["drive", "pull", "İ/clip.mov", "--out", out]);
    expect(read("clip.mov")).toBe("first");
    stdout.length = 0;
    const r = await run(["drive", "pull", "i\u0307/clip.mov", "--out", out]);
    expect(r).toMatchObject({ downloaded: 0, problems: [] });
    expect(r.kept_local).toEqual([path.join(out, "clip.mov")]);
    expect(read("clip.mov")).toBe("first");
    // Names Drive does treat as one keep one record.
    expect(foldName("ΟΔΟΣ/İ.mov")).toBe("οδοσ/i.mov");
    expect(seenKey(WS, "ΟΔΟΣ/a", out)).toBe(seenKey(WS, "οδοσ/a", out));
  });

  it("keeps one record per local copy: a pull into one folder never moves another copy's base", async () => {
    // Folder A last synced Film/x.txt at v-a and was edited since; Drive moved on to v-x.txt.
    const a = path.join(tmp, "a", "Film");
    fs.mkdirSync(a, { recursive: true });
    fs.writeFileSync(path.join(a, "x.txt"), "edited in A");
    fs.mkdirSync(path.dirname(seenFile()), { recursive: true });
    fs.writeFileSync(
      seenFile(),
      JSON.stringify({
        [key("Film/x.txt", a)]: { v: "v-a", s: sha("base"), t: 1 },
      }),
    );
    // Pulling into another folder records Drive's version for that copy only.
    driveHas({ "x.txt": "theirs" });
    const r = await run(["drive", "pull", "Film", "--out", out]);
    expect(r).toMatchObject({ downloaded: 1, problems: [] });
    let seen = JSON.parse(fs.readFileSync(seenFile(), "utf8"));
    expect(seen[key("Film/x.txt")].v).toBe("v-x.txt");
    expect(seen[key("Film/x.txt", a)].v).toBe("v-a");

    // Pushing A's edit still sends A's base: a conflict copy, never a silent overwrite.
    mocks.callTool.mockReset();
    mocks.callTool.mockImplementation((_n: string, args: any) =>
      Promise.resolve(
        args.action === "plan"
          ? {
              workspace,
              files: args.files.map((f: any) => ({
                path: f.path,
                status: "stored",
                upload_id: "u-1",
              })),
            }
          : {
              workspace,
              files: [
                {
                  path: "Film/x (conflict).txt",
                  requested_path: "Film/x.txt",
                  status: "conflict_copy",
                  version_id: "v-copy",
                },
              ],
            },
      ),
    );
    stdout.length = 0;
    await run(["drive", "push", a]);
    const commit = mocks.callTool.mock.calls.find(
      (c) => c[1].action === "commit",
    )?.[1];
    expect(commit.files[0]).toMatchObject({
      path: "Film/x.txt",
      base_version_id: "v-a",
    });
    seen = JSON.parse(fs.readFileSync(seenFile(), "utf8"));
    expect(seen[key("Film/x.txt", a)].v).toBe("v-a");
    // The conflict copy has no local file yet; a pull records it when it brings it.
    expect(seen[key("Film/x (conflict).txt", a)]).toBeUndefined();
  });

  it("keys records by the file as the system names it, never by a normalized spelling", () => {
    // Folders whose names differ only in how an accent is encoded are two folders on Linux.
    const nfc = path.join(tmp, "Caf\u00e9", "a.txt");
    const nfd = path.join(tmp, "Cafe\u0301", "a.txt");
    expect(seenKey(WS, "a.txt", nfc)).not.toBe(seenKey(WS, "a.txt", nfd));
    if (process.platform !== "darwin") return;
    // A Mac ignores case and accent encoding: one file, whatever the spelling, has one record.
    fs.mkdirSync(path.dirname(nfd), { recursive: true });
    fs.writeFileSync(nfd, "x");
    expect(seenKey(WS, "a.txt", nfc)).toBe(seenKey(WS, "a.txt", nfd));
    expect(seenKey(WS, "a.txt", nfc.replace("a.txt", "A.TXT"))).toBe(
      seenKey(WS, "a.txt", nfd),
    );
  });
});

describe("drive ls", () => {
  const workspace = { id: WS, name: "Personal", personal: true };
  const entries = (prefix: string, n: number, from = 0) =>
    Array.from({ length: n }, (_, i) => ({
      kind: "file",
      id: `${prefix}-${from + i}`,
      name: `${prefix}-${from + i}.txt`,
      size: 1,
    }));

  it("lists every page of a big folder, naming it by id after the first page", async () => {
    const folder = { id: "folder-1", path: "Film" };
    mocks.callTool.mockImplementation((name: string, args: any) => {
      if (name === "drive_browse" && args.action === "list" && !args.offset)
        return Promise.resolve({
          workspace,
          folder,
          items: entries("a", 1000),
          next_offset: 1000,
        });
      if (
        name === "drive_browse" &&
        args.action === "list" &&
        args.offset === 1000 &&
        args.folder_id === "folder-1" &&
        args.path === undefined
      )
        return Promise.resolve({
          workspace,
          folder,
          items: entries("a", 5, 1000),
          next_offset: null,
        });
      return Promise.reject(new Error(`unexpected ${JSON.stringify(args)}`));
    });
    const r = await run(["drive", "ls", "Film"]);
    expect(r.items).toHaveLength(1005);
    expect(r.items[1004].id).toBe("a-1004");
    expect(r.next_offset).toBeNull();
    expect(mocks.callTool).toHaveBeenCalledTimes(2);
    expect(mocks.callTool.mock.calls[0]?.[1]).toMatchObject({
      action: "list",
      path: "Film",
      limit: 1000,
    });
  });

  it("lists every page of the trash", async () => {
    mocks.callTool.mockImplementation((name: string, args: any) => {
      if (name !== "drive_browse" || args.action !== "trash_list")
        return Promise.reject(new Error(`unexpected ${name}`));
      return Promise.resolve(
        args.offset === 1000
          ? { workspace, trash: true, items: entries("t", 2, 1000) }
          : {
              workspace,
              trash: true,
              items: entries("t", 1000),
              next_offset: 1000,
            },
      );
    });
    const r = await run(["drive", "ls", "--trash"]);
    expect(r.items).toHaveLength(1002);
    expect(mocks.callTool.mock.calls.map((c) => c[1].offset)).toEqual([
      undefined,
      1000,
    ]);
  });
});

describe("drive share", () => {
  it("names the workspace by id, so a personal link never opens a team's Drive", async () => {
    mocks.callTool.mockImplementation((name: string, args: any) =>
      name === "drive_browse" && args.action === "stat"
        ? Promise.resolve({
            workspace: { id: WS, name: "Personal", personal: true },
            item: { kind: "file", name: "take.mov", path: "Film/take.mov" },
          })
        : Promise.reject(new Error(`unexpected ${name}`)),
    );
    const r = await run([
      "drive",
      "--workspace",
      "personal",
      "share",
      "Film/take.mov",
    ]);
    expect(mocks.callTool.mock.calls[0]?.[1]).toMatchObject({
      action: "stat",
      path: "Film/take.mov",
      workspace: "personal",
    });
    const url = new URL(r.url);
    expect(url.pathname).toBe("/drive");
    expect(url.searchParams.get("workspace")).toBe(WS);
    // The page lists folders: a file opens in its folder.
    expect(url.searchParams.get("path")).toBe("Film");
  });
});
