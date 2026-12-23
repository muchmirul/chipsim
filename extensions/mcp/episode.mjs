// Private process boundary for the optional Python supervisor. Never expose this
// pipe to the solver. Both transports use the same workbench implementation.
import { createInterface } from "node:readline";
import { createWorkbench } from "../../src/workbench/service.js";
import { workbenchIdentity } from "../../src/workbench/schema.js";
import { fileURLToPath } from "node:url";

const [, , root, mode] = process.argv;
let client, call;
if (mode === "mcp") {
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StdioClientTransport } =
    await import("@modelcontextprotocol/sdk/client/stdio.js");
  client = new Client(
    { name: "chipsim-rl", version: "1" },
    { capabilities: {} },
  );
  const cli = fileURLToPath(
    new URL("../../scripts/chipsim.mjs", import.meta.url),
  );
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [cli, "mcp", "--project", root],
      env: { PATH: process.env.PATH },
    }),
  );
  call = async (name, args) =>
    (await client.callTool({ name: "chipsim_" + name, arguments: args }))
      .structuredContent;
} else {
  const bench = await createWorkbench(root);
  call = (name, args) => bench.call(name, args);
}
try {
  const project = await call("project", {});
  if (
    !project.ok ||
    project.result.root !== root ||
    project.result.candidate !== null ||
    Object.entries(workbenchIdentity).some(
      ([key, value]) => project.result[key] !== value,
    )
  )
    throw new Error("Unexpected ChipSim project or tool inventory");
  for await (const line of createInterface({ input: process.stdin })) {
    const [name, args] = JSON.parse(line);
    process.stdout.write(JSON.stringify(await call(name, args)) + "\n");
  }
} finally {
  await client?.close();
}
