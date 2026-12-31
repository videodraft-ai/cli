/**
 * Says when npm has a newer version, asked for once a day at most. Never throws, and never
 * goes into what a script parses.
 *
 * - A person at a terminal hears of it once a day, after any command.
 * - An agent has no terminal, and nobody would tell it. It hears of it where it reads how
 *   things work (`skills show`, `find`, ...) and where a command isn't known, because that
 *   is what an old version looks like.
 *
 * The copies in the Mac app and on cloud computers say nothing: they come with those.
 */

import { fileURLToPath } from "node:url";
import { readConfig, updateConfig } from "../core/config.js";
import { VERSION } from "../version.js";

const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

/** What agents read before they do something. */
const GUIDES = new Set([
  "skills show",
  "skills list",
  "find",
  "capabilities",
  "tools groups",
  "tools group",
  "tools show",
]);

export function isNewer(latest: string, current: string): boolean {
  const a = latest.split(".").map(Number);
  const b = current.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

/** How this copy gets a newer one. `null`: it comes with something else. */
export function updateCommand(at: string): string | null {
  const place = at.replaceAll("\\", "/");
  // Compiled into one file (`bun build --compile`).
  if (/\/\$bunfs\/|\/~BUN\//.test(place)) return null;
  if (place.includes("/_npx/")) return "npx -y videodraft@latest";
  if (/\/pnpm\/(global|store)\//i.test(place))
    return "pnpm add -g videodraft@latest";
  if (place.includes("/.bun/install/")) return "bun add -g videodraft@latest";
  if (/\/yarn\/(data\/)?global\//i.test(place))
    return "yarn global add videodraft@latest";
  return "npm install -g videodraft@latest";
}

export interface Update {
  latest: string;
  command: string;
}

/** `null`: this is the newest one, or nobody can say. */
export async function newerVersion(
  env: NodeJS.ProcessEnv = process.env,
  at = fileURLToPath(import.meta.url),
): Promise<Update | null> {
  try {
    if (env.CI || env.DO_NOT_TRACK || env.VIDEODRAFT_NO_UPDATE_CHECK)
      return null;
    const command = updateCommand(at);
    if (!command) return null;
    const { last_update_check: checked, latest_version: known } =
      readConfig(env);
    let latest = known;
    if (!checked || Date.now() - checked >= CHECK_EVERY_MS) {
      // First, so that no other command asks at the same time or after a failure.
      updateConfig((c) => {
        c.last_update_check = Date.now();
      }, env);
      latest = (await askNpm()) ?? known;
      if (latest !== known)
        updateConfig((c) => {
          c.latest_version = latest;
        }, env);
    }
    return latest && isNewer(latest, VERSION) ? { latest, command } : null;
  } catch {
    return null;
  }
}

async function askNpm(): Promise<string | undefined> {
  try {
    const res = await fetch("https://registry.npmjs.org/videodraft/latest", {
      signal: AbortSignal.timeout(1_500),
      headers: { accept: "application/json" },
    });
    const body: any = res.ok ? await res.json() : undefined;
    const latest = body?.version;
    return typeof latest === "string" && /^\d+\.\d+\.\d+$/.test(latest)
      ? latest
      : undefined;
  } catch {
    return undefined;
  }
}

export const updateWords = ({ latest, command }: Update): string =>
  `A new version of videodraft is out: ${VERSION} → ${latest}. Update: ${command}`;

/** After a command that worked. */
export async function maybeSayUpdate(
  command: string,
  isJson: boolean,
): Promise<void> {
  try {
    if (isJson) return;
    if (!GUIDES.has(command)) {
      const { last_update_note: said } = readConfig();
      if (!process.stderr.isTTY) return;
      if (said && Date.now() - said < CHECK_EVERY_MS) return;
    }
    const update = await newerVersion();
    if (!update) return;
    process.stderr.write(`\n${updateWords(update)}\n`);
    if (process.stderr.isTTY)
      updateConfig((c) => {
        c.last_update_note = Date.now();
      });
  } catch {
    // The command itself has worked.
  }
}
