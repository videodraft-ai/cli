/** The registry with its finders bound to it, for the CLI's own commands. */

import { CATALOG, NAMED_MODELS, TASKS, TOOL_GROUPS } from "./registry.js";
import type { CatalogData } from "./search.js";

export * from "./registry.js";
export * from "./search.js";

export const CATALOG_DATA: CatalogData = {
  groups: TOOL_GROUPS,
  entries: CATALOG,
  tasks: TASKS,
  models: NAMED_MODELS,
};
