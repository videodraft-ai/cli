/**
 * Images, videos, sound and 3D with the sign-in of `videodraft agent login --cloud`. A person
 * says yes once in the browser, on any device, and it covers both: agents, and the commands that
 * make something. That is the way for an assistant with a computer of its own, where `videodraft
 * login` has no browser to end in.
 */

import { call, cloudKey } from "./agent-server.js";
import { DEFAULT_BASE_URL } from "./config.js";
import { CliError, EXIT } from "./errors.js";
import { isInChat } from "./mac-app.js";
import type { TokenProvider } from "./rpc.js";

/** Its person lets it work with agents and nothing else. */
export const MEDIA_OFF = "media_off";

/** The person can change it at any time, so the server is asked and nothing is kept here. */
async function why(): Promise<never> {
  // Throws by itself when its person has removed it, and the key is deleted then.
  const { may, media } = await call("me", {});
  if (media && may === "delegate")
    throw new CliError("VideoDraft didn't take this sign-in. Try again.");
  throw new CliError(
    "This sign-in is only for agents: its person hasn't let it make media itself.",
    EXIT.NEEDS_PERSON,
    'They can tick "Make media itself" in VideoDraft, in Settings > Assistants. Until then an agent can make it: `videodraft agent start`.',
    { reason: MEDIA_OFF },
  );
}

/**
 * The key for the web app at this address, when there is one. Never in a chat of the app, which
 * has a sign-in of its own and knows nothing of what a person's terminal may do.
 */
export function mediaSignIn(
  baseUrl: string,
  isNamed: boolean,
  env: NodeJS.ProcessEnv = process.env,
): { tokenProvider: TokenProvider; name: string | undefined } | undefined {
  if (isInChat(env)) return undefined;
  const signIn = cloudKey();
  // Our key goes to our web app. One of another server goes only to an address that somebody
  // named together with that server.
  const isItsOwn = baseUrl.replace(/\/+$/, "") === DEFAULT_BASE_URL;
  if (!signIn || (signIn.isOurs ? !isItsOwn : !isNamed || isItsOwn))
    return undefined;
  const { key, name } = signIn;
  return {
    name,
    tokenProvider: { getAccessToken: async () => key, onUnauthorized: why },
  };
}
