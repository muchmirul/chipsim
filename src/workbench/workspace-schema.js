import { inventoryIdentity, resultSchema, workbenchTools } from "./schema.js";

const handlePattern = "^[A-Za-z][A-Za-z0-9_-]{0,63}$";
export const workspaceHandle = { type: "string", pattern: handlePattern };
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
  ...workbenchTools.map((tool) => {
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
