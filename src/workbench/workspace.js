// @ts-check
import { lstat, realpath } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { json } from "../design/store.js";
import { problem } from "./files.js";
import { bindWorkbench, workbenchResult } from "./service.js";
import { validate } from "./schema.js";
import {
  workspaceIdentity,
  workspaceTools,
  workspaceHandle,
  workspaceGlobalTools,
} from "./workspace-schema.js";

/** @typedef {{format: "chipsim-workspace", version: 1, roots: string[], projects: Record<string, string>}} WorkspaceConfig */
/** @typedef {{project: string, root: string}} ProjectBinding */

const boundedPath = { type: "string", minLength: 1, maxLength: 4096 };
const configSchema = {
  type: "object",
  properties: {
    format: { const: "chipsim-workspace" },
    version: { const: 1 },
    roots: { type: "array", minItems: 1, maxItems: 32, items: boundedPath },
    projects: { type: "object" },
  },
  required: ["format", "version", "roots", "projects"],
  additionalProperties: false,
};

/** @param {string} parent @param {string} child */
function contains(parent, child) {
  const path = relative(parent, child);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
}

/** @param {unknown} data @returns {asserts data is WorkspaceConfig} */
function checkConfig(data) {
  validate(configSchema, data);
  const config = /** @type {WorkspaceConfig} */ (data);
  const entries = Object.entries(config.projects);
  if (entries.length > 128)
    throw Error("Workspace allows at most 128 project handles");
  for (const [project, path] of entries) {
    validate(workspaceHandle, project, "project handle");
    validate(boundedPath, path, "path for " + project);
  }
}

/** @param {string} path */
async function checkDirectory(path) {
  if ((await realpath(path)) !== path || !(await lstat(path)).isDirectory())
    throw problem(
      "PROJECT_PATH_CHANGED",
      "Expected a directory with no symlink components: " + path,
    );
  return path;
}

/** @param {string} path */
export async function createWorkspace(path) {
  const file = await realpath(path);
  const config = /** @type {unknown} */ (await json(file, 128 * 1024));
  checkConfig(config);
  const roots = await Promise.all(
    config.roots.map((root) => checkDirectory(resolve(dirname(file), root))),
  );
  /** @type {Map<string, ProjectBinding>} */
  const bindings = new Map();
  for (const [project, configured] of Object.entries(config.projects).sort()) {
    const root = resolve(dirname(file), configured);
    const approved = roots.find((path) => contains(path, root));
    if (!approved)
      throw problem(
        "PROJECT_OUTSIDE_WORKSPACE",
        "Project " + project + " is outside the approved roots",
      );
    if (
      relative(approved, root)
        .split(sep)
        .some((part) =>
          [".git", ".chipsim", ".chipsim-agent", "node_modules"].includes(part),
        )
    )
      throw problem(
        "INVALID_PROJECT",
        "Project " + project + " is inside a reserved directory",
      );
    if (
      [...bindings.values()].some(
        (entry) => contains(entry.root, root) || contains(root, entry.root),
      )
    )
      throw problem(
        "OVERLAPPING_PROJECTS",
        "Project " + project + " overlaps another project directory",
      );
    bindings.set(project, { project, root: await checkDirectory(root) });
  }
  const global = bindWorkbench(null);
  /** @type {Map<string, ReturnType<typeof bindWorkbench>>} */
  const services = new Map();
  /** @param {string} project */
  async function selected(project) {
    const binding = bindings.get(project);
    if (!binding)
      throw problem("UNKNOWN_PROJECT", "Unknown workspace project " + project);
    await checkDirectory(binding.root);
    let service = services.get(project);
    if (!service) {
      service = bindWorkbench(binding.root, {
        project,
        identity: workspaceIdentity,
      });
      services.set(project, service);
    }
    return service;
  }
  /** @param {string} value @param {string} [project] @param {string} [candidate] */
  async function resource(value, project, candidate) {
    const uri = new URL(value);
    if (
      uri.protocol === "chipsim:" &&
      uri.host === "schema" &&
      uri.pathname === "/tools"
    )
      return {
        uri: value,
        mimeType: "application/json",
        text: JSON.stringify(workspaceTools),
      };
    if (uri.protocol !== "chipsim:" || uri.host !== "project")
      return global.resource(value, candidate);
    const handles = uri.searchParams.getAll("project");
    if (
      handles.length > 1 ||
      (handles.length && project && handles[0] !== project)
    )
      throw problem(
        "PROJECT_CONFLICT",
        "Project argument and URI must select the same handle",
      );
    const scope = handles[0] ?? project;
    if (!scope)
      throw problem(
        "PROJECT_REQUIRED",
        "Select a project handle in the resource URI",
      );
    return (await selected(scope)).resource(value, candidate);
  }
  /** @param {string} name @param {unknown} raw @param {{signal?: AbortSignal}} [options] */
  async function call(name, raw = {}, options = {}) {
    if (workspaceGlobalTools.has(name))
      return global.call(
        name,
        /** @type {Record<string, unknown>} */ (raw),
        options,
      );
    if (
      !["workspace_projects", "resource_read", "workspace_scan"].includes(name)
    ) {
      try {
        const { project, ...args } = validatedArguments(name, raw);
        if (!project)
          throw problem("PROJECT_REQUIRED", "Select a workspace project");
        return (await selected(project)).call(name, args, options);
      } catch (error) {
        return workbenchResult(() => {
          throw error;
        });
      }
    }
    return workbenchResult(async () => {
      const args = validatedArguments(name, raw);
      if (name === "resource_read")
        return resource(args.uri, args.project, args.candidate);
      if (name === "workspace_scan") {
        const root = roots[args.root];
        if (!root)
          throw problem(
            "UNKNOWN_WORKSPACE_ROOT",
            "Select an approved root index",
          );
        const { localRepositories } =
          await import("../catalog/repositories.js");
        return localRepositories(await checkDirectory(root), args);
      }
      return { ...workspaceIdentity, roots, projects: [...bindings.values()] };
    });
  }
  return { call, resource, tools: workspaceTools };
}

/** @param {string} name @param {unknown} args */
function validatedArguments(name, args) {
  const tool = workspaceTools.find((entry) => entry.name === name);
  if (!tool) throw problem("UNKNOWN_TOOL", "Unknown workbench tool: " + name);
  try {
    validate(tool.inputSchema, args);
  } catch (error) {
    throw problem(
      "INVALID_ARGUMENTS",
      error instanceof Error ? error.message : String(error),
    );
  }
  return /** @type {{project?: string, uri: string, candidate?: string, root: number, depth?: number, limit?: number} & Record<string, unknown>} */ (
    args
  );
}
