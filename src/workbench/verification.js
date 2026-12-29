import { classify } from "./diagnostics.js";
import { join } from "node:path";
import { planDesign } from "../design/project.js";
import { evaluateChecks, jobStatus } from "../design/jobs.js";
import { verifyEvidence } from "../design/evidence.js";
import { identity, json } from "../design/store.js";
import { problem, readText } from "./files.js";
import { openTitanPlan } from "./opentitan.js";

function requirePlan(ok, message) {
  if (!ok) throw problem("INVALID_CAMPAIGN", message);
}
function fields(obj, required, optional = []) {
  requirePlan(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      required.every((k) => Object.hasOwn(obj, k)) &&
      Object.keys(obj).every((k) => [...required, ...optional].includes(k)),
    "Expected fields: " + required.join(", "),
  );
}
function label(value) {
  requirePlan(
    typeof value === "string" && value.trim() && value.length <= 256,
    "Expected a nonempty label up to 256 characters",
  );
  return value;
}
function unique(items, description) {
  requirePlan(new Set(items).size === items.length, "Duplicate " + description);
}
const checkNames = { hdl: "simulation", sby: "formal", eqy: "equivalence" };

// Capture a matrix without launching jobs or granting permission to execute it.
// Hash the actual simulation parameters and inputs, never caller-supplied results.
export async function planCampaign(root, store, { path, batch }, signal) {
  const file = await readText(root, path);
  const spec = JSON.parse(file.text);
  fields(spec, ["version", "testplan", "dut", "rules", "cells"], ["proofs"]);
  fields(spec.testplan, ["path"], ["imports"]);
  const proofs = spec.proofs ?? [];
  requirePlan(
    spec.version === 1 &&
      Array.isArray(spec.cells) &&
      spec.cells.length &&
      Array.isArray(proofs) &&
      spec.cells.length + proofs.length <= 32 &&
      Array.isArray(spec.rules) &&
      spec.rules.length <= 128,
    "Expected campaign v1 with 1–32 tasks and up to 128 rules",
  );
  const source = await openTitanPlan(root, spec.testplan, signal);
  const { testpoints, covergroups } = source;
  const tests = new Set(
    testpoints.filter((p) => !p.unmapped).flatMap((p) => p.tests),
  );
  const rules = spec.rules;
  for (const rule of rules) {
    fields(
      rule,
      ["point", "owner", "risk", "stimulus", "checker", "signal"],
      ["waiver"],
    );
    Object.values(rule).forEach(label);
    requirePlan(
      testpoints.some((p) => p.name === rule.point) &&
        /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)+$/.test(rule.signal),
      "Unknown testpoint or invalid witness signal",
    );
  }
  unique(
    rules.map((r) => r.point),
    "rule",
  );
  unique(
    rules.map((r) => r.signal),
    "witness signal",
  );
  for (const cell of spec.cells) {
    fields(cell, ["target", "test"]);
    requirePlan(tests.has(label(cell.test)), "Test is absent from DVSim plan");
  }
  const entries = [...spec.cells, ...proofs.map((target) => ({ target }))];
  unique(
    entries.map((e) => label(e.target)),
    "target",
  );
  const dut = await readText(root, label(spec.dut));
  const cells = [],
    contexts = new Map();
  for (const { target, test } of entries) {
    signal?.throwIfAborted();
    const { plan, snapshot } = await planDesign(root, target, {
      verifyCapabilities: true,
    });
    const [task] = plan.tasks;
    const adapter = task?.definition.adapter;
    requirePlan(
      plan.tasks.length === 1 &&
        (test ? adapter === "hdl" : ["sby", "eqy"].includes(adapter)),
      "Expected one managed HDL task or one standalone SBY/EQY proof per target",
    );
    const check = task.task + ":" + checkNames[adapter];
    requirePlan(
      plan.policy.requiredChecks?.includes(check) &&
        plan.policy.requiredChecks.includes(task.task + ":outputs") &&
        task.inputs.some((i) => i.path === dut.path && i.sha256 === dut.sha256),
      "Each target must check its result and outputs and capture the same DUT",
    );
    const cell = {
      target,
      task: task.task,
      adapter,
      check,
      plan: plan.id,
      snapshot: snapshot.id,
    };
    if (test) {
      const project = task.definition.options.project;
      const input = task.inputs.find((i) => i.path === project);
      requirePlan(
        input &&
          task.definition.outputs?.some(
            (o) => o.path === "out/waveform.json" && o.kind === "waveform",
          ),
        "Expected captured HDL project and waveform output",
      );
      const {
        parameters = {},
        name,
        ...sim
      } = await json(store.blobPath(input.sha256));
      const { SEED: seed, ...configuration } = parameters;
      requirePlan(
        [seed, ...Object.values(configuration)].every(
          (n) => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647,
        ) &&
          typeof sim.top === "string" &&
          !rules.some((r) => r.signal === sim.top + ".complete"),
        "Expected a top, distinct complete flag and unsigned parameters including SEED <= 2147483647",
      );
      const context = identity({
        sim,
        tools: task.tools,
        profile: task.profile,
        backend: task.backend,
        runtime: task.runtime,
        dependencies: task.dependencies,
        options: { ...task.definition.options, project: null },
        inputs: task.inputs.filter((i) => i.path !== project),
      });
      requirePlan(
        !contexts.has(test) || contexts.get(test) === context,
        "Incompatible design, testbench or tool context for " + test,
      );
      contexts.set(test, context);
      Object.assign(cell, { test, seed, configuration, context, top: sim.top });
    }
    cells.push(cell);
  }
  const simulations = cells.filter((c) => c.test);
  unique(
    simulations.map((c) => identity([c.test, c.configuration, c.seed])),
    "test/configuration/seed",
  );
  for (const test of contexts.keys()) {
    const group = simulations.filter((c) => c.test === test);
    requirePlan(
      group.length ===
        new Set(group.map((c) => identity(c.configuration))).size *
          new Set(group.map((c) => c.seed)).size,
      "Incomplete configuration × seed matrix for " + test,
    );
  }
  const record = await store.put("verification-campaign", {
    batch,
    path,
    sha256: file.sha256,
    dut: { path: dut.path, sha256: dut.sha256 },
    sources: source.sources,
    testplan: source.digest,
    testpoints,
    covergroups,
    rules,
    cells,
  });
  return {
    campaign: record.id,
    testplan: source.digest,
    dut: record.dut,
    rules,
    cells: cells.map((c) => ({ ...c, start: request(record, c) })),
    unassigned: testpoints
      .filter((p) => !rules.some((r) => r.point === p.name))
      .map((p) => p.name),
    unmeasured: covergroups.map((g) => g.name),
  };
}

function request(record, cell) {
  return {
    target: cell.target,
    expectedPlan: cell.plan,
    reuse: false,
    requestId: "verification-" + identity([record.id, cell.target]),
  };
}

// Only a known zero followed by a known one can witness a sticky one-bit flag.
export function witness(wave, signal) {
  const found = wave.signals.filter((s) => s.id === signal);
  if (found.length !== 1 || found[0].width !== 1) return null;
  let time = null,
    previous;
  for (const event of wave.events) {
    if (!Object.hasOwn(event.changes, signal)) continue;
    const value = event.changes[signal];
    if (
      !["0", "1"].includes(value) ||
      (!previous && value !== "0") ||
      (previous === "1" && value === "0")
    )
      return null;
    if (value === "1" && previous === "0") time = event.time;
    previous = value;
  }
  return previous === "1" ? time : null;
}

export function verifyStimulus(wave, cell) {
  for (const [key, n] of Object.entries({
    SEED: cell.seed,
    ...cell.configuration,
  })) {
    const name = cell.top + "." + key;
    const signals = wave.signals.filter((s) => s.id === name);
    const bits = wave.events[0]?.changes[name];
    if (
      signals.length !== 1 ||
      signals[0].type !== "parameter" ||
      !/^[01]+$/.test(bits) ||
      BigInt("0b" + bits) !== BigInt(n)
    )
      return false;
  }
  return witness(wave, cell.top + ".complete") !== null;
}

async function observe(root, store, record, cell) {
  const { target, plan: expectedPlan, task } = cell;
  const captured = await store.get(expectedPlan, "execution-plan");
  const current = await planDesign(root, target, {
    capture: false,
    probe: false,
  });
  const snapshot = await store.get(cell.snapshot, "input-snapshot");
  requirePlan(
    identity(current.snapshot.config) === identity(snapshot.config) &&
      identity(current.snapshot.lock) === identity(snapshot.lock) &&
      identity(current.plan.tasks) === identity(captured.tasks),
    "Stale inputs or tools for " + target,
  );
  const { requestId } = request(record, cell);
  const binding = await json(
    join(store.root, "requests", identity(requestId) + ".json"),
  ).catch((e) => {
    if (e.code !== "ENOENT") throw e;
    return null;
  });
  const result = {
    target,
    requestId,
    test: cell.test,
    seed: cell.seed,
    configuration: cell.configuration,
    plan: expectedPlan,
    snapshot: cell.snapshot,
    witnesses: [],
    state: "missing",
  };
  if (!binding) return result;
  const job = await jobStatus(store, binding.id);
  requirePlan(
    job.target === target &&
      job.plan === expectedPlan &&
      job.reviewedPlan === expectedPlan &&
      job.reuse === false,
    "Mismatched campaign job",
  );
  Object.assign(result, {
    job: job.id,
    state: job.state,
    generation: job.generation,
    ...(job.state === "failed"
      ? { failure: classify(job.state, job.diagnostics?.[0]) }
      : {}),
  });
  if (!job.run) return result;
  const run = await verifyEvidence(store, job.run);
  requirePlan(
    run.format === "chipsim-run" &&
      run.job === job.id &&
      run.plan === expectedPlan &&
      run.snapshot === cell.snapshot &&
      run.target === target &&
      run.provenance === "captured" &&
      run.generation === job.generation,
    "Mismatched campaign evidence",
  );
  const attempts = await Promise.all(
    run.attempts.map((id) => store.get(id, "attempt")),
  );
  const verdict = await evaluateChecks(store, captured, attempts);
  const check = verdict.checks.find(
    (c) => c.subject.task + ":" + c.name === cell.check,
  );
  Object.assign(result, {
    run: job.run,
    required: verdict.required,
    state: "failed",
  });
  if (!cell.test && check)
    result.proof = {
      scope: check.scope,
      assumptions: check.assumptions,
      context: check.context,
      verdict: check.verdict,
    };
  if (
    !verdict.ready ||
    !job.ready ||
    job.state !== "completed" ||
    run.state !== "completed" ||
    !check?.evidence.length ||
    check.verdict !== "pass" ||
    verdict.requirementResults.some((r) => r.verdict !== "pass") ||
    !["covered", "not-declared"].includes(verdict.requirementCoverage.status)
  )
    return result;
  if (!cell.test) {
    // A successful bounded check, cover task or missing inventory cannot establish a proof.
    if (
      cell.adapter === "sby" &&
      !(
        check.context?.tasks?.length &&
        check.context.tasks.every(
          (t) =>
            t.mode === "prove" &&
            t.verdict === "PASS" &&
            t.properties?.some((p) => p.kind === "assert"),
        )
      )
    )
      return { ...result, state: "inconclusive" };
    return { ...result, state: "passed" };
  }
  const artifacts = await Promise.all(
    run.artifacts.map((id) => store.get(id, "artifact")),
  );
  const matches = artifacts.filter(
    (a) =>
      a.producer.job === job.id &&
      a.producer.task === task &&
      a.snapshot === cell.snapshot &&
      a.path === "out/waveform.json" &&
      a.kind === "waveform" &&
      a.completeness === "complete",
  );
  requirePlan(matches.length === 1, "Missing or ambiguous waveform");
  const wave = await json(store.blobPath(matches[0].payload.sha256));
  requirePlan(
    wave.format === "chipsim-waveform" && wave.version === 1,
    "Unsupported waveform",
  );
  result.waveform = matches[0].id;
  if (!verifyStimulus(wave, cell))
    return {
      ...result,
      state: "inconclusive",
      reason: "Missing completion or parameter mismatch",
    };
  for (const rule of record.rules) {
    if (
      !record.testpoints.some(
        (p) => p.name === rule.point && p.tests.includes(cell.test),
      )
    )
      continue;
    const time = witness(wave, rule.signal);
    if (time !== null)
      result.witnesses.push({
        point: rule.point,
        signal: rule.signal,
        time,
        timescale: wave.timescale,
      });
  }
  return { ...result, state: "passed" };
}

export function summarize(record, cells) {
  const obligations = record.testpoints.map((p) => {
    const rule = record.rules.find((r) => r.point === p.name);
    const gaps = [];
    for (const test of p.tests) {
      const group = cells.filter((c) => c.test === test);
      if (!group.length) gaps.push({ test, reason: "no target" });
      for (const key of new Set(group.map((c) => identity(c.configuration)))) {
        const subset = group.filter((c) => identity(c.configuration) === key);
        if (
          !subset.some(
            (c) =>
              c.state === "passed" &&
              c.witnesses.some((w) => w.point === p.name),
          )
        )
          gaps.push({
            test,
            configuration: subset[0].configuration,
            reason: "no passing witness",
          });
        for (const cell of subset.filter((c) => c.state !== "passed"))
          gaps.push({ target: cell.target, reason: cell.state });
      }
    }
    return {
      point: p.name,
      tests: p.tests,
      assertion: rule?.signal ?? null,
      targets: cells
        .filter((c) => p.tests.includes(c.test))
        .map((c) => c.target),
      stage: p.stage,
      owner: rule?.owner,
      waiver: rule?.waiver,
      gaps,
      state: rule?.waiver
        ? "waived"
        : !rule || p.unmapped
          ? "unmapped"
          : gaps.length
            ? "open"
            : "witnessed",
    };
  });
  const unmeasured = record.covergroups.map((c) => c.name);
  const open = obligations.find((p) => p.state !== "witnessed");
  const unresolvedProofs = cells
    .filter((c) => !c.test && c.state !== "passed")
    .map((c) => ({ target: c.target, state: c.state, scope: c.proof?.scope }));
  return {
    nextGap: open
      ? {
          point: open.point,
          ...(open.gaps.find((g) => g.target) ??
            open.gaps[0] ?? { reason: open.state }),
        }
      : (unresolvedProofs[0] ??
        (unmeasured.length ? { covergroup: unmeasured[0] } : null)),
    unresolvedProofs,
    campaign: record.id,
    cells,
    obligations,
    unmeasured,
    satisfied:
      cells.length > 0 &&
      cells.every((c) => c.state === "passed") &&
      obligations.length > 0 &&
      obligations.every((p) => p.state === "witnessed") &&
      !unmeasured.length,
    scope:
      "Reviewed testbench flags per configuration, all scheduled seeds and required proof targets. No UCIS, full-chip or tapeout signoff.",
  };
}

export async function campaignStatus(root, store, id, signal) {
  const record = await store.get(id, "verification-campaign");
  for (const file of [record, ...record.sources]) {
    requirePlan(
      (await readText(root, file.path)).sha256 === file.sha256,
      "Stale verification plan: " + file.path,
    );
  }
  const cells = [];
  for (const cell of record.cells) {
    signal?.throwIfAborted();
    cells.push(await observe(root, store, record, cell));
  }
  unique(cells.map((c) => c.job).filter(Boolean), "job");
  return summarize(record, cells);
}
