// The guides (cli/guides), baked in by tsup as a JSON string of
// { "<group>/<page>.md": "<contents>" }, like __SKILL_ASSETS__ next door.
// Undefined in tsx dev and tests, where guides.ts reads the folder.
declare const __GUIDE_ASSETS__: string | undefined;
