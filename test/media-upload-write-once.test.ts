import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { uploadFile } from "../src/core/upload.js";
import type { VideoDraftClient } from "../src/core/rpc.js";

describe("write-once media uploads", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "vd-write-once-"));
  });
  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const writeOnceServer = (maxBytes: number) =>
    vi.fn(async (tool: string) =>
      tool === "create_media_upload"
        ? {
            upload_url: "https://storage.test/media",
            file_path: "user/vid/uuid.mp4",
            write_once: true,
            max_bytes: maxBytes,
            headers: {
              "Content-Type": "video/mp4",
              "x-goog-content-length-range": `1,${maxBytes}`,
              "x-goog-if-generation-match": "0",
            },
          }
        : { url: "https://cdn.test/user/vid/uuid.mp4" },
    );

  it("asks for a write-once link and sends every signed header", async () => {
    const filename = path.join(root, "clip.mp4");
    fs.writeFileSync(filename, "video");
    const callTool = writeOnceServer(1000);
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
      expect(init?.headers).toEqual({
        "content-type": "video/mp4",
        "content-length": "5",
        "x-goog-content-length-range": "1,1000",
        "x-goog-if-generation-match": "0",
      });
      return new Response(null, { status: 200 });
    });
    const result = await uploadFile(
      { callTool } as unknown as VideoDraftClient,
      filename,
      { fetchImpl: fetcher as typeof fetch },
    );
    expect(callTool).toHaveBeenNthCalledWith(1, "create_media_upload", {
      filename: "clip.mp4",
      content_type: "video/mp4",
      write_once: true,
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(result.url).toBe("https://cdn.test/user/vid/uuid.mp4");
  });

  it("refuses a file over the server's limit before uploading it", async () => {
    const filename = path.join(root, "clip.mp4");
    fs.writeFileSync(filename, "video");
    const callTool = writeOnceServer(4);
    const fetcher = vi.fn();
    await expect(
      uploadFile({ callTool } as unknown as VideoDraftClient, filename, {
        fetchImpl: fetcher as typeof fetch,
      }),
    ).rejects.toThrow("at most 4 bytes");
    expect(fetcher).not.toHaveBeenCalled();
    expect(callTool).toHaveBeenCalledOnce();
  });
});
