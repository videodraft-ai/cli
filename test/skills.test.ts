import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guidePages } from "../src/commands/guides.js";
import { bundledSkillFiles } from "../src/commands/skills.js";
import { buildProgram } from "../src/program.js";

// Under vitest the tsup `define` never runs, so __SKILL_ASSETS__ is undefined and
// bundledSkillFiles() exercises the on-disk fallback (reading skills/videodraft/).
// The baked-blob path is covered by the compiled-binary smoke in CI.
const pages = guidePages();

describe("the installed skill", () => {
  it("is the guide that names all others", () => {
    const files = bundledSkillFiles();
    expect(Object.keys(files)).toEqual(["SKILL.md"]);
    expect(files["SKILL.md"], "run pnpm gen:guides").toBe(pages.get("start"));
    // It is read in every chat that needs VideoDraft at all.
    expect(Buffer.byteLength(files["SKILL.md"]!)).toBeLessThan(3_300);
    expect(files["SKILL.md"]).toMatch(/^---\nname: videodraft\ndescription: /);
    for (const guide of pages.keys())
      if (guide !== "start" && !guide.includes("/"))
        expect(files["SKILL.md"]).toContain(`\`${guide}\``);
  });

  it("says what helps without the command, with an old one and without a shell", () => {
    const skill = bundledSkillFiles()["SKILL.md"];
    expect(skill).toContain("npx -y videodraft@latest");
    expect(skill).toContain("too old");
    expect(skill).toContain("get_tool_catalog");
  });

  it("leads to the native editor before the web editor", () => {
    const editor = pages.get("editor")!;
    expect(editor).toContain("both Code and VideoDraft modes");
    expect(editor).toContain("rather than silently switching surfaces");
    expect(editor).toContain("videodraft-editor tool project_manage");
    expect(editor).toContain("IDs are short handles");
    // Only the workflow tools are taught. Older ones are in the editor's own list.
    for (const retired of [
      "ifRevision",
      "expectedRevision",
      "project_control",
      "timeline_read",
      "clips_place",
      "export_start",
      "--api v1",
    ])
      expect([...pages.values()].join("\n")).not.toContain(retired);
    expect(bundledSkillFiles()["SKILL.md"]).toContain(
      "A project in the VideoDraft web editor, only when asked for",
    );
    expect(pages.get("generate")).toContain("displayed in the chat");
  });
});

describe("videodraft skills", () => {
  let home: string;
  let out: string;
  const run = async (...args: string[]) => {
    out = "";
    await buildProgram().parseAsync(["node", "videodraft", "skills", ...args]);
    return JSON.parse(out);
  };

  beforeEach(() => {
    home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vd-skill-")));
    vi.spyOn(os, "homedir").mockReturnValue(home);
    vi.spyOn(process.stdout, "write").mockImplementation((text) => {
      out += text;
      return true;
    });
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("show knows the pages of the old skill by all of their names", async () => {
    for (const [asked, section, words] of [
      ["skill", "SKILL.md", "start here"],
      ["render", "references/cloud-render.md", "videodraft render stop"],
      ["cloud-render", "references/cloud-render.md", "videodraft render stop"],
      ["references/cloud-sessions.md", "references/cloud-sessions.md", "gpu"],
      ["sessions", "references/cloud-sessions.md", "render session"],
      ["pipeline", "references/pipeline.md", "videodraft produce"],
      ["3d", "references/3d.md", "generate 3d"],
      ["examples", "references/examples.md", "videodraft wait"],
      ["editor", "references/editor.md", "project_manage"],
      ["references/models.md", "references/models.md", "Tier 1"],
      ["models", "models", "Tier 1"],
      ["agents", "agents", "videodraft agent"],
    ] as const) {
      const reply = await run("show", asked, "--json");
      expect(reply.section, asked).toBe(section);
      expect(reply.content, asked).toContain(words);
    }
    expect(Object.keys((await run("show", "--all", "--json")).files)).toEqual([
      ...pages.keys(),
    ]);
  });

  it("install takes the pages of the old skill away, and nothing else", async () => {
    const skill = path.join(home, ".claude/skills/videodraft");
    const old = path.join(skill, "references");
    fs.mkdirSync(old, { recursive: true });
    fs.writeFileSync(path.join(skill, "SKILL.md"), "old");
    for (const name of ["models.md", "editor.md", "cloud-render.md"])
      fs.writeFileSync(path.join(old, name), "old");

    const install = () =>
      run("install", "--agent", "claude", "--force", "--json");
    // Without --force everything stays.
    await run("install", "--agent", "claude", "--json");
    expect(fs.readdirSync(old)).toHaveLength(3);
    await install();
    expect(fs.readdirSync(skill)).toEqual(["SKILL.md"]);
    expect(fs.readFileSync(path.join(skill, "SKILL.md"), "utf8")).toBe(
      bundledSkillFiles()["SKILL.md"],
    );

    // What the person put there stays, also where a link leads.
    fs.mkdirSync(old);
    fs.writeFileSync(path.join(old, "models.md"), "old");
    fs.writeFileSync(path.join(old, "mine.md"), "mine");
    await install();
    expect(fs.readdirSync(old)).toEqual(["mine.md"]);
    const theirs = path.join(home, "theirs");
    fs.renameSync(old, theirs);
    fs.writeFileSync(path.join(theirs, "models.md"), "theirs");
    fs.symlinkSync(theirs, old);
    await install();
    expect(fs.readdirSync(theirs).sort()).toEqual(["mine.md", "models.md"]);
  });
});
