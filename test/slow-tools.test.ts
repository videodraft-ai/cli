/**
 * generate_music answers when the song is done, and the server gives it up to
 * 800 seconds. Node's fetch stops waiting for a reply after 300, so the client
 * needs its own limit for that tool.
 */
import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoDraftClient } from "../src/core/rpc.js";

let server: http.Server;
let baseUrl: string;
let replyAfterMs = 0;
const auth: string[] = [];

beforeEach(async () => {
  auth.length = 0;
  replyAfterMs = 0;
  server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      auth.push(String(request.headers.authorization));
      const { id, params } = JSON.parse(body);
      const result = {
        content: [
          { type: "text", text: JSON.stringify({ tool: params.name }) },
        ],
      };
      setTimeout(
        () => response.end(JSON.stringify({ jsonrpc: "2.0", id, result })),
        replyAfterMs,
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  const undici = await import("undici");
  undici.setGlobalDispatcher(new undici.Agent());
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

const client = (options: object = {}) =>
  new VideoDraftClient({
    baseUrl,
    tokenProvider: { getAccessToken: async () => "vd_mcp_test" },
    ...options,
  });

describe("tools that answer when the work is done", () => {
  it("outlast the reply limit that stops every other request", async () => {
    // Node's 300 seconds, shortened. undici looks at it about once a second.
    const undici = await import("undici");
    undici.setGlobalDispatcher(new undici.Agent({ headersTimeout: 100 }));
    replyAfterMs = 2_500;
    await expect(client().callTool("get_model_costs")).rejects.toThrow(
      "fetch failed",
    );
    await expect(client().callTool("generate_music")).resolves.toEqual({
      tool: "generate_music",
    });
    expect(auth).toEqual(["Bearer vd_mcp_test", "Bearer vd_mcp_test"]);
  });

  it("wait a little longer than the server's 800 seconds", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    await client().callTool("generate_music");
    expect(limit.mock.lastCall![0]).toBeGreaterThan(800_000);
    expect(limit.mock.lastCall![0]).toBeLessThan(900_000);
    await client().callTool("check_generation_status");
    expect(limit.mock.lastCall![0]).toBe(300_000);
  });

  it("keep a limit the caller chose, and the caller's own fetch", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    await client({ requestTimeoutMs: 5_000 }).callTool("generate_music");
    expect(limit.mock.lastCall![0]).toBe(5_000);
    const fetchImpl = vi.fn(async () =>
      Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: { content: [{ type: "text", text: "{}" }] },
      }),
    );
    await client({ fetchImpl }).callTool("generate_music");
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it("still go through the proxy the environment names", async () => {
    const seen: string[] = [];
    const proxy = http.createServer((request, response) => {
      seen.push(String(request.url));
      response.writeHead(503).end();
    });
    proxy.on("connect", (request, socket) => {
      seen.push(`CONNECT ${request.url}`);
      socket.end("HTTP/1.1 503 Busy\r\n\r\n");
    });
    await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));
    try {
      const { port } = proxy.address() as AddressInfo;
      vi.stubEnv("HTTP_PROXY", `http://127.0.0.1:${port}`);
      vi.stubEnv("NO_PROXY", "");
      vi.stubEnv("no_proxy", "");
      await expect(client().callTool("generate_music")).rejects.toThrow();
      expect(seen).toHaveLength(1);
      expect(seen[0]).toContain(new URL(baseUrl).host);
      expect(auth).toEqual([]);
    } finally {
      proxy.closeAllConnections();
      await new Promise((done) => proxy.close(done));
    }
  });
});
