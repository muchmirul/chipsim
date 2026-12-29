import { focusedView } from "./focus.js";
import { resolve } from "node:path";
import { createWorkspace } from "./workspace.js";
import { workspaceIdentity, workspaceTools } from "./workspace-schema.js";
import { createWorkbench } from "./service.js";
import { workbenchIdentity, workbenchTools } from "./schema.js";
import { lifecycleDiscovery } from "../agent/discovery.js";
async function inputJSON(value = "{}") {
  if (value !== "-") return JSON.parse(value);
  const chunks = [];
  let bytes = 0;
  for await (const chunk of process.stdin) {
    bytes += chunk.length;
    if (bytes > 8 * 1048576)
      throw new Error("Workbench stdin JSON exceeds 8 MiB");
    chunks.push(chunk);
  }
  return JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)),
  );
}
export async function main(args) {
  if (!args.length || ["help", "--help", "tools"].includes(args[0])) {
    const workspace = args[0] === "tools" && args.includes("--workspace");
    const registry = workspace ? workspaceTools : workbenchTools;
    const selection = args.indexOf("--focus");

    process.stdout.write(
      JSON.stringify(
        {
          format: "chipsim-workbench-result",
          version: 1,
          ok: true,
          result: {
            usage:
              "chipsim workbench TOOL (--project DIRECTORY | --workspace FILE) --input JSON|-\nUse --input - for bounded UTF-8 JSON from stdin (8 MiB transport; normal tool limits still apply).\nchipsim mcp (--project DIRECTORY | --workspace FILE) (optional extensions/mcp npm ci)",
            ...(workspace ? workspaceIdentity : workbenchIdentity),
            lifecycle: lifecycleDiscovery(),
            ...(selection < 0
              ? { tools: registry }
              : { view: focusedView(registry, args[selection + 1]) }),
          },
        },
        null,
        2,
      ) + "\n",
    );
    return;
  }
  const [name, ...rest] = args,
    options = {};
  for (let i = 0; i < rest.length; i += 2) {
    if (
      !["--project", "--workspace", "--input"].includes(rest[i]) ||
      rest[i + 1] === undefined ||
      options[rest[i]] !== undefined
    )
      throw new Error(
        "Expected --project DIRECTORY or --workspace FILE, and --input JSON",
      );
    options[rest[i]] = rest[i + 1];
  }
  if (Boolean(options["--project"]) === Boolean(options["--workspace"]))
    throw new Error(
      "Choose exactly one of --project DIRECTORY and --workspace FILE",
    );
  const result = await (
    await (options["--workspace"]
      ? createWorkspace(options["--workspace"])
      : createWorkbench(options["--project"]))
  ).call(name, await inputJSON(options["--input"]), {
    client: {
      transport: "cli",
      workspace: options["--workspace"] && resolve(options["--workspace"]),
    },
  });
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  if (!result.ok) process.exitCode = 1;
}
