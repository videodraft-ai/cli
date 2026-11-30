/**
 * Proxy check, run by hand on each Node version (it is not part of vitest):
 *   npx -y node@20.18.1 node_modules/tsx/dist/cli.mjs test/proxy/proxy-check.ts [--old]
 * Starts a target server and a CONNECT proxy on localhost, sets HTTPS_PROXY/HTTP_PROXY, configures
 * the CLI's fetch the way the CLI does at startup (--old: only the global dispatcher, as 0.44.3),
 * then runs the CLI's own code: an API call, a presigned PUT (content-length), a resumable chunked
 * upload and a download. Each must go through the proxy.
 */
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { configureProxy } from "../../src/core/proxy.js";
import { VideoDraftClient } from "../../src/core/rpc.js";
import { uploadFile } from "../../src/core/upload.js";
import { uploadResumable } from "../../src/core/resumable-upload.js";
import { downloadUrl } from "../../src/core/download.js";

const old = process.argv.includes("--old");
const results: Record<string, string> = {};
let tunnels = 0;
const stored = new Map<string, Buffer>();

const target = http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  const url = new URL(req.url ?? "/", "http://x");
  if (req.method === "POST" && url.pathname === "/api/mcp") {
    const msg = JSON.parse(body.toString() || "{}");
    const name = msg?.params?.name;
    const port = (target.address() as net.AddressInfo).port;
    const result =
      name === "create_media_upload"
        ? {
            upload_url: `http://target.test:${port}/put/media`,
            file_path: "u/media.png",
          }
        : name === "finalize_media_upload"
          ? { url: "https://cdn.test/u/media.png" }
          : { ok: true, echo: name };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          structuredContent: result,
          content: [{ type: "text", text: JSON.stringify(result) }],
        },
      }),
    );
    return;
  }
  if (req.method === "PUT" && url.pathname === "/put/media") {
    const declared = Number(req.headers["content-length"]);
    stored.set("media", body);
    res.writeHead(declared === body.length ? 200 : 400);
    res.end();
    return;
  }
  if (req.method === "PUT" && url.pathname === "/resumable") {
    // GCS resumable protocol: Content-Range bytes a-b/total; 308 until complete.
    const range = String(req.headers["content-range"] ?? "");
    const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(range);
    const prev = stored.get("resumable") ?? Buffer.alloc(0);
    const next = Buffer.concat([prev, body]);
    stored.set("resumable", next);
    if (m && Number(m[2]) + 1 < Number(m[3])) {
      res.writeHead(308, { range: `bytes=0-${next.length - 1}` });
      res.end();
    } else {
      res.writeHead(200);
      res.end("{}");
    }
    return;
  }
  if (req.method === "GET" && url.pathname === "/clip.mp4") {
    res.writeHead(200, { "content-type": "video/mp4", "content-length": "7" });
    res.end("MP4DATA");
    return;
  }
  res.writeHead(404);
  res.end();
});

// A CONNECT proxy (and absolute-form forwarding, should the agent use it).
const proxy = http.createServer((req, res) => {
  const u = new URL(req.url ?? "");
  tunnels++;
  const up = http.request(
    {
      host: u.hostname === "target.test" ? "127.0.0.1" : u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method: req.method,
      headers: req.headers,
    },
    (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    },
  );
  req.pipe(up);
});
proxy.on("connect", (req, socket, head) => {
  tunnels++;
  const [host, port] = String(req.url).split(":");
  // target.test resolves only here: a request that skips the proxy cannot reach the target.
  const up = net.connect(
    Number(port),
    host === "target.test" ? "127.0.0.1" : host,
    () => {
      socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      up.write(head);
      up.pipe(socket);
      socket.pipe(up);
    },
  );
  up.on("error", () => socket.destroy());
});

await new Promise<void>((r) => target.listen(0, "127.0.0.1", r));
await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
const tport = (target.address() as net.AddressInfo).port;
const pport = (proxy.address() as net.AddressInfo).port;
process.env.HTTPS_PROXY = process.env.HTTP_PROXY = `http://127.0.0.1:${pport}`;
process.env.NO_PROXY = "";
if (old) {
  const undici = await import("undici");
  undici.setGlobalDispatcher(new undici.EnvHttpProxyAgent());
} else {
  await configureProxy();
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vd-proxy-"));
const base = `http://target.test:${tport}`;
const client = new VideoDraftClient({
  baseUrl: base,
  tokenProvider: { getAccessToken: async () => "vd_test" },
});
async function step(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    // target.test only resolves inside the proxy, so success means the request went through it.
    results[name] = tunnels > 0 ? "ok (via proxy)" : "ok but NOT via proxy";
  } catch (e) {
    const err = e as Error & { cause?: { code?: string; message?: string } };
    results[name] =
      `FAILED: ${err.cause?.code ?? ""} ${err.cause?.message ?? err.message}`.trim();
  }
}
await step("api call", async () => {
  const r: any = await client.callTool("whoami", {});
  if (!r) throw new Error("no result");
});
const png = path.join(tmp, "a.png");
fs.writeFileSync(png, Buffer.alloc(300_000, 7));
await step("presigned PUT", async () => {
  await uploadFile(client, png);
  if (stored.get("media")?.length !== 300_000)
    throw new Error("bytes not stored");
});
const blend = path.join(tmp, "s.blend");
fs.writeFileSync(blend, Buffer.alloc(600_000, 3));
await step("resumable chunked upload", async () => {
  await uploadResumable(`${base}/resumable`, blend, { chunkBytes: 256 * 1024 });
  if (stored.get("resumable")?.length !== 600_000)
    throw new Error(`stored ${stored.get("resumable")?.length}`);
});
await step("download", async () => {
  const saved = await downloadUrl(
    `${base}/clip.mp4`,
    path.join(tmp, "clip.mp4"),
  );
  if (fs.readFileSync(saved.path, "utf8") !== "MP4DATA")
    throw new Error("bad bytes");
});
console.log(
  JSON.stringify({
    node: process.version,
    mode: old ? "0.44.3 (dispatcher only)" : "fixed",
    results,
  }),
);
target.close();
proxy.close();
process.exit(
  Object.values(results).every((v) => v.startsWith("ok (via proxy)")) ? 0 : 1,
);
