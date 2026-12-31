/**
 * `videodraft credits | costs | models | workspaces`
 */

import { Option, type Command } from "commander";
import { editCommand } from "../catalog/index.js";
import { buildContext, compact } from "../cli/context.js";
import { modelTable, TIER_NOTE } from "../cli/model-table.js";
import { emit, kv, note, table } from "../cli/output.js";
import { UsageError } from "../core/errors.js";
import { resetAllConnectionSessions } from "../core/session.js";
import { parseContextWindowBox, parseVoiceoverMode } from "./generate.js";

/** get_model_costs ids for the standard voiceover (TTS) rate. */
const VOICEOVER_COST_MODELS = ["voiceover", "tts", "speech", "text-to-speech"];
/** Ids for the cloned custom-* voice rate. Cloned voices have no Turbo mode. */
const CLONED_VOICEOVER_COST_MODELS = [
  "voiceover-cloned",
  "cloned-voice",
  "custom-voice",
];
/** Ids that already quote the ElevenLabs Turbo (Eleven v4 Turbo) rate. */
const TURBO_VOICEOVER_COST_MODELS = ["voiceover-turbo", "tts-turbo"];

/**
 * On a voiceover model id, `costs --mode` picks the ElevenLabs TTS mode
 * instead of a Topaz mode: turbo quotes "voiceover-turbo" and standard keeps
 * the id as given. Returns undefined for every other model, whose --mode is
 * forwarded unchanged.
 */
export function voiceoverCostModelId(
  model: string | undefined,
  mode: string | undefined,
): string | undefined {
  if (!model) return undefined;
  const cloned = CLONED_VOICEOVER_COST_MODELS.includes(model);
  const turbo = TURBO_VOICEOVER_COST_MODELS.includes(model);
  if (!cloned && !turbo && !VOICEOVER_COST_MODELS.includes(model)) {
    return undefined;
  }
  const voiceMode = parseVoiceoverMode(mode, "--mode for a voiceover estimate");
  if (cloned && voiceMode === "turbo") {
    throw new UsageError(
      `Cloned custom-* voices have no Turbo mode, so ${model} cannot take --mode turbo.`,
      'Drop --mode for the cloned rate, or run "costs voiceover --mode turbo" for ElevenLabs Turbo.',
    );
  }
  if (turbo && voiceMode === "standard") {
    throw new UsageError(
      `${model} already quotes Turbo, so it cannot take --mode standard.`,
      'Run "costs voiceover" for the standard rate.',
    );
  }
  return voiceMode === "turbo" && !turbo ? "voiceover-turbo" : model;
}

export function registerAccountCommands(program: Command): void {
  program
    .command("credits")
    .description("Show your credit balance")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const balance: any = await ctx.client.callTool("get_credits_balance");
      emit(ctx.out, balance, (o) => {
        kv(o, [
          ["Plan", balance?.planId],
          ["Available credits", balance?.availableCredits],
          ["Monthly allowance", balance?.totalCreditsMonthly],
          ["Used this month", balance?.monthlyCreditsUsed],
          ["Bonus credits", balance?.bonusCredits],
          ["Bonus expiry", balance?.bonusCreditsExpiry],
          ["Last monthly reset", balance?.lastMonthlyReset],
          ["Next monthly reset", balance?.nextMonthlyReset],
        ]);
      });
    });

  program
    .command("costs [model]")
    .description(
      "Show credit costs. Pass a model id, or an image display name, plus settings for an exact estimate",
    )
    .option("--type <type>", "image | video | audio")
    .option("--duration <seconds>", "video/audio duration in seconds")
    .option(
      "--length <seconds>",
      "ElevenLabs Music output length in seconds (for a composition plan, the sum of its sections)",
    )
    .option(
      "--chars <n>",
      'character count (ElevenLabs Dialogue, or voiceover TTS via model id "voiceover", "voiceover-cloned" or "voiceover-turbo")',
    )
    .option("--resolution <res>", 'e.g. "720p", "1080p", "1K", "2K"')
    .option("--quality <tier>", 'e.g. "standard", "pro", "fast"')
    .option("--ar <ratio>", "image aspect ratio for accurate credit quotes")
    .option(
      "--image-width <px>",
      "custom image output width, paired with --image-height",
    )
    .option(
      "--image-height <px>",
      "custom image output height, paired with --image-width",
    )
    .option(
      "--rendering-speed <tier>",
      "Legacy image rendering speed; Ideogram 4.6 uses --quality very_low/low/medium/high",
    )
    .option("--audio", "include native model audio in the estimate")
    .option("--no-audio", "exclude native model audio")
    .option(
      "--voice-control",
      "Kling element voice_id pricing (V3 Standard/Pro only; O3/4K are unavailable)",
    )
    // Retired Seedance real-people flags: still accepted so old scripts keep
    // working, but hidden and never sent.
    .addOption(new Option("--allow-real-people").hideHelp())
    .addOption(new Option("--no-allow-real-people").hideHelp())
    .option(
      "--ref-images <n>",
      "input/reference image count including source for Ideogram 4.6; also MiniMax H3 / H3 Max / Grok / Kling 4.5 Preview; FLUX 3.1: any count above 0 (images, videos and audio together) prices its reference rate",
    )
    .option(
      "--ref-video-seconds <seconds>",
      "MiniMax H3 / H3 Max, Seedance, PixVerse V7, Kling 4.0 or Kling 4.0 Flash combined reference-video duration; for kling-4.0-video-edit and kling-4.0-flash-video-edit, the source video's length; for happy-wan, happy-wan-prime and muse-video-2, every input video second, the edit or extend source included",
    )
    .option(
      "--edit-precision <mode>",
      "Ideogram 4.6: regular | high (requires --ref-images)",
    )
    .option(
      "--context-window <mode>",
      "Ideogram 4.6 high precision: none or auto with --mask",
    )
    .option(
      "--context-window-box <xmin,ymin,xmax,ymax>",
      "Ideogram 4.6 high precision region in source pixels",
    )
    .option(
      "--mask <url|file>",
      "Include a mask in an Ideogram edit quote (no upload)",
    )
    .option("--num <n>", "image batch size")
    .option(
      "--source-url <url>",
      "original media URL for an exact background removal quote",
    )
    .option(
      "--no-refine-edges",
      "video background removal: quote without edge refinement",
    )
    .option(
      "--width <px>",
      "Source width for Topaz or an Ideogram 4.6 Auto edit quote, with --height",
    )
    .option("--height <px>", "Topaz or Ideogram 4.6 source height")
    .option(
      "--source-fps <n>",
      "Topaz video upscale: source frame rate (>30 bills the 60fps rate)",
    )
    .option("--scale <factor>", 'Topaz: "1x" | "2x" | "4x" or a factor 1-4')
    .option("--fps <n>", "Topaz: delivered / target frame rate")
    .option(
      "--mode <mode>",
      "Topaz upscale mode: generative | precision | creative. For voiceover, the ElevenLabs TTS mode: standard (Eleven v4) | turbo (Eleven v4 Turbo, faster and cheaper)",
    )
    .option(
      "--topaz-model <name>",
      'Topaz model inside the mode, or "Apollo" | "Chronos" | "Aion" for interpolation',
    )
    .option("--slowdown <1-8>", "Topaz interpolate: slow-motion factor")
    .action(async function (this: Command, model?: string) {
      const ctx = buildContext(this);
      const opts = this.opts<{
        type?: string;
        duration?: string;
        resolution?: string;
        quality?: string;
        ar?: string;
        imageWidth?: string;
        imageHeight?: string;
        renderingSpeed?: string;
        editPrecision?: string;
        contextWindow?: string;
        contextWindowBox?: string;
        mask?: string;
        audio?: boolean;
        voiceControl?: boolean;
        length?: string;
        chars?: string;
        num?: string;
        sourceUrl?: string;
        refineEdges?: boolean;
        refImages?: string;
        refVideoSeconds?: string;
        width?: string;
        height?: string;
        sourceFps?: string;
        scale?: string;
        fps?: string;
        mode?: string;
        topazModel?: string;
        slowdown?: string;
      }>();
      const voiceoverModelId = voiceoverCostModelId(model, opts.mode);
      const result: any = await ctx.client.callTool(
        "get_model_costs",
        compact({
          model_id: voiceoverModelId ?? model,
          source_url: opts.sourceUrl,
          refine_edges: opts.refineEdges === false ? false : undefined,
          type: opts.type,
          duration_seconds: opts.duration ? Number(opts.duration) : undefined,
          length_seconds: opts.length ? Number(opts.length) : undefined,
          characters: opts.chars ? Number(opts.chars) : undefined,
          resolution: opts.resolution,
          quality: opts.quality,
          aspect_ratio: opts.ar,
          image_width:
            opts.imageWidth !== undefined ? Number(opts.imageWidth) : undefined,
          image_height:
            opts.imageHeight !== undefined
              ? Number(opts.imageHeight)
              : undefined,
          rendering_speed: opts.renderingSpeed,
          edit_precision: opts.editPrecision,
          context_window: opts.contextWindow,
          context_window_box: parseContextWindowBox(opts.contextWindowBox),
          mask_url: opts.mask ? "https://example.com/mask.png" : undefined,
          generate_audio: opts.audio,
          voice_control: opts.voiceControl,
          reference_image_count: opts.refImages
            ? Number(opts.refImages)
            : undefined,
          reference_video_duration_seconds: opts.refVideoSeconds
            ? Number(opts.refVideoSeconds)
            : undefined,
          num_images: opts.num ? Number(opts.num) : undefined,
          source_width: opts.width ? Number(opts.width) : undefined,
          source_height: opts.height ? Number(opts.height) : undefined,
          source_fps: opts.sourceFps ? Number(opts.sourceFps) : undefined,
          scale: opts.scale,
          target_resolution:
            opts.resolution && /^(720p|1080p|4k)$/i.test(opts.resolution)
              ? opts.resolution.toLowerCase()
              : undefined,
          target_fps: opts.fps ? Number(opts.fps) : undefined,
          // A voiceover's --mode is already folded into its model id.
          mode: voiceoverModelId ? undefined : opts.mode,
          topaz_model: opts.topazModel,
          slowdown_factor: opts.slowdown ? Number(opts.slowdown) : undefined,
        }),
      );
      emit(ctx.out, result);
    });

  program
    .command("models [kind]")
    .description(
      "List available models: image | video | audio | 3d | voices | styles (default: image + video + audio)",
    )
    .option(
      "--category <name>",
      "video only: generation | video_edit | motion_control | avatar_lipsync | upscale | background_removal",
    )
    .option("--search <text>", "voices: search names and descriptions")
    .option("--language <code>", "voices: language code")
    .option("--accent <accent>", "voices: accent filter")
    .option("--gender <gender>", "voices: male | female")
    .option("--source <source>", "voices: account | library")
    .option("--page-size <count>", "voices: results per page, 1-100")
    .option(
      "--page-token <token>",
      "voices: next_page_token from the preceding response",
    )
    .action(async function (this: Command, kind?: string) {
      const ctx = buildContext(this);
      const opts = this.opts<{
        category?: string;
        search?: string;
        language?: string;
        accent?: string;
        gender?: string;
        source?: string;
        pageSize?: string;
        pageToken?: string;
      }>();
      const wanted = kind ?? "all";
      if (
        !["all", "image", "video", "audio", "3d", "voices", "styles"].includes(
          wanted,
        )
      ) {
        throw new UsageError(
          `Unknown model kind "${wanted}". Use image, video, audio, 3d, voices, or styles.`,
        );
      }
      const videoCategories = new Set([
        "generation",
        "video_edit",
        "motion_control",
        "avatar_lipsync",
        "upscale",
        "background_removal",
      ]);
      if (opts.category && !videoCategories.has(opts.category)) {
        throw new UsageError(
          `Unknown video category "${opts.category}". Use generation, video_edit, motion_control, avatar_lipsync, upscale, or background_removal.`,
        );
      }
      if (opts.category && wanted !== "video" && wanted !== "all") {
        throw new UsageError(
          "--category is only valid for the video model catalog.",
        );
      }
      const voiceFilters = [
        opts.search,
        opts.language,
        opts.accent,
        opts.gender,
        opts.source,
        opts.pageSize,
        opts.pageToken,
      ];
      if (wanted !== "voices" && voiceFilters.some((v) => v !== undefined))
        throw new UsageError("Voice search filters require models voices.");
      if (opts.source && !["account", "library"].includes(opts.source))
        throw new UsageError("--source must be account or library.");
      if (opts.gender && !["male", "female"].includes(opts.gender))
        throw new UsageError("--gender must be male or female.");
      const pageSize =
        opts.pageSize === undefined ? undefined : Number(opts.pageSize);
      if (
        pageSize !== undefined &&
        (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100)
      )
        throw new UsageError("--page-size must be an integer from 1 to 100.");
      const result: Record<string, unknown> = {};

      if (wanted === "image" || wanted === "all") {
        result.image = await ctx.client.callTool("list_available_image_models");
      }
      if (wanted === "video" || wanted === "all") {
        const video: any = await ctx.client.callTool(
          "list_available_video_models",
        );
        if (opts.category) {
          const all: any[] = video?.models ?? [];
          // A card may belong to more than one category — gemini-omni-1.2-flash
          // is both the generation default and the preferred video_edit
          // model — and declares that in `categories`. Match either field so
          // dual-category cards surface under both.
          const inCategory = all.filter((model: any) =>
            Array.isArray(model.categories)
              ? model.categories.includes(opts.category)
              : model.category === opts.category,
          );
          // Some generation models edit a clip too, as a task of `generate
          // video` (HappyWan, Muse Video 2). Their cards say so only in
          // inputs.video_tasks, so list them after the edit models, each with
          // the command that edits with it.
          const alsoEdit =
            opts.category === "video_edit"
              ? all
                  .filter(
                    (model: any) =>
                      !inCategory.includes(model) &&
                      Array.isArray(model?.inputs?.video_tasks) &&
                      model.inputs.video_tasks.includes("edit"),
                  )
                  .map((model: any) => ({
                    ...model,
                    edit_command: editCommand(
                      String(model.id),
                      "generate video",
                    ),
                  }))
              : [];
          result.video = {
            ...video,
            models: [...inCategory, ...alsoEdit],
            selected_category: opts.category,
          };
        } else {
          result.video = video;
        }
      }
      if (wanted === "audio" || wanted === "all") {
        result.audio = await ctx.client.callTool("list_available_audio_models");
      }
      if (wanted === "3d") {
        result["3d"] = await ctx.client.callTool("get_3d_models");
      }
      if (wanted === "voices") {
        result.voices = await ctx.client.callTool("list_available_voices", {
          search: opts.search,
          language: opts.language,
          accent: opts.accent,
          gender: opts.gender,
          source: opts.source,
          page_size: pageSize,
          page_token: opts.pageToken,
        });
      }
      if (wanted === "styles") {
        result.styles = await ctx.client.callTool("list_available_styles");
      }

      emit(ctx.out, result, (o) => {
        for (const [section, payload] of Object.entries(result)) {
          const models: any[] = Array.isArray(payload)
            ? payload
            : ((payload as any)?.models ??
              (payload as any)?.voices ??
              (payload as any)?.styles ??
              []);
          process.stdout.write(`\n${section.toUpperCase()}\n`);
          if (!Array.isArray(models) || models.length === 0) {
            process.stdout.write(JSON.stringify(payload, null, 2) + "\n");
            continue;
          }
          if (section === "3d") {
            table(
              o,
              ["model", "name", "input", "default credits", "Fal endpoint"],
              models.flatMap((model: any) =>
                (model.inputs ?? []).map((input: any) => [
                  String(model.id ?? ""),
                  String(model.name ?? ""),
                  String(input.input_mode ?? ""),
                  String(input.default_credits ?? ""),
                  String(input.endpoint_id ?? ""),
                ]),
              ),
            );
            const rig = (payload as any)?.rigging;
            if (rig)
              note(
                o,
                `Humanoid rigging: ${rig.credits} credits; preset animation adds ${rig.animation_addon_credits} credits.${rig.max_triangles ? ` Takes GLBs of up to ${rig.max_triangles} triangles.` : ""}`,
              );
            for (const model of models)
              if (model.best_for) note(o, `${model.name}: ${model.best_for}`);
            note(
              o,
              "Use --json for exact options, defaults, input limits, and pricing notes. Use generate 3d --estimate for your selected recipe and BYOK status.",
            );
            continue;
          }
          const { headers, rows, hasTiers } = modelTable(section, payload);
          table(o, headers, rows);
          if (hasTiers) note(o, TIER_NOTE);
          if (section === "voices") {
            if ((payload as any)?.error) note(o, (payload as any).error);
            if ((payload as any)?.next_page_token)
              note(
                o,
                `More voices: repeat these filters with --page-token ${JSON.stringify((payload as any).next_page_token)}`,
              );
          }
          const editors = models.filter((model) => model?.edit_command);
          if (editors.length > 0)
            note(
              o,
              `Edit with ${editors.map((model) => model.name ?? model.id).join(", ")} through generate video:\n${editors.map((model) => `  ${model.edit_command}`).join("\n")}`,
            );
          // A selected Pika, Atlas or Higgsfield key shortens the list.
          const keyNote = (payload as any)?.selected_key?.note;
          if (keyNote) note(o, keyNote);
        }
      });
    });

  program
    .command("workspaces")
    .description("List your workspaces (the active one is bound to your token)")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const result: any = await ctx.client.callTool("list_workspaces");
      const workspaces: any[] = result?.workspaces ?? result ?? [];
      emit(ctx.out, result, (o) => {
        table(
          o,
          ["id", "name", "role", "active"],
          workspaces.map((w: any) => [
            String(w.id ?? ""),
            String(w.name ?? ""),
            String(w.role ?? ""),
            w.is_active || w.active ? "✓" : "",
          ]),
        );
      });
    });

  // AI Studio sessions — group standalone (project-less) generations.
  const sessions = program
    .command("sessions")
    .description("AI Studio sessions");

  sessions
    .command("list", { isDefault: true })
    .description("List AI Studio sessions (owned + shared)")
    .option("--project <id>", "filter to a project's sessions")
    .option("--name <fragment>", "filter by name (case-insensitive)")
    .option("--limit <n>", "max rows (default 50)")
    .option("--offset <n>", "pagination offset (default 0)")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const result: any = await ctx.client.callTool(
        "list_ai_studio_sessions",
        compact({
          project_id: opts.project,
          name: opts.name,
          limit: opts.limit ? Number(opts.limit) : undefined,
          offset: opts.offset ? Number(opts.offset) : undefined,
        }),
      );
      const rows: any[] = result?.sessions ?? result ?? [];
      emit(ctx.out, result, (o) => {
        if (!Array.isArray(rows)) return;
        table(
          o,
          ["id", "name", "role", "items", "created"],
          rows.map((s: any) => [
            String(s.id ?? s.session_id ?? ""),
            String(s.name ?? "").slice(0, 40),
            String(s.role ?? (s.is_owner === false ? "member" : "owner")),
            `${s.image_count ?? 0}i/${s.video_count ?? 0}v/${s.sound_count ?? 0}s`,
            String(s.created_at ?? s.createdAt ?? "").slice(0, 19),
          ]),
        );
      });
    });

  sessions
    .command("current")
    .description("Show the current scope's automatic AI Studio session")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      // The verification RPC runs FIRST: it performs the handshake and can
      // adopt a server re-minted token (secret rotation, account switch),
      // which the client persists via replace(). Describing the store before
      // the call would report — and even link — the superseded session id.
      const knownIds = new Set<string>();
      let listed = false;
      if (ctx.session) {
        // Paginate: absence from the first page is not proof the row does
        // not exist for accounts with many sessions. Bounded sweep; if the
        // account has even more, the conservative outcome is a suppressed
        // URL, never a broken one.
        try {
          for (let offset = 0; offset < 2000; ) {
            const page: any = await ctx.client.callTool(
              "list_ai_studio_sessions",
              { limit: 200, offset },
            );
            const pageRows: any[] = page?.sessions ?? [];
            for (const row of pageRows) {
              const id = row?.id ?? row?.session_id;
              if (typeof id === "string") knownIds.add(id);
            }
            if (pageRows.length < 200) break;
            offset += pageRows.length;
          }
          listed = true;
        } catch {
          listed = false; // offline/unknown → do not advertise the URL
        }
      }
      const info = ctx.session?.describe();
      const record = info?.record ?? null;
      const active = Boolean(record) && !info?.expired;
      const sessionId = active ? (info?.sessionId ?? null) : null;
      // The token reserves an id; the ai_studio_sessions row only exists once
      // it is named or the first generation lands. Verify before advertising
      // a URL, or `sessions current` hands out a link the web app cannot open.
      const created = Boolean(sessionId) && listed && knownIds.has(sessionId!);
      const result = {
        enabled: Boolean(ctx.session),
        scope: info?.scope ?? null,
        active,
        expired: Boolean(info?.expired),
        session_id: sessionId,
        /** False until naming or the first generation creates the row. */
        session_created: created,
        url:
          sessionId && created
            ? `${ctx.baseUrl}/ai-studio?session=${sessionId}`
            : null,
        created_at: active ? (record?.createdAt ?? null) : null,
        last_used_at: active ? (record?.lastUsedAt ?? null) : null,
        file: info?.file ?? null,
        note: ctx.session
          ? active
            ? created
              ? "Project-less generations in this scope share this AI Studio session. `videodraft sessions reset` starts a new one; --session <id> pins a specific session."
              : "Session id reserved for this scope; name it with `videodraft sessions name <title>` or generate the first asset to create it. `videodraft sessions reset` starts a new one; --session <id> pins a specific session."
            : info?.expired
              ? "The previous session idled out (12h); the next command starts a new one. --session <id> pins a specific session instead."
              : "No session yet; the next command creates one. --session <id> pins a specific session instead."
          : 'Disabled via VIDEODRAFT_NO_SESSION; generations fall back to the shared "Agent (MCP)" session unless --session is passed.',
      };
      emit(ctx.out, result, () => {
        const state = !result.enabled
          ? "disabled"
          : result.active
            ? `${result.session_created ? "active" : "reserved"}  session=${result.session_id ?? "?"}`
            : result.expired
              ? "expired"
              : "none yet";
        process.stdout.write(
          `${state}  scope=${result.scope ?? "-"}\n${result.url ? `${result.url}\n` : ""}${result.note}\n`,
        );
      });
    });

  sessions
    .command("name <name>")
    .description("Name the automatic AI Studio session before first use")
    .action(async function (this: Command, name: string) {
      if (process.env.VIDEODRAFT_SESSION?.trim()) {
        throw new UsageError(
          "Cannot name the automatic session while VIDEODRAFT_SESSION is set. Unset it first, or rename the pinned session in AI Studio.",
        );
      }
      const ctx = buildContext(this);
      const result: any = await ctx.client.callTool(
        "name_current_ai_studio_session",
        { name },
      );
      emit(ctx.out, result, () => {
        const session = result?.session ?? result;
        process.stdout.write(
          `${String(session?.name ?? name)}  ${String(session?.id ?? result?.session_id ?? "")}\n`,
        );
      });
    });

  sessions
    .command("reset")
    .description(
      "Forget this connection session so the next generation starts a fresh AI Studio session (--all: every scope)",
    )
    .option("--all", "reset every stored connection session")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      let removed = 0;
      let declined = false;
      if (opts.all) {
        removed = resetAllConnectionSessions();
      } else if (ctx.session) {
        const had = Boolean(ctx.session.describe().record);
        const ran = ctx.session.reset();
        // A declined reset (scope lock unavailable / read-only dir) leaves
        // the record in place — reporting success would let the next
        // invocation silently reuse the "forgotten" token.
        removed = had && ran ? 1 : 0;
        declined = had && !ran;
      }
      const result = {
        reset: removed,
        declined,
        scope: opts.all ? "all" : (ctx.session?.describe().scope ?? null),
      };
      emit(ctx.out, result, () => {
        process.stdout.write(
          removed > 0
            ? `Reset ${removed} connection session${removed === 1 ? "" : "s"}; the next generation starts a new AI Studio session.\n`
            : declined
              ? "Could not reset: the session store is locked or unwritable; the session may still be in use.\n"
              : "Nothing to reset.\n",
        );
      });
    });

  sessions
    .command("create <name>")
    .description(
      "Create an AI Studio session (reuse its id across standalone generations)",
    )
    .option("--project <id>", "attach the session to a project")
    .action(async function (this: Command, name: string) {
      const ctx = buildContext(this);
      const result: any = await ctx.client.callTool(
        "create_ai_studio_session",
        compact({ name, project_id: this.opts<any>().project }),
      );
      emit(ctx.out, result, (o) => {
        const id = result?.session?.id ?? result?.session_id ?? result?.id;
        process.stdout.write(`${id ?? JSON.stringify(result)}\n`);
      });
    });
}
