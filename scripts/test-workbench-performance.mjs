import { parseArgs } from "node:util";
import { performance } from "node:perf_hooks";
import { createWorkbench } from "../src/workbench/service.js";
import {
  loadDesign,
  planDesign,
  verifyDependencies,
} from "../src/design/project.js";
import { readWaveform } from "../src/hdl/io.js";

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    target: { type: "string" },
    waveform: { type: "string" },
    "progress-p95-ms": { type: "string" },
  },
});
if (!values.project || !values.target)
  throw Error(
    "Usage: node scripts/test-workbench-performance.mjs --project DIR --target NAME [--waveform FILE] [--progress-p95-ms NUMBER]",
  );
const threshold =
  values["progress-p95-ms"] === undefined
    ? null
    : Number(values["progress-p95-ms"]);
if (threshold !== null && (!Number.isFinite(threshold) || threshold <= 0))
  throw Error("Expected a positive progress p95 threshold");

const workbench = await createWorkbench(values.project);
const { root, lock } = await loadDesign(workbench.root);
async function call(tool, args = {}) {
  const result = await workbench.call(tool, args);
  if (!result.ok) throw Error(result.error.code + ": " + result.error.message);
  return result.result;
}

async function measure(name, samples, operation) {
  const timed = [];
  // Keep the first operation as a separate sample because a previous query can
  // warm the filesystem cache. The process does not flush global caches.
  for (let i = 0; i <= samples; i++) {
    const started = performance.now();
    await operation();
    timed.push(performance.now() - started);
  }
  const firstMs = timed.shift();
  const sorted = timed.sort((a, b) => a - b);
  return {
    name,
    samples,
    firstMs,
    medianMs: sorted[Math.floor(samples / 2)],
    p95Ms: sorted[Math.ceil(samples * 0.95) - 1],
  };
}

const results = [
  await measure("saved job progress", 20, () =>
    call("workflow_progress", { limit: 2 }),
  ),
  await measure("project and revision inventory", 5, () => call("project")),
  await measure("current workflow status", 5, () =>
    call("workflow_status", { limit: 2 }),
  ),
  await measure("target planning", 5, () =>
    planDesign(root, values.target, { capture: false, probe: false }),
  ),
];
if (lock.dependencies?.length)
  results.push(
    await measure("locked dependency verification", 3, () =>
      verifyDependencies(lock.dependencies, root),
    ),
  );
if (values.waveform)
  results.push(
    await measure("waveform import", 5, () => readWaveform(values.waveform)),
  );
console.log(JSON.stringify({ root, target: values.target, results }, null, 2));
if (threshold !== null && results[0].p95Ms > threshold) process.exitCode = 1;
