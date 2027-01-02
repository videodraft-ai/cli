import { describe, expect, it } from "vitest";
import {
  CATALOG,
  CATALOG_DATA,
  TASKS,
  findByTask,
  questionFor,
} from "../src/catalog/index.js";
import { findCommand } from "../src/commands/discover.js";
import { buildProgram } from "../src/program.js";

/** What people and agents ask for, how the first command must start, and what is in it. */
const FIRST: string[][] = [
  // Change what is in a video or a picture
  ["make this video look like claymation", "edit video"],
  ["turn my clip into anime style", "edit video"],
  ["make this video look like it was shot at night", "edit video"],
  ["remove the person in the background from my video", "edit video"],
  ["add a hat to the man in this clip", "edit video"],
  ["replace the car in the video with a horse", "edit video"],
  ["change the background of this video to a beach", "edit video"],
  ["make it snow in my footage", "edit video"],
  [
    "restyle this photo as a watercolor painting",
    "generate image",
    "--ref <image>",
  ],
  [
    "change the color of her dress in this photo",
    "generate image",
    "--ref <image>",
  ],
  ["remove the text from this picture", "generate image", "--ref <image>"],
  // Cut something out
  ["remove the background from my video", "remove-background video"],
  ["cut out the product from this photo", "remove-background image"],
  // Longer, another shape, slower, sharper
  ["make this clip 10 seconds longer", "generate video", "--extend"],
  ["continue this video", "generate video", "--extend"],
  [
    "reframe this video to vertical",
    "generate video",
    "--source-video",
    "--ar 9:16",
  ],
  [
    "turn a landscape video into 9:16",
    "generate video",
    "--source-video",
    "--ar 9:16",
  ],
  ["slow down this clip", "interpolate"],
  ["make my video 60 fps", "interpolate"],
  ["upscale this video to 4k", "upscale video"],
  ["fix this blurry photo", "upscale image"],
  // Something new
  ["make a video of a dog surfing", 'generate video "<scene'],
  ["make a claymation video of a fox", 'generate video "<scene'],
  ["bring this old photo to life", "generate video", "--start-image"],
  ["animate my drawing", "generate video", "--start-image"],
  ["make this person dance like in that video", "edit motion"],
  ["a picture of a castle at sunset", 'generate image "<what'],
  ["make a thumbnail for my youtube video", "generate image"],
  ["design a logo for my coffee shop", "generate image", "recraft-v4"],
  ["product shot of my perfume bottle", "generate image", "--ref"],
  ["keep the same face across several images", "generate image", "--ref"],
  ["looping gif of a cat", "generate image", "--gif"],
  // Voices and sound
  ["lip sync this video to a new audio track", "avatar lipsync"],
  ["make the lips match my new voice recording", "avatar lipsync"],
  ["make a photo talk", "avatar fabric"],
  ["talking head video from a portrait", "avatar fabric"],
  ["translate my video to German", "generate dub"],
  ["dub this clip in Japanese", "generate dub"],
  ["clone my voice", "kling-voices create"],
  ["make my recording sound like another person", "generate voice-changer"],
  ["change the voice in this recording", "generate voice-changer"],
  ["read this text out loud", "generate voiceover"],
  ["background music for a travel video", "generate music"],
  ["sound of thunder", "generate sound-effect"],
  ["a podcast with two hosts", "generate dialogue"],
  ["find a deep male voice", "models voices"],
  // 3D, Blender and GPU machines
  ["turn this photo into a 3d model", "generate 3d", "--ref"],
  ["rig my character", "rig 3d"],
  ["render my blender animation in the cloud", "render blender"],
  ["how much will this blender render cost", "render blender", "--test"],
  ["rent a gpu machine for blender", "render session start"],
  ["which gpu sessions are running", "render session list"],
  ["stop my gpu session", "render session release"],
  ["turn off all gpu machines", "render stop"],
  ["download files from my gpu session", "render session pull"],
  // Earlier work, stock, websites, the editor
  ["find the image I made yesterday", "generations"],
  ["show my last videos", "generations"],
  ["make that picture again with the same settings", "generation <"],
  ["free stock video of a city at night", "stock search"],
  ["download a video from youtube", "skills show library download"],
  ["save this instagram reel", "skills show library download"],
  ["add subtitles to my video", "skills show editor"],
  ["cut the first five seconds of my video", "skills show editor"],
  ["join two clips together", "skills show editor"],
  // Prices, account, Drive, models, agents
  ["how much does a 10 second seedance video cost", "costs seedance-2.6"],
  ["what does an image cost", "costs"],
  ["how many credits do I have left", "credits"],
  ["how much storage do I have left", "storage"],
  ["upload my footage to drive", "drive push"],
  ["download a folder from drive", "drive pull"],
  ["share a file from drive", "drive share"],
  ["which model is best for video", "models video"],
  ["give a task to another agent", "agent start"],
  ["check if my video is ready", "status"],
];

/** Other ways to say things. The command must be among the three that `find` shows. */
const SHOWN: string[][] = [
  ["give this footage a vintage 8mm film look", "edit video"],
  ["can you make my clip look hand drawn", "edit video"],
  ["turn day into night in holiday.mp4", "edit video"],
  ["swap the logo on the shirt in clip.mp4", "edit video"],
  ["get rid of the lamp post in this clip", "edit video"],
  [
    "erase the tourists from my holiday photo",
    "generate image",
    "--ref <image>",
  ],
  ["put me in a space suit in this photo", "generate image", "--ref"],
  [
    "make the sky in this picture more dramatic",
    "generate image",
    "--ref <image>",
  ],
  [
    "make this photo look like an oil painting",
    "generate image",
    "--ref <image>",
  ],
  [
    "convert this horizontal clip to a vertical short",
    "generate video",
    "--ar 9:16",
  ],
  ["make a square version of my video", "generate video", "--ar 9:16"],
  [
    "add another 8 seconds to the end of this clip",
    "generate video",
    "--extend",
  ],
  ["super slow motion of this water drop clip", "interpolate"],
  ["improve the quality of an old video", "upscale video"],
  ["make this image bigger", "upscale image"],
  ["transparent png of my product photo", "remove-background image"],
  ["a drone shot over a misty forest", 'generate video "<scene'],
  ["a poster for a jazz concert", 'generate image "<what'],
  ["make my cat photo move", "generate video", "--start-image"],
  ["morph from one picture to another", "generate video", "--end-image"],
  ["commercial for my sneakers", "generate video"],
  ["write and sing a birthday song", "generate music"],
  ["whoosh sound for a transition", "generate sound-effect"],
  ["narrate this script with a calm voice", "generate voiceover"],
  ["translate the speech in talk.mp4 into French", "generate dub"],
  ["swap my voice for a robot voice", "generate voice-changer"],
  ["make her mouth match the new dialogue", "avatar lipsync"],
  ["my portrait should say hello", "avatar fabric"],
  ["3d model of a chair", "generate 3d"],
  ["add a skeleton to hero.glb", "rig 3d"],
  ["render 2000 frames on several gpus", "render blender"],
  ["is a gpu still running and costing money", "render machine"],
  ["release the gpu machine", "render session release"],
  ["what did I generate last week", "generations"],
  ["royalty free photos of mountains", "stock search"],
  ["download this tiktok", "skills show library download"],
  ["trim my clip", "skills show editor"],
  ["put captions on a reel", "skills show editor"],
  ["price of gpt image", "costs gpt-image-2.6-flare"],
  ["am I running out of storage space", "storage"],
  ["back up this folder", "drive push"],
  ["where is the contract pdf in drive", "drive find"],
  ["let codex fix a bug in the cloud", "agent start"],
  ["what is the other agent doing", "agent list"],
  ["describe what is in this picture", "describe"],
  ["how do I log in", "login"],
  ["restore a deleted file from drive", "drive restore"],
  ["I want my video to look like a comic book", "edit video"],
  ["make the car in this video red", "edit video"],
  ["add falling leaves to my clip", "edit video"],
  ["relight this scene to golden hour, file is scene4.mov", "edit video"],
  ["transform this footage into a lego world", "edit video"],
  ["remove my ex from this photo", "generate image", "--ref <image>"],
  [
    "change the background of my product photo to marble",
    "generate image",
    "--ref",
  ],
  ["turn my sketch into a realistic photo", "generate image", "--ref"],
  ["make an instagram post image for a bakery", "generate image"],
  ["generate a short film scene in the rain", 'generate video "<scene'],
  ["create a talking avatar of our founder", "avatar"],
  ["video of my dog on the moon", "generate video", "--ref"],
  ["use this image as the first frame", "generate video", "--start-image"],
  ["make the video vertical for tiktok", "generate video", "--ar 9:16"],
  ["this clip is too short, extend it", "generate video", "--extend"],
  ["make the footage smoother", "interpolate"],
  ["my video is blurry, make it sharper", "upscale video"],
  ["green screen removal for a video", "remove-background video"],
  ["spanish version of this video", "generate dub"],
  ["make the narrator sound like a woman", "generate voice-changer"],
  ["compose a sad piano piece", "generate music"],
  ["footsteps on gravel sound effect", "generate sound-effect"],
  ["text to speech", "generate voiceover"],
  ["what voices are there", "models voices"],
  ["convert an image to 3d", "generate 3d", "--ref"],
  ["render scene.blend on a gpu", "render blender"],
  ["how much does a gpu cost per minute", "render prices"],
  ["pause my gpu machine", "render session"],
  ["run a python script on the gpu machine", "render session run"],
  ["did my render finish", "render"],
  ["show me everything I made with kling", "generations"],
  ["find a stock clip of the ocean", "stock search"],
  ["grab the video from this youtube link", "skills show library download"],
  ["burn subtitles into talk.mp4", "skills show editor"],
  ["merge three videos into one", "skills show editor"],
  ["how much is 5 seconds of kling 4.5 at 1080p", "costs kling-4.5-preview"],
  ["what is my balance", "credits"],
  ["delete old renders from drive", "drive rm"],
  ["put the final cut into drive", "drive push"],
  ["who am I signed in as", "whoami"],
  ["compare image models", "models image"],
  ["ask another agent to review my code", "agent start"],
  ["stop the agent", "agent stop"],
  ["read what the agent answered", "agent result"],
  ["is my generation done", "status"],
  ["change my jacket to leather in this clip", "edit video"],
  ["make this look like a painting, file beach.mp4", "edit video"],
  ["clean up the sky in my drone footage", "edit video"],
  ["blur the license plate in my video", "edit video"],
  ["cartoon version of this picture", "generate image", "--ref <image>"],
  ["add a party hat to my dog's photo", "generate image", "--ref <image>"],
  ["make 4 variations of this image", "generate image", "--ref"],
  ["wallpaper of a neon city", 'generate image "<what'],
  ["an ad for a running shoe, 8 seconds", "generate video"],
  ["zoom into this photo as a video", "generate video", "--start-image"],
  ["finish my seedance draft in full quality", "finalize-draft"],
  [
    "what comes after this scene, continue the clip",
    "generate video",
    "--extend",
  ],
  ["1:1 version of ad.mp4 for the feed", "generate video", "--ar 9:16"],
  ["restore an old photo", "upscale image"],
  ["remove image background", "remove-background image"],
  ["voice over for a product demo", "generate voiceover"],
  ["two characters talking to each other, audio only", "generate dialogue"],
  ["rain ambience for 10 seconds", "generate"],
  ["dub talk.mp4 to hindi", "generate dub"],
  ["sync lips to audio", "avatar"],
  ["presenter video from my headshot", "avatar"],
  ["make a glb of a sneaker", "generate 3d"],
  ["send my blender file to the render farm", "render blender"],
  ["cancel the render", "render cancel"],
  ["resume a paused render", "render resume"],
  ["see what I uploaded", "media list"],
  ["star this generation", "generation <"],
  ["use my saved character mara", "call list_characters"],
  ["list models that can edit video", "models video"],
  ["cheapest video model", "models video"],
  ["log out", "logout"],
  ["empty space in drive, delete the test renders folder", "drive rm"],
  ["organize my drive into folders", "drive"],
  ["start codex on the cloud computer to write tests", "agent start"],
  ["wait until the agent is finished", "agent wait"],
  ["archive the agent's workspace", "agent archive"],
  ["where can agents run", "agent computers"],
  ["wake the cloud computer for agents", "agent computer"],
  ["let an agent run the tests on my other mac", "agent start"],
  ["which other macs can agents work on", "agent computers"],
  ["let my bot give work to agents", "agent login"],
  ["give my video a 90s vhs look", "edit video"],
  [
    "replace the actor's face expression in this shot.mp4 with a smile",
    "edit video",
  ],
  ["take the boom mic out of my footage", "edit video"],
  ["make this photo black and white", "generate image", "--ref <image>"],
  ["put this product on a kitchen table", "generate image", "--ref"],
  ["same character, different pose", "generate image", "--ref"],
  ["illustration of a robot reading", 'generate image "<what'],
  ["15 second trailer about space", 'generate video "<scene'],
  ["make this drawing walk", "generate video", "--start-image"],
  ["lengthen my clip by 5 seconds", "generate video", "--extend"],
  ["portrait version of my landscape video", "generate video", "--ar 9:16"],
  ["half speed version of this clip", "interpolate"],
  ["hd version of my old clip", "upscale video"],
  ["isolate the person in this photo", "remove-background image"],
  ["photo of a woman singing this song", "avatar"],
  ["translate this podcast to english", "generate dub"],
  ["use my own voice in a kling video", "kling-voices create"],
  ["jingle for a radio ad", "generate music"],
  ["british female voices", "models voices"],
  ["3d print model of a dragon", "generate 3d"],
  ["my blender render is slow, use the cloud", "render blender"],
  ["price of a gpu session", "render prices"],
  ["copy textures to the gpu machine", "render session push"],
  ["what did I make yesterday", "generations"],
  ["prompt I used for that image", "generation <"],
  ["b-roll of coffee being poured", "stock search"],
  ["get this vimeo video", "skills show library download"],
  ["remove silence from a video", "skills show editor"],
  ["subtitle my interview", "skills show editor"],
  ["estimate for upscaling a video", "costs"],
  ["am I logged in", "whoami"],
  ["how much space is left", "storage"],
  ["move files in drive to another folder", "drive mv"],
  ["older version of a file in drive", "drive versions"],
  ["best model for text in images", "models image"],
  ["have claude write the docs in the background", "agent start"],
  ["tell the agent to also fix the lint errors", "agent send"],
  ["get the report file from the cloud workspace", "agent files"],
  ["delete the cloud workspace", "agent delete"],
  ["make this clip look like an 80s cartoon", "edit video"],
  ["remove the logo from my t-shirt in this video", "edit video"],
  ["change the season to winter in this footage", "edit video"],
  ["colorize this black and white photo", "generate image", "--ref <image>"],
  ["make the person in this photo smile", "generate image", "--ref"],
  ["youtube banner for a gaming channel", 'generate image "<what'],
  ["create a video ad for a new energy drink", 'generate video "<scene'],
  [
    "turn these two photos into a transition video",
    "generate video",
    "--end-image",
  ],
  ["the clip ends too early, make it longer", "generate video", "--extend"],
  ["crop my video to 4:5", "generate video", "--ar 9:16"],
  ["convert my clip from 24 to 60 fps", "interpolate"],
  ["increase the resolution of this picture", "upscale image"],
  ["transparent background for my logo.png", "remove-background image"],
  ["make my dog photo speak", "avatar fabric"],
  ["replace the voice in my video with a deeper one", "generate voice-changer"],
  ["make a french version of talk.mp4", "generate dub"],
  ["epic orchestral soundtrack", "generate music"],
  ["dog barking sound", "generate sound-effect"],
  ["read my script with a warm voice", "generate voiceover"],
  ["make a 3d object from product.png", "generate 3d", "--ref"],
  ["add bones to my 3d character", "rig 3d"],
  ["render frames 1 to 500 of my blend file", "render blender"],
  ["shut down the gpu machine I started", "render session release"],
  ["list my gpu renders from today", "render list"],
  ["find that robot video from last month", "generations"],
  ["free photo of a mountain lake", "stock search"],
  ["rip a video from twitter", "skills show library download"],
  ["cut my video into three parts", "skills show editor"],
  ["how expensive is veo", "costs google-veo3.1"],
  ["do I have enough credits", "credits"],
  ["save my project folder to drive", "drive push"],
  ["find invoice.pdf in drive", "drive find"],
  ["let an agent fix the build in the cloud", "agent start"],
  ["is the agent finished", "agent"],
  ["which agents are running", "agent list"],
  ["turn this video into a pencil drawing", "edit video"],
  ["remove the scratches from my old film", "edit video"],
  ["give the woman in this clip red hair", "edit video"],
  ["make this selfie look professional", "generate image", "--ref <image>"],
  ["put my logo on this mug photo", "generate image", "--ref"],
  ["packshot of our new cream jar", "generate image"],
  ["music video scene with a singer on a rooftop", 'generate video "<scene'],
  ["make the clouds in this picture move", "generate video", "--start-image"],
  ["add 5 more seconds to the video", "generate video", "--extend"],
  ["change the aspect ratio of my video to 1:1", "generate video", "--ar 9:16"],
  ["smooth slow motion from my phone clip", "interpolate"],
  ["4k version of this photo", "upscale image"],
  ["cut the dog out of this picture", "remove-background image"],
  ["avatar that reads my script", "avatar"],
  ["translate this video but keep the voice", "generate dub"],
  ["lofi beat for studying", "generate music"],
  ["applause sound", "generate sound-effect"],
  ["voiceover in english with a british accent", "generate voiceover"],
  ["how long is my render going to take", "render"],
  ["start a gpu session with 48 gb", "render session start"],
  ["videos I generated this week", "generations"],
  ["get a video off instagram", "skills show library download"],
  ["export my timeline with captions", "skills show editor"],
  ["price for 10 images", "costs"],
  ["restore a file I deleted in drive", "drive restore"],
  ["ask codex to write unit tests", "agent start"],
  ["read the agent's answer", "agent result"],
];

const find = (task: string, limit = 3) =>
  findByTask(CATALOG_DATA, task, { limit });

const fits = (command: string, start: string, parts: string[]) =>
  command.startsWith(`videodraft ${start}`) &&
  parts.every((part) => command.includes(part));

describe("the first command for an everyday request", () => {
  it.each(FIRST)("%s: %s", (task, start, ...parts) => {
    const command = find(task!)[0]?.command ?? "";
    expect(fits(command, start!, parts), command).toBe(true);
  });
});

describe("the commands shown for a request", () => {
  it.each(SHOWN)("%s: %s", (task, start, ...parts) => {
    const commands = find(task!).map((hit) => hit.command);
    expect(
      commands.some((command) => fits(command, start!, parts)),
      commands.join("\n"),
    ).toBe(true);
  });

  it("exist, and take the settings they are shown with", () => {
    const program = buildProgram();
    for (const [task] of [...FIRST, ...SHOWN])
      for (const { command } of find(task!, 10)) {
        const words = command.replace(/^videodraft /, "").split(/\s+/);
        const found = findCommand(program, words);
        expect(found, command).toBeDefined();
        const known = [found!, program].flatMap((c) =>
          c.options.map((option) => option.long),
        );
        const bare = command.replace(/"[^"]*"|'[^']*'|<[^>]*>/g, "");
        for (const option of bare.match(/--[a-z][a-z0-9-]*/g) ?? [])
          expect(known, command).toContain(option);
      }
  });
});

/** What somebody does first decides what comes of it, so here the first one counts. */
describe("work for agents and the editor", () => {
  const ENDING = / (archive|delete|stop|cancel|rm|logout)\b/;

  it.each([
    ["create a new agent project and workspace", "agent project create"],
    ["make a new repo for an agent to work in", "agent project create"],
    ["which projects can agents use", "agent projects"],
    ["open a .vdproject on my Mac", "skills show editor"],
    ["open Launch.vdproject", "skills show editor"],
    ["edit a local video timeline", "skills show editor"],
    ["start a new video project on my mac", "skills show editor"],
    ["steer a running chat", "agent send"],
    ["queue a message for later in a chat", "agent send"],
    ["take back a queued message", "agent queue"],
    ["approve a pending action", "agent list"],
    ["how do I approve what an agent asks", "agent answer"],
    ["answer the question of the agent", "agent answer"],
    ["which chat waits for me", "agent list"],
    ["how is my project doing", "agent project show"],
    ["what changed in the workspace", "agent changes"],
    ["read a chat", "agent read"],
    ["clone a github repo", "agent project create"],
    ["check my connection", "capabilities"],
    ["who am I asking as, what may this assistant do", "agent about"],
  ])("%s: %s", (task, start) => {
    const [first] = find(task);
    expect(first?.command).toMatch(new RegExp(`^videodraft ${start}( |$)`));
    expect(first?.command).not.toMatch(ENDING);
  });

  it("shows steering and queueing side by side", () => {
    const commands = find(
      "steer or queue a message in an existing Mac chat",
    ).map(({ command }) => command);
    expect(commands.slice(0, 2).sort()).toEqual([
      'videodraft agent send <chat> "<message>"',
      'videodraft agent send <chat> "<message>" --queue',
    ]);
  });

  it("never offers to end something to somebody who wants something new", () => {
    for (const task of [
      "create a new agent project and workspace",
      "create a new project",
      "make a workspace for the site",
      "set up a new cloud computer",
      "add a new chat to my workspace",
    ])
      for (const { command } of find(task, 10))
        if (/^(create|make)/.test(task))
          expect(command, task).not.toMatch(ENDING);
    // Who wants that still finds it.
    expect(find("archive my workspace")[0]!.command).toContain("agent archive");
    expect(find("delete the workspace I made")[0]!.command).toContain(
      "agent delete",
    );
  });

  it("puts the free cut before paid edits", () => {
    for (const task of ["edit a local video timeline", "fix my timeline"]) {
      const [first] = find(task);
      expect([first?.spends, first?.note]).toEqual([
        false,
        expect.stringContaining("This is free"),
      ]);
    }
  });

  it("says how to approve", () => {
    expect(find("approve a pending action")[0]!.note).toMatch(
      /agent answer.*Or the person does.*agent show/,
    );
  });
});

describe("which project somebody means", () => {
  it.each([
    "create a new project",
    "start a project",
    "make me a new project called Launch",
  ])("is asked: %s", (task) => {
    const ask = questionFor(task)!;
    expect(ask.question).toContain("Ask the person");
    expect(ask.answers.map(({ command }) => command)).toEqual([
      'videodraft agent project create "<name>"',
      "videodraft skills show editor",
      "videodraft skills show web-projects",
    ]);
  });

  it.each([
    "create a new agent project and workspace",
    "make a .vdproject",
    "start a new video project",
    "make a storyboard project on the web",
    "create a project for codex",
    "list my projects",
    "delete a project",
    "make a video of a dog",
  ])("is clear: %s", (task) => {
    expect(questionFor(task)).toBeUndefined();
  });

  it("never offers the web editor where there is none", () => {
    expect(
      questionFor("create a new project", { web: false })!.answers,
    ).toHaveLength(2);
  });
});

describe("the difference between changing something and making it", () => {
  it.each([
    ["make this video look like claymation", "edit video"],
    ["make a video that looks like claymation", "generate video"],
    ["make this photo look like claymation", "generate image"],
    ["remove the person in the background from my video", "edit video"],
    ["remove the background from my video", "remove-background video"],
    ["change the background of my video", "edit video"],
    ["make my video longer", "generate video"],
    ["make music for my video", "generate music"],
  ])("%s: %s", (task, start) => {
    expect(find(task)[0]?.command).toMatch(new RegExp(`^videodraft ${start}`));
  });
});

describe("a model in the request", () => {
  it("goes into the command that it can run", () => {
    expect(
      find("make this video look like claymation with HappyWan")[0],
    ).toMatchObject({
      model: "happy-wan",
      command: expect.stringContaining("--video-task edit"),
    });
    expect(
      find("make a claymation video of a fox with Kling 4.5")[0],
    ).toMatchObject({
      model: "kling-4.5-preview",
      command: expect.not.stringContaining("<video>"),
    });
  });

  it("never takes the place of the only one that can", () => {
    for (const hit of find("make a looping gif with Seedream", 10))
      if (hit.command.includes("--gif"))
        expect(hit.command).toContain("gpt-image-2.6-flare");
    for (const hit of find("make my video vertical with HappyWan", 10))
      if (hit.command.includes("--ar 9:16"))
        expect(hit.command).not.toContain("happy-wan");
  });
});

describe("the warning about credits", () => {
  const find = (task: string, limit = 3) =>
    findByTask(CATALOG_DATA, task, { limit });

  it("is there when an upload also starts a paid job", () => {
    for (const task of [
      "upload scene.blend",
      "send a blend file",
      "upload a GLB",
      "send my hero.glb",
    ]) {
      const paid = find(task).filter((hit) =>
        /^videodraft (render blender|rig 3d) /.test(hit.command),
      );
      expect(paid.length, task).toBeGreaterThan(0);
      for (const hit of paid) {
        expect(hit.spends, `${task}: ${hit.command}`).toBe(true);
        expect(hit.price, task).toBeTruthy();
      }
      // The first thing to know: this command does more than upload.
      expect(find(task)[0]!.note, task).toMatch(
        /starts a paid .*videodraft drive push/,
      );
    }
  });

  it("is there when an agent gets work", () => {
    for (const [task, command] of [
      ["start an agent in the cloud", "agent start"],
      ["send an agent a message", "agent send"],
    ] as const) {
      const hit = find(task)[0]!;
      expect(hit.command).toContain(`videodraft ${command} `);
      expect(hit.spends).toBe(true);
      expect(hit.price).toMatch(/cloud.*VD Code/);
    }
  });

  it("is not there when looking, pausing or ending", () => {
    for (const [task, command] of [
      ["pause my gpu session", "render session pause"],
      ["which gpu sessions are running", "render session list"],
      ["what does this 3d model cost", "generate 3d"],
      ["read what the agent answered", "agent result"],
    ] as const) {
      const hit = find(task).find((one) =>
        one.command.startsWith(`videodraft ${command}`),
      );
      expect(hit, task).toBeDefined();
      expect(hit!.spends, `${task}: ${hit!.command}`).toBe(false);
    }
  });

  it("follows the command that is shown, for all there is to find", () => {
    const paid = CATALOG.filter((entry) => entry.effects.spends).flatMap(
      (entry) =>
        entry.commands.filter((name) => !(entry.free ?? []).includes(name)),
    );
    expect(paid.length).toBeGreaterThan(30);
    const free = new Set(TASKS.filter((t) => t.free).map((t) => t.command));
    let seen = 0;
    for (const { title } of [...CATALOG, ...TASKS])
      for (const hit of find(title, 20)) {
        const costs =
          paid.some((name) =>
            `${hit.command} `.startsWith(`videodraft ${name} `),
          ) &&
          !free.has(hit.command) &&
          hit.tool !== "estimate_3d";
        if (!costs) continue;
        seen += 1;
        expect(hit.spends, `${title}: ${hit.command}`).toBe(true);
        expect(hit.price, `${title}: ${hit.command}`).toBeTruthy();
      }
    expect(seen).toBeGreaterThan(200);
  });
});
