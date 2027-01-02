import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { verifyEvidence } from "../design/evidence.js";
import { planDesign } from "../design/project.js";
import { Store, json, identity } from "../design/store.js";
import {
  candidateRoot,
  problem,
  revision,
  readText,
} from "../workbench/files.js";
import { requireThat } from "./spec.js";
import {
  alternatives,
  caseRows,
  compareReports,
  compareSamples,
} from "./comparison.js";
import { reportFile } from "./adapter.js";

// Resolve only a report emitted by the adapter on the chosen managed run.
// Neither a path supplied by the caller nor a similarly named project file is evidence.
export async function evidence(root, runId, taskName) {
  const store = new Store(root);
  const run = await store.get(runId, "run");
  await verifyEvidence(store, runId);
  const plan = await store.get(run.plan, "execution-plan");
  const snapshot = await store.get(run.snapshot, "input-snapshot");
  const tasks = plan.tasks.filter(
    (t) =>
      t.definition.adapter === "rtl-review" &&
      (taskName === undefined || taskName === t.task),
  );
  requireThat(
    tasks.length === 1 &&
      plan.snapshot === snapshot.id &&
      plan.target === run.target,
    "select a run and a single rtl-review task",
  );
  const [task] = tasks;
  const attempts = await Promise.all(
    run.attempts.map((id) => store.get(id, "attempt")),
  );
  const attempt = attempts.find((a) => a.task === task.task);
  requireThat(
    attempt?.execution?.reportSha256 && attempt.job === run.job,
    "no recorded RTL review for this task",
  );
  const producer = attempt.reusedFrom
    ? await store.get(attempt.reusedFrom, "attempt")
    : attempt;
  if (attempt.reusedFrom) await verifyEvidence(store, producer.id);
  const artifacts = await Promise.all(
    attempt.artifacts.map((id) => store.get(id, "artifact")),
  );
  const captured = artifacts.find((a) => a.path === reportFile);
  requireThat(
    captured?.payload.sha256 === attempt.execution.reportSha256 &&
      captured.producer.task === task.task &&
      captured.producer.attempt === producer.attempt &&
      captured.producer.job === producer.job &&
      captured.snapshot === attempt.snapshot &&
      run.artifacts.includes(captured.id),
    "report identity or producer mismatch",
  );
  const report = await json(store.blobPath(captured.payload.sha256));
  const inputs = new Map(
    task.inputs.map((input) => [input.path, input.sha256]),
  );
  requireThat(
    report.format === "chipsim-rtl-report" &&
      report.version === 1 &&
      report.task === task.task &&
      report.spec === inputs.get(task.definition.options.spec) &&
      Object.entries(report.sources).every(
        ([path, digest]) => inputs.get(path) === digest,
      ),
    "invalid report or mismatched input",
  );
  return { root, run, task, attempt, artifacts, report, store, snapshot, plan };
}

async function currentInputs(record, version, store) {
  const index = new Map(version.inputs.map((e) => [e.path, e]));
  if (
    !record.snapshot.inputs.every(
      (input) =>
        input.binding || index.get(input.path)?.sha256 === input.sha256,
    )
  )
    return false;
  for (const [path, value] of [
    ["chipsim.design.json", record.snapshot.config],
    ["chipsim.lock.json", record.snapshot.lock],
  ]) {
    const file = index.get(path);
    if (!file || file.bytes > 1048576) return false;
    const text = store
      ? await readFile(store.blobPath(file.sha256), "utf8")
      : (await readText(record.root, path)).text;
    if (identity(JSON.parse(text)) !== identity(value)) return false;
  }
  return true;
}

function page(items, offset = 0, limit = 10) {
  let bytes = 0;
  const rows = [];
  for (const row of items.slice(offset, offset + limit)) {
    bytes += Buffer.byteLength(JSON.stringify(row)) + 1;
    if (bytes > 400 * 1024) break;
    rows.push(row);
  }
  requireThat(rows.length || offset >= items.length, "row exceeds page limit");
  return {
    items: rows,
    total: items.length,
    nextOffset:
      offset + rows.length < items.length ? offset + rows.length : null,
  };
}

const diagnosticKeys = ["added", "persistent", "absent"];
function preview(rows) {
  // Preserve at least the first error when compiler warnings come first.
  const sample = rows.slice(0, 12);
  if (sample.every((e) => e.category === "warning")) {
    const error = rows.find((e) => e.category !== "warning");
    if (error) sample[sample.length - 1] = error;
  }
  return sample;
}

// Recompute the entire target without launching anything. A changed tool,
// transitive header, dependency or upstream task invalidates promotion even
// when the originally listed source files themselves are unchanged.
async function targetCurrent(record) {
  const { plan } = await planDesign(record.root, record.run.target, {
    capture: false,
    probe: false,
  });
  const key = (p) =>
    identity({
      policy: p.policy,
      tasks: p.tasks.map(({ task, fingerprint, needs }) => ({
        task,
        fingerprint,
        needs,
      })),
    });
  return key(record.plan) === key(plan);
}

export async function sampleRows(record) {
  const entry = record.artifacts.find((a) => a.path === "out/samples.jsonl");
  requireThat(
    entry && entry.payload.bytes <= 32 * 1048576,
    "no readable sample trace in this run",
  );
  const data = await readFile(
    record.store.blobPath(entry.payload.sha256),
    "utf8",
  );
  const rows = data
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
  requireThat(
    rows.length === record.report.simulation?.samples,
    "truncated sample trace",
  );
  return rows;
}

// A source span in the flattened cone may name an instantiation and
// its definition. Return the captured candidate lines for changed files
// only, with the same positions in the baseline for immediate inspection.
async function changedDrivers(prior, record, paths, firstPin) {
  const drivers = record.report.cone?.drivers ?? [];
  const seen = new Set(),
    files = new Map(),
    hits = [];
  const edited = [];
  const readPair = async (path) => {
    if (!files.has(path)) {
      const pair = [];
      for (const item of [prior, record]) {
        const sha = item.report.sources[path];
        const source = await readFile(item.store.blobPath(sha), "utf8");
        pair.push(source.split(/\r?\n/));
      }
      files.set(path, pair);
    }
    return files.get(path);
  };
  const oldText = new Map();
  for (const observation of [firstPin?.earlierWatch, firstPin]) {
    if (!observation || edited.length >= 8) continue;
    for (const { path, line, signal } of record.report.observedAssignments ??
      []) {
      if (signal !== observation.signal || !paths.includes(path)) continue;
      const [old, current] = await readPair(path);
      if (!oldText.has(path))
        oldText.set(path, new Set(old.map((s) => s.trim())));
      const text = current[line - 1];
      // Inserting lines above an unchanged statement is not an edit to it.
      if (text === undefined || oldText.get(path).has(text.trim())) continue;
      edited.push({
        signal,
        path,
        line,
        step: observation.step,
        phase: observation.phase,
        previousAtLine: old[line - 1]?.slice(0, 240) ?? null,
        currentAtLine: text.slice(0, 240),
      });
      if (edited.length >= 8) break;
    }
  }
  for (const driver of drivers) {
    for (const { path, line } of driver.locations) {
      if (hits.length === 12) break;
      const key = path + ":" + line;
      if (!paths.includes(path) || seen.has(key) || line < 1) continue;
      seen.add(key);
      const [old, current] = await readPair(path);
      if (current[line - 1] === undefined) continue;
      hits.push({
        path,
        line,
        cell: driver.cell,
        signal: driver.signal,
        edgesBack: driver.edgesBack,
        previousAtLine: old[line - 1]?.slice(0, 240) ?? null,
        currentAtLine: current[line - 1].slice(0, 240),
      });
    }
  }
  return { driversInChangedFiles: hits, editedAssignments: edited };
}

export async function result(root, active, args) {
  const { run, baseline, task, offset, limit, view = "summary", status } = args;
  const record = await evidence(active, run, task);
  const { report: r, attempt } = record;
  let changes, samples;
  if (baseline) {
    const parent = args.candidate
      ? (await json(join(dirname(active), "candidate.json"))).parent
      : null;
    const prior = await evidence(
      await candidateRoot(root, parent),
      baseline,
      r.task,
    );
    changes = compareReports(prior.report, r);
    if (view === "summary") {
      const summary = changes.summary;
      if (prior.report.simulation?.samples && r.simulation?.samples) {
        samples = await sampleRows(record);
        summary.trace = compareSamples(await sampleRows(prior), samples);
      }
      Object.assign(
        summary,
        await changedDrivers(
          prior,
          record,
          summary.changed,
          summary.trace?.firstPin,
        ),
      );
    }
  }
  const info = {
    run,
    task: r.task,
    verdict: r.verdict,
    view,
    ready: record.run.readiness.ready,
    reused: !!attempt.reusedFrom,
    inputsCurrent: await currentInputs(record, await revision(active)).catch(
      () => false,
    ),
    report: record.artifacts.find((a) => a.path === reportFile).id,
  };
  if (status !== undefined)
    requireThat(
      view === "cases" && changes,
      "status requires a case comparison",
    );
  if (view === "samples")
    return { ...info, ...page(await sampleRows(record), offset, limit) };
  if (view === "diagnostics") {
    const diagnostics = changes?.summary.diagnostics;
    const rows = diagnostics
      ? diagnosticKeys.flatMap((change) =>
          diagnostics[change].map((d) => ({ ...d, change })),
        )
      : r.diagnostics;
    return {
      ...info,
      ...(baseline ? { baseline } : {}),
      truncated: diagnostics?.truncated ?? !!r.truncatedStages.length,
      ...page(rows, offset, limit),
    };
  }
  if (view === "cases") {
    const cases = changes?.cases ?? caseRows(r);
    return {
      ...info,
      ...page(
        status ? cases.filter((c) => c.status === status) : cases,
        offset,
        limit,
      ),
    };
  }
  const { cases, ...simulation } = r.simulation;
  const { frames, ...formal } = r.formal ?? {};
  if (view === "formal")
    return { ...info, ...page(frames ?? [], offset, limit) };
  if (changes) {
    const diagnostics = changes.summary.diagnostics;
    diagnostics.counts = {};
    for (const k of diagnosticKeys) {
      diagnostics.counts[k] = diagnostics[k].length;
      diagnostics[k] = preview(diagnostics[k]);
    }
  }
  let variants = [];
  if (
    simulation.first &&
    info.inputsCurrent &&
    r.probeSha256 &&
    r.probes.length < 32 &&
    r.controls?.length
  ) {
    samples ??= await sampleRows(record);
    variants = alternatives(
      samples,
      simulation.first,
      r.controls,
      changes?.summary.trace?.firstPin,
    );
  }
  const suggestions = r.suggestions.map((s) => {
    const kind =
      s.stage === "simulation" && simulation.first
        ? "mismatch"
        : s.stage === "formal" &&
            r.formal?.verdict === "fail" &&
            frames?.some((f) => f.failed)
          ? "formal"
          : null;
    if (!kind || !r.probeSha256 || !info.inputsCurrent || r.probes.length >= 32)
      return s;
    const experiment = {
      tool: "review_probe",
      arguments: {
        ...(args.candidate ? { candidate: args.candidate } : {}),
        spec: record.task.definition.options.spec,
        expectedHash: r.probeSha256,
        name: kind + "-" + run.slice(0, 12),
        source: { run, task: r.task, kind },
      },
    };
    if (kind !== "mismatch" || !variants.length) return { ...s, experiment };
    const { source, ...base } = experiment.arguments;
    return {
      ...s,
      experiment,
      alternatives: variants.map(({ change, steps }) => ({
        change,
        tool: "review_probe",
        arguments: {
          ...base,
          name: "toggle-" + change.signal + "-" + run.slice(0, 12),
          steps,
        },
      })),
    };
  });
  return {
    ...info,
    configuration: r.configuration,
    toolchain: identity({
      runtime: record.task.runtime,
      tools: record.task.tools,
    }),
    spec: r.spec,
    top: r.top,
    ...(changes ? { baseline, comparison: changes.summary } : {}),
    compilation: r.compilation,
    simulation,
    synthesis: r.synthesis,
    formal: r.formal
      ? {
          ...formal,
          frameCount: frames?.length ?? 0,
          firstFailure: frames?.find((f) => f.failed) ?? null,
        }
      : undefined,
    physical: r.physical,
    placement: r.placement,
    assignments: r.assignments,
    cone: r.cone,
    diagnostics: preview(r.diagnostics),
    diagnosticCount: r.diagnostics.length,
    truncatedStages: r.truncatedStages,
    stages: r.stages,
    error: r.error,
    suggestions,
    evidence: Object.fromEntries(
      record.artifacts
        .filter((a) => a.path.startsWith("out/"))
        .map((a) => [a.path, a.id]),
    ),
  };
}

// Promotion uses the exact immutable revisions already captured by
// candidate_apply. Neither live candidate files nor agent assertions decide it.
export async function guardApply({
  root,
  target,
  store,
  args,
  base,
  next,
  changes,
}) {
  const manifest = base.inputs.find((i) => i.path === "chipsim.design.json");
  const config =
    manifest && manifest.bytes <= 1048576
      ? await json(store.blobPath(manifest.sha256)).catch((error) => {
          if (error instanceof SyntaxError) return null;
          throw error;
        })
      : null;
  const gate = config?.reviewGate;
  const pair = args.review;
  if (gate === undefined && !pair) return;
  if (!pair)
    throw problem(
      "REVIEW_REQUIRED",
      "Provide verified parent and candidate run IDs in review",
    );
  try {
    const before = await evidence(
      target,
      pair.baseline,
      gate?.task ?? pair.task,
    );
    const after = await evidence(
      await candidateRoot(root, args.candidate),
      pair.run,
      before.task.task,
    );
    requireThat(
      (!gate ||
        (gate.task === before.task.task &&
          gate.target === before.run.target)) &&
        (!pair.task || pair.task === before.task.task) &&
        before.run.target === after.run.target,
      "wrong target or task",
    );
    requireThat(
      !before.attempt.reusedFrom &&
        !after.attempt.reusedFrom &&
        before.attempt.snapshot === before.run.snapshot &&
        after.attempt.snapshot === after.run.snapshot,
      "run both reviews with reuse disabled",
    );
    requireThat(
      (await currentInputs(before, base, store)) &&
        (await currentInputs(after, next, store)),
      "reviewed inputs are stale",
    );
    const allowed = new Set(Object.keys(before.report.sources));
    if (before.report.probeFile) allowed.add(before.report.probeFile);
    for (const { path, before: old, after: updated } of changes)
      requireThat(
        allowed.has(path) && old && updated && old.mode === updated.mode,
        "outside reviewed scope or changed mode: " + path,
      );
    const { summary } = compareReports(before.report, after.report);
    requireThat(
      (await targetCurrent(before)) && (await targetCurrent(after)),
      "reviewed target, dependencies or toolchain are stale",
    );
    requireThat(
      ["completed", "failed"].includes(before.run.state) &&
        ["pass", "fail"].includes(before.report.verdict) &&
        !before.report.error,
      "baseline is incomplete or inconclusive",
    );
    requireThat(
      after.run.state === "completed" &&
        after.run.readiness.ready &&
        after.attempt.complete &&
        after.report.verdict === "pass" &&
        summary.counts.regressed === 0,
      "candidate is not ready or regresses a check",
    );
    // A green review alone cannot override the other required target checks.
    const checks = await Promise.all(
      after.attempt.checks.map((id) => after.store.get(id, "check")),
    );
    requireThat(
      checks.some(
        (c) =>
          c.name === "rtl-review" &&
          c.verdict === "pass" &&
          c.subject.snapshot === after.run.snapshot,
      ),
      "missing passing review check",
    );
    return {
      baseline: pair.baseline,
      run: pair.run,
      task: after.task.task,
      counts: summary.counts,
    };
  } catch (error) {
    throw problem("REVIEW_REJECTED", error.message);
  }
}
