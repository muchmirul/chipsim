import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cp, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachLeanProfile } from "../src/leanhardware/profile.js";
import {
  leanCheck,
  leanInputs,
  revision,
} from "../src/leanhardware/adapter.js";
import { evaluateRequirements } from "../src/manufacturing/coverage.js";

const run = promisify(execFile);
const fixture = new URL("../examples/leanhardware/counter/", import.meta.url);
const script = new URL("../scripts/leanhardware.py", import.meta.url).pathname;
const top = "tt_um_chipsim_delivery_counter";
const options = { top, source: "src/project.v", contract: "formal/lean" };

test("proof inputs and requirement coverage are bound to a fresh replay of the synthesis source", () => {
  const config = {
    tasks: { synthesis: { options: { top, sources: [options.source] } } },
    targets: { release: { requiredChecks: ["physical:drc"] } },
  };
  const acceptance = { cases: ["reset"] };
  attachLeanProfile(config, acceptance, {
    directory: options.contract,
    top,
    requirements: { PINS: "Outputs" },
  });
  assert.deepEqual(config.tasks.synthesis.needs, ["lean"]);
  assert.deepEqual(config.targets.release.requiredChecks, [
    "physical:drc",
    "lean:lean-refinement",
  ]);
  const def = config.tasks.lean;
  for (const file of [
    "stage1/Partial.lean",
    "stage1/extraction.json",
    "stage1/decisions.json",
    "stage1/probe.json",
    "Handoff.lean",
    "Proof.lean",
    "review.json",
  ])
    assert.ok(leanInputs(def).includes("formal/lean/" + file));
  assert.throws(() => leanInputs({ ...def, inputs: ["precompiled.olean"] }));
  const task = {
    definition: def,
    inputs: [{ path: options.source, sha256: "golden" }],
  };
  const evidence = {
    revision,
    sourceSha256: "golden",
    requirements: ["PINS"],
    requirementTheorems: { PINS: "Release.admitted" },
    top,
    status: "proved",
    theorem: "Release.refinement",
    handoff: "Release.handoff",
    stage1: { converged: true },
  };
  const check = (record) => leanCheck(task, { ok: true, nativeResult: record });
  assert.equal(check(evidence).verdict, "pass");
  for (const changed of [
    { top: "other" },
    { sourceSha256: "other" },
    { stage1: {} },
    { theorem: "other" },
  ])
    assert.equal(check({ ...evidence, ...changed }).verdict, "inconclusive");
  const coverage = { declared: ["PINS"], mapping: {} };
  const rules = config.targets.release.evidencePolicy;
  assert.equal(
    evaluateRequirements(rules, coverage, [
      { ...check(evidence), task: "lean" },
    ])[0].verdict,
    "pass",
  );
  assert.equal(
    evaluateRequirements(rules, coverage, [
      { ...check({ ...evidence, requirements: [] }), task: "lean" },
    ])[0].verdict,
    "missing",
  );
  assert.equal(
    evaluateRequirements(rules, coverage, [
      { ...check({ ...evidence, requirementTheorems: {} }), task: "lean" },
    ])[0].verdict,
    "missing",
  );
});

test("profile rejects a mismatching top or multiple synthesis sources", () => {
  for (const sources of [["a.v"], ["a.v", "b.v"]]) {
    const config = {
      tasks: {
        synthesis: {
          options: { top: sources.length === 1 ? "different" : top, sources },
        },
      },
      targets: { release: { requiredChecks: [] } },
    };
    assert.throws(
      () =>
        attachLeanProfile(
          config,
          {},
          { directory: "formal", top, requirements: { R: "reset" } },
        ),
      /same single source and top/,
    );
  }
});

test("an edit to a reviewed contract blocks replay before using any proof tools", async () => {
  const root = await mkdtemp(join(tmpdir(), "chipsim-lean-review-"));
  const contract = join(root, "contract");
  await cp(fixture, contract, { recursive: true });
  const path = join(contract, "Contract.lean");
  await writeFile(path, (await readFile(path, "utf8")) + "\n");
  const out = join(root, "evidence");
  await assert.rejects(
    run("python3", [
      script,
      "replay",
      "--source",
      join(contract, "hardware/project.v"),
      "--contract",
      contract,
      "--top",
      top,
      "--output",
      out,
    ]),
  );
  const report = JSON.parse(await readFile(join(out, "replay.json"), "utf8"));
  assert.equal(report.status, "review-required");
  assert.equal(report.top, top);
});
