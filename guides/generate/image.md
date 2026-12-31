# Images

## Pick an image model

T1 is Tier 1, T2 is Tier 2 (only by name, or when no Tier 1 model can do it).

| Need | Choose | Why |
| --- | --- | --- |
| T1: Most generation, editing, text, character consistency, or reference work | `nano-banana-3` | Best general default; 1K-8K, 14 references, thinking levels |
| T1: Transparent cutouts, very wide or tall banners (4:1, 1:4, 8:1, 1:8), or 8K stills | `nano-banana-3` | `--background transparent`; `--resolution 8K` for large prints |
| T1: The user names the previous default | `nano-banana-2.1` | 1K/2K/4K, 14 references, thinking levels |
| T1: Temperature control is wanted | `nano-banana-2` | 1K/2K/4K and up to 14 reference images; temperature 0-2 |
| T1: Highest-quality complex generation or reasoning | `nano-banana-pro` | Premium Nano Banana quality and reasoning |
| T1: Fast, inexpensive drafts and iteration | `nano-banana-2-lite` | Fastest/cheapest Nano Banana option; 1K only, up to 14 references |
| T1: Posters, title cards, signs, logos, or any image with important readable text | `gpt-image-2.6-flare` | Fast OpenAI everyday generation/editing; 16 refs, 1K/2K/4K, PNG |
| T1: Complex multi-image composition, precise editing, or a strong alternate interpretation | `gpt-image-2.6-sunburst` | More precision, fine detail, edit consistency; slower; 16 refs |
| T1: Animated GIF (sticker, emoji, icon, logo sting, short looping reaction) | `gpt-image-2.6-flare` | `--gif`: 2-16 frames, looping GIF, frame size follows `--ar` |
| T1 (never the default): Low-cost new images, or edits with up to 10 references | `muse-image-2` | 1K/1.5K/2K at one price; JPEG, PNG or WebP; 1-10 images; no seed |
| T1: Vector / SVG output (logos, icons, illustrations that must scale) | `recraft-v4` | Recraft V4.1 text-to-vector; SVG only, no reference images |
| T2: xAI at 2K or with a quality tier, up to 3 edit references | `grok-imagine-2.0` | 1K/2K, low/medium quality, small charge per reference image |

Every model's sizes, ratios and limits, live: `videodraft models image --json`.

## nano-banana-3 (default), nano-banana-2.1, nano-banana-2, nano-banana-pro, nano-banana-2-lite

- `nano-banana-3`: general default, editing, text, consistency, and references. Up to 14 `--ref` images plus one `--video-ref`. `--resolution 1K|2K|4K|8K` is priced by resolution (the same as 2.1 up to 4K; quote with `--estimate`). For 8K the CLI waits up to 20 minutes. 8K is for standalone images: `shots` and storyboard shots stop at 4K and take no `--background`. It takes the 2.1 ratios plus `4:1`, `1:4`, `8:1` and `1:8`, and `--background transparent` (a PNG cutout with alpha) or `opaque`. Add `--thinking-level medium` or `high` for complex layouts, infographics or dense text.
- `nano-banana-2.1`: the previous default, still Tier 1 at the same 1K-4K prices; use it when the user names it.
- `nano-banana-2`: an earlier default; use it when temperature control is wanted.
- `nano-banana-pro`: maximum quality. `nano-banana-2-lite`: fast, inexpensive drafts.
- `nano-banana-3` and `nano-banana-2.1` take `--thinking-level minimal|medium|high` (default minimal, no extra charge) and `--google-search-grounding true|false` (free), but no temperature or seed. `nano-banana-3` also takes `--background auto|opaque|transparent`. `nano-banana-pro` and `nano-banana-2` take `--temperature 0..2` and `--google-search-grounding true|false`.
- `generate image --video-ref` is the one video reference that `nano-banana-3`, `nano-banana-2.1` and `nano-banana-2` take.
- On a personal Pika key `nano-banana-3` refuses `--video-ref` and web search. A personal Fal key runs every option, with videos of at most 15 MB. Nano Banana 2 Lite is 1K only.

A cutout to put over other footage (a PNG with alpha):

```bash
videodraft generate image "matte black espresso grinder, product shot" \
  --model nano-banana-3 --background transparent --download ./media/grinder.png
```

## gpt-image-2.6-flare and gpt-image-2.6-sunburst (GPT Image 2.6)

GPT Image 2.6 replaces 2.5 and has two IDs: `gpt-image-2.6-flare` (fast everyday generation and editing, readable text and posters, precise composition) takes the Flare recommendation; `gpt-image-2.6-sunburst` is the alternative when extra precision, fine detail or edit consistency matters, with longer latency. Always pass a 2.6 ID; an older 2.5 ID runs on the matching 2.6 model. Other model recommendations are unchanged. Explicit `gpt-image-2` selections continue to use the previous model.

Use the same basic image controls as GPT Image 2: `--ref` (up to 16), `--ar` (10 ratios), `--resolution 1K|2K|4K`, `--quality`, and `--num 1..4`. Output is PNG, with no seed. GPT Image 2.6 quality supports auto/low/medium/high/xhigh/max. Auto is priced at Max in customer-credit estimates, so pass `--quality high` for a cheaper render; on 2.6, low and medium are only modestly cheaper than high. The default platform path uses OpenAI; a selected personal connection stays exclusive. A Pika personal connection requires an explicit quality from low/medium/high/xhigh/max because its upstream API has no auto value. Atlas Cloud keys also run 2.6. Other unsupported connection settings return an error instead of switching payer or changing the request. 2.6's own complexity, markup and SVG options are not offered.

```bash
videodraft generate image 'A blue glass bird' --model gpt-image-2.6-flare --ar 1:1 --resolution 2K --quality high --estimate
videodraft generate image 'A blue glass bird' --model gpt-image-2.6-flare --ar 1:1 --resolution 2K --quality high --num 2
videodraft generate image 'A blue glass bird flapping its wings, seamless loop' --model gpt-image-2.6-flare --gif --frames 8 --frame-ms 120 --ar 1:1 --quality high --estimate
```

## GIF: moving images with gpt-image-2.6-flare --gif

GPT Image 2.6 also returns looping animated GIFs: add `--gif`, with `--frames 2-16` (default 8) and `--frame-ms 20-2000` (default 120; 8 frames at 120 ms is about a 1 s loop). Describe the motion and a seamless loop in the prompt, and pass `--ref` to animate a given subject. Each frame's size follows `--ar` (1:1 frames are 720x720, 16:9 frames 944x528); `--resolution` does not apply. OpenAI draws the frames on one grid and bills it like one still at the grid's size, so 2-8 frames cost the same and 9 costs about twice as much; quote with `--estimate`. GIFs suit stickers, emoji, icons, logo stings and short reactions; use a video model for long or smooth motion. GIFs are standalone AI Studio outputs, not storyboard shots or batches, and a personal Pika connection cannot make them (OpenAI, Fal and Atlas Cloud can).

## muse-image-2 (Muse Image 2)

Muse Image 2 (`muse-image-2`, Tier 1, never the default) is Meta's low-cost image model, on Fal or your Fal key. It makes new images, or edits with up to 10 `--ref` images. Cite them as @Image1, @Image2 in the order given and say what each one is for ("the jacket from @Image2"). Name each image once: every @Image mention counts toward the ten images, and a tag without its image is refused. `--resolution 1K|1.5K|2K` (default 1.5K) with any `--ar` from 4:1 to 1:4, or `--ar auto`, which reads the shape from the prompt and, in an edit, usually keeps the input's shape. Without `--ar`, a new image is 16:9 and an edit is `auto`. `--image-width` and `--image-height` set an exact size of 262,144-4,608,000 total pixels, 1:4 to 4:1. The resolution has no effect with `auto` or an exact size. `--num 1..10`, `--format jpeg|png|webp` (default jpeg). Every size costs the same and references are free. No seed, negative prompt, quality, transparency, masks or web search, so put the facts in the prompt and exact on-image words in quotes. For a precise edit, pass the input's own width and height and ask to keep the framing.

```bash
videodraft generate image 'A hand-painted bakery sign that reads "OPEN LATE", warm evening light' --model muse-image-2 --ar 4:5 --resolution 2K --num 4 --estimate
videodraft generate image 'Dress the woman from @Image1 in the jacket from @Image2, keep her pose' --model muse-image-2 --ref woman.png --ref jacket.png --format png
```

## ideogram-v4.6 (Ideogram 4.6)

Ideogram 4.6 (`ideogram-v4.6`, Tier 2) supports 1 to 8 images, a seed, and very_low, low, medium (default) or high quality. Very low supports up to 2K. Other qualities support 4K. Text generation supports `--prompt-expansion true|false`. Add `--source-image` followed by up to four `--ref` images for editing. A source-sized mask (`--mask`, black edits and white preserves) allows three additional references. High precision and masked edits require Auto size. Generation and unmasked regular edits accept `--image-width` and `--image-height` in multiples of 32 from 256 to 4096, within 6:1. Legacy v4.5 generation sizes and its longer, up-to-4MP regular edit sizes still deliver the requested dimensions. Generation and regular editing accept `--background transparent|opaque`. With `--edit-precision high`, use `--context-window auto` with a mask or set `--context-window-box xmin,ymin,xmax,ymax` in source pixels. Pricing depends on quality, operation and output area. An Auto edit quote can include a range until source dimensions are known. Saved v4.0 and v4.5 model IDs select v4.6 for new submissions.

```bash
videodraft generate image 'A poster with the exact title "SUMMER"' --model ideogram-v4.6 --quality high --resolution 2K --num 2 --estimate
videodraft generate image 'Replace the sign text with "OPEN"' --model ideogram-v4.6 --source-image source.png --ref lettering.png --mask mask.png --edit-precision high --ar auto --quality medium
videodraft costs ideogram-v4.6 --type image --quality very_low --ref-images 1 --num 2
```

## flux-3-image (FLUX 3)

FLUX 3 image (`flux-3-image`, separate from `flux-3-max` video) is Tier 2: Black Forest Labs' newest image model, on Fal or your Fal key. It generates and edits with up to 10 `--ref` images (call them "image 1", "image 2" in the prompt), `--num 1..4`, `--resolution 1K|2K|4K` (default 1K), `--prompt-expansion true|false` (default true) and `--ar` with 14 ratios (21:9 to 1:2, including 7:5 and 5:7) plus `auto`. Each image is priced by its resolution alone; `auto` lets the model pick the ratio, or follows the first reference. Without `--ar`, a new image is 16:9 and an edit is `auto`. No seed. Output is JPEG.

```bash
videodraft generate image 'Studio photo of a ceramic mug on a walnut desk, soft light from the left' --model flux-3-image --ar 4:5 --resolution 2K --estimate
videodraft generate image 'Place the mug from image 1 on the desk in image 2, keep the lighting of image 2' --model flux-3-image --ref mug.png --ref desk.png --num 2
```

## seedream-v5.5 (Seedream)

- Prefer `seedream-v5.5` for Seedream text-to-image and edits. It accepts up to 10 image references, up to 6 outputs, `--resolution 1K`, `1.5K`, or `2K`, and `--background transparent` for a transparent PNG. `--format png` is the default; `--format jpeg` is available for opaque or automatic backgrounds. `--seed` requires a selected Pika personal key; Fal and Atlas do not expose it. `--image-width` and `--image-height` set an exact size with VideoDraft credits or a Fal key: 921,600-4,624,220 total pixels and 1:16 to 16:1 aspect ratio. These override the resolution and ratio, and can also be passed to `costs`; Pika and Atlas personal keys cannot use them. `--watermark` adds Fal's visible watermark and also requires VideoDraft credits or a Fal key. References add to each output's cost; the final cost rounds up to whole credits. `seedream-v5-pro` remains available.

## Other image models

- Qwen uses one `--ref` plus `--horizontal-angle 0..360`, `--vertical-angle -30..90`, and `--zoom 0..10`; its text prompt is optional.
- Recraft (`recraft-v4`) generates SVG and accepts `--quality Normal|Pro`, repeatable `--recraft-color '#RRGGBB'`, and `--recraft-background '#RRGGBB'`.
- Original Nano Banana and VideoDraft Image use fixed 1K output.
- `--rendering-speed` remains accepted for explicit legacy image requests and their cost estimates. Current Ideogram models use `--quality`. Always trust `videodraft models image --json` over this list; new models and tiers appear there the moment the platform ships them, with no CLI update.

## Several versions, then a winner

```bash
videodraft generate image "logo concept: minimalist fox, geometric" --num 4 --download "./concepts/{job_id}_{index}.{ext}" --json
# Show all 4 to the user; regenerate the chosen one at higher res:
videodraft generate image "<same prompt>" --model nano-banana-pro --resolution 4K
```

You don't need a seed for variety: `--num` already varies.

## Remove an image's background

`videodraft remove-background image <url|file>` cuts the subject out of an existing picture. All rules: `videodraft skills show generate edit background`. For a new picture that is already cut out, use `nano-banana-3 --background transparent`.

## Upscale or clean up an image

- **Images**: Topaz via `videodraft upscale image <url-or-file> --scale 1x|2x|4x [--mode precision|generative|creative] [--model <name>]`. Modes: `generative` (default; Wonder 3.5, Topaz's recommended model for AI-generated images; `Redefine` takes `--prompt`, `--creativity 1-6`, `--texture 1-5`), `precision` (faithful and cheapest; Standard V2, High Fidelity V3, Low Resolution V2, CGI, Text Refine; use for clean real photos), `creative` (Bloom 2; artistic, `--prompt`, `--creativity 1-9`). Extra knobs: `--no-face-enhance`, `--face-strength`, `--sharpen`, `--denoise`, `--fix-compression`, `--format png`. Use 1x for light enhancement without enlargement, 2x as the general default, and 4x only when the source quality and target size justify it. The server must verify dimensions from a readable image of at most 50 MB; `--width` and `--height` are compatibility hints and cannot bypass a failed probe. The result may be immediate or queued; the CLI waits by default. Use `--no-wait` for an async job ID, and poll it with `status` or `wait`. Cost: per started block of output megapixels; precision is cheapest, then generative, then creative.
- Over MCP, poll `check_generation_status` when `upscale_image` returns a `job_id`.
- Use 1x for cleanup, 2x by default, 4x when the source and the target size justify it.
- Upscaling keeps the picture and improves detail. It can't fix a wrong subject, misspelled text or bad framing: edit or make those again.

```bash
# Light image cleanup, no enlargement
videodraft upscale image ./poster.png --scale 1x --download ./media/poster-enhanced.png

# General image and video enlargement
videodraft upscale image ./frame.png --scale 2x --download ./media/frame-2x.png
videodraft upscale video ./clip.mp4 --resolution 1080p --download ./media/clip-1080p.mp4

# Rebuild detail in a tiny/blurry source (generative), or reimagine it (creative)
videodraft upscale image ./tiny.jpg --scale 4x --mode generative --model "Wonder 3.5" --download ./media/tiny-4x.png
videodraft upscale video ./ai-clip.mp4 --resolution 4k --mode generative --download ./media/ai-clip-4k.mp4

# Smoother motion or slow motion (resolution unchanged)
videodraft interpolate ./clip.mp4 --fps 60 --download ./media/clip-60fps.mp4
videodraft interpolate ./clip.mp4 --model Chronos --slowdown 4 --download ./media/clip-slowmo.mp4
```

## Describe an image

`videodraft describe <url|file>` says what is in a picture. It spends no credits.

## Shot images of a web project

`videodraft shots` forwards resolution and quality for both normal and grid generation. Estimates use the project's model and aspect when omitted; grid canvas costs may differ from ordinary shot costs. Use `videodraft costs --model <id> --ar <ratio> --resolution <tier> --quality <tier>` for a specific per-image quote.
