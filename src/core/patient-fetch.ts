/**
 * A fetch for requests that take many minutes to answer. Node's fetch, and
 * Bun's in the compiled binary, give up when a reply has not started after 300
 * seconds, whatever the request's own signal allows. Here that signal is the
 * only limit.
 */

import { proxyConfigured } from "./proxy.js";

export const patientFetch = (async (url: string, init?: RequestInit) => {
  let undici: typeof import("undici");
  try {
    undici = await import("undici");
  } catch {
    return fetch(url, init); // best effort, with the runtime's own limit
  }
  // npm undici's agents need npm undici's fetch: see proxy.ts.
  const Agent = proxyConfigured() ? undici.EnvHttpProxyAgent : undici.Agent;
  return undici.fetch(url, {
    ...init,
    dispatcher: new Agent({ headersTimeout: 0, bodyTimeout: 0 }),
    timeout: false, // Bun's way to say the same; Node ignores it
  } as Parameters<typeof undici.fetch>[1]);
}) as unknown as typeof fetch;
