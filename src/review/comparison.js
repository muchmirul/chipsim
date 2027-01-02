import { compareDiagnostics } from "./simulation.js";
import { impact } from "./repository.js";
import { requireThat } from "./spec.js";

// Propose a controlled intervention. Keep the entire history through the
// mismatch, changing one bit. A subsequent run supplies the observations.
export function alternatives(rows, failure, controls, firstPin) {
  const start = failure.sample - failure.step;
  const prior = firstPin?.case === failure.case && firstPin.earlierWatch;
  const trigger =
    prior && prior.step <= failure.step
      ? prior.step
      : Math.max(
          -1,
          ...Object.values(failure.events).filter((t) => t < failure.step),
        );
  const step = trigger >= 0 ? trigger : failure.step;
  const prefix = rows.slice(start, failure.sample + 1).map((row) => row.inputs);
  if (!controls.length || Buffer.byteLength(JSON.stringify(prefix)) > 8192)
    return [];
  const known = new Set();
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].step !== 0 || rows[i + failure.step]?.step !== failure.step)
      continue;
    if (rows[i].case !== rows[i + failure.step].case) continue;
    known.add(
      JSON.stringify(rows.slice(i, i + prefix.length).map((r) => r.inputs)),
    );
  }
  const out = [];
  for (const signal of controls) {
    const before = prefix[step][signal];
    if (!["0x0", "0x1"].includes(before)) continue;
    const after = before === "0x0" ? "0x1" : "0x0";
    const steps = prefix.slice();
    steps[step] = { ...prefix[step], [signal]: after };
    if (known.has(JSON.stringify(steps))) continue;
    out.push({
      change: {
        step,
        signal,
        before,
        after,
        events: rows[start + step].events ?? [],
      },
      steps,
    });
    if (out.length === 2) break;
  }
  return out;
}

// Compare only signals recorded by both runs, in stimulus order. An
// internal difference is evidence to inspect, not a correctness judgment.
export function compareSamples(previous, current) {
  requireThat(current.length >= previous.length, "shorter candidate trace");
  let firstWatch = null,
    firstPin = null,
    changedSamples = 0,
    inCase = null;
  for (const [sample, a] of previous.entries()) {
    const b = current[sample];
    requireThat(
      a.case === b.case &&
        a.step === b.step &&
        ["inputs", "expected"].every(
          (k) =>
            Object.keys(a[k]).length === Object.keys(b[k]).length &&
            Object.keys(a[k]).every((n) => a[k][n] === b[k][n]),
        ),
      "mismatched sample context",
    );
    if (a.step === 0) inCase = null;
    const difference = (phase, field) => {
      for (const [signal, before] of Object.entries(a[field] ?? {})) {
        const after = b[field]?.[signal];
        if (after !== undefined && before !== after)
          return {
            sample,
            case: a.case,
            step: a.step,
            phase,
            signal,
            before,
            after,
          };
      }
      return null;
    };
    // Every clocked case starts in reset. Its pre-edge watch can still
    // contain the preceding case's final state, before reset has acted.
    if (!firstPin && a.step > 0) {
      inCase ??= difference("pre-edge", "preWatch");
      firstWatch ??= inCase;
    }
    const pin = difference("sample", "actual");
    if (pin) {
      changedSamples++;
      firstPin ??= {
        ...pin,
        expected: b.expected[pin.signal],
        inputs: b.inputs,
        earlierWatch: inCase,
      };
    }
    if (!firstWatch || !firstPin) {
      inCase ??= difference("sample", "watch");
      firstWatch ??= inCase;
    }
  }
  return {
    compared: previous.length,
    changedSamples,
    firstPin,
    firstWatch,
    scope:
      "Matched samples in test order. Only common watches are compared. An earlier difference in the same case can help explain a changed output.",
  };
}

// A case is comparable only if all its inputs AND expectations match.
// An absent simulation cannot count as a successful repair.
function rows(report) {
  const cases = new Map(report.simulation?.cases?.map((c) => [c.key, c]));
  return report.suite.map(
    (c) => cases.get(c.key) ?? { ...c, verdict: "unobserved" },
  );
}

export function compareReports(previous, current) {
  requireThat(
    previous.configuration === current.configuration &&
      previous.task === current.task,
    "different task, oracle, constraints, toolchain or runtime",
  );
  const left = rows(previous),
    right = rows(current);
  requireThat(
    previous.probes.every((value, i) => current.probes[i] === value) &&
      left.every(
        (v, i) => v.key === right[i]?.key && v.sha256 === right[i]?.sha256,
      ),
    "the original tests and probes must be retained in order",
  );
  const counts = {
    preserved: 0,
    fixed: 0,
    regressed: 0,
    stillFailing: 0,
    unobserved: 0,
    added: 0,
  };
  const cases = right.map((row, i) => {
    const before = left[i]?.verdict ?? null,
      after = row.verdict;
    const status =
      before === null
        ? "added"
        : before === "unobserved" || after === "unobserved"
          ? "unobserved"
          : before === "pass"
            ? after === "pass"
              ? "preserved"
              : "regressed"
            : after === "pass"
              ? "fixed"
              : "stillFailing";
    counts[status]++;
    return {
      ...row,
      before,
      status,
      ...(left[i]?.failure ? { previousFailure: left[i].failure } : {}),
    };
  });
  const changed = Object.keys(current.sources).filter(
    (p) => previous.sources[p] !== current.sources[p],
  );
  const before = impact({ inventory: previous.dependencies ?? [] }, changed);
  const after = impact({ inventory: current.dependencies ?? [] }, changed);
  const affected = [...new Set([...before.files, ...after.files])].sort();
  const stages = {};
  for (const k of [
    "compilation",
    "simulation",
    "synthesis",
    "formal",
    "physical",
    "placement",
  ]) {
    if (!previous[k] && !current[k]) continue;
    stages[k] = {
      before: previous[k]?.verdict ?? "unobserved",
      after: current[k]?.verdict ?? "unobserved",
    };
  }
  const deltas = {};
  if (current.synthesis?.generic && previous.synthesis?.generic)
    deltas.genericCells =
      current.synthesis.generic.cells - previous.synthesis.generic.cells;
  if (current.physical?.metrics && previous.physical?.metrics) {
    for (const [metric, value] of Object.entries(current.physical.metrics))
      deltas[metric] = value - previous.physical.metrics[metric];
  }
  const placementDeltas = {};
  if (current.placement?.metrics && previous.placement?.metrics) {
    for (const [metric, value] of Object.entries(current.placement.metrics))
      placementDeltas[metric] = value - previous.placement.metrics[metric];
  }
  const diagnostics = {
    ...compareDiagnostics(previous.diagnostics, current.diagnostics),
    truncated: !!(
      previous.truncatedStages?.length || current.truncatedStages?.length
    ),
  };
  const differences = cases.filter(
    (r) => r.status === "regressed" || r.status === "fixed",
  );
  return {
    cases,
    summary: {
      before: previous.verdict,
      after: current.verdict,
      counts,
      stages,
      diagnostics,
      examples: differences.slice(0, 5),
      changed,
      affected,
      metricDeltas: deltas,
      placementDeltas,
      scope:
        "Only identical tests with completed observations count as fixes or regressions. Diagnostic identity is based on the recorded text and location. A missing diagnostic does not establish a fix.",
    },
  };
}

export { rows as caseRows };
