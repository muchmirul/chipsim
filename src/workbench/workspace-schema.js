import { inventoryIdentity, resultSchema, workbenchTools } from "./schema.js";

const handlePattern = "^[A-Za-z][A-Za-z0-9_-]{0,63}$";
export const workspaceHandle = { type: "string", pattern: handlePattern };
export const workspaceGlobalTools = new Set([
  "repository_catalog",
  "github_search",
]);
const discovery = {
  name: "workspace_projects",
  description:
    "List the configured project handles, roots and connection identity.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  outputSchema: resultSchema,
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
};
export const workspaceTools = [
  discovery,
  {
    name: "workspace_scan",
    description:
      "Discover local repositories under one approved workspace root.",
    inputSchema: {
      type: "object",
      properties: {
        root: { type: "integer", minimum: 0, maximum: 31 },
        depth: { type: "integer", minimum: 0, maximum: 6 },
        limit: { type: "integer", minimum: 1, maximum: 80 },
      },
      required: ["root"],
      additionalProperties: false,
    },
    outputSchema: resultSchema,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  ...workbenchTools.map((tool) => {
    if (workspaceGlobalTools.has(tool.name)) return tool;
    const optional = tool.name === "resource_read";
    return {
      ...tool,
      inputSchema: {
        ...tool.inputSchema,
        properties: {
          project: workspaceHandle,
          ...tool.inputSchema.properties,
        },
        required: [
          ...tool.inputSchema.required,
          ...(optional ? [] : ["project"]),
        ],
      },
    };
  }),
];
export const workspaceIdentity = inventoryIdentity(workspaceTools);
