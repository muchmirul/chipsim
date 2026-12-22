// An external client. No provider, global registration, or implicit job start.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { realpath } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  workbenchIdentity,
  workbenchTools,
} from "../../src/workbench/schema.js";

export async function connect(project) {
  const root = await realpath(project);
  const client = new Client({ name: "chipsim-verification", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [
      fileURLToPath(new URL("../../scripts/chipsim.mjs", import.meta.url)),
      "mcp",
      "--project",
      root,
    ],
    env: {
      ...(process.env.CHIPSIM_DVSIM_PYTHON
        ? { CHIPSIM_DVSIM_PYTHON: process.env.CHIPSIM_DVSIM_PYTHON }
        : {}),
    },
  });
  const call = async (name, args = {}) => {
    const response = await client.callTool(
      { name: "chipsim_" + name, arguments: args },
      undefined,
      { timeout: 180000 },
    );
    const body = response.structuredContent;
    if (response.isError || !body?.ok)
      throw Error(JSON.stringify(body?.error ?? response.content));
    return body.result;
  };
  try {
    await client.connect(transport);
    const info = await call("project");
    const { tools } = await client.listTools();
    if (
      info.root !== root ||
      info.toolInventorySha256 !== workbenchIdentity.toolInventorySha256 ||
      info.serverVersion !== workbenchIdentity.serverVersion ||
      tools.length !== workbenchTools.length ||
      workbenchTools.some(
        (t) => !tools.some((r) => r.name === "chipsim_" + t.name),
      )
    )
      throw Error("Wrong MCP project or tool inventory");
    return { info, client, call };
  } catch (e) {
    await client.close();
    throw e;
  }
}

// One managed worker per bound project. A lost connection is resumed using
// the exact persisted request. A deliberate abort cancels the active job.
export async function execute(call, plan, signal, timeoutMs = 120000) {
  const { campaign } = plan;
  for (const cell of plan.cells) {
    signal?.throwIfAborted();
    const { id: job } = await call("job_start", cell.start);
    const deadline = Date.now() + timeoutMs;
    while (true) {
      if (signal?.aborted || Date.now() >= deadline) {
        await call("job_cancel", { job });
        throw Error("Cancellation requested for " + job);
      }
      const status = await call("job_status", { job, waitMs: 1000 });
      if (
        ["completed", "failed", "cancelled", "interrupted"].includes(
          status.state,
        )
      )
        break;
    }
  }
  return call("verification_status", { campaign });
}

async function main() {
  const [root, path, batch, reviewed, ...extra] = process.argv.slice(2);
  if (!batch || extra.length)
    throw Error(
      "Usage: node campaign.mjs PROJECT PLAN.json BATCH [REVIEWED_CAMPAIGN_SHA256]",
    );
  const { call, client } = await connect(root);
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const plan = await call("verification_plan", { path, batch });
    if (reviewed === undefined)
      return console.log(JSON.stringify(plan, null, 2));
    if (reviewed !== plan.campaign)
      throw Error("Campaign differs from reviewed digest");
    const status = await execute(call, plan, ctrl.signal);
    console.log(JSON.stringify(status, null, 2));
    if (!status.satisfied) process.exitCode = 1;
  } finally {
    await client.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main();
