// Opt-in integration tests with actual simulators. No network, model or benchmark data.
import test from "node:test";
import assert from "node:assert/strict";
import {
  chmod,
  stat,
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createWorkbench } from "../src/workbench/service.js";
import { candidateRoot } from "../src/workbench/files.js";
import { Store } from "../src/design/store.js";

async function fixture(t, example = "rtl-review") {
  const root = await mkdtemp(join(tmpdir(), "chipsim-review-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL("../examples/" + example + "/", import.meta.url), root, {
    recursive: true,
  });
  const api = await createWorkbench(root);
  let call = async (name, args = {}) => {
    const answer = await api.call(name, args);
    if (!answer.ok) throw Error(JSON.stringify(answer.error));
    return answer.result;
  };
  if (process.env.CHIPSIM_REVIEW_MCP === "1") {
    const { connect } = await import("../extensions/mcp/campaign.mjs");
    const session = await connect(root);
    t.after(() => session.client.close());
    call = session.call;
    t.diagnostic("fresh MCP " + session.info.toolInventorySha256);
  }
  async function run(cand = {}, reuse = false) {
    const job = await call("job_start", {
      ...cand,
      requestId: randomUUID(),
      target: "review",
      reuse,
    });
    const deadline = Date.now() + 90000;
    let state;
    do {
      state = await call("job_status", { ...cand, job: job.id, waitMs: 10000 });
      if (state.run) return state.run;
    } while (
      ["accepted", "running"].includes(state.state) &&
      Date.now() < deadline
    );
    assert.fail("Review job did not complete " + JSON.stringify(state));
  }
  const edit = async (scope, path, mutate) => {
    const file = await call("file_read", { ...scope, path });
    return call("file_write", {
      ...scope,
      path,
      text: mutate(file.text),
      expectedHash: file.sha256,
    });
  };
  const candidate = async () => {
    const { id, baseRevision } = await call("candidate_create", {
      label: "trial",
    });
    return {
      trial: { candidate: id },
      apply: { candidate: id, expectedRevision: baseRevision },
    };
  };
  return { root, call, run, edit, candidate };
}
const bug = (s) => s.replace("prior + data", "prior - data");
const repair = (s) => s.replace("prior - data", "prior + data");

test("a new arithmetic defect is localized, replayed and blocked", async (t) => {
  const { root, call, run, edit, candidate } = await fixture(t);
  const baseline = await run();
  const { trial, apply } = await candidate();
  await edit(trial, "step.sv", bug);
  const id = await run(trial);
  const result = await call("review_result", { ...trial, run: id, baseline });
  assert.equal(result.verdict, "fail");
  assert.equal(result.inputsCurrent, true);
  assert.equal(result.simulation.first.step, 2);
  assert.equal(result.simulation.first.signal, "total");
  assert.equal(result.simulation.first.actual, "0xe");
  assert.equal(result.simulation.first.expected, "0x0");
  assert.equal(result.formal.verdict, "fail");
  assert.ok(result.formal.firstFailure);
  assert.ok(
    result.cone.drivers.some(
      (d) =>
        d.cell === "$sub" &&
        d.edgesBack === 1 &&
        d.locations.some((l) => l.path === "step.sv" && l.line === 2),
    ),
  );
  const { counts, changed, affected } = result.comparison;
  assert.deepEqual(changed, ["step.sv"]);
  assert.deepEqual(affected, ["accumulator.sv", "step.sv"]);
  const { trace: delta, driversInChangedFiles } = result.comparison;
  assert.equal(delta.firstPin.sample, 2);
  assert.equal(delta.firstPin.signal, "total");
  assert.equal(delta.firstPin.before, "0x0");
  assert.equal(delta.firstPin.after, "0xe");
  assert.equal(delta.firstWatch.step, 1);
  assert.equal(delta.firstWatch.phase, "pre-edge");
  assert.deepEqual(delta.firstPin.earlierWatch, delta.firstWatch);
  assert.equal(delta.firstWatch.signal, "sum");
  const source = driversInChangedFiles.find(
    (d) => d.path === "step.sv" && d.line === 2,
  );
  assert.equal(source.edgesBack, 1);
  assert.match(source.previousAtLine, /prior \+ data/);
  assert.match(source.currentAtLine, /prior - data/);
  assert.ok(counts.regressed > 0);
  assert.equal(counts.regressed + counts.preserved, 30);
  const bad = await call("review_result", {
    ...trial,
    run: id,
    baseline,
    view: "cases",
    status: "regressed",
    limit: 1,
  });
  assert.equal(bad.total, counts.regressed);
  assert.equal(bad.items[0].key, "fixed/wrap");
  assert.equal(bad.nextOffset, 1);
  await assert.rejects(call("candidate_apply", apply), /REVIEW_REQUIRED/);
  await assert.rejects(
    call("candidate_apply", { ...apply, review: { baseline, run: id } }),
    /REVIEW_REJECTED/,
  );
  assert.match(await readFile(join(root, "step.sv"), "utf8"), /prior \+ data/);
  const inspect = await call("review_context", {
    ...trial,
    spec: "review.json",
  });
  const probe = {
    ...trial,
    spec: "review.json",
    name: "replay",
    expectedHash: inspect.contract.probes.sha256,
    source: { run: id, kind: "formal" },
    watch: ["add_word.prior"],
  };
  const appended = await call("review_probe", probe);
  await assert.rejects(call("review_probe", probe), /EDIT_CONFLICT/);
  const again = await run(trial);
  const retest = await call("review_result", {
    ...trial,
    run: again,
    baseline,
    view: "cases",
    status: "added",
  });
  assert.equal(retest.items[0].verdict, "fail");
  const trace = await call("review_result", {
    ...trial,
    run: again,
    view: "samples",
    offset: 2,
    limit: 1,
  });
  assert.equal(trace.items[0].watch["add_word.prior"], "0xe");
  assert.equal(trace.items[0].preWatch["add_word.prior"], "0xf");
  assert.equal(trace.items[0].preWatch.sum, "0xe");
  assert.equal(trace.items[0].watch.sum, "0xd");
  assert.equal(appended.remaining, 31);
  const stale = await call("review_result", { ...trial, run: id });
  assert.equal(stale.inputsCurrent, false);
  t.diagnostic(
    JSON.stringify({
      counts,
      witnessFrames: result.formal.frameCount,
      rerun: retest.items[0].verdict,
    }),
  );
});

test("full simultaneous FIFO transfer, delayed data loss, directed replay and repair", async (t) => {
  const { call, run, edit, candidate } = await fixture(t, "rtl-review-fifo");
  const baseline = await run();
  const healthy = await call("review_result", { run: baseline });
  assert.equal(healthy.verdict, "pass", JSON.stringify(healthy));
  assert.equal(healthy.simulation.eventHits.fullReplacement, 1);
  assert.equal(healthy.simulation.eventHits.resetWhenFull, 1);
  assert.equal(healthy.simulation.eventHits.fullStall, 1);
  const { trial, apply } = await candidate();
  const trigger = "front <= count == 1 ? din : back;";
  const original = trigger + "\n        back <= din;";
  await edit(trial, "queue.sv", (s) =>
    s.replace(original, trigger + "\n        back <= back;"),
  );
  const bad = await run(trial);
  const diagnosis = await call("review_result", {
    ...trial,
    run: bad,
    baseline,
  });
  assert.equal(diagnosis.simulation.first.case, "generated/fifo-full-replace");
  assert.equal(diagnosis.simulation.first.step, 4);
  assert.equal(diagnosis.simulation.first.events.fullReplacement, 3);
  assert.equal(diagnosis.simulation.first.events.read, 4);
  assert.equal(diagnosis.simulation.first.expected, "0x3");
  assert.equal(diagnosis.simulation.first.actual, "0x2");
  assert.equal(diagnosis.comparison.counts.regressed, 1);
  assert.equal(diagnosis.comparison.trace.firstPin.earlierWatch.step, 3);
  assert.equal(diagnosis.comparison.trace.firstPin.earlierWatch.signal, "back");
  assert.equal(diagnosis.comparison.trace.firstPin.earlierWatch.after, "0x2");
  const [location] = diagnosis.comparison.editedAssignments;
  assert.equal(location.signal, "back");
  assert.equal(location.step, 3);
  assert.equal(location.path, "queue.sv");
  assert.equal(location.line, 29);
  assert.match(location.currentAtLine, /back <= back/);
  assert.match(location.previousAtLine, /back <= din/);
  assert.equal(diagnosis.formal.verdict, "fail");
  const { experiment: replay, alternatives } = diagnosis.suggestions.find(
    (s) => s.stage === "simulation",
  );
  const variant = alternatives.find((v) => v.change.signal === "pop");
  assert.equal(variant.change.step, 3);
  assert.ok(variant.change.events.includes("fullReplacement"));
  assert.equal(variant.change.before, "0x1");
  assert.equal(variant.change.after, "0x0");
  assert.equal(variant.arguments.steps.length, 5);
  assert.equal(variant.arguments.steps[3].push, "0x1");
  const control = await call(variant.tool, variant.arguments);
  assert.deepEqual(control.expectedLast, { count: "0x1", dout: "0x2" });
  replay.arguments.expectedHash = control.sha256;
  const probe = await call(replay.tool, replay.arguments);
  assert.equal(probe.steps, 5);
  const rerun = await call("review_result", {
    ...trial,
    run: await run(trial),
    baseline,
    view: "cases",
    status: "added",
  });
  assert.equal(rerun.items[0].verdict, "pass");
  assert.equal(rerun.items[1].failure.step, 4);
  const stale = await call("review_result", { ...trial, run: bad });
  assert.ok(stale.suggestions.every((s) => !s.experiment));
  await edit(trial, "queue.sv", (s) =>
    s.replace("back <= back;", "back <= din;"),
  );
  const repaired = await run(trial);
  const accepted = await call("candidate_apply", {
    ...apply,
    review: { run: repaired, baseline },
  });
  assert.equal(accepted.review.counts.preserved, 4);
  assert.equal(accepted.review.counts.added, 2);
  t.diagnostic(
    JSON.stringify({
      pin: diagnosis.comparison.trace.firstPin,
      assignment: location,
      control: { ...variant.change, verdict: rerun.items[0].verdict },
      events: diagnosis.simulation.first.events,
      repair: accepted.review.counts,
    }),
  );
});

test("repair, fresh evidence, frozen scope and tamper checks", async (t) => {
  const { root, call, run, edit, candidate } = await fixture(t);
  await edit({}, "step.sv", bug);
  const baseline = await run();
  const { trial, apply } = await candidate();
  await edit(trial, "step.sv", repair);
  const id = await run(trial);
  const result = await call("review_result", { ...trial, run: id, baseline });
  assert.ok(
    result.ready &&
      result.comparison.counts.fixed > 0 &&
      result.comparison.counts.regressed === 0,
  );
  const request = { ...apply, review: { run: id, baseline } };
  const reused = await run(trial, true);
  assert.equal(
    (await call("review_result", { ...trial, run: reused })).reused,
    true,
  );
  await assert.rejects(
    call("candidate_apply", { ...apply, review: { run: reused, baseline } }),
    /reuse disabled/,
  );
  await edit(trial, "step.sv", bug);
  await edit(trial, "step.sv", (s) => s + "\n");
  await assert.rejects(call("candidate_apply", request), /stale/);
  await edit(trial, "step.sv", (s) => repair(s).slice(0, -1));
  await edit(trial, "chipsim.design.json", (s) => s + "\n");
  await assert.rejects(
    call("candidate_apply", request),
    /outside reviewed scope/,
  );
  await edit(trial, "chipsim.design.json", (s) => s.slice(0, -1));
  if (process.platform !== "win32") {
    const source = join(await candidateRoot(root, trial.candidate), "step.sv");
    const mode = (await stat(source)).mode & 0o777;
    await chmod(source, mode ^ 0o100);
    await assert.rejects(call("candidate_apply", request), /changed mode/);
    await chmod(source, mode);
  }
  const workbench = await createWorkbench(root);
  const oldPath = process.env.PATH;
  try {
    process.env.PATH = join(root, "missing-tools");
    const rejected = await workbench.call("candidate_apply", request);
    assert.equal(rejected.error.code, "REVIEW_REJECTED");
    assert.match(rejected.error.message, /toolchain.*stale/);
  } finally {
    process.env.PATH = oldPath;
  }
  const applied = await call("candidate_apply", request);
  assert.equal(applied.review.counts.fixed, result.comparison.counts.fixed);
  assert.match(await readFile(join(root, "step.sv"), "utf8"), /prior \+ data/);
  const store = new Store(await candidateRoot(root, trial.candidate));
  const artifact = await store.get(result.report, "artifact");
  await rm(store.blobPath(artifact.payload.sha256));
  await writeFile(store.blobPath(artifact.payload.sha256), "{}");
  await assert.rejects(
    call("review_result", { ...trial, run: id }),
    /integrity|damaged|digest|mismatch|corrupt/i,
  );
});

test("clocked SAT observes outputs after each edge with the same sampled inputs as Icarus", async (t) => {
  const { edit, run, call } = await fixture(t);
  await edit(
    {},
    "step.sv",
    () =>
      [
        "module step(input wire clk, rst, d, output wire y);",
        "  reg q;",
        "  always @(posedge clk) q <= rst ? 0 : d;",
        "  assign y = rst ? 0 : q ^ d;",
        "endmodule",
      ].join("\n") + "\n",
  );
  await edit({}, "review.json", () =>
    JSON.stringify({
      format: "chipsim-rtl-review",
      version: 1,
      sources: ["step.sv"],
      top: "step",
      clock: "clk",
      reset: { port: "rst", active: 1 },
      inputs: { rst: 1, d: 1 },
      outputs: { y: { bits: 0, width: 1 } },
      cases: [
        {
          name: "zero",
          steps: [
            { rst: 1, d: 0 },
            { rst: 0, d: 0 },
          ],
        },
      ],
      formal: { depth: 3 },
      probes: "probes.json",
    }),
  );
  const healthy = await call("review_result", { run: await run() });
  assert.equal(healthy.simulation.verdict, "pass");
  assert.equal(healthy.formal.verdict, "pass", JSON.stringify(healthy.formal));
  await edit({}, "step.sv", (s) => s.replace("0 : d;", "0 : 0;"));
  const broken = await call("review_result", { run: await run() });
  assert.equal(broken.simulation.verdict, "pass");
  assert.equal(broken.formal.verdict, "fail");
  const replay = broken.suggestions.find(
    (s) => s.stage === "formal",
  ).experiment;
  await call(replay.tool, replay.arguments);
  const check = await call("review_result", { run: await run() });
  assert.equal(check.simulation.verdict, "fail");
  assert.equal(check.simulation.first.actual, "0x1");
  assert.ok(check.simulation.first.step <= broken.formal.firstFailure.step - 2);
});

test("simulation-only reviews cannot pass a port padded by Icarus", async (t) => {
  const { call, run, edit } = await fixture(t);
  await edit({}, "review.json", () =>
    JSON.stringify({
      format: "chipsim-rtl-review",
      version: 1,
      top: "step",
      sources: ["step.sv"],
      inputs: { a: 4 },
      outputs: { y: { ref: "a" } },
      cases: [{ name: "zero", steps: [{ a: 0 }] }],
    }),
  );
  for (const widths of [
    ["3", "3"],
    ["3", "2"],
    ["1", "3"],
    ["4", "3"],
  ]) {
    const [a, y] = widths;
    await edit(
      {},
      "step.sv",
      () =>
        "module step(input [" +
        a +
        ":0] a,output [" +
        y +
        ":0] y);assign y=a;endmodule\n",
    );
    const report = await call("review_result", { run: await run() });
    if (a === "3" && y === "3") assert.equal(report.verdict, "pass");
    else {
      assert.equal(report.ready, false);
      assert.equal(report.verdict, "fail");
      assert.ok(
        report.diagnostics.some((d) =>
          /width|expects|padding|pruning/i.test(d.message),
        ),
      );
    }
  }
});

test("an undefined pin outside visible examples fails SAT and replays as unknown", async (t) => {
  const { call, run, edit } = await fixture(t);
  await edit({}, "review.json", () =>
    JSON.stringify({
      format: "chipsim-rtl-review",
      version: 1,
      top: "step",
      sources: ["step.sv"],
      inputs: { a: 4 },
      outputs: { y: { ref: "a" } },
      formal: { depth: 1 },
      probes: "probes.json",
      cases: [{ name: "zero", steps: [{ a: 0 }] }],
    }),
  );
  await edit(
    {},
    "step.sv",
    () =>
      "module step(input [3:0] a,output [3:0] y);assign y=(a==7)?4'bxxxx:a;endmodule\n",
  );
  const report = await call("review_result", { run: await run() });
  assert.equal(report.simulation.verdict, "pass");
  assert.equal(report.formal.verdict, "fail");
  assert.equal(report.formal.firstFailure.in.a, "0111");
  const probe = report.suggestions.find((s) => s.stage === "formal").experiment;
  await call(probe.tool, probe.arguments);
  const check = await call("review_result", { run: await run() });
  assert.equal(check.simulation.first.actual, "0bxxxx");
  assert.equal(check.ready, false);
});

test("SAT can find a defect outside the sampled domain", async (t) => {
  const { root, call, run } = await fixture(t);
  await writeFile(
    join(root, "step.sv"),
    "module step(input [3:0] a,output [3:0] y); assign y = a==7 ? 0 : a; endmodule\n",
  );
  await writeFile(
    join(root, "review.json"),
    JSON.stringify({
      format: "chipsim-rtl-review",
      version: 1,
      top: "step",
      sources: ["step.sv"],
      inputs: { a: 4 },
      outputs: { y: { ref: "a" } },
      cases: [{ name: "zero", steps: [{ a: 0 }] }],
      formal: { depth: 1 },
      probes: "probes.json",
    }),
  );
  const id = await run();
  const r = await call("review_result", { run: id });
  assert.equal(r.simulation.verdict, "pass");
  assert.equal(r.formal.verdict, "fail");
  assert.equal(r.formal.firstFailure.in.a, "0111");
  assert.equal(r.ready, false);
  await call("review_probe", {
    spec: "review.json",
    name: "missing-seven",
    expectedHash: (await call("file_read", { path: "probes.json" })).sha256,
    source: { run: id, kind: "formal" },
  });
  const observed = await call("review_result", { run: await run() });
  assert.equal(observed.simulation.first.expected, "0x7");
  assert.equal(observed.simulation.first.actual, "0x0");
});

test(
  "measure real Liberty mapping, timing and power and enforce a budget",
  {
    skip: !process.env.CHIPSIM_REVIEW_LIB,
  },
  async (t) => {
    const { root, call, run, edit, candidate } = await fixture(t);
    await copyFile(process.env.CHIPSIM_REVIEW_LIB, join(root, "cells.lib"));
    await edit({}, "review.json", (s) =>
      JSON.stringify({
        ...JSON.parse(s),
        physical: {
          liberty: "cells.lib",
          corner: "typical",
          periodNs: 2,
          inputDelayNs: 0.2,
          outputDelayNs: 0.2,
          loadPf: 0.005,
          limits: { minSlackNs: 0, maxPowerW: 0.001, maxArea: 0 },
        },
      }),
    );
    const baseline = await run();
    const { trial } = await candidate();
    await edit(trial, "step.sv", (s) => s + "\n");
    const r = await call("review_result", {
      ...trial,
      run: await run(trial),
      baseline,
    });
    assert.equal(r.simulation.verdict, "pass");
    assert.equal(r.physical.verdict, "fail", JSON.stringify(r.physical));
    assert.ok(r.physical.violated.includes("maxArea"));
    assert.ok(r.physical.metrics.area > 0 && r.physical.metrics.powerW > 0);
    assert.ok(
      r.physical.paths.hold.segments.length > 0 &&
        r.physical.paths.setup.segments.length > 0,
    );
    assert.ok(r.physical.cells > 0 && r.physical.mostCommonCells.length > 0);
    assert.equal(r.comparison.metricDeltas.area, 0);
    assert.equal(r.ready, false);
    t.diagnostic(JSON.stringify(r.physical));
  },
);

test(
  "run OpenROAD detailed placement, capture DEF, and enforce wire length",
  {
    skip: !process.env.CHIPSIM_REVIEW_LIB || !process.env.CHIPSIM_REVIEW_LEF,
  },
  async (t) => {
    const { root, call, run, edit } = await fixture(t);
    const lefs = process.env.CHIPSIM_REVIEW_LEF;
    await copyFile(process.env.CHIPSIM_REVIEW_LIB, join(root, "cells.lib"));
    await copyFile(
      join(lefs, "NangateOpenCellLibrary.tech.lef"),
      join(root, "tech.lef"),
    );
    await copyFile(
      join(lefs, "NangateOpenCellLibrary.macro.mod.lef"),
      join(root, "cells.lef"),
    );
    await edit({}, "review.json", (s) =>
      JSON.stringify({
        ...JSON.parse(s),
        physical: {
          liberty: "cells.lib",
          corner: "typical",
          periodNs: 2,
          inputDelayNs: 0.2,
          outputDelayNs: 0.2,
          loadPf: 0.005,
          limits: { minSlackNs: 0, maxPowerW: 0.001, maxArea: 100 },
          placement: {
            techLef: "tech.lef",
            cellLef: "cells.lef",
            site: "FreePDK45_38x28_10R_NP_162NW_34O",
            die: [0, 0, 24, 24],
            core: [2, 2, 22, 22],
            horizontal: "metal3",
            vertical: "metal4",
            rcLayer: "metal3",
            density: 0.45,
            maxUtilization: 0.65,
            maxHpwlUm: 1,
          },
        },
      }),
    );
    const r = await call("review_result", { run: await run() });
    assert.equal(r.physical.verdict, "pass");
    assert.equal(r.placement.verdict, "fail", JSON.stringify(r.placement));
    assert.deepEqual(r.placement.violated, ["maxHpwlUm"]);
    assert.equal(r.placement.metrics.violations, 0);
    assert.ok(
      r.placement.metrics.hpwlUm > 1 &&
        r.placement.metrics.powerW > 0 &&
        r.evidence["out/placed.def"],
    );
    assert.equal(r.ready, false);
    t.diagnostic(JSON.stringify(r.placement.metrics));
  },
);

test("nested Verilog file lists pin order, macros and include closure in both backends", async (t) => {
  const { root, call, edit, candidate, run } = await fixture(t);
  for (const dir of ["src", "include"]) await mkdir(join(root, dir));
  await writeFile(
    join(root, "top.f"),
    "+incdir+include\n-F src/parts.f\naccumulator.sv\n",
  );
  await writeFile(
    join(root, "src/parts.f"),
    "+define+USE_STEP+WIDTH=4\n../step.sv\n",
  );
  await writeFile(join(root, "include/data.svh"), "\u0060define ARG data\n");
  await edit(
    {},
    "step.sv",
    () =>
      [
        '\u0060include "data.svh"',
        "module step(input wire [\u0060WIDTH-1:0] prior,data, output wire [3:0] sum);",
        "\u0060ifdef USE_STEP",
        "  assign sum=prior + \u0060ARG;",
        "\u0060else",
        "  assign sum=prior - data;",
        "\u0060endif",
        "endmodule",
      ].join("\n") + "\n",
  );
  await edit({}, "review.json", (raw) => {
    const { sources, ...contract } = JSON.parse(raw);
    return JSON.stringify({ ...contract, filelist: "top.f" });
  });
  const config = await call("review_context", {
    filelist: "top.f",
    changed: ["include/data.svh"],
  });
  assert.deepEqual(
    config.items.map((r) => r.path),
    ["step.sv", "accumulator.sv", "include/data.svh"],
  );
  assert.equal(config.affectedCount, 3);
  assert.equal(config.filelists.length, 2);
  assert.deepEqual(config.defines, { WIDTH: 4, USE_STEP: true });
  const baseline = await run();
  const initial = await call("review_result", { run: baseline });
  assert.equal(initial.verdict, "pass", JSON.stringify(initial));
  assert.equal(initial.formal.verdict, "pass");
  const { trial, apply } = await candidate();
  await edit(trial, "src/parts.f", (raw) =>
    raw.replace("USE_STEP", "ALTERNATE"),
  );
  const changed = await call("review_context", {
    ...trial,
    spec: "review.json",
    changed: ["src/parts.f"],
  });
  assert.equal(changed.affectedCount, 3);
  const id = await run(trial);
  const negative = await call("review_result", { ...trial, run: id });
  assert.equal(negative.simulation.verdict, "fail");
  assert.equal(negative.formal.verdict, "fail");
  await assert.rejects(
    call("review_result", { ...trial, run: id, baseline }),
    /different/,
  );
  await assert.rejects(
    call("candidate_apply", { ...apply, review: { baseline, run: id } }),
    /outside reviewed scope/,
  );
});

test("two broken compilations can have different causes and zero observed fixes", async (t) => {
  const { call, run, edit, candidate } = await fixture(t);
  await edit({}, "accumulator.sv", (s) =>
    s.replace("step add_word(", "missing_step add_word("),
  );
  const baseline = await run();
  const { trial, apply } = await candidate();
  await edit(trial, "step.sv", (s) => s.replace("prior + data", "prior +"));
  const id = await run(trial);
  const result = await call("review_result", { ...trial, run: id, baseline });
  const { diagnostics, counts } = result.comparison;
  assert.equal(result.verdict, "fail");
  assert.ok(
    diagnostics.added.some((d) => d.path === "step.sv" && d.line === 2),
  );
  assert.ok(diagnostics.absent.some((d) => d.category === "dependency"));
  const firstPage = await call("review_result", {
    ...trial,
    run: id,
    baseline,
    view: "diagnostics",
    limit: 1,
  });
  assert.equal(firstPage.items[0].change, "added");
  assert.equal(firstPage.nextOffset, 1);
  assert.equal(
    firstPage.total,
    Object.values(diagnostics.counts).reduce((a, b) => a + b, 0),
  );
  assert.equal(counts.unobserved, 30);
  assert.equal(counts.fixed, 0);
  await assert.rejects(
    call("candidate_apply", { ...apply, review: { baseline, run: id } }),
    /REVIEW_REJECTED/,
  );
});

test("early simulator exit and unsupported synchronous proof assumptions cannot certify a design", async (t) => {
  const { call, run, edit } = await fixture(t);
  await edit({}, "step.sv", (s) =>
    s
      .replace("endmodule", "initial #1 $finish;\nendmodule")
      .replace(/^module/, "\u0060timescale 1ns/1ps\nmodule"),
  );
  const incomplete = await call("review_result", { run: await run() });
  assert.equal(incomplete.ready, false);
  assert.equal(incomplete.simulation.verdict, "inconclusive");
  await edit({}, "step.sv", (s) => s.replace("initial #1 $finish;", ""));
  await edit({}, "accumulator.sv", (s) =>
    s.replace("posedge clk", "posedge clk or posedge rst"),
  );
  const asynchronous = await call("review_result", { run: await run() });
  assert.equal(asynchronous.ready, false);
  assert.equal(asynchronous.formal.verdict, "inconclusive");
  assert.match(asynchronous.error, /synchronous reset|unsupported proof/);
});

test("a passing run cannot erase a parent probe or replace a contract", async (t) => {
  const { call, run, edit, candidate } = await fixture(t);
  const context = await call("review_context", { spec: "review.json" });
  await call("review_probe", {
    spec: "review.json",
    expectedHash: context.contract.probes.sha256,
    name: "keep",
    steps: [{ rst: 1, load: 0, valid: 1, ready: 0, data: 2 }],
  });
  const baseline = await run();
  const { trial, apply } = await candidate();
  await edit(trial, "probes.json", () => "[]");
  const erased = await run(trial);
  assert.equal(
    (await call("review_result", { ...trial, run: erased })).ready,
    true,
  );
  await assert.rejects(
    call("review_result", { ...trial, run: erased, baseline }),
    /retained/,
  );
  await assert.rejects(
    call("candidate_apply", { ...apply, review: { baseline, run: erased } }),
    /retained/,
  );
  await edit(trial, "review.json", (s) => {
    const spec = JSON.parse(s);
    delete spec.formal;
    return JSON.stringify(spec);
  });
  const relaxed = await run(trial);
  await assert.rejects(
    call("review_result", { ...trial, run: relaxed, baseline }),
    /different/,
  );
  await assert.rejects(
    call("candidate_apply", { ...apply, review: { baseline, run: relaxed } }),
    /outside reviewed scope/,
  );
});

test("table oracle catches a write-first collision without synthesizing the test controller", async (t) => {
  const { call, run, edit, root } = await fixture(t);
  await writeFile(
    join(root, "bank.sv"),
    [
      "module bank(input wire clk,rst,we,addr, input wire [3:0] din, output reg [3:0] dout);",
      "reg [3:0] mem[0:1];",
      "always @(posedge clk) begin",
      " if(rst) begin mem[0]<=0; mem[1]<=0; dout<=0; end",
      " else begin if(we) mem[addr] <= din; dout <= we ? din : mem[addr]; end",
      "end",
      "endmodule",
    ].join("\n"),
  );
  const table = [
    [1, 0, 0, 0, 0],
    [0, 1, 1, 11, 11],
    [0, 0, 0, 0, 0],
    [0, 0, 1, 0, 11],
  ];
  await edit({}, "review.json", () =>
    JSON.stringify({
      format: "chipsim-rtl-review",
      version: 1,
      top: "bank",
      sources: ["bank.sv"],
      inputs: { rst: 1, we: 1, addr: 1, din: 4 },
      clock: "clk",
      reset: { port: "rst", active: 1 },
      outputs: { dout: 4 },
      cases: [
        {
          name: "collision",
          steps: table.map(([rst, we, addr, din, dout]) => ({
            inputs: { rst, we, addr, din },
            expected: { dout },
          })),
        },
      ],
    }),
  );
  const baseline = await run();
  assert.equal((await call("review_result", { run: baseline })).ready, true);
  await edit({}, "bank.sv", (s) =>
    s.replace("we ? din : mem[addr]", "mem[addr]"),
  );
  const result = await call("review_result", { run: await run(), baseline });
  assert.equal(result.comparison.counts.regressed, 1);
  assert.equal(result.simulation.first.step, 1);
  assert.equal(result.assignments[0].path, "bank.sv");
});

// Record the earliest detection on a small, public set of deliberate
// defects. These counts characterize the controls, never a model's accuracy.
test("fixed examples, generated sequences and formal proofs on 12 compiling defects", async (t) => {
  const { root, call, run, edit } = await fixture(t);
  const count = { fixed: 0, generated: 0, formalOnly: 0 };
  const rows = [];
  async function campaign(path, mutations) {
    const original = await readFile(join(root, path), "utf8");
    const baseline = await run();
    const positive = await call("review_result", { run: baseline });
    assert.equal(
      positive.verdict,
      "pass",
      JSON.stringify(positive.diagnostics),
    );
    assert.equal(positive.ready, true);
    for (const [name, from, to] of mutations) {
      const mutant = original.replace(from, to);
      assert.notEqual(mutant, original);
      await edit({}, path, () => mutant);
      const id = await run();
      const r = await call("review_result", { run: id, baseline });
      assert.equal(r.compilation.verdict, "pass", name);
      assert.equal(
        r.formal.verdict,
        "fail",
        name + " " + JSON.stringify(r.formal),
      );
      assert.equal(r.ready, false);
      assert.ok(r.formal.firstFailure, name);
      const by = r.simulation.first?.case.split("/")[0] ?? "formalOnly";
      count[by]++;
      rows.push({ name, by, regressed: r.comparison.counts.regressed });
    }
    await edit({}, path, () => original);
  }
  await campaign("accumulator.sv", [
    ["drop load", "else if (load)", "else if (load && !data[3])"],
    ["accept stalled input", "valid && ready", "valid"],
    ["load loses priority", "else if (load)", "else if (load && !valid)"],
    ["ignore reset during load", "if (rst)", "if (rst && !load)"],
  ]);
  const ref = (name) => ({ ref: name }),
    bits = (width, bits) => ({ width, bits }),
    op = (op, ...args) => ({ op, args });
  const spec = {
    format: "chipsim-rtl-review",
    version: 1,
    top: "hold",
    sources: ["hold.sv"],
    clock: "clk",
    inputs: { rst_n: 1, flush: 1, stall: 1, en: 1, value: 4 },
    reset: { port: "rst_n", active: 0 },
    state: {
      held: {
        width: 4,
        initial: 0,
        next: op(
          "mux",
          ref("flush"),
          bits(4, 0),
          op(
            "mux",
            op("and", ref("en"), op("not", ref("stall"))),
            ref("value"),
            ref("held"),
          ),
        ),
      },
    },
    outputs: { q: ref("held") },
    generate: { boundaries: true, pairs: true, seed: 13, random: 10, steps: 8 },
    cases: [
      {
        name: "load",
        steps: [
          { rst_n: 0, flush: 0, stall: 0, en: 0, value: 0 },
          { rst_n: 1, flush: 0, stall: 0, en: 1, value: 1 },
        ],
      },
    ],
    synthesis: true,
    formal: { depth: 6 },
  };
  await edit({}, "review.json", () => JSON.stringify(spec));
  await writeFile(
    join(root, "hold.sv"),
    [
      "module hold(input clk,rst_n,flush,stall,en,input [3:0] value,output reg [3:0] q);",
      "always @(posedge clk) begin",
      "  if (!rst_n || flush) q <= 0;",
      "  else if (en && !stall) q <= value;",
      "end",
      "endmodule",
    ].join("\n"),
  );
  await campaign("hold.sv", [
    ["wrong reset polarity", "!rst_n", "rst_n"],
    ["ignored flush", "!rst_n || flush", "!rst_n"],
    ["stall beats flush", "!rst_n || flush", "!rst_n || (flush && !stall)"],
    ["drop data bit", "q <= value", "q <= value & 4'h7"],
  ]);
  const extended = (n) => op("concat", bits(1, 0), ref(n));
  await edit({}, "review.json", () =>
    JSON.stringify({
      format: spec.format,
      version: 1,
      top: "wide",
      sources: ["wide.sv"],
      inputs: { a: 6, b: 6 },
      outputs: { y: op("add", extended("a"), extended("b")) },
      formal: { depth: 1 },
      generate: { boundaries: true, pairs: true },
      cases: [{ name: "unit", steps: [{ a: 1, b: 1 }] }],
    }),
  );
  await writeFile(
    join(root, "wide.sv"),
    [
      "module wide(input [5:0] a,b,output [6:0] y);",
      "  assign y = {1'b0,a} + {1'b0,b};",
      "endmodule",
    ].join("\n"),
  );
  await campaign("wide.sv", [
    ["truncated carry", "{1'b0,a} + {1'b0,b}", "6'(a + b)"],
    ["subtract instead of add", " + ", " - "],
    ["sparse decoder", "y = ", "y = (a == 17 && b == 5) ? 0 : "],
    ["swapped corner", "y = ", "y = (a == 3 && b == 12) ? 1 : "],
  ]);
  t.diagnostic(JSON.stringify({ count, rows }));
  assert.ok(count.fixed > 0 && count.generated > 0 && count.formalOnly >= 2);
  assert.equal(rows.length, 12);
});
