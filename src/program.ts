/**
 * The whole command tree. Its own file so tests and `tools show` can build it
 * without running anything.
 */

import { Command } from "commander";
import { arrangeHelp } from "./cli/help-groups.js";
import { registerAuthCommands } from "./commands/auth.js";
import { registerAccountCommands } from "./commands/account.js";
import { registerProjectCommands } from "./commands/projects.js";
import { registerGenerateCommands } from "./commands/generate.js";
import { registerPipelineCommands } from "./commands/pipeline.js";
import { registerJobCommands } from "./commands/jobs.js";
import { registerMediaCommands } from "./commands/media.js";
import { registerStockCommands } from "./commands/stock.js";
import { registerToolCommands } from "./commands/tools.js";
import { registerDiscoverCommands } from "./commands/discover.js";
import { registerAvatarCommands } from "./commands/avatar.js";
import { registerSkillCommands } from "./commands/skills.js";
import { registerMiscCommands } from "./commands/misc.js";
import { registerEditCommands } from "./commands/edit.js";
import { registerKlingVoiceCommands } from "./commands/kling-voices.js";
import { register3DAssetCommands } from "./commands/model3d.js";
import { registerBackgroundRemovalCommands } from "./commands/background-removal.js";
import { registerRenderCommands } from "./commands/render.js";
import { registerSessionCommands } from "./commands/session.js";
import { registerDriveCommands } from "./commands/drive.js";
import { registerAgentCommands } from "./commands/agent.js";
import { VERSION } from "./version.js";

export function buildProgram(): Command {
  const program = new Command();
  program
    .name("videodraft")
    .description(
      "Create AI videos, images, audio and 3D assets from your terminal.\n" +
        "Agent-friendly: every command supports --json; exit codes are stable\n" +
        "(0 ok, 1 error, 2 usage, 3 auth, 4 insufficient credits).\n\n" +
        'Find the exact command for a task: videodraft find "<what you want>"\n' +
        "What works here:                   videodraft capabilities",
    )
    .version(VERSION, "-v, --version", "print the CLI version")
    .option("--json", "machine-readable JSON output")
    .option("--no-color", "disable colored output (NO_COLOR is also respected)")
    .option(
      "--base-url <url>",
      "VideoDraft server (default https://app.videodraft.ai; env VIDEODRAFT_BASE_URL)",
    )
    .option(
      "--token <vd_mcp_token>",
      "bearer token for this invocation (env VIDEODRAFT_API_KEY)",
    )
    .option("--profile <name>", "config profile (default: default)")
    .option(
      "--wait-interval <duration>",
      "poll interval for --wait, e.g. 3s (default)",
    )
    .option(
      "--wait-timeout <duration>",
      "max wait for --wait, e.g. 30m (default 10m; 20m for an 8K image, 45m for a Kling 4.5 Preview clip)",
    )
    .showSuggestionAfterError(true)
    .exitOverride();

  registerAuthCommands(program);
  registerAccountCommands(program);
  registerProjectCommands(program);
  registerPipelineCommands(program);
  registerGenerateCommands(program);
  registerBackgroundRemovalCommands(program);
  register3DAssetCommands(program);
  registerRenderCommands(program);
  registerSessionCommands(program);
  registerDriveCommands(program);
  registerJobCommands(program);
  registerMediaCommands(program);
  registerStockCommands(program);
  registerAvatarCommands(program);
  registerEditCommands(program);
  registerKlingVoiceCommands(program);
  registerToolCommands(program);
  registerSkillCommands(program);
  registerMiscCommands(program);
  registerDiscoverCommands(program);

  registerAgentCommands(program);

  arrangeHelp(program);
  return program;
}
