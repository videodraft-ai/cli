/**
 * Finding things in the registry: groups, one group, one tool, or by task.
 *
 * Pure functions over the data in registry.ts, which callers pass in. Type-only
 * imports, for the same reason as there: the web app bundles this file too.
 */

import type {
  CatalogEntry,
  CatalogTask,
  NamedModel,
  ToolGroup,
} from "./registry.js";

export interface CatalogData {
  groups: ToolGroup[];
  entries: CatalogEntry[];
  tasks: CatalogTask[];
  models: NamedModel[];
}

export interface FoundTool {
  title: string;
  /** Ready to adapt. Placeholders are in <angle brackets>. */
  command: string;
  tool?: string;
  /** The same through MCP. */
  mcp?: string;
  group: string;
  section: string;
  summary: string;
  price?: string;
  /** The recommended command can cost credits. */
  spends: boolean;
  destructive: boolean;
  /** What to know before running it, for a task that needs it. */
  note?: string;
  /** A model the person named, already put into the command. */
  model?: string;
  score: number;
}

const STOP =
  " a an the my your our i we you it its this that these those with without of and or to for from in on at by is are be do does can could would should want need please me us some any into so as how what when just let lets get got using use used via videodraft ai have many turn done finished there here now like give over up see show ";

/** Lower case, letters, digits and dots only; other characters become spaces. */
export function plainWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9.]+/g, " ")
    .replace(/\.(?![0-9])/g, " ")
    .replace(/(^|[^0-9])\./g, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
}

function stem(text: string): string {
  let word = text;
  if (word.length > 4 && /ies$/.test(word)) word = `${word.slice(0, -3)}y`;
  else if (word.length > 3 && /[^s]s$/.test(word)) word = word.slice(0, -1);
  if (word.length > 5 && /ing$/.test(word))
    return word.slice(0, -3).replace(/([b-df-hj-np-tv-z])\1$/, "$1");
  if (word.length > 4 && /ed$/.test(word)) return word.slice(0, -2);
  if (word.length > 6 && /er$/.test(word)) return word.slice(0, -2);
  return word;
}

function dropE(word: string): string {
  return word.length > 3 && /e$/.test(word) ? word.slice(0, -1) : word;
}

/** Turns of phrase, replaced before single words are looked at. */
const PHRASES: [RegExp, string][] = [
  // A file's name says nothing, its kind does.
  [/\S+\.vdproject\b/g, " vdproject "],
  [/\S+\.(mp4|mov|m4v|webm|mkv)\b/g, " video "],
  [/\S+\.(png|jpe?g|webp|heic)\b/g, " image "],
  [/\S+\.(mp3|wav|m4a|aac)\b/g, " audio "],
  [/\S+\.blend\b/g, " blender scene "],
  [/\bmusic videos?\b/g, " video "],
  [/\blook(s|ing|ed)? (for|at|up|into|through)\b/g, " find "],
  [/\blook(s|ing|ed)?\b(?!-)/g, " style "],
  [/\bmake (.*?)\bsound like\b/g, "$1 edit voice "],
  [/\b(text to speech|voice[ -]overs?)\b/g, " voiceover "],
  // "Is my video ready?"
  [
    /^((is|are|did|has|have|check) .*)\b(ready|done|finish|finished|complete|completed)\b/,
    "$1 status ",
  ],
  [/\bin (the|my|your) background\b/g, " "],
  [/\b(get rid of|take out)\b/g, " remove "],
  [/\btake (.{2,40}?) (out|away|off)\b/g, " remove $1 "],
  [/\bcut (.{2,40}? )?out\b/g, " cutout $1 "],
  [/\bback(s|ed|ing)? ?up\b/g, " backup "],
  [
    /\b(remove|delete|erase)( (?:the|its|this|that|my|a))?( \w+)? background\b/g,
    "$3 cutout background ",
  ],
  [/\b\d+ ?fps\b/g, " fps "],
  [/\b(slow(s|ed|ing)? down|slow-?mo)\b/g, " slow motion "],
  [/\b(another( \d+)?|\d+ more) (seconds?|secs?)\b/g, " longer "],
  [/\b\d+[ -]?(s|secs?|seconds?)\b/g, " "],
  [/\b\d{1,2} ?[:x] ?\d{1,2}\b/g, " shape "],
  [/\bout loud\b/g, " aloud "],
  [/\b(log|sign)(g?ing|g?ed)? ?(in|on)(to)?\b/g, " login "],
  [/\b(log|sign)(g?ing|g?ed)? ?out\b/g, " logout "],
  [/\b(turn|switch|shut)(s|ed|ing)? (\w+ )?off\b/g, " stop "],
  [/\b(3|three)[ -]?d\b/g, " 3d "],
];

/** Everyday words and the one word the registry's texts are compared by. */
const SAME: Record<string, string> = {};
(
  [
    [
      "image",
      "picture photo pic photograph selfie drawing painting illustration jpg jpeg",
    ],
    ["video", "clip movie footage film reel mp4 mov"],
    ["audio", "recording mp3 wav"],
    ["music", "song soundtrack"],
    ["cost", "price pricing expensive estimate quote"],
    ["blender", "blend"],
    ["3d", "glb gltf mesh"],
    ["make", "create generate design produce build compose"],
    ["edit", "modify change alter convert transform replace swap"],
    ["remove", "erase"],
    ["add", "insert"],
    ["upscale", "enlarge sharpen enhance bigger larger"],
    ["move", "walk fly wave jump"],
    ["old", "older"],
    ["talk", "speak say"],
    ["download", "rip grab"],
    ["voiceover", "narration narrator narrate tts"],
    ["find", "search locate picks"],
    [
      "style",
      "restyle stylize claymation anime cartoon watercolor watercolour sketch drawn painted painterly comic vintage retro noir pixelated stopmotion",
    ],
    ["shape", "vertical square landscape horizontal widescreen reframe crop"],
    ["longer", "extend extension continue lengthen prolong"],
    ["caption", "subtitle"],
    ["join", "merge combine stitch concatenate"],
    ["trim", "cut shorten split"],
    ["translate", "translation"],
    [
      "language",
      "english spanish german french italian portuguese hindi japanese korean chinese arabic russian turkish polish dutch",
    ],
    ["approve", "approval approvals confirm confirmation"],
    ["website", "youtube instagram tiktok facebook vimeo linkedin twitter"],
  ] as [string, string][]
).forEach(([word, others]) => {
  others.split(" ").forEach((other) => {
    SAME[other] = word;
  });
});

/** Lower case, with the turns of phrase replaced. */
function phrased(text: string): string {
  return PHRASES.reduce(
    (plain, [from, to]) => plain.replace(from, to),
    text.toLowerCase(),
  );
}

function tokens(text: string): string[] {
  const out: string[] = [];
  plainWords(phrased(text))
    .split(" ")
    .forEach((word) => {
      if (!word || STOP.indexOf(` ${word} `) !== -1) return;
      const base = stem(word);
      const token = dropE(SAME[word] ?? SAME[base] ?? SAME[`${base}e`] ?? base);
      if (token && out.indexOf(token) === -1) out.push(token);
    });
  return out;
}

// ---------------------------------------------------------------- Sources
// "Make this video look old" changes a clip someone has. "Make a video of an old
// town" makes a new one. The same words, so the difference has to be read.

type Medium = "video" | "image" | "audio";

const MEDIUM: Record<string, Medium> = {};
(
  [
    ["video", "video videos clip clips footage movie film reel"],
    [
      "image",
      "image images picture pictures photo photos pic photograph selfie portrait drawing sketch painting screenshot",
    ],
    ["audio", "audio recording recordings voice song track speech"],
  ] as [Medium, string][]
).forEach(([medium, nouns]) => {
  nouns.split(" ").forEach((noun) => {
    MEDIUM[noun] = medium;
  });
});

const has = (list: string, word: string | undefined) =>
  word !== undefined && ` ${list} `.indexOf(` ${word} `) !== -1;

const OWN =
  "this that these those my our his her their the its original existing old";
/** Where the words about one thing end. */
const BREAK =
  "a an in on of to for from with and or into like as by at is are so who where which make talk say move";
/** "Turn a photo into …", "text on a picture": there is one already. */
const BEFORE_SOURCE =
  "turn convert transform animate edit change extend continue translate dub upscale restyle from of in on";
/** "Make a photo talk". */
const AFTER_SOURCE =
  "talk speak sing say move dance longer shorter vertical square bigger larger smaller brighter sharper louder to";

/** What the person already has, as far as the words say it. */
function sourcesIn(text: string): Medium[] {
  const found: Medium[] = [];
  const add = (medium: Medium | undefined) => {
    if (medium && found.indexOf(medium) === -1) found.push(medium);
  };
  const plain = text.toLowerCase();
  if (/\.(mp4|mov|m4v|webm|mkv)\b/.test(plain)) add("video");
  if (/\.(png|jpe?g|webp|heic)\b/.test(plain)) add("image");
  if (/\.(mp3|wav|m4a|aac)\b/.test(plain)) add("audio");
  const words = plainWords(text).split(" ");
  words.forEach((word, i) => {
    const before = words[i - 1];
    // "Music for my film" is about the music.
    if (before === "for") return;
    if (has(OWN, word)) {
      for (let j = i + 1; j < Math.min(words.length, i + 5); j += 1) {
        if (has(BREAK, words[j])) return;
        // "My travel video", "my voice recording": the last noun is the thing.
        if (MEDIUM[words[j]!] && !MEDIUM[words[j + 1] ?? ""]) {
          add(MEDIUM[words[j]!]);
          return;
        }
      }
    } else if (word === "a" || word === "an" || word === "one") {
      for (let j = i + 1; j < Math.min(words.length, i + 4); j += 1) {
        if (has(BREAK, words[j])) return;
        if (!MEDIUM[words[j]!]) continue;
        if (has(BEFORE_SOURCE, before) || has(AFTER_SOURCE, words[j + 1]))
          add(MEDIUM[words[j]!]);
        return;
      }
    } else if (
      MEDIUM[word] &&
      ((has("from in on", before) && !has("to into", words[i + 1])) ||
        has("to into", words[i + 1]))
    )
      add(MEDIUM[word]);
  });
  return found;
}

/** What a command starts from, read from its placeholders and file names. */
function takenBy(command: string): Medium[] {
  const input = command.replace(/--(download|out|output) \S+/g, " ");
  const taken: Medium[] = [];
  if (/<video>|\.(mp4|mov)\b/.test(input)) taken.push("video");
  if (/<(image|portrait|first)>|\.(png|jpg)\b/.test(input)) taken.push("image");
  if (/<audio>|\.(wav|mp3)\b/.test(input)) taken.push("audio");
  return taken;
}

/** The model a text names, preferring the longest name: "happywan prime" over "happywan". */
export function namedModel(
  text: string,
  models: NamedModel[],
): { model: NamedModel; name: string } | undefined {
  const plain = ` ${plainWords(text.replace(/-/g, " "))} `;
  let best: { model: NamedModel; name: string } | undefined;
  models.forEach((model) => {
    model.names
      .concat(plainWords(model.id.replace(/-/g, " ")))
      .forEach((name) => {
        if (plain.indexOf(` ${name} `) === -1) return;
        if (!best || name.length > best.name.length) best = { model, name };
      });
  });
  return best;
}

interface Doc {
  title: string[];
  words: string[];
  rest: string[];
  task?: CatalogTask;
  entry?: CatalogEntry;
}

/** The registry never changes while the program runs, so its words are read once. */
let built: { data: CatalogData; docs: Doc[] } | undefined;

function docsOf(data: CatalogData): Doc[] {
  if (built?.data !== data) built = { data, docs: buildDocs(data) };
  return built.docs;
}

function buildDocs(data: CatalogData): Doc[] {
  const docs: Doc[] = data.tasks.map((task) => ({
    title: tokens(task.title),
    // Without where the result goes: every command can save its file.
    words: tokens(
      `${task.words} ${task.command.replace(/"[^"]*"|<[^>]*>|--(download|out) \S+|skills show \S+/g, " ")}`,
    ),
    rest: tokens((task.mcp ?? "").replace(/\{[^}]*\}/g, " ")),
    task,
    entry: data.entries.filter(
      (entry) => entry.tool !== undefined && entry.tool === task.tool,
    )[0],
  }));
  data.entries.forEach((entry) => {
    const group = data.groups.filter((g) => g.id === entry.group)[0];
    const section = group?.sections.filter((s) => s.id === entry.section)[0];
    docs.push({
      title: tokens(entry.title),
      words: tokens(
        `${entry.words} ${entry.commands.join(" ")} ${(entry.tool ?? "").replace(/_/g, " ")}`,
      ),
      rest: tokens(
        `${entry.summary} ${group?.title ?? ""} ${section?.title ?? ""}`,
      ),
      entry,
    });
  });
  return docs;
}

/** Which models a command takes. Undefined: it takes none. */
function modelRoute(doc: Doc):
  | {
      kinds: NamedModel["kind"][];
      edit?: "edit video" | "generate video";
      extend?: boolean;
    }
  | undefined {
  const command =
    doc.task?.command ??
    (doc.entry ? `videodraft ${doc.entry.commands[0] ?? ""} ` : "");
  if (/--video-task edit/.test(command))
    return { kinds: ["video"], edit: "generate video" };
  if (/^videodraft edit video/.test(command))
    return { kinds: ["video"], edit: "edit video" };
  if (/ --extend\b/.test(command)) return { kinds: ["video"], extend: true };
  if (/^videodraft edit motion/.test(command)) return { kinds: ["motion"] };
  if (/^videodraft generate image/.test(command)) return { kinds: ["image"] };
  if (/^videodraft generate video/.test(command)) return { kinds: ["video"] };
  if (/^videodraft generate music/.test(command)) return { kinds: ["music"] };
  if (/^videodraft generate 3d/.test(command)) return { kinds: ["3d"] };
  return undefined;
}

function withModel(command: string, id: string): string {
  if (/--model \S+/.test(command))
    return command.replace(/--model \S+/, `--model ${id}`);
  // Put it before the first option, after the texts and files.
  const at = command.indexOf(" --");
  return at === -1
    ? `${command} --model ${id}`
    : `${command.slice(0, at)} --model ${id}${command.slice(at)}`;
}

const PRICE_TYPE: Record<string, string | undefined> = {
  image: "image",
  video: "video",
  motion: "video",
  avatar: "video",
};

/** Of an entry's examples, the one closest to what was asked. */
function closestExample(
  examples: string[],
  wanted: string[],
  sources: Medium[],
): string {
  let best = examples[0] ?? "";
  let most = 0;
  examples.forEach((example) => {
    const words = tokens(example);
    const count =
      wanted.filter((word) => words.indexOf(word) !== -1).length +
      (takenBy(example).some((medium) => sources.indexOf(medium) !== -1)
        ? 1.5
        : 0);
    if (count > most) {
      most = count;
      best = example;
    }
  });
  return best;
}

/** Words that say outright that something existing is to be changed. */
const EDIT_WORDS = tokens("edit replace remove relight swap");
/** Words that say it only next to something the person has. */
const CHANGE =
  /\b(makes?|turn|give|put|adds?|insert|set|replace|remove|erase|swap|get rid|fix|want|should|version|look)\b/;
/** Work with a command of its own. "Make it longer" is not an edit. */
const OPERATIONS = tokens(
  "longer shape upscale caption trim join translate dub voice cutout fps slow motion move dance talk sing lips 3d silence language",
);
const FETCH =
  /\b(download|save|rip|grab|get|pull|copy|import|fetch|link|url)\b/;
/** A question about what there is, not work to do. */
const ASKS =
  /^(please |can you |could you |i want to |i need to )*(find|show|list|see|search|which|what|whats|where|wheres|who|when|check|is|are|am|did|does|how (much|many|long|big))\b|\bmy (saved|last|latest|recent|earlier|previous|uploaded)\b|\bi (used|made|generated|uploaded)\b/;

/** A word of the question and how much it counts. */
interface Wanted {
  words: string[];
  weights: number[];
  sources: Medium[];
  /** Something the person has is to become different. */
  edits: boolean;
}

function readQuery(text: string): Wanted {
  const sources = sourcesIn(text);
  // "A picture of my dog" needs a photo of that dog.
  const subject =
    sources.length === 0 && /\b(of|with) (my|our) \w/.test(text.toLowerCase());
  const seen =
    sources.indexOf("video") !== -1 || sources.indexOf("image") !== -1;
  const plain = plainWords(phrased(text));
  // What it is for counts less than what it is.
  const purpose = plain.indexOf(" for ");
  const main = tokens(purpose > 0 ? plain.slice(0, purpose) : plain);
  let words = tokens(plain);
  const styled = words.indexOf("styl") !== -1;
  const changes =
    seen &&
    (styled ||
      (CHANGE.test(plain) &&
        !words.some((word) => OPERATIONS.indexOf(word) !== -1)));
  const weights: Record<string, number> = {};
  words.forEach((word) => {
    weights[word] = main.length > 0 && main.indexOf(word) === -1 ? 0.5 : 1;
  });
  // Without a wish to fetch something, "a TikTok video" is only a kind of video.
  if (!FETCH.test(plain)) words = words.filter((word) => word !== "websit");
  if (sources.length > 0) {
    // "Make" about something that exists is a change, not something new.
    words = words.filter((word) => word !== "mak" && word !== "version");
    if (changes && words.indexOf("edit") === -1) {
      words.push("edit");
      weights.edit = styled ? 1 : 0.6;
    }
    if (styled) weights.styl = 0.5;
  } else if (subject) {
    words.push("referenc");
    sources.push("image");
  } else if (
    words.indexOf("mak") === -1 &&
    /^(an? |some |\d+ |\S+ of )/.test(text.trim().toLowerCase())
  ) {
    // "A picture of a castle" is a wish for one.
    words.push("mak");
    weights.mak = 0.6;
  }
  return {
    words,
    weights: words.map((word) => weights[word] ?? 1),
    sources,
    edits:
      words.some((word) => EDIT_WORDS.indexOf(word) !== -1) &&
      (sources.length === 0 || sources.indexOf("video") !== -1),
  };
}

/** How well what a command starts from fits what the person has. */
function sourceFit(command: string, sources: Medium[], makes: boolean): number {
  const taken = takenBy(command);
  if (sources.length === 0) return makes && taken.length > 0 ? 0.7 : 1;
  if (taken.length === 0) return 0.4;
  const there = taken.filter((medium) => sources.indexOf(medium) !== -1).length;
  // One that also needs a file nobody spoke of fits a little less.
  return there === taken.length ? 1.4 : there > 0 ? 0.85 : 0.7;
}

/** The registry's name of a written command: `videodraft rig 3d ./a.glb` is "rig 3d". */
function commandName(
  entries: CatalogEntry[],
  written: string,
): string | undefined {
  const words = written
    .trim()
    .replace(/^videodraft\s+/, "")
    .split(/\s+/);
  for (let count = words.length; count > 0; count -= 1) {
    const name = words.slice(0, count).join(" ");
    if (entries.some((entry) => entry.commands.indexOf(name) !== -1))
      return name;
  }
  return undefined;
}

/** The command to run for an entry, as its example writes it: --estimate makes one free. */
export function commandFor(
  entry: CatalogEntry,
  main: string = entry.commands[0] ?? "",
): string {
  const plain = `videodraft ${main}`;
  return (
    entry.examples.filter((example) => example.indexOf(plain) === 0)[0] ?? plain
  );
}

/**
 * What a command costs. One command can do the work of several tools: the one that sends a
 * .blend file also starts the render. So this looks at all tools the command runs, not only
 * at the one it was found by.
 */
export function costOf(
  entries: CatalogEntry[],
  command: string,
  entry?: CatalogEntry,
): { spends: boolean; price?: string } {
  const own = entry?.effects.spends ? entry : undefined;
  // Here --estimate is all that is wanted, as in "What a 3D model costs".
  if (entry && !own && /\s--estimate\b/.test(command))
    return { spends: false, price: entry.price };
  const name = commandName(entries, command);
  const paid = entries.filter(
    (one) =>
      one.effects.spends &&
      name !== undefined &&
      one.commands.indexOf(name) !== -1 &&
      (one.free ?? []).indexOf(name) === -1,
  );
  const known =
    name !== undefined && (entry?.commands ?? []).indexOf(name) !== -1;
  const payer = own && (!known || paid.indexOf(own) !== -1) ? own : paid[0];
  return payer
    ? { spends: true, price: payer.price }
    : { spends: false, price: own ? undefined : entry?.price };
}

/** Commands that end something or put it away. Nobody who wants something new wants those. */
const ENDS = /^(archive|cancel|delete|end|remove|stop|switch .* off)\b/i;
const WANTS_END =
  /\b(archiv|cancel|clean|clear|close|delet|end|eras|get rid|hide|kill|put away|remov|shut|stop|take out|tidy|turn off|undo)/;

/** A wish that fits several things which have little to do with each other. */
export interface Question {
  question: string;
  answers: { title: string; command: string; note: string }[];
}

/**
 * "Create a new project" can mean three things. Guessing makes the wrong one, so this asks.
 * Any word that says which one is enough for no question.
 */
export function questionFor(
  text: string,
  options: { web?: boolean } = {},
): Question | undefined {
  const words = plainWords(text.slice(0, 400)).split(" ");
  const some = (list: string) => words.some((word) => has(list, word));
  if (!some("project projects")) return undefined;
  if (!some("create make new start add set setup begin")) return undefined;
  const known =
    "agent agents workspace workspaces chat code coding repo repository git github branch task app software vdproject editor timeline cut edit film movie video videos footage clip clips web website hosted storyboard storyboards scene scenes script blender after premiere resolve final list show open find delete remove archive rename star checkpoint";
  if (some(known) || words.some((word) => /^(codex|claude|gemini)$/.test(word)))
    return undefined;
  const answers = [
    {
      title: "For agents to work in: code, files, any task",
      command: 'videodraft agent project create "<name>"',
      note: "Look first at what is there: videodraft agent projects",
    },
    {
      title: "To cut a video on a Mac (.vdproject)",
      command: "videodraft skills show editor",
      note: "The VideoDraft editor makes it: project_manage, action create.",
    },
    {
      title: "A storyboard in the web editor",
      command: "videodraft skills show web-projects",
      note: "Only when the person wants it on the web.",
    },
  ];
  return {
    question: "Which kind of project? Ask the person when they didn't say.",
    answers: options.web === false ? answers.slice(0, 2) : answers,
  };
}

/** The kinds of work that start from a file or make one. */
const MAKING = "image video audio avatar 3d";

/**
 * The commands that fit a task said in plain words, best first. Works without a
 * connection and spends nothing. With `forMcp` the answer is for someone who calls the
 * MCP tool, which does less than the command: what it costs is the tool's own.
 */
export function findByTask(
  data: CatalogData,
  text: string,
  options: { limit?: number; web?: boolean; forMcp?: true } = {},
): FoundTool[] {
  // A wish is a sentence. More than that only takes time.
  const query = text.slice(0, 400);
  const docs = docsOf(data);
  const named = namedModel(query, data.models);
  const plain = plainWords(query.replace(/-/g, " "));
  const {
    words: wanted,
    weights: counts,
    sources,
    edits,
  } = readQuery(named ? plain.replace(named.name, " ") : query);
  const asks = ASKS.test(plain);
  const makes = wanted.indexOf("mak") !== -1;
  const asksPrice =
    /\b(costs?|prices?|expensive|cheap|how much|quote|estimate)\b/.test(plain);
  if (wanted.length === 0 && named) {
    wanted.push(
      named.model.kind === "3d"
        ? "3d"
        : named.model.kind === "motion"
          ? "motion"
          : named.model.kind,
    );
    counts.push(1);
  }
  if (wanted.length === 0) return [];

  const inDocs = (word: string) =>
    docs.filter(
      (doc) =>
        doc.title.indexOf(word) !== -1 ||
        doc.words.indexOf(word) !== -1 ||
        doc.rest.indexOf(word) !== -1,
    ).length;
  const weights = wanted.map(
    (word, i) =>
      (counts[i] ?? 1) * Math.log(1 + docs.length / (1 + inDocs(word))),
  );
  const all = counts.reduce((sum, count) => sum + count, 0);

  const hits: FoundTool[] = [];
  docs.forEach((doc) => {
    if (doc.entry?.group === "web" && options.web === false) return;
    let score = 0;
    let matched = 0;
    wanted.forEach((word, i) => {
      const field =
        doc.title.indexOf(word) !== -1
          ? 4
          : doc.words.indexOf(word) !== -1
            ? 2.5
            : doc.rest.indexOf(word) !== -1
              ? 1
              : 0;
      if (field > 0) matched += counts[i] ?? 1;
      score += field * (weights[i] ?? 0);
    });
    if (score === 0) return;
    // All the words count more than one word many times.
    score *= 0.4 + (0.6 * matched) / all;
    // A short title that is fully covered fits better than a long one.
    const covered = doc.title.filter(
      (word) => wanted.indexOf(word) !== -1,
    ).length;
    score *= 0.85 + (0.3 * covered) / Math.max(1, doc.title.length);

    // A task is written for one wish, an entry for everything a tool does.
    if (doc.task) score *= 1.1;

    const entry = doc.entry;
    let command =
      doc.task?.command ??
      closestExample(entry?.examples ?? [], wanted, sources);
    if (
      (doc.task?.group ?? entry?.group) === "generate" &&
      has(MAKING, doc.task?.section ?? entry?.section)
    )
      score *= sourceFit(command, sources, makes);
    if (
      makes &&
      entry?.group !== "generate" &&
      ENDS.test(doc.task?.title ?? entry?.title ?? "") &&
      !WANTS_END.test(plain)
    )
      return;
    // A timeline is cut in the editor, for free. Making its pictures anew is something else.
    if (/\b(timelines?|vdproject)\b/.test(plain)) {
      if ((doc.task?.group ?? entry?.group) === "generate") score *= 0.5;
      else if (command === "videodraft skills show editor") score *= 1.5;
    }
    // Looking something up is not doing it, and the other way round.
    if ((entry?.effects.readOnly ?? false) !== asks) score *= asks ? 0.85 : 0.8;
    let model: string | undefined;
    let mcp = doc.task?.mcp;
    const route = modelRoute(doc);
    if (named && doc.task?.fixedModel) {
      if (command.indexOf(`--model ${named.model.id} `) === -1) score *= 0.4;
    } else if (named && route) {
      const fits = route.kinds.indexOf(named.model.kind) !== -1;
      if (route.edit) {
        if (fits && named.model.edit?.via === route.edit && edits) {
          model = named.model.edit.id;
          score *= 2;
        } else score *= 0.3;
      } else if (
        fits &&
        !(edits && named.model.kind === "video") &&
        (!route.extend || named.model.extends)
      ) {
        model = named.model.id;
        score *= 1.6;
      } else score *= 0.4;
    }
    if (asksPrice && doc.title.indexOf("cost") !== -1) score *= 1.5;
    if (asksPrice && entry?.tool === "get_model_costs") {
      score *= 2;
      if (named) {
        model = edits
          ? (named.model.edit?.id ?? named.model.id)
          : named.model.id;
        const type = PRICE_TYPE[named.model.kind];
        command = `videodraft costs ${model}${type ? ` --type ${type}` : ""}`;
        mcp = `get_model_costs {model_id: "${model}"${type ? `, type: "${type}"` : ""}}`;
      }
    } else if (model) {
      command = withModel(command, model);
      if (mcp && /model: "[^"]+"/.test(mcp))
        mcp = mcp.replace(/model: "[^"]+"/, `model: "${model}"`);
      else if (mcp && /\{/.test(mcp))
        mcp = mcp.replace("{", `{model: "${model}", `);
    }
    // The web editor's tools come up only for what is clearly about them.
    if (entry?.group === "web")
      score *=
        /\b(web|projects?|storyboards?|checkpoints?|timelines?|scenes|shots|(scene|shot) \d+)\b/.test(
          plain,
        )
          ? 0.9
          : 0.35;
    const cost = options.forMcp
      ? { spends: entry?.effects.spends ?? false, price: entry?.price }
      : costOf(data.entries, command, entry);
    hits.push({
      title: doc.task?.title ?? entry?.title ?? "",
      command,
      tool: doc.task?.tool ?? entry?.tool,
      mcp,
      group: doc.task?.group ?? entry?.group ?? "",
      section: doc.task?.section ?? entry?.section ?? "",
      summary: entry?.summary ?? "",
      note: doc.task?.note ?? (options.forMcp ? undefined : entry?.note),
      price: doc.task?.free ? undefined : cost.price,
      spends: !doc.task?.free && cost.spends,
      destructive: entry?.effects.destructive ?? false,
      model,
      score: Math.round(score * 100) / 100,
    });
  });

  hits.sort((a, b) => b.score - a.score);
  const seen: string[] = [];
  const out: FoundTool[] = [];
  const best = hits[0]?.score ?? 0;
  hits.forEach((hit) => {
    // A task and its tool say the same thing; keep the better one, unless the
    // command differs in more than the wording.
    const key = `${hit.tool ?? hit.title}:${hit.command
      .replace(/"[^"]*"|<[^>]*>|\S*\.[a-z0-9]{2,5}\b/g, "")
      .replace(/\s+/g, " ")
      .trim()}`;
    const same =
      hit.tool !== undefined && seen.indexOf(`tool:${hit.tool}`) !== -1;
    // Steps of one command: two tools for MCP, the same line here.
    const line = `line:${hit.command.split("#")[0]?.trim()}`;
    if (!options.forMcp && seen.indexOf(line) !== -1) return;
    if (seen.indexOf(key) !== -1) return;
    if (same && hit.score < best * 0.7) return;
    if (hit.score < best * 0.3) return;
    seen.push(key, line, `tool:${hit.tool ?? hit.title}`);
    out.push(hit);
  });
  return out.slice(0, options.limit ?? 5);
}

/** A group by id, title or another word for it. */
export function groupByName(
  groups: ToolGroup[],
  name: string,
): ToolGroup | undefined {
  const word = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
  return groups.filter(
    (group) =>
      group.id === word ||
      group.title.toLowerCase().replace(/\s+/g, "-") === word ||
      group.aliases.indexOf(word) !== -1,
  )[0];
}

/** Entries of one tool or command: `edit_video`, `edit video`, `videodraft gpu stop`. */
export function entriesFor(
  entries: CatalogEntry[],
  name: string,
): CatalogEntry[] {
  const plain = name
    .trim()
    .toLowerCase()
    .replace(/^videodraft\s+/, "")
    .replace(/\s+/g, " ")
    .replace(/^gpu(\s|$)/, "render$1")
    .replace(/^teams$/, "workspaces");
  const byTool = entries.filter((entry) => entry.tool === plain);
  if (byTool.length > 0) return byTool;
  const main = entries.filter((entry) => entry.commands[0] === plain);
  const others = entries.filter((entry) => entry.commands.indexOf(plain) > 0);
  return main.concat(others);
}
