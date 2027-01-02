/**
 * The one list of what VideoDraft's CLI and MCP tools do.
 *
 * It feeds the CLI help order, `videodraft find`, `videodraft tools groups|group|show`,
 * `videodraft capabilities`, the command lists in `guides/` and the docs, and on the
 * server the tool list, labels and search of `/api/mcp/connect`. So they can't differ.
 *
 * Every MCP tool and every CLI command has exactly one home here. Tests check both.
 *
 * Plain data and pure functions with NO runtime imports: the web app reads this file too
 * (lib/mcp/connect.ts), and its bundler can't resolve the CLI's `.js` import endings.
 */

export type GroupId =
  | "generate"
  | "gpu"
  | "agents"
  | "drive"
  | "library"
  | "models"
  | "account"
  | "web";

export interface ToolSection {
  id: string;
  title: string;
  summary: string;
}

export interface ToolGroup {
  id: GroupId;
  title: string;
  /** Other words `tools group <word>` accepts. */
  aliases: string[];
  summary: string;
  sections: ToolSection[];
  /** The skill that covers it: `videodraft skills show <skill>`. */
  skill: string;
}

/** What a tool does to the outside, read from its code and not from its name. */
export interface Effects {
  /** Changes nothing anywhere. */
  readOnly: boolean;
  /** Can remove or replace something, or end work that is running. */
  destructive: boolean;
  /** Doing it twice with the same input is the same as doing it once, also for the credits. */
  idempotent: boolean;
  /** Reaches beyond VideoDraft: a model provider, a website, a public file, the internet. */
  openWorld: boolean;
  /** Can spend VideoDraft credits. */
  spends: boolean;
}

/** What one input is for. The same picture can be a source, a style or a person. */
export interface InputRole {
  role: string;
  /** MCP argument names. */
  args: string[];
  /** CLI option or positional. */
  cli?: string;
  note: string;
}

export interface CatalogEntry {
  /** MCP tool. Missing for commands that exist only in the CLI. */
  tool?: string;
  group: GroupId;
  section: string;
  title: string;
  /** One or two plain sentences: what it is for, and what to watch out for. */
  summary: string;
  /** CLI commands, without `videodraft`. The first one is the main one. */
  commands: string[];
  examples: string[];
  /** Words people use for it that the title and summary don't have. */
  words: string;
  inputs?: InputRole[];
  /** How to see the price first, or a sentence that begins with "Costs" on when it costs. */
  price?: string;
  /** Its commands that never cost anything, when the tool can. */
  free?: string[];
  /** One short sentence to know before running its command. */
  note?: string;
  effects: Effects;
}

/** One thing people ask for. Several can lead to the same tool with other inputs. */
export interface CatalogTask {
  title: string;
  group: GroupId;
  section: string;
  tool?: string;
  /** A full command, ready to adapt. */
  command: string;
  /** The same through MCP: tool plus the arguments that matter. */
  mcp?: string;
  words: string;
  /** The command works with this model only, so another one never takes its place. */
  fixedModel?: true;
  /** Its tool can spend credits, this use of it doesn't. */
  free?: true;
  /** One short sentence to know before running it. */
  note?: string;
}

export const TOOL_GROUPS: ToolGroup[] = [
  {
    id: "generate",
    title: "Generate",
    aliases: ["create", "media", "assets"],
    summary: "Make or edit images, video, audio, avatars and 3D with AI.",
    skill: "generate",
    sections: [
      {
        id: "image",
        title: "Image",
        summary: "New images, edits, cutouts, upscales, descriptions.",
      },
      {
        id: "video",
        title: "Video",
        summary:
          "From text, an image or references; edit, extend, motion, upscale, slow motion, cutout.",
      },
      {
        id: "audio",
        title: "Audio",
        summary:
          "Speech, dialogue, music, sound effects, voice change, dubbing.",
      },
      {
        id: "avatar",
        title: "Avatar",
        summary: "Presenters talking to camera, and lip-sync.",
      },
      { id: "3d", title: "3D", summary: "Meshes and rigs." },
      {
        id: "voices",
        title: "Voices",
        summary: "Find, make and delete voices.",
      },
      {
        id: "plan",
        title: "Plan",
        summary: "Write a script, list its assets, plan a storyboard.",
      },
      {
        id: "files",
        title: "Files in and out",
        summary: "Upload a reference, download a result.",
      },
      { id: "jobs", title: "Jobs", summary: "Follow a running generation." },
    ],
  },
  {
    id: "gpu",
    title: "Cloud GPUs",
    aliases: ["gpus", "cloud-gpus", "cloud-gpu", "render", "cloud"],
    summary: "Render your own Blender scenes, or work on a GPU machine.",
    skill: "cloud-gpus",
    sections: [
      {
        id: "render",
        title: "Render jobs",
        summary: "One Blender file and a frame range in, one clip out.",
      },
      {
        id: "session",
        title: "Sessions",
        summary: "A GPU machine you keep while you work.",
      },
      {
        id: "machines",
        title: "Machines and prices",
        summary: "What is on, what it costs, turn it all off.",
      },
    ],
  },
  {
    id: "agents",
    title: "Agents",
    aliases: ["agent"],
    summary:
      "Give work to coding agents, here or in the cloud, and read results.",
    skill: "agents",
    sections: [
      {
        id: "tasks",
        title: "Tasks",
        summary: "Start, message, wait for, read and stop agent work.",
      },
      {
        id: "computers",
        title: "Computers",
        summary: "Where agents can work, and what is working there.",
      },
      {
        id: "terminal",
        title: "Your terminal",
        summary:
          "Lets a terminal give work, with the VideoDraft Mac app or without it.",
      },
    ],
  },
  {
    id: "drive",
    title: "Drive",
    aliases: ["files", "storage"],
    summary: "Your private folders: push, pull, find, move, trash.",
    skill: "drive",
    sections: [
      {
        id: "files",
        title: "Files and folders",
        summary:
          "Move files in, out and around. Nothing is overwritten silently.",
      },
    ],
  },
  {
    id: "library",
    title: "Library",
    aliases: ["history"],
    summary: "Earlier work to reuse, characters, products, free stock.",
    skill: "library",
    sections: [
      {
        id: "history",
        title: "History",
        summary: "Earlier generations with their full recipe.",
      },
      {
        id: "sessions",
        title: "AI Studio sessions",
        summary: "Folders that keep one piece of work together.",
      },
      {
        id: "references",
        title: "References",
        summary: "Saved characters, products and styles.",
      },
      {
        id: "assets",
        title: "Saved assets",
        summary: "Finished avatar videos and 3D files.",
      },
      {
        id: "stock",
        title: "Stock",
        summary: "Free footage and photos. No credits.",
      },
    ],
  },
  {
    id: "models",
    title: "Models",
    aliases: ["model", "prices", "costs"],
    summary: "What each model can do, its settings and its price.",
    skill: "models",
    sections: [
      {
        id: "catalog",
        title: "Catalog and prices",
        summary: "Live limits and credit costs. Free to read.",
      },
    ],
  },
  {
    id: "account",
    title: "Account",
    aliases: ["auth", "setup"],
    summary: "Sign in, teams, credits, settings and help.",
    skill: "start",
    sections: [
      {
        id: "identity",
        title: "Sign-in, teams and credits",
        summary: "Who is signed in, which team, how many credits.",
      },
      {
        id: "help",
        title: "Find, skills and settings",
        summary: "Find a command, read a skill, set the CLI up.",
      },
    ],
  },
  {
    id: "web",
    title: "Web projects",
    aliases: ["web-projects", "projects", "project"],
    summary: "Projects in the web editor: storyboard, timeline, export.",
    skill: "web-projects",
    sections: [
      {
        id: "project",
        title: "Projects",
        summary: "Open, read, change, delete.",
      },
      {
        id: "versions",
        title: "Versions",
        summary: "Checkpoints to go back to.",
      },
      {
        id: "storyboard",
        title: "Storyboard",
        summary: "Script, scenes and shot images inside a project.",
      },
      {
        id: "assets",
        title: "Visual assets",
        summary: "Recurring characters, products and places of a project.",
      },
      {
        id: "style",
        title: "Styles",
        summary: "The look of a project or scene.",
      },
      {
        id: "timeline",
        title: "Timeline",
        summary: "Clips, order and timing.",
      },
      {
        id: "production",
        title: "Production and export",
        summary: "Build the timeline and export the MP4.",
      },
    ],
  },
];

/**
 * r reads only · w changes something · d can remove, replace or stop something ·
 * i the same twice as once · o reaches beyond VideoDraft · $ can spend credits.
 *
 * Never i with $: a second call is a second paid job, also when the tool has an optional
 * retry key. Hosts may repeat a call marked i by themselves.
 */
function fx(code: string): Effects {
  const has = (letter: string) => code.indexOf(letter) !== -1;
  return {
    readOnly: has("r"),
    destructive: has("d"),
    idempotent: has("r") || has("i"),
    openWorld: has("o"),
    spends: has("$"),
  };
}

const ESTIMATE = "Add --estimate to the same command. Free.";
const COSTS = (what: string) => `videodraft costs ${what} (free)`;
const GPU_PRICE = "videodraft render prices (free)";
const AGENT_PRICE =
  "Costs credits in the cloud and with VD Code. On a Mac with the user's own plan it costs none.";
/** No command only uploads for these tools: it goes on with the paid job. */
const ALSO_STARTS = (what: string) =>
  `It uploads and then starts a paid ${what}. To only store the file: videodraft drive push <file>`;

const REF_IMAGE: InputRole = {
  role: "reference images",
  args: ["reference_images"],
  cli: "--ref",
  note: "A person, product, place or style to keep. Say in the prompt what each one is for.",
};
const START_FRAME: InputRole = {
  role: "first frame",
  args: ["start_image_url"],
  cli: "--start-image",
  note: "The clip begins with exactly this picture.",
};
const END_FRAME: InputRole = {
  role: "last frame",
  args: ["end_image_url"],
  cli: "--end-image",
  note: "The clip ends with this picture. Not every model takes it.",
};

type Row = Omit<CatalogEntry, "effects"> & { does: string };

const ROWS: Row[] = [
  // ------------------------------------------------------------- Generate
  {
    tool: "generate_image",
    group: "generate",
    section: "image",
    title: "Make or edit an image",
    summary:
      "Makes an image from text, or edits the one you give it. Keeps a person, product or style from reference images.",
    commands: ["generate image"],
    examples: [
      'videodraft generate image "a red fox in snow, cinematic" --ar 16:9 --download ./media/',
      'videodraft generate image "same fox, now at night" --ref ./fox.png --download ./media/',
      'videodraft generate image "matte black grinder, product shot" --model nano-banana-3 --background transparent',
    ],
    words:
      "picture photo illustration logo poster thumbnail icon sticker gif animated svg vector text art drawing portrait create draw variation inpaint retouch change",
    inputs: [
      {
        role: "source to change",
        args: ["source_image", "reference_images"],
        cli: "--source-image (Ideogram) or --ref",
        note: "The image to edit. Most models take it as the first reference image.",
      },
      {
        role: "mask",
        args: ["mask_url"],
        cli: "--mask",
        note: "Black is edited, white stays. Ideogram only.",
      },
      REF_IMAGE,
      {
        role: "reference video",
        args: ["video_url"],
        cli: "--video-ref",
        note: "One clip to take a look or subject from. Nano Banana 3, 2.1 and 2 only.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "remove_image_background",
    group: "generate",
    section: "image",
    title: "Remove an image's background",
    summary:
      "Returns a transparent PNG cutout. The subject stays as it is. No prompt.",
    commands: ["remove-background image"],
    examples: [
      "videodraft remove-background image ./product.jpg --download ./media/",
    ],
    words:
      "transparent cutout alpha png isolate matte delete backdrop product person object",
    inputs: [
      {
        role: "source to change",
        args: ["image_url"],
        cli: "<url|file>",
        note: "The original image, never a thumbnail.",
      },
    ],
    price: COSTS("pixelcut-background-removal"),
    does: "wo$",
  },
  {
    tool: "upscale_image",
    group: "generate",
    section: "image",
    title: "Upscale or clean up an image",
    summary:
      "More pixels, less noise, sharper detail. It can't fix wrong text, framing or subjects: edit or remake those.",
    commands: ["upscale image"],
    examples: [
      "videodraft upscale image ./frame.png --scale 2x --download ./media/",
      "videodraft upscale image ./photo.jpg --scale 1x --mode precision",
    ],
    words:
      "enhance enlarge sharpen denoise restore bigger higher resolution 4k quality topaz improve blurry hd",
    inputs: [
      {
        role: "source to change",
        args: ["image_url"],
        cli: "<url|file>",
        note: "At most 50 MB.",
      },
    ],
    price: COSTS("topaz-upscale --scale 2x --width <w> --height <h>"),
    does: "wo$",
  },
  {
    tool: "describe_image",
    group: "generate",
    section: "image",
    title: "Describe an image",
    summary:
      "Says in words what is in a picture. An image from another site is copied to a public VideoDraft link first.",
    commands: ["describe"],
    examples: ["videodraft describe ./photo.jpg"],
    words: "caption what is in this picture alt text analyze look at vision",
    inputs: [
      {
        role: "image to look at",
        args: ["image_url"],
        cli: "<url|file>",
        note: "One image.",
      },
    ],
    does: "wo",
  },
  {
    tool: "generate_video",
    group: "generate",
    section: "video",
    title: "Make a video clip",
    summary:
      "Makes a clip from text, a first frame or references, with speech and sound on most models. With a source video it extends it, and some models also edit it.",
    commands: ["generate video"],
    examples: [
      'videodraft generate video "slow dolly over a misty lake" --duration 6 --download ./media/',
      'videodraft generate video "she turns and smiles" --start-image ./shot.png --estimate',
      'videodraft generate video "the car from image 1 on a coast road" --model seedance-2.6 --ref ./car.png',
    ],
    words:
      "movie film animation animate clip footage scene shot text to video image to video talking dialogue speak ad commercial create",
    inputs: [
      START_FRAME,
      END_FRAME,
      REF_IMAGE,
      {
        role: "reference videos",
        args: ["reference_videos"],
        cli: "--ref-video",
        note: "Motion, camera or look to follow. The result is a new clip.",
      },
      {
        role: "reference audio",
        args: ["reference_audio"],
        cli: "--ref-audio",
        note: "A voice or sound to follow.",
      },
      {
        role: "source to change",
        args: ["video_url"],
        cli: "--source-video with --video-task edit or --extend",
        note: "The clip to edit or to continue. Say which with the task. Only some models: gemini-omni-1.2-flash, happy-wan, happy-wan-prime, muse-video-2.",
      },
      {
        role: "characters and objects",
        args: ["elements"],
        cli: "--element",
        note: "Kling only. A person or thing with its own pictures and voice.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "edit_video",
    group: "generate",
    section: "video",
    title: "Edit an existing video",
    summary:
      "Changes what is in a clip you already have and keeps the rest. Without a model it picks one, or spends nothing and shows a priced menu.",
    commands: ["edit video"],
    examples: [
      'videodraft edit video ./demo.mp4 "make it a warm evening" --download ./media/',
      'videodraft edit video ./demo.mp4 "replace the cup with image 1" --ref ./cup.png --estimate',
    ],
    words:
      "change modify replace restyle relight swap remove object video to video vfx transform alter",
    inputs: [
      {
        role: "source to change",
        args: ["video_url"],
        cli: "<url|file>",
        note: "One clip. Some models use only its first seconds: read the warning.",
      },
      REF_IMAGE,
      {
        role: "characters and objects",
        args: ["elements"],
        cli: "--element",
        note: "Kling only.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "generate_motion_control_video",
    group: "generate",
    section: "video",
    title: "Move a picture like another video",
    summary:
      "Takes the movement from one video and gives it to the person or character in your image.",
    commands: ["edit motion"],
    examples: [
      "videodraft edit motion ./character.png --motion-video ./dance.mp4 --download ./media/",
    ],
    words:
      "motion transfer dance copy movement performance puppet mocap choreography control apply",
    inputs: [
      {
        role: "person or character",
        args: ["image_url", "reference_images"],
        cli: "<image>",
        note: "Who moves.",
      },
      {
        role: "motion",
        args: ["motion_video_url"],
        cli: "--motion-video",
        note: "The video with the movement.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "upscale_video",
    group: "generate",
    section: "video",
    title: "Upscale a video",
    summary:
      "Raises resolution and cleans up a clip, up to 4K. Any result above 30 fps costs double.",
    commands: ["upscale video"],
    examples: [
      "videodraft upscale video ./clip.mp4 --resolution 1080p --download ./media/",
    ],
    words:
      "enhance enlarge sharpen denoise restore bigger higher resolution 4k quality topaz improve blurry hd",
    inputs: [
      {
        role: "source to change",
        args: ["video_url"],
        cli: "<url|file>",
        note: "MP4 or MOV, at most 100 MB and 5 minutes.",
      },
    ],
    price: COSTS(
      "topaz-upscale-video --type video --duration <s> --resolution 1080p",
    ),
    does: "wo$",
  },
  {
    tool: "interpolate_video",
    group: "generate",
    section: "video",
    title: "Slow down a video, or make it smoother (fps)",
    summary: "Adds frames in between: smoother motion, or slow motion.",
    commands: ["interpolate"],
    examples: [
      "videodraft interpolate ./clip.mp4 --fps 60 --download ./media/",
      "videodraft interpolate ./clip.mp4 --slowdown 4 --model Chronos",
    ],
    words: "smooth frame interpolation speed",
    inputs: [
      {
        role: "source to change",
        args: ["video_url"],
        cli: "<url|file>",
        note: "MP4 or MOV, at most 100 MB.",
      },
    ],
    price: COSTS(
      "topaz-interpolate-video --type video --duration <s> --fps 60",
    ),
    does: "wo$",
  },
  {
    tool: "remove_video_background",
    group: "generate",
    section: "video",
    title: "Remove a video's background",
    summary: "Returns a transparent WebM cutout. The subject stays as it is.",
    commands: ["remove-background video"],
    examples: ["videodraft remove-background video ./host.mp4 --estimate"],
    words:
      "transparent cutout alpha green screen key matte webm isolate person object",
    inputs: [
      {
        role: "source to change",
        args: ["video_url"],
        cli: "<url|file>",
        note: "MP4 or MOV, at most 100 MB, 5 minutes and 120 fps.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "finalize_seedance_draft",
    group: "generate",
    section: "video",
    title: "Finish a Seedance draft",
    summary:
      "Renders a cheap Seedance 2.5 draft again in full quality, as a new paid job.",
    commands: ["finalize-draft"],
    examples: [
      "videodraft finalize-draft <generation_id> --resolution 1080p --estimate",
    ],
    words: "draft final full quality finish render again",
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "finalize_kling_draft",
    group: "generate",
    section: "video",
    title: "Finish a Kling draft",
    summary:
      "Renders a 480p Kling 4.5 Preview draft at 1080p. Only for about an hour after the draft is done.",
    commands: ["finalize-draft"],
    examples: ["videodraft finalize-draft <generation_id> --estimate"],
    words: "draft final full quality finish render again",
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "generate_voiceover",
    group: "generate",
    section: "audio",
    title: "Voiceover",
    summary: "One voice reads your text. Returns the audio file at once.",
    commands: ["generate voiceover"],
    examples: [
      'videodraft generate voiceover "Welcome back." --voice <id> --download ./media/vo.mp3',
    ],
    words:
      "text to speech tts narration narrator read aloud voice script elevenlabs say",
    inputs: [
      {
        role: "voice",
        args: ["voice_id"],
        cli: "--voice",
        note: "Any ElevenLabs voice id works, also one that is not in the list.",
      },
    ],
    price: COSTS("voiceover --chars <n>"),
    does: "wo$",
  },
  {
    tool: "generate_dialogue",
    group: "generate",
    section: "audio",
    title: "Dialogue with several voices",
    summary: "Two or more voices talk to each other in one audio file.",
    commands: ["generate dialogue"],
    examples: [
      'videodraft generate dialogue --line "<voice>:Hi." --line "<voice>:Hello!" --download ./media/',
    ],
    words: "conversation podcast speakers talk two voices interview",
    price: COSTS("elevenlabs-dialogue --chars <n>"),
    does: "wo$",
  },
  {
    tool: "generate_audio",
    group: "generate",
    section: "audio",
    title: "Speech, music and sound in one track",
    summary:
      "One track with voices, music and ambience together, from a description. Up to about four minutes.",
    commands: ["generate audio"],
    examples: [
      "videodraft generate audio \"A warm narrator says: 'Welcome back.' Soft piano under it.\" --download ./media/",
    ],
    words: "seed audio soundscape ambience radio play mix voice clone sample",
    inputs: [
      {
        role: "voices to follow",
        args: ["audio_urls"],
        cli: "--ref-audio",
        note: "Up to six clips. Say in the prompt which speaker uses which.",
      },
      {
        role: "picture",
        args: ["image_url"],
        cli: "--image",
        note: "Make sound that fits one image.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "generate_music",
    group: "generate",
    section: "audio",
    title: "Music and songs",
    summary:
      "A song or background track, with or without singing. Also changes one of your finished Lyria 4 songs.",
    commands: ["generate music"],
    examples: [
      'videodraft generate music "calm piano, warm pads" --instrumental --download ./media/',
      'videodraft generate music "add a guitar solo" --edit <generation_id>',
    ],
    words:
      "song soundtrack score background track beat melody tune piano guitar instrumental lyrics jingle bgm lyria",
    inputs: [
      {
        role: "clip to follow",
        args: ["reference_audio_url"],
        cli: "--ref-audio",
        note: "One instrumental clip, no singing.",
      },
      {
        role: "song to change",
        args: ["edit_generation_id"],
        cli: "--edit",
        note: "A Lyria 4 song you made in the last 54 days.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "generate_sound_effect",
    group: "generate",
    section: "audio",
    title: "Sound effect",
    summary: "A short sound from a description, 0.5 to 30 seconds.",
    commands: ["generate sound-effect"],
    examples: [
      'videodraft generate sound-effect "heavy door slams, echo" --duration 3 --download ./media/',
    ],
    words: "sfx foley whoosh noise effect ambience",
    price: COSTS("elevenlabs-sound-effects --duration <s>"),
    does: "wo$",
  },
  {
    tool: "change_voice",
    group: "generate",
    section: "audio",
    title: "Change a voice",
    summary:
      "The same words and timing, spoken by another voice. Up to 300 seconds.",
    commands: ["generate voice-changer"],
    examples: [
      "videodraft generate voice-changer ./take.wav --voice <id> --duration 12 --download ./media/",
    ],
    words: "voice changer swap convert speech to speech different voice",
    inputs: [
      {
        role: "source to change",
        args: ["audio_url"],
        cli: "<audio>",
        note: "The recording.",
      },
      {
        role: "voice",
        args: ["voice_id"],
        cli: "--voice",
        note: "Who should speak it.",
      },
    ],
    price: COSTS("elevenlabs-voice-changer --duration <s>"),
    does: "wo$",
  },
  {
    tool: "dub_media",
    group: "generate",
    section: "audio",
    title: "Dub: translate speech into another language",
    summary:
      "Translates the speech of a video or audio file and speaks it again. Up to 300 seconds.",
    commands: ["generate dub"],
    examples: [
      "videodraft generate dub ./talk.mp4 --to es --duration 45 --download ./media/",
    ],
    words:
      "translate language localize spanish german hindi dubbing international",
    inputs: [
      {
        role: "source to change",
        args: ["video_url", "audio_url"],
        cli: "<media>",
        note: "The video or the audio, not both.",
      },
    ],
    price: COSTS("elevenlabs-dubbing --duration <s>"),
    does: "wo$",
  },
  {
    tool: "generate_avatar_script",
    group: "generate",
    section: "avatar",
    title: "Write a presenter script",
    summary:
      "A short script for someone talking to camera. Free, saves nothing.",
    commands: ["avatar script"],
    examples: [
      'videodraft avatar script "why our subscription saves money" --style ad-style',
    ],
    words: "write text spokesperson ugc",
    does: "ro",
  },
  {
    tool: "create_avatar_video",
    group: "generate",
    section: "avatar",
    title: "Set up a presenter",
    summary:
      "Saves a presenter from a portrait and makes the speech. Free. Render it afterwards.",
    commands: ["avatar create"],
    examples: [
      'videodraft avatar create ./portrait.png --script "Hello!" --voice <id> --ar 9:16',
    ],
    words: "talking head spokesperson presenter influencer ugc person",
    inputs: [
      {
        role: "person",
        args: ["character_image_url"],
        cli: "<image>",
        note: "A portrait that looks into the camera.",
      },
    ],
    price: "Free. Rendering costs credits.",
    does: "wo",
  },
  {
    tool: "render_avatar_video",
    group: "generate",
    section: "avatar",
    title: "Render the presenter",
    summary: "Turns a saved presenter into the finished 720p video.",
    commands: ["avatar render"],
    examples: ["videodraft avatar render <avatar_video_id>"],
    words: "talking head finish spokesperson video fabric",
    price: COSTS("veed-fabric --type video --duration <s> --resolution 720p"),
    does: "wo$",
  },
  {
    tool: "generate_veed_fabric_video",
    group: "generate",
    section: "avatar",
    title: "Make a portrait talk",
    summary:
      "One portrait plus text or audio, in one step. Up to 5 minutes. For someone facing the camera, not for a film scene.",
    commands: ["avatar fabric"],
    examples: [
      'videodraft avatar fabric ./founder.jpg --text "Welcome to the update." --download ./media/',
      "videodraft avatar fabric ./founder.jpg --audio ./speech.mp3 --estimate",
    ],
    words:
      "talking head photo speak lip sync lipsync presenter spokesperson picture say animate face veed",
    inputs: [
      {
        role: "person",
        args: ["image_url"],
        cli: "<image>",
        note: "A portrait that looks into the camera.",
      },
      {
        role: "speech",
        args: ["text", "audio_url"],
        cli: "--text or --audio",
        note: "One of the two.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "generate_minimax_h3_lipsync_video",
    group: "generate",
    section: "avatar",
    title: "Portrait lip-sync up to 2K",
    summary:
      "A short, sharp clip from a portrait and existing speech or song, 5 to 14.8 seconds.",
    commands: ["avatar h3-lipsync"],
    examples: [
      "videodraft avatar h3-lipsync ./singer.png --audio ./chorus.mp3 --resolution 1080P --estimate",
    ],
    words:
      "lip sync lipsync sing singer mouth face audio minimax high resolution",
    inputs: [
      {
        role: "person",
        args: ["image_url"],
        cli: "<image>",
        note: "A portrait.",
      },
      {
        role: "speech or song",
        args: ["audio_url"],
        cli: "--audio",
        note: "At least 5 seconds.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "generate_sync_lipsync_video",
    group: "generate",
    section: "avatar",
    title: "Match lips to new audio",
    summary:
      "Changes the mouth in a video you already have so it fits another recording.",
    commands: ["avatar lipsync"],
    examples: [
      "videodraft avatar lipsync ./presenter.mp4 --audio ./spanish.mp3 --estimate",
    ],
    words:
      "lip sync lipsync redub re-dub replace speech sync labs existing footage",
    inputs: [
      {
        role: "source to change",
        args: ["video_url"],
        cli: "<video>",
        note: "The existing footage.",
      },
      {
        role: "speech",
        args: ["audio_url"],
        cli: "--audio",
        note: "What the person should say.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "generate_3d",
    group: "generate",
    section: "3d",
    title: "Make a 3D model",
    summary:
      "A textured mesh from text or photos, saved with all its files. Plan for rigging before you make it.",
    commands: ["generate 3d"],
    examples: [
      'videodraft generate 3d "a worn brass telescope" --estimate',
      "videodraft generate 3d --ref ./hero.png --download",
    ],
    words:
      "mesh glb fbx obj usdz object asset game model sculpt texture meshy tripo seed3d print",
    inputs: [
      {
        role: "views of the object",
        args: ["image_url", "image_urls"],
        cli: "--ref",
        note: "One picture, or the same object from several sides, front first.",
      },
    ],
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "rig_3d",
    group: "generate",
    section: "3d",
    title: "Rig a 3D character",
    summary:
      "Adds a skeleton to a textured humanoid GLB with at most 380,000 triangles.",
    commands: ["rig 3d"],
    examples: ["videodraft rig 3d --asset <asset_id> --download"],
    words: "skeleton bones animate character humanoid rigging glb",
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "create_3d_upload",
    group: "generate",
    section: "3d",
    title: "Upload a GLB, step 1",
    summary: "Gives a link to PUT one self-contained .glb file to.",
    commands: [],
    examples: ["videodraft rig 3d ./hero.glb   # uploads by itself"],
    note: ALSO_STARTS("rigging job"),
    words: "glb file send local mesh",
    does: "w",
  },
  {
    tool: "finalize_3d_upload",
    group: "generate",
    section: "3d",
    title: "Upload a GLB, step 2",
    summary: "Checks the uploaded .glb and returns its public link.",
    commands: [],
    examples: ["videodraft rig 3d ./hero.glb   # uploads by itself"],
    note: ALSO_STARTS("rigging job"),
    words: "glb file send local mesh",
    does: "wio",
  },
  {
    tool: "list_available_voices",
    group: "generate",
    section: "voices",
    title: "Find a voice",
    summary:
      "Search ElevenLabs voices by name, language, accent and gender. A voice id from the person works even if it is not listed.",
    commands: ["models voices"],
    examples: [
      'videodraft models voices --search "warm narrator" --language en --source library',
    ],
    words: "voices list browse speaker elevenlabs accent male female search",
    does: "ro",
  },
  {
    tool: "list_cloned_voices",
    group: "generate",
    section: "voices",
    title: "Your cloned voices",
    summary: "Voices you cloned in the VideoDraft web app, for voiceovers.",
    commands: [],
    examples: ["videodraft call list_cloned_voices"],
    words: "my voice clone custom",
    does: "r",
  },
  {
    tool: "list_kling_voices",
    group: "generate",
    section: "voices",
    title: "Your Kling voices",
    summary:
      "Voices for people in Kling videos. They are not voiceover voices.",
    commands: ["kling-voices list"],
    examples: ["videodraft kling-voices list"],
    words: "character voice video control id",
    does: "wi",
  },
  {
    tool: "create_kling_voice",
    group: "generate",
    section: "voices",
    title: "Clone a voice for Kling videos",
    summary:
      "Makes a voice for Kling videos from a clean 5 to 30 second recording. Only with the speaker's consent. A small charge.",
    commands: ["kling-voices create"],
    examples: [
      "videodraft kling-voices create ./sample.mp3 --name Host --estimate",
    ],
    words: "make voice character sample consent my own",
    price: ESTIMATE,
    does: "wo$",
  },
  {
    tool: "delete_kling_voice",
    group: "generate",
    section: "voices",
    title: "Delete a Kling voice",
    summary: "Deletes one of your Kling voices. It can't be brought back.",
    commands: ["kling-voices delete"],
    examples: ["videodraft kling-voices delete <id>"],
    words: "remove voice",
    does: "wdio",
  },
  {
    tool: "generate_script",
    group: "generate",
    section: "plan",
    title: "Write a script",
    summary:
      "Writes a script from your story. Free, and it doesn't need a web project.",
    commands: [],
    examples: [
      'videodraft call generate_script --arg storyline="A fox finds a lantern" --arg duration=30',
    ],
    words: "screenplay story narration write text plan idea",
    does: "wo",
  },
  {
    tool: "extract_visual_assets",
    group: "generate",
    section: "plan",
    title: "List what recurs in a script",
    summary:
      "Finds the characters, products and places a script needs again and again, so you can make references for them first.",
    commands: [],
    examples: [
      'videodraft call extract_visual_assets --args \'{"script":"..."}\'',
    ],
    words: "characters locations props breakdown consistency plan",
    does: "wo",
  },
  {
    tool: "generate_storyboard_scenes",
    group: "generate",
    section: "plan",
    title: "Plan a storyboard",
    summary:
      "Turns a finished script into scenes and shots, as text. Give it a script, not a raw idea.",
    commands: [],
    examples: [
      'videodraft call generate_storyboard_scenes --args \'{"script":"...","duration":30}\'',
    ],
    words: "scenes shots shot list plan board breakdown",
    does: "wo",
  },
  {
    tool: "create_media_upload",
    group: "generate",
    section: "files",
    title: "Upload a file, step 1",
    summary: "Gives a link to PUT a local image, video or audio file to.",
    commands: ["upload"],
    examples: ["videodraft upload ./product.png --json"],
    words: "send local file reference attach image video audio public url",
    does: "w",
  },
  {
    tool: "finalize_media_upload",
    group: "generate",
    section: "files",
    title: "Upload a file, step 2",
    summary:
      "Checks the uploaded file and returns its public link. Anyone with the link can open it.",
    commands: ["upload"],
    examples: ["videodraft upload ./product.png --json"],
    words: "send local file reference attach image video audio public url",
    does: "wio",
  },
  {
    tool: "upload_image_from_url",
    group: "generate",
    section: "files",
    title: "Copy an image from the web",
    summary:
      "Copies a public image link into VideoDraft and returns a new link.",
    commands: [],
    examples: [
      "videodraft call upload_image_from_url --arg url=https://example.com/a.jpg",
    ],
    words: "import link website save reference",
    does: "wo",
  },
  {
    group: "generate",
    section: "files",
    title: "Download a result",
    summary: "Downloads any result link to a local file.",
    commands: ["download"],
    examples: ["videodraft download <url> --output ./media/clip.mp4"],
    words: "save fetch file local get finished video image audio disk",
    does: "w",
  },
  {
    tool: "check_generation_status",
    group: "generate",
    section: "jobs",
    title: "Follow a generation",
    summary:
      "Says how a job is doing and returns its files. It also saves finished files and gives credits back for failed jobs. Never start a job again because waiting took long.",
    commands: ["wait", "status"],
    examples: [
      "videodraft wait <job_id> --download ./media/",
      "videodraft status <job_id> --json",
    ],
    words: "poll progress finished done result job pending running ready check",
    does: "wi",
  },

  // ------------------------------------------------------------- Cloud GPUs
  {
    tool: "cloud_render_submit",
    group: "gpu",
    section: "render",
    title: "Render a Blender scene",
    summary:
      "Renders frames of your own .blend file on a cloud GPU and returns an MP4. Pack the scene's files into it first.",
    commands: ["render blender", "render batch"],
    examples: [
      "videodraft render blender scene.blend --frames 1-240",
      "videodraft render blender scene.blend --frames 1-240 --test",
      "videodraft render batch shots.csv --wait",
    ],
    words:
      "blend animation frames cycles eevee farm 3d scene gpu faster optix still image sequence many shots",
    price:
      "videodraft render prices (free), or --test for an estimate from 3 paid frames.",
    does: "w$",
  },
  {
    tool: "cloud_render_upload_scene",
    group: "gpu",
    section: "render",
    title: "Send a scene, step 1",
    summary:
      "Gives a link for the .blend file. The same bytes are uploaded only once.",
    commands: ["render blender"],
    examples: [
      "videodraft render blender scene.blend --frames 1-240   # uploads by itself",
    ],
    note: ALSO_STARTS("render"),
    words: "upload blend file",
    does: "wi",
  },
  {
    tool: "cloud_render_finalize_scene",
    group: "gpu",
    section: "render",
    title: "Send a scene, step 2",
    summary: "Confirms that the .blend file arrived.",
    commands: ["render blender"],
    examples: [
      "videodraft render blender scene.blend --frames 1-240   # does this by itself",
    ],
    note: ALSO_STARTS("render"),
    words: "upload blend file",
    does: "wi",
  },
  {
    tool: "cloud_render_status",
    group: "gpu",
    section: "render",
    title: "Follow a render",
    summary: "Progress, cost so far, GPU memory and the finished clip.",
    commands: ["render wait", "render status"],
    examples: [
      'videodraft render wait "S4 final" --out ./media/renders/',
      "videodraft render status <job> --json",
    ],
    words: "progress job done cost clip download poll",
    does: "ri",
  },
  {
    tool: "cloud_render_list",
    group: "gpu",
    section: "render",
    title: "List renders",
    summary:
      "Your render jobs with name, state and cost. Look here before you submit again.",
    commands: ["render list"],
    examples: ["videodraft render list --since 2h"],
    words: "jobs history all renders find lost",
    does: "r",
  },
  {
    tool: "cloud_render_cancel",
    group: "gpu",
    section: "render",
    title: "Cancel one render",
    summary: "Ends one job for good. Finished parts stay.",
    commands: ["render cancel"],
    examples: ["videodraft render cancel <job>"],
    words: "stop end abort one render job",
    does: "wdi",
  },
  {
    tool: "cloud_render_resume",
    group: "gpu",
    section: "render",
    title: "Resume a render",
    summary:
      "Continues a paused or failed job from its finished parts, for example after adding credits.",
    commands: ["render resume"],
    examples: ["videodraft render resume <job>"],
    words: "continue retry paused failed credits",
    price: GPU_PRICE,
    does: "w$",
  },
  {
    tool: "cloud_session",
    group: "gpu",
    section: "session",
    title: "Work on a GPU machine",
    summary:
      "Start, pause, resume, release or delete a GPU machine with Blender and Python that keeps your files. Delete also removes its files.",
    commands: [
      "render session start",
      "render session list",
      "render session status",
      "render session pause",
      "render session resume",
      "render session release",
      "render session delete",
      "render session scene",
    ],
    free: [
      "render session list",
      "render session status",
      "render session pause",
      "render session release",
      "render session delete",
    ],
    examples: [
      "videodraft render session start --name film76 --idle-minutes 5 --no-wait",
      "videodraft render session release film76",
      "videodraft render session pause film76",
      "videodraft render session resume film76",
    ],
    words:
      "gpu computer machine server remote blender python rent interactive workstation cuda",
    price: GPU_PRICE,
    does: "wd$",
  },
  {
    tool: "cloud_session_command",
    group: "gpu",
    section: "session",
    title: "Run a command or script on a GPU machine",
    summary:
      "Runs a shell command or Blender script on the session's machine, or stops one. The machine has internet access and is billed while it is on.",
    commands: ["render session run", "render session logs"],
    free: ["render session logs"],
    examples: [
      'videodraft render session run film76 --cwd project "blender -b --factory-startup --python-exit-code 1 --python scripts/build.py"',
    ],
    words: "shell script execute python terminal ssh logs output",
    price: GPU_PRICE,
    does: "wdo$",
  },
  {
    tool: "cloud_session_files",
    group: "gpu",
    section: "session",
    title: "Move files to and from a GPU machine",
    summary:
      "Send files to a session and bring results back. A file sent again replaces the old one, without versions.",
    commands: [
      "render session push",
      "render session pull",
      "render session sync",
    ],
    examples: [
      "videodraft render session push film76 blender scripts --to project",
      "videodraft render session pull film76 project/stills --out ./media/stills",
    ],
    words: "upload download copy transfer sync",
    does: "wdi",
  },
  {
    tool: "cloud_session_snapshot",
    group: "gpu",
    section: "session",
    title: "Snapshots of a session",
    summary:
      "Save a session's files under a name for 30 days, list them or delete one.",
    commands: [
      "render session snapshot",
      "render session snapshots",
      "render session snapshot-delete",
    ],
    examples: ["videodraft render session snapshot film76 film76-v3"],
    words: "backup save copy state restore",
    does: "wdi",
  },
  {
    group: "gpu",
    section: "session",
    title: "Render a session's scene",
    summary:
      "Renders a .blend that is already in a session as a normal render job. You can pause the session meanwhile.",
    commands: ["render session blender"],
    examples: [
      "videodraft render session blender film76 project/scene.blend --frames 1-120 --no-wait",
    ],
    words: "final frames blend from session",
    price: GPU_PRICE,
    does: "w$",
  },
  {
    tool: "cloud_render_prices",
    group: "gpu",
    section: "machines",
    title: "GPU prices",
    summary: "Live credits per minute for each GPU size, regular and Spot.",
    commands: ["render prices"],
    examples: ["videodraft render prices"],
    words: "cost rate how much gpu credits minute spot full half quarter",
    price: "Free to read.",
    does: "r",
  },
  {
    tool: "cloud_render_machine",
    group: "gpu",
    section: "machines",
    title: "What is running now",
    summary: "Each GPU machine, what it does and what you pay at the moment.",
    commands: ["render machine"],
    examples: ["videodraft render machine"],
    words: "machines billing spend active on",
    does: "ri",
  },
  {
    tool: "cloud_render_stop",
    group: "gpu",
    section: "machines",
    title: "Switch every GPU machine off",
    summary:
      "Stops ALL machines, render jobs and sessions on the whole account, also those of other agents. Only when the person asks for exactly that. To end one job use cancel.",
    commands: ["render stop"],
    examples: ["videodraft render stop"],
    words: "stop all turn off shut down kill everything billing emergency",
    does: "wdi",
  },

  // ------------------------------------------------------------- Agents (CLI only)
  {
    group: "agents",
    section: "tasks",
    title: "See what agents are doing",
    summary:
      "Lists chats with their state: working, waiting for you, finished. With --workspaces it lists the workspaces they work in. --on also takes the name of another Mac of yours.",
    commands: ["agent list"],
    examples: [
      "videodraft agent list",
      "videodraft agent list --workspaces --on cloud",
    ],
    words: "tasks chats workspaces running status coding agent claude codex",
    does: "r",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Projects that agents can work in",
    summary:
      "Each project with its id and where it is: this Mac, another Mac or the cloud. What isn't in the list isn't allowed, or it isn't there.",
    commands: ["agent projects"],
    examples: [
      "videodraft agent projects",
      'videodraft agent projects --on "Mac mini"',
    ],
    words: "list project ids repositories repos folders which allowed",
    does: "r",
  },
  {
    group: "agents",
    section: "tasks",
    title: "How a project is doing",
    summary:
      "One project at a glance: its repositories, the workspaces used last with their branch, pull request and checks, and the chats that work, wait for an answer or were used last. In a chat of the Mac app, its own tools do it.",
    commands: ["agent project show"],
    examples: ["videodraft agent project show <project>"],
    words:
      "overview repository git branch pull request pr active recent working waiting context",
    does: "r",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Make a new project for agents",
    summary:
      "Makes a project on this Mac, on another Mac of yours or in the cloud: empty, or with a GitHub repository. It never takes one that is there instead: what is there already is refused, with that one's id.",
    commands: ["agent project create"],
    examples: [
      'videodraft agent project create "<name>"',
      'videodraft agent project create "<name>" --on cloud',
      "videodraft agent project create --repo <owner/name> --on cloud",
    ],
    words:
      "create new add start top level project workspace code coding repository github clone folder scratch agent",
    note: 'Look first at what is there: videodraft agent projects. A workspace is always in a project, and this one makes it: videodraft agent start "<task>" --project <id>',
    does: "w",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Start an agent",
    summary:
      "Gives a coding agent a task, on this Mac, on another Mac of yours or in the cloud, in a new workspace or in a new chat of one.",
    commands: ["agent start"],
    examples: [
      'videodraft agent start "Fix the failing test in the parser" --on cloud',
      'videodraft agent start "Review the last commit" --workspace this',
      'videodraft agent start "Run the tests" --on "Mac mini" --project site',
    ],
    words:
      "delegate give task ask let coding agent claude codex run work background cloud new write review fix code tests bug",
    price: AGENT_PRICE,
    does: "wo$",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Send an agent a message",
    summary:
      "Goes on with a chat. A running answer reads the message at its next step, and with --queue it waits until that answer ends.",
    commands: ["agent send"],
    examples: ['videodraft agent send <chat> "<message>"'],
    words:
      "tell steer reply follow up message continue existing running chat join now also",
    note: "A running answer reads it at its next step.",
    price: AGENT_PRICE,
    does: "wo$",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Answer what a chat asks",
    summary:
      "Answers a question, a form, a plan or an approval that waits in a chat, for you. What deletes something for good stays yours. In a chat of the Mac app, its own tools do it.",
    commands: ["agent answer"],
    examples: [
      "videodraft agent answer <chat> <ask> --allow",
      'videodraft agent answer <chat> <ask> --text "<answer>"',
    ],
    words:
      "approve allow deny confirm yes no reply question form plan permission card pending unblock",
    note: "videodraft agent read <chat> shows what waits there, with its id.",
    does: "wo",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Read a chat",
    summary:
      "What was said in a chat, a page at a time: each message and its answer, without what tools said. It also shows what waits there for an answer.",
    commands: ["agent read"],
    examples: [
      "videodraft agent read <chat>",
      "videodraft agent read <chat> --oldest",
    ],
    words: "history conversation messages thread whole earlier context",
    does: "r",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Search past chats",
    summary:
      "Finds the chats where something was said or decided, in the projects that are allowed, with a few words around it.",
    commands: ["agent search"],
    examples: [
      'videodraft agent search "login redirect"',
      'videodraft agent search "launch film" --project site --days 30',
    ],
    words:
      "find look history decided decision earlier work past chats conversations context",
    does: "r",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Messages that wait in a chat",
    summary:
      "Lists what waits until a running answer ends. Reads one, changes one, takes one back, or holds them all and goes on later.",
    commands: ["agent queue"],
    examples: [
      "videodraft agent queue <chat>",
      "videodraft agent queue <chat> --remove <id>",
      "videodraft agent queue <chat> --pause",
      "videodraft agent queue <chat> --resume",
    ],
    words:
      "queued waiting line withdraw take back edit read pause resume paused hold",
    note: "With only the chat it lists them and changes nothing. Messages of others are only a number. --pause is for chats on this Mac.",
    does: "wd",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Show a chat in the app",
    summary:
      "Opens a chat in VideoDraft on this Mac, for example the one that waits for an approval. It answers and approves nothing.",
    commands: ["agent show"],
    examples: ["videodraft agent show <chat>"],
    words: "open tab window bring front card waiting look",
    does: "wi",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Wait for an agent",
    summary:
      "Waits until the work ends or needs you, then prints the answer. Takes the task's id that agent start printed, or a chat's id.",
    commands: ["agent wait"],
    examples: ["videodraft agent wait <task>"],
    words: "until done finished block",
    does: "r",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Read an agent's result",
    summary:
      "The answer of a task and how it is doing, at once. With a chat's id, the last work it got.",
    commands: ["agent result"],
    examples: ["videodraft agent result <task>"],
    words: "answer output summary outcome read status",
    does: "r",
  },
  {
    group: "agents",
    section: "tasks",
    title: "What an agent changed",
    summary:
      "The files that changed in a workspace, its branch, and its pull request with the checks; without Git history all files there. With a file, what changed in it. In a chat of the Mac app, its own tools do it.",
    commands: ["agent changes"],
    examples: [
      "videodraft agent changes <workspace>",
      "videodraft agent changes <workspace> src/app.ts",
    ],
    words:
      "diff result git branch commit pull request pr checks ci changed files review",
    does: "r",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Files of an agent's cloud workspace",
    summary:
      "Lists the files of a cloud workspace, or copies one file from there or to there.",
    commands: ["agent files"],
    examples: [
      "videodraft agent files <workspace> src",
      "videodraft agent files <workspace> --get report.md",
    ],
    words: "get download copy fetch put upload result agent",
    does: "w",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Stop an agent",
    summary: "Ends the running answer of a chat. The chat stays.",
    commands: ["agent stop"],
    examples: ["videodraft agent stop <chat>"],
    words: "cancel end abort kill interrupt",
    does: "wdi",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Archive an agent's workspace",
    summary: "Puts a workspace away. It can come back.",
    commands: ["agent archive"],
    examples: ["videodraft agent archive <workspace>"],
    words: "tidy clean up put away hide finished",
    does: "wi",
  },
  {
    group: "agents",
    section: "tasks",
    title: "Delete an agent's workspace",
    summary:
      "Deletes a workspace for good. You are asked first when work could get lost.",
    commands: ["agent delete"],
    examples: ["videodraft agent delete <workspace>"],
    words: "remove erase for good",
    does: "wdi",
  },
  {
    group: "agents",
    section: "computers",
    title: "Where agents can work",
    summary:
      "This Mac, your other Macs and the cloud, with what is working there now, and why agents may not work on a Mac.",
    commands: ["agent computers"],
    examples: ["videodraft agent computers"],
    words: "run computers machines devices mac cloud here state",
    does: "wi",
  },
  {
    group: "agents",
    section: "computers",
    title: "Change a cloud computer",
    summary:
      "Puts a cloud computer to sleep, which ends what it costs, or wakes it, restarts it, gives it another name or size, or moves a workspace to it. It never stops any work.",
    commands: ["agent computer"],
    examples: [
      'videodraft agent computer sleep "Launch film" --when-done',
      'videodraft agent computer resize "Launch film" large',
      'videodraft agent computer move <workspace> "Launch film"',
    ],
    words:
      "cloud computer machine wake sleep restart reboot rename resize bigger size move turn on off stop paying",
    does: "wi",
  },
  {
    group: "agents",
    section: "computers",
    title: "Models that agents can work with",
    summary:
      "What --model and --effort of agent start take, who pays for each, and which ones ask a question with a card.",
    commands: ["agent models"],
    examples: ["videodraft agent models"],
    words: "coding model effort codex claude gemini",
    does: "r",
  },
  {
    group: "agents",
    section: "terminal",
    title: "Let the Mac app work for a terminal",
    summary:
      "Only needed when the VideoDraft app on this Mac should do the work, or for an assistant with its own rights (--cloud). videodraft login covers agents already, and a chat of the app needs nothing.",
    commands: ["agent login", "agent logout"],
    examples: ["videodraft agent login", "videodraft agent login --cloud"],
    words:
      "allow permission terminal shell iterm outside assistant bot connect key server",
    does: "w",
  },
  {
    group: "agents",
    section: "terminal",
    title: "Who asks here, and what it may do",
    summary:
      "Which sign-in or chat the agent commands use, its rights and its places. With a sign-in of its own also the projects and the credits for today.",
    commands: ["agent about"],
    examples: ["videodraft agent about"],
    words: "assistant rights limit credits left today allowed identity scope",
    does: "r",
  },

  // ------------------------------------------------------------- Drive
  {
    tool: "drive_browse",
    group: "drive",
    section: "files",
    title: "Look into Drive",
    summary: "List a folder, find a file by name, see versions or the trash.",
    commands: ["drive ls", "drive find", "drive versions", "drive share"],
    examples: [
      "videodraft drive ls Projects/Film -R",
      'videodraft drive find "final"',
    ],
    words: "folder list search browse files my cloud storage old file where",
    does: "r",
  },
  {
    tool: "drive_upload",
    group: "drive",
    section: "files",
    title: "Put files into Drive",
    summary:
      "Uploads files and folders. If someone changed a file meanwhile, both copies stay.",
    commands: ["drive push"],
    examples: ["videodraft drive push footage scripts --to Projects/Film"],
    words: "upload backup save store send folder private",
    does: "wdi",
  },
  {
    tool: "drive_download",
    group: "drive",
    section: "files",
    title: "Get files from Drive",
    summary:
      "Downloads a file or folder, or gives a private link that works for one hour.",
    commands: ["drive pull", "drive url"],
    examples: ["videodraft drive pull Projects/Film --out ./film"],
    words: "download fetch open link copy",
    does: "r",
  },
  {
    tool: "drive_files",
    group: "drive",
    section: "files",
    title: "Organize Drive",
    summary:
      "Make folders, move, rename, trash and restore. The trash keeps things for 30 days.",
    commands: [
      "drive mkdir",
      "drive mv",
      "drive rename",
      "drive rm",
      "drive restore",
    ],
    examples: [
      "videodraft drive mv Projects/Film/old.mov Archive",
      "videodraft drive rm Projects/Film/test-renders",
    ],
    words: "delete remove folder create move rename trash undo tidy",
    does: "wdi",
  },
  {
    tool: "storage_usage",
    group: "drive",
    section: "files",
    title: "Storage left",
    summary: "How much space the plan has and what uses it.",
    commands: ["storage"],
    examples: ["videodraft storage"],
    words: "space full quota limit gigabytes",
    does: "r",
  },

  // ------------------------------------------------------------- Library
  {
    tool: "list_recent_generations",
    group: "library",
    section: "history",
    title: "Find earlier generations",
    summary:
      "Your past images, videos and audio, newest first, with filters for type, model, session and favorites.",
    commands: ["generations"],
    examples: [
      "videodraft generations --type video --model happy-wan",
      "videodraft generations --favorites --full --json",
    ],
    words:
      "history past old previous earlier recent made yesterday lost find again",
    does: "r",
  },
  {
    tool: "get_generation",
    group: "library",
    section: "history",
    title: "One generation's full recipe",
    summary:
      "Prompt, model, settings, inputs and files of one generation, to make it again or change it.",
    commands: ["generation"],
    examples: ["videodraft generation <id> --json"],
    words: "prompt settings seed parameters reuse repeat how made",
    does: "r",
  },
  {
    tool: "set_generation_favorite",
    group: "library",
    section: "history",
    title: "Star a generation",
    summary: "Marks one as a favorite, or takes the mark away.",
    commands: ["generation"],
    examples: ["videodraft generation <id> --favorite"],
    words: "favorite like star keep",
    does: "wi",
  },
  {
    tool: "list_media",
    group: "library",
    section: "history",
    title: "Your uploads",
    summary: "Files you uploaded for generations, with their links.",
    commands: ["media list"],
    examples: ["videodraft media list --type image"],
    words: "uploaded files media library images",
    does: "r",
  },
  {
    tool: "list_ai_studio_sessions",
    group: "library",
    section: "sessions",
    title: "Find a session",
    summary:
      "Your AI Studio sessions. Take an id from here to read or continue older work.",
    commands: ["sessions list", "sessions current"],
    examples: ["videodraft sessions list --name fox"],
    words: "studio group folder project continue earlier",
    does: "r",
  },
  {
    tool: "name_current_ai_studio_session",
    group: "library",
    section: "sessions",
    title: "Name this conversation's session",
    summary:
      "Gives the session of this piece of work a short title. Once, before the first generation.",
    commands: ["sessions name"],
    examples: ['videodraft sessions name "Purple Seal Rescue Short"'],
    words: "title label group",
    does: "wi",
  },
  {
    tool: "create_ai_studio_session",
    group: "library",
    section: "sessions",
    title: "Start a separate session",
    summary: "A new session, only when work should be kept apart.",
    commands: ["sessions create", "sessions reset"],
    examples: ['videodraft sessions create "Fox brand explorations" --json'],
    words: "new group folder separate",
    does: "w",
  },
  {
    tool: "update_ai_studio_session",
    group: "library",
    section: "sessions",
    title: "Rename or pin a session",
    summary: "Renames a session you own, or changes your own pin.",
    commands: [],
    examples: [
      'videodraft call update_ai_studio_session --args \'{"session_id":"...","name":"New name"}\'',
    ],
    words: "rename pin title",
    does: "wi",
  },
  {
    tool: "list_characters",
    group: "library",
    section: "references",
    title: "Saved characters",
    summary:
      "People and characters you saved, with pictures to use as references.",
    commands: [],
    examples: ["videodraft call list_characters --arg name=mara"],
    words: "person people cast actor consistent character",
    does: "r",
  },
  {
    tool: "create_character",
    group: "library",
    section: "references",
    title: "Save a character",
    summary: "Saves a person from a picture, to use again.",
    commands: [],
    examples: [
      'videodraft call create_character --args \'{"name":"Mara","image_url":"https://..."}\'',
    ],
    words: "person cast actor add new",
    does: "w",
  },
  {
    tool: "list_products",
    group: "library",
    section: "references",
    title: "Saved products",
    summary: "Products you saved, with pictures to use as references.",
    commands: [],
    examples: ["videodraft call list_products"],
    words: "brand item object packshot",
    does: "r",
  },
  {
    tool: "create_product",
    group: "library",
    section: "references",
    title: "Save a product",
    summary: "Saves a product from pictures, to use again.",
    commands: [],
    examples: [
      'videodraft call create_product --args \'{"name":"Ring","image_urls":["https://..."]}\'',
    ],
    words: "brand item object add new",
    does: "w",
  },
  {
    tool: "list_user_styles",
    group: "library",
    section: "references",
    title: "Your styles",
    summary: "Visual styles you saved yourself.",
    commands: [],
    examples: ["videodraft call list_user_styles"],
    words: "look custom brand saved style",
    does: "r",
  },
  {
    tool: "list_available_styles",
    group: "library",
    section: "references",
    title: "Built-in styles",
    summary: "The ready-made visual styles for images.",
    commands: ["models styles"],
    examples: ["videodraft models styles"],
    words: "look preset anime cinematic watercolor list styles",
    does: "r",
  },
  {
    tool: "list_avatar_videos",
    group: "library",
    section: "assets",
    title: "Saved presenters",
    summary: "Your presenter videos with their state.",
    commands: ["avatar list"],
    examples: ["videodraft avatar list"],
    words: "avatar talking head list",
    does: "r",
  },
  {
    tool: "get_avatar_video",
    group: "library",
    section: "assets",
    title: "One presenter video",
    summary: "State and file of one presenter video.",
    commands: ["avatar get"],
    examples: ["videodraft avatar get <avatar_video_id>"],
    words: "avatar talking head result url",
    does: "r",
  },
  {
    tool: "list_3d_assets",
    group: "library",
    section: "assets",
    title: "Saved 3D models",
    summary: "Your 3D models with their state.",
    commands: ["assets 3d list"],
    examples: ["videodraft assets 3d list --status completed"],
    words: "mesh glb list objects",
    does: "r",
  },
  {
    tool: "get_3d_asset",
    group: "library",
    section: "assets",
    title: "One 3D model",
    summary:
      "All files of one 3D model. By default it also settles a job that has just ended.",
    commands: ["assets 3d get"],
    examples: ["videodraft assets 3d get <asset_id> --download ./media/3d"],
    words: "mesh glb files download",
    does: "wi",
  },
  {
    tool: "search_stock_media",
    group: "library",
    section: "stock",
    title: "Search free stock",
    summary:
      "Free footage and photos from Pexels and Pixabay. The previews are only for looking.",
    commands: ["stock search"],
    examples: [
      'videodraft stock search "city skyline night" --min-duration 5 --orientation landscape',
    ],
    words:
      "b-roll broll footage photo royalty free pexels pixabay real establishing",
    price: "Free.",
    does: "ro",
  },
  {
    tool: "import_stock_media",
    group: "library",
    section: "stock",
    title: "Use a stock clip",
    summary:
      "Copies one stock result to VideoDraft so you can use it. No credits.",
    commands: ["stock import"],
    examples: [
      "videodraft stock import pexels:video:35379336 --quality hd --json",
    ],
    words: "b-roll broll footage photo download take",
    price: "Free.",
    does: "wo",
  },

  // ------------------------------------------------------------- Models
  {
    tool: "list_available_image_models",
    group: "models",
    section: "catalog",
    title: "Image models",
    summary:
      "Every image model with its inputs, sizes and price. Best ones first.",
    commands: ["models image"],
    examples: ["videodraft models image --json"],
    words: "which model compare limits options list",
    does: "r",
  },
  {
    tool: "list_available_video_models",
    group: "models",
    section: "catalog",
    title: "Video models",
    summary:
      "Every video model with its inputs, lengths and price, by kind: generation, edit, motion, lip-sync, upscale.",
    commands: ["models video", "models"],
    examples: [
      "videodraft models video --json",
      "videodraft models video --category video_edit",
    ],
    words: "which model compare limits options list edit",
    does: "r",
  },
  {
    tool: "list_available_audio_models",
    group: "models",
    section: "catalog",
    title: "Audio models",
    summary: "Speech, music and sound models with their limits and prices.",
    commands: ["models audio"],
    examples: ["videodraft models audio --json"],
    words: "which model compare limits options list music voice",
    does: "r",
  },
  {
    tool: "get_3d_models",
    group: "models",
    section: "catalog",
    title: "3D models",
    summary: "The 3D generators with their options and limits.",
    commands: ["models 3d"],
    examples: ["videodraft models 3d --json"],
    words: "which model compare meshy tripo seed3d options",
    does: "r",
  },
  {
    tool: "get_model_costs",
    group: "models",
    section: "catalog",
    title: "What it costs",
    summary:
      "The exact price in credits for a model with your settings. Never quote a price from memory.",
    commands: ["costs"],
    examples: [
      "videodraft costs seedance-2.6 --type video --duration 10 --resolution 1080p",
    ],
    words: "price cost credits estimate quote how much expensive cheap",
    price: "Free to read.",
    does: "ro",
  },
  {
    tool: "estimate_3d",
    group: "models",
    section: "catalog",
    title: "What a 3D model costs",
    summary: "The exact price of a 3D model or rig with your options.",
    commands: ["generate 3d", "rig 3d"],
    examples: ['videodraft generate 3d "a telescope" --estimate'],
    words: "price cost credits estimate quote mesh",
    price: "Free to read.",
    does: "r",
  },

  // ------------------------------------------------------------- Account
  {
    tool: "whoami",
    group: "account",
    section: "identity",
    title: "Who is signed in",
    summary: "The account and team this sign-in belongs to.",
    commands: ["whoami"],
    examples: ["videodraft whoami"],
    words: "user email account identity",
    does: "r",
  },
  {
    tool: "list_workspaces",
    group: "account",
    section: "identity",
    title: "Your teams",
    summary: "Teams you belong to. The active one is fixed to your sign-in.",
    commands: ["workspaces"],
    examples: ["videodraft teams"],
    words: "team workspace organization members switch",
    does: "r",
  },
  {
    tool: "get_credits_balance",
    group: "account",
    section: "identity",
    title: "Credits left",
    summary:
      "Your balance. No need to check before each generation: a job without enough credits is refused before it starts.",
    commands: ["credits"],
    examples: ["videodraft credits"],
    words: "balance money left plan budget",
    does: "r",
  },
  {
    group: "account",
    section: "identity",
    title: "Sign in or out",
    summary:
      "One sign-in for media, Drive and agents. It opens the browser, or with --code it prints an address and a code for another device. Never paste a token into a chat.",
    commands: ["login", "logout"],
    examples: [
      "videodraft login",
      "videodraft login --code",
      "videodraft logout",
    ],
    words: "authenticate auth token log in key connect",
    does: "w",
  },
  {
    group: "account",
    section: "identity",
    title: "Your own ElevenLabs key",
    summary: "Use your ElevenLabs account and its voices instead of credits.",
    commands: [
      "elevenlabs status",
      "elevenlabs set",
      "elevenlabs enable",
      "elevenlabs disable",
      "elevenlabs remove",
      "elevenlabs voices",
    ],
    examples: ["videodraft elevenlabs status"],
    words: "byok personal api key own voices",
    does: "wd",
  },
  {
    tool: "get_tool_catalog",
    group: "account",
    section: "help",
    title: "Find a command",
    summary:
      "Say what you want to do and get the exact command. Or list the groups, one group, or one tool with its settings and price.",
    commands: [
      "find",
      "tools groups",
      "tools group",
      "tools show",
      "tools list",
      "tools schema",
      "call",
    ],
    examples: [
      'videodraft find "edit a video with HappyWan"',
      "videodraft tools show generate video",
    ],
    words: "help search which command how do i discover tools list",
    does: "r",
  },
  {
    group: "account",
    section: "help",
    title: "What works here",
    summary:
      "What this version can do on this computer: each of the three sign-ins, which copy of the command runs, the editor, creative apps and agents. It only looks.",
    commands: ["capabilities", "doctor"],
    examples: ["videodraft capabilities", "videodraft capabilities --json"],
    words:
      "available supported rights permissions version check setup works connection connected diagnose problem broken outdated",
    does: "r",
  },
  {
    group: "account",
    section: "help",
    title: "Skills for agents",
    summary:
      "One short guide for each group, always for this version of the CLI.",
    commands: ["skills list", "skills show", "skills install", "skills path"],
    examples: ["videodraft skills show generate"],
    words: "guide instructions documentation learn how",
    does: "w",
  },
  {
    group: "account",
    section: "help",
    title: "Settings and help",
    summary: "CLI settings, shell completions, version and documentation.",
    commands: [
      "config get",
      "config set",
      "config path",
      "completion",
      "version",
      "docs",
    ],
    examples: ["videodraft docs"],
    words: "configure shell tab profile documentation",
    does: "w",
  },
];

// ------------------------------------------------------------- Web projects
// The web editor's tools. They keep working, are listed last, and are not part
// of /api/mcp/connect.

const WEB_ROWS: Array<
  [
    tool: string,
    section: string,
    title: string,
    summary: string,
    commands: string[],
    example: string,
    does: string,
  ]
> = [
  [
    "list_projects",
    "project",
    "List web projects",
    "Your web projects, newest first.",
    ["projects list"],
    "videodraft projects list",
    "r",
  ],
  [
    "get_project",
    "project",
    "Read a web project",
    "Script, scenes and timeline of one web project.",
    ["projects get", "projects open"],
    "videodraft projects get <project_id>",
    "r",
  ],
  [
    "get_project_schema",
    "project",
    "How project data is built",
    "The structure of a web project's data. Read it before you change data by hand.",
    [],
    "videodraft call get_project_schema",
    "r",
  ],
  [
    "create_blank_project",
    "project",
    "Make an empty web project",
    "An empty project, only when the person wants one in the web editor.",
    [],
    "videodraft call create_blank_project --arg title=Demo",
    "w",
  ],
  [
    "update_project",
    "project",
    "Change project data",
    "Writes project data. Objects merge, but a list replaces the whole old list. Make a checkpoint first.",
    [],
    "videodraft call update_project --stdin",
    "wdi",
  ],
  [
    "set_project_favorite",
    "project",
    "Star a web project",
    "Marks a project as a favorite, or takes the mark away.",
    ["projects favorite"],
    "videodraft projects favorite <project_id>",
    "wi",
  ],
  [
    "delete_project",
    "project",
    "Delete a web project",
    "Deletes a project. Only when the person asks for it.",
    ["projects delete"],
    "videodraft projects delete <project_id>",
    "wdi",
  ],

  [
    "list_project_checkpoints",
    "versions",
    "List checkpoints",
    "Saved versions of a project.",
    ["checkpoint list"],
    "videodraft checkpoint list <project_id>",
    "r",
  ],
  [
    "get_project_checkpoint",
    "versions",
    "Read a checkpoint",
    "One saved version.",
    [],
    'videodraft call get_project_checkpoint --args \'{"project_id":"..."}\'',
    "r",
  ],
  [
    "create_project_checkpoint",
    "versions",
    "Save a checkpoint",
    "Saves the project as it is now, before a risky change.",
    ["checkpoint create"],
    'videodraft checkpoint create <project_id> --name "before edits"',
    "w",
  ],
  [
    "rename_project_checkpoint",
    "versions",
    "Rename a checkpoint",
    "Gives a saved version another name.",
    [],
    'videodraft call rename_project_checkpoint --args \'{"project_id":"..."}\'',
    "wi",
  ],
  [
    "restore_project_checkpoint",
    "versions",
    "Go back to a checkpoint",
    "Replaces the project with a saved version.",
    ["checkpoint restore"],
    "videodraft checkpoint restore <project_id> <version>",
    "wdi",
  ],
  [
    "delete_project_checkpoint",
    "versions",
    "Delete a checkpoint",
    "Deletes one saved version.",
    [],
    'videodraft call delete_project_checkpoint --args \'{"project_id":"..."}\'',
    "wdi",
  ],

  [
    "generate_storyboard_from_idea",
    "storyboard",
    "Idea to storyboard project",
    "Makes a web project with script, visual assets and storyboard from one idea. The pictures of the assets cost credits.",
    ["create"],
    'videodraft create "30-second launch video for a sleep ring" --ar 9:16',
    "wo$",
  ],
  [
    "generate_script_from_idea",
    "storyboard",
    "Idea to script project",
    "Makes a web project with only a script and stops there.",
    ["create"],
    'videodraft create "..." --script-only',
    "wo",
  ],
  [
    "generate_storyboard_from_media",
    "storyboard",
    "Footage to storyboard project",
    "Makes a web project from footage you already have.",
    [],
    "videodraft call generate_storyboard_from_media --args '{...}'",
    "wo",
  ],
  [
    "generate_shot_images",
    "storyboard",
    "Make all shot images",
    "Makes the pictures for every shot of a storyboard. Costs credits for each shot.",
    ["shots"],
    "videodraft shots <project_id> --grid --estimate",
    "wo$",
  ],
  [
    "generate_video_prompts",
    "storyboard",
    "Motion prompts for shots",
    "Suggests how each shot should move.",
    ["video-prompts"],
    "videodraft video-prompts <project_id>",
    "wo",
  ],
  [
    "list_shot_history",
    "storyboard",
    "Earlier pictures of a shot",
    "Older versions of a shot's picture.",
    [],
    'videodraft call list_shot_history --args \'{"project_id":"..."}\'',
    "r",
  ],

  [
    "list_visual_asset_history",
    "assets",
    "Earlier pictures of an asset",
    "Older versions of a visual asset's picture.",
    [],
    'videodraft call list_visual_asset_history --args \'{"project_id":"..."}\'',
    "r",
  ],
  [
    "generate_visual_asset_images",
    "assets",
    "Make asset pictures",
    "Makes pictures for a project's characters, products and places. Costs credits.",
    [],
    'videodraft call generate_visual_asset_images --args \'{"project_id":"..."}\'',
    "wo$",
  ],
  [
    "add_visual_assets",
    "assets",
    "Add assets",
    "Adds characters, products or places to a project.",
    [],
    'videodraft call add_visual_assets --args \'{"project_id":"..."}\'',
    "w",
  ],
  [
    "update_visual_asset",
    "assets",
    "Change an asset",
    "Changes a visual asset's name, description or picture.",
    [],
    'videodraft call update_visual_asset --args \'{"project_id":"..."}\'',
    "wdi",
  ],
  [
    "remove_visual_asset",
    "assets",
    "Remove an asset",
    "Takes a visual asset out of a project.",
    [],
    'videodraft call remove_visual_asset --args \'{"project_id":"..."}\'',
    "wdi",
  ],
  [
    "replace_asset_image",
    "assets",
    "Replace an asset's picture",
    "Puts another picture in place of an asset's current one.",
    [],
    'videodraft call replace_asset_image --args \'{"project_id":"..."}\'',
    "wdi",
  ],
  [
    "add_asset_reference_image",
    "assets",
    "Add a reference picture",
    "Adds one more reference picture to an asset.",
    [],
    'videodraft call add_asset_reference_image --args \'{"project_id":"..."}\'',
    "w",
  ],
  [
    "remove_asset_reference_image",
    "assets",
    "Remove a reference picture",
    "Takes a reference picture off an asset.",
    [],
    'videodraft call remove_asset_reference_image --args \'{"project_id":"..."}\'',
    "wdi",
  ],
  [
    "regenerate_visual_asset",
    "assets",
    "Make an asset again",
    "Makes a new picture for one asset. Costs credits.",
    [],
    'videodraft call regenerate_visual_asset --args \'{"project_id":"..."}\'',
    "wo$",
  ],

  [
    "set_project_style",
    "style",
    "Set the project's style",
    "Chooses the look for a whole project. A new custom style can cost credits.",
    [],
    'videodraft call set_project_style --args \'{"project_id":"..."}\'',
    "wo$",
  ],
  [
    "add_secondary_style",
    "style",
    "Add a second style",
    "Adds another look a project can use.",
    [],
    'videodraft call add_secondary_style --args \'{"project_id":"..."}\'',
    "w",
  ],
  [
    "set_scene_style",
    "style",
    "Set a scene's style",
    "Chooses the look of one scene.",
    [],
    'videodraft call set_scene_style --args \'{"project_id":"..."}\'',
    "wi",
  ],

  [
    "attach_media_to_shot",
    "timeline",
    "Place a clip on a shot",
    "Puts a finished clip or image on one shot of the timeline.",
    ["attach"],
    "videodraft attach <project_id> --scene 0 --shot 1 --media ./clip.mp4 --type video",
    "wi",
  ],
  [
    "attach_media_to_shots",
    "timeline",
    "Place several clips",
    "Puts clips or images on several shots at once.",
    [],
    'videodraft call attach_media_to_shots --args \'{"project_id":"..."}\'',
    "wi",
  ],
  [
    "add_timeline_clip",
    "timeline",
    "Add a clip",
    "Adds a clip to the web timeline.",
    [],
    'videodraft call add_timeline_clip --args \'{"project_id":"..."}\'',
    "w",
  ],
  [
    "remove_clip",
    "timeline",
    "Remove a clip",
    "Takes a clip off the web timeline.",
    [],
    'videodraft call remove_clip --args \'{"project_id":"..."}\'',
    "wdi",
  ],
  [
    "move_clip",
    "timeline",
    "Move a clip",
    "Moves a clip on the web timeline.",
    [],
    'videodraft call move_clip --args \'{"project_id":"..."}\'',
    "wi",
  ],
  [
    "reorder_clips",
    "timeline",
    "Reorder clips",
    "Changes the order of clips in a scene.",
    [],
    'videodraft call reorder_clips --args \'{"project_id":"..."}\'',
    "wi",
  ],
  [
    "reorder_scenes",
    "timeline",
    "Reorder scenes",
    "Changes the order of scenes.",
    [],
    'videodraft call reorder_scenes --args \'{"project_id":"..."}\'',
    "wi",
  ],
  [
    "set_clip_duration",
    "timeline",
    "Set a clip's length",
    "Makes a clip on the web timeline longer or shorter.",
    [],
    'videodraft call set_clip_duration --args \'{"project_id":"..."}\'',
    "wi",
  ],
  [
    "set_scene_duration",
    "timeline",
    "Set a scene's length",
    "Makes a scene longer or shorter.",
    [],
    'videodraft call set_scene_duration --args \'{"project_id":"..."}\'',
    "wi",
  ],
  [
    "set_background_music",
    "timeline",
    "Set the music",
    "Chooses the background music of a project and its volume.",
    ["generate music"],
    'videodraft generate music "warm pads" --attach <project_id>',
    "wi",
  ],

  [
    "produce_project",
    "production",
    "Produce a web project",
    "Builds voiceovers, captions and the timeline from a storyboard. Full-video mode also makes the clips and costs credits.",
    ["produce"],
    "videodraft produce <project_id>",
    "wo$",
  ],
  [
    "finalize_scene_videos",
    "production",
    "Put finished scene videos in",
    "Places finished full-video scenes on the timeline.",
    ["finalize"],
    "videodraft finalize <project_id>",
    "wi",
  ],
  [
    "export_video",
    "production",
    "Export a web project",
    "Renders the finished MP4 of a produced web project.",
    ["export"],
    "videodraft export <project_id> --download final.mp4",
    "w",
  ],
  [
    "check_export_status",
    "production",
    "Follow an export",
    "Says how an export is doing and returns the MP4.",
    ["export-status"],
    "videodraft export-status <export_id>",
    "wi",
  ],
];

function entry(row: Row): CatalogEntry {
  return {
    tool: row.tool,
    group: row.group,
    section: row.section,
    title: row.title,
    summary: row.summary,
    commands: row.commands,
    examples: row.examples,
    words: row.words,
    inputs: row.inputs,
    price: row.price,
    free: row.free,
    note: row.note,
    effects: fx(row.does),
  };
}

export const CATALOG: CatalogEntry[] = ROWS.map(entry).concat(
  WEB_ROWS.map(([tool, section, title, summary, commands, example, does]) => {
    const effects = fx(does);
    return {
      tool,
      group: "web" as const,
      section,
      title,
      summary,
      commands,
      examples: [example],
      words: "web project editor hosted storyboard scene",
      price: effects.spends
        ? tool === "generate_shot_images"
          ? ESTIMATE
          : "videodraft costs <model> (free)"
        : undefined,
      effects,
    };
  }),
);

// ------------------------------------------------------------- Tasks
// What people ask for, in their words. Several tasks can use one tool.

export const TASKS: CatalogTask[] = [
  {
    title: "Make an image from text",
    group: "generate",
    section: "image",
    tool: "generate_image",
    command:
      'videodraft generate image "<what to show>" --ar 16:9 --download ./media/',
    mcp: "generate_image {prompt, aspect_ratio}",
    words:
      "create picture photo illustration new text to image style art poster thumbnail banner wallpaper cover scene",
  },
  {
    title: "Edit an image",
    group: "generate",
    section: "image",
    tool: "generate_image",
    command:
      'videodraft generate image "<the change>" --ref <image> --download ./media/',
    mcp: "generate_image {prompt, reference_images: [image]}",
    words:
      "change modify retouch replace swap add remove object text color style restyle photo picture inpaint existing background",
  },
  {
    title: "Image that keeps a person, product or style",
    group: "generate",
    section: "image",
    tool: "generate_image",
    command:
      'videodraft generate image "the person from image 1 in a cafe" --ref ./person.png --download ./media/',
    mcp: "generate_image {prompt, reference_images}",
    words:
      "reference consistent same character face identity brand look match packshot",
  },
  {
    title: "Image with a transparent background",
    group: "generate",
    section: "image",
    tool: "generate_image",
    command:
      'videodraft generate image "<object>, product shot" --model nano-banana-3 --background transparent --download ./media/',
    mcp: 'generate_image {prompt, model: "nano-banana-3", background: "transparent"}',
    words: "new alpha png sticker generate no background isolated",
  },
  {
    title: "Make an animated GIF",
    group: "generate",
    section: "image",
    tool: "generate_image",
    command:
      'videodraft generate image "<motion>, seamless loop" --model gpt-image-2.6-flare --gif --download ./media/',
    mcp: 'generate_image {prompt, model: "gpt-image-2.6-flare", output_format: "gif"}',
    words: "gif loop sticker emoji animated reaction",
    fixedModel: true,
  },
  {
    title: "Logo or vector file (SVG)",
    group: "generate",
    section: "image",
    tool: "generate_image",
    command:
      'videodraft generate image "<logo idea>" --model recraft-v4 --download ./media/',
    mcp: 'generate_image {prompt, model: "recraft-v4"}',
    words: "svg vector logo icon scalable illustrator",
    fixedModel: true,
  },
  {
    title: "Make a video from text",
    group: "generate",
    section: "video",
    tool: "generate_video",
    command:
      'videodraft generate video "<scene and movement>" --duration 6 --download ./media/',
    mcp: "generate_video {prompt, duration_seconds}",
    words:
      "create clip movie footage new text to video scene shot speech dialogue sound style commercial ad trailer teaser shape",
  },
  {
    title: "Turn an image into a video",
    group: "generate",
    section: "video",
    tool: "generate_video",
    command:
      'videodraft generate video "<what moves>" --start-image <image> --download ./media/',
    mcp: "generate_video {prompt, start_image_url}",
    words:
      "image to video picture photo first frame start frame bring to life move still animate",
  },
  {
    title: "Video between two pictures",
    group: "generate",
    section: "video",
    tool: "generate_video",
    command:
      'videodraft generate video "<how it changes>" --start-image <first> --end-image <last> --download ./media/',
    mcp: "generate_video {prompt, start_image_url, end_image_url}",
    words: "first last frame transition morph end frame start and end",
  },
  {
    title: "Video that keeps a person, product or place",
    group: "generate",
    section: "video",
    tool: "generate_video",
    command:
      'videodraft generate video "the car from image 1 on a coast road" --model seedance-2.6 --ref ./car.png --download ./media/',
    mcp: "generate_video {prompt, reference_images}",
    words:
      "reference consistent same character identity brand style references",
  },
  {
    title: "Edit a video",
    group: "generate",
    section: "video",
    tool: "edit_video",
    command: 'videodraft edit video <video> "<the change>" --download ./media/',
    mcp: "edit_video {video_url, prompt}",
    words:
      "change modify replace swap add remove object person text color style restyle look relight existing footage clip video to video alter weather sky night day background",
  },
  {
    title: "Edit a whole video of up to 45 seconds",
    group: "generate",
    section: "video",
    tool: "generate_video",
    command:
      'videodraft generate video "<the change>" --model happy-wan --source-video <video> --video-task edit --download ./media/',
    mcp: 'generate_video {prompt, model: "happy-wan", video_url, video_task: "edit"}',
    words: "long source whole clip edit change happywan muse",
  },
  {
    title: "Turn a video vertical or square",
    group: "generate",
    section: "video",
    tool: "generate_video",
    command:
      'videodraft generate video "Same scene, framed for a vertical screen" --model muse-video-2 --source-video <video> --video-task edit --ar 9:16 --download ./media/',
    mcp: 'generate_video {prompt, model: "muse-video-2", video_url, video_task: "edit", aspect_ratio: "9:16"}',
    words:
      "reframe crop shape aspect ratio format portrait landscape 16:9 1:1 phone resize",
    fixedModel: true,
    note: "This makes new frames for the new shape. Cropping in a video editor is free.",
  },
  {
    title: "Make a video longer",
    group: "generate",
    section: "video",
    tool: "generate_video",
    command:
      'videodraft generate video "<what happens next>" --source-video <video> --extend --duration 6 --download ./media/',
    mcp: 'generate_video {prompt, video_url, video_task: "extend", duration_seconds}',
    words: "extend continue extension longer next seconds prolong lengthen",
  },
  {
    title: "Give a picture the movement of a video",
    group: "generate",
    section: "video",
    tool: "generate_motion_control_video",
    command:
      "videodraft edit motion <image> --motion-video <video> --download ./media/",
    mcp: "generate_motion_control_video {model, image_url, motion_video_url}",
    words:
      "motion transfer dance copy movement person character perform control",
  },
  {
    title: "A person talks to camera",
    group: "generate",
    section: "avatar",
    tool: "generate_veed_fabric_video",
    command:
      'videodraft avatar fabric <portrait> --text "<speech>" --download ./media/',
    mcp: "generate_veed_fabric_video {image_url, text}",
    words:
      "talking head presenter spokesperson avatar speak photo lip sync ugc",
  },
  {
    title: "A character speaks inside a scene",
    group: "generate",
    section: "video",
    tool: "generate_video",
    command:
      "videodraft generate video \"In a busy kitchen the chef laughs and says: 'Taste this.'\" --duration 6 --download ./media/",
    mcp: "generate_video {prompt with the line in quotes}",
    words: "dialogue line talk say speech scene film actor voice native",
  },
  {
    title: "New speech on existing footage",
    group: "generate",
    section: "avatar",
    tool: "generate_sync_lipsync_video",
    command:
      "videodraft avatar lipsync <video> --audio <audio> --download ./media/",
    mcp: "generate_sync_lipsync_video {video_url, audio_url}",
    words: "redub re-sync lips match audio replace voice dub mouth",
  },
  {
    title: "3D model from a picture",
    group: "generate",
    section: "3d",
    tool: "generate_3d",
    command: "videodraft generate 3d --ref <image> --download",
    mcp: 'generate_3d {model: "meshy-7", input_mode: "image", image_url}',
    words: "turn photo image into 3d mesh glb object",
  },
  {
    title: "Final frames from a Blender file",
    group: "gpu",
    section: "render",
    tool: "cloud_render_submit",
    command: "videodraft render blender <scene.blend> --frames 1-240",
    mcp: "cloud_render_upload_scene, cloud_render_finalize_scene, then cloud_render_submit",
    words: "render blend animation gpu cycles eevee scene farm cloud fast",
  },
  {
    title: "A long Blender render, finished sooner",
    group: "gpu",
    section: "render",
    tool: "cloud_render_submit",
    command:
      "videodraft render blender <scene.blend> --frames 1-2400 --machines 4",
    mcp: "cloud_render_submit {scene_sha, start, end, machines: 4}",
    words: "render deadline several machines parallel faster split range",
  },
  {
    title: "What a Blender render will cost",
    group: "gpu",
    section: "render",
    tool: "cloud_render_submit",
    command: "videodraft render blender <scene.blend> --frames 1-240 --test",
    mcp: "cloud_render_prices, or cloud_render_submit with 3 frames",
    words: "estimate price time test render quote how long",
  },
  {
    title: "Build a Blender scene with scripts on a GPU machine",
    group: "gpu",
    section: "session",
    tool: "cloud_session",
    command:
      "videodraft render session start --name <project> --idle-minutes 5 --no-wait",
    mcp: 'cloud_session {action: "start", name, idle_minutes: 5}',
    words:
      "gpu machine rent remote python script look-dev proofs stills workstation session",
  },
  {
    title: "See your GPU machines",
    group: "gpu",
    section: "session",
    tool: "cloud_session",
    command: "videodraft render session list",
    mcp: 'cloud_session {action: "list"}',
    words: "which sessions are running paused list status",
    free: true,
  },
  {
    title: "Stop a GPU machine and keep its files",
    group: "gpu",
    section: "session",
    tool: "cloud_session",
    command: "videodraft render session release <name>",
    mcp: 'cloud_session {action: "release", session}',
    words: "session end finish release give back shut down turn off done",
    free: true,
    note: "Its files stay for 30 days. Use pause instead to go on with it later.",
  },
  {
    title: "Get files from a GPU machine",
    group: "gpu",
    section: "session",
    tool: "cloud_session_files",
    command: "videodraft render session pull <name> <folder> --out ./media/",
    mcp: 'cloud_session_files {action: "urls", session, paths}',
    words: "session download pull results stills fetch",
  },
  {
    title: "Find an old file in Drive",
    group: "drive",
    section: "files",
    tool: "drive_browse",
    command: 'videodraft drive find "<part of the name>"',
    mcp: 'drive_browse {action: "find", query}',
    words: "search old file where is folder lost my files",
  },
  {
    title: "Back up a folder to Drive",
    group: "drive",
    section: "files",
    tool: "drive_upload",
    command: "videodraft drive push <folder> --to <Drive folder>",
    mcp: 'drive_upload {action: "plan", files}, PUT the bytes, then {action: "commit", files}',
    words: "backup save store upload keep project folder files",
  },
  {
    title: "Delete a file from Drive",
    group: "drive",
    section: "files",
    tool: "drive_files",
    command: 'videodraft drive rm "<path in Drive>"',
    mcp: 'drive_files {action: "trash", path}',
    words: "remove trash delete throw away folder",
  },
  {
    title: "See older versions of a file in Drive",
    group: "drive",
    section: "files",
    tool: "drive_browse",
    command: 'videodraft drive versions "<path in Drive>"',
    mcp: 'drive_browse {action: "versions", path}',
    words: "old version history previous earlier list",
  },
  {
    title: "Get a folder or file from Drive",
    group: "drive",
    section: "files",
    tool: "drive_download",
    command: 'videodraft drive pull "<path in Drive>" --out <folder>',
    mcp: "drive_download {path}",
    words: "download fetch copy pull to this computer",
  },
  {
    title: "Share a file from Drive",
    group: "drive",
    section: "files",
    command: 'videodraft drive share "<path in Drive>"',
    words: "send link give access invite people folder",
    note: "Opens it on the web, where sharing is managed.",
  },
  {
    title: "Bring back a deleted file in Drive",
    group: "drive",
    section: "files",
    tool: "drive_files",
    command: "videodraft drive restore <id from drive ls --trash>",
    mcp: 'drive_browse {action: "trash_list"}, then drive_files {action: "restore", id}',
    words: "restore undo undelete recover trash",
  },
  {
    title: "Find something I generated before",
    group: "library",
    section: "history",
    tool: "list_recent_generations",
    command: "videodraft generations --type image",
    mcp: "list_recent_generations {type}",
    words:
      "old earlier last week yesterday previous image video made before history find",
  },
  {
    title: "Make it again with the same settings",
    group: "library",
    section: "history",
    tool: "get_generation",
    command: "videodraft generation <generation_id> --json",
    mcp: "get_generation {generation_id}",
    words: "same prompt settings recipe repeat reuse variation again",
  },
  {
    title: "Find free stock footage or photos (b-roll)",
    group: "library",
    section: "stock",
    tool: "search_stock_media",
    command: 'videodraft stock search "<what to see>" --orientation landscape',
    mcp: "search_stock_media {query}, then import_stock_media {ref}",
    words: "b-roll broll stock photo clip establishing free no credits",
  },
  {
    title: "Download a video from a website",
    group: "library",
    section: "stock",
    command: "videodraft skills show library download",
    words: "youtube instagram tiktok x save get link url online",
    note: "VideoDraft has no downloader of its own. The guide says how to do it with yt-dlp on this computer.",
  },
  {
    title: "Queue a message for an agent",
    group: "agents",
    section: "tasks",
    command: 'videodraft agent send <chat> "<message>" --queue',
    words:
      "later after waits until answer ends line next existing running chat separate work",
    note: "It waits until the running answer ends. What waits: videodraft agent queue <chat>",
  },
  {
    title: "Find the chat that waits for an approval",
    group: "agents",
    section: "tasks",
    command: "videodraft agent list",
    words:
      "approve action pending permission card allow confirm yes question answer needs you blocked decide",
    note: "The list says which chat waits. This answers it: videodraft agent answer <chat> <ask>. Or the person does, in VideoDraft, and on that Mac this opens the chat: videodraft agent show <chat>",
  },
  {
    title: "Open or edit a project in the editor (.vdproject)",
    group: "account",
    section: "help",
    command: "videodraft skills show editor",
    words:
      "open edit vdproject local mac file path timeline video native existing film cut",
    note: "This is free, in the VideoDraft editor on a Mac. Open the exact file: project_manage with operation project, action open and its path.",
  },
  {
    title: "Make a new project in the editor (.vdproject)",
    group: "account",
    section: "help",
    command: "videodraft skills show editor",
    words: "create start new video film local mac timeline native vdproject",
    note: "This is free, in the VideoDraft editor on a Mac. project_manage with action create takes name, fps, aspectRatio and quality. It chooses the folder, and the answer names it.",
  },
  {
    title: "Cut, trim or join videos",
    group: "account",
    section: "help",
    command: "videodraft skills show editor",
    words:
      "shorten split merge combine remove silence pauses seconds together timeline assemble export mix editor",
    note: "This is free, in the VideoDraft editor on a Mac.",
  },
  {
    title: "Add captions or subtitles to a video",
    group: "account",
    section: "help",
    command: "videodraft skills show editor",
    words: "burn in text srt vtt title speech editor",
    note: "This is free, in the VideoDraft editor on a Mac.",
  },
  {
    title: "Which video model fits",
    group: "models",
    section: "catalog",
    tool: "list_available_video_models",
    command: "videodraft models video",
    mcp: "list_available_video_models",
    words: "best model choose compare limits longest cheapest which clip",
  },
  {
    title: "Which image model fits",
    group: "models",
    section: "catalog",
    tool: "list_available_image_models",
    command: "videodraft models image",
    mcp: "list_available_image_models",
    words: "best model choose compare limits cheapest which picture text",
  },
];

// ------------------------------------------------------------- Models people name

export interface NamedModel {
  id: string;
  /** How people write it, lower case, without punctuation. */
  names: string[];
  kind: "image" | "video" | "motion" | "avatar" | "music" | "audio" | "3d";
  /** Also continues an existing clip (`generate video --extend`). */
  extends?: boolean;
  /** The id that edits an existing video, and the command that takes it. */
  edit?: { id: string; via: "edit video" | "generate video" };
}

/**
 * Model names a search understands. Only for putting the right `--model` into a
 * found command. The live catalog (`videodraft models …`) is the full list.
 * tests/tool-catalog.test.ts checks every id and edit route against it.
 */
export const NAMED_MODELS: NamedModel[] = [
  {
    id: "nano-banana-3",
    names: ["nano banana 3", "nano banana"],
    kind: "image",
  },
  { id: "nano-banana-2.1", names: ["nano banana 2.1"], kind: "image" },
  { id: "nano-banana-pro", names: ["nano banana pro"], kind: "image" },
  {
    id: "nano-banana-2-lite",
    names: ["nano banana 2 lite", "nano banana lite"],
    kind: "image",
  },
  {
    id: "gpt-image-2.6-flare",
    names: ["gpt image 2.6 flare", "gpt image 2.6", "gpt image"],
    kind: "image",
  },
  {
    id: "gpt-image-2.6-sunburst",
    names: ["gpt image 2.6 sunburst", "sunburst"],
    kind: "image",
  },
  { id: "muse-image-2", names: ["muse image 2", "muse image"], kind: "image" },
  { id: "seedream-v5.5", names: ["seedream 5.5", "seedream"], kind: "image" },
  { id: "flux-3-image", names: ["flux 3 image"], kind: "image" },
  { id: "recraft-v4", names: ["recraft v4", "recraft"], kind: "image" },
  {
    id: "ideogram-v4.6",
    names: ["ideogram 4.6", "ideogram v4.6", "ideogram"],
    kind: "image",
  },
  {
    id: "gemini-omni-1.2-flash",
    names: [
      "gemini omni 1.2 flash",
      "gemini omni flash",
      "gemini omni",
      "gemini",
      "omni",
    ],
    kind: "video",
    extends: true,
    edit: { id: "gemini-omni-1.2-flash", via: "edit video" },
  },
  { id: "google-veo3.1", names: ["veo 3.1", "veo"], kind: "video" },
  {
    id: "kling-4.5-preview",
    names: ["kling 4.5 preview", "kling 4.5", "kling"],
    kind: "video",
  },
  {
    id: "kling-4.0",
    names: ["kling 4.0", "kling 4"],
    kind: "video",
    edit: { id: "kling-4.0-video-edit", via: "edit video" },
  },
  {
    id: "kling-4.0-flash",
    names: ["kling 4.0 flash", "kling 4 flash"],
    kind: "video",
    edit: { id: "kling-4.0-flash-video-edit", via: "edit video" },
  },
  { id: "kling-3.0", names: ["kling 3.0", "kling 3"], kind: "video" },
  {
    id: "kling-o3",
    names: ["kling o3"],
    kind: "video",
    edit: { id: "kling-o3-video-ref-edit", via: "edit video" },
  },
  { id: "seedance-2.6", names: ["seedance 2.6", "seedance"], kind: "video" },
  {
    id: "seedance-2.6-flash",
    names: ["seedance 2.6 flash", "seedance flash"],
    kind: "video",
  },
  { id: "seedance-2.5", names: ["seedance 2.5"], kind: "video" },
  { id: "seedance-2", names: ["seedance 2.0", "seedance 2"], kind: "video" },
  {
    id: "happy-wan",
    names: ["happy wan", "happywan"],
    kind: "video",
    extends: true,
    edit: { id: "happy-wan", via: "generate video" },
  },
  {
    id: "happy-wan-prime",
    names: ["happy wan prime", "happywan prime", "happywanprime"],
    kind: "video",
    extends: true,
    edit: { id: "happy-wan-prime", via: "generate video" },
  },
  {
    id: "muse-video-2",
    names: ["muse video 2", "muse video", "muse"],
    kind: "video",
    extends: true,
    edit: { id: "muse-video-2", via: "generate video" },
  },
  {
    id: "happy-horse",
    names: ["happy horse", "happyhorse"],
    kind: "video",
    edit: { id: "happy-horse-video-edit", via: "edit video" },
  },
  {
    id: "grok-imagine-video-1.5",
    names: ["grok imagine video", "grok imagine", "grok video", "grok"],
    kind: "video",
    edit: { id: "grok-imagine-video-edit", via: "edit video" },
  },
  { id: "wan-3.0", names: ["wan 3.0", "wan 3", "wan"], kind: "video" },
  { id: "flux-3.1", names: ["flux 3.1", "flux video", "flux"], kind: "video" },
  { id: "pixverse-v7", names: ["pixverse v7", "pixverse"], kind: "video" },
  { id: "magi-2", names: ["magi 2", "magi"], kind: "video" },
  { id: "minimax-h3-max", names: ["minimax h3 max", "h3 max"], kind: "video" },
  { id: "minimax-h3", names: ["minimax h3", "minimax"], kind: "video" },
  {
    id: "kling-v3-motion-control",
    names: ["kling v3 motion control", "kling motion control"],
    kind: "motion",
  },
  { id: "genjutsu", names: ["genjutsu"], kind: "motion" },
  { id: "lyria-4", names: ["lyria 4", "lyria"], kind: "music" },
  { id: "elevenlabs-music-v2.5", names: ["elevenlabs music"], kind: "music" },
  { id: "meshy-7", names: ["meshy 7.5", "meshy"], kind: "3d" },
  { id: "tripo-h3.1", names: ["tripo h3.1", "tripo"], kind: "3d" },
  { id: "seed3d-3.0", names: ["seed3d 3.0", "seed3d", "seed 3d"], kind: "3d" },
];

/** Models that edit an existing clip through `generate video`, not `edit video`. */
export function editsThroughGenerate(): NamedModel[] {
  return NAMED_MODELS.filter(
    (model) => model.edit !== undefined && model.edit.via === "generate video",
  );
}

/** The exact command that edits a clip with one model. */
export function editCommand(
  model: string,
  via: "edit video" | "generate video",
): string {
  return via === "generate video"
    ? `videodraft generate video "<the change>" --model ${model} --source-video <video> --video-task edit`
    : `videodraft edit video <video> "<the change>" --model ${model}`;
}
