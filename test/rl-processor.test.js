import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { identity, hash } from "../src/design/store.js";
import { initDesign } from "../src/design/project.js";
import { negotiate, preflight } from "../extensions/rl/processor-contract.mjs";

const provider = {
  format: "chipsim-processor-extension",
  version: 1,
  architecture: "example",
  isa: "simple",
  abi: "bare",
  trace: "events-v1",
  processors: ["demo", "other"],
  buses: ["local"],
  targets: ["smoke"],
};
const selection = { cpu: "demo", bus: "local", target: "smoke" };

test("operator negotiates generic processor capabilities without admitting training", async () => {
  const result = await preflight(provider, selection);
  assert.equal(result.trainingEligible, false);
  assert.equal(result.reward, null);
  assert.equal(result.evidence, null);
  assert.equal(result.capabilitiesSha256, identity(provider));
  for (const field of [
    "architecture",
    "isa",
    "abi",
    "trace",
    "cpu",
    "bus",
    "target",
  ])
    assert.throws(() =>
      negotiate(provider, { ...selection, [field]: "unavailable" }),
    );
  for (const change of [
    { processors: "demo" },
    { processors: ["demo", "demo"] },
    { buses: ["local", null] },
    { version: 2 },
    { trace: "" },
    { format: "other" },
  ])
    assert.throws(() => negotiate({ ...provider, ...change }, selection));
  await assert.rejects(
    preflight(provider, { ...selection, project: "unused" }),
    /Evidence requires/,
  );
});

test(
  "processor evidence must match current execution, required checks and captured processor",
  { timeout: 30000 },
  async (t) => {
    const project = await mkdtemp(join(tmpdir(), "processor-contract-"));
    t.after(() => rm(project, { recursive: true, force: true }));
    await initDesign(project);
    const rtl = "fixture\n";
    const put = (file, body) => writeFile(join(project, file), body);
    await put("processor.v", rtl);
    await put(
      "platform.json",
      JSON.stringify({
        cpu: "demo",
        bus: "local",
        processorSha256: hash(rtl),
        capabilitiesSha256: identity(provider),
      }),
    );
    await put(
      "chipsim.design.json",
      JSON.stringify({
        format: "chipsim-design",
        version: 1,
        id: "fixture",
        name: "fixture",
        tasks: {
          demo: {
            adapter: "command",
            inputs: ["processor.v", "platform.json"],
            options: {
              command: process.execPath,
              args: ["-e", "process.exit(0)"],
            },
          },
        },
        targets: {
          smoke: { tasks: ["demo"], requiredChecks: ["demo:execution"] },
        },
      }),
    );
    const { stdout } = await promisify(execFile)(process.execPath, [
      "scripts/chipsim.mjs",
      "design",
      "run",
      "--project",
      project,
      "--target",
      "smoke",
      "--wait",
    ]);
    const run = JSON.parse(stdout).job.run;
    const request = { ...selection, project, run, require: ["demo:execution"] };
    const { evidence, trainingEligible, reward } = await preflight(
      provider,
      request,
    );
    assert.equal(evidence.run, run);
    assert.equal(evidence.processorSha256, hash(rtl));
    assert.equal(trainingEligible, false);
    assert.equal(reward, null);
    await assert.rejects(
      preflight(provider, { ...request, require: ["demo:other"] }),
      /Missing required/,
    );
    await assert.rejects(
      preflight(provider, { ...request, cpu: "other" }),
      /differs/,
    );
    await assert.rejects(
      preflight({ ...provider, trace: "events-v2" }, request),
      /differs/,
    );
    await put("processor.v", "changed\n");
    await assert.rejects(preflight(provider, request), /stale/);
  },
);
