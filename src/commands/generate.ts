/**
 * `videodraft generate image|video|audio|voiceover|music|sound-effect|dialogue|voice-changer|dub`
 * and `videodraft upscale`.
 *
 * Conventions:
 *  - image/video are async server-side: submit → poll. We wait by default
 *    (spinner) and print/download outputs; --no-wait returns the job id.
 *  - --estimate prints the get_model_costs quote and exits without spending.
 *  - --ref accepts URLs or local file paths; local files are auto-uploaded
 *    via the create_media_upload flow before generating.
 */

import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Option, type Command } from "commander";
import {
  buildContext,
  collect,
  compact,
  imageWaitContext,
  kling45WaitContext,
  sessionArg,
  type CommandContext,
} from "../cli/context.js";
import { emit, fmt, note, spinner } from "../cli/output.js";
import {
  callPaidTool,
  isLostAnswer,
  pollGeneration,
  extractOutputUrls,
  resumeWaitCommand,
  withLostSubmit,
} from "../core/poll.js";
import { klingFinalHint } from "../core/kling-draft.js";
import {
  LYRIA_4_MODEL,
  LYRIA_FALLBACK_MODEL,
  LYRIA_MUSIC_MODELS,
  lyriaMusicRefusal,
} from "../core/lyria-music.js";
import { buildMediaDescriptors } from "../core/media.js";
import {
  downloadOutputs,
  savedLine,
  type DownloadedFile,
} from "../core/download.js";
import { uploadFile } from "../core/upload.js";
import {
  callAudioWithRetry,
  isRetryableAudioError,
} from "../core/audio-retry.js";
import { capture } from "../cli/telemetry.js";
import {
  SIX_RATIOS,
  autoLengthLeavesWan3,
  defaultVideoModel,
  ratioOf,
} from "../core/default-video-model.js";
import { CliError, EXIT, withJobRecovery } from "../core/errors.js";
import { register3DGenerationCommand } from "./model3d.js";

/** Any URI scheme (http(s), gs://, data:, …) passes through; a bare path is a local file. */
const URI_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const VIDEO_SOURCE_RE = /\.(mp4|mov|webm|m4v|gif)(?:[?#].*)?$/i;
const SEED_AUDIO_FORMATS = ["wav", "mp3", "pcm", "ogg_opus"] as const;
const SEED_AUDIO_SAMPLE_RATES = [
  8000, 16000, 24000, 32000, 44100, 48000,
] as const;
const SEED_AUDIO_MODEL_ID = "seed-audio-1.5";
const SEED_AUDIO_PROMPT_MAX_CHARS = 10000;
const SEED_AUDIO_MAX_REFERENCES = 6;
const SEED_AUDIO_DEFAULT_SAMPLE_RATE = 44100;
/** Ogg Opus output exists only at 48 kHz. */
const SEED_AUDIO_OGG_OPUS_SAMPLE_RATE = 48000;
const LYRIA_OUTPUT_FORMATS = ["mp3", "wav"];
/** Lyria 4's reference clip. Mirrors app/config/lyria-music.ts; the server
 *  also checks its length (3-307 s). */
const LYRIA_REFERENCE_AUDIO = {
  extensions: [".mp3", ".wav"],
  maxMegabytes: 70,
};
const ELEVENLABS_MUSIC_MODELS = ["elevenlabs-music-v2.5"];
/** Older ids, still accepted. The server runs them on v2.5. */
const ELEVENLABS_MUSIC_OLD_MODELS = ["elevenlabs-music", "elevenlabs-music-v1"];
const MUSIC_REFERENCE_STRENGTHS = ["low", "medium", "high", "xhigh"];
/**
 * ElevenLabs TTS modes. Every ElevenLabs voice runs on Eleven v4: standard is
 * the default (best quality), turbo is Eleven v4 Turbo (faster, half the
 * price). Google and cloned custom-* voices ignore the mode.
 */
export const VOICEOVER_MODES = ["standard", "turbo"] as const;
export type VoiceoverMode = (typeof VOICEOVER_MODES)[number];
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeGeminiOmniResolutionOption(
  value: unknown,
): "360p" | "720p" | "1080p" | "4k" | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toLowerCase();
  return normalized === "360p" ||
    normalized === "720p" ||
    normalized === "1080p" ||
    normalized === "4k"
    ? normalized
    : undefined;
}

/**
 * Check an ElevenLabs TTS mode flag (`generate voiceover --mode`, `produce
 * --voice-mode`, `costs voiceover --mode`). Left out, it stays undefined so
 * nothing is sent and the server default (standard) applies.
 */
export function parseVoiceoverMode(
  value: unknown,
  flag: string,
): VoiceoverMode | undefined {
  if (value === undefined) return undefined;
  if (!VOICEOVER_MODES.includes(value as VoiceoverMode)) {
    throw new CliError(
      `${flag} must be one of: ${VOICEOVER_MODES.join(", ")}.`,
      EXIT.USAGE,
    );
  }
  return value as VoiceoverMode;
}

function inferDubMediaType(
  source: string,
  explicit?: string,
): "audio" | "video" {
  if (explicit) {
    if (explicit === "audio" || explicit === "video") return explicit;
    throw new Error('--type must be "audio" or "video"');
  }
  return VIDEO_SOURCE_RE.test(source) ? "video" : "audio";
}

/**
 * Resolve reference inputs (images, videos, audio): pass URLs through, upload
 * local files to the CDN first. Unlike the raw MCP tool — which rejects local
 * video/audio paths — the CLI uploads them, so `--ref-video clip.mp4` works.
 */
export async function resolveRefs(
  ctx: CommandContext,
  refs: string[],
): Promise<string[]> {
  const resolved: string[] = [];
  for (const ref of refs) {
    if (URI_SCHEME.test(ref)) {
      resolved.push(ref);
      continue;
    }
    if (!fs.existsSync(ref)) {
      throw new Error(`"${ref}" is neither a URL nor an existing local file.`);
    }
    note(ctx.out, fmt.dim(ctx.out, `Uploading ${ref}…`));
    const uploaded = await uploadFile(ctx.client, ref);
    resolved.push(uploaded.url);
  }
  return resolved;
}

/** A composition plan chunk as the generate_music tool takes it. */
export interface MusicPlanChunk {
  text: string;
  /** Left out, the server uses 20000. */
  duration_ms?: number;
  positive_styles: string[];
  negative_styles?: string[];
  context_adherence?: string;
  audio_reference?: {
    audio_url: string;
    start_ms?: number;
    end_ms?: number;
    strength?: string;
  };
  [key: string]: unknown;
}

/**
 * Parse repeatable `--section "<seconds>|<styles>|<text>"` into composition
 * plan chunks. Styles are comma-separated; a literal "\n" in the text becomes
 * a line break. Only the first two "|" split, so lyrics may contain more.
 * An empty length means 20 seconds and empty text means an instrumental part.
 */
export function parseMusicSections(values: string[]): MusicPlanChunk[] {
  return values.map((value) => {
    const first = value.indexOf("|");
    const second = first < 0 ? -1 : value.indexOf("|", first + 1);
    if (first < 0 || second < 0) {
      throw new CliError(
        `--section expects "<seconds>|<styles>|<text>", got: ${value}`,
        EXIT.USAGE,
      );
    }
    const rawSeconds = value.slice(0, first).trim();
    const seconds = rawSeconds ? Number(rawSeconds) : 20;
    if (!Number.isFinite(seconds) || seconds < 3 || seconds > 120) {
      throw new CliError(
        `--section "${value}" needs a length from 3 to 120 seconds.`,
        EXIT.USAGE,
      );
    }
    const styles = value
      .slice(first + 1, second)
      .split(",")
      .map((style) => style.trim())
      .filter(Boolean);
    const text =
      value
        .slice(second + 1)
        .replace(/\\n/g, "\n")
        .trim() || "{instrumental}";
    return {
      text,
      duration_ms: Math.round(seconds * 1000),
      positive_styles: styles,
    };
  });
}

/** The server's composition plan limits (app/config/elevenlabs-audio.ts). */
const MUSIC_PLAN_LIMITS = {
  maxChunks: 30,
  chunkMinMs: 3_000,
  chunkMaxMs: 120_000,
  defaultChunkMs: 20_000,
  totalMaxMs: 300_000,
};

/**
 * Seconds a composition plan runs, checked the way the server checks it: a
 * chunk without duration_ms runs 20 seconds, each chunk runs 3 to 120
 * seconds, and a plan has 1 to 30 chunks totaling at most 300 seconds.
 */
export function musicPlanSeconds(chunks: MusicPlanChunk[]): number {
  if (chunks.length < 1 || chunks.length > MUSIC_PLAN_LIMITS.maxChunks) {
    throw new CliError(
      `A composition plan needs 1 to ${MUSIC_PLAN_LIMITS.maxChunks} chunks.`,
      EXIT.USAGE,
    );
  }
  let totalMs = 0;
  chunks.forEach((chunk, index) => {
    const durationMs = chunk?.duration_ms ?? MUSIC_PLAN_LIMITS.defaultChunkMs;
    if (
      !Number.isInteger(durationMs) ||
      durationMs < MUSIC_PLAN_LIMITS.chunkMinMs ||
      durationMs > MUSIC_PLAN_LIMITS.chunkMaxMs
    ) {
      throw new CliError(
        `Plan chunk ${index + 1}: duration_ms must be a whole number from ${MUSIC_PLAN_LIMITS.chunkMinMs} to ${MUSIC_PLAN_LIMITS.chunkMaxMs}.`,
        EXIT.USAGE,
      );
    }
    totalMs += durationMs;
  });
  if (totalMs > MUSIC_PLAN_LIMITS.totalMaxMs) {
    throw new CliError(
      `The plan adds up to ${totalMs / 1000}s. A track can be up to ${MUSIC_PLAN_LIMITS.totalMaxMs / 1000}s.`,
      EXIT.USAGE,
    );
  }
  return totalMs / 1000;
}

/**
 * Load `--plan` from a JSON file path or inline JSON. Accepts
 * `{"chunks": [...]}` or a bare chunk array. Returns the plan plus the
 * directory that relative audio_reference paths resolve against.
 */
export function loadMusicPlan(value: string): {
  plan: { chunks: MusicPlanChunk[] };
  baseDir: string;
} {
  const trimmed = value.trim();
  const inline = trimmed.startsWith("{") || trimmed.startsWith("[");
  if (!inline && !fs.existsSync(value)) {
    throw new CliError(
      `--plan "${value}" is neither inline JSON nor an existing file.`,
      EXIT.USAGE,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(inline ? trimmed : fs.readFileSync(value, "utf8"));
  } catch (error) {
    throw new CliError(
      `--plan is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      EXIT.USAGE,
    );
  }
  const chunks = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? (parsed as { chunks?: unknown }).chunks
      : undefined;
  if (!Array.isArray(chunks) || chunks.length === 0) {
    throw new CliError(
      '--plan needs a "chunks" list with at least one chunk.',
      EXIT.USAGE,
    );
  }
  return {
    plan: { chunks: chunks as MusicPlanChunk[] },
    baseDir: inline ? process.cwd() : path.dirname(path.resolve(value)),
  };
}

/** Upload any local audio_reference files in a plan and swap in their URLs. */
async function resolveMusicPlanReferences(
  ctx: CommandContext,
  chunks: MusicPlanChunk[],
  baseDir: string,
): Promise<MusicPlanChunk[]> {
  const resolved: MusicPlanChunk[] = [];
  for (const chunk of chunks) {
    const source = chunk?.audio_reference?.audio_url;
    if (typeof source !== "string" || URI_SCHEME.test(source)) {
      resolved.push(chunk);
      continue;
    }
    const localPath = path.resolve(baseDir, source);
    const uploaded = await resolveRefs(ctx, [localPath]);
    resolved.push({
      ...chunk,
      audio_reference: { ...chunk.audio_reference!, audio_url: uploaded[0]! },
    });
  }
  return resolved;
}

/** Parse repeatable `--segment "prompt text:seconds"` into multi_prompt entries. */
export function parseSegments(
  values: string[],
): Array<{ prompt: string; duration: number }> {
  return values.map((v) => {
    const i = v.lastIndexOf(":");
    if (i <= 0 || i === v.length - 1) {
      throw new CliError(
        `--segment expects "prompt:seconds", got: ${v}`,
        EXIT.USAGE,
      );
    }
    const prompt = v.slice(0, i).trim();
    const duration = Number(v.slice(i + 1));
    if (!prompt || !Number.isFinite(duration) || duration <= 0) {
      throw new CliError(
        `--segment "${v}" must be "<prompt>:<positive seconds>".`,
        EXIT.USAGE,
      );
    }
    return { prompt, duration };
  });
}

/**
 * Parse repeatable `--keyframe "<url|file>@<seconds>"` into FLUX 3 keyframes.
 * The URL comes first and the position last, split on the LAST `@` so URLs
 * containing one (signed links, userinfo) still parse.
 */
export function parseKeyframes(
  values: string[],
): Array<{ source: string; time_seconds: number }> {
  return values.map((value) => {
    const separator = value.lastIndexOf("@");
    if (separator <= 0 || separator === value.length - 1) {
      throw new CliError(
        `--keyframe expects "<url|file>@<seconds>", got: ${value}`,
        EXIT.USAGE,
      );
    }
    const source = value.slice(0, separator).trim();
    const timeSeconds = Number(value.slice(separator + 1));
    if (!source || !Number.isFinite(timeSeconds) || timeSeconds < 0) {
      throw new CliError(
        `--keyframe "${value}" must be "<url|file>@<seconds>" with a non-negative time.`,
        EXIT.USAGE,
      );
    }
    return { source, time_seconds: timeSeconds };
  });
}

export interface KlingElementArg {
  frontal_image_url?: string;
  reference_image_urls?: string[];
  video_url?: string;
  voice_id?: string;
}

/**
 * Parse repeatable Kling element JSON. `@path.json` is supported for scripts;
 * each value/file may contain one object or an array of objects.
 */
export function parseKlingElements(values: string[]): KlingElementArg[] {
  const parsed: KlingElementArg[] = [];
  for (const value of values) {
    let raw = value;
    if (value.startsWith("@")) {
      const path = value.slice(1);
      if (!path || !fs.existsSync(path)) {
        throw new CliError(
          `--element file does not exist: ${path || value}`,
          EXIT.USAGE,
        );
      }
      raw = fs.readFileSync(path, "utf8");
    }
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch (error) {
      throw new CliError(
        `--element must be valid JSON or @path.json: ${error instanceof Error ? error.message : String(error)}`,
        EXIT.USAGE,
      );
    }
    const entries = Array.isArray(decoded) ? decoded : [decoded];
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        throw new CliError(
          `--element entry ${index + 1} must be a JSON object.`,
          EXIT.USAGE,
        );
      }
      const item = entry as Record<string, unknown>;
      const frontal = item.frontal_image_url ?? item.frontalImageUrl;
      const refs = item.reference_image_urls ?? item.referenceImageUrls;
      const video = item.video_url ?? item.videoUrl;
      const voice = item.voice_id ?? item.voiceId;
      if (
        frontal !== undefined &&
        (typeof frontal !== "string" || !frontal.trim())
      ) {
        throw new CliError(
          "--element frontal_image_url must be a non-empty string.",
          EXIT.USAGE,
        );
      }
      if (
        refs !== undefined &&
        (!Array.isArray(refs) ||
          refs.some((ref) => typeof ref !== "string" || !ref.trim()))
      ) {
        throw new CliError(
          "--element reference_image_urls must be an array of non-empty strings.",
          EXIT.USAGE,
        );
      }
      if (video !== undefined && (typeof video !== "string" || !video.trim())) {
        throw new CliError(
          "--element video_url must be a non-empty string.",
          EXIT.USAGE,
        );
      }
      if (
        voice !== undefined &&
        (typeof voice !== "string" ||
          !voice.trim() ||
          voice.trim().length > 512)
      ) {
        throw new CliError(
          "--element voice_id must be a non-empty string no longer than 512 characters. Do not coerce numeric-looking IDs to numbers.",
          EXIT.USAGE,
        );
      }
      parsed.push({
        ...(frontal ? { frontal_image_url: frontal.trim() } : {}),
        ...(refs
          ? {
              reference_image_urls: (refs as string[]).map((ref) => ref.trim()),
            }
          : {}),
        ...(video ? { video_url: video.trim() } : {}),
        ...(voice ? { voice_id: voice.trim() } : {}),
      });
    }
  }
  return parsed;
}

export async function resolveKlingElements(
  ctx: CommandContext,
  elements: KlingElementArg[],
): Promise<KlingElementArg[]> {
  return Promise.all(
    elements.map(async (element) => ({
      ...(element.frontal_image_url
        ? {
            frontal_image_url: (
              await resolveRefs(ctx, [element.frontal_image_url])
            )[0],
          }
        : {}),
      ...(element.reference_image_urls
        ? {
            reference_image_urls: await resolveRefs(
              ctx,
              element.reference_image_urls,
            ),
          }
        : {}),
      ...(element.video_url
        ? { video_url: (await resolveRefs(ctx, [element.video_url]))[0] }
        : {}),
      ...(element.voice_id ? { voice_id: element.voice_id } : {}),
    })),
  );
}

function optionalPositiveNumber(
  value: unknown,
  label: string,
  integer = false,
): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (
    !Number.isFinite(parsed) ||
    parsed <= 0 ||
    (integer && !Number.isInteger(parsed))
  ) {
    throw new CliError(
      `${label} must be a positive${integer ? " whole" : ""} number.`,
      EXIT.USAGE,
    );
  }
  return parsed;
}

/**
 * Kling 4.0 and Kling 4.0 Flash, its faster and cheaper 720p tier, share one
 * contract for generation and for video edits. The CLI cannot import the web
 * app's app/config/kling-4.ts, so this mirrors only what differs between the
 * tiers; the server enforces the same limits.
 */
export interface Kling4CliTier {
  /** Generation model (text, image and reference to video). */
  model: string;
  name: string;
  /** Video edit model. */
  editModel: string;
  editName: string;
  /** Longest output in whole seconds, for generation and edits (min 3). */
  maxSeconds: number;
  resolutions: readonly string[];
  /** --segment shots (multi_prompt). */
  multiShot: boolean;
  /** --end-image in image-to-video. */
  endFrame: boolean;
  /** voice_id on --element entries. */
  voices: boolean;
  /** Reference videos and video elements together, in seconds. */
  maxCombinedVideoSeconds: number;
}

export const KLING_4_CLI_TIERS: readonly Kling4CliTier[] = [
  {
    model: "kling-4.0",
    name: "Kling 4.0",
    editModel: "kling-4.0-video-edit",
    editName: "Kling 4.0 Video Edit",
    maxSeconds: 30,
    resolutions: ["720p", "1080p"],
    multiShot: true,
    endFrame: true,
    voices: true,
    maxCombinedVideoSeconds: 30,
  },
  {
    model: "kling-4.0-flash",
    name: "Kling 4.0 Flash",
    editModel: "kling-4.0-flash-video-edit",
    editName: "Kling 4.0 Flash Video Edit",
    maxSeconds: 20,
    resolutions: ["720p"],
    multiShot: false,
    endFrame: false,
    voices: false,
    maxCombinedVideoSeconds: 20,
  },
];

/** The Kling 4.0 tier a generation model id belongs to, if any. */
export function kling4GenerationTier(
  model: string | undefined,
): Kling4CliTier | undefined {
  return KLING_4_CLI_TIERS.find((tier) => tier.model === model);
}

/** The Kling 4.0 tier a video edit model id belongs to, if any. */
export function kling4EditTier(
  model: string | undefined,
): Kling4CliTier | undefined {
  return KLING_4_CLI_TIERS.find((tier) => tier.editModel === model);
}

/**
 * Kling 4.5 Preview: a prompt, a --start-image with an optional --end-image, or
 * up to 9 --ref images, at 1080p or as a 480p draft that finalize-draft renders
 * at 1080p. It is its own model, not a Kling 4.0 tier: it takes no reference
 * videos, elements, voices or --segment shots. Mirrors app/config/kling-45.ts.
 */
export const KLING_45_MODEL = "kling-4.5-preview";
const KLING_45_ALIASES = [
  "kling45",
  "kling4.5",
  "kling-4.5",
  "kling-4-5",
  "kling-v4.5",
  "kling_4_5",
];
export const KLING_45_ASPECT_RATIOS = [
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "3:4",
  "21:9",
];
export const KLING_45_LIMITS = {
  minSeconds: 3,
  maxSeconds: 45,
  images: 9,
  /** A prompt may use its share of both counts, up to one in total. */
  englishChars: 52_000,
  otherChars: 22_000,
} as const;

/** True for Kling 4.5 Preview or one of its aliases. */
export function isKling45CliModel(model: unknown): boolean {
  return (
    model === KLING_45_MODEL ||
    (typeof model === "string" && KLING_45_ALIASES.includes(model))
  );
}

/** Share of Kling 4.5's prompt budget a prompt uses. Over 1 is refused. */
export function kling45PromptUsage(prompt: string): number {
  let english = 0;
  let other = 0;
  // Iterating by code point counts an emoji once, as the server does.
  for (const character of prompt) {
    if (character.codePointAt(0)! < 0x80) english += 1;
    else other += 1;
  }
  return (
    english / KLING_45_LIMITS.englishChars + other / KLING_45_LIMITS.otherChars
  );
}

/** Sand AI MAGI-2 on Atlas Cloud. Mirrors app/config/magi-2.ts. */
export const MAGI_2_MODEL = "magi-2";
const MAGI_2_ALIASES = ["magi2", "magi_2"];
export const MAGI_2_ASPECT_RATIOS = [
  "16:9",
  "9:16",
  "21:9",
  "4:3",
  "3:4",
  "1:1",
];
export const MAGI_2_LIMITS = {
  minSeconds: 4,
  maxSeconds: 30,
  images: 10,
  videos: 5,
  audios: 5,
} as const;

/** True for MAGI-2 or one of its aliases. */
export function isMagi2CliModel(model: unknown): boolean {
  return (
    model === MAGI_2_MODEL ||
    (typeof model === "string" && MAGI_2_ALIASES.includes(model))
  );
}

/**
 * HappyWan (Alibaba, on Fal): one model with five modes. The inputs pick the
 * mode: text, frames, references, or --source-video with --video-task edit or
 * --extend. Limits mirror the server's. HappyWan Prime (happy-wan-prime) is
 * the same model on Alibaba's faster tier: same modes, inputs and limits, a
 * higher output price and a lower input-video price.
 */
export const HAPPY_WAN_MODEL = "happy-wan";
export const HAPPY_WAN_PRIME_MODEL = "happy-wan-prime";
const HAPPY_WAN_ALIASES = ["happywan", "happy_wan"];
const HAPPY_WAN_PRIME_ALIASES = [
  "happywanprime",
  "happy_wan_prime",
  "happywan-prime",
];
export const HAPPY_WAN_ASPECT_RATIOS = [
  "adaptive",
  "21:9",
  "16:9",
  "4:3",
  "1:1",
  "3:4",
  "9:16",
];
export const HAPPY_WAN_LIMITS = {
  minSeconds: 2,
  maxSeconds: 45,
  promptChars: 20_000,
  images: 50,
  videos: 10,
  /** Reference clips allowed beside a --source-video. */
  sourceModeVideos: 9,
  audios: 10,
  /** Every input video second together, the source included. */
  maxInputVideoSeconds: 45,
} as const;

/** True for HappyWan Prime or one of its aliases. */
export function isHappyWanPrimeCliModel(model: unknown): boolean {
  return (
    model === HAPPY_WAN_PRIME_MODEL ||
    (typeof model === "string" && HAPPY_WAN_PRIME_ALIASES.includes(model))
  );
}

/** True for HappyWan, HappyWan Prime, or one of their aliases. */
export function isHappyWanCliModel(model: unknown): boolean {
  return (
    model === HAPPY_WAN_MODEL ||
    (typeof model === "string" && HAPPY_WAN_ALIASES.includes(model)) ||
    isHappyWanPrimeCliModel(model)
  );
}

/** The canonical id for a HappyWan model or alias. */
export function happyWanCliModelId(model: unknown): string {
  return isHappyWanPrimeCliModel(model)
    ? HAPPY_WAN_PRIME_MODEL
    : HAPPY_WAN_MODEL;
}

/**
 * Muse Video 2 (Meta, on Fal): one model with five modes, picked by the inputs
 * as on HappyWan: text, one --start-image, references, or --source-video with
 * --video-task edit or --extend. Always 720p with sound. An edit keeps its
 * source's length unless --duration sets one, and takes --ar. Mirrors
 * app/config/muse-video-2.ts.
 */
export const MUSE_VIDEO_2_MODEL = "muse-video-2";
const MUSE_VIDEO_2_ALIASES = ["muse-video", "musevideo2", "muse_video_2"];
export const MUSE_VIDEO_2_ASPECT_RATIOS = [
  "auto",
  "21:9",
  "16:9",
  "4:3",
  "1:1",
  "3:4",
  "9:16",
];
export const MUSE_VIDEO_2_LIMITS = {
  minSeconds: 4,
  maxSeconds: 30,
  promptChars: 10_000,
  /** Fal adds its own first-frame line to a --start-image prompt. */
  framesPromptChars: 9_964,
  images: 20,
  videos: 5,
  /** Reference clips beside an edit source. An extension takes none. */
  editVideos: 4,
  audios: 5,
  /** Each input video. */
  minClipSeconds: 4,
  /** Every input video second together. An extension takes a longer source
   *  and uses its last 30 s. */
  maxInputVideoSeconds: 30,
  /** Only bounds the --source-seconds flag; an extension has no length cap. */
  maxExtendSourceSeconds: 3_600,
} as const;

/** How long an edit without --duration is: its source, to the nearest second. */
export function museVideo2EditSeconds(sourceSeconds: number): number {
  const { minSeconds, maxSeconds } = MUSE_VIDEO_2_LIMITS;
  return Math.min(maxSeconds, Math.max(minSeconds, Math.round(sourceSeconds)));
}

/** True for Muse Video 2 or one of its aliases. */
export function isMuseVideo2CliModel(model: unknown): boolean {
  return (
    model === MUSE_VIDEO_2_MODEL ||
    (typeof model === "string" && MUSE_VIDEO_2_ALIASES.includes(model))
  );
}

/**
 * FLUX 3.1 (Black Forest Labs, on Fal): text, one --start-image, or 1-8
 * references in total across --ref, --ref-video and --ref-audio. --quality
 * quality (default) or fast; flux-3.1-fast is the fast speed by name. Audio
 * is always on. Mirrors app/config/flux-3-1.ts.
 */
export const FLUX_3_1_MODEL = "flux-3.1";
export const FLUX_3_1_FAST_MODEL = "flux-3.1-fast";
const FLUX_3_1_ALIASES = ["flux31", "flux_3_1", "flux-3-1", "flux3.1"];
const FLUX_3_1_FAST_ALIASES = [
  FLUX_3_1_FAST_MODEL,
  "flux31fast",
  "flux31-fast",
  "flux_3_1_fast",
  "flux-3-1-fast",
];
export const FLUX_3_1_RESOLUTIONS = ["720p", "1080p", "1440p", "2160p"];
export const FLUX_3_1_ASPECT_RATIOS = [
  "auto",
  "21:9",
  "2:1",
  "16:9",
  "4:3",
  "1:1",
  "3:4",
  "9:16",
  "9:21",
];
export const FLUX_3_1_LIMITS = {
  minSeconds: 5,
  maxSeconds: 20,
  references: 8,
} as const;

/** True for flux-3.1-fast or one of its aliases. */
export function isFlux31FastCliModel(model: unknown): boolean {
  return typeof model === "string" && FLUX_3_1_FAST_ALIASES.includes(model);
}

/** True for FLUX 3.1 (either speed) or one of its aliases. */
export function isFlux31CliModel(model: unknown): boolean {
  return (
    model === FLUX_3_1_MODEL ||
    (typeof model === "string" && FLUX_3_1_ALIASES.includes(model)) ||
    isFlux31FastCliModel(model)
  );
}

/** FLUX 3.1 resolution label, accepting 4k/2k spellings; null if invalid. */
export function normalizeFlux31CliResolution(value: unknown): string | null {
  const raw = String(value).trim().toLowerCase();
  if (raw === "720p" || raw === "hd") return "720p";
  if (raw === "1080p" || raw === "fhd") return "1080p";
  if (raw === "1440p" || raw === "2k" || raw === "qhd") return "1440p";
  if (raw === "2160p" || raw === "4k" || raw === "uhd") return "2160p";
  return null;
}

/**
 * PixVerse V7 (on Fal): text, one --start-image, or references across --ref,
 * --ref-video and --ref-audio with at least one image or video. One take of
 * 3-60 s at 480p to 2K. Audio is optional and free; reference video seconds
 * are billed. Mirrors app/config/pixverse-v7.ts.
 */
export const PIXVERSE_V7_MODEL = "pixverse-v7";
const PIXVERSE_V7_ALIASES = [
  "pixverse",
  "pixverse7",
  "pixversev7",
  "pixverse_v7",
  "pixverse-7",
];
export const PIXVERSE_V7_RESOLUTIONS = ["480p", "720p", "1080p", "2K"];
export const PIXVERSE_V7_ASPECT_RATIOS = [
  "auto",
  "16:9",
  "9:16",
  "1:1",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "21:9",
];
export const PIXVERSE_V7_LIMITS = {
  minSeconds: 3,
  maxSeconds: 60,
  promptChars: 20_000,
  images: 30,
  videos: 5,
  audios: 5,
  /** Each reference clip, and all of one kind together. */
  minClipSeconds: 3,
  maxCombinedVideoSeconds: 30,
  maxSeed: 2_147_483_647,
} as const;

/** True for PixVerse V7 or one of its aliases. */
export function isPixverseV7CliModel(model: unknown): boolean {
  return (
    model === PIXVERSE_V7_MODEL ||
    (typeof model === "string" && PIXVERSE_V7_ALIASES.includes(model))
  );
}

/** PixVerse V7 resolution label, accepting 2k and 1440p; null if invalid. */
export function normalizePixverseV7CliResolution(
  value: unknown,
): string | null {
  const raw = String(value).trim().toLowerCase();
  if (raw === "2k" || raw === "1440p") return "2K";
  return ["480p", "720p", "1080p"].includes(raw) ? raw : null;
}

/** Seedance 2.6: 4-30 s with sound at 720p, 1080p or 4K. */
const SEEDANCE_26_MODEL = "seedance-2.6";
const SEEDANCE_26_ALIASES = ["seedance26", "seedance-2-6", "seedance2.6"];
/** Seedance 2.6 Flash: 4-30 s with sound at 480p, 720p or 1080p. */
const SEEDANCE_26_FLASH_MODEL = "seedance-2.6-flash";
const SEEDANCE_26_FLASH_ALIASES = [
  "seedance26flash",
  "seedance-2-6-flash",
  "seedance2.6-flash",
];

/**
 * Seedance models whose limits are checked here, so a request they can't take
 * stops before an upload or a quote. The server checks the same ones.
 */
const SEEDANCE_LIMITS: Record<
  string,
  {
    name: string;
    resolutions: string[];
    images: number;
    videos: number;
    audios: number;
  }
> = {
  [SEEDANCE_26_MODEL]: {
    name: "Seedance 2.6",
    resolutions: ["720p", "1080p", "4k"],
    images: 30,
    videos: 10,
    audios: 10,
  },
  [SEEDANCE_26_FLASH_MODEL]: {
    name: "Seedance 2.6 Flash",
    resolutions: ["480p", "720p", "1080p"],
    images: 10,
    videos: 5,
    audios: 5,
  },
  "seedance-2.5-flash": {
    name: "Seedance 2.5 Flash",
    resolutions: ["480p", "720p"],
    images: 10,
    videos: 5,
    audios: 5,
  },
};

/**
 * Widest combined reference-video window any model accepts, used only to parse
 * the flag before the model is known. `refVideoSecondsWindow` holds the real
 * per-model limits.
 */
const REF_VIDEO_SECONDS_MAX = HAPPY_WAN_LIMITS.maxInputVideoSeconds;

/**
 * Combined reference-video seconds a model accepts, or null when this CLI
 * does not expose a duration window for it. Pricing still decides separately
 * whether those input seconds are billable.
 */
function refVideoSecondsWindow(model: string | undefined): number | null {
  const kling4Tier = kling4GenerationTier(model);
  if (kling4Tier) return kling4Tier.maxCombinedVideoSeconds;
  switch (model) {
    case HAPPY_WAN_MODEL:
    case HAPPY_WAN_PRIME_MODEL:
      return HAPPY_WAN_LIMITS.maxInputVideoSeconds;
    case SEEDANCE_26_MODEL:
    case SEEDANCE_26_FLASH_MODEL:
    case "seedance-2.5-flash":
    case "seedance-2.5":
    case MAGI_2_MODEL:
    case PIXVERSE_V7_MODEL:
      return 30;
    case MUSE_VIDEO_2_MODEL:
      return MUSE_VIDEO_2_LIMITS.maxInputVideoSeconds;
    case "seedance-2":
    case "minimax-h3":
    case "minimax-h3-max":
    case "wan-3.0":
      return 15;
    default:
      return null;
  }
}

function optionalRangedNumber(
  value: unknown,
  label: string,
  min: number,
  max: number,
  integer = false,
): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (
    !Number.isFinite(parsed) ||
    parsed < min ||
    parsed > max ||
    (integer && !Number.isInteger(parsed))
  ) {
    throw new CliError(
      `${label} must be ${integer ? "a whole number " : ""}from ${min} to ${max}.`,
      EXIT.USAGE,
    );
  }
  return parsed;
}

function optionalSeed(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new CliError("--seed must be a safe integer.", EXIT.USAGE);
  }
  return parsed;
}

/** --thinking-level: minimal, medium or high (Nano Banana 3 and 2.1), or undefined. */
function optionalThinkingLevel(
  value: unknown,
): "minimal" | "medium" | "high" | undefined {
  if (value === undefined) return undefined;
  const level = String(value).trim().toLowerCase();
  if (level !== "minimal" && level !== "medium" && level !== "high")
    throw new CliError(
      "--thinking-level must be minimal, medium or high.",
      EXIT.USAGE,
    );
  return level;
}

/** --gif / --frames / --frame-ms: GPT Image 2.6 animated GIF fields. Either
 *  frame flag implies --gif. */
export function gifImageOptions(opts: {
  gif?: boolean;
  frames?: unknown;
  frameMs?: unknown;
}): {
  output_format?: "gif";
  frame_count?: number;
  frame_duration_ms?: number;
} {
  const integer = (
    value: unknown,
    flag: string,
    min: number,
    max: number,
  ): number | undefined => {
    if (value === undefined) return undefined;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < min || parsed > max)
      throw new CliError(
        `${flag} must be an integer from ${min} to ${max}.`,
        EXIT.USAGE,
      );
    return parsed;
  };
  const frameCount = integer(opts.frames, "--frames", 2, 16);
  const frameDurationMs = integer(opts.frameMs, "--frame-ms", 20, 2000);
  if (!opts.gif && frameCount === undefined && frameDurationMs === undefined)
    return {};
  return {
    output_format: "gif",
    ...(frameCount !== undefined ? { frame_count: frameCount } : {}),
    ...(frameDurationMs !== undefined
      ? { frame_duration_ms: frameDurationMs }
      : {}),
  };
}

function optionalBooleanChoice(
  value: unknown,
  label: string,
): boolean | undefined {
  if (value === undefined) return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (["true", "on", "yes", "1"].includes(normalized)) return true;
  if (["false", "off", "no", "0"].includes(normalized)) return false;
  throw new CliError(
    `${label} must be true or false (on/off and yes/no are also accepted).`,
    EXIT.USAGE,
  );
}

/** Check a local Lyria 4 clip before uploading it. The server checks links. */
function assertLyriaReferenceFile(source: string): void {
  if (URI_SCHEME.test(source)) return;
  if (!fs.existsSync(source))
    throw new CliError(`Reference clip does not exist: ${source}`, EXIT.USAGE);
  if (
    !LYRIA_REFERENCE_AUDIO.extensions.includes(
      path.extname(source).toLowerCase(),
    )
  )
    throw new CliError(
      "Lyria 4 --ref-audio must be an MP3 or WAV file.",
      EXIT.USAGE,
    );
  if (
    fs.statSync(source).size >
    LYRIA_REFERENCE_AUDIO.maxMegabytes * 1024 * 1024
  )
    throw new CliError(
      `Lyria 4 --ref-audio can be up to ${LYRIA_REFERENCE_AUDIO.maxMegabytes} MB.`,
      EXIT.USAGE,
    );
}

/**
 * The Lyria model a server runs when `generate_music` gets no model: Lyria 4,
 * or Lyria 3.5 with reference images or on a personal Fal key. An older server
 * lists no Lyria 4 and runs Lyria 3.5, or Lyria 3 Clip before that. Only used
 * to price an estimate, so a catalog failure assumes a current server.
 */
async function serverDefaultMusicModel(
  ctx: CommandContext,
  hasImages: boolean,
): Promise<string> {
  try {
    const catalog: any = await ctx.client.callTool(
      "list_available_audio_models",
      {},
    );
    const ids: string[] = (catalog?.models ?? []).map((m: any) =>
      String(m?.id),
    );
    if (ids.includes(LYRIA_4_MODEL)) {
      const falKey = (catalog?.byok?.providers ?? []).includes("fal");
      return hasImages || falKey ? LYRIA_FALLBACK_MODEL : LYRIA_4_MODEL;
    }
    return ids.includes(LYRIA_FALLBACK_MODEL)
      ? LYRIA_FALLBACK_MODEL
      : "lyria-3-clip-preview";
  } catch {
    return hasImages ? LYRIA_FALLBACK_MODEL : LYRIA_4_MODEL;
  }
}

async function printEstimate(
  ctx: CommandContext,
  params: {
    model?: string;
    type: "image" | "video" | "audio";
    duration?: number;
    autoDuration?: boolean;
    resolution?: string;
    quality?: string;
    aspectRatio?: string;
    renderingSpeed?: string;
    audio?: boolean;
    num?: number;
    referenceImageCount?: number;
    imageOptions?: Record<string, unknown>;
    referenceVideoDurationSeconds?: number;
    referenceAudioDurationSeconds?: number;
    voiceControl?: boolean;
    /** Reference inputs are billed but their durations were not supplied. */
    lowerBoundReason?: string;
    upperBoundReason?: string;
  },
): Promise<void> {
  const estimate = await ctx.client.callTool(
    "get_model_costs",
    compact({
      ...params.imageOptions,
      model_id: params.model,
      type: params.type,
      duration_seconds: params.duration,
      auto_duration: params.autoDuration ? true : undefined,
      resolution: params.resolution,
      quality: params.quality,
      aspect_ratio: params.aspectRatio,
      rendering_speed: params.renderingSpeed,
      generate_audio: params.audio,
      reference_image_count: params.referenceImageCount,
      reference_video_duration_seconds: params.referenceVideoDurationSeconds,
      reference_audio_duration_seconds: params.referenceAudioDurationSeconds,
      voice_control: params.voiceControl ? true : undefined,
      num_images: params.num,
    }),
  );
  emit(ctx.out, {
    estimate,
    note: params.lowerBoundReason
      ? `No credits were spent (--estimate). LOWER BOUND: ${params.lowerBoundReason}`
      : (params.upperBoundReason ?? "No credits were spent (--estimate)."),
    ...(params.upperBoundReason ? { upper_bound: true } : {}),
    ...(params.lowerBoundReason ? { lower_bound: true } : {}),
  });
}

export interface SubmitWaitOptions {
  wait: boolean;
  download?: string;
  label: string;
}

/** Shared submit → poll → download tail for async generations. */
export async function handleAsyncJob(
  ctx: CommandContext,
  submitted: any,
  options: SubmitWaitOptions,
): Promise<void> {
  const jobId: string | undefined = submitted?.job_id ?? submitted?.jobId;
  if (!jobId || !options.wait) {
    emit(ctx.out, submitted, (o) => {
      note(o, `Submitted${jobId ? ` — job ${jobId}` : ""}.`);
      if (jobId) note(o, fmt.dim(o, `Poll with: videodraft status ${jobId}`));
    });
    return;
  }

  // Whatever runs this command may stop it before the job is done, so the ID
  // has to be out first. A terminal already shows it in the spinner.
  if (!process.stderr.isTTY)
    note(
      ctx.out,
      fmt.dim(
        ctx.out,
        `Job ${jobId} started. If this command stops early, pick the job up with: ${resumeWaitCommand([jobId], ctx.timeoutMs)}`,
      ),
    );
  const spin = spinner(ctx.out, `${options.label} (job ${jobId})…`);
  try {
    const result = await pollGeneration(ctx.client, jobId, {
      intervalMs: ctx.intervalMs,
      timeoutMs: ctx.timeoutMs,
      adaptive: ctx.adaptive,
      onTick: (status) =>
        spin.update(`${options.label}: ${status} (job ${jobId})`),
    });
    spin.stop();

    if (result.status === "failed") {
      emit(ctx.out, { job_id: jobId, ...result.payload }, (o) => {
        note(
          o,
          fmt.red(
            o,
            `Job ${jobId} failed: ${result.payload?.error ?? "unknown error"}`,
          ),
        );
      });
      process.exitCode = 1;
      return;
    }

    let downloaded: DownloadedFile[] | undefined;
    if (options.download && result.outputUrls.length > 0) {
      try {
        downloaded = await downloadOutputs(
          result.outputUrls,
          options.download,
          { job_id: jobId },
        );
      } catch (error) {
        throw withJobRecovery(
          error,
          [jobId],
          `videodraft wait ${jobId} --download ${JSON.stringify(options.download)}`,
          "The job is done. Save its files again with:",
        );
      }
    }
    const media = buildMediaDescriptors(
      result.outputUrls,
      result.payload?.type,
    );
    const interactionId =
      result.payload?.interaction_id ??
      submitted?.geminiOmniInteractionId ??
      submitted?.interaction_id;
    // What the server decided at submit: the model it ran when none was named,
    // sound that was not asked for, and a setting a provider key changed.
    const notes: Record<string, string> = {};
    for (const key of ["model_note", "audio_note", "key_note"])
      if (submitted?.[key]) notes[key] = submitted[key];
    emit(
      ctx.out,
      {
        job_id: jobId,
        status: result.status,
        outputs: result.outputUrls,
        outputMetadata: result.payload?.outputMetadata,
        ...(result.payload?.draft ? { draft: result.payload.draft } : {}),
        ...(interactionId ? { interaction_id: interactionId } : {}),
        ...(result.payload?.video_task
          ? { video_task: result.payload.video_task }
          : {}),
        ...(result.payload?.cumulative_duration_seconds !== undefined
          ? {
              cumulative_duration_seconds:
                result.payload.cumulative_duration_seconds,
            }
          : {}),
        ...(result.payload?.continuation_available !== undefined
          ? {
              continuation_available: result.payload.continuation_available,
            }
          : {}),
        ...(result.payload?.continuation_unavailable_reason
          ? {
              continuation_unavailable_reason:
                result.payload.continuation_unavailable_reason,
            }
          : {}),
        downloaded_files: downloaded,
        output_media: media,
        ...notes,
        // The draft already had this final, so nothing was charged for it.
        ...(submitted?.alreadyStarted ? { alreadyStarted: true } : {}),
      },
      (o) => {
        note(o, fmt.green(o, `Completed — job ${jobId}`));
        for (const text of Object.values(notes)) note(o, fmt.dim(o, text));
        if (result.payload?.draft?.canFinalize)
          note(
            o,
            klingFinalHint(result.payload.draft, jobId) ??
              `Render final with videodraft finalize-draft ${jobId} --resolution 1080p`,
          );
        if (interactionId && result.payload?.continuation_available !== false) {
          note(
            o,
            fmt.dim(
              o,
              `Interaction ID: ${interactionId} (use with --previous-interaction-id)`,
            ),
          );
        } else if (
          interactionId &&
          result.payload?.continuation_available === false
        ) {
          note(
            o,
            fmt.dim(
              o,
              `Interaction ID: ${interactionId} (continuation unavailable${result.payload?.continuation_unavailable_reason ? `: ${result.payload.continuation_unavailable_reason}` : ""})`,
            ),
          );
        }
        for (const url of result.outputUrls) process.stdout.write(`${url}\n`);
        for (const file of downloaded ?? [])
          note(o, fmt.dim(o, savedLine(file)));
      },
    );
  } catch (err) {
    spin.stop();
    throw err;
  }
}

export function parseContextWindowBox(value: string | undefined) {
  if (value === undefined) return undefined;
  const coordinates = value.split(",").map((part) => part.trim());
  if (
    coordinates.length !== 4 ||
    !coordinates.every(
      (part) => /^\d+$/.test(part) && Number.isSafeInteger(Number(part)),
    )
  ) {
    throw new CliError(
      "--context-window-box requires four comma-separated nonnegative integers.",
      EXIT.USAGE,
    );
  }
  const [x_min, y_min, x_max, y_max] = coordinates.map(Number);
  return { x_min, y_min, x_max, y_max };
}

export function parseImageColor(value: string): {
  r: number;
  g: number;
  b: number;
} {
  if (!/^#?[0-9a-f]{6}$/i.test(value))
    throw new CliError(
      "Colors must be six hexadecimal digits, e.g. #7f3f98.",
      EXIT.USAGE,
    );
  const hex = value.replace(/^#/, "");
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

/** Still formats an image model can return. The server refuses webp on every
 *  model but Muse Image 2, before anything is charged. */
export const IMAGE_OUTPUT_FORMATS = ["png", "jpeg", "webp"];

export function registerGenerateCommands(program: Command): void {
  const generate = program
    .command("generate")
    .description("Generate images, video, audio and 3D assets");

  register3DGenerationCommand(generate);

  generate
    .command("image [prompt...]")
    .description("Generate an image (async; waits by default)")
    .option(
      "--model <id|name>",
      "image model id or display name (default nano-banana-3); run `videodraft models image`",
    )
    .option(
      "--ar <ratio>",
      'aspect ratio, e.g. "16:9" (Nano Banana 3 also "4:1", "1:4", "8:1", "1:8"; FLUX 3 also "auto"; Muse Image 2 "auto" or any ratio from 1:4 to 4:1)',
    )
    .option(
      "--resolution <res>",
      'e.g. "1K", "1.5K", "2K", "4K", or "8K" on Nano Banana 3',
    )
    .option(
      "--background <mode>",
      "Nano Banana 3 and Seedream 5.5: auto, opaque or transparent. Ideogram 4.6 generation and regular edits: opaque or transparent.",
    )
    .option(
      "--format <format>",
      "output format. Seedream 5.5: png (default) or jpeg. Muse Image 2: jpeg (default), png or webp",
    )
    .option(
      "--quality <tier>",
      "Ideogram 4.6: very_low (up to 2K), low, medium (default), high. GPT Image 2.6: auto (default), low, medium, high, xhigh, max",
    )
    .option(
      "--rendering-speed <tier>",
      "Rendering speed for legacy image models. Current Ideogram models use --quality.",
    )
    .option(
      "--temperature <n>",
      "Nano Banana Pro/2 creativity (0-2); not on 3 or 2.1",
    )
    .option(
      "--google-search-grounding <true|false>",
      "Nano Banana 3/2.1/Pro/2 Google Search grounding (no extra charge)",
    )
    .option(
      "--thinking-level <level>",
      "Nano Banana 3 and 2.1 thinking: minimal (default) | medium | high (slower; complex layouts, dense text; no extra charge)",
    )
    .option("--horizontal-angle <degrees>", "Qwen horizontal rotation (0-360)")
    .option("--vertical-angle <degrees>", "Qwen elevation (-30 to 90)")
    .option("--zoom <n>", "Qwen zoom (0-10)")
    .option(
      "--recraft-color <hex>",
      "Recraft RGB palette color, e.g. #7f3f98 (repeat up to five)",
      collect,
      [],
    )
    .option(
      "--recraft-background <hex>",
      "Recraft background color, e.g. #ffffff",
    )
    .option(
      "--gif",
      "GPT Image 2.6 animated GIF (looping); frame size follows --ar, --resolution does not apply",
    )
    .option(
      "--frames <n>",
      "GIF frames, 2-16 (default 8; 2-8 cost the same); implies --gif",
    )
    .option(
      "--frame-ms <ms>",
      "GIF milliseconds per frame, 20-2000 (default 120); implies --gif",
    )
    .option(
      "--num <n>",
      "variations in one call (Muse Image 2: 1-10, Ideogram 4.6: 1-8, Seedream 5.5: 1-6, GPT Image 2.6 and FLUX 3: 1-4)",
    )
    .option("--seed <n>", "seed (supported models only, e.g. Ideogram 4.6)")
    .option(
      "--ref <url|file>",
      "reference image (repeatable; local files are uploaded)",
      collect,
      [],
    )
    .option(
      "--video-ref <url|file>",
      "video reference, nano-banana-3, nano-banana-2.1 and nano-banana-2 only (http(s)/gs:///YouTube, or local file)",
    )
    .option(
      "--source-image <url|file>",
      "Ideogram 4.6 editing source; --ref adds up to four extra references (three with a mask)",
    )
    .option(
      "--mask <url|file>",
      "Ideogram 4.6 edit mask: black edits, white preserves; match source dimensions",
    )
    .option(
      "--edit-precision <mode>",
      "Ideogram 4.6 edit precision: regular (default) | high; high/masked edits require Auto size",
    )
    .option(
      "--context-window <mode>",
      "Ideogram 4.6 high precision: none or auto (requires mask)",
    )
    .option(
      "--context-window-box <xmin,ymin,xmax,ymax>",
      "Ideogram 4.6 high precision: region in source pixels, with exclusive maxima",
    )
    .option(
      "--prompt-expansion <true|false>",
      "prompt expansion (default true): Ideogram 4.6 text-to-image, FLUX 3 generation and edits",
    )
    .option(
      "--image-width <px>",
      "Ideogram 4.6, Seedream 5.5 or Muse Image 2 custom width (with --image-height)",
    )
    .option("--image-height <px>", "custom height, with --image-width")
    .option(
      "--watermark",
      "Seedream 5.5: add Fal's visible watermark (Fal or VideoDraft only)",
    )
    .option("--style <id>", "style preset id")
    .option("--project <id>", "attach to a project")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option(
      "--scene <n>",
      "0-based scene index (with --project: writes onto that shot)",
    )
    .option("--shot <n>", "0-based shot index")
    .option(
      "--download <path>",
      "download outputs (template: {job_id} {index} {ext})",
    )
    .option("--no-wait", "submit and return the job id immediately")
    .option("--estimate", "print the cost estimate and exit (spends nothing)")
    .action(async function (this: Command, promptWords: string[]) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const prompt = promptWords.join(" ");
      if (
        opts.format &&
        (opts.gif || opts.frames !== undefined || opts.frameMs !== undefined)
      )
        throw new CliError(
          "--format cannot be combined with GIF options.",
          EXIT.USAGE,
        );
      if (opts.format && !IMAGE_OUTPUT_FORMATS.includes(opts.format))
        throw new CliError(
          "--format must be png, jpeg or webp (webp on Muse Image 2 only).",
          EXIT.USAGE,
        );
      const imageOptions = {
        context_window: opts.contextWindow,
        context_window_box: parseContextWindowBox(opts.contextWindowBox),
        background: opts.background,
        ...(opts.watermark ? { watermark: true } : {}),
        ...(opts.format ? { output_format: opts.format } : {}),
        edit_precision: opts.editPrecision,
        enable_prompt_expansion: optionalBooleanChoice(
          opts.promptExpansion,
          "--prompt-expansion",
        ),
        image_width:
          opts.imageWidth !== undefined ? Number(opts.imageWidth) : undefined,
        image_height:
          opts.imageHeight !== undefined ? Number(opts.imageHeight) : undefined,
        temperature: optionalRangedNumber(
          opts.temperature,
          "--temperature",
          0,
          2,
        ),
        google_search_grounding: optionalBooleanChoice(
          opts.googleSearchGrounding,
          "--google-search-grounding",
        ),
        thinking_level: optionalThinkingLevel(opts.thinkingLevel),
        horizontal_angle: optionalRangedNumber(
          opts.horizontalAngle,
          "--horizontal-angle",
          0,
          360,
        ),
        vertical_angle: optionalRangedNumber(
          opts.verticalAngle,
          "--vertical-angle",
          -30,
          90,
        ),
        zoom: optionalRangedNumber(opts.zoom, "--zoom", 0, 10),
        recraft_colors: opts.recraftColor?.length
          ? opts.recraftColor.map(parseImageColor)
          : undefined,
        recraft_background_color: opts.recraftBackground
          ? parseImageColor(opts.recraftBackground)
          : undefined,
        ...gifImageOptions(opts),
      };
      const imageSeed = optionalSeed(opts.seed);

      if (opts.estimate) {
        await printEstimate(ctx, {
          // Cost lookup needs a concrete model. Keep runtime generation
          // model-less so the server can still make its task-aware choice.
          model: opts.model ?? "nano-banana-3",
          type: "image",
          aspectRatio: opts.ar,
          resolution: opts.resolution,
          quality: opts.quality,
          renderingSpeed: opts.renderingSpeed,
          num: opts.num ? Number(opts.num) : undefined,
          imageOptions: {
            ...imageOptions,
            seed: imageSeed,
            ...(opts.mask ? { mask_url: "https://example.com/mask.png" } : {}),
          },
          // grok-imagine-2.0 bills 1 credit per reference image on top of the
          // resolution x quality matrix. Without this the quote omits the
          // surcharge entirely (two 2K-medium outputs with 3 refs quoted 16,
          // deducted 22). Only sent when refs exist, so a plain estimate call
          // keeps its existing shape.
          ...((opts.ref?.length ?? 0) + (opts.sourceImage ? 1 : 0) > 0
            ? {
                referenceImageCount:
                  (opts.ref?.length ?? 0) + (opts.sourceImage ? 1 : 0),
              }
            : {}),
        });
        return;
      }

      const [refs, videoRef, sourceImage, maskUrl] = await Promise.all([
        resolveRefs(ctx, opts.ref ?? []),
        opts.videoRef
          ? resolveRefs(ctx, [opts.videoRef]).then((r) => r[0])
          : undefined,
        opts.sourceImage
          ? resolveRefs(ctx, [opts.sourceImage]).then((r) => r[0])
          : undefined,
        opts.mask ? resolveRefs(ctx, [opts.mask]).then((r) => r[0]) : undefined,
      ]);
      capture("cli_generate", {
        kind: "image",
        model: opts.model ?? "default",
        wait: opts.wait !== false,
      });
      const submitted = await callPaidTool(
        ctx.client,
        "generate_image",
        compact({
          ...imageOptions,
          source_image: sourceImage,
          mask_url: maskUrl,
          prompt,
          model: opts.model,
          aspect_ratio: opts.ar,
          resolution: opts.resolution,
          quality: opts.quality,
          rendering_speed: opts.renderingSpeed,
          num_images: opts.num ? Number(opts.num) : undefined,
          seed: imageSeed,
          reference_images: refs.length > 0 ? refs : undefined,
          video_url: videoRef,
          style: opts.style,
          project_id: opts.project,
          session_id: sessionArg(this, opts),
          scene_index:
            opts.scene !== undefined ? Number(opts.scene) : undefined,
          shot_index: opts.shot !== undefined ? Number(opts.shot) : undefined,
        }),
      );
      await handleAsyncJob(imageWaitContext(ctx, opts.resolution), submitted, {
        wait: opts.wait !== false,
        download: opts.download,
        label:
          imageOptions.output_format === "gif"
            ? "Generating GIF"
            : "Generating image",
      });
    });

  generate
    .command("video [prompt...]")
    .description(
      "Generate a video clip (async; per-second pricing, see --estimate)",
    )
    .option(
      "--model <id>",
      "video model id (task-aware when omitted; Grok 1.5 supports text, first frame, or 1-7 image refs; flux-3.1-fast is FLUX 3.1 at --quality fast)",
    )
    .option("--ar <ratio>", 'aspect ratio, e.g. "16:9", "9:16"')
    .option("--duration <seconds>", "clip duration in seconds")
    .option(
      "--auto-duration",
      "Wan 3.0, HappyWan, Seedance 2/2.5/2.6, FLUX 3.1 or Gemini Omni: automatic duration. Omni bills the task maximum; Wan, HappyWan, FLUX 3.1 and Seedance reserve the ceiling (45s on HappyWan, 20s on FLUX 3.1) and reconcile unused credits. FLUX 3 Max requires a fixed 5-20s duration.",
    )
    .option(
      "--draft",
      "make a 480p draft that finalize-draft renders as a final: Seedance 2.5 when --model is omitted, or --model kling-4.5-preview (finish it within about an hour)",
    )
    .option(
      "--idempotency-key <key>",
      "reuse a key when retrying the same Seedance draft or MAGI-2 submission (MAGI-2: a UUID)",
    )
    .option(
      "--resolution <res>",
      'e.g. "360p", "720p", "1080p", "2K", "4K" (Seedance 2.6: 720p, 1080p or 4K; Seedance 2.6 Flash: 480p, 720p or 1080p; Kling 4.5 Preview: 480p, which is a draft, or 1080p; FLUX 3.1: 720p, 1080p, 1440p or 2160p/4k; PixVerse V7: 480p, 720p, 1080p or 2K; Muse Video 2: 720p only)',
    )
    .option(
      "--quality <tier>",
      'e.g. "mini", "fast", "standard", "quality", "pro" (FLUX 3.1: quality or fast)',
    )
    .option("--audio", "generate native model audio")
    .option("--no-audio", "disable native model audio")
    // Retired Seedance real-people flags: still accepted so old scripts keep
    // working, but hidden and never sent.
    .addOption(new Option("--allow-real-people").hideHelp())
    .addOption(new Option("--no-allow-real-people").hideHelp())
    .option("--start-image <url|file>", "start frame (image-to-video)")
    .option(
      "--end-image <url|file>",
      "end frame (supported models only; works without --start-image on HappyWan)",
    )
    .option("--ref <url|file>", "reference image (repeatable)", collect, [])
    .option(
      "--source-video <url|file>",
      "source video to edit or extend (local file uploaded). Gemini Omni 1.2 Flash: edit 3-15s or extend 1-30s, and --ref-video cannot accompany it. HappyWan: a 2-45s source with --video-task edit or --extend, plus any --ref, --ref-video (up to 9) and --ref-audio. Muse Video 2: a 4-30s source with --video-task edit (which keeps its length unless --duration is set), or any longer one with --extend (it uses the last 30s), plus --ref, --ref-audio and, for an edit, up to 4 --ref-video",
    )
    .option(
      "--source-seconds <seconds>",
      "HappyWan or Muse Video 2 --estimate: length of --source-video. It is billed as input (up to 30s on Muse Video 2), and an edit's output follows it (on Muse Video 2, unless --duration is set)",
    )
    .option(
      "--ref-video <url|file>",
      "creative reference video (repeatable; Gemini Omni 1.2 Flash accepts up to 3 of <=15s each; one ref with no --source-video remains a legacy source edit; HappyWan accepts up to 10, or 9 beside --source-video; FLUX 3.1 shares 8 references across --ref, --ref-video and --ref-audio; PixVerse V7 accepts up to 5, 30s combined; Muse Video 2 accepts up to 5, or 4 beside an edit source, 30s combined; local files uploaded)",
      collect,
      [],
    )
    .option(
      "--ref-video-duration <seconds>",
      "Gemini Omni 1.2 Flash: measured duration matching each creative --ref-video by index (repeatable; optional because the server measures public videos)",
      collect,
      [],
    )
    .option(
      "--ref-audio <url|file>",
      "reference audio (repeatable; Wan 3.0, HappyWan, MiniMax H3, MiniMax H3 Max, Seedance 2/2.5/2.6, MAGI-2, FLUX 3.1, PixVerse V7, or Muse Video 2; local files uploaded)",
      collect,
      [],
    )
    .option(
      "--element <json|@file>",
      'Kling structured element, e.g. \'{"video_url":"actor.mp4","voice_id":"123..."}\' (repeatable; object or array JSON)',
      collect,
      [],
    )
    .option(
      "--voice-id <id>",
      "Kling 2.6 Pro custom voice ID (repeatable, max 2; cite as <<<voice_1>>> / <<<voice_2>>>)",
      collect,
      [],
    )
    .option(
      "--ref-video-seconds <seconds>",
      "combined reference-video duration for an exact --estimate (Seedance 2.x, Kling 4.0, Kling 4.0 Flash, HappyWan, Muse Video 2 and PixVerse V7 bill input seconds, MiniMax H3 Max bills them as reference tokens; MiniMax H3 and Wan 3.0 do not). Max 45s on HappyWan (with --source-seconds), 30s on Seedance 2.5 and 2.6, Kling 4.0, PixVerse V7 and Muse Video 2 (with an edit's --source-seconds), 20s on Kling 4.0 Flash, 15s elsewhere",
    )
    .option(
      "--ref-audio-seconds <seconds>",
      "combined reference-audio duration for an exact --estimate. MiniMax H3 Max bills reference audio as pooled tokens; no other model bills it",
    )
    .option(
      "--keyframe <url|file@seconds>",
      "FLUX 3 Max keyframe pinned to a moment, e.g. shot.png@2.5 (repeatable, max 10; local files uploaded)",
      collect,
      [],
    )
    .option(
      "--segment <prompt:seconds>",
      "multi-prompt segment (repeatable; Kling 4.0 / 3.0 / 3.0 Turbo / O3)",
      collect,
      [],
    )
    .option(
      "--reasoning-level <level>",
      "FLUX 3 Max: high (default) or low (faster)",
    )
    .option("--cfg-scale <n>", "Kling 3.0/2.5 Pro prompt adherence (0-1)")
    .option(
      "--negative <text>",
      "what to avoid: kling-3.0, kling-2.6-pro, kling-2.5-pro or wan27 only. Elsewhere, Kling 4.5 and 4.0 included, say it in the prompt",
    )
    .option(
      "--camera-fixed",
      "Lock camera motion when supported by the selected model",
    )
    .option(
      "--prompt-expansion <true|false>",
      "Wan 3.0 only: enable or disable prompt expansion (default true)",
    )
    .option(
      "--prompt-expansion-mode <mode>",
      "MiniMax H3 Max only: disabled, balanced (default), or quality",
    )
    .option(
      "--safety-checker <true|false>",
      "MiniMax H3 Max / Happy Horse: opt into provider safety checking (off by default)",
    )
    .option(
      "--thinking",
      "Wan 3.0 only: enable provider thinking; required with --file-url/--web-url",
    )
    .option(
      "--file-url <url>",
      "Wan 3.0 reference mode: public document URL (requires --thinking)",
    )
    .option(
      "--web-url <url>",
      "Wan 3.0 reference mode: public webpage URL (requires --thinking)",
    )
    .option(
      "--previous-interaction-id <id>",
      "Gemini Omni 1.2 Flash: continue an earlier generation; with --extend, append 3-10s up to 40s total. The prior output becomes the source, so it must be <=30s to extend or <=15s to edit, --ref-video cannot accompany it, and new dialogue needs a silent source (unsupported with Fal BYOK)",
    )
    .option(
      "--video-task <task>",
      "Gemini Omni 1.2 Flash mode: generate, edit, or extend. HappyWan and Muse Video 2: edit or extend, with --source-video",
    )
    .option(
      "--extend",
      "shorthand for --video-task extend. Gemini Omni 1.2 Flash: append an explicit 3-10s to a 1-30s uploaded source or prior interaction, up to 40s total. HappyWan: continue --source-video by --duration seconds (2-45 or --auto-duration); returns only the new segment. Muse Video 2: the same, 4-30 seconds",
    )
    .option("--seed <n>", "seed")
    .option("--project <id>", "attach to a project")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option("--scene <n>", "0-based scene index")
    .option("--shot <n>", "0-based shot index")
    .option(
      "--download <path>",
      "download outputs (template: {job_id} {index} {ext})",
    )
    .option("--no-wait", "submit and return the job id immediately")
    .option("--estimate", "print the cost estimate and exit (spends nothing)")
    .action(async function (this: Command, promptWords: string[] = []) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const isKling45Request = isKling45CliModel(opts.model);
      if (isKling45Request) opts.model = KLING_45_MODEL;
      if (SEEDANCE_26_ALIASES.includes(opts.model))
        opts.model = SEEDANCE_26_MODEL;
      if (SEEDANCE_26_FLASH_ALIASES.includes(opts.model))
        opts.model = SEEDANCE_26_FLASH_MODEL;
      if (
        opts.draft &&
        (opts.model === SEEDANCE_26_MODEL ||
          opts.model === SEEDANCE_26_FLASH_MODEL)
      )
        throw new CliError(
          `${SEEDANCE_LIMITS[opts.model]!.name} has no Draft mode. Use --draft with --model seedance-2.5 or kling-4.5-preview.`,
          EXIT.USAGE,
        );
      if (
        opts.idempotencyKey &&
        !opts.draft &&
        !isMagi2CliModel(opts.model) &&
        !isKling45Request
      )
        throw new CliError(
          "--idempotency-key applies only with --draft or --model magi-2.",
          EXIT.USAGE,
        );
      if (
        opts.idempotencyKey &&
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          String(opts.idempotencyKey),
        ) &&
        isMagi2CliModel(opts.model)
      )
        throw new CliError(
          "MAGI-2 --idempotency-key must be a UUID.",
          EXIT.USAGE,
        );
      if (opts.draft && isKling45Request) {
        // Every 480p Kling 4.5 clip is a draft, so the flag only picks 480p.
        // It is not sent: the Seedance server check below is for that field.
        if (
          opts.resolution &&
          String(opts.resolution).trim().toLowerCase() !== "480p"
        )
          throw new CliError(
            "Kling 4.5 Preview drafts are 480p. Remove --resolution, or remove --draft to render at 1080p.",
            EXIT.USAGE,
          );
        opts.resolution = "480p";
        opts.draft = undefined;
      }
      if (opts.draft) {
        if (
          opts.model &&
          ![
            "seedance-2.5",
            "seedance-2-5",
            "seedance25",
            "seedance2.5",
          ].includes(opts.model)
        )
          throw new CliError(
            "--draft requires standard Seedance 2.5 or --model kling-4.5-preview.",
            EXIT.USAGE,
          );
        if (opts.resolution && opts.resolution !== "480p")
          throw new CliError(
            "Seedance drafts require --resolution 480p or no resolution flag.",
            EXIT.USAGE,
          );
        opts.model = "seedance-2.5";
        opts.resolution = "480p";
        // Earlier servers may ignore an unrecognized field on generate_video.
        const catalog = await ctx.client.callTool("get_tool_catalog", {
          category: "asset_generation",
          lane: "assets",
          guidance: "none",
        });
        if (
          !catalog?.tools?.some(
            (t: { name: string }) => t.name === "finalize_seedance_draft",
          )
        )
          throw new CliError(
            "This VideoDraft server does not support Seedance drafts.",
          );
      }
      if (["wan-2.7", "wan27", "wan-2.7-ref-edit"].includes(opts.model)) {
        throw new CliError(
          "Wan 2.7 is retired from VideoDraft generation. Use --model wan-3.0.",
          EXIT.USAGE,
        );
      }
      // prompt is OPTIONAL: Kling 3.0 / 3.0 Turbo / O3 allow multi-prompt-only
      // calls, and Kling 3.0 Turbo allows image-to-video with no prompt.
      const prompt = promptWords.join(" ").trim();
      const duration = optionalPositiveNumber(opts.duration, "--duration");
      const promptExpansion = optionalBooleanChoice(
        opts.promptExpansion,
        "--prompt-expansion",
      );
      const safetyChecker = optionalBooleanChoice(
        opts.safetyChecker,
        "--safety-checker",
      );
      const promptExpansionMode =
        opts.promptExpansionMode === undefined
          ? undefined
          : String(opts.promptExpansionMode).trim().toLowerCase();
      if (
        promptExpansionMode !== undefined &&
        !["disabled", "balanced", "quality"].includes(promptExpansionMode)
      ) {
        throw new CliError(
          "--prompt-expansion-mode must be disabled, balanced, or quality.",
          EXIT.USAGE,
        );
      }
      // Parsed against the WIDEST window any model accepts. The real limit is
      // per model — Seedance 2.5 takes 30 combined reference seconds where 2.0
      // takes 15 — and the model is not resolved until the estimate
      // branch below, which is where the exact limit is enforced. A global 15
      // here rejected perfectly valid 2.5 commands before they were ever
      // priced.
      const refVideoSeconds = optionalRangedNumber(
        opts.refVideoSeconds,
        "--ref-video-seconds",
        0,
        REF_VIDEO_SECONDS_MAX,
      );
      // H3 Max bills reference audio as pooled tokens, so an audio-bearing
      // estimate needs its combined duration to be exact.
      const refAudioSeconds = optionalRangedNumber(
        opts.refAudioSeconds,
        "--ref-audio-seconds",
        0,
        15,
      );
      // HappyWan and Muse Video 2 bill their source video as input, and an
      // edit's output follows it (on Muse Video 2, unless --duration is set),
      // so an exact estimate needs the source length. Muse Video 2 extends a
      // source of any length.
      const sourceSeconds = isMuseVideo2CliModel(opts.model)
        ? optionalRangedNumber(
            opts.sourceSeconds,
            "--source-seconds",
            MUSE_VIDEO_2_LIMITS.minClipSeconds,
            MUSE_VIDEO_2_LIMITS.maxExtendSourceSeconds,
          )
        : optionalRangedNumber(
            opts.sourceSeconds,
            "--source-seconds",
            HAPPY_WAN_LIMITS.minSeconds,
            HAPPY_WAN_LIMITS.maxSeconds,
          );
      if (
        [
          "gemini-omni-1.1-flash",
          "gemini-omni-1.1-flash-preview",
          "gemini-omni-flash",
          "gemini-omni-flash-preview",
        ].includes(opts.model)
      )
        opts.model = "gemini-omni-1.2-flash";
      const referenceVideoDurations = (opts.refVideoDuration ?? []).map(
        (raw: string) => Number(raw),
      );
      if (
        referenceVideoDurations.some(
          (seconds: number) =>
            !Number.isFinite(seconds) || seconds <= 0 || seconds > 15,
        )
      ) {
        throw new CliError(
          "Each --ref-video-duration must be positive, at most 15 seconds.",
          EXIT.USAGE,
        );
      }
      const seed = optionalSeed(opts.seed);
      const cfgScale = optionalRangedNumber(opts.cfgScale, "--cfg-scale", 0, 1);
      if (
        cfgScale !== undefined &&
        !["kling-3.0", "kling-2.5-pro"].includes(opts.model)
      )
        throw new CliError(
          "--cfg-scale requires --model kling-3.0 or kling-2.5-pro.",
          EXIT.USAGE,
        );
      if (opts.autoDuration && duration !== undefined)
        throw new CliError(
          "--auto-duration and --duration are mutually exclusive.",
          EXIT.USAGE,
        );
      if (
        ["kling4", "kling-4", "kling-v4", "kling_4"].includes(
          String(opts.model || ""),
        )
      )
        opts.model = "kling-4.0";
      if (
        [
          "kling4-flash",
          "kling-4-flash",
          "kling-v4-flash",
          "kling_4_flash",
        ].includes(String(opts.model || ""))
      )
        opts.model = "kling-4.0-flash";
      if (
        ["seedance25flash", "seedance-2-5-flash"].includes(
          String(opts.model || ""),
        )
      )
        opts.model = "seedance-2.5-flash";
      // Gemini extends a source by up to 10 s, with two images and no other
      // clips. HappyWan is the next model that extends.
      if (
        !opts.model &&
        opts.sourceVideo &&
        (opts.extend || /^\s*extend\s*$/i.test(opts.videoTask ?? "")) &&
        !opts.previousInteractionId &&
        referenceVideoDurations.length === 0 &&
        ((duration ?? 0) > 10 ||
          (opts.ref?.length ?? 0) > 2 ||
          (opts.refVideo?.length ?? 0) > 0 ||
          (opts.refAudio?.length ?? 0) > 0)
      )
        opts.model = HAPPY_WAN_MODEL;
      if (isHappyWanCliModel(opts.model))
        opts.model = happyWanCliModelId(opts.model);
      if (isFlux31CliModel(opts.model)) {
        // The fast id is FLUX 3.1 at --quality fast.
        const fastModel = isFlux31FastCliModel(opts.model);
        const quality =
          opts.quality === undefined
            ? undefined
            : String(opts.quality).trim().toLowerCase();
        if (
          quality !== undefined &&
          !["quality", "standard", "fast"].includes(quality)
        )
          throw new CliError(
            "FLUX 3.1 --quality must be quality (default) or fast.",
            EXIT.USAGE,
          );
        if (fastModel && quality !== undefined && quality !== "fast")
          throw new CliError(
            `${opts.model} is FLUX 3.1 at --quality fast; drop --quality, or use --model flux-3.1.`,
            EXIT.USAGE,
          );
        opts.model = FLUX_3_1_MODEL;
        opts.quality = fastModel
          ? "fast"
          : quality === "standard"
            ? "quality"
            : quality;
        const unsupported = [
          opts.endImage ? "--end-image" : null,
          (opts.keyframe?.length ?? 0) > 0 ? "--keyframe" : null,
          opts.seed !== undefined ? "--seed" : null,
          opts.audio === false ? "--no-audio" : null,
          opts.negative !== undefined ? "--negative" : null,
          opts.cameraFixed ? "--camera-fixed" : null,
          (opts.segment?.length ?? 0) > 0 ? "--segment" : null,
          (opts.element?.length ?? 0) > 0 ? "--element" : null,
          (opts.voiceId?.length ?? 0) > 0 ? "--voice-id" : null,
          opts.sourceVideo ? "--source-video" : null,
          opts.videoTask || opts.extend ? "--video-task/--extend" : null,
          opts.previousInteractionId ? "--previous-interaction-id" : null,
          opts.draft ? "--draft" : null,
          opts.reasoningLevel !== undefined ? "--reasoning-level" : null,
          opts.cfgScale !== undefined ? "--cfg-scale" : null,
        ].filter((flag): flag is string => flag !== null);
        if (unsupported.length > 0)
          throw new CliError(
            `FLUX 3.1 does not support ${unsupported.join(", ")}. Use --model flux-3-max for an end frame, keyframes, a seed or silent output.`,
            EXIT.USAGE,
          );
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) ||
            duration < FLUX_3_1_LIMITS.minSeconds ||
            duration > FLUX_3_1_LIMITS.maxSeconds)
        )
          throw new CliError(
            "FLUX 3.1 --duration must be a whole second from 5 to 20, or use --auto-duration.",
            EXIT.USAGE,
          );
        if (opts.resolution !== undefined) {
          const resolution = normalizeFlux31CliResolution(opts.resolution);
          if (!resolution)
            throw new CliError(
              "FLUX 3.1 --resolution must be 720p, 1080p, 1440p or 2160p (4k).",
              EXIT.USAGE,
            );
          opts.resolution = resolution;
        }
        if (opts.ar !== undefined && !FLUX_3_1_ASPECT_RATIOS.includes(opts.ar))
          throw new CliError(
            `FLUX 3.1 --ar must be one of ${FLUX_3_1_ASPECT_RATIOS.join(", ")}.`,
            EXIT.USAGE,
          );
        const references =
          (opts.ref?.length ?? 0) +
          (opts.refVideo?.length ?? 0) +
          (opts.refAudio?.length ?? 0);
        if (references > FLUX_3_1_LIMITS.references)
          throw new CliError(
            `FLUX 3.1 takes at most ${FLUX_3_1_LIMITS.references} references in total across --ref, --ref-video and --ref-audio.`,
            EXIT.USAGE,
          );
        if (opts.startImage && references > 0)
          throw new CliError(
            "FLUX 3.1 cannot combine --start-image with references. Pass the image as the first --ref instead.",
            EXIT.USAGE,
          );
      }
      if (isKling45Request) {
        const references: number = opts.ref?.length ?? 0;
        const unsupported = [
          (opts.refVideo?.length ?? 0) > 0 ? "--ref-video" : null,
          (opts.refAudio?.length ?? 0) > 0 ? "--ref-audio" : null,
          (opts.element?.length ?? 0) > 0 ? "--element" : null,
          (opts.voiceId?.length ?? 0) > 0 ? "--voice-id" : null,
          (opts.segment?.length ?? 0) > 0 ? "--segment" : null,
          (opts.keyframe?.length ?? 0) > 0 ? "--keyframe" : null,
          opts.autoDuration ? "--auto-duration" : null,
          opts.seed !== undefined ? "--seed" : null,
          opts.negative !== undefined ? "--negative" : null,
          opts.quality !== undefined ? "--quality" : null,
          opts.audio === false ? "--no-audio" : null,
          opts.cameraFixed ? "--camera-fixed" : null,
          opts.idempotencyKey !== undefined ? "--idempotency-key" : null,
        ].filter((flag): flag is string => flag !== null);
        if (unsupported.length > 0)
          throw new CliError(
            `Kling 4.5 Preview does not support ${unsupported.join(", ")}. It takes a prompt, --start-image with an optional --end-image, or up to 9 --ref images, and its audio is always on. Use --model kling-3.0 or kling-o3 for elements, voices, --segment shots or silent clips, and seedance-2.6 for reference videos and audio.`,
            EXIT.USAGE,
          );
        if (references > 0 && (opts.startImage || opts.endImage))
          throw new CliError(
            "Kling 4.5 Preview takes --start-image and --end-image, or --ref images, not both. Remove one kind.",
            EXIT.USAGE,
          );
        if (references > KLING_45_LIMITS.images)
          throw new CliError(
            `Kling 4.5 Preview takes at most 9 --ref images; got ${references}. Use --model seedance-2.6 for up to 30.`,
            EXIT.USAGE,
          );
        if (references > 0 && !prompt.trim())
          throw new CliError(
            "Kling 4.5 Preview needs a prompt with --ref images. Cite them as @Image1, @Image2.",
            EXIT.USAGE,
          );
        const missing = references
          ? (prompt.match(/@image_?\d+/gi) ?? []).filter((citation) => {
              const number = Number(citation.replace(/\D/g, ""));
              return number < 1 || number > references;
            })
          : [];
        if (missing.length > 0)
          throw new CliError(
            `The prompt cites ${Array.from(new Set(missing)).join(", ")}, but there ${references === 1 ? "is 1 --ref image" : `are ${references} --ref images`}. Add the image or fix the citation.`,
            EXIT.USAGE,
          );
        if (opts.endImage && !opts.startImage)
          throw new CliError(
            "Kling 4.5 Preview --end-image requires --start-image. Add one, or remove --end-image.",
            EXIT.USAGE,
          );
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) ||
            duration < KLING_45_LIMITS.minSeconds ||
            duration > KLING_45_LIMITS.maxSeconds)
        )
          throw new CliError(
            "Kling 4.5 Preview --duration must be a whole second from 3 to 45.",
            EXIT.USAGE,
          );
        if (opts.resolution !== undefined) {
          const resolution = String(opts.resolution).trim().toLowerCase();
          if (!["480p", "1080p"].includes(resolution))
            throw new CliError(
              "Kling 4.5 Preview --resolution must be 480p (a draft) or 1080p.",
              EXIT.USAGE,
            );
          opts.resolution = resolution;
        }
        if (opts.startImage && opts.ar)
          throw new CliError(
            "Kling 4.5 Preview follows the shape of the start image; remove --ar.",
            EXIT.USAGE,
          );
        if (opts.ar && !KLING_45_ASPECT_RATIOS.includes(String(opts.ar)))
          throw new CliError(
            `Kling 4.5 Preview --ar must be one of ${KLING_45_ASPECT_RATIOS.join(", ")}.`,
            EXIT.USAGE,
          );
        if (kling45PromptUsage(prompt) > 1)
          throw new CliError(
            "The prompt is too long for Kling 4.5 Preview. It accepts up to 52,000 English characters or 22,000 characters in other languages.",
            EXIT.USAGE,
          );
      }
      if (isPixverseV7CliModel(opts.model)) {
        opts.model = PIXVERSE_V7_MODEL;
        const unsupported = [
          opts.endImage ? "--end-image" : null,
          (opts.keyframe?.length ?? 0) > 0 ? "--keyframe" : null,
          opts.sourceVideo ? "--source-video" : null,
          opts.videoTask || opts.extend ? "--video-task/--extend" : null,
          opts.previousInteractionId ? "--previous-interaction-id" : null,
          (opts.segment?.length ?? 0) > 0 ? "--segment" : null,
          (opts.element?.length ?? 0) > 0 ? "--element" : null,
          (opts.voiceId?.length ?? 0) > 0 ? "--voice-id" : null,
          opts.autoDuration ? "--auto-duration" : null,
          opts.quality !== undefined ? "--quality" : null,
          opts.negative !== undefined ? "--negative" : null,
          opts.cameraFixed ? "--camera-fixed" : null,
          opts.reasoningLevel !== undefined ? "--reasoning-level" : null,
        ].filter((flag): flag is string => flag !== null);
        if (unsupported.length > 0)
          throw new CliError(
            `PixVerse V7 does not support ${unsupported.join(", ")}. It takes a prompt, one --start-image, or references (--ref, --ref-video, --ref-audio).`,
            EXIT.USAGE,
          );
        if (!prompt && !opts.startImage)
          throw new CliError(
            "PixVerse V7 needs a prompt unless --start-image is set.",
            EXIT.USAGE,
          );
        if (prompt.length > PIXVERSE_V7_LIMITS.promptChars)
          throw new CliError(
            `PixVerse V7 prompts must be ${PIXVERSE_V7_LIMITS.promptChars} characters or fewer.`,
            EXIT.USAGE,
          );
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) ||
            duration < PIXVERSE_V7_LIMITS.minSeconds ||
            duration > PIXVERSE_V7_LIMITS.maxSeconds)
        )
          throw new CliError(
            "PixVerse V7 --duration must be a whole second from 3 to 60.",
            EXIT.USAGE,
          );
        if (
          seed !== undefined &&
          (seed < 0 || seed > PIXVERSE_V7_LIMITS.maxSeed)
        )
          throw new CliError(
            `PixVerse V7 --seed must be a whole number from 0 to ${PIXVERSE_V7_LIMITS.maxSeed}.`,
            EXIT.USAGE,
          );
        if (opts.resolution !== undefined) {
          const resolution = normalizePixverseV7CliResolution(opts.resolution);
          if (!resolution)
            throw new CliError(
              "PixVerse V7 --resolution must be 480p, 720p, 1080p or 2K.",
              EXIT.USAGE,
            );
          opts.resolution = resolution;
        }
        const images = opts.ref?.length ?? 0,
          videos = opts.refVideo?.length ?? 0,
          audios = opts.refAudio?.length ?? 0;
        if (
          images > PIXVERSE_V7_LIMITS.images ||
          videos > PIXVERSE_V7_LIMITS.videos ||
          audios > PIXVERSE_V7_LIMITS.audios
        )
          throw new CliError(
            "PixVerse V7 accepts at most 30 --ref images, 5 --ref-video clips and 5 --ref-audio clips.",
            EXIT.USAGE,
          );
        if (opts.startImage && images + videos + audios > 0)
          throw new CliError(
            "PixVerse V7 cannot combine --start-image with references. Pass the image as the first --ref and cite it as @Image1.",
            EXIT.USAGE,
          );
        if (audios > 0 && images + videos === 0)
          throw new CliError(
            "PixVerse V7 --ref-audio needs at least one --ref image or --ref-video.",
            EXIT.USAGE,
          );
        if (opts.startImage && opts.ar)
          throw new CliError(
            "PixVerse V7 follows the start image's shape; remove --ar with --start-image.",
            EXIT.USAGE,
          );
        if (opts.ar !== undefined) {
          const ratio = String(opts.ar).trim().toLowerCase();
          const normalizedRatio = ratio === "adaptive" ? "auto" : ratio;
          if (!PIXVERSE_V7_ASPECT_RATIOS.includes(normalizedRatio))
            throw new CliError(
              `PixVerse V7 --ar must be one of ${PIXVERSE_V7_ASPECT_RATIOS.join(", ")}.`,
              EXIT.USAGE,
            );
          opts.ar = normalizedRatio;
        }
      }
      if (isMuseVideo2CliModel(opts.model)) {
        opts.model = MUSE_VIDEO_2_MODEL;
        // What no mode takes. The checks for one mode wait for --video-task.
        const unsupported = [
          opts.endImage ? "--end-image" : null,
          (opts.keyframe?.length ?? 0) > 0 ? "--keyframe" : null,
          (opts.segment?.length ?? 0) > 0 ? "--segment" : null,
          (opts.element?.length ?? 0) > 0 ? "--element" : null,
          (opts.voiceId?.length ?? 0) > 0 ? "--voice-id" : null,
          opts.autoDuration ? "--auto-duration" : null,
          opts.quality !== undefined ? "--quality" : null,
          opts.seed !== undefined ? "--seed" : null,
          opts.negative !== undefined ? "--negative" : null,
          opts.audio === false ? "--no-audio" : null,
          opts.cameraFixed ? "--camera-fixed" : null,
          opts.reasoningLevel !== undefined ? "--reasoning-level" : null,
        ].filter((flag): flag is string => flag !== null);
        if (unsupported.length > 0)
          throw new CliError(
            `Muse Video 2 does not support ${unsupported.join(", ")}. It takes a prompt, one --start-image, references (--ref, --ref-video, --ref-audio), or a --source-video to edit or extend, always with sound. For a closing frame, pass the image as --ref and write "End on @Image1".`,
            EXIT.USAGE,
          );
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) ||
            duration < MUSE_VIDEO_2_LIMITS.minSeconds ||
            duration > MUSE_VIDEO_2_LIMITS.maxSeconds)
        )
          throw new CliError(
            "Muse Video 2 --duration must be a whole second from 4 to 30.",
            EXIT.USAGE,
          );
        if (opts.resolution !== undefined) {
          if (String(opts.resolution).trim().toLowerCase() !== "720p")
            throw new CliError(
              "Muse Video 2 renders 720p only. Remove --resolution.",
              EXIT.USAGE,
            );
          opts.resolution = "720p";
        }
        if (opts.ar !== undefined) {
          const ratio = String(opts.ar).trim().toLowerCase();
          const normalizedRatio = ratio === "adaptive" ? "auto" : ratio;
          if (!MUSE_VIDEO_2_ASPECT_RATIOS.includes(normalizedRatio))
            throw new CliError(
              `Muse Video 2 --ar must be one of ${MUSE_VIDEO_2_ASPECT_RATIOS.join(", ")}.`,
              EXIT.USAGE,
            );
          opts.ar = normalizedRatio;
        }
      }
      if (
        sourceSeconds !== undefined &&
        !isHappyWanCliModel(opts.model) &&
        !isMuseVideo2CliModel(opts.model)
      )
        throw new CliError(
          "--source-seconds prices a source video that is billed as input; it applies only with --model happy-wan, happy-wan-prime or muse-video-2.",
          EXIT.USAGE,
        );
      if (isMagi2CliModel(opts.model)) {
        opts.model = MAGI_2_MODEL;
        const unsupported = [
          opts.quality !== undefined ? "--quality" : null,
          opts.autoDuration ? "--auto-duration" : null,
          opts.audio === false ? "--no-audio" : null,
          opts.seed !== undefined ? "--seed" : null,
          opts.negative !== undefined ? "--negative" : null,
          opts.cameraFixed ? "--camera-fixed" : null,
          (opts.segment?.length ?? 0) > 0 ? "--segment" : null,
          (opts.element?.length ?? 0) > 0 ? "--element" : null,
          (opts.voiceId?.length ?? 0) > 0 ? "--voice-id" : null,
          (opts.keyframe?.length ?? 0) > 0 ? "--keyframe" : null,
          opts.sourceVideo ? "--source-video" : null,
          opts.draft ? "--draft" : null,
          opts.reasoningLevel !== undefined ? "--reasoning-level" : null,
          opts.cfgScale !== undefined ? "--cfg-scale" : null,
        ].filter((flag): flag is string => flag !== null);
        if (unsupported.length > 0)
          throw new CliError(
            `MAGI-2 does not support ${unsupported.join(", ")}. It renders 1080p with audio always on from text, frames, or references.`,
            EXIT.USAGE,
          );
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) ||
            duration < MAGI_2_LIMITS.minSeconds ||
            duration > MAGI_2_LIMITS.maxSeconds)
        )
          throw new CliError(
            "MAGI-2 --duration must be a whole second from 4 to 30.",
            EXIT.USAGE,
          );
        if (
          opts.resolution !== undefined &&
          String(opts.resolution).trim().toLowerCase() !== "1080p"
        )
          throw new CliError(
            "MAGI-2 renders 1080p only. Remove --resolution.",
            EXIT.USAGE,
          );
        if (opts.resolution !== undefined) opts.resolution = "1080p";
        const images = opts.ref?.length ?? 0,
          videos = opts.refVideo?.length ?? 0,
          audios = opts.refAudio?.length ?? 0;
        if (
          images > MAGI_2_LIMITS.images ||
          videos > MAGI_2_LIMITS.videos ||
          audios > MAGI_2_LIMITS.audios
        )
          throw new CliError(
            "MAGI-2 accepts at most 10 --ref images, 5 --ref-video clips and 5 --ref-audio clips.",
            EXIT.USAGE,
          );
        if ((opts.startImage || opts.endImage) && images + videos + audios > 0)
          throw new CliError(
            "MAGI-2 cannot combine --start-image/--end-image with references. Use frames or references, not both.",
            EXIT.USAGE,
          );
        if (opts.endImage && !opts.startImage)
          throw new CliError("--end-image requires --start-image.", EXIT.USAGE);
        if (opts.startImage && opts.ar)
          throw new CliError(
            "MAGI-2 follows the first frame's shape; remove --ar with --start-image.",
            EXIT.USAGE,
          );
        if (opts.ar && !MAGI_2_ASPECT_RATIOS.includes(String(opts.ar)))
          throw new CliError(
            `MAGI-2 --ar must be one of ${MAGI_2_ASPECT_RATIOS.join(", ")}.`,
            EXIT.USAGE,
          );
      }
      const seedance = SEEDANCE_LIMITS[opts.model];
      if (seedance) {
        if (opts.quality !== undefined)
          throw new CliError(
            `${seedance.name} has no quality tiers. Remove --quality.`,
            EXIT.USAGE,
          );
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) || duration < 4 || duration > 30)
        )
          throw new CliError(
            `${seedance.name} --duration must be a whole second from 4 to 30.`,
            EXIT.USAGE,
          );
        if (opts.resolution !== undefined) {
          const resolution = String(opts.resolution).trim().toLowerCase();
          if (!seedance.resolutions.includes(resolution))
            throw new CliError(
              `${seedance.name} --resolution must be one of ${seedance.resolutions.join(", ")}.${
                opts.model === SEEDANCE_26_MODEL && resolution === "480p"
                  ? " Use --model seedance-2.6-flash for 480p."
                  : ""
              }`,
              EXIT.USAGE,
            );
          opts.resolution = resolution;
        }
        const images = opts.ref?.length ?? 0;
        const videos = opts.refVideo?.length ?? 0;
        const audios = opts.refAudio?.length ?? 0;
        if (
          images > seedance.images ||
          videos > seedance.videos ||
          audios > seedance.audios
        )
          throw new CliError(
            `${seedance.name} accepts at most ${seedance.images} --ref images, ${seedance.videos} --ref-video clips and ${seedance.audios} --ref-audio clips.`,
            EXIT.USAGE,
          );
        if ((opts.startImage || opts.endImage) && images + videos + audios > 0)
          throw new CliError(
            `${seedance.name} cannot combine --start-image/--end-image with references. Use frames or references, not both.`,
            EXIT.USAGE,
          );
        if (opts.endImage && !opts.startImage)
          throw new CliError("--end-image requires --start-image.", EXIT.USAGE);
        if (opts.startImage && opts.ar)
          throw new CliError(
            `${seedance.name} follows the start image's shape; remove --ar with --start-image.`,
            EXIT.USAGE,
          );
        if (opts.model === SEEDANCE_26_MODEL) {
          const ratios = SIX_RATIOS.split(" ");
          if (opts.ar && !ratios.includes(ratioOf(String(opts.ar))))
            throw new CliError(
              `${seedance.name} --ar must be one of ${ratios.join(", ")}.`,
              EXIT.USAGE,
            );
          if (seed !== undefined && seed > 2147483647)
            throw new CliError(
              `${seedance.name} --seed must be a whole number from 0 to 2147483647.`,
              EXIT.USAGE,
            );
        }
      }
      const isKling4Request = opts.model === "kling-4.0";
      // Kling 4.0 or its Flash tier, named explicitly. Flash is never picked
      // without --model.
      const kling4Tier = kling4GenerationTier(opts.model);
      if (
        kling4Tier &&
        (opts.autoDuration ||
          opts.quality !== undefined ||
          opts.audio === false)
      )
        throw new CliError(
          `${kling4Tier.name} has no quality tier or auto duration, and its audio is always on.`,
          EXIT.USAGE,
        );
      if (
        kling4Tier &&
        duration !== undefined &&
        (!Number.isInteger(duration) ||
          duration < 3 ||
          duration > kling4Tier.maxSeconds)
      )
        throw new CliError(
          `${kling4Tier.name} --duration must be a whole second from 3 to ${kling4Tier.maxSeconds}.`,
          EXIT.USAGE,
        );
      if (kling4Tier && !kling4Tier.endFrame && opts.endImage)
        throw new CliError(
          `${kling4Tier.model} takes no --end-image. Use --start-image alone for image-to-video, or --model kling-4.0 for start and end frames.`,
          EXIT.USAGE,
        );
      if (
        kling4Tier &&
        opts.resolution !== undefined &&
        kling4Tier.resolutions.length === 1
      ) {
        // Flash renders one resolution; Kling 4.0's 720p/1080p is checked by
        // the server.
        const resolution = String(opts.resolution).trim().toLowerCase();
        if (resolution !== kling4Tier.resolutions[0])
          throw new CliError(
            `${kling4Tier.model} renders ${kling4Tier.resolutions[0]} only. Remove --resolution, or use --model kling-4.0 for 1080p.`,
            EXIT.USAGE,
          );
        opts.resolution = resolution;
      }
      const isFlux3MaxRequest = [
        "flux-3-max",
        "flux3max",
        "flux_3_max",
      ].includes(opts.model);
      if (
        opts.reasoningLevel !== undefined &&
        (!isFlux3MaxRequest || !["low", "high"].includes(opts.reasoningLevel))
      )
        throw new CliError(
          "--reasoning-level requires --model flux-3-max and low or high.",
          EXIT.USAGE,
        );
      if (
        isFlux3MaxRequest &&
        (opts.autoDuration || opts.quality !== undefined)
      )
        throw new CliError(
          "FLUX 3 Max has no Draft/quality mode or auto duration; use --duration 5..20.",
          EXIT.USAGE,
        );
      if (
        isFlux3MaxRequest &&
        duration !== undefined &&
        (!Number.isInteger(duration) || duration < 5 || duration > 20)
      )
        throw new CliError(
          "FLUX 3 Max --duration must be a whole second from 5 to 20.",
          EXIT.USAGE,
        );
      const isFlux3Request = ["flux-3", "flux3", "flux_3"].includes(opts.model);
      const flux3FixedFrameMode =
        isFlux3Request &&
        (Boolean(opts.startImage && opts.endImage) ||
          (opts.keyframe?.length ?? 0) > 0);
      if (
        isFlux3Request &&
        opts.autoDuration &&
        (opts.endImage || (opts.keyframe?.length ?? 0) > 0)
      )
        throw new CliError(
          "FLUX 3 --auto-duration supports only text and first-frame generation.",
          EXIT.USAGE,
        );

      const rawElements = parseKlingElements(opts.element ?? []);
      const voiceIds = (opts.voiceId ?? []) as string[];
      const segments = parseSegments(opts.segment ?? []);
      if (kling4Tier && !kling4Tier.multiShot && segments.length > 0) {
        throw new CliError(
          `${kling4Tier.model} takes one prompt, not --segment shots. Use --model kling-4.0 for multi-shot prompts.`,
          EXIT.USAGE,
        );
      }
      if (segments.length > 0 && prompt) {
        throw new CliError(
          "A main prompt cannot be combined with --segment. Use one or more --segment values by themselves.",
          EXIT.USAGE,
        );
      }
      if (segments.length > 0 && duration !== undefined) {
        throw new CliError(
          "--duration cannot be combined with --segment because segment durations determine the clip length.",
          EXIT.USAGE,
        );
      }
      // Kling 4.0 shots run up to 30 s each and in total; earlier Kling
      // models cap both at 15 s.
      // Without --model, shots past 15 s select Kling 4.0 below.
      const maxSegmentSeconds = isKling4Request || !opts.model ? 30 : 15;
      if (
        segments.length > 6 ||
        segments.some(
          (segment) =>
            !Number.isInteger(segment.duration) ||
            segment.duration < 1 ||
            segment.duration > maxSegmentSeconds,
        )
      ) {
        throw new CliError(
          `--segment supports 1-6 entries with whole-second durations from 1 to ${maxSegmentSeconds}.`,
          EXIT.USAGE,
        );
      }
      const segmentDuration = segments.reduce(
        (sum, segment) => sum + segment.duration,
        0,
      );
      if (
        segments.length > 0 &&
        (segmentDuration < 3 || segmentDuration > maxSegmentSeconds)
      ) {
        throw new CliError(
          `The total --segment duration must be between 3 and ${maxSegmentSeconds} seconds.`,
          EXIT.USAGE,
        );
      }
      if (rawElements.length > 0 && voiceIds.length > 0) {
        throw new CliError(
          "Do not combine --element with top-level --voice-id. Kling V3/O3 bind voice_id inside the matching element; Kling 2.6 uses --voice-id.",
          EXIT.USAGE,
        );
      }
      const hasWan3Inputs =
        promptExpansion !== undefined ||
        opts.thinking === true ||
        Boolean(opts.fileUrl) ||
        Boolean(opts.webUrl);
      const hasWan3OnlyControls =
        (opts.autoDuration === true &&
          ![
            "seedance-2",
            "seedance2",
            SEEDANCE_26_MODEL,
            SEEDANCE_26_FLASH_MODEL,
            "seedance-2.5",
            "seedance25",
            "seedance25flash",
            "seedance-2.5-flash",
            "seedance-2-5-flash",
            "flux-3",
            "flux3",
            "flux_3",
            "gemini-omni-1.2-flash",
            HAPPY_WAN_MODEL,
            HAPPY_WAN_PRIME_MODEL,
            FLUX_3_1_MODEL,
          ].includes(opts.model)) ||
        hasWan3Inputs;
      const hasH3MaxOnlyControls =
        promptExpansionMode !== undefined || safetyChecker !== undefined;
      const hasGeminiOmniOnlyControls =
        Boolean(opts.sourceVideo) ||
        Boolean(opts.previousInteractionId) ||
        Boolean(opts.videoTask) ||
        opts.extend === true ||
        referenceVideoDurations.length > 0;
      if (!opts.model && hasGeminiOmniOnlyControls) {
        opts.model = "gemini-omni-1.2-flash";
      } else if (!opts.model && hasH3MaxOnlyControls) {
        opts.model = "minimax-h3-max";
      } else if (!opts.model && hasWan3OnlyControls) {
        // --auto-duration alone starts at Wan 3.0 but is no longer its own.
        // When the other flags don't fit Wan, the server picks the model.
        const otherModelTakesIt =
          !hasWan3Inputs &&
          !opts.keyframe?.length &&
          !voiceIds.length &&
          !rawElements.length &&
          !segments.length &&
          autoLengthLeavesWan3(opts, Boolean(prompt));
        if (!otherModelTakesIt) opts.model = "wan-3.0";
      } else if (!opts.model && voiceIds.length > 0) {
        opts.model = "kling-2.6-pro";
      } else if (
        !opts.model &&
        (segmentDuration > 15 ||
          (rawElements.length > 0 &&
            ((duration ?? 0) > 15 ||
              (opts.refVideo?.length ?? 0) > 0 ||
              rawElements.filter((element) => element.video_url).length > 1)))
      ) {
        // Only Kling 4.0 takes elements or shots past 15 s, or elements beside
        // reference videos or several video elements.
        opts.model = "kling-4.0";
      } else if (!opts.model && rawElements.length > 0) {
        opts.model = opts.startImage ? "kling-3.0" : "kling-o3";
      } else if (!opts.model && segments.length > 0) {
        opts.model = "kling-3.0";
      }
      if (
        ["h3-max", "h3max", "minimax_h3_max"].includes(String(opts.model || ""))
      ) {
        opts.model = "minimax-h3-max";
      }
      if (
        (!opts.model || opts.model === "gemini-omni-1.2-flash") &&
        opts.resolution
      ) {
        const normalizedResolution = normalizeGeminiOmniResolutionOption(
          opts.resolution,
        );
        if (normalizedResolution) opts.resolution = normalizedResolution;
      }
      if (seed !== undefined && seed < 0 && opts.model !== "minimax-h3-max") {
        throw new CliError(
          "--seed must be non-negative unless --model minimax-h3-max is selected.",
          EXIT.USAGE,
        );
      }
      if (
        segments.length > 0 &&
        !["kling-4.0", "kling-3.0", "kling-v3-turbo", "kling-o3"].includes(
          opts.model,
        )
      ) {
        throw new CliError(
          "--segment is supported only by kling-4.0, kling-3.0, kling-v3-turbo, and kling-o3.",
          EXIT.USAGE,
        );
      }

      let geminiVideoTask = opts.videoTask
        ? String(opts.videoTask).trim().toLowerCase()
        : undefined;
      if (
        geminiVideoTask !== undefined &&
        !["generate", "edit", "extend"].includes(geminiVideoTask)
      ) {
        throw new CliError(
          "--video-task must be generate, edit, or extend.",
          EXIT.USAGE,
        );
      }
      if (opts.extend === true) {
        if (geminiVideoTask && geminiVideoTask !== "extend") {
          throw new CliError(
            "--extend conflicts with a non-extend --video-task.",
            EXIT.USAGE,
          );
        }
        geminiVideoTask = "extend";
      }
      if (opts.previousInteractionId) {
        if (geminiVideoTask === "generate") {
          throw new CliError(
            "--previous-interaction-id supports --video-task edit or extend, not generate.",
            EXIT.USAGE,
          );
        }
        geminiVideoTask = geminiVideoTask || "edit";
      }
      // HappyWan and Muse Video 2 take a source video too, with --video-task
      // edit or --extend; continuations and measured reference durations stay
      // Gemini's.
      const takesSourceVideo =
        isHappyWanCliModel(opts.model) || isMuseVideo2CliModel(opts.model);
      if (
        hasGeminiOmniOnlyControls &&
        opts.model !== "gemini-omni-1.2-flash" &&
        (!takesSourceVideo ||
          Boolean(opts.previousInteractionId) ||
          referenceVideoDurations.length > 0)
      ) {
        throw new CliError(
          takesSourceVideo
            ? `${opts.model} takes no --previous-interaction-id or --ref-video-duration. Pass the earlier clip as --source-video with --video-task edit or --extend.`
            : "--source-video, --previous-interaction-id, --video-task, --extend, and --ref-video-duration are supported only by --model gemini-omni-1.2-flash (happy-wan, happy-wan-prime and muse-video-2 also take --source-video, --video-task and --extend).",
          EXIT.USAGE,
        );
      }

      if (opts.model === "gemini-omni-1.2-flash") {
        const imageCount = Array.isArray(opts.ref) ? opts.ref.length : 0;
        const videoCount = Array.isArray(opts.refVideo)
          ? opts.refVideo.length
          : 0;
        const frameInputCount =
          Number(Boolean(opts.startImage)) + Number(Boolean(opts.endImage));
        const usesLegacyReferenceAsSource =
          !opts.sourceVideo &&
          !opts.previousInteractionId &&
          geminiVideoTask !== "generate" &&
          videoCount === 1;
        const omniImageLimit =
          geminiVideoTask === "edit" ||
          geminiVideoTask === "extend" ||
          opts.sourceVideo ||
          opts.previousInteractionId ||
          usesLegacyReferenceAsSource
            ? 2
            : 10;
        const maxReferenceImages = omniImageLimit - frameInputCount;
        const maxOmniDuration =
          geminiVideoTask === "extend" || opts.endImage ? 10 : 15;
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) ||
            duration < 3 ||
            duration > maxOmniDuration)
        ) {
          throw new CliError(
            `gemini-omni-1.2-flash --duration must be a whole second from 3 to ${maxOmniDuration} for this task.`,
            EXIT.USAGE,
          );
        }
        if (opts.endImage && !opts.startImage) {
          throw new CliError(
            "gemini-omni-1.2-flash --end-image requires --start-image.",
            EXIT.USAGE,
          );
        }
        if (imageCount > maxReferenceImages) {
          throw new CliError(
            `gemini-omni-1.2-flash accepts at most ${maxReferenceImages} --ref images after counting --start-image and --end-image toward the ${omniImageLimit}-image total.`,
            EXIT.USAGE,
          );
        }
        if (videoCount > 3) {
          throw new CliError(
            "gemini-omni-1.2-flash accepts at most 3 --ref-video inputs.",
            EXIT.USAGE,
          );
        }
        if (opts.previousInteractionId && opts.sourceVideo) {
          throw new CliError(
            "--previous-interaction-id cannot be combined with --source-video.",
            EXIT.USAGE,
          );
        }
        // Google accepts exactly one input video for edit and extend, so a
        // creative reference cannot ride alongside the source. A continuation
        // resolves to the prior output and is a source too. The legacy
        // single-ref-as-source form is untouched: it has no separate source.
        if (
          videoCount > 0 &&
          (opts.sourceVideo || opts.previousInteractionId) &&
          geminiVideoTask !== "generate"
        ) {
          throw new CliError(
            `gemini-omni-1.2-flash accepts exactly one input video for an ${geminiVideoTask ?? "edit"} task, so --ref-video cannot accompany --source-video or --previous-interaction-id. Drop the references, or use --video-task generate to guide a new clip with them.`,
            EXIT.USAGE,
          );
        }
        if (opts.sourceVideo && geminiVideoTask === "generate") {
          throw new CliError(
            "--source-video supports --video-task edit or extend, not generate.",
            EXIT.USAGE,
          );
        }
        if (
          videoCount > 1 &&
          !opts.sourceVideo &&
          !opts.previousInteractionId &&
          geminiVideoTask !== "generate"
        ) {
          throw new CliError(
            "gemini-omni-1.2-flash multiple --ref-video inputs require --video-task generate, --source-video, or --previous-interaction-id.",
            EXIT.USAGE,
          );
        }
        if (
          referenceVideoDurations.length > 0 &&
          (usesLegacyReferenceAsSource ||
            referenceVideoDurations.length !== videoCount)
        ) {
          throw new CliError(
            "Repeat --ref-video-duration once for each creative --ref-video. Do not use it for the legacy single source-video form.",
            EXIT.USAGE,
          );
        }
        if (
          (geminiVideoTask === "edit" || geminiVideoTask === "extend") &&
          !opts.previousInteractionId &&
          !opts.sourceVideo &&
          !usesLegacyReferenceAsSource
        ) {
          throw new CliError(
            `gemini-omni-1.2-flash --video-task ${geminiVideoTask} requires --source-video or --previous-interaction-id.`,
            EXIT.USAGE,
          );
        }
        if ((opts.refAudio?.length ?? 0) > 0) {
          throw new CliError(
            "gemini-omni-1.2-flash does not accept --ref-audio.",
            EXIT.USAGE,
          );
        }
        if (opts.audio === false) {
          throw new CliError(
            "gemini-omni-1.2-flash always generates audio; remove --no-audio.",
            EXIT.USAGE,
          );
        }
        if (
          opts.resolution &&
          !normalizeGeminiOmniResolutionOption(opts.resolution)
        ) {
          throw new CliError(
            "gemini-omni-1.2-flash --resolution must be 360p, 720p, 1080p, or 4k.",
            EXIT.USAGE,
          );
        }
      }

      // The tier again, now that a request without --model may have picked
      // Kling 4.0 (never Flash) above.
      const selectedKling4Tier = kling4GenerationTier(opts.model);
      if (rawElements.length > 0) {
        if (opts.model === "kling-v3-turbo") {
          throw new CliError(
            "Kling 3.0 Turbo does not support --element. Use --model kling-3.0 with --start-image, or kling-o3.",
            EXIT.USAGE,
          );
        }
        if (
          !selectedKling4Tier &&
          opts.model !== "kling-3.0" &&
          opts.model !== "kling-o3" &&
          opts.model !== "kling-v3-motion-control"
        ) {
          throw new CliError(
            "--element is supported by kling-4.0, kling-4.0-flash, kling-3.0, kling-o3, and kling-v3-motion-control only.",
            EXIT.USAGE,
          );
        }
        if (opts.model === "kling-3.0" && !opts.startImage) {
          throw new CliError(
            "kling-3.0 --element requires --start-image (elements are image-to-video only).",
            EXIT.USAGE,
          );
        }
        if (
          rawElements.some((element) => element.voice_id) &&
          opts.audio === false
        ) {
          throw new CliError(
            "A Kling element voice_id requires audio. Remove --no-audio.",
            EXIT.USAGE,
          );
        }
        rawElements.forEach((element, index) => {
          const referenceImageCount = element.reference_image_urls?.length ?? 0;
          const hasImage =
            Boolean(element.frontal_image_url) || referenceImageCount > 0;
          const hasVideo = Boolean(element.video_url);
          if (hasImage === hasVideo) {
            throw new CliError(
              `--element ${index + 1} must contain image fields or video_url, but not both.`,
              EXIT.USAGE,
            );
          }
          if (
            !hasVideo &&
            (!element.frontal_image_url || referenceImageCount === 0)
          ) {
            throw new CliError(
              `--element ${index + 1} image mode requires frontal_image_url and 1-3 reference_image_urls.`,
              EXIT.USAGE,
            );
          }
          if (
            referenceImageCount > 3 ||
            element.reference_image_urls?.some((url) => !url)
          ) {
            throw new CliError(
              `--element ${index + 1} reference_image_urls must contain at most 3 non-empty values.`,
              EXIT.USAGE,
            );
          }
          if (hasVideo && (element.reference_image_urls?.length ?? 0) > 0) {
            throw new CliError(
              `--element ${index + 1} cannot combine video_url with reference_image_urls.`,
              EXIT.USAGE,
            );
          }
        });
        if (
          (opts.model === "kling-3.0" || opts.model === "kling-o3") &&
          rawElements.filter((element) => element.video_url).length > 1
        ) {
          throw new CliError(
            `${opts.model} accepts at most one video-backed --element.`,
            EXIT.USAGE,
          );
        }
        if (selectedKling4Tier) {
          const videoElements = rawElements.filter(
            (element) => element.video_url,
          ).length;
          const voiceElements = rawElements.filter(
            (element) => element.voice_id,
          ).length;
          if (rawElements.length > 7)
            throw new CliError(
              `${selectedKling4Tier.model} accepts at most 7 --element entries.`,
              EXIT.USAGE,
            );
          if (videoElements > 3)
            throw new CliError(
              `${selectedKling4Tier.model} accepts at most 3 video-backed --element entries.`,
              EXIT.USAGE,
            );
          if (!selectedKling4Tier.voices && voiceElements > 0)
            throw new CliError(
              `${selectedKling4Tier.model} takes no voices. Remove voice_id from --element, or use --model kling-4.0 for Kling voices.`,
              EXIT.USAGE,
            );
          if (voiceElements > 3)
            throw new CliError(
              `${selectedKling4Tier.model} accepts voice_id on at most 3 --element entries.`,
              EXIT.USAGE,
            );
        }
        if (opts.model === "kling-o3" && (opts.refVideo?.length ?? 0) > 0) {
          throw new CliError(
            "kling-o3 --element cannot be combined with the legacy --ref-video edit mode. Put the element video in --element video_url instead.",
            EXIT.USAGE,
          );
        }
        if (opts.model === "kling-o3") {
          const combinedReferenceCount =
            (opts.ref?.length ?? 0) + rawElements.length;
          const hasVideoElement = rawElements.some(
            (element) => !!element.video_url,
          );
          if (combinedReferenceCount > 7) {
            throw new CliError(
              "kling-o3 accepts at most 7 combined --ref images and image-backed --element entries.",
              EXIT.USAGE,
            );
          }
          if (hasVideoElement && combinedReferenceCount > 4) {
            throw new CliError(
              "kling-o3 accepts at most 4 combined --ref images and --element entries when a video-backed element is used.",
              EXIT.USAGE,
            );
          }
        }
        if (opts.model === "kling-v3-motion-control") {
          const element = rawElements[0];
          const hasElementImages =
            Boolean(element?.frontal_image_url) &&
            (element?.reference_image_urls?.length ?? 0) > 0;
          if (
            rawElements.length !== 1 ||
            !hasElementImages ||
            element?.video_url ||
            element?.voice_id
          ) {
            throw new CliError(
              "kling-v3-motion-control accepts one image-only --element. Provide frontal_image_url and 1-3 reference_image_urls. Use videodraft edit motion for the clearest workflow.",
              EXIT.USAGE,
            );
          }
        }
      }
      if (selectedKling4Tier) {
        // Same limits on both tiers; Flash already refused --end-image.
        const model = selectedKling4Tier.model;
        const imageCount = (opts.ref?.length ?? 0) + (opts.startImage ? 1 : 0);
        const videoCount = opts.refVideo?.length ?? 0;
        // References pick reference mode; a start image alone (with an
        // optional end image on Kling 4.0) is image-to-video, as on Kling O3.
        const hasReferenceMedia =
          (opts.ref?.length ?? 0) > 0 ||
          videoCount > 0 ||
          rawElements.length > 0;
        if (opts.endImage && !opts.startImage)
          throw new CliError(
            `${model} --end-image needs --start-image (image-to-video).`,
            EXIT.USAGE,
          );
        if (opts.endImage && hasReferenceMedia)
          throw new CliError(
            `${model} --end-image is for image-to-video, which takes a start and end image only. Reference mode has no end frame: drop --end-image or the references.`,
            EXIT.USAGE,
          );
        if (opts.ar && opts.startImage && !hasReferenceMedia)
          throw new CliError(
            `${model} image-to-video follows --start-image's framing; remove --ar, or add references for reference mode.`,
            EXIT.USAGE,
          );
        if (imageCount > 10)
          throw new CliError(
            `${model} accepts at most 10 images, --start-image included.`,
            EXIT.USAGE,
          );
        if (
          videoCount +
            rawElements.filter((element) => element.video_url).length >
          5
        )
          throw new CliError(
            `${model} --ref-video and video-backed --element entries share 5 clips.`,
            EXIT.USAGE,
          );
        if (imageCount + videoCount + rawElements.length > 15)
          throw new CliError(
            `${model} accepts at most 15 images, videos and elements in total.`,
            EXIT.USAGE,
          );
      }
      if (voiceIds.length > 0) {
        if (opts.model !== "kling-2.6-pro") {
          throw new CliError(
            "--voice-id is supported only by --model kling-2.6-pro. Kling V3/O3 use voice_id inside --element JSON.",
            EXIT.USAGE,
          );
        }
        if (!opts.startImage) {
          throw new CliError(
            "kling-2.6-pro --voice-id requires --start-image.",
            EXIT.USAGE,
          );
        }
        if (
          voiceIds.length > 2 ||
          voiceIds.some((id) => !id.trim() || id.trim().length > 512)
        ) {
          throw new CliError(
            "--voice-id accepts 1 or 2 non-empty string IDs, each no longer than 512 characters.",
            EXIT.USAGE,
          );
        }
        if (new Set(voiceIds.map((id) => id.trim())).size !== voiceIds.length) {
          throw new CliError(
            "--voice-id cannot repeat the same Kling voice ID.",
            EXIT.USAGE,
          );
        }
        if (opts.audio === false) {
          throw new CliError(
            "Kling 2.6 --voice-id requires audio. Remove --no-audio.",
            EXIT.USAGE,
          );
        }
        voiceIds.forEach((voiceId, index) => {
          const marker = `<<<voice_${index + 1}>>>`;
          if (!prompt.includes(marker)) {
            throw new CliError(
              `--voice-id ${index + 1} must be cited in the prompt as ${marker}.`,
              EXIT.USAGE,
            );
          }
        });
      }

      if (opts.model === "grok-imagine-video-1.5") {
        const referenceImageCount = Array.isArray(opts.ref)
          ? opts.ref.length
          : 0;
        if (!prompt) {
          throw new CliError(
            "grok-imagine-video-1.5 requires a prompt.",
            EXIT.USAGE,
          );
        }
        if (prompt.length > 4096) {
          throw new CliError(
            "grok-imagine-video-1.5 prompts must be 4096 characters or fewer.",
            EXIT.USAGE,
          );
        }
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) || duration < 1 || duration > 15)
        ) {
          throw new CliError(
            "grok-imagine-video-1.5 --duration must be a whole second from 1 to 15.",
            EXIT.USAGE,
          );
        }
        if (referenceImageCount > 7) {
          throw new CliError(
            "grok-imagine-video-1.5 accepts at most 7 --ref images.",
            EXIT.USAGE,
          );
        }
        if (referenceImageCount > 0 && opts.startImage) {
          throw new CliError(
            "grok-imagine-video-1.5 cannot combine --ref images with --start-image.",
            EXIT.USAGE,
          );
        }
        if (
          opts.endImage ||
          (opts.refVideo?.length ?? 0) > 0 ||
          (opts.refAudio?.length ?? 0) > 0 ||
          (opts.segment?.length ?? 0) > 0 ||
          opts.negative ||
          opts.cameraFixed ||
          opts.seed !== undefined ||
          opts.quality
        ) {
          throw new CliError(
            "grok-imagine-video-1.5 does not support --end-image, --ref-video, --ref-audio, --segment, --negative, --camera-fixed, --seed, or --quality.",
            EXIT.USAGE,
          );
        }
        if (opts.audio === false) {
          throw new CliError(
            "grok-imagine-video-1.5 always generates native audio; remove --no-audio.",
            EXIT.USAGE,
          );
        }
        if (opts.startImage && opts.ar) {
          throw new CliError(
            "grok-imagine-video-1.5 first-frame mode derives aspect ratio from --start-image; remove --ar.",
            EXIT.USAGE,
          );
        }
        if (
          opts.ar &&
          !["16:9", "4:3", "3:2", "1:1", "2:3", "3:4", "9:16"].includes(opts.ar)
        ) {
          throw new CliError(
            "grok-imagine-video-1.5 --ar must be 16:9, 4:3, 3:2, 1:1, 2:3, 3:4, or 9:16.",
            EXIT.USAGE,
          );
        }
        if (
          opts.resolution &&
          !["480p", "720p", "1080p"].includes(opts.resolution)
        ) {
          throw new CliError(
            "grok-imagine-video-1.5 --resolution must be 480p, 720p, or 1080p.",
            EXIT.USAGE,
          );
        }
        if (referenceImageCount > 0 && opts.resolution === "1080p") {
          throw new CliError(
            "grok-imagine-video-1.5 reference mode supports only 480p or 720p.",
            EXIT.USAGE,
          );
        }
      }

      // No model here means the server picks one for --auto-duration (above).
      if (opts.model && opts.model !== "wan-3.0" && hasWan3OnlyControls) {
        throw new CliError(
          hasWan3Inputs
            ? "--prompt-expansion, --thinking, --file-url, and --web-url are supported only by --model wan-3.0."
            : `${opts.model} takes no --auto-duration. Set --duration, or use seedance-2.6, happy-wan, flux-3.1, wan-3.0 or gemini-omni-1.2-flash.`,
          EXIT.USAGE,
        );
      }
      if (
        opts.model !== "minimax-h3-max" &&
        (promptExpansionMode !== undefined ||
          (safetyChecker !== undefined && opts.model !== "happy-horse"))
      ) {
        throw new CliError(
          "--prompt-expansion-mode requires --model minimax-h3-max; --safety-checker supports minimax-h3-max and happy-horse.",
          EXIT.USAGE,
        );
      }
      if (opts.model === "minimax-h3-max") {
        const imageCount = Array.isArray(opts.ref) ? opts.ref.length : 0;
        const videoCount = Array.isArray(opts.refVideo)
          ? opts.refVideo.length
          : 0;
        const audioCount = Array.isArray(opts.refAudio)
          ? opts.refAudio.length
          : 0;
        if (!prompt) {
          throw new CliError("minimax-h3-max requires a prompt.", EXIT.USAGE);
        }
        if (prompt.length > 50000) {
          throw new CliError(
            "minimax-h3-max prompts must be 50000 characters or fewer.",
            EXIT.USAGE,
          );
        }
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) || duration < 5 || duration > 15)
        ) {
          throw new CliError(
            "minimax-h3-max --duration must be a whole second from 5 to 15.",
            EXIT.USAGE,
          );
        }
        if (opts.endImage && !opts.startImage) {
          throw new CliError(
            "minimax-h3-max --end-image requires --start-image.",
            EXIT.USAGE,
          );
        }
        if (opts.startImage && opts.ar) {
          throw new CliError(
            "minimax-h3-max image-to-video follows --start-image framing; remove --ar.",
            EXIT.USAGE,
          );
        }
        const referenceCount = imageCount + videoCount + audioCount;
        if (imageCount > 9) {
          throw new CliError(
            "minimax-h3-max accepts at most 9 --ref images.",
            EXIT.USAGE,
          );
        }
        if (videoCount > 3) {
          throw new CliError(
            "minimax-h3-max accepts at most 3 --ref-video clips.",
            EXIT.USAGE,
          );
        }
        if (audioCount > 3) {
          throw new CliError(
            "minimax-h3-max accepts at most 3 --ref-audio clips.",
            EXIT.USAGE,
          );
        }
        if (referenceCount > 12) {
          throw new CliError(
            "minimax-h3-max accepts at most 12 reference files in total.",
            EXIT.USAGE,
          );
        }
        if (audioCount > 0 && imageCount === 0 && videoCount === 0) {
          throw new CliError(
            "minimax-h3-max --ref-audio needs at least one --ref image or --ref-video.",
            EXIT.USAGE,
          );
        }
        if (referenceCount > 0 && (opts.startImage || opts.endImage)) {
          throw new CliError(
            "minimax-h3-max frame mode and reference mode are separate; drop --start-image/--end-image or drop the references.",
            EXIT.USAGE,
          );
        }
        if (segments.length > 0) {
          throw new CliError(
            "minimax-h3-max does not support --segment.",
            EXIT.USAGE,
          );
        }
        if (
          opts.negative ||
          opts.quality ||
          opts.cameraFixed ||
          (opts.keyframe?.length ?? 0) > 0
        ) {
          throw new CliError(
            "minimax-h3-max does not support --negative, --quality, --camera-fixed, or --keyframe.",
            EXIT.USAGE,
          );
        }
        if (opts.audio === false) {
          throw new CliError(
            "minimax-h3-max always generates native audio; remove --no-audio.",
            EXIT.USAGE,
          );
        }
        if (
          opts.resolution &&
          !["480p", "768p"].includes(String(opts.resolution).toLowerCase())
        ) {
          throw new CliError(
            "minimax-h3-max --resolution must be 480p or 768p.",
            EXIT.USAGE,
          );
        }
        if (opts.resolution) {
          opts.resolution = String(opts.resolution).toLowerCase();
        }
        const h3MaxAspectRatios = ["21:9", "16:9", "4:3", "1:1", "3:4", "9:16"];
        if (
          opts.ar &&
          !(
            referenceCount > 0
              ? ["adaptive", ...h3MaxAspectRatios]
              : h3MaxAspectRatios
          ).includes(opts.ar)
        ) {
          throw new CliError(
            referenceCount > 0
              ? "minimax-h3-max --ar must be adaptive, 21:9, 16:9, 4:3, 1:1, 3:4, or 9:16."
              : "minimax-h3-max --ar must be 21:9, 16:9, 4:3, 1:1, 3:4, or 9:16. adaptive is reference-mode only.",
            EXIT.USAGE,
          );
        }
      }
      if (opts.model === "wan-3.0") {
        const imageCount = Array.isArray(opts.ref) ? opts.ref.length : 0;
        const videoCount = Array.isArray(opts.refVideo)
          ? opts.refVideo.length
          : 0;
        const audioCount = Array.isArray(opts.refAudio)
          ? opts.refAudio.length
          : 0;
        const mediaReferenceCount = imageCount + videoCount + audioCount;
        const hasLinkReference = Boolean(opts.fileUrl || opts.webUrl);
        if (opts.autoDuration && duration !== undefined) {
          throw new CliError(
            "--auto-duration and --duration are mutually exclusive.",
            EXIT.USAGE,
          );
        }
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) || duration < 2 || duration > 30)
        ) {
          throw new CliError(
            "wan-3.0 --duration must be a whole second from 2 to 30.",
            EXIT.USAGE,
          );
        }
        if (prompt.length > 5000) {
          throw new CliError(
            "wan-3.0 prompts must be 5000 characters or fewer.",
            EXIT.USAGE,
          );
        }
        if (opts.endImage && !opts.startImage) {
          throw new CliError(
            "wan-3.0 --end-image requires --start-image.",
            EXIT.USAGE,
          );
        }
        if ((mediaReferenceCount > 0 || hasLinkReference) && opts.startImage) {
          throw new CliError(
            "wan-3.0 cannot combine frame inputs with reference sources.",
            EXIT.USAGE,
          );
        }
        if (imageCount > 10 || videoCount > 5 || audioCount > 5) {
          throw new CliError(
            "wan-3.0 accepts up to 10 --ref images, 5 --ref-video clips, and 5 --ref-audio clips.",
            EXIT.USAGE,
          );
        }
        if (mediaReferenceCount > 20) {
          throw new CliError(
            "wan-3.0 accepts at most 20 image/video/audio reference files in total.",
            EXIT.USAGE,
          );
        }
        if (hasLinkReference && opts.thinking !== true) {
          throw new CliError(
            "wan-3.0 --file-url and --web-url require --thinking.",
            EXIT.USAGE,
          );
        }
        if (opts.negative) {
          throw new CliError(
            "wan-3.0 does not support --negative.",
            EXIT.USAGE,
          );
        }
        if (seed !== undefined && seed > 2147483647) {
          throw new CliError(
            "wan-3.0 --seed must be a whole number from 0 to 2147483647.",
            EXIT.USAGE,
          );
        }
        if (
          opts.resolution &&
          !["480p", "720p", "1080p"].includes(opts.resolution)
        ) {
          throw new CliError(
            "wan-3.0 --resolution must be 480p, 720p, or 1080p.",
            EXIT.USAGE,
          );
        }
        if (
          opts.ar &&
          !["adaptive", "16:9", "4:3", "1:1", "3:4", "9:16"].includes(opts.ar)
        ) {
          throw new CliError(
            "wan-3.0 --ar must be adaptive, 16:9, 4:3, 1:1, 3:4, or 9:16.",
            EXIT.USAGE,
          );
        }
      }
      if (isHappyWanCliModel(opts.model)) {
        const happyWanId = opts.model;
        // The inputs pick one of five modes: text, frames, references, or a
        // --source-video to edit or extend. Refuse what that mode can't take.
        const imageCount = opts.ref?.length ?? 0;
        const videoCount = opts.refVideo?.length ?? 0;
        const audioCount = opts.refAudio?.length ?? 0;
        const unsupported = [
          opts.quality !== undefined ? "--quality" : null,
          seed !== undefined ? "--seed" : null,
          opts.negative !== undefined ? "--negative" : null,
          opts.cameraFixed ? "--camera-fixed" : null,
          rawElements.length > 0 ? "--element" : null,
          (opts.keyframe?.length ?? 0) > 0 ? "--keyframe" : null,
        ].filter((flag): flag is string => flag !== null);
        if (unsupported.length > 0)
          throw new CliError(
            `${happyWanId} does not support ${unsupported.join(", ")}.`,
            EXIT.USAGE,
          );
        if (!prompt)
          throw new CliError(
            `${happyWanId} needs a prompt in every mode.`,
            EXIT.USAGE,
          );
        if (prompt.length > HAPPY_WAN_LIMITS.promptChars)
          throw new CliError(
            `${happyWanId} prompts must be ${HAPPY_WAN_LIMITS.promptChars} characters or fewer.`,
            EXIT.USAGE,
          );
        if (
          duration !== undefined &&
          (!Number.isInteger(duration) ||
            duration < HAPPY_WAN_LIMITS.minSeconds ||
            duration > HAPPY_WAN_LIMITS.maxSeconds)
        )
          throw new CliError(
            `${happyWanId} --duration must be a whole second from ${HAPPY_WAN_LIMITS.minSeconds} to ${HAPPY_WAN_LIMITS.maxSeconds}.`,
            EXIT.USAGE,
          );
        if (
          imageCount > HAPPY_WAN_LIMITS.images ||
          videoCount > HAPPY_WAN_LIMITS.videos ||
          audioCount > HAPPY_WAN_LIMITS.audios
        )
          throw new CliError(
            `${happyWanId} accepts up to ${HAPPY_WAN_LIMITS.images} --ref images, ${HAPPY_WAN_LIMITS.videos} --ref-video clips and ${HAPPY_WAN_LIMITS.audios} --ref-audio clips.`,
            EXIT.USAGE,
          );
        if (opts.sourceVideo) {
          if (geminiVideoTask !== "edit" && geminiVideoTask !== "extend")
            throw new CliError(
              `${happyWanId} --source-video needs --video-task edit (change it) or --extend (continue it; returns only the new segment).`,
              EXIT.USAGE,
            );
          if (opts.startImage || opts.endImage)
            throw new CliError(
              `${happyWanId} ${geminiVideoTask} takes no --start-image or --end-image; pass images with --ref.`,
              EXIT.USAGE,
            );
          if (opts.ar !== undefined)
            throw new CliError(
              `${happyWanId} ${geminiVideoTask} keeps the source video's shape; remove --ar.`,
              EXIT.USAGE,
            );
          if (videoCount > HAPPY_WAN_LIMITS.sourceModeVideos)
            throw new CliError(
              `${happyWanId} accepts at most ${HAPPY_WAN_LIMITS.sourceModeVideos} --ref-video clips beside --source-video.`,
              EXIT.USAGE,
            );
          if (
            geminiVideoTask === "edit" &&
            (duration !== undefined || opts.autoDuration)
          )
            throw new CliError(
              `A ${happyWanId} edit follows the source video's length; remove --duration and --auto-duration (to price it, pass --source-seconds with --estimate).`,
              EXIT.USAGE,
            );
        } else {
          if (geminiVideoTask === "edit" || geminiVideoTask === "extend")
            throw new CliError(
              `${happyWanId} --video-task ${geminiVideoTask} needs --source-video.`,
              EXIT.USAGE,
            );
          if (sourceSeconds !== undefined)
            throw new CliError(
              "--source-seconds needs --source-video.",
              EXIT.USAGE,
            );
          if (
            (opts.startImage || opts.endImage) &&
            imageCount + videoCount + audioCount > 0
          )
            throw new CliError(
              `${happyWanId} frames and references are separate modes; use --start-image/--end-image or references, not both.`,
              EXIT.USAGE,
            );
        }
        if (opts.resolution !== undefined) {
          const resolution = String(opts.resolution).trim().toLowerCase();
          if (!["480p", "720p", "1080p"].includes(resolution))
            throw new CliError(
              `${happyWanId} --resolution must be 480p, 720p, or 1080p.`,
              EXIT.USAGE,
            );
          opts.resolution = resolution;
        }
        if (opts.ar !== undefined) {
          const ratio = String(opts.ar).trim().toLowerCase();
          const normalizedRatio = ratio === "auto" ? "adaptive" : ratio;
          if (!HAPPY_WAN_ASPECT_RATIOS.includes(normalizedRatio))
            throw new CliError(
              `${happyWanId} --ar must be ${HAPPY_WAN_ASPECT_RATIOS.join(", ")}.`,
              EXIT.USAGE,
            );
          opts.ar = normalizedRatio;
        }
      }

      if (isMuseVideo2CliModel(opts.model)) {
        // The inputs pick text, a start image, references, or a --source-video
        // to edit or extend. Refuse what that mode can't take.
        const videoCount = opts.refVideo?.length ?? 0;
        const referenceCount =
          (opts.ref?.length ?? 0) + videoCount + (opts.refAudio?.length ?? 0);
        if (!prompt)
          throw new CliError(
            "Muse Video 2 needs a prompt in every mode.",
            EXIT.USAGE,
          );
        const promptLimit = opts.startImage
          ? MUSE_VIDEO_2_LIMITS.framesPromptChars
          : MUSE_VIDEO_2_LIMITS.promptChars;
        if (prompt.length > promptLimit)
          throw new CliError(
            `Muse Video 2 prompts must be ${promptLimit} characters or fewer${opts.startImage ? " with --start-image" : ""}.`,
            EXIT.USAGE,
          );
        if (
          (opts.ref?.length ?? 0) > MUSE_VIDEO_2_LIMITS.images ||
          videoCount > MUSE_VIDEO_2_LIMITS.videos ||
          (opts.refAudio?.length ?? 0) > MUSE_VIDEO_2_LIMITS.audios
        )
          throw new CliError(
            `Muse Video 2 accepts up to ${MUSE_VIDEO_2_LIMITS.images} --ref images, ${MUSE_VIDEO_2_LIMITS.videos} --ref-video clips and ${MUSE_VIDEO_2_LIMITS.audios} --ref-audio clips.`,
            EXIT.USAGE,
          );
        if (opts.startImage && (opts.sourceVideo || referenceCount > 0))
          throw new CliError(
            'Muse Video 2 cannot combine --start-image with references or --source-video. Pass the image as --ref and write "Open on @Image1".',
            EXIT.USAGE,
          );
        if (opts.sourceVideo) {
          if (geminiVideoTask !== "edit" && geminiVideoTask !== "extend")
            throw new CliError(
              "Muse Video 2 --source-video needs --video-task edit (change it) or --extend (continue it; returns only the new clip).",
              EXIT.USAGE,
            );
          if (geminiVideoTask === "extend" && videoCount > 0)
            throw new CliError(
              "Muse Video 2 extends one video. Remove --ref-video; --ref and --ref-audio are fine.",
              EXIT.USAGE,
            );
          if (
            geminiVideoTask === "edit" &&
            videoCount > MUSE_VIDEO_2_LIMITS.editVideos
          )
            throw new CliError(
              `Muse Video 2 accepts at most ${MUSE_VIDEO_2_LIMITS.editVideos} --ref-video clips beside the video to edit.`,
              EXIT.USAGE,
            );
        } else {
          if (geminiVideoTask === "edit" || geminiVideoTask === "extend")
            throw new CliError(
              `Muse Video 2 --video-task ${geminiVideoTask} needs --source-video.`,
              EXIT.USAGE,
            );
          if (sourceSeconds !== undefined)
            throw new CliError(
              "--source-seconds needs --source-video.",
              EXIT.USAGE,
            );
        }
      }

      if (opts.estimate) {
        const { model: estimateModel, quality: estimateQuality } = opts.model
          ? { model: String(opts.model), quality: opts.quality }
          : defaultVideoModel(opts, duration, Boolean(prompt));
        const refVideoWindow = refVideoSecondsWindow(estimateModel);
        if (
          refVideoSeconds !== undefined &&
          refVideoWindow !== null &&
          refVideoSeconds > refVideoWindow
        ) {
          throw new CliError(
            `--ref-video-seconds must be from 0 to ${refVideoWindow} for ${estimateModel}.`,
            EXIT.USAGE,
          );
        }
        const estimateReferenceImageCount =
          estimateModel === "minimax-h3"
            ? Array.isArray(opts.ref)
              ? opts.ref.length
              : 0
            : // H3 Max prices reference images as pooled tokens, so send the
              // count only when there is one; a plain text quote stays clean.
              // Kling 4.5 has its own rate for them.
              estimateModel === "minimax-h3-max" ||
                estimateModel === KLING_45_MODEL
              ? Array.isArray(opts.ref) && opts.ref.length > 0
                ? opts.ref.length
                : undefined
              : estimateModel === "grok-imagine-video-1.5"
                ? Array.isArray(opts.ref) && opts.ref.length > 0
                  ? opts.ref.length
                  : opts.startImage
                    ? 1
                    : 0
                : // FLUX 3.1 bills a higher rate whenever any reference is
                  // attached; the count of every type selects it.
                  estimateModel === FLUX_3_1_MODEL
                  ? (opts.ref?.length ?? 0) +
                      (opts.refVideo?.length ?? 0) +
                      (opts.refAudio?.length ?? 0) || undefined
                  : undefined;
        // Seedance 2.x bills (input + output) seconds, so its estimate needs
        // this or every reference-video quote is short. MiniMax H3 no longer
        // bills reference video at all, so it resolves to 0 there.
        const hasRefVideos =
          Array.isArray(opts.refVideo) && opts.refVideo.length > 0;
        // Seedance 2.x bills (input + output) seconds, so its estimate needs
        // this or every reference-video quote is short. MiniMax H3 no longer
        // bills reference video, but its existing 0 is preserved so a plain
        // estimate keeps the payload shape its tests assert.
        // Kling 4.0 and Flash bill reference and element videos by length,
        // each at least 3 s, so an unmeasured clip quotes that minimum.
        const kling4VideoClips = kling4GenerationTier(estimateModel)
          ? (Array.isArray(opts.refVideo) ? opts.refVideo.length : 0) +
            rawElements.filter((element) => element.video_url).length
          : 0;
        // PixVerse V7 bills its reference videos too, each at least 3 s.
        const pixverseVideoClips =
          estimateModel === PIXVERSE_V7_MODEL && hasRefVideos
            ? opts.refVideo.length
            : 0;
        const draftReferenceUpperBound =
          opts.draft && hasRefVideos && !refVideoSeconds;
        const estimateReferenceVideoDuration =
          estimateModel === "minimax-h3"
            ? hasRefVideos
              ? refVideoSeconds
              : 0
            : kling4VideoClips > 0
              ? (refVideoSeconds ?? kling4VideoClips * 3)
              : pixverseVideoClips > 0
                ? (refVideoSeconds ??
                  pixverseVideoClips * PIXVERSE_V7_LIMITS.minClipSeconds)
                : refVideoWindow !== null && hasRefVideos
                  ? draftReferenceUpperBound
                    ? refVideoWindow
                    : refVideoSeconds
                  : undefined;
        const kling4LowerBoundReason =
          kling4VideoClips > 0 && refVideoSeconds === undefined
            ? `${estimateModel} bills reference and element videos by their length. This quote assumes 3 s each; pass --ref-video-seconds for an exact quote.`
            : undefined;
        const pixverseLowerBoundReason =
          pixverseVideoClips > 0 && refVideoSeconds === undefined
            ? `${estimateModel} bills reference videos by their length. This quote assumes 3 s each; pass --ref-video-seconds for an exact quote.`
            : undefined;
        // Every Seedance 2.x model bills reference videos too, and never less
        // than the output alone. A draft quotes its maximum instead.
        const seedanceLowerBoundReason =
          estimateModel.startsWith("seedance-2") &&
          hasRefVideos &&
          refVideoSeconds === undefined &&
          !draftReferenceUpperBound
            ? `${estimateModel} bills reference videos by their length. This quote covers the output only; pass --ref-video-seconds for an exact quote.`
            : undefined;
        // HappyWan bills every input video second (reference clips plus the
        // source) at the output rate (Prime at its lower input rate), and an
        // edit's output follows its source.
        const happyWanEstimate = isHappyWanCliModel(estimateModel);
        const happyWanEdit =
          happyWanEstimate &&
          Boolean(opts.sourceVideo) &&
          geminiVideoTask === "edit";
        const happyWanInputSeconds = happyWanEstimate
          ? (sourceSeconds ?? 0) + (hasRefVideos ? (refVideoSeconds ?? 0) : 0)
          : 0;
        if (happyWanInputSeconds > HAPPY_WAN_LIMITS.maxInputVideoSeconds)
          throw new CliError(
            `${estimateModel} takes at most ${HAPPY_WAN_LIMITS.maxInputVideoSeconds}s of input video in total (--source-seconds plus --ref-video-seconds).`,
            EXIT.USAGE,
          );
        const happyWanMissingFlags = happyWanEstimate
          ? [
              opts.sourceVideo && sourceSeconds === undefined
                ? "--source-seconds"
                : null,
              hasRefVideos && refVideoSeconds === undefined
                ? "--ref-video-seconds"
                : null,
            ].filter((flag): flag is string => flag !== null)
          : [];
        const happyWanLowerBoundReason =
          happyWanMissingFlags.length > 0
            ? `${estimateModel} bills every input video second${isHappyWanPrimeCliModel(estimateModel) ? "" : " at the output rate"}${happyWanEdit ? ", and an edit's output follows its source" : ""}. Pass ${happyWanMissingFlags.join(" and ")} for an exact quote.`
            : undefined;
        // Muse Video 2 bills every input video second, up to 30. An edit and
        // its reference clips share those 30; an extension takes any source
        // and uses its last 30. A clip without a length counts as 4 s, the
        // shortest the model takes.
        const museEstimate = isMuseVideo2CliModel(estimateModel);
        const museInputVideoSeconds = museEstimate
          ? (opts.sourceVideo
              ? (sourceSeconds ?? MUSE_VIDEO_2_LIMITS.minClipSeconds)
              : 0) +
            (hasRefVideos
              ? (refVideoSeconds ??
                opts.refVideo.length * MUSE_VIDEO_2_LIMITS.minClipSeconds)
              : 0)
          : 0;
        if (
          museInputVideoSeconds > MUSE_VIDEO_2_LIMITS.maxInputVideoSeconds &&
          geminiVideoTask !== "extend"
        )
          throw new CliError(
            `Muse Video 2 takes at most ${MUSE_VIDEO_2_LIMITS.maxInputVideoSeconds}s of input video in total${opts.sourceVideo ? " (--source-seconds plus --ref-video-seconds)" : ""}.`,
            EXIT.USAGE,
          );
        const museMissingFlags = museEstimate
          ? [
              opts.sourceVideo && sourceSeconds === undefined
                ? "--source-seconds"
                : null,
              hasRefVideos && refVideoSeconds === undefined
                ? "--ref-video-seconds"
                : null,
            ].filter((flag): flag is string => flag !== null)
          : [];
        // An edit without --duration is as long as its source.
        const museEditSeconds =
          museEstimate &&
          opts.sourceVideo &&
          geminiVideoTask === "edit" &&
          duration === undefined
            ? museVideo2EditSeconds(
                sourceSeconds ?? MUSE_VIDEO_2_LIMITS.minClipSeconds,
              )
            : undefined;
        const museLowerBoundReason =
          museMissingFlags.length > 0
            ? `${estimateModel} bills input videos by their length${museEditSeconds === undefined ? "" : ", and an edit without --duration is as long as its source"}. This quote assumes 4 s for each one without a length; pass ${museMissingFlags.join(" and ")} for an exact quote.`
            : undefined;
        // H3 Max bills reference media as pooled tokens. Missing video/audio
        // durations can be supplied by flag; image dimensions cannot be, since
        // the server measures the real pixels, so any image reference is a
        // floor on its own.
        const h3MaxMissingDurationFlags =
          estimateModel === "minimax-h3-max"
            ? [
                hasRefVideos && refVideoSeconds === undefined
                  ? "--ref-video-seconds"
                  : null,
                Array.isArray(opts.refAudio) &&
                opts.refAudio.length > 0 &&
                refAudioSeconds === undefined
                  ? "--ref-audio-seconds"
                  : null,
              ].filter((flag): flag is string => flag !== null)
            : [];
        const h3MaxHasImageRefs =
          estimateModel === "minimax-h3-max" &&
          Array.isArray(opts.ref) &&
          opts.ref.length > 0;
        const h3MaxLowerBoundReason =
          h3MaxMissingDurationFlags.length > 0 || h3MaxHasImageRefs
            ? [
                "minimax-h3-max bills reference media as pooled tokens.",
                h3MaxMissingDurationFlags.length > 0
                  ? `Pass ${h3MaxMissingDurationFlags.join(" and ")} for an exact quote.`
                  : null,
                h3MaxHasImageRefs
                  ? "Reference images are priced on their measured pixel area, so this quote assumes 1024x1024 and the charge may be higher."
                  : null,
              ]
                .filter(Boolean)
                .join(" ")
            : undefined;
        const estimateDuration =
          (segments.length > 0 ? segmentDuration : duration) ??
          // The generic FLUX quote assumes text/first-frame auto generation.
          // Fixed-frame modes instead default to five seconds in the MCP
          // request builder, and their mode is not sent to get_model_costs.
          (flux3FixedFrameMode
            ? 5
            : estimateModel === "grok-imagine-video-1.5"
              ? Array.isArray(opts.ref) && opts.ref.length > 0
                ? 8
                : 6
              : !opts.model && estimateModel === "google-veo3.1"
                ? Array.isArray(opts.ref) && opts.ref.length > 0
                  ? 8
                  : 6
                : undefined);
        await printEstimate(ctx, {
          model: estimateModel,
          type: "video",
          duration: happyWanEdit
            ? sourceSeconds
            : (museEditSeconds ?? estimateDuration),
          autoDuration: opts.autoDuration === true,
          resolution: opts.resolution,
          quality: estimateQuality,
          audio: opts.audio,
          referenceImageCount: estimateReferenceImageCount,
          referenceVideoDurationSeconds: happyWanEstimate
            ? happyWanInputSeconds > 0
              ? happyWanInputSeconds
              : undefined
            : museEstimate
              ? museInputVideoSeconds > 0
                ? Math.min(
                    museInputVideoSeconds,
                    MUSE_VIDEO_2_LIMITS.maxInputVideoSeconds,
                  )
                : undefined
              : estimateReferenceVideoDuration,
          referenceAudioDurationSeconds:
            estimateModel === "minimax-h3-max" &&
            Array.isArray(opts.refAudio) &&
            opts.refAudio.length > 0
              ? refAudioSeconds
              : undefined,
          // H3 Max bills reference video and audio as pooled tokens, so a
          // quote that cannot see their durations omits a real surcharge.
          lowerBoundReason:
            h3MaxLowerBoundReason ??
            kling4LowerBoundReason ??
            pixverseLowerBoundReason ??
            seedanceLowerBoundReason ??
            museLowerBoundReason ??
            happyWanLowerBoundReason,
          upperBoundReason: draftReferenceUpperBound
            ? "Maximum draft quote using 30 seconds of reference video. Pass --ref-video-seconds for a duration-specific estimate."
            : undefined,
          voiceControl:
            voiceIds.length > 0 ||
            rawElements.some((element) => element.voice_id),
        });
        return;
      }

      const [
        refs,
        refVideos,
        refAudios,
        startImage,
        endImage,
        sourceVideo,
        elements,
      ] = await Promise.all([
        resolveRefs(ctx, opts.ref ?? []),
        resolveRefs(ctx, opts.refVideo ?? []),
        resolveRefs(ctx, opts.refAudio ?? []),
        opts.startImage
          ? resolveRefs(ctx, [opts.startImage]).then((r) => r[0])
          : undefined,
        opts.endImage
          ? resolveRefs(ctx, [opts.endImage]).then((r) => r[0])
          : undefined,
        opts.sourceVideo
          ? resolveRefs(ctx, [opts.sourceVideo]).then((r) => r[0])
          : undefined,
        resolveKlingElements(ctx, rawElements),
      ]);
      // Keyframe images may be local paths, so upload them the same way refs
      // are handled, then re-attach each one's position by index.
      const parsedKeyframes = parseKeyframes(opts.keyframe ?? []);
      const keyframes =
        parsedKeyframes.length > 0
          ? await resolveRefs(
              ctx,
              parsedKeyframes.map((keyframe) => keyframe.source),
            ).then((urls) =>
              parsedKeyframes.map((keyframe, index) => ({
                image_url: urls[index],
                time_seconds: keyframe.time_seconds,
              })),
            )
          : [];

      // A video needs at least one driver. The server enforces per-model rules;
      // this just catches an entirely empty invocation early.
      if (
        !prompt &&
        segments.length === 0 &&
        !startImage &&
        !endImage &&
        keyframes.length === 0 &&
        refs.length === 0 &&
        refVideos.length === 0 &&
        refAudios.length === 0 &&
        !sourceVideo &&
        !opts.fileUrl &&
        !opts.webUrl &&
        !opts.previousInteractionId
      ) {
        throw new CliError(
          "Provide a prompt, --segment, a frame, or a reference source.",
          EXIT.USAGE,
        );
      }

      capture("cli_generate", {
        kind: "video",
        model: opts.model ?? "default",
        wait: opts.wait !== false,
      });
      const videoEditModels = new Set([
        "happy-horse-video-edit",
        "grok-imagine-video-edit",
        ...KLING_4_CLI_TIERS.map((tier) => tier.editModel),
      ]);
      const motionControlModels = new Set([
        "kling-v3-motion-control",
        "kling-2.6-motion-control",
      ]);
      let toolName = "generate_video";
      let toolArgs: Record<string, unknown>;
      if (opts.model === "genjutsu" || opts.model === "genjutsu-light") {
        const images = [...(startImage ? [startImage] : []), ...refs];
        if (refVideos.length !== 1 || images.length < 1 || images.length > 8)
          throw new CliError(
            "GenJutsu requires one --ref-video and 1–8 images using --ref or --start-image.",
            EXIT.USAGE,
          );
        if (
          endImage ||
          refAudios.length ||
          segments.length ||
          opts.ar ||
          opts.negative ||
          opts.cameraFixed ||
          opts.seed !== undefined ||
          elements.length ||
          voiceIds.length ||
          opts.quality ||
          opts.audio !== undefined ||
          duration !== undefined ||
          opts.autoDuration
        )
          throw new CliError(
            "GenJutsu supports source video, reference images, optional prompt, and resolution only. Use edit motion --estimate --duration for cost estimates.",
            EXIT.USAGE,
          );
        if (
          opts.resolution !== undefined &&
          !["480p", "720p", "1080p"].includes(opts.resolution)
        )
          throw new CliError(
            "GenJutsu --resolution must be 480p, 720p, or 1080p.",
            EXIT.USAGE,
          );
        toolName = "generate_motion_control_video";
        toolArgs = {
          model: opts.model,
          prompt: prompt || undefined,
          reference_images: images,
          motion_video_url: refVideos[0],
          resolution: opts.resolution,
          idempotency_key: randomUUID(),
          project_id: opts.project,
          session_id: sessionArg(this, opts),
          scene_index:
            opts.scene !== undefined ? Number(opts.scene) : undefined,
          shot_index: opts.shot !== undefined ? Number(opts.shot) : undefined,
        };
      } else if (videoEditModels.has(opts.model)) {
        if (refVideos.length !== 1) {
          throw new CliError(
            `${opts.model} requires exactly one --ref-video source. You can also use videodraft edit video.`,
            EXIT.USAGE,
          );
        }
        if (
          startImage ||
          endImage ||
          refAudios.length > 0 ||
          segments.length > 0 ||
          opts.ar ||
          opts.negative ||
          opts.cameraFixed ||
          opts.seed ||
          elements.length > 0 ||
          voiceIds.length > 0
        ) {
          throw new CliError(
            `${opts.model} does not support --start-image, --end-image, --ref-audio, --element, --voice-id, --segment, --ar, --negative, --camera-fixed, or --seed in video-edit mode. Use --ref for supported reference images.`,
            EXIT.USAGE,
          );
        }
        toolName = "edit_video";
        toolArgs = {
          model: opts.model,
          prompt: prompt || undefined,
          video_url: refVideos[0],
          reference_images: refs.length > 0 ? refs : undefined,
          resolution: opts.resolution,
          quality: opts.quality,
          duration_seconds: duration,
          preserve_audio: opts.audio,
          project_id: opts.project,
          session_id: sessionArg(this, opts),
          scene_index:
            opts.scene !== undefined ? Number(opts.scene) : undefined,
          shot_index: opts.shot !== undefined ? Number(opts.shot) : undefined,
        };
      } else if (motionControlModels.has(opts.model)) {
        if (!startImage || refVideos.length !== 1) {
          throw new CliError(
            `${opts.model} requires --start-image plus exactly one --ref-video motion source. You can also use videodraft edit motion.`,
            EXIT.USAGE,
          );
        }
        if (
          endImage ||
          refs.length > 0 ||
          refAudios.length > 0 ||
          segments.length > 0 ||
          opts.ar ||
          opts.negative ||
          opts.cameraFixed ||
          opts.seed ||
          opts.resolution ||
          voiceIds.length > 0
        ) {
          throw new CliError(
            `${opts.model} does not support --end-image, --ref, --ref-audio, --voice-id, --segment, --ar, --negative, --camera-fixed, --seed, or --resolution in motion-control mode.`,
            EXIT.USAGE,
          );
        }
        if (duration !== undefined) {
          throw new CliError(
            `${opts.model} follows the motion video duration and orientation cap; use videodraft edit motion --estimate for a duration-based estimate.`,
            EXIT.USAGE,
          );
        }
        toolName = "generate_motion_control_video";
        const resolvedElement = elements[0];
        toolArgs = {
          model: opts.model,
          prompt: prompt || undefined,
          image_url: startImage,
          motion_video_url: refVideos[0],
          quality: opts.quality,
          keep_original_sound: opts.audio,
          character_orientation: elements.length > 0 ? "video" : undefined,
          duration_seconds: duration,
          project_id: opts.project,
          session_id: sessionArg(this, opts),
          scene_index:
            opts.scene !== undefined ? Number(opts.scene) : undefined,
          shot_index: opts.shot !== undefined ? Number(opts.shot) : undefined,
          element:
            elements.length === 1 && resolvedElement
              ? {
                  frontal_image_url: resolvedElement.frontal_image_url,
                  reference_image_urls: resolvedElement.reference_image_urls,
                }
              : undefined,
        };
      } else {
        toolArgs = {
          prompt: prompt || undefined,
          model: opts.model,
          aspect_ratio: opts.ar,
          duration_seconds: duration,
          auto_duration: opts.autoDuration ? true : undefined,
          resolution: opts.resolution,
          ...(opts.draft
            ? {
                draft: true,
                idempotency_key: opts.idempotencyKey ?? randomUUID(),
              }
            : opts.model === MAGI_2_MODEL
              ? { idempotency_key: opts.idempotencyKey ?? randomUUID() }
              : {}),
          quality: opts.quality,
          generate_audio: opts.audio,
          start_image_url: startImage,
          end_image_url: endImage,
          reference_images: refs.length > 0 ? refs : undefined,
          video_url: sourceVideo,
          reference_videos: refVideos.length > 0 ? refVideos : undefined,
          reference_video_durations:
            referenceVideoDurations.length > 0
              ? referenceVideoDurations
              : undefined,
          reference_audio: refAudios.length > 0 ? refAudios : undefined,
          file_url: opts.fileUrl,
          web_url: opts.webUrl,
          previous_interaction_id: opts.previousInteractionId,
          video_task: geminiVideoTask,
          enable_prompt_expansion: promptExpansion,
          prompt_expansion_mode: promptExpansionMode,
          reasoning_level: opts.reasoningLevel,
          enable_safety_checker: safetyChecker,
          enable_thinking: opts.thinking ? true : undefined,
          elements: elements.length > 0 ? elements : undefined,
          voice_ids:
            voiceIds.length > 0
              ? voiceIds.map((voiceId) => voiceId.trim())
              : undefined,
          multi_prompt: segments.length > 0 ? segments : undefined,
          keyframes: keyframes.length > 0 ? keyframes : undefined,
          negative_prompt: opts.negative,
          cfg_scale: cfgScale,
          camera_fixed: opts.cameraFixed ? true : undefined,
          seed,
          project_id: opts.project,
          session_id: sessionArg(this, opts),
          scene_index:
            opts.scene !== undefined ? Number(opts.scene) : undefined,
          shot_index: opts.shot !== undefined ? Number(opts.shot) : undefined,
        };
      }
      let submitted: any;
      try {
        submitted = await ctx.client.callTool(toolName, compact(toolArgs));
      } catch (error) {
        // Only some models take the key back through --idempotency-key.
        throw withLostSubmit(
          error,
          "videodraft generations --type video",
          opts.draft || opts.model === MAGI_2_MODEL
            ? (toolArgs.idempotency_key as string | undefined)
            : undefined,
        );
      }
      await handleAsyncJob(
        isKling45Request ? kling45WaitContext(ctx) : ctx,
        submitted,
        {
          wait: opts.wait !== false,
          download: opts.download,
          label: "Generating video",
        },
      );
    });

  program
    .command("finalize-draft <generation_id>")
    .description(
      "Render a Seedance 2.5 or Kling 4.5 Preview draft at a final resolution. A Kling draft expires after about an hour",
    )
    .option(
      "--resolution <resolution>",
      "1080p, or 4k for a Seedance draft",
      "1080p",
    )
    .option("--estimate", "quote the final without submitting")
    .option(
      "--idempotency-key <key>",
      "Seedance: reuse a key when retrying the same final render. A Kling 4.5 draft never starts a second final, so it needs none",
    )
    .option("--download <path>", "download the completed video")
    .option("--no-wait", "return the new VideoDraft job ID immediately")
    .action(async function (this: Command, generationId: string) {
      const ctx = buildContext(this);
      const opts = this.opts();
      const resolution = String(opts.resolution).toLowerCase();
      if (!["1080p", "4k"].includes(resolution))
        throw new CliError("Choose --resolution 1080p or 4k.", EXIT.USAGE);
      // Each kind of draft has its own finalize tool, so ask which one this is.
      const found = await ctx.client.callTool("get_generation", {
        generation_id: generationId,
      });
      const isKling45Draft = isKling45CliModel(
        (found?.generation ?? found)?.model,
      );
      if (isKling45Draft && resolution !== "1080p")
        throw new CliError(
          "A Kling 4.5 Preview final is 1080p. 4k is for Seedance drafts.",
          EXIT.USAGE,
        );
      const idempotencyKey: string | undefined =
        isKling45Draft || opts.estimate
          ? undefined
          : (opts.idempotencyKey ?? randomUUID());
      let result: any;
      try {
        result = isKling45Draft
          ? await ctx.client.callTool(
              "finalize_kling_draft",
              compact({
                generation_id: generationId,
                resolution,
                estimate_only: opts.estimate ? true : undefined,
              }),
            )
          : await ctx.client.callTool("finalize_seedance_draft", {
              generation_id: generationId,
              resolution,
              ...(opts.estimate
                ? { estimate_only: true }
                : { idempotency_key: idempotencyKey }),
            });
      } catch (error) {
        throw opts.estimate
          ? error // a quote starts nothing
          : withLostSubmit(
              error,
              "videodraft generations --type video",
              idempotencyKey,
            );
      }
      if (opts.estimate) {
        emit(ctx.out, result, (o) =>
          note(
            o,
            result.alreadyStarted
              ? `This draft already has a final (${result.generationId}), so finalizing it again charges nothing.`
              : result.usedUserKey
                ? "Final billed to your provider key (0 VideoDraft credits)."
                : `Final render: ${result.creditCost} credits.`,
          ),
        );
        return;
      }
      if (result.alreadyStarted)
        note(
          ctx.out,
          "This draft already has a final. Using that one; nothing was charged.",
        );
      await handleAsyncJob(
        isKling45Draft ? kling45WaitContext(ctx) : ctx,
        result,
        {
          wait: opts.wait !== false,
          download: opts.download,
          label: `Rendering ${isKling45Draft ? "Kling 4.5" : "Seedance"} final`,
        },
      );
    });

  generate
    .command("audio <prompt...>")
    .description(
      "Generate speech, music and sound with ByteDance Seed Audio 1.5 (synchronous, up to about 4 minutes)",
    )
    .option(
      "--voice <id>",
      "removed: Seed Audio 1.5 has no voice IDs; describe the voice in the prompt or pass --ref-audio",
    )
    .option(
      "--ref-audio <url|file>",
      "voice reference clip, WAV or MP3, 2-30s (repeatable up to 6, used in order; local files uploaded)",
      collect,
      [],
    )
    .option(
      "--image <url|file>",
      "reference image (cannot be combined with --ref-audio)",
    )
    .option("--format <wav|mp3|pcm|ogg_opus>", "output format (default mp3)")
    .option(
      "--sample-rate <hz>",
      "8000 | 16000 | 24000 | 32000 | 44100 | 48000 (default 44100; ogg_opus is 48000 only)",
    )
    .option("--speed <0.5-2>", "playback speed multiplier (default 1)")
    .option("--volume <0.5-2>", "volume multiplier (default 1)")
    .option("--pitch <-12-12>", "pitch in whole semitones (default 0)")
    .option("--project <id>", "link to a project's AI Studio session")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option(
      "--idempotency-key <uuid>",
      "set a stable UUID for recovery after a process interruption",
    )
    .option("--download <path>", "download the generated audio file")
    .option(
      "--estimate",
      "show the current per-minute price and the maximum reservation, then exit (spends nothing)",
    )
    .action(async function (this: Command, promptWords: string[]) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const prompt = promptWords.join(" ").trim();
      if (!prompt) {
        throw new CliError("A Seed Audio prompt is required.", EXIT.USAGE);
      }
      if (opts.voice !== undefined) {
        throw new CliError(
          "Seed Audio 1.5 has no preset or cloned voice IDs, so --voice was removed.",
          EXIT.USAGE,
          "Describe the voice in the prompt (age, gender, timbre, emotion, pace), or pass a clip of it with --ref-audio.",
        );
      }
      if (prompt.length > SEED_AUDIO_PROMPT_MAX_CHARS) {
        throw new CliError(
          `Seed Audio prompts must be ${SEED_AUDIO_PROMPT_MAX_CHARS} characters or fewer.`,
          EXIT.USAGE,
        );
      }
      const rawAudioRefs = (opts.refAudio ?? []) as string[];
      if (rawAudioRefs.length > SEED_AUDIO_MAX_REFERENCES) {
        throw new CliError(
          `Seed Audio accepts at most ${SEED_AUDIO_MAX_REFERENCES} --ref-audio values.`,
          EXIT.USAGE,
        );
      }
      if (opts.image && rawAudioRefs.length > 0) {
        throw new CliError(
          "--image and --ref-audio cannot be used together.",
          EXIT.USAGE,
        );
      }
      const outputFormat = opts.format ?? "mp3";
      if (!SEED_AUDIO_FORMATS.includes(outputFormat)) {
        throw new CliError(
          `--format must be one of: ${SEED_AUDIO_FORMATS.join(", ")}.`,
          EXIT.USAGE,
        );
      }
      const sampleRate = opts.sampleRate
        ? Number(opts.sampleRate)
        : outputFormat === "ogg_opus"
          ? SEED_AUDIO_OGG_OPUS_SAMPLE_RATE
          : SEED_AUDIO_DEFAULT_SAMPLE_RATE;
      if (!SEED_AUDIO_SAMPLE_RATES.includes(sampleRate as any)) {
        throw new CliError(
          `--sample-rate must be one of: ${SEED_AUDIO_SAMPLE_RATES.join(", ")}.`,
          EXIT.USAGE,
        );
      }
      if (
        outputFormat === "ogg_opus" &&
        sampleRate !== SEED_AUDIO_OGG_OPUS_SAMPLE_RATE
      ) {
        throw new CliError(
          `--format ogg_opus is only available at ${SEED_AUDIO_OGG_OPUS_SAMPLE_RATE} Hz.`,
          EXIT.USAGE,
        );
      }
      const speed = optionalRangedNumber(opts.speed, "--speed", 0.5, 2);
      const volume = optionalRangedNumber(opts.volume, "--volume", 0.5, 2);
      const pitch = optionalRangedNumber(opts.pitch, "--pitch", -12, 12, true);
      const idempotencyKey = opts.idempotencyKey ?? randomUUID();
      if (!UUID_RE.test(idempotencyKey)) {
        throw new CliError(
          "--idempotency-key must be a valid UUID.",
          EXIT.USAGE,
        );
      }

      if (opts.estimate) {
        await printEstimate(ctx, {
          model: SEED_AUDIO_MODEL_ID,
          type: "audio",
        });
        return;
      }

      const [audioUrls, imageUrl] = await Promise.all([
        resolveRefs(ctx, rawAudioRefs),
        opts.image
          ? resolveRefs(ctx, [opts.image]).then((urls) => urls[0])
          : undefined,
      ]);
      capture("cli_generate", { kind: "audio", model: SEED_AUDIO_MODEL_ID });
      const toolArgs = compact({
        prompt,
        audio_urls: audioUrls.length > 0 ? audioUrls : undefined,
        image_url: imageUrl,
        output_format: outputFormat,
        sample_rate: sampleRate,
        speed,
        volume,
        pitch,
        project_id: opts.project,
        session_id: sessionArg(this, opts),
        idempotency_key: idempotencyKey,
      });
      let result: any;
      try {
        result = await callAudioWithRetry(() =>
          ctx.client.callTool("generate_audio", toolArgs),
        );
      } catch (error) {
        const hint =
          isRetryableAudioError(error) || isLostAnswer(error)
            ? `Retry this exact request with --idempotency-key ${idempotencyKey}`
            : undefined;
        if (error instanceof CliError) {
          if (hint) error.hint = hint;
          throw error;
        }
        throw new CliError(
          error instanceof Error ? error.message : "Audio generation failed",
          EXIT.ERROR,
          hint,
        );
      }
      const urls = extractOutputUrls(result);
      let downloaded: DownloadedFile[] | undefined;
      if (opts.download && urls.length > 0) {
        downloaded = await downloadOutputs(urls, opts.download, {
          name: "seed-audio",
        });
      }
      const media = buildMediaDescriptors(urls, "audio");
      emit(
        ctx.out,
        { ...result, downloaded_files: downloaded, output_media: media },
        (o) => {
          for (const url of urls) process.stdout.write(`${url}\n`);
          for (const file of downloaded ?? []) {
            note(o, fmt.dim(o, savedLine(file)));
          }
        },
      );
    });

  generate
    .command("voiceover <text...>")
    .description(
      "Generate TTS audio (synchronous, returns an audio URL). ElevenLabs voices run on Eleven v4",
    )
    .option(
      "--voice <id>",
      "TTS voice ID; accepts raw ElevenLabs IDs or elevenlabs-<id>, including voices outside `videodraft models voices`; must be accessible to the provider account",
    )
    .option(
      "--mode <standard|turbo>",
      "ElevenLabs voices only: standard (default; Eleven v4, best quality) | turbo (Eleven v4 Turbo, faster and cheaper). Google and cloned custom-* voices ignore it",
    )
    .option("--language <bcp47>", 'target language, default "en"')
    .option("--project <id>", "attach to a project")
    .option(
      "--scene <n>",
      "0-based scene index; wires the audio onto that scene",
    )
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option("--download <path>", "download the audio file")
    .action(async function (this: Command, textWords: string[]) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const mode = parseVoiceoverMode(opts.mode, "--mode");
      capture("cli_generate", { kind: "voiceover" });
      const result: any = await callPaidTool(
        ctx.client,
        "generate_voiceover",
        compact({
          text: textWords.join(" "),
          voice_id: opts.voice,
          mode,
          target_language: opts.language,
          project_id: opts.project,
          session_id: sessionArg(this, opts),
          scene_index:
            opts.scene !== undefined ? Number(opts.scene) : undefined,
        }),
      );
      const urls = extractOutputUrls(result);
      let downloaded: DownloadedFile[] | undefined;
      if (opts.download && urls.length > 0) {
        downloaded = await downloadOutputs(urls, opts.download, {
          name: "voiceover",
        });
      }
      const media = buildMediaDescriptors(urls, "audio");
      emit(
        ctx.out,
        { ...result, downloaded_files: downloaded, output_media: media },
        (o) => {
          for (const url of urls) process.stdout.write(`${url}\n`);
          for (const f of downloaded ?? []) note(o, fmt.dim(o, savedLine(f)));
        },
      );
    });

  generate
    .command("music [prompt...]")
    .description(
      "Generate music, or edit a Lyria 4 song with --edit (Lyria 4 for songs of about 45 seconds to 5 minutes, vocals or instrumental; ElevenLabs for shorter tracks, exact timing and composition plans)",
    )
    .option(
      "--model <id>",
      "omit for the server default (lyria-4; lyria-3.5 with --ref images or on your own Fal key) | lyria-4 | lyria-3.5 | lyria-3-clip-preview (fixed 30s) | lyria-3-pro-preview (legacy) | elevenlabs-music-v2.5",
    )
    .option(
      "--edit <generation_id>",
      "Lyria 4: change a finished Lyria 4 song. The prompt describes one change; the original stays and the result is a new song",
    )
    .option(
      "--length <seconds>",
      "ElevenLabs prompt mode: length 3-300s (default 30). Lyria: an approximate length, added to a new song's prompt",
    )
    .option(
      "--instrumental",
      "no vocals. ElevenLabs prompt mode, or Lyria, where it is added to a new song's prompt",
    )
    .option(
      "--plan <file|json>",
      'ElevenLabs v2.5: composition plan JSON ({"chunks":[...]}) as a file or inline; replaces the prompt. Local audio_reference paths are uploaded. Picks elevenlabs-music-v2.5 when --model is omitted',
    )
    .option(
      "--section <spec>",
      'ElevenLabs v2.5: add a plan chunk "<seconds>|<style, style>|<text>" (repeatable; \\n for line breaks; empty seconds = 20, empty text = instrumental), e.g. "20|synthwave,female vocals|[Verse 1]\\nNeon rain". Picks elevenlabs-music-v2.5 when --model is omitted',
      collect,
      [],
    )
    .option(
      "--ref-audio <url|file>",
      "without a plan: one instrumental MP3 or WAV clip of 3-307s for Lyria 4 to follow, with no singing or speech. With --plan or --section: ElevenLabs style reference for the first chunk (local files uploaded)",
    )
    .option(
      "--ref-start <ms>",
      "ElevenLabs v2.5 plan: reference window start in ms (default 0)",
    )
    .option(
      "--ref-end <ms>",
      "ElevenLabs v2.5 plan: reference window end in ms (window up to 30000 ms)",
    )
    .option(
      "--ref-strength <level>",
      "ElevenLabs v2.5 plan: how closely to follow the reference: low | medium | high | xhigh",
    )
    .option("--seed <n>", "ElevenLabs v2.5 plan: random seed (0-4294967295)")
    .option(
      "--format <output_format>",
      "Lyria 4: mp3 (default) or wav. ElevenLabs: e.g. mp3_48000_192 (default), mp3_44100_128, opus_48000_128, pcm_44100 (WAV)",
    )
    .option(
      "--idempotency-key <uuid>",
      "Lyria 4 and ElevenLabs: stable UUID for recovery after an interruption",
    )
    .option(
      "--ref <url|file>",
      "reference image to inspire the music (Lyria 3.5, not Lyria 4; max 10 on Google, 1 with Fal BYOK)",
      collect,
      [],
    )
    .option(
      "--project <id>",
      "link the generation to a project's AI Studio session",
    )
    .option(
      "--attach <project_id>",
      "also set the track as that project's background music",
    )
    .option("--volume <n>", "0-100 BGM volume when attaching (default 30)")
    .option(
      "--bgm-disabled",
      "when attaching, store the BGM as disabled (enabled:false)",
    )
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option("--download <path>", "download the audio file")
    .option("--estimate", "show the credit quote and exit without generating")
    .action(async function (this: Command, promptWords: string[]) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const sections = (opts.section ?? []) as string[];
      const usesPlan = Boolean(opts.plan) || sections.length > 0;
      const hasImages = (opts.ref ?? []).length > 0;
      // In a song plan --ref-audio is an ElevenLabs style reference. Without
      // one it is Lyria 4's instrumental clip.
      const needsLyria4 =
        opts.edit !== undefined || (opts.refAudio !== undefined && !usesPlan);
      // With no --model, a song plan runs on ElevenLabs Music v2.5, and an edit
      // or a clip on Lyria 4. The server would pick Lyria 4 for those too, but
      // an older one ignores the edit or clip and charges for another song.
      // Naming the model makes it refuse instead.
      const requestedModel: string | undefined =
        opts.model ??
        (usesPlan
          ? "elevenlabs-music-v2.5"
          : needsLyria4
            ? LYRIA_4_MODEL
            : undefined);
      // Anything else sends NO model, so the server applies its own default,
      // and the checks below use the model it picks.
      const musicModel =
        requestedModel ?? (hasImages ? LYRIA_FALLBACK_MODEL : LYRIA_4_MODEL);
      const isElevenMusic =
        ELEVENLABS_MUSIC_MODELS.includes(musicModel) ||
        ELEVENLABS_MUSIC_OLD_MODELS.includes(musicModel);
      const prompt = (promptWords ?? []).join(" ").trim();
      const elevenOnlyFlags = [
        ["--plan", opts.plan],
        ["--section", sections.length > 0 ? true : undefined],
        ["--seed", opts.seed],
      ].filter(([, value]) => value !== undefined && value !== false);
      let outputFormat: string | undefined = opts.format;

      if (!isElevenMusic) {
        if (!LYRIA_MUSIC_MODELS[musicModel]) {
          throw new CliError(
            `Unknown music model "${musicModel}". Use ${[...Object.keys(LYRIA_MUSIC_MODELS), ...ELEVENLABS_MUSIC_MODELS].join(", ")}.`,
            EXIT.USAGE,
          );
        }
        if (elevenOnlyFlags.length > 0) {
          throw new CliError(
            `${elevenOnlyFlags.map(([flag]) => flag).join(", ")} only work with ElevenLabs Music. Add --model elevenlabs-music-v2.5.`,
            EXIT.USAGE,
          );
        }
        if (
          opts.edit !== undefined &&
          !UUID_RE.test(String(opts.edit).trim())
        ) {
          throw new CliError(
            "--edit needs the generation ID of a finished Lyria 4 song.",
            EXIT.USAGE,
          );
        }
        if (outputFormat !== undefined) {
          outputFormat = String(outputFormat).trim().toLowerCase();
          if (!LYRIA_OUTPUT_FORMATS.includes(outputFormat)) {
            throw new CliError(
              "Lyria --format must be mp3 or wav. Formats like mp3_44100_128 only work with ElevenLabs Music.",
              EXIT.USAGE,
            );
          }
        }
        const refusal = lyriaMusicRefusal({
          model: opts.model,
          edit: opts.edit !== undefined,
          clip: opts.refAudio !== undefined,
          wav: outputFormat === "wav",
          images: hasImages,
        });
        if (refusal) throw new CliError(refusal, EXIT.USAGE);
        if (opts.edit !== undefined && !prompt) {
          throw new CliError(
            "Describe the change to make to the song.",
            EXIT.USAGE,
          );
        }
        if (opts.refAudio !== undefined)
          assertLyriaReferenceFile(opts.refAudio);
        if ((opts.ref ?? []).length > 10) {
          throw new CliError(
            "Lyria accepts at most 10 --ref images on Google, or 1 with Fal BYOK.",
            EXIT.USAGE,
          );
        }
        if (!prompt && !hasImages) {
          throw new CliError(
            requestedModel === LYRIA_4_MODEL || outputFormat === "wav"
              ? "Describe the music to make."
              : "A prompt or at least one --ref image is required.",
            EXIT.USAGE,
          );
        }
        if (
          opts.edit !== undefined &&
          (opts.length !== undefined || opts.instrumental)
        ) {
          note(
            ctx.out,
            fmt.dim(
              ctx.out,
              "--length and --instrumental are for new songs. For an edit, say it in the prompt.",
            ),
          );
        }
      } else {
        if (opts.edit !== undefined) {
          throw new CliError(
            "Only songs made with Lyria 4 can be edited. Use --edit without --plan or --section, and with --model lyria-4 or no --model.",
            EXIT.USAGE,
          );
        }
        if (opts.plan && sections.length > 0) {
          throw new CliError("Use --plan or --section, not both.", EXIT.USAGE);
        }
        if (usesPlan && (prompt || opts.length || opts.instrumental)) {
          throw new CliError(
            "A composition plan replaces the prompt, --length and --instrumental; its length is the sum of its sections.",
            EXIT.USAGE,
          );
        }
        if (!usesPlan && !prompt) {
          throw new CliError(
            "A prompt is required (or pass --plan / --section).",
            EXIT.USAGE,
          );
        }
        if (!usesPlan && (opts.seed !== undefined || opts.refAudio)) {
          throw new CliError(
            "--seed and --ref-audio need a composition plan (--plan or --section).",
            EXIT.USAGE,
          );
        }
        if ((opts.ref ?? []).length > 0) {
          throw new CliError(
            "--ref images only work with Lyria. For ElevenLabs, use --ref-audio with a composition plan.",
            EXIT.USAGE,
          );
        }
      }
      if (
        (!opts.refAudio || !usesPlan) &&
        (opts.refStart !== undefined ||
          opts.refEnd !== undefined ||
          opts.refStrength !== undefined)
      ) {
        throw new CliError(
          "--ref-start, --ref-end and --ref-strength need --ref-audio and a composition plan (--plan or --section). Lyria 4 follows the whole clip.",
          EXIT.USAGE,
        );
      }
      if (
        opts.refStrength !== undefined &&
        !MUSIC_REFERENCE_STRENGTHS.includes(opts.refStrength)
      ) {
        throw new CliError(
          `--ref-strength must be one of: ${MUSIC_REFERENCE_STRENGTHS.join(", ")}.`,
          EXIT.USAGE,
        );
      }
      // The server puts these two in the prompt of a new Lyria song.
      const takesMusicSettings = opts.edit === undefined;
      const lengthSeconds = !takesMusicSettings
        ? undefined
        : isElevenMusic
          ? optionalRangedNumber(opts.length, "--length", 3, 300)
          : optionalRangedNumber(opts.length, "--length", 1, 3_600);
      const seed = optionalRangedNumber(
        opts.seed,
        "--seed",
        0,
        4_294_967_295,
        true,
      );
      const refStart = optionalRangedNumber(
        opts.refStart,
        "--ref-start",
        0,
        Number.MAX_SAFE_INTEGER,
        true,
      );
      const refEnd = optionalRangedNumber(
        opts.refEnd,
        "--ref-end",
        1,
        Number.MAX_SAFE_INTEGER,
        true,
      );
      // The key is also the track's generation id, so it finds a track whose
      // reply was lost. A server from before Lyria 4 refuses one on older
      // Lyria models, so without a named model none is sent.
      const idempotencyKey: string | undefined =
        opts.idempotencyKey ??
        (isElevenMusic || requestedModel === LYRIA_4_MODEL
          ? randomUUID()
          : undefined);
      if (idempotencyKey && !UUID_RE.test(idempotencyKey)) {
        throw new CliError(
          "--idempotency-key must be a valid UUID.",
          EXIT.USAGE,
        );
      }

      let planChunks: MusicPlanChunk[] | undefined;
      let planBaseDir = process.cwd();
      if (opts.plan) {
        const loaded = loadMusicPlan(opts.plan);
        planChunks = loaded.plan.chunks;
        planBaseDir = loaded.baseDir;
      } else if (sections.length > 0) {
        planChunks = parseMusicSections(sections);
      }
      if (planChunks && opts.refAudio) {
        const firstChunk = planChunks[0]!;
        if (firstChunk.audio_reference) {
          throw new CliError(
            "The plan's first chunk already has an audio_reference; drop --ref-audio or edit the plan.",
            EXIT.USAGE,
          );
        }
        planChunks = [
          {
            ...firstChunk,
            audio_reference: compact({
              // A --ref-audio path is relative to where the command runs, not
              // to the plan file, so pin it before the plan's base dir applies.
              audio_url: URI_SCHEME.test(opts.refAudio)
                ? opts.refAudio
                : path.resolve(opts.refAudio),
              start_ms: refStart,
              end_ms: refEnd,
              strength: opts.refStrength,
            }) as MusicPlanChunk["audio_reference"],
          },
          ...planChunks.slice(1),
        ];
      }

      if (opts.estimate) {
        const planSeconds = planChunks
          ? musicPlanSeconds(planChunks)
          : undefined;
        await printEstimate(ctx, {
          // Quote the model the server will actually default to.
          model:
            requestedModel ?? (await serverDefaultMusicModel(ctx, hasImages)),
          type: "audio",
          duration: isElevenMusic ? (planSeconds ?? lengthSeconds) : undefined,
        });
        return;
      }

      const refs = isElevenMusic ? [] : await resolveRefs(ctx, opts.ref ?? []);
      const [referenceClip] =
        isElevenMusic || opts.refAudio === undefined
          ? []
          : await resolveRefs(ctx, [opts.refAudio]);
      const compositionPlan = planChunks
        ? {
            chunks: await resolveMusicPlanReferences(
              ctx,
              planChunks,
              planBaseDir,
            ),
          }
        : undefined;
      capture("cli_generate", {
        kind: "music",
        model: requestedModel ?? "server-default",
        mode: compositionPlan
          ? "composition_plan"
          : opts.edit !== undefined
            ? "edit"
            : "prompt",
      });
      const toolArgs = compact({
        prompt: prompt || undefined,
        model: requestedModel,
        edit_generation_id: opts.edit?.trim(),
        reference_audio_url: referenceClip,
        length_seconds: lengthSeconds,
        force_instrumental:
          takesMusicSettings && opts.instrumental ? true : undefined,
        composition_plan: compositionPlan,
        seed,
        output_format: outputFormat,
        idempotency_key: idempotencyKey,
        image_urls: refs.length > 0 ? refs : undefined,
        project_id: opts.project,
        attach_to_project_id: opts.attach,
        volume: opts.volume ? Number(opts.volume) : undefined,
        enabled: opts.bgmDisabled ? false : undefined,
        session_id: sessionArg(this, opts),
      });
      const submit = () => ctx.client.callTool("generate_music", toolArgs);
      const findTrack = (key?: string) =>
        key
          ? `videodraft status ${key}`
          : "videodraft generations --type sounds";
      // Whatever runs this command may stop it before the track is done.
      if (!process.stderr.isTTY)
        note(
          ctx.out,
          fmt.dim(
            ctx.out,
            `This can take a few minutes. If this command stops early, find the track with: ${findTrack(idempotencyKey)}`,
          ),
        );
      let result: any;
      try {
        // Long tracks can outlast one request. The idempotency key lets a
        // retry pick up the same generation instead of paying twice.
        result = await (idempotencyKey ? callAudioWithRetry(submit) : submit());
      } catch (error) {
        // The server names the key it used when it lost the reply itself.
        const serverKey = (error as { data?: any } | null)?.data
          ?.idempotency_key;
        if (!isRetryableAudioError(error) && !serverKey) throw error;
        const key = idempotencyKey ?? serverKey;
        const hint = key
          ? `The track may still finish. Check it with: ${findTrack(key)}. Or run this again with the same inputs and --idempotency-key ${key}, so you don't pay twice.`
          : `The track may still finish. Before making it again, look for it with: ${findTrack()}`;
        const known =
          error instanceof CliError
            ? error
            : new CliError(
                (error as { name?: string })?.name === "TimeoutError"
                  ? "The track did not arrive in time."
                  : error instanceof Error
                    ? error.message
                    : "Music generation failed",
              );
        known.hint = hint;
        if (key)
          known.data = {
            ...(known.data && typeof known.data === "object" ? known.data : {}),
            idempotency_key: key,
          };
        throw known;
      }
      const urls = extractOutputUrls(result);
      let downloaded: DownloadedFile[] | undefined;
      if (opts.download && urls.length > 0) {
        downloaded = await downloadOutputs(urls, opts.download, {
          name: "music",
        });
      }
      const media = buildMediaDescriptors(urls, "music");
      emit(
        ctx.out,
        { ...result, downloaded_files: downloaded, output_media: media },
        (o) => {
          for (const url of urls) process.stdout.write(`${url}\n`);
          for (const f of downloaded ?? []) note(o, fmt.dim(o, savedLine(f)));
          if (result?.editable && result?.generationId) {
            note(
              o,
              fmt.dim(
                o,
                `Change this song with: videodraft generate music "<one change>" --edit ${result.generationId}`,
              ),
            );
          }
        },
      );
    });

  generate
    .command("sound-effect <prompt...>")
    .description("Generate a sound effect (ElevenLabs Sound Effects v3)")
    .option("--duration <seconds>", "length 0.5–30s (default 5)")
    .option("--influence <0-1>", "prompt influence (default 0.3)")
    .option("--project <id>", "link to a project's AI Studio session")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option("--download <path>", "download the audio file")
    .action(async function (this: Command, promptWords: string[]) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      capture("cli_generate", { kind: "sound_effect" });
      const result: any = await callPaidTool(
        ctx.client,
        "generate_sound_effect",
        compact({
          prompt: promptWords.join(" "),
          duration_seconds: opts.duration ? Number(opts.duration) : undefined,
          prompt_influence: opts.influence ? Number(opts.influence) : undefined,
          project_id: opts.project,
          session_id: sessionArg(this, opts),
        }),
      );
      const urls = extractOutputUrls(result);
      let downloaded: DownloadedFile[] | undefined;
      if (opts.download && urls.length > 0) {
        downloaded = await downloadOutputs(urls, opts.download, {
          name: "sound-effect",
        });
      }
      const media = buildMediaDescriptors(urls, "audio");
      emit(
        ctx.out,
        { ...result, downloaded_files: downloaded, output_media: media },
        (o) => {
          for (const url of urls) process.stdout.write(`${url}\n`);
          for (const f of downloaded ?? []) note(o, fmt.dim(o, savedLine(f)));
        },
      );
    });

  generate
    .command("dialogue")
    .description(
      "Generate multi-speaker dialogue (ElevenLabs Text-to-Dialogue). Repeat --line.",
    )
    .option(
      "--line <voiceId:text>",
      'a dialogue line as "voiceId:text" (repeatable); accepts raw ElevenLabs IDs or elevenlabs-<id>, including voices outside the catalog; must be accessible to the provider account',
      collect,
      [],
    )
    .option("--stability <0|0.5|1>", "voice stability")
    .option("--language <iso>", "ISO 639-1 language code")
    .option("--project <id>", "link to a project's AI Studio session")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option("--download <path>", "download the audio file")
    .action(async function (this: Command) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const lines = (opts.line as string[]).map((raw) => {
        const i = raw.indexOf(":");
        if (i < 0) {
          throw new Error(`--line must be "voiceId:text" (got "${raw}")`);
        }
        return {
          voice_id: raw.slice(0, i).trim(),
          text: raw.slice(i + 1).trim(),
        };
      });
      if (lines.length === 0)
        throw new Error("at least one --line is required");
      capture("cli_generate", { kind: "dialogue" });
      const result: any = await callPaidTool(
        ctx.client,
        "generate_dialogue",
        compact({
          lines,
          stability:
            opts.stability !== undefined ? Number(opts.stability) : undefined,
          language_code: opts.language,
          project_id: opts.project,
          session_id: sessionArg(this, opts),
        }),
      );
      const urls = extractOutputUrls(result);
      let downloaded: DownloadedFile[] | undefined;
      if (opts.download && urls.length > 0) {
        downloaded = await downloadOutputs(urls, opts.download, {
          name: "dialogue",
        });
      }
      const media = buildMediaDescriptors(urls, "audio");
      emit(
        ctx.out,
        { ...result, downloaded_files: downloaded, output_media: media },
        (o) => {
          for (const url of urls) process.stdout.write(`${url}\n`);
          for (const f of downloaded ?? []) note(o, fmt.dim(o, savedLine(f)));
        },
      );
    });

  generate
    .command("voice-changer <audio>")
    .description("Restyle speech into another ElevenLabs voice (Voice Changer)")
    .option(
      "--voice <id>",
      "target ElevenLabs voice ID, raw or elevenlabs-<id>; catalog membership is not required, but provider account access is (default Brittney, or an account voice with ElevenLabs BYOK)",
    )
    .option(
      "--duration <seconds>",
      "length of the source audio in seconds (required, max 300)",
    )
    .option("--remove-noise", "remove background noise from the input")
    .option("--project <id>", "link to a project's AI Studio session")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option("--download <path>", "download the audio file")
    .action(async function (this: Command, source: string) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      if (!opts.duration) {
        throw new Error(
          "--duration <seconds> is required (length of the source audio)",
        );
      }
      const [audioUrl] = await resolveRefs(ctx, [source]);
      capture("cli_generate", { kind: "voice_changer" });
      const result: any = await callPaidTool(
        ctx.client,
        "change_voice",
        compact({
          audio_url: audioUrl,
          voice_id: opts.voice,
          duration_seconds: Number(opts.duration),
          remove_background_noise: opts.removeNoise ? true : undefined,
          project_id: opts.project,
          session_id: sessionArg(this, opts),
        }),
      );
      const urls = extractOutputUrls(result);
      let downloaded: DownloadedFile[] | undefined;
      if (opts.download && urls.length > 0) {
        downloaded = await downloadOutputs(urls, opts.download, {
          name: "voice-changed",
        });
      }
      const media = buildMediaDescriptors(urls, "audio");
      emit(
        ctx.out,
        { ...result, downloaded_files: downloaded, output_media: media },
        (o) => {
          for (const url of urls) process.stdout.write(`${url}\n`);
          for (const f of downloaded ?? []) note(o, fmt.dim(o, savedLine(f)));
        },
      );
    });

  generate
    .command("dub <media>")
    .description(
      "Dub a video/audio file into another language (ElevenLabs Dubbing)",
    )
    .option(
      "--to <iso>",
      "target language ISO 639-1 code, e.g. es or te (required)",
    )
    .option(
      "--from <iso>",
      "source language ISO 639-1 code (auto-detected if omitted)",
    )
    .option("--type <audio|video>", "source media type override")
    .option(
      "--duration <seconds>",
      "length of the source media in seconds (required, max 300)",
    )
    .option("--speakers <n>", "number of speakers (auto-detected if omitted)")
    .option("--project <id>", "link to a project's AI Studio session")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option("--download <path>", "download the dubbed file")
    .action(async function (this: Command, source: string) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      if (!opts.to) throw new Error("--to <iso> (target language) is required");
      if (!opts.duration) {
        throw new Error(
          "--duration <seconds> is required (length of the source media)",
        );
      }
      const mediaType = inferDubMediaType(source, opts.type);
      const [mediaUrl] = await resolveRefs(ctx, [source]);
      capture("cli_generate", { kind: "dub" });
      const result: any = await callPaidTool(
        ctx.client,
        "dub_media",
        compact({
          video_url: mediaType === "video" ? mediaUrl : undefined,
          audio_url: mediaType === "audio" ? mediaUrl : undefined,
          target_lang: opts.to,
          source_lang: opts.from,
          num_speakers: opts.speakers ? Number(opts.speakers) : undefined,
          duration_seconds: Number(opts.duration),
          project_id: opts.project,
          session_id: sessionArg(this, opts),
        }),
      );
      const urls = extractOutputUrls(result);
      let downloaded: DownloadedFile[] | undefined;
      if (opts.download && urls.length > 0) {
        downloaded = await downloadOutputs(urls, opts.download, {
          name: "dubbed",
        });
      }
      const media = buildMediaDescriptors(urls, mediaType);
      emit(
        ctx.out,
        { ...result, downloaded_files: downloaded, output_media: media },
        (o) => {
          for (const url of urls) process.stdout.write(`${url}\n`);
          for (const f of downloaded ?? []) note(o, fmt.dim(o, savedLine(f)));
        },
      );
    });

  const upscale = program
    .command("upscale")
    .description("Upscale / enhance images and videos (Topaz)");

  const numOpt = (v: unknown) =>
    v === undefined || v === null || v === "" ? undefined : Number(v);

  upscale
    .command("image <url|file>")
    .description(
      "Enhance or upscale an existing image with Topaz (waits by default)",
    )
    .option("--scale <factor>", '"1x" | "2x" | "4x" (default 2x)')
    .option(
      "--mode <mode>",
      "generative (default; Wonder 3.5, best for AI images) | precision (faithful, cheapest; real photos) | creative (Bloom, artistic)",
    )
    .option(
      "--model <name>",
      'Topaz model inside the mode, e.g. "High Fidelity V3", "Wonder 3.5", "Redefine", "Bloom 2" (see: videodraft models image --json)',
    )
    .option("--format <jpeg|png>", "output format (default jpeg)")
    .option("--no-face-enhance", "disable Topaz face recovery")
    .option("--face-strength <0-1>", "face recovery strength (default 0.8)")
    .option("--sharpen <0-1>", "extra sharpening (precision/generative)")
    .option("--denoise <0-1>", "noise reduction (precision/generative)")
    .option(
      "--fix-compression <0-1>",
      "compression-artifact repair (precision)",
    )
    .option(
      "--prompt <text>",
      "guide detail (generative Redefine / creative Bloom)",
    )
    .option("--creativity <n>", "generative 1-6 / creative 1-9")
    .option("--texture <1-5>", "texture amount (generative Redefine)")
    .option(
      "--width <px>",
      "source width hint (server must verify dimensions; max source 50MB)",
    )
    .option(
      "--height <px>",
      "source height hint (server must verify dimensions; max source 50MB)",
    )
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option("--download <path>", "download the result")
    .option(
      "--no-wait",
      "return a job ID immediately when the server queues the upscale",
    )
    .action(async function (this: Command, source: string) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const [url] = await resolveRefs(ctx, [source]);
      capture("cli_upscale", {
        kind: "image",
        mode: opts.mode ?? "generative",
      });
      const result: any = await callPaidTool(
        ctx.client,
        "upscale_image",
        compact({
          image_url: url,
          scale: opts.scale,
          mode: opts.mode,
          model: opts.model,
          output_format: opts.format,
          face_enhancement: opts.faceEnhance === false ? false : undefined,
          face_enhancement_strength: numOpt(opts.faceStrength),
          sharpen: numOpt(opts.sharpen),
          denoise: numOpt(opts.denoise),
          fix_compression: numOpt(opts.fixCompression),
          prompt: opts.prompt,
          creativity: numOpt(opts.creativity),
          texture: numOpt(opts.texture),
          image_width: numOpt(opts.width),
          image_height: numOpt(opts.height),
          session_id: sessionArg(this, opts),
        }),
      );
      if (result?.job_id || result?.jobId) {
        await handleAsyncJob(ctx, result, {
          wait: opts.wait !== false,
          download: opts.download,
          label: "Upscaling image",
        });
        return;
      }
      const urls = extractOutputUrls(result);
      let downloaded: DownloadedFile[] | undefined;
      if (opts.download && urls.length > 0) {
        downloaded = await downloadOutputs(urls, opts.download, {
          name: "upscaled",
        });
      }
      const media = buildMediaDescriptors(urls, "image");
      emit(
        ctx.out,
        { ...result, downloaded_files: downloaded, output_media: media },
        (o) => {
          for (const u of urls) process.stdout.write(`${u}\n`);
          for (const f of downloaded ?? []) note(o, fmt.dim(o, savedLine(f)));
        },
      );
    });

  upscale
    .command("video <url|file>")
    .description(
      "Enhance or upscale an existing video with Topaz (async; waits by default)",
    )
    .option(
      "--resolution <720p|1080p|4k>",
      "output preset by short edge (preferred over --scale)",
    )
    .option(
      "--scale <factor>",
      '"1x" | "2x" | "4x" (default 2x when no --resolution)',
    )
    .option(
      "--mode <mode>",
      "generative (default; Starlight Precise 2.6, best for AI clips) | precision (Proteus, 6x cheaper; real footage) | creative (Astra 2)",
    )
    .option(
      "--model <name>",
      'Topaz model inside the mode, e.g. "Proteus", "Gaia 2", "Starlight Precise 2.6", "Starlight Fast 2" (see: videodraft models video --category upscale --json)',
    )
    .option("--fps <n>", "deliver at this frame rate (24-120; 60 doubles cost)")
    .option("--prompt <text>", "creative (Astra 2) only")
    .option("--creativity <0-1>", "creative (Astra 2) only")
    .option("--realism <0-1>", "creative (Astra 2) only")
    .option("--sharp <0-1>", "creative (Astra 2) only")
    .option("--softness <1-5>", "generative (Starlight Precise 2.6) only")
    .option("--compression <0-1>", "precision only")
    .option("--noise <0-1>", "precision only")
    .option("--halo <0-1>", "precision only")
    .option("--grain <0-0.1>", "precision only")
    .option("--recover-detail <0-1>", "precision only")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option(
      "--duration <seconds>",
      "source duration hint (compatibility only; server must probe MP4/MOV up to 100MB)",
    )
    .option(
      "--width <px>",
      "source width hint (server measurement is required)",
    )
    .option(
      "--height <px>",
      "source height hint (server measurement is required)",
    )
    .option(
      "--source-fps <n>",
      "source frame rate hint (compatibility only; server measurement controls billing)",
    )
    .option("--download <path>", "download the result")
    .option("--no-wait", "submit and return the job id immediately")
    .action(async function (this: Command, source: string) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const [url] = await resolveRefs(ctx, [source]);
      capture("cli_upscale", {
        kind: "video",
        mode: opts.mode ?? "generative",
      });
      const submitted = await callPaidTool(
        ctx.client,
        "upscale_video",
        compact({
          video_url: url,
          scale: opts.scale,
          target_resolution: opts.resolution?.toLowerCase(),
          mode: opts.mode,
          model: opts.model,
          target_fps: numOpt(opts.fps),
          prompt: opts.prompt,
          creativity: numOpt(opts.creativity),
          realism: numOpt(opts.realism),
          sharp: numOpt(opts.sharp),
          softness: numOpt(opts.softness),
          compression: numOpt(opts.compression),
          noise: numOpt(opts.noise),
          halo: numOpt(opts.halo),
          grain: numOpt(opts.grain),
          recover_detail: numOpt(opts.recoverDetail),
          session_id: sessionArg(this, opts),
          duration_seconds: numOpt(opts.duration),
          video_width: numOpt(opts.width),
          video_height: numOpt(opts.height),
          source_fps: numOpt(opts.sourceFps),
        }),
      );
      await handleAsyncJob(ctx, submitted, {
        wait: opts.wait !== false,
        download: opts.download,
        label: "Upscaling video",
      });
    });

  program
    .command("interpolate <url|file>")
    .description(
      "Raise a video's frame rate or make slow motion with Topaz (async; waits by default)",
    )
    .option(
      "--model <Apollo|Chronos|Aion>",
      "interpolation model (default Apollo)",
    )
    .option("--fps <n>", "target frame rate 24-120 (default 60)")
    .option("--slowdown <1-8>", "slow-motion factor (default 1)")
    .option(
      "--session <id>",
      "pin an AI Studio session id (default: the current connection scope; env VIDEODRAFT_SESSION)",
      process.env.VIDEODRAFT_SESSION,
    )
    .option(
      "--duration <seconds>",
      "source duration hint (compatibility only; server must probe MP4/MOV up to 100MB)",
    )
    .option(
      "--width <px>",
      "source width hint (server measurement is required)",
    )
    .option(
      "--height <px>",
      "source height hint (server measurement is required)",
    )
    .option(
      "--source-fps <n>",
      "source frame rate hint (compatibility only; server measurement controls billing)",
    )
    .option("--download <path>", "download the result")
    .option("--no-wait", "submit and return the job id immediately")
    .action(async function (this: Command, source: string) {
      const ctx = buildContext(this);
      const opts = this.opts<any>();
      const [url] = await resolveRefs(ctx, [source]);
      capture("cli_interpolate", { model: opts.model ?? "Apollo" });
      const submitted = await callPaidTool(
        ctx.client,
        "interpolate_video",
        compact({
          video_url: url,
          model: opts.model,
          target_fps: numOpt(opts.fps),
          slowdown_factor: numOpt(opts.slowdown),
          session_id: sessionArg(this, opts),
          duration_seconds: numOpt(opts.duration),
          video_width: numOpt(opts.width),
          video_height: numOpt(opts.height),
          source_fps: numOpt(opts.sourceFps),
        }),
      );
      await handleAsyncJob(ctx, submitted, {
        wait: opts.wait !== false,
        download: opts.download,
        label: "Interpolating video",
      });
    });
}
