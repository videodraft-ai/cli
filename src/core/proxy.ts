/**
 * HTTPS_PROXY / HTTP_PROXY / NO_PROXY support for corporate networks and
 * sandboxes. Without a proxy variable nothing here runs and the CLI uses
 * Node's built-in fetch exactly as before.
 *
 * With one, npm undici's EnvHttpProxyAgent becomes the global dispatcher, and
 * npm undici's own fetch replaces the global fetch. Node's built-in fetch
 * bundles a different undici: on Node 20 and 22, driving npm undici's agent
 * from it refused uploads that set content-length (UND_ERR_INVALID_ARG
 * "invalid content-length header"), while the same request through npm
 * undici's fetch succeeds. Every CLI request reads the global fetch when it is
 * made, so this one swap covers API calls, uploads and downloads.
 */

type Env = Record<string, string | undefined>;

/** Whether a proxy variable is set: the only case in which the CLI changes how it fetches. */
export function proxyConfigured(env: Env = process.env): boolean {
  return Boolean(
    env.HTTPS_PROXY || env.HTTP_PROXY || env.https_proxy || env.http_proxy,
  );
}

/** Route every request through the proxy the environment names; returns whether it did. */
export async function configureProxy(env: Env = process.env): Promise<boolean> {
  if (!proxyConfigured(env)) return false;
  try {
    const undici = await import("undici");
    undici.setGlobalDispatcher(new undici.EnvHttpProxyAgent());
    globalThis.fetch = undici.fetch as unknown as typeof globalThis.fetch;
    return true;
  } catch {
    // proxy support is best-effort; direct connections still work
    return false;
  }
}
