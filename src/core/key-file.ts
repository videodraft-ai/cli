/**
 * Where `videodraft agent` keeps its keys: files of their own, apart from the CLI's sign-in,
 * which only the person can read.
 */

import { randomInt } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { configDir } from "./config.js";

/** One place for every terminal of the person. The app's own terminals have a config folder
 * inside the app's; from there, too, it is the one that all others use. */
export function keyFile(
  name: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const { VIDEODRAFT_CONFIG_DIR: ours, VIDEODRAFT_APP_DATA: app } = env;
  const way = ours && app ? path.relative(app, ours) : "..";
  // On Windows it is a whole path when the two are on different drives.
  const isOfTheApp = !way.startsWith("..") && !path.isAbsolute(way);
  const dir = configDir(
    isOfTheApp ? { ...env, VIDEODRAFT_CONFIG_DIR: undefined } : env,
  );
  return path.join(dir, name);
}

/** What is in it, or undefined when there is none yet or nobody can read it. */
export function readKeyFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

/** Written whole or not at all, and never readable for others, like the CLI's sign-in. */
export function writeKeyFile(file: string, what: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const next = `${file}.${process.pid}.${randomInt(1_000_000)}.tmp`;
  try {
    fs.writeFileSync(next, `${JSON.stringify(what, null, 2)}\n`, {
      mode: 0o600,
      flag: "wx",
    });
    fs.renameSync(next, file);
  } finally {
    fs.rmSync(next, { force: true });
  }
}
