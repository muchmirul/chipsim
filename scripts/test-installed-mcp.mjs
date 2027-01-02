// Exercise the distribution's own server, dependency lock and detached worker.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { promisify } from "node:util";
import {
  mkdir,
  mkdtemp,
  rm,
  appendFile,
  cp,
  readdir,
  readFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { runtimeIdentity, initDesign } from "../src/design/project.js";
import { Client } from "../extensions/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js";
import { StdioClientTransport } from "../extensions/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js";
import { verifyInstalledOpenSta } from "../test/fixtures/mcp-opensta.mjs";
const exec = promisify(execFile);
const source = fileURLToPath(new URL("../", import.meta.url));
const root = await mkdtemp(join(tmpdir(), "chipsim-installed-mcp-"));
const project = join(root, "project");
const connections = [];
async function connect(location, projectRoot = project, launch = null) {
  const client = new Client({ name: "distribution-check", version: "1" });
  await client.connect(
    new StdioClientTransport({
      command: launch?.command || process.execPath,
      args: launch
        ? launch.args.map((arg) => (arg === "PROJECT" ? projectRoot : arg))
        : [
            join(location, "scripts/chipsim.mjs"),
            "mcp",
            "--project",
            projectRoot,
          ],
      stderr: "pipe",
      env: { ...process.env },
    }),
  );
  connections.push(client);
  const call = async (name, args = {}) => {
    const reply = (
      await client.callTool({ name: "chipsim_" + name, arguments: args })
    ).structuredContent;
    assert.equal(reply.ok, true, JSON.stringify(reply));
    return reply.result;
  };
  return Object.assign(call, { client });
}
async function finish(call, id) {
  for (;;) {
    const j = await call("job_status", { job: id, waitMs: 5000 });
    if (["failed", "cancelled", "completed", "interrupted"].includes(j.state))
      return j;
  }
}

async function verifyLifecycle(installed) {
  const scoped = join(root, "workflow");
  await mkdir(scoped);
  const call = await connect(installed, scoped);
  const put = (path, text, expectedHash = null) =>
    call("file_write", { path, text, expectedHash });
  const guide = (await call("project")).lifecycle;
  const resources = await call.client.listResources();
  assert.ok(resources.resources.some((r) => r.uri === guide));
  const catalog = await call("resource_read", { uri: guide });
  const published = await call.client.readResource({ uri: guide });
  assert.equal(catalog.text, published.contents[0].text);
  for (const stage of JSON.parse(catalog.text).stages) {
    const playbook = JSON.parse(
      (await call("resource_read", { uri: stage.uri })).text,
    );
    assert.equal(playbook.id, stage.id);
    assert.ok(playbook.inputs.length && playbook.exit && playbook.recovery);
  }
  const first = await call("workflow_plan", { goal: "requirements" });
  assert.equal(first.nextActions[0].kind, "author");
  assert.deepEqual(
    await call("workflow_plan", { goal: "requirements" }),
    first,
  );
  assert.deepEqual(await readdir(scoped), []);
  const blocked = await call("workflow_plan", {
    goal: "timing",
    preflight: { expectedRoot: project },
  });
  assert.equal(blocked.status, "blocked");
  assert.deepEqual(blocked.nextActions, []);

  const lock = { format: "chipsim-lock", version: 1, dependencies: [] };
  const timing = {
    adapter: "command",
    inputs: ["mapped.v", "design.sdc", "cell.lib"],
    options: {
      command: process.execPath,
      args: [
        "-e",
        'require("fs").writeFileSync("timing.json", JSON.stringify({ setup: 0.25, hold: 0.1 }))',
      ],
      context: { stage: "post-route", corner: "typ", units: { time: "ns" } },
    },
    outputs: [{ path: "timing.json", kind: "report" }],
    checks: [
      {
        name: "timing",
        path: "timing.json",
        field: "setup",
        operator: "gte",
        value: 0,
        scope: "Fixture setup slack",
      },
    ],
  };
  const config = {
    format: "chipsim-design",
    version: 1,
    id: "netlist-timing",
    tasks: { timing },
    targets: {
      sta: {
        tasks: ["timing"],
        requiredChecks: ["timing:timing", "timing:outputs"],
      },
    },
  };
  await put("chipsim.lock.json", JSON.stringify(lock));
  const draft = await put("chipsim.design.json", "{");
  assert.equal(
    (await call("workflow_plan", { goal: "timing" })).projectDiagnostic.status,
    "invalid",
  );
  config.targets.alternative = config.targets.sta;
  const competing = await put(
    "chipsim.design.json",
    JSON.stringify(config),
    draft.sha256,
  );
  assert.deepEqual(
    (await call("workflow_plan", { goal: "timing" })).stages[0].targetChoices,
    ["alternative", "sta"],
  );
  delete config.targets.alternative;
  const manifest = await put(
    "chipsim.design.json",
    JSON.stringify(config),
    competing.sha256,
  );
  const mapped = await put(
    "mapped.v",
    "module top(input c, output q); assign q=c; endmodule\n",
  );
  const sdc = await put(
    "design.sdc",
    "create_clock -period 10 [get_ports c]\n",
  );
  await put("cell.lib", "library(example) {}\n");
  const timingPlan = await call("workflow_plan", {
    goal: "timing",
    target: "sta",
    preflight: { expectedFiles: [{ path: "mapped.v", sha256: mapped.sha256 }] },
  });
  assert.deepEqual(
    timingPlan.stages.map((stage) => stage.id),
    ["signoff"],
  );
  assert.ok(timingPlan.nextActions.some((a) => a.tool === "chipsim_job_start"));
  const started = await call("job_start", {
    target: "sta",
    requestId: "timing",
  });
  const done = await finish(call, started.id);
  assert.equal(done.ready, true);
  await call.client.close();
  const resumed = await connect(installed, scoped);
  const outcome = await resumed("workflow_plan", {
    goal: "timing",
    run: done.run,
  });
  assert.equal(outcome.status, "complete");
  assert.equal(
    outcome.stages[0].evidence.checks.find((c) => c.name === "timing").context
      .corner,
    "typ",
  );
  const candidate = await resumed("candidate_create", {
    label: "isolated",
    requestId: "timing-candidate",
  });
  const wrong = await resumed.client.callTool({
    name: "chipsim_workflow_plan",
    arguments: { goal: "timing", run: done.run, candidate: candidate.id },
  });
  assert.equal(wrong.structuredContent.error.code, "WORKFLOW_RUN_UNAVAILABLE");
  const edit = async (path, text, expectedHash = null) =>
    resumed("file_write", { path, text, expectedHash });
  await edit(
    "design.sdc",
    "create_clock -period 9 [get_ports c]\n",
    sdc.sha256,
  );
  assert.equal(
    (await resumed("workflow_plan", { goal: "timing", run: done.run }))
      .stages[0].status,
    "stale",
  );
  timing.options.context.requiredCorners = ["typ", "slow"];
  await edit("chipsim.design.json", JSON.stringify(config), manifest.sha256);
  await finish(
    resumed,
    (await resumed("job_start", { target: "sta", requestId: "missing-corner" }))
      .id,
  );
  assert.equal(
    (await resumed("workflow_plan", { goal: "timing" })).stages[0].status,
    "inconclusive",
  );

  const digest = (value) => createHash("sha256").update(value).digest("hex");
  const submission = await edit("submitted.txt", "Archived sample design\n");
  const report = "Example acceptance of submitted design\n";
  await edit("receipt.txt", report);
  await edit(
    "workflow-evidence.json",
    JSON.stringify({
      format: "chipsim-workflow-evidence",
      version: 1,
      records: [
        {
          stage: "manufacturing",
          issuer: "Example shuttle operator",
          date: "2026-12-07",
          disposition: "accepted",
          subject: {
            inputs: [{ path: submission.path, sha256: submission.sha256 }],
            submissionSha256: submission.sha256,
          },
          report: { path: "receipt.txt", sha256: digest(report) },
        },
      ],
    }),
  );
  const accepted = await resumed("workflow_plan", { goal: "manufacturing" });
  assert.equal(accepted.status, "complete");
  assert.equal(accepted.stages[0].status, "reported");
  await edit("receipt.txt", "Receipt changed\n", digest(report));
  assert.equal(
    (await resumed("workflow_plan", { goal: "manufacturing" })).stages[0]
      .status,
    "stale",
  );

  try {
    await exec("eqy", ["-h"]);
    await exec("iverilog", ["-V"]);
  } catch {
    console.log(
      "SKIP native FIFO lifecycle checks (EQY or Icarus unavailable)",
    );
    return;
  }
  const fifo = join(root, "fifo");
  await cp(join(installed, "examples/design/ready-valid-fifo"), fifo, {
    recursive: true,
  });
  const hardware = await connect(installed, fifo);
  for (const [goal, target] of [
    ["simulation", "regression"],
    ["equivalence", "equivalence"],
  ]) {
    const plan = await hardware("workflow_plan", { goal, target });
    assert.equal(
      plan.nextActions.some((a) => a.tool === "chipsim_environment_setup"),
      false,
    );
    const job = await hardware("job_start", { target, requestId: goal });
    const state = await finish(hardware, job.id);
    assert.equal(state.ready, true, JSON.stringify(state.diagnostics));
    assert.equal(
      (await hardware("workflow_plan", { goal, target, run: state.run }))
        .status,
      "complete",
    );
  }
  const script = await hardware("file_read", { path: "equivalence.eqy" });
  const wrapper = await hardware("file_read", { path: "formal-wrapper.sv" });
  await hardware("file_write", {
    path: "gate-wrapper.sv",
    text: wrapper.text.replace("out_valid ? raw_data : 8'b0", "8'b0"),
    expectedHash: null,
  });
  await hardware("file_write", {
    path: script.path,
    text: script.text.replace(
      "netlist.v formal-wrapper.sv",
      "netlist.v gate-wrapper.sv",
    ),
    expectedHash: script.sha256,
  });
  const design = await hardware("file_read", { path: "chipsim.design.json" });
  const changed = JSON.parse(design.text);
  changed.tasks.equivalence.inputs.push("gate-wrapper.sv");
  await hardware("file_write", {
    path: design.path,
    text: JSON.stringify(changed),
    expectedHash: design.sha256,
  });
  const bad = await finish(
    hardware,
    (
      await hardware("job_start", {
        target: "equivalence",
        requestId: "bad-equivalence",
      })
    ).id,
  );
  assert.equal(bad.ready, false);
  const verdict = await hardware("workflow_plan", {
    goal: "equivalence",
    run: bad.run,
  });
  assert.ok(["failed", "inconclusive"].includes(verdict.stages[0].status));
}
try {
  const packed = JSON.parse(
    (
      await exec("npm", ["pack", "--json", "--pack-destination", root], {
        cwd: source,
      })
    ).stdout,
  )[0];
  await exec("npm", [
    "install",
    "--no-audit",
    "--no-fund",
    "--prefix",
    root,
    join(root, packed.filename),
  ]);
  const installed = join(root, "node_modules", "chipsim");
  await exec("npm", [
    "ci",
    "--ignore-scripts",
    "--prefer-offline",
    "--no-audit",
    "--no-fund",
    "--prefix",
    join(installed, "extensions/mcp"),
  ]);
  await verifyLifecycle(installed);
  const module = await import(
    pathToFileURL(join(installed, "src/design/project.js"))
  );
  assert.deepEqual(await module.runtimeIdentity(), await runtimeIdentity());
  await mkdir(project);
  await initDesign(project);
  const { connections } = JSON.parse(
    (
      await exec(
        process.execPath,
        [join(installed, "scripts/chipsim.mjs"), "agent", "help"],
        { cwd: root },
      )
    ).stdout,
  );
  const checkoutCall = await connect(source),
    tarballCall = await connect(
      installed,
      project,
      connections.mcp.explicitLaunch,
    );
  const installedProject = await tarballCall("project");
  assert.equal(installedProject.root, project);
  assert.equal(
    installedProject.serverVersion,
    connections.mcp.expectedIdentity.serverVersion,
  );
  assert.equal(
    installedProject.toolInventorySha256,
    connections.mcp.expectedIdentity.toolInventorySha256,
  );
  assert.equal(
    (await checkoutCall("project")).toolInventorySha256,
    installedProject.toolInventorySha256,
  );
  const liveTools = await tarballCall.client.listTools();
  assert.ok(
    liveTools.tools.some(({ name }) => name === connections.lifecycle.mcp),
  );
  assert.match(tarballCall.client.getInstructions(), /bootstrapRecovery/);
  assert.equal(installedProject.lifecycle, connections.lifecycle.catalog);
  const contract = JSON.parse(
    (await tarballCall("resource_read", { uri: connections.lifecycle.catalog }))
      .text,
  );
  assert.equal(contract.stages.length, 10);
  assert.deepEqual(
    await tarballCall("manufacturing_profiles"),
    await checkoutCall("manufacturing_profiles"),
  );
  if (process.argv.includes("--native")) {
    const native = join(root, "netlist-opensta");
    await mkdir(native);
    const nativeCall = await connect(installed, native);
    const { profiles } = await nativeCall("manufacturing_profiles");
    const profile = profiles.find(({ id }) => id === "tinytapeout-ihp-v1");
    await verifyInstalledOpenSta(nativeCall, finish, profile.pins.image);
    const child = spawn(
      process.execPath,
      ["--test", join(source, "test/manufacturing-mcp.test.js")],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          CHIPSIM_TEST_MANUFACTURING: "1",
          CHIPSIM_TEST_MANUFACTURING_CLI: join(
            installed,
            "scripts/chipsim.mjs",
          ),
        },
      },
    );
    const [code, signal] = await once(child, "exit");
    assert.equal(
      code,
      0,
      "Installed native manufacturing acceptance exited with " +
        (signal || code),
    );
  }
  for (const uri of [
    "chipsim://guide/agent",
    "chipsim://guide/leanhardware",
    "chipsim://guide/rtl-review",
    "chipsim://guide/rtl-comparison",
    "chipsim://guide/progressive",
  ]) {
    const guide = await tarballCall("resource_read", { uri });
    assert.equal(guide.mimeType, "text/markdown");
    assert.match(guide.text, /^# /);
    assert.deepEqual(guide, await checkoutCall("resource_read", { uri }));
  }
  const reviewRecipe = await tarballCall("resource_read", {
    uri: "chipsim://guide/recipes?topic=rtl-review",
  });
  assert.equal(reviewRecipe.mimeType, "application/json");
  const { recipe } = JSON.parse(reviewRecipe.text);
  assert.deepEqual(recipe.adapters, ["rtl-review"]);
  assert.equal(
    JSON.parse(
      await readFile(join(recipe.verificationExample, "review.json"), "utf8"),
    ).top,
    "queue",
  );
  const file = await checkoutCall("file_read", { path: "chipsim.design.json" });
  const config = JSON.parse(file.text);
  config.tasks = {
    ok: {
      adapter: "command",
      options: { command: process.execPath, args: ["-e", "process.exit(0)"] },
    },
  };
  config.targets = {
    simulation: { tasks: ["ok"], requiredChecks: ["ok:execution"] },
  };
  await checkoutCall("file_write", {
    path: file.path,
    text: JSON.stringify(config),
    expectedHash: file.sha256,
  });
  const job = await checkoutCall("job_start", {
    target: "simulation",
    requestId: "distribution",
  });
  assert.equal((await finish(checkoutCall, job.id)).ready, true);
  await tarballCall("job_retry", { job: job.id });
  assert.equal((await finish(tarballCall, job.id)).ready, true);
  await appendFile(
    join(installed, "src/design/adapters.js"),
    "\n// distribution identity control\n",
  );
  assert.notEqual(
    (await module.runtimeIdentity()).sha256,
    (await runtimeIdentity()).sha256,
  );
  await tarballCall("job_retry", { job: job.id });
  const changed = await finish(tarballCall, job.id);
  assert.equal(changed.state, "interrupted");
  assert.equal(changed.ready, false);
  assert.match(changed.error, /runtime changed since snapshot/);
  const { profiles } = await tarballCall("manufacturing_profiles");
  assert.ok(profiles.every((profile) => profile.status === "candidate"));
  console.log(
    "PASS checkout/package identity, installed stdio schemas, snapshot retry and adapter-change control",
  );
} finally {
  await Promise.all(connections.map((c) => c.close()));
  await rm(root, { recursive: true, force: true });
}
