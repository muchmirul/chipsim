import { identity } from "../design/store.js";
// Only bind known action lists. Artifact contents and user records are data.
import { workbenchTools, validate } from "./schema.js";
import { workspaceGlobalTools, workspaceTools } from "./workspace-schema.js";
import { problem } from "./files.js";

export const plannerMethods = new Set([
  "workflow_plan",
  "workflow_status",
  "job_status",
]);

// Keep the two v1 spellings for existing clients. The callable form always
// starts from the workbench operation, even when native invokes the CLI.
export function bindActions(
  plan,
  { transport, project, workspace, root, binding },
) {
  const catalog = project ? workspaceTools : workbenchTools;
  const action = (a) => {
    if (!a.tool || (a.kind && a.kind !== "tool")) return a;
    const op = a.tool.replace(/^chipsim_/, "");
    const tool = catalog.find((t) => t.name === op);
    if (!tool)
      throw problem("UNKNOWN_TOOL", "Planner selected unknown operation " + op);
    const args = { ...a.arguments };
    const select = transport === "native" ? root : project;
    if (select && !workspaceGlobalTools.has(op)) {
      if (args.project && args.project !== select)
        throw problem(
          "PROJECT_CONFLICT",
          "Planner project differs from the selected project",
        );
      args.project = select;
    }
    if (op === "job_start") {
      const expected = binding
        ? identity({ binding, target: args.target })
        : a.call?.arguments.expectedBinding;
      if (expected) args.expectedBinding = expected;
    }
    const needs = a.needs ?? [];
    const schema = tool.inputSchema;
    const check = { ...args };
    if (transport === "native") delete check.project;
    validate(
      {
        ...schema,
        required: schema.required.filter((k) => !needs.includes(k)),
      },
      check,
    );
    for (const k of needs)
      if (!Object.hasOwn(schema.properties, k))
        throw problem("INVALID_ARGUMENTS", "Unknown planner input " + k);
    const call = { version: 1, transport, arguments: args };
    if (transport === "cli")
      call.argv = [
        "workbench",
        op,
        ...(workspace ? ["--workspace", workspace] : ["--project", root]),
        "--input",
        "-",
      ];
    else
      call.tool =
        (transport === "native" ? "chipsim_workbench_" : "chipsim_") + op;
    return { ...a, call };
  };
  const bind = (entry) => ({
    ...entry,
    ...(entry.nextActions
      ? { nextActions: entry.nextActions.map(action) }
      : {}),
    ...(entry.reviewActions
      ? { reviewActions: entry.reviewActions.map(action) }
      : {}),
  });
  return {
    ...bind(plan),
    ...(plan.guidance ? { guidance: bind(plan.guidance) } : {}),
    ...(plan.stages ? { stages: plan.stages.map(bind) } : {}),
  };
}
