import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { afterEach, beforeEach } from "vitest";
import {
  downloadUrl,
  extFromUrl,
  previewPathFor,
  renderTemplate,
  resetPreviewCdnBreakerForTests,
  savedLine,
  shouldWritePreview,
  writePreview,
} from "../src/core/download.js";
import { crc32c, crc32cBase64 } from "../src/core/crc32c.js";

describe("extFromUrl", () => {
  it("reads the extension from the URL path", () => {
    expect(extFromUrl("https://cdn.test/u/img/abc.png")).toBe("png");
    expect(extFromUrl("https://cdn.test/u/vid/abc.mp4?token=x")).toBe("mp4");
  });
  it("falls back when there is no extension", () => {
    expect(extFromUrl("https://cdn.test/u/abc")).toBe("bin");
    expect(extFromUrl("not a url", "png")).toBe("png");
  });
});

describe("renderTemplate", () => {
  it("substitutes placeholders", () => {
    expect(renderTemplate("./out/{job_id}_{index}.{ext}", { job_id: "j1", index: 2, ext: "png" })).toBe(
      "./out/j1_2.png",
    );
    expect(renderTemplate("{name}.{ext}", { name: "music", index: 0, ext: "mp3" })).toBe("music.mp3");
  });

  it("treats a no-placeholder, no-extension value as a directory", () => {
    // renderTemplate uses path.join here, so the separator is OS-specific —
    // compare with path.join, not a hard-coded POSIX slash (CI runs Windows).
    expect(renderTemplate("./outputs", { job_id: "j1", index: 0, ext: "png" })).toBe(
      path.join("outputs", "j1_0.png"),
    );
  });

  it("suffixes the index on concrete filenames for multi-output jobs", () => {
    expect(renderTemplate("final.mp4", { job_id: "j", index: 0, ext: "mp4" })).toBe("final.mp4");
    expect(renderTemplate("final.mp4", { job_id: "j", index: 1, ext: "mp4" })).toBe("final_1.mp4");
  });
});

describe("previews", () => {
  beforeEach(() => resetPreviewCdnBreakerForTests());

  it("targets a previews/ sibling, keeping the original extension so same-basename originals cannot collide", () => {
    expect(previewPathFor(path.join("media", "shot.png"))).toBe(
      path.join("media", "previews", "shot.png.jpg"),
    );
    expect(previewPathFor(path.join("media", "shot.png"), "webp")).toBe(
      path.join("media", "previews", "shot.png.webp"),
    );
    // The collision the flat scheme had: job.png and job.jpg previews differ.
    expect(previewPathFor(path.join("media", "job.png"))).not.toBe(
      previewPathFor(path.join("media", "job.jpg")),
    );
  });

  it("invalidates stale previews when the replacement no longer qualifies", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vd-preview-test-"));
    try {
      const original = path.join(tmpRoot, "shot.png");
      const previews = path.join(tmpRoot, "previews");
      fs.mkdirSync(previews, { recursive: true });
      for (const ext of ["jpg", "webp", "png"]) {
        fs.writeFileSync(path.join(previews, `shot.png.${ext}`), "stale");
      }
      // A small image now lives at the path → no new preview, stale ones gone.
      await expect(writePreview(original, "https://example.com/x.png", 100_000)).resolves.toBeUndefined();
      expect(fs.readdirSync(previews)).toEqual([]);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("previews only large images", () => {
    expect(shouldWritePreview("media/shot.png", 5_000_000)).toBe(true);
    expect(shouldWritePreview("media/shot.PNG", 5_000_000)).toBe(true);
    expect(shouldWritePreview("media/shot.png", 100_000)).toBe(false); // already small
    expect(shouldWritePreview("media/clip.mp4", 50_000_000)).toBe(false); // not an image
    expect(shouldWritePreview("media/anim.gif", 5_000_000)).toBe(false); // animation
  });

  it("writePreview is best-effort and never throws", async () => {
    // Non-image → skipped without touching the filesystem or network.
    await expect(writePreview("media/clip.mp4", "https://cdn.videodraft.ai/x.mp4", 50_000_000)).resolves.toBeUndefined();
    // Missing source file + failing fetch → undefined, no throw, no residue.
    // Rooted in a tmp dir: writePreview mkdirs previews/ before its routes run,
    // so a repo-relative path would leave a stray directory in the worktree.
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vd-preview-test-"));
    const failingFetch = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    try {
      await expect(
        writePreview(path.join(tmpRoot, "shot.png"), "https://cdn.videodraft.ai/x.png", 5_000_000, failingFetch),
      ).resolves.toBeUndefined();
      // The previews dir may exist, but no preview (or temp) file may.
      const previews = path.join(tmpRoot, "previews");
      const leftovers = fs.existsSync(previews) ? fs.readdirSync(previews) : [];
      expect(leftovers).toEqual([]);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("stops paying for the CDN route after consecutive failures", async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "vd-preview-test-"));
    try {
      let fetchCalls = 0;
      const failingFetch = (async () => {
        fetchCalls++;
        throw new Error("optimizer unreachable");
      }) as unknown as typeof fetch;
      // Missing sources force the CDN route (sips can't read them); the
      // breaker trips after 2 consecutive failures and skips the rest.
      for (let i = 0; i < 5; i++) {
        await writePreview(
          path.join(tmpRoot, `shot${i}.png`),
          "https://cdn.videodraft.ai/x.png",
          5_000_000,
          failingFetch,
        );
      }
      expect(fetchCalls).toBe(2);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it("savedLine points at the preview when one exists", () => {
    expect(savedLine({ url: "u", path: "media/shot.png", bytes: 9 })).toBe("saved media/shot.png");
    expect(
      savedLine({ url: "u", path: "media/shot.png", bytes: 9, preview: "media/previews/shot.jpg" }),
    ).toBe("saved media/shot.png (inspect via preview: media/previews/shot.jpg)");
  });
});

describe("downloadUrl", () => {
  const url = "https://cdn.test/u/vid/clip.mp4";
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");
  const serve = (body: string, status = 200) => (async () => new Response(body, { status })) as typeof fetch;
  /** Sends `first`, then drops the connection. */
  const cutShort = (first: string) =>
    (async () => {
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
    }) as typeof fetch;
  let dir: string;
  let dest: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "vd-download-test-"));
    dest = path.join(dir, "clip.mp4");
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it("saves the file and returns the same result as before", async () => {
    await expect(downloadUrl(url, dest, serve("MP4DATA"))).resolves.toEqual({ url, path: dest, bytes: 7 });
    expect(fs.readFileSync(dest, "utf8")).toBe("MP4DATA");
    expect(fs.readdirSync(dir)).toEqual(["clip.mp4"]);
  });

  it("keeps the file that was there when a download is cut off or refused, and leaves no temp file", async () => {
    fs.writeFileSync(dest, "good");
    await expect(downloadUrl(url, dest, cutShort("MP4"))).rejects.toThrow();
    await expect(downloadUrl(url, dest, serve("gone", 503))).rejects.toThrow("HTTP 503");
    expect(fs.readFileSync(dest, "utf8")).toBe("good");
    expect(fs.readdirSync(dir)).toEqual(["clip.mp4"]);
    // With nothing there before, nothing is there after.
    const fresh = path.join(dir, "fresh.mp4");
    await expect(downloadUrl(url, fresh, cutShort("MP4"))).rejects.toThrow();
    expect(fs.existsSync(fresh)).toBe(false);
    expect(fs.readdirSync(dir)).toEqual(["clip.mp4"]);
  });

  it("checks the size and SHA-256 it is given before anything lands", async () => {
    fs.writeFileSync(dest, "good");
    await expect(downloadUrl(url, dest, serve("short"), { size: 10 })).rejects.toThrow("5 bytes, expected 10");
    await expect(downloadUrl(url, dest, serve("wrong"), { size: 5, sha256: sha("right") })).rejects.toThrow("SHA-256");
    expect(fs.readFileSync(dest, "utf8")).toBe("good");
    expect(fs.readdirSync(dir)).toEqual(["clip.mp4"]);
    await expect(downloadUrl(url, dest, serve("right"), { size: 5, sha256: sha("right") })).resolves.toEqual({
      url,
      path: dest,
      bytes: 5,
      sha256: sha("right"),
    });
    expect(fs.readFileSync(dest, "utf8")).toBe("right");
    expect(fs.readdirSync(dir)).toEqual(["clip.mp4"]);
  });

  it("checks Google's MD5 when no SHA-256 is known, else its CRC32C", async () => {
    const md5 = (s: string) => createHash("md5").update(s).digest("base64");
    const crc = (s: string) => crc32cBase64(crc32c(new TextEncoder().encode(s)));
    fs.writeFileSync(dest, "good");
    await expect(downloadUrl(url, dest, serve("wrong"), { size: 5, sha256: null, md5: md5("right") })).rejects.toThrow(
      "MD5",
    );
    await expect(
      downloadUrl(url, dest, serve("wrong"), { size: 5, sha256: null, md5: null, crc32c: crc("right") }),
    ).rejects.toThrow("CRC32C");
    expect(fs.readFileSync(dest, "utf8")).toBe("good");
    expect(fs.readdirSync(dir)).toEqual(["clip.mp4"]);
    await downloadUrl(url, dest, serve("right"), { size: 5, md5: md5("right"), crc32c: crc("right") });
    expect(fs.readFileSync(dest, "utf8")).toBe("right");
    await downloadUrl(url, dest, serve("again"), { size: 5, crc32c: crc("again") });
    expect(fs.readFileSync(dest, "utf8")).toBe("again");
  });

  it("leaves the destination as it is when beforeReplace throws", async () => {
    fs.writeFileSync(dest, "good");
    const keep = () => {
      throw new Error("changed here");
    };
    await expect(downloadUrl(url, dest, serve("new"), { beforeReplace: keep })).rejects.toThrow("changed here");
    expect(fs.readFileSync(dest, "utf8")).toBe("good");
    expect(fs.readdirSync(dir)).toEqual(["clip.mp4"]);
  });

  it.skipIf(process.platform === "win32")("writes straight into a device, as before", async () => {
    await expect(downloadUrl(url, "/dev/null", serve("MP4DATA"))).resolves.toEqual({ url, path: "/dev/null", bytes: 0 });
  });

  it.skipIf(process.platform === "win32")("keeps the permissions of the file it replaces", async () => {
    fs.writeFileSync(dest, "old");
    fs.chmodSync(dest, 0o750);
    await downloadUrl(url, dest, serve("new"));
    expect(fs.readFileSync(dest, "utf8")).toBe("new");
    expect(fs.statSync(dest).mode & 0o777).toBe(0o750);
  });
});

describe("crc32c", () => {
  it("is Castagnoli, in Google's base64 form, and chains over chunks", () => {
    const text = (v: string) => new TextEncoder().encode(v);
    expect(crc32c(text("123456789"))).toBe(0xe3069283);
    expect(crc32cBase64(crc32c(text("123456789")))).toBe("4waSgw==");
    expect(crc32cBase64(crc32c(new Uint8Array(0)))).toBe("AAAAAA==");
    // RFC 3720 (iSCSI) B.4: 32 bytes of zeros, of ones, counting up and counting down.
    const ramp = (f: (i: number) => number) =>
      Uint8Array.from({ length: 32 }, (_, i) => f(i));
    expect(crc32c(new Uint8Array(32))).toBe(0x8a9136aa);
    expect(crc32c(new Uint8Array(32).fill(0xff))).toBe(0x62a8ab43);
    expect(crc32c(ramp((i) => i))).toBe(0x46dd794e);
    expect(crc32c(ramp((i) => 31 - i))).toBe(0x113fdb5c);
    const data = Uint8Array.from(
      { length: 1000 },
      (_, i) => (i * 7919 + 13) & 0xff,
    );
    for (const cut of [0, 1, 7, 8, 9, 500, 999, 1000])
      expect(crc32c(data.subarray(cut), crc32c(data.subarray(0, cut)))).toBe(
        crc32c(data),
      );
  });
});
