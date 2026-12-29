import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { workbenchTools } from "../src/workbench/schema.js";
import { workspaceTools } from "../src/workbench/workspace-schema.js";
import { bindActions } from "../src/workbench/actions.js";
import {
  focuses,
  focusedView,
  schemaResource,
} from "../src/workbench/focus.js";
import { classify } from "../src/workbench/diagnostics.js";
import { reduceWitness } from "../src/workbench/witness.js";
import { createWorkbench } from "../src/workbench/service.js";
import { init } from "../extensions/riscv/project.mjs";
import { identity } from "../src/design/store.js";
import { report } from "../scripts/harness-report.mjs";

test("literal CLI calls work unchanged for single and workspace roots", () => {
  const result = JSON.parse(
    execFileSync(process.execPath, [
      "scripts/test-harness.mjs",
      "--cli",
      "--probe",
    ]),
  );
  assert.deepEqual(
    result.clients.map((c) => c.pass),
    [true, true],
  );
});

test("focus retains recovery and role-specific schemas on demand", () => {
  for (const registry of [workbenchTools, workspaceTools])
    for (const focus of focuses) {
      const view = focusedView(registry, focus, {
        stages: [{ nextActions: [{ tool: "chipsim_release_status" }] }],
      });
      for (const name of [
        "job_logs",
        "job_cancel",
        "job_retry",
        "job_status",
        "release_status",
        "artifact_read",
      ]) {
        assert.ok(view.operations.includes(name));
        const item = JSON.parse(
          schemaResource(view.schemaPrefix + name, registry).text,
        );
        assert.equal(
          item.inputSchema.required.includes("project"),
          registry === workspaceTools,
        );
      }
      assert.ok(
        JSON.stringify(view).length < JSON.stringify(registry).length / 10,
      );
    }
  assert.throws(() =>
    schemaResource("chipsim://schema/tools/nope", workbenchTools),
  );
});

test("call binding preserves legacy fields and cannot override a workspace", () => {
  const action = {
    kind: "tool",
    tool: "chipsim_validate",
    arguments: { target: "t" },
  };
  const author = { kind: "author", tool: "arbitrary" };
  const plan = {
    nextActions: [action, author, { tool: "repository_catalog" }],
    stages: [{ reviewActions: [action] }],
  };
  const scope = { transport: "mcp", project: "fifo" };
  const out = bindActions(plan, scope);
  assert.deepEqual(out.nextActions[0].arguments, { target: "t" });
  assert.equal(out.nextActions[0].call.arguments.project, "fifo");
  assert.deepEqual(out.nextActions[0], out.stages[0].reviewActions[0]);
  assert.equal(out.nextActions[1], author);
  assert.deepEqual(out.nextActions[2].call.arguments, {});
  action.arguments.project = "other";
  assert.throws(() => bindActions(plan, scope), /differs/);
});

test("integration preflight flags wiring and address conflicts without running tools", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "subsystem-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const root = join(parent, "project");
  await init(root);
  const wb = await createWorkbench(root);
  const inspect = async () =>
    (await wb.call("project_preflight", { integration: "riscv" })).result
      .integration;
  assert.equal((await inspect()).status, "configured");
  const wire = join(root, "interrupt.sv");
  await writeFile(
    wire,
    (await readFile(wire, "utf8")).replace(".irq(irq_bus)", ".irq(32'b0)"),
  );
  assert.match((await inspect()).conflicts.join(), /IRQ/);
  const path = join(root, "platform.json");
  await writeFile(
    path,
    JSON.stringify({ ...JSON.parse(await readFile(path)), base: 65536 }),
  );
  assert.match((await inspect()).conflicts.join(), /overlap/);
  assert.ok(!(await readdir(root)).includes(".chipsim"));
});

test("witness distinguishes unavailable tools and preserves the first failure", async () => {
  for (const [message, category] of [
    ["Missing tool: gcc", "unavailable-tool"],
    ["syntax error", "compilation"],
    ["proof failed", "failed-proof"],
    ["unknown", "unknown"],
  ])
    assert.equal(classify("failed", { message }), category);
  const observe = async (seq) => ({
    check: "level",
    expected: "0",
    actual: seq.includes(2) ? "x" : "1",
  });
  const witness = await reduceWitness([0, 1, 2, 3], observe);
  assert.deepEqual(witness.steps, [0, 2]);
  await assert.rejects(
    reduceWitness([0, 1], async () => null),
    /Missing/,
  );
});

test("external report keeps paired seeds, invalidates unsupported wins and separates outages", () => {
  const pin = identity("test");
  const protocol = {
    version: 1,
    primary: "verified-rate",
    margin: 0.01,
    seeds: [11, 12, 13],
    baseline: identity("before"),
    candidate: identity("after"),
    assignments: ["a", "b"].map((id) => ({
      id,
      client: "cli",
      family: "fifo",
      phase: "pilot",
      weights: pin,
      prompt: pin,
      files: pin,
      tools: pin,
      simulator: pin,
      checks: pin,
      limits: { elapsedMs: 100, tokens: 100, operations: 100 },
    })),
  };
  const frozen = identity(protocol);
  const rows = protocol.assignments.flatMap(({ id }) =>
    protocol.seeds.flatMap((seed) =>
      ["baseline", "candidate"].map((arm) => ({
        id,
        seed,
        arm,
        revision: protocol[arm],
        protocol: frozen,
        status: arm === "candidate" ? "solved" : "failed",
        receipt: pin,
        elapsedMs: 1,
        operations: 1,
        tokens: 1,
        toolCost: 0,
        retries: 0,
        interventions: 0,
        duplicateLaunch: false,
        wrongProject: false,
        claimed: false,
        replayMatched: true,
      })),
    ),
  );
  const [result] = report(protocol, rows, frozen).groups;
  assert.equal(result.candidate.allThree, 2);
  assert.deepEqual(result.cluster95, [1, 1]);
  assert.equal(result.decision, "improved");
  assert.throws(
    () => report(protocol, [...rows, rows[0]], frozen),
    /duplicate/,
  );
  rows[0].status = "outage";
  delete rows[1].receipt;
  const [changed] = report(protocol, rows.slice(0, -1), frozen).groups;
  assert.equal(changed.candidate.unsupported, 1);
  assert.equal(changed.pairs, 4);
  assert.equal(changed.outagePairs, 1);
  assert.equal(changed.missingPairs, 1);
  assert.equal(changed.decision, "keep baseline");
  assert.throws(
    () => report({ ...protocol, margin: 0.2 }, rows, frozen),
    /pre-registered/,
  );
});

test("changed reviewed records reopen a completed workflow without consuming approval", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "reopen-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const wb = await createWorkbench(root);
  const definition = {
    format: "chipsim-workflow",
    version: 1,
    goal: "requirements",
    maxLaunches: 1,
    assumptions: ["Reviewed local brief"],
    stages: [
      {
        id: "brief",
        kind: "decision",
        lifecycle: "requirements",
        prompt: "Review the brief",
      },
    ],
  };
  const save = () =>
    writeFile(join(root, "chipsim.workflow.json"), JSON.stringify(definition));
  await save();
  const start = async () => wb.call("workflow_start", { requestId: "stable" });
  const { id: workflow } = (await start()).result;
  const submit = async (text) => {
    await writeFile(join(root, "brief.txt"), text);
    const { sha256 } = (await wb.call("file_read", { path: "brief.txt" }))
      .result;
    return (
      await wb.call("workflow_resume", {
        workflow,
        record: { path: "brief.txt", sha256 },
      })
    ).result;
  };
  assert.equal((await submit("initial")).status, "completed");
  const reopened = await submit("changed");
  assert.equal(reopened.cursor, 0);
  assert.equal(reopened.steps[0].status, "pending");
  assert.equal(reopened.steps[0].history.length, 1);
  assert.equal((await submit("changed")).status, "completed");
  definition.maxLaunches = 2;
  await save();
  assert.equal((await start()).error.code, "WORKFLOW_CHANGED");
});

test("a denied workflow cannot resume its pending target", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "cancel-flow-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const wb = await createWorkbench(root);
  await writeFile(
    join(root, "chipsim.workflow.json"),
    JSON.stringify({
      format: "chipsim-workflow",
      version: 1,
      maxLaunches: 1,
      stages: [
        {
          id: "rtl",
          kind: "target",
          target: "simulation",
          lifecycle: "verification",
        },
      ],
    }),
  );
  const { id: workflow } = (
    await wb.call("workflow_start", { requestId: "denied" })
  ).result;
  await wb.call("workflow_cancel", { workflow });
  const resumed = (
    await wb.call("workflow_resume", {
      workflow,
      expectedPlan: identity("trial"),
    })
  ).result;
  assert.equal(resumed.status, "cancelled");
  assert.equal(resumed.launches, 0);
});
