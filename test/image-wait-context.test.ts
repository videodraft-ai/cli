import { describe, expect, it } from "vitest";
import { imageWaitContext, type CommandContext } from "../src/cli/context.js";

function context(waitTimeout?: string, timeoutMs = 600_000): CommandContext {
  return {
    client: {} as CommandContext["client"],
    out: { json: true, color: false, isTTY: false } as CommandContext["out"],
    flags: waitTimeout === undefined ? {} : { waitTimeout },
    baseUrl: "https://example.test",
    intervalMs: 3_000,
    timeoutMs,
    adaptive: true,
  };
}

describe("imageWaitContext", () => {
  it("waits 20 minutes for an 8K image when --wait-timeout is not set", () => {
    expect(imageWaitContext(context(), "8K").timeoutMs).toBe(1_200_000);
    expect(imageWaitContext(context(), " 8k ").timeoutMs).toBe(1_200_000);
  });

  it("keeps the normal wait below 8K", () => {
    for (const resolution of [undefined, "1K", "2K", "4K", 8]) {
      const ctx = context();
      expect(imageWaitContext(ctx, resolution)).toBe(ctx);
    }
  });

  it("never overrides an explicit --wait-timeout", () => {
    const ctx = context("5m", 300_000);
    expect(imageWaitContext(ctx, "8K")).toBe(ctx);
  });
});
