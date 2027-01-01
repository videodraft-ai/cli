/**
 * `videodraft login | logout | whoami`
 *
 * login default: browser OAuth (loopback). One yes there covers the person's agents, too, and
 * saves the key of `videodraft agent` besides (`addAgents`). Without a browser here:
 *   videodraft login --code                 (an address and a code, for any other device)
 *   videodraft login --token vd_mcp_...     (PAT from /mcp-keys, without agents)
 *   videodraft login --with-token < file    (PAT on stdin, without agents)
 *   VIDEODRAFT_API_KEY=vd_mcp_...           (no login at all)
 */

import { spawn } from "node:child_process";
import type { Command } from "commander";
import {
  addAgents,
  calledIn,
  cloudKey,
  hasAgents,
  isCodeOpen,
  logoutOfCloud,
  type SignedIn,
} from "../core/agent-server.js";
import { CliError, EXIT, UsageError } from "../core/errors.js";
import { canAskApp, isInChat } from "../core/mac-app.js";
import { DEFAULT_BASE_URL, getProfile, updateConfig } from "../core/config.js";
import {
  authorizeViaLoopback,
  exchangeCode,
  probeClientId,
  registerCliClient,
  revokeToken,
  STATIC_CLI_CLIENT_ID,
  WITH_AGENTS_SCOPE,
} from "../auth/oauth.js";
import { profileTokenProvider } from "../auth/token-provider.js";
import { VideoDraftClient, type TokenProvider } from "../core/rpc.js";
import { buildContext } from "../cli/context.js";
import { emit, fmt, kv, note, spinner } from "../cli/output.js";
import { capture } from "../cli/telemetry.js";
import { loginWithCode, ONLY_HERE } from "./agent.js";

function openBrowser(url: string): void {
  const cmd =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "start"
        : "xdg-open";
  try {
    const child = spawn(cmd, [url], {
      stdio: "ignore",
      detached: true,
      shell: process.platform === "win32",
    });
    // spawn emits 'error' asynchronously (e.g. xdg-open missing on headless
    // Linux), which the try/catch can't catch and would crash the process.
    // Swallow it — the login URL is printed for manual opening regardless.
    child.on("error", () => {});
    child.unref();
  } catch {
    // URL is printed regardless; manual open still works
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8").trim();
}

function saveProfile(
  profileName: string,
  profile: {
    base_url: string;
    auth_kind: "pat" | "oauth";
    access_token: string;
    refresh_token?: string;
    expires_at?: string;
    client_id?: string;
  },
): void {
  updateConfig((config) => {
    config.profiles[profileName] = profile;
    config.active_profile = profileName;
  });
}

/** Whether a browser that opens here is in front of the person. */
export function hasBrowser(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  // Editors that work on another computer open it on the person's own, and forward the port.
  if (env.BROWSER) return true;
  if (env.SSH_CONNECTION || env.SSH_TTY) return false;
  return (
    platform !== "linux" ||
    Boolean(env.DISPLAY || env.WAYLAND_DISPLAY || env.WSL_DISTRO_NAME)
  );
}

/**
 * The key from a code does media, too, but a saved login comes first in every command. So that
 * one goes, unless it still works for the same account: then it stays, as it can do more, like a
 * team's Drive.
 */
async function makeRoomFor(signedIn: SignedIn, baseUrl: string): Promise<void> {
  if (signedIn.state === "waiting" || !signedIn.assistant.media) return;
  const { profile } = getProfile("default");
  let isGood = false;
  if (profile) {
    const whose = async (tokenProvider: TokenProvider, at: string) => {
      const client = new VideoDraftClient({ tokenProvider, baseUrl: at });
      const me: any = await client.callTool("whoami");
      return me?.user_id ?? me?.email;
    };
    const { key } = cloudKey()!;
    try {
      const [before, now] = await Promise.all([
        whose(profileTokenProvider("default"), profile.base_url),
        whose({ getAccessToken: async () => key }, baseUrl),
      ]);
      isGood = before === now;
    } catch (error) {
      // An outage says nothing about it.
      isGood = !(error instanceof CliError && error.exitCode === EXIT.AUTH);
    }
  }
  updateConfig((config) => {
    config.active_profile = "default";
    if (!isGood) delete config.profiles.default;
  });
}

export function registerAuthCommands(program: Command): void {
  program
    .command("login")
    .description(
      "Sign in with VideoDraft, once: media, Drive and your agents. Opens the browser. Where there is none, it prints an address and a code that you allow on any other device",
    )
    .option(
      "--token <vd_mcp_token>",
      "use a personal access token from /mcp-keys instead of the browser",
    )
    .option("--with-token", "read a personal access token from stdin")
    .option("--no-browser", "print the login URL instead of opening a browser")
    .option(
      "--code",
      "print an address and a code, to allow it on another device",
    )
    .option(
      "--no-wait",
      "the same, and end right away. Run login again to go on",
    )
    .option("--name <name>", "what this terminal is called in your settings")
    .action(async function (this: Command) {
      const opts = this.opts<{
        token?: string;
        withToken?: boolean;
        browser?: boolean;
        code?: boolean;
        wait?: boolean;
        name?: string;
      }>();
      const globals = this.optsWithGlobals<{
        baseUrl?: string;
        profile?: string;
        json?: boolean;
      }>();
      const baseUrl = (
        globals.baseUrl ??
        process.env.VIDEODRAFT_BASE_URL ??
        DEFAULT_BASE_URL
      ).replace(/\/$/, "");
      const profileName = globals.profile ?? "default";
      const ctxOut = buildContext(this).out;

      // ── PAT paths ─────────────────────────────────────────────────────────
      let pat = opts.token;
      if (!pat && opts.withToken) pat = await readStdin();
      if (pat) {
        if (!pat.startsWith("vd_mcp_")) {
          throw new CliError(
            "That does not look like a VideoDraft token (expected vd_mcp_...).",
            EXIT.USAGE,
          );
        }
        const client = new VideoDraftClient({
          tokenProvider: { getAccessToken: async () => pat! },
          baseUrl,
        });
        const me: any = await client.callTool("whoami");
        saveProfile(profileName, {
          base_url: baseUrl,
          auth_kind: "pat",
          access_token: pat,
        });
        capture("cli_login", { method: "pat" });
        emit(ctxOut, { ok: true, method: "pat", user: me }, (o) => {
          note(
            o,
            fmt.green(
              o,
              `Logged in as ${me?.email ?? me?.user_id ?? "user"} (PAT, ${baseUrl})`,
            ),
          );
        });
        return;
      }

      // ── An address and a code ─────────────────────────────────────────────
      // A chat of the app has its own way to agents, and a named profile is for media only.
      const withAgents =
        globals.profile === undefined && !isInChat() && hasAgents(baseUrl);
      // Said before anybody is asked.
      if (withAgents) calledIn(opts.name);
      const wantsCode = opts.code || opts.wait === false;
      if (wantsCode && !withAgents)
        throw new UsageError(
          "--code and --no-wait don't go with --profile or --base-url, and not with a chat of the VideoDraft app.",
        );
      if (
        withAgents &&
        (wantsCode ||
          (opts.browser !== false && (isCodeOpen() || !hasBrowser())))
      ) {
        const signedIn = await loginWithCode(ctxOut, {
          name: opts.name,
          isWaiting: opts.wait !== false,
          command: "`videodraft login`",
        });
        await makeRoomFor(signedIn, baseUrl);
        if (signedIn.state !== "waiting")
          capture("cli_login", { method: "code" });
        return;
      }

      // ── Browser OAuth (loopback) ──────────────────────────────────────────
      const existing = getProfile(profileName).profile;
      let clientId =
        existing?.client_id ??
        process.env.VIDEODRAFT_OAUTH_CLIENT_ID ??
        STATIC_CLI_CLIENT_ID;

      // Probe; fall back to DCR when the static client isn't seeded (local stacks).
      const known = await probeClientId(
        baseUrl,
        clientId,
        "http://127.0.0.1:1/callback",
      ).catch(() => false);
      if (!known) {
        note(
          ctxOut,
          fmt.dim(
            ctxOut,
            `OAuth client ${clientId} not registered on ${baseUrl} — registering one...`,
          ),
        );
        clientId = await registerCliClient(baseUrl);
      }

      const spin = spinner(ctxOut, "Waiting for browser login…");
      try {
        const { code, redirectUri, verifier } = await authorizeViaLoopback({
          baseUrl,
          clientId,
          ...(withAgents ? { scope: WITH_AGENTS_SCOPE } : {}),
          onAuthorizeUrl: (url) => {
            if (opts.browser !== false) openBrowser(url);
            note(
              ctxOut,
              `\n${fmt.bold(ctxOut, "Open this URL to log in:")}\n  ${url}\n`,
            );
          },
        });
        spin.update("Exchanging authorization code…");
        const tokens = await exchangeCode({
          baseUrl,
          clientId,
          code,
          redirectUri,
          verifier,
        });
        saveProfile(profileName, {
          base_url: baseUrl,
          auth_kind: "oauth",
          access_token: tokens.access_token,
          refresh_token: tokens.refresh_token,
          expires_at: new Date(
            Date.now() + tokens.expires_in * 1000,
          ).toISOString(),
          client_id: clientId,
        });
        // The login is good without them, so nothing here ends it.
        let agentsError: CliError | undefined;
        if (withAgents) {
          spin.update("Adding your agents…");
          await addAgents(baseUrl, tokens.access_token, opts.name).catch(
            (error) => {
              agentsError =
                error instanceof CliError
                  ? error
                  : new CliError("This terminal's key couldn't be saved.");
            },
          );
        }
        spin.stop();

        const client = new VideoDraftClient({
          tokenProvider: { getAccessToken: async () => tokens.access_token },
          baseUrl,
        });
        const me: any = await client.callTool("whoami").catch(() => null);
        capture("cli_login", { method: "oauth" });
        const said = {
          ...{ ok: true, method: "oauth", user: me },
          ...(withAgents ? { agents: !agentsError } : {}),
          ...(agentsError ? { agents_error: agentsError.message } : {}),
        };
        emit(ctxOut, said, (o) => {
          note(
            o,
            fmt.green(o, `Logged in as ${me?.email ?? "user"} (${baseUrl})`),
          );
          if (agentsError)
            note(
              o,
              fmt.yellow(
                o,
                `Your agents aren't in it yet: ${agentsError.message} Run \`videodraft login\` again to add them. Everything else works.`,
              ),
            );
          else if (withAgents)
            note(o, "It covers media, Drive and your agents.");
          note(
            o,
            fmt.dim(
              o,
              "Tokens stored in " +
                `${process.env.VIDEODRAFT_CONFIG_DIR ?? "~/.config/videodraft"}/config.json`,
            ),
          );
        });
      } catch (err) {
        spin.stop();
        throw err;
      }
    });

  program
    .command("logout")
    .description(
      "Sign out, also of your agents, and delete what was saved here",
    )
    .action(async function (this: Command) {
      const globals = this.optsWithGlobals<{
        profile?: string;
        json?: boolean;
      }>();
      const ctxOut = buildContext(this).out;
      // Resolve via getProfile so an omitted --profile targets the ACTIVE
      // profile (config.active_profile), not the literal "default" — otherwise
      // `logout` could leave the in-use credentials untouched.
      const { name: profileName, profile } = getProfile(globals.profile);
      const agents =
        globals.profile === undefined && !isInChat()
          ? await logoutOfCloud("`videodraft logout`")
          : "none";
      if (!profile && agents === "none") {
        emit(ctxOut, { ok: true, message: "No stored credentials." }, (o) =>
          note(o, "No stored credentials."),
        );
        return;
      }
      if (profile?.auth_kind === "oauth") {
        await revokeToken(profile.base_url, profile.access_token);
        if (profile.refresh_token)
          await revokeToken(profile.base_url, profile.refresh_token);
      }
      updateConfig((config) => {
        delete config.profiles[profileName];
      });
      capture("cli_logout");
      const said = {
        ok: true,
        ...(agents === "none" ? {} : { server_told: agents === "done" }),
      };
      emit(ctxOut, said, (o) => {
        note(o, fmt.green(o, "Logged out."));
        if (agents === "only_here") note(o, fmt.yellow(o, ONLY_HERE));
        if (!isInChat() && canAskApp())
          note(
            o,
            fmt.dim(
              o,
              "The VideoDraft app on this Mac still takes work from your terminals. `videodraft agent logout` ends that.",
            ),
          );
        if (profile?.auth_kind === "pat") {
          note(
            o,
            fmt.dim(
              o,
              "PATs are revoked from the web app: https://app.videodraft.ai/mcp-keys",
            ),
          );
        }
      });
    });

  program
    .command("whoami")
    .description("Show the authenticated VideoDraft user")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const me: any = await ctx.client.callTool("whoami");
      emit(ctx.out, me, (o) => {
        kv(o, [
          ["User", me?.email ?? me?.user_id],
          ["User id", me?.user_id ?? me?.id],
          ["Workspace", me?.workspace_id ?? me?.workspace ?? "personal"],
          ["Server", ctx.baseUrl],
        ]);
      });
    });

  // ── ElevenLabs BYOK key management ───────────────────────────────────────
  // Connect your own ElevenLabs key so voiceover/dialogue/SFX/voice-changer/
  // dubbing run on YOUR account (your cloned voices, no VideoDraft credits).
  // Talks to the /api/elevenlabs-key REST route with your CLI token — there is
  // intentionally no MCP tool that writes the secret.
  const el = program
    .command("elevenlabs")
    .description(
      "Manage your ElevenLabs API key (BYOK) — use your cloned voices",
    );

  el.command("status")
    .description("Show whether your ElevenLabs key is connected and active")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const st: any = await ctx.client.restRequest(
        "GET",
        "/api/elevenlabs-key",
      );
      emit(ctx.out, st, (o) => {
        kv(o, [
          ["Connected", st?.hasKey ? `yes (••••${st.hint ?? ""})` : "no"],
          ["Active", st?.enabled ? "yes" : "no"],
          ["Server", ctx.baseUrl],
        ]);
        if (!st?.hasKey) {
          note(
            o,
            fmt.dim(o, "Connect one: videodraft elevenlabs set --key <xi-...>"),
          );
        }
      });
    });

  el.command("set")
    .description("Connect (or replace) your ElevenLabs API key and activate it")
    .option("--key <key>", "your ElevenLabs API key (xi-...)")
    .option("--no-enable", "store the key without turning it on")
    .action(async function (this: Command) {
      const opts = this.opts<{ key?: string; enable?: boolean }>();
      const ctx = buildContext(this);
      let key = opts.key?.trim();
      if (!key && !process.stdin.isTTY) key = (await readStdin()).trim();
      if (!key) {
        throw new CliError(
          "Provide your key with --key <xi-...> (or pipe it via stdin).",
          EXIT.USAGE,
        );
      }
      const spin = spinner(ctx.out, "Validating key with ElevenLabs…");
      try {
        const res: any = await ctx.client.restRequest(
          "POST",
          "/api/elevenlabs-key",
          { key, enabled: opts.enable !== false },
        );
        spin.stop();
        capture("cli_elevenlabs_set");
        emit(ctx.out, res, (o) =>
          note(
            o,
            fmt.green(
              o,
              `ElevenLabs key saved (••••${res.hint ?? ""})${
                res.enabled
                  ? " and active — your cloned voices are ready."
                  : " — run `videodraft elevenlabs enable` to turn it on."
              }`,
            ),
          ),
        );
      } catch (e) {
        spin.stop();
        throw e;
      }
    });

  el.command("enable")
    .description("Turn your ElevenLabs key on")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const res: any = await ctx.client.restRequest(
        "PATCH",
        "/api/elevenlabs-key",
        { enabled: true },
      );
      emit(ctx.out, res, (o) =>
        note(o, fmt.green(o, "ElevenLabs key is now active.")),
      );
    });

  el.command("disable")
    .description("Turn your ElevenLabs key off (use VideoDraft credits again)")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const res: any = await ctx.client.restRequest(
        "PATCH",
        "/api/elevenlabs-key",
        { enabled: false },
      );
      emit(ctx.out, res, (o) =>
        note(
          o,
          "ElevenLabs key disabled. ElevenLabs generations use the VideoDraft path.",
        ),
      );
    });

  el.command("remove")
    .description("Delete your stored ElevenLabs API key")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const res: any = await ctx.client.restRequest(
        "DELETE",
        "/api/elevenlabs-key",
      );
      capture("cli_elevenlabs_remove");
      emit(ctx.out, res ?? { ok: true }, (o) =>
        note(o, "ElevenLabs key removed."),
      );
    });

  el.command("voices")
    .description("List your ElevenLabs cloned/professional voices")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const res: any = await ctx.client.callTool("list_cloned_voices");
      emit(ctx.out, res, (o) => {
        if (!res?.byok_active) {
          note(
            o,
            fmt.dim(
              o,
              res?.hint ??
                "Connect your ElevenLabs key first: videodraft elevenlabs set --key <xi-...>",
            ),
          );
          return;
        }
        const voices = res?.voices ?? [];
        if (!voices.length) {
          note(o, "No cloned voices in your ElevenLabs account yet.");
          return;
        }
        kv(
          o,
          voices.map((v: any) => [v.name, v.id]),
        );
      });
    });
}
