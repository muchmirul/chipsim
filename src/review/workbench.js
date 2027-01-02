import { problem, writeText } from "../workbench/files.js";
import { compileCases, readSpec, requireThat, withProbes } from "./spec.js";
import { context } from "./repository.js";
import { evidence, result, sampleRows } from "./results.js";
import { compareLogs } from "./simulation.js";

async function recordedProbe(root, capture, source) {
  const record = await evidence(root, source.run, source.task);
  const { report } = record;
  requireThat(
    report.spec === capture.sha256,
    "experiment needs the same contract",
  );
  if (source.kind === "mismatch") {
    const first = report.simulation?.first;
    requireThat(first, "run has no sample mismatch");
    const samples = await sampleRows(record);
    const start = first.sample - first.step;
    return samples.slice(start, first.sample + 1).map((row) => row.inputs);
  }
  const frames = report.formal?.frames;
  const failure = frames?.findIndex((f) => f.failed) ?? -1;
  requireThat(
    report.formal?.verdict === "fail" && failure >= 0,
    "no complete failing witness",
  );
  const horizon = capture.spec.clock ? failure : failure + 1;
  requireThat(horizon > 0, "witness predates reset");
  return frames.slice(0, horizon).map((frame, i) => {
    requireThat(frame.step === i + 1, "non-contiguous witness");
    return Object.fromEntries(
      Object.keys(capture.spec.inputs).map((port) => {
        const bits = frame.in[port];
        requireThat(
          typeof bits === "string" && /^[01]+$/.test(bits),
          "witness has undefined inputs",
        );
        return [port, "0b" + bits];
      }),
    );
  });
}

async function appendProbe(
  root,
  { spec: path, expectedHash, name, steps, watch, source },
) {
  const capture = await readSpec(root, path);
  const { spec, experiments, probeHash } = capture;
  requireThat(
    spec.data.probes,
    "declare a separate probe file on the expression contract",
  );
  if (probeHash !== expectedHash)
    throw problem(
      "EDIT_CONFLICT",
      "Probe list changed. Read review_context again.",
    );
  requireThat(
    !!steps !== !!source,
    "choose directed steps or a recorded source",
  );
  const values = source ? await recordedProbe(root, capture, source) : steps;
  const all = [
    ...experiments,
    { name, steps: values, ...(watch ? { watch } : {}) },
  ];
  const trial = compileCases(spec, all).at(-1);
  const selection = withProbes(spec, all).watch;
  const file = await writeText(root, {
    path: spec.data.probes,
    text: JSON.stringify(all, null, 2) + "\n",
    expectedHash,
  });
  return {
    ...file,
    key: trial.key,
    caseSha256: trial.sha256,
    steps: trial.steps.length,
    expectedLast: trial.steps.at(-1).expected,
    watch: selection,
    remaining: 32 - all.length,
    next: "Start a fresh managed review job to observe the experiment. A formal witness supplies stimulus only. Check sampling phase and reset before attributing a discrepancy.",
  };
}

export function reviewOperation(root, active, name, args) {
  if (name === "review_context") return context(active, args);
  if (name === "review_diagnostics") return compareLogs(args);
  if (name === "review_probe") return appendProbe(active, args);
  if (name === "review_result") return result(root, active, args);
  throw problem("UNKNOWN_TOOL", "Unknown review operation");
}
