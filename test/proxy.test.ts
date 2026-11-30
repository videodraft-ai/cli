import { afterEach, describe, expect, it } from "vitest";
import { configureProxy, proxyConfigured } from "../src/core/proxy.js";

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});

describe("proxy support", () => {
  it("does nothing without a proxy variable: Node's own fetch stays", async () => {
    expect(proxyConfigured({})).toBe(false);
    expect(proxyConfigured({ NO_PROXY: "localhost" })).toBe(false);
    expect(await configureProxy({})).toBe(false);
    expect(globalThis.fetch).toBe(original);
  });

  it("with a proxy variable, routes fetch through undici's own fetch and agent", async () => {
    for (const key of [
      "HTTPS_PROXY",
      "HTTP_PROXY",
      "https_proxy",
      "http_proxy",
    ]) {
      expect(proxyConfigured({ [key]: "http://127.0.0.1:3128" })).toBe(true);
    }
    expect(await configureProxy({ HTTPS_PROXY: "http://127.0.0.1:3128" })).toBe(
      true,
    );
    const undici = await import("undici");
    expect(globalThis.fetch).toBe(undici.fetch);
    // Put the default dispatcher back for the rest of the suite.
    undici.setGlobalDispatcher(new undici.Agent());
  });
});
