/**
 * Google Lyria models, and what `generate music` says when a Lyria can't take
 * the options it got. The order and wording are the server's
 * (normalizeLyriaMusicRequest in app/config/lyria-music.ts), and
 * tests/cli-lyria-music.test.ts in the web app compares the two.
 */

export const LYRIA_4_MODEL = "lyria-4";
/** What a request with no model runs for reference images and on a personal
 *  Fal key, since Lyria 4 takes no images and Fal does not serve it. */
export const LYRIA_FALLBACK_MODEL = "lyria-3.5";
/** Every Lyria a request may name, newest first, with its display name. */
export const LYRIA_MUSIC_MODELS: Record<string, string> = {
  [LYRIA_4_MODEL]: "Lyria 4",
  [LYRIA_FALLBACK_MODEL]: "Lyria 3.5",
  "lyria-3-clip-preview": "Lyria 3 Clip",
  "lyria-3-pro-preview": "Lyria 3 Pro",
};

export interface LyriaMusicOptions {
  /** The Lyria the person named, or undefined when they left it out. */
  model?: string;
  /** Edits a finished song (--edit). */
  edit: boolean;
  /** Follows a clip (--ref-audio). */
  clip: boolean;
  wav: boolean;
  /** Has reference images (--ref). */
  images: boolean;
}

/** "a", "a and b" or "a, b and c". */
function inWords(parts: Array<string | false>): string {
  const words = parts.filter(Boolean);
  const last = words.pop() || "";
  return words.length > 0 ? `${words.join(", ")} and ${last}` : last;
}

/**
 * Why no Lyria takes these options together, or undefined when one does. Only
 * Lyria 4 edits songs, follows clips and returns WAV, and only older ones take
 * images, so each way out names every change it needs. Naming just the other
 * model would send people in circles.
 */
export function lyriaMusicRefusal({
  model,
  edit,
  clip,
  wav,
  images,
}: LyriaMusicOptions): string | undefined {
  if (edit && clip)
    return "An edit changes the song itself, so it can't also take a reference clip. Leave out the clip.";
  const needs = inWords([
    edit && "song edits",
    clip && "reference clips",
    wav && "WAV",
  ]);
  if (images && (needs || model === LYRIA_4_MODEL)) {
    const olderLyria =
      !edit &&
      inWords([
        model === LYRIA_4_MODEL && "use Lyria 3.5",
        clip && "leave out the clip",
        wav && "choose MP3",
      ]);
    const lyria4 = inWords([
      "leave out the images",
      model !== undefined && model !== LYRIA_4_MODEL && "use Lyria 4",
    ]);
    const advice = [olderLyria, lyria4].filter(Boolean).join(", or ");
    return `${needs ? `Only Lyria 4 supports ${needs}, and it` : "Lyria 4"} doesn't take reference images. ${advice.charAt(0).toUpperCase()}${advice.slice(1)}.`;
  }
  if (model === undefined || model === LYRIA_4_MODEL) return undefined;
  const name = LYRIA_MUSIC_MODELS[model];
  if (clip) return `${name} doesn't take a reference clip. Use Lyria 4.`;
  if (edit)
    return `${name} can't edit songs. Use Lyria 4, which edits the songs it made.`;
  if (wav) return `${name} returns MP3 only. Use Lyria 4 for WAV.`;
  return undefined;
}
