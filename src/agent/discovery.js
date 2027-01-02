import { fileURLToPath } from "node:url";
import { workbenchIdentity, workbenchTools } from "../workbench/schema.js";
import { workspaceIdentity } from "../workbench/workspace-schema.js";
import { lifecycleUri } from "../workbench/lifecycle-catalog.js";

const installed = (path) =>
  fileURLToPath(new URL("../../" + path, import.meta.url));

// Keep installed help, generated context, prepared projects and MCP resources
// on the same documentation inventory. Discovery does not probe or configure hosts.
export const agentDocumentation = [
  "AGENT_GUIDE.md",
  "AGENT_HARNESS_PLAN.md",
  "CHIP_LIFECYCLE.md",
  "AGENT_CONNECTIONS.md",
  "AGENT_CONTROL.md",
  "AGENT_WORKFLOW.md",
  "AGENT_QUICKSTART.md",
  "AGENT_EXTENSIONS.md",
  "WORKBENCH_MCP.md",
  "VERIFICATION.md",
  "RTL_REVIEW.md",
  "RTL_COMPARISON.md",
  "RISCV.md",
  "TINYTAPEOUT.md",
  "MANUFACTURING.md",
  "LEANHARDWARE.md",
  "MCP_RELIABILITY.md",
  "AGENT_WORK.md",
  "EVOLUTION.md",
  "EVOLUTION_OBJECTIVES.md",
  "CONNECTED_CIRCUITS.md",
  "AGENT_CIRCUITS.md",
  "CHANGELOG.md",
  "TUI.md",
  "VISUALIZATION.md",
  "DEVELOPMENT.md",
  "PROGRAMMING.md",
  "EXISTING_SIMULATORS.md",
  "HDL.md",
  "HDL_DEBUG.md",
  "HDL_ENVIRONMENT.md",
  "DESIGN.md",
  "DESIGN_INPUTS.md",
  "LOCAL_REFERENCES.md",
  "LICENSING.md",
  "CSV_INPUTS.md",
  "MODEL_FORMAT.md",
  "FUNCTION_TABLES.md",
  "REGISTER_BANKS.md",
  "BEHAVIOR_TABLES.md",
  "DOCUMENT_PROFILES.md",
  "ESP32_C6_GPIO.md",
  "ESP32_C6_PCNT.md",
  "REFERENCES.md",
];
export const documentationPaths = () =>
  Object.fromEntries(
    agentDocumentation.map((name) => [name, installed("docs/" + name)]),
  );
export const agentGuideResources = {
  agent: "AGENT_GUIDE.md",
  connections: "AGENT_CONNECTIONS.md",
  quickstart: "AGENT_QUICKSTART.md",
  control: "AGENT_CONTROL.md",
  native: "AGENT_EXTENSIONS.md",
  workbench: "WORKBENCH_MCP.md",
  verification: "VERIFICATION.md",
  "rtl-review": "RTL_REVIEW.md",
  "rtl-comparison": "RTL_COMPARISON.md",
  riscv: "RISCV.md",
  design: "DESIGN.md",
  inputs: "DESIGN_INPUTS.md",
  hdl: "HDL.md",
  debug: "HDL_DEBUG.md",
  physical: "TINYTAPEOUT.md",
  manufacturing: "MANUFACTURING.md",
  leanhardware: "LEANHARDWARE.md",
  reliability: "MCP_RELIABILITY.md",
  evolution: "EVOLUTION.md",
  "evolution-objectives": "EVOLUTION_OBJECTIVES.md",
  circuit: "CONNECTED_CIRCUITS.md",
};

export const lifecycleDiscovery = () => ({
  documentation: installed("docs/CHIP_LIFECYCLE.md"),
  catalog: lifecycleUri,
  focusedIndex: ["workbench", "tools", "--focus", "repair"],
  operationSchema: "chipsim://schema/tools/NAME",
  actions: {
    version: 1,
    field: "call",
    input:
      "Fill only needs. Use call.tool and call.arguments or call.argv with arguments on stdin.",
  },
  cli: ["workbench", "workflow_plan", "--project", "PROJECT"],
  native: "chipsim_workbench_workflow_plan",
  mcp: "chipsim_workflow_plan",
});

export function agentConnections() {
  return {
    availability:
      "Discovery only; does not probe installed hosts/tools, install dependencies or configure clients.",
    startHere: installed("docs/AGENT_GUIDE.md"),
    guide: installed("docs/AGENT_CONNECTIONS.md"),
    lifecycle: lifecycleDiscovery(),
    cli: {
      script: installed("scripts/chipsim.mjs"),
      discovery: [
        ["agent", "help"],
        ["workbench", "tools"],
        ["design", "commands"],
        ["design", "guide"],
        ["hdl", "help"],
        ["circuit", "help"],
        ["table", "help"],
        ["benchmark", "help"],
        ["leanhardware", "--help"],
      ],
      project: ["workbench", "project", "--project", "PROJECT"],
      modelContext: ["agent", "context", "CHIP_OR_PREPARED_PROJECT"],
      argumentConvention:
        "Arrays omit the executable; replace uppercase placeholders and keep each path as one literal argument.",
    },
    native: {
      extension: installed("extensions/chipsim.ts"),
      generalTool: "chipsim_command",
      workbenchTools: workbenchTools.map(
        (tool) => "chipsim_workbench_" + tool.name,
      ),
      snapshotTool: "chipsim_snapshot",
      snapshotSources: [
        "model",
        "waveform",
        "hdlDebug",
        "circuit",
        "netlist",
        "design",
        "agent",
      ],
      project:
        "Pass an explicit project on each workbench call; relative paths use that call's cwd.",
    },
    mcp: {
      command: "chipsim",
      args: ["mcp", "--project", "PROJECT"],
      explicitLaunch: {
        command: process.execPath,
        args: [installed("scripts/chipsim.mjs"), "mcp", "--project", "PROJECT"],
      },
      expectedIdentity: workbenchIdentity,
      workspace: {
        args: ["mcp", "--workspace", "WORKSPACE_JSON"],
        discover: "chipsim_workspace_projects",
        projectParameter: "project",
        expectedIdentity: workspaceIdentity,
      },
      dependencyInstall: {
        command: "npm",
        args: ["ci", "--prefix", installed("extensions/mcp")],
      },
      transport:
        "stdio; single project or configured workspace; stdout is protocol-only",
      tools: workbenchTools.map((tool) => "chipsim_" + tool.name),
      resourceReadTool: "chipsim_resource_read",
      resources: {
        ...Object.fromEntries(
          Object.keys(agentGuideResources).map((topic) => [
            topic,
            "chipsim://guide/" + topic,
          ]),
        ),
        workflow: "chipsim://guide/workbench",
        lifecycle: lifecycleUri,
        objectives: "chipsim://guide/evolution-objectives",
        recipes: "chipsim://guide/recipes",
        schemas: "chipsim://schema/tools",
        project: "chipsim://project/status",
      },
      scope:
        "One bound project and the live workbench schema. Confirm the root and compare the running server's identity before using the lifecycle planner. A separate Pi Durable connection runs persistent goals when explicitly requested. Accepted jobs survive disconnect; cancel explicitly.",
    },
  };
}
