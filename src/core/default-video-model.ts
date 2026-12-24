import { CliError, EXIT } from "./errors.js";

/**
 * The model generate_video runs when --model is left out, so --estimate can
 * price it. The server makes the real choice (lib/mcp/default-video-model.ts
 * in the web app) and nothing here is sent. A test in that repo compares the
 * two over every length, input and setting, and fails when this falls behind.
 */

type Extra =
  /** A reference voice without a reference image or video. */
  | "voice alone"
  /** --ar beside a start frame. */
  | "frame ratio"
  | "seed"
  | "negative"
  /** --no-audio. Gemini runs too, and reports that its clip has sound. */
  | "silent"
  | "auto length"
  /** No prompt beside a start frame, or beside any media. */
  | "promptless frame"
  | "promptless";

interface VideoModel {
  id: string;
  /** The shortest and longest take, in whole seconds. */
  seconds: [min: number, max: number];
  /** The media it combines. Text alone always works. */
  media: string[];
  /** Most reference images, videos, voices, and all of them together. */
  refs: [images: number, videos: number, audio: number, total?: number];
  resolutions: string;
  qualities?: string;
  ratios: string;
  /** A ratio it also takes beside references. */
  refRatio?: string;
  extras: Extra[];
}

const GEMINI = "gemini-omni-1.2-flash";
const SEEDANCE_2 = "seedance-2";
const KLING_4 = "kling-4.0";
const VEO = "google-veo3.1";
const WAN_3 = "wan-3.0";
/** Every ratio Seedance makes, and several other models with it. */
export const SIX_RATIOS = "16:9 9:16 4:3 3:4 1:1 21:9";

/** Tier 1 in its written order, then the Tier 2 models with jobs of their own. */
const VIDEO_MODELS: VideoModel[] = [
  {
    id: GEMINI,
    seconds: [3, 15],
    media: ["start", "start+end", "refs", "start+refs", "start+end+refs"],
    refs: [10, 1, 0],
    resolutions: "360p 720p 1080p 4k",
    ratios: "16:9 9:16",
    extras: [
      "frame ratio",
      "seed",
      "negative",
      "silent",
      "auto length",
      "promptless",
    ],
  },
  {
    id: "seedance-2.6",
    seconds: [4, 30],
    media: ["start", "start+end", "refs"],
    refs: [30, 10, 10],
    resolutions: "720p 1080p 4k",
    ratios: SIX_RATIOS,
    extras: ["voice alone", "seed", "negative", "silent", "auto length"],
  },
  {
    id: "happy-wan",
    seconds: [2, 45],
    media: ["start", "start+end", "end", "refs"],
    refs: [50, 10, 10],
    resolutions: "480p 720p 1080p",
    ratios: `${SIX_RATIOS} auto adaptive`,
    extras: ["voice alone", "frame ratio", "silent", "auto length"],
  },
  {
    id: "seedance-2.6-flash",
    seconds: [4, 30],
    media: ["start", "start+end", "refs"],
    refs: [10, 5, 5],
    resolutions: "480p 720p 1080p",
    ratios: SIX_RATIOS,
    extras: ["voice alone", "seed", "negative", "silent", "auto length"],
  },
  {
    id: SEEDANCE_2,
    seconds: [4, 15],
    media: ["start", "start+end", "refs"],
    refs: [9, 3, 3],
    resolutions: "480p 720p 1080p 4k",
    qualities: "mini standard fast",
    ratios: SIX_RATIOS,
    extras: ["frame ratio", "seed", "negative", "silent", "auto length"],
  },
  {
    id: "kling-4.5-preview",
    seconds: [3, 45],
    media: ["start", "start+end", "refs"],
    refs: [9, 0, 0],
    resolutions: "480p 1080p",
    ratios: SIX_RATIOS,
    extras: ["promptless frame"],
  },
  {
    id: "kling-3.0",
    seconds: [3, 15],
    media: ["start", "start+end"],
    refs: [0, 0, 0],
    resolutions: "",
    qualities: "standard pro 4k",
    ratios: "16:9 9:16 1:1",
    extras: ["seed", "negative", "silent"],
  },
  {
    id: "kling-o3",
    seconds: [3, 15],
    media: [
      "start",
      "start+end",
      "refs",
      "start+refs",
      "end+refs",
      "start+end+refs",
    ],
    refs: [7, 0, 0],
    resolutions: "",
    qualities: "standard pro 4k",
    ratios: "16:9 9:16 1:1",
    extras: ["frame ratio", "seed", "negative", "silent"],
  },
  {
    id: "flux-3.1",
    seconds: [5, 20],
    media: ["start", "refs"],
    refs: [8, 8, 8, 8],
    resolutions: "720p 1080p 1440p 2k 2160p 4k",
    qualities: "quality fast",
    ratios: `${SIX_RATIOS} auto 2:1 9:21`,
    extras: ["voice alone", "frame ratio", "auto length"],
  },
  {
    id: "minimax-h3-max",
    seconds: [5, 15],
    media: ["start", "start+end", "refs"],
    refs: [9, 3, 3, 12],
    resolutions: "480p 768p",
    ratios: SIX_RATIOS,
    refRatio: "adaptive",
    extras: ["seed"],
  },
  {
    id: "seedance-2.5",
    seconds: [4, 30],
    media: ["start", "start+end", "refs"],
    refs: [30, 10, 10],
    resolutions: "480p 720p 1080p 4k",
    ratios: SIX_RATIOS,
    extras: ["seed", "negative", "silent", "auto length"],
  },
  {
    id: "pixverse-v7",
    seconds: [3, 60],
    media: ["start", "refs"],
    refs: [30, 5, 5],
    resolutions: "480p 720p 1080p 1440p 2k",
    ratios: `${SIX_RATIOS} auto adaptive 3:2 2:3`,
    extras: ["seed", "silent", "promptless frame"],
  },
  {
    id: KLING_4,
    seconds: [3, 30],
    media: ["start", "start+end", "refs", "start+refs"],
    refs: [10, 5, 0, 15],
    resolutions: "720p 1080p",
    ratios: "16:9 9:16 1:1 21:9",
    refRatio: "auto",
    extras: [],
  },
  {
    // Only a first choice, for its own fast and quality modes.
    id: VEO,
    seconds: [4, 8],
    media: ["start", "start+end", "refs"],
    refs: [3, 0, 0],
    resolutions: "720p 1080p 4k",
    qualities: "fast quality",
    ratios: "16:9 9:16",
    extras: ["frame ratio", "seed", "negative", "silent"],
  },
  {
    // Only a first choice, for an automatic length.
    id: WAN_3,
    seconds: [2, 30],
    media: ["start", "start+end", "refs"],
    refs: [10, 5, 5, 20],
    resolutions: "480p 720p 1080p",
    ratios: "16:9 9:16 4:3 3:4 1:1 adaptive",
    extras: [
      "voice alone",
      "frame ratio",
      "seed",
      "silent",
      "auto length",
      "promptless",
    ],
  },
];
/** Run only as a first choice, never as a stand-in for another model. */
const FIRST_CHOICE_ONLY = [VEO, WAN_3];

/** The `generate video` flags that decide the model. */
export interface DefaultVideoFlags {
  startImage?: string;
  endImage?: string;
  ref?: string[];
  refVideo?: string[];
  refAudio?: string[];
  resolution?: string;
  quality?: string;
  ar?: string;
  seed?: unknown;
  negative?: string;
  audio?: boolean;
  autoDuration?: boolean;
  keyframe?: string[];
}

const modelById = (id: string) =>
  VIDEO_MODELS.find((model) => model.id === id)!;
const includes = (list: string | undefined, value: string) =>
  (list ?? "").split(" ").includes(value);

/** The server reads these words as ratios too. */
export function ratioOf(value: string): string {
  const ratio = value.trim().toLowerCase();
  if (["landscape", "horizontal", "wide"].includes(ratio)) return "16:9";
  if (["portrait", "vertical"].includes(ratio)) return "9:16";
  return ratio === "square" ? "1:1" : ratio;
}

/** The tier to price, "" for a model's one tier, or null when it has none. */
function qualityOn(model: VideoModel, value: string | undefined) {
  const quality = value?.trim() ?? "";
  if (!quality || includes(model.qualities, quality)) return quality;
  // "standard" and "quality" ask for a model's one full tier.
  if (quality !== "standard" && quality !== "quality") return null;
  return includes(model.qualities, "standard") ? "standard" : "";
}

function accepts(
  model: VideoModel,
  flags: DefaultVideoFlags,
  duration: number | undefined,
  hasPrompt: boolean,
): boolean {
  const has = (extra: Extra) => model.extras.includes(extra);
  const { id } = model;
  const start = Boolean(flags.startImage);
  const end = Boolean(flags.endImage);
  const images = flags.ref?.length ?? 0;
  const videos = flags.refVideo?.length ?? 0;
  const audio = flags.refAudio?.length ?? 0;
  const references = images + videos + audio;
  const media = [start && "start", end && "end", references && "refs"]
    .filter(Boolean)
    .join("+");
  if (media && !model.media.includes(media)) return false;

  if (duration !== undefined) {
    const [min, max] = model.seconds;
    // Gemini's takes with an end frame are shorter, and Veo makes 4, 6 or 8 s.
    const longest = id === GEMINI && end ? 10 : max;
    if (!Number.isInteger(duration) || duration < min || duration > longest)
      return false;
    if (id === VEO && (duration % 2 || (references && duration !== 8)))
      return false;
  }

  let [maxImages, maxVideos, maxAudio, total = Infinity] = model.refs;
  // One reference video is a source for Gemini to edit, which leaves room for
  // two images. Gemini and Kling 4.0 count the frames as images.
  if (id === GEMINI && videos) maxImages = 2;
  if (id === GEMINI || id === KLING_4) maxImages -= Number(start) + Number(end);
  if (images > maxImages || videos > maxVideos || audio > maxAudio)
    return false;
  if (references > total) return false;
  if (audio && !images && !videos && !has("voice alone")) return false;

  if (
    flags.resolution?.trim() &&
    !includes(model.resolutions, flags.resolution.trim().toLowerCase())
  )
    return false;
  if (qualityOn(model, flags.quality) === null) return false;
  if (flags.ar) {
    const ratio = ratioOf(flags.ar);
    if (
      !includes(model.ratios, ratio) &&
      !(references && ratio === model.refRatio)
    )
      return false;
    if (start && !references && !has("frame ratio")) return false;
  }
  if (flags.seed !== undefined && !has("seed")) return false;
  if (flags.negative && !has("negative")) return false;
  if (flags.audio === false && !has("silent")) return false;
  // Gemini edits a lone reference video, and an edit keeps its source's length.
  if (flags.autoDuration && (!has("auto length") || (id === GEMINI && videos)))
    return false;
  // A quote needs no prompt, so only media can stand in for a missing one.
  return (
    hasPrompt ||
    !media ||
    has("promptless") ||
    (start && has("promptless frame"))
  );
}

/**
 * The model and quality of a request that names no model. A flag only one
 * model has (a source video, elements, shots and so on) is handled before this.
 */
export function defaultVideoModel(
  flags: DefaultVideoFlags,
  duration: number | undefined,
  hasPrompt = true,
): { model: string; quality?: string } {
  if (flags.keyframe?.length) return { model: "flux-3-max" };
  const quality = flags.quality?.trim() ?? "";
  const resolution = flags.resolution?.trim().toLowerCase();
  const wantsVeo =
    quality === "fast" ||
    quality === "quality" ||
    (Boolean(resolution) &&
      !includes(modelById(GEMINI).resolutions, resolution!));
  const wantsSeedance2 =
    Boolean(flags.refAudio?.length) ||
    quality === "mini" ||
    quality === "standard" ||
    (Boolean(flags.startImage && flags.endImage) &&
      duration !== undefined &&
      duration > 10 &&
      duration <= 15) ||
    (wantsVeo && Boolean(flags.refVideo?.length));
  const first = modelById(
    flags.autoDuration
      ? WAN_3
      : wantsSeedance2
        ? SEEDANCE_2
        : wantsVeo
          ? VEO
          : GEMINI,
  );
  // As the first choice, Seedance 2.0 runs a tier it lacks as its standard.
  const firstFlags =
    first.id === SEEDANCE_2 && qualityOn(first, quality) === null
      ? { ...flags, quality: undefined }
      : flags;
  if (accepts(first, firstFlags, duration, hasPrompt))
    return {
      model: first.id,
      quality: qualityOn(first, firstFlags.quality) || undefined,
    };
  const next = VIDEO_MODELS.find(
    (model) =>
      model !== first &&
      !FIRST_CHOICE_ONLY.includes(model.id) &&
      accepts(model, flags, duration, hasPrompt),
  );
  if (next)
    return {
      model: next.id,
      quality: qualityOn(next, flags.quality) || undefined,
    };
  throw new CliError(
    duration !== undefined && duration > 60
      ? `No video model makes one ${duration}-second take. pixverse-v7 stops at 60 seconds and happy-wan at 45. Ask for a shorter clip, or make several and join them.`
      : "No video model takes all of these flags together. Change one, or name a model with --model to see what it takes.",
    EXIT.USAGE,
  );
}

/**
 * Whether --auto-duration without --model runs on another model than Wan 3.0,
 * its first choice. False when no model takes the flags, so that Wan's own
 * checks name the problem.
 */
export function autoLengthLeavesWan3(
  flags: DefaultVideoFlags,
  hasPrompt: boolean,
): boolean {
  try {
    return defaultVideoModel(flags, undefined, hasPrompt).model !== WAN_3;
  } catch {
    return false;
  }
}
