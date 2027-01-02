/** What the server's answers call by its own names is a command or a flag here. The app says
 * some of it in the same words, such as what is wrong with an answer to a card. */
const COMMANDS: Record<string, string> = {
  me: "about",
  computers: "computers",
  projects: "projects",
  project: "project show",
  newProject: "project create",
  models: "models",
  workspaces: "list --workspaces",
  chats: "list",
  read: "read",
  search: "search",
  task: "wait",
  changes: "changes",
  files: "files",
  file: "files --get",
  upload: "files --put",
  put: "files --put",
  start: "start",
  send: "send",
  answer: "answer",
  queue: "queue",
  stop: "stop",
  archive: "archive",
  delete: "delete",
  wake: "computers --wake",
  sleep: "computers --sleep",
};
export const withCommands = (text: string): string =>
  text
    .replace(/`([a-z]+)`/gi, (all, name: string) => {
      const command = Object.hasOwn(COMMANDS, name) && COMMANDS[name];
      return command ? `\`videodraft agent ${command}\`` : all;
    })
    .replaceAll("`requestId`", "`--request-id`")
    .replaceAll("`on`", "`--on`")
    .replaceAll("`projectId`", "`--project`")
    .replaceAll("`thenSleep`", "`--then-sleep`")
    .replaceAll("`decision` is allow or deny", "`--allow` or `--deny`")
    .replaceAll("`answers`", "`--answer`")
    .replaceAll("`text`", "`--text`")
    .replaceAll("`repo`", "`--repo`")
    .replaceAll("With `path`", "With a file's path after the workspace")
    .replaceAll("`resume`", "`--resume`")
    .replace(/\bvda_[\w-]+/g, "vda_…");
