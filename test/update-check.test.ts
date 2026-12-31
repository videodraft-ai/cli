import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  isNewer,
  maybeSayUpdate,
  newerVersion,
  updateCommand,
  updateWords,
} from "../src/cli/update-check.js";
import { readConfig, updateConfig } from "../src/core/config.js";
import { VERSION } from "../src/version.js";

const DAY = 24 * 60 * 60 * 1000;
const NPM = "/usr/local/lib/node_modules/videodraft/dist/index.js";
let home: string;
let asked: ReturnType<typeof vi.fn>;
let said: string;
const terminal = Object.getOwnPropertyDescriptor(process.stderr, "isTTY");
const isAtTerminal = (is: boolean) =>
  Object.defineProperty(process.stderr, "isTTY", {
    value: is,
    configurable: true,
  });
const npmSays = (version: unknown) =>
  asked.mockImplementation(async () => Response.json({ version }));

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "vd-update-"));
  vi.stubEnv("VIDEODRAFT_CONFIG_DIR", home);
  for (const name of ["CI", "DO_NOT_TRACK", "VIDEODRAFT_NO_UPDATE_CHECK"])
    vi.stubEnv(name, "");
  asked = vi.fn();
  vi.stubGlobal("fetch", asked);
  npmSays("99.0.0");
  said = "";
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    said += String(chunk);
    return true;
  });
  isAtTerminal(false);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (terminal) Object.defineProperty(process.stderr, "isTTY", terminal);
  else Reflect.deleteProperty(process.stderr, "isTTY");
  fs.rmSync(home, { recursive: true, force: true });
});

describe("a newer version", () => {
  it("is one with a larger number", () => {
    expect(isNewer("0.55.0", "0.54.9")).toBe(true);
    expect(isNewer("0.54.0", "0.54.0")).toBe(false);
    expect(isNewer("0.9.0", "0.54.0")).toBe(false);
  });

  it("is installed the way this one was", () => {
    for (const [at, command] of [
      [NPM, "npm install -g videodraft@latest"],
      [
        "C:\\Users\\m\\AppData\\Roaming\\npm\\node_modules\\videodraft\\dist\\index.js",
        "npm install -g videodraft@latest",
      ],
      [
        "/home/m/.npm/_npx/1a3c/node_modules/videodraft/dist/index.js",
        "npx -y videodraft@latest",
      ],
      [
        "/Users/m/Library/pnpm/global/5/.pnpm/videodraft@0.54.0/node_modules/videodraft/dist/index.js",
        "pnpm add -g videodraft@latest",
      ],
      [
        "/home/m/.bun/install/global/node_modules/videodraft/dist/index.js",
        "bun add -g videodraft@latest",
      ],
      [
        "/home/m/.config/yarn/global/node_modules/videodraft/dist/index.js",
        "yarn global add videodraft@latest",
      ],
      // Inside the Mac app and on a cloud computer. Those bring it along.
      ["/$bunfs/root/videodraft", null],
      ["B:\\~BUN\\root\\videodraft.exe", null],
    ] as const)
      expect(updateCommand(at), at).toBe(command);
  });

  it("is asked for once a day, and known in between", async () => {
    const found = {
      latest: "99.0.0",
      command: "npm install -g videodraft@latest",
    };
    expect(await newerVersion(process.env, NPM)).toEqual(found);
    expect(await newerVersion(process.env, NPM)).toEqual(found);
    expect(asked).toHaveBeenCalledTimes(1);
    updateConfig((c) => {
      c.last_update_check = Date.now() - DAY;
    });
    npmSays(VERSION);
    expect(await newerVersion(process.env, NPM)).toBeNull();
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it("is nobody's business when npm can't be asked, or says nonsense", async () => {
    asked.mockRejectedValue(new Error("offline"));
    expect(await newerVersion(process.env, NPM)).toBeNull();
    // Not again before tomorrow.
    expect(await newerVersion(process.env, NPM)).toBeNull();
    expect(asked).toHaveBeenCalledTimes(1);
    for (const version of ["1.0.0; rm -rf /", 5, undefined]) {
      updateConfig((c) => {
        c.last_update_check = 0;
      });
      npmSays(version);
      expect(await newerVersion(process.env, NPM)).toBeNull();
    }
    expect(readConfig().latest_version).toBeUndefined();
  });

  it("isn't asked for where somebody doesn't want it, or where it comes along", async () => {
    for (const name of ["CI", "DO_NOT_TRACK", "VIDEODRAFT_NO_UPDATE_CHECK"])
      expect(
        await newerVersion({ ...process.env, [name]: "1" }, NPM),
      ).toBeNull();
    expect(
      await newerVersion(process.env, "/$bunfs/root/videodraft"),
    ).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });
});

describe("who hears of it", () => {
  it("an agent, with every guide and never in JSON", async () => {
    await maybeSayUpdate("generate image", false);
    await maybeSayUpdate("skills show", true);
    expect([said, asked.mock.calls.length]).toEqual(["", 0]);
    await maybeSayUpdate("skills show", false);
    await maybeSayUpdate("find", false);
    const words = `\n${updateWords({ latest: "99.0.0", command: "npm install -g videodraft@latest" })}\n`;
    expect(said).toBe(words + words);
  });

  it("a person once a day, whatever an agent has asked before", async () => {
    await maybeSayUpdate("find", false);
    said = "";
    isAtTerminal(true);
    await maybeSayUpdate("whoami", false);
    expect(said).toContain("99.0.0");
    said = "";
    await maybeSayUpdate("whoami", false);
    expect(said).toBe("");
  });
});
