import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { timingInputs } from "../test/fixtures/mcp-opensta.mjs";
import { createWorkbench } from "../src/workbench/service.js";
const root = await mkdtemp(join(tmpdir(), "timing-pair-"));
try {
  const mapped = timingInputs["mapped.v"];
  const baseline = mapped.replace(
    "BUF_X1 u_buffer (.A(data_in)",
    "wire intermediate; BUF_X1 extra (.A(data_in), .Y(intermediate)); BUF_X1 u_buffer (.A(intermediate)",
  );
  const task = {
    adapter: "command",
    inputs: Object.keys(timingInputs),
    options: {
      command: "sta",
      args: ["-exit", "timing.tcl"],
      context: {
        stage: "mapped-netlist",
        corner: "fixture-typical",
        units: { time: "ns" },
      },
    },
    checks: ["setup", "hold"].map((field) => ({
      name: field,
      path: "timing.json",
      field,
      operator: "gte",
      value: 0,
      scope: "Virtual-clock " + field,
      unit: "ns",
    })),
    outputs: [{ path: "timing.json", kind: "report" }],
  };
  const design = {
    format: "chipsim-design",
    version: 1,
    id: "pair",
    tasks: { sta: task },
    targets: {
      timing: {
        tasks: ["sta"],
        requiredChecks: ["sta:setup", "sta:hold", "sta:outputs"],
      },
    },
  };
  for (const [path, value] of Object.entries({
    ...timingInputs,
    "mapped.v": baseline,
    "chipsim.design.json": JSON.stringify(design),
    "chipsim.lock.json": JSON.stringify({
      format: "chipsim-lock",
      version: 1,
      dependencies: [],
    }),
  }))
    await writeFile(join(root, path), value);
  const wb = await createWorkbench(root);
  const call = async (op, args) => {
    const r = await wb.call(op, args);
    assert.ok(r.ok, JSON.stringify(r.error));
    return r.result;
  };
  async function measure(args) {
    const start = await call("job_start", {
      ...args,
      target: "timing",
      requestId: "timing",
    });
    const job = await call("job_status", {
      ...args,
      job: start.id,
      waitMs: 10000,
    });
    assert.equal(job.ready, true, JSON.stringify(job.diagnostics));
    return job.run;
  }
  const left = await measure({});
  const { id: candidate } = await call("candidate_create", {
    requestId: "remove-buffer",
    label: "remove redundant buffer",
  });
  async function edit(path, text) {
    const file = await call("file_read", { candidate, path });
    await call("file_write", {
      path,
      text,
      candidate,
      expectedHash: file.sha256,
    });
  }
  await edit("mapped.v", mapped);
  const right = await measure({ candidate });
  const objective = {
    kind: "slack",
    check: "sta:setup",
    field: "setup",
    unit: "ns",
    library: "cells.lib",
    constraints: "design.sdc",
    design: "mapped.v",
  };
  const compare = async (overrides = {}) =>
    (
      await call("compare", {
        left,
        right,
        rightCandidate: candidate,
        objective: { ...objective, ...overrides },
      })
    ).selection;
  const chosen = await compare();
  assert.equal(chosen.retained, right, JSON.stringify(chosen));
  assert.equal((await compare({ unit: "ps" })).eligible, false);
  assert.equal((await compare({ kind: "power" })).eligible, false);
  await edit(
    "design.sdc",
    timingInputs["design.sdc"].replace("period 10", "period 8"),
  );
  assert.equal((await compare()).eligible, false);
  console.log(JSON.stringify(chosen));
} finally {
  await rm(root, { recursive: true, force: true });
}
