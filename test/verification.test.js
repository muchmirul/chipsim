import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  symlink,
  chmod,
} from "node:fs/promises";
import { openTitanPlan } from "../src/workbench/opentitan.js";
import {
  summarize,
  witness,
  verifyStimulus,
} from "../src/workbench/verification.js";
import { Store } from "../src/design/store.js";

async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), "campaign-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
test("Only a known, sticky one-bit transition and a matching parameter qualify", () => {
  const wave = {
    signals: [
      { id: "tb.complete", width: 1 },
      { id: "tb.SEED", width: 32, type: "parameter" },
    ],
    events: [
      { time: "0", changes: { "tb.complete": "0", "tb.SEED": "01" } },
      { time: "9007199254740993", changes: { "tb.complete": "1" } },
    ],
  };
  assert.equal(witness(wave, "tb.complete"), "9007199254740993");
  assert.ok(verifyStimulus(wave, { top: "tb", seed: 1 }));
  assert.ok(!verifyStimulus(wave, { top: "tb", seed: 0 }));
  assert.equal(witness(wave, "tb.absent"), null);
  for (const value of ["x", "z", "1"]) {
    wave.events[0].changes["tb.complete"] = value;
    assert.equal(witness(wave, "tb.complete"), null);
  }
  wave.events[0].changes["tb.complete"] = "0";
  wave.events.push({
    time: "9007199254740994",
    changes: { "tb.complete": "0" },
  });
  assert.equal(witness(wave, "tb.complete"), null);
});
test("Merge per configuration only. Missing, waived, unsupported, failed and inconclusive evidence block closure", () => {
  const record = {
    testpoints: [{ name: "corner", tests: ["sweep"] }],
    rules: [{ point: "corner" }],
    covergroups: [],
  };
  const good = {
    test: "sweep",
    configuration: { W: 8 },
    seed: 1,
    state: "passed",
    witnesses: [{ point: "corner" }],
  };
  const other = { ...good, witnesses: [], seed: 2 };
  assert.ok(summarize(record, [good, other]).satisfied);
  assert.ok(
    !summarize(record, [good, { ...other, configuration: { W: 4 } }]).satisfied,
  );
  for (const state of ["failed", "missing", "cancelled", "inconclusive"])
    assert.ok(!summarize(record, [good, { ...other, state }]).satisfied);
  assert.ok(
    !summarize(record, [good, { state: "inconclusive", proof: {} }]).satisfied,
  );
  assert.ok(
    !summarize({ ...record, covergroups: [{ name: "todo_cg" }] }, [good])
      .satisfied,
  );
  assert.ok(!summarize({ ...record, rules: [] }, [good]).satisfied);
  record.rules[0].waiver = "review";
  assert.equal(summarize(record, [good]).obligations[0].state, "waived");
  assert.ok(!summarize(record, [good]).satisfied);
});
test(
  "DVSim resolves explicit imports and substitutions, rejects ambiguous and external inputs",
  { skip: !process.env.CHIPSIM_DVSIM_PYTHON },
  async (t) => {
    const root = await scratch(t);
    const args = { path: "dut.hjson", imports: ["common.hjson"] };
    const write = (name, text) => writeFile(join(root, name), text);
    await write(
      "dut.hjson",
      '{name:"encoder",import_testplans:["common.hjson"]}',
    );
    await write(
      "common.hjson",
      '{testpoints:[{name:"smoke",stage:"V1",desc:"edge",tests:["{name}_smoke"]}]}',
    );
    const result = await openTitanPlan(root, args);
    assert.deepEqual(result.testpoints[0].tests, ["encoder_smoke"]);
    assert.equal(result.sources.length, 2);
    await assert.rejects(
      openTitanPlan(root, { path: args.path }),
      /missing declared/,
    );
    await symlink("common.hjson", join(root, "link.hjson"));
    await assert.rejects(
      openTitanPlan(root, { path: "link.hjson" }),
      /symbolic/,
    );
    for (const body of [
      '{import_testplans:["../outside.hjson"]}',
      '{import_testplans:["/etc/file.hjson"]}',
      '{import_testplans:["dut.hjson"]}',
      '{name:"a",name:"b"}',
    ]) {
      await write("common.hjson", body);
      await assert.rejects(
        openTitanPlan(root, args),
        /relative|cycle|duplicate/,
      );
    }
  },
);
const ot = process.env.CHIPSIM_TEST_OPENTITAN;
test(
  "Official SDK: OpenTitan matrix survives reconnect, rejects stale and corrupt evidence",
  { skip: !ot },
  async (t) => {
    const { connect, execute } = await import("../extensions/mcp/campaign.mjs");
    const root = join(await scratch(t), "design");
    execFileSync(process.execPath, [
      "examples/design/opentitan-onehot/prepare.mjs",
      ot,
      root,
      ...(process.env.CHIPSIM_TEST_SBY ? ["--formal"] : []),
    ]);
    let server = await connect(root);
    t.after(() => server.client.close());
    const call = (...args) => server.call(...args);
    const guide = await call("resource_read", {
      uri: "chipsim://guide/verification",
    });
    assert.match(guide.text, /verification_plan/);
    const input = { path: "campaign.json", batch: "sdk" };
    const plan = await call("verification_plan", input);
    const { campaign } = plan;
    const status = () => call("verification_status", { campaign });
    const [first] = plan.cells;
    const accepted = await call("job_start", first.start);
    await server.client.close();
    server = await connect(root);
    const again = await call("job_start", first.start);
    assert.equal(accepted.id, again.id);
    assert.ok(again.deduplicated);
    const incomplete = await status();
    assert.equal(incomplete.satisfied, false);
    assert.equal(incomplete.cells[1].state, "missing");
    const result = await execute(call, plan);
    assert.ok(result.satisfied, JSON.stringify(result));
    assert.equal(result.obligations.length, 3);
    assert.deepEqual(
      result.cells[0].witnesses.map((w) => w.point),
      ["first", "disabled"],
    );
    assert.deepEqual(
      result.cells[1].witnesses.map((w) => w.point),
      ["last", "disabled"],
    );
    if (process.env.CHIPSIM_TEST_SBY)
      assert.equal(result.cells.at(-1).proof.context.tasks[0].propertyCount, 2);
    const path = join(root, input.path);
    const original = await readFile(path, "utf8");
    const spec = JSON.parse(original);
    spec.cells.push(spec.cells[0]);
    await writeFile(path, JSON.stringify(spec));
    await assert.rejects(status(), /Stale verification plan/);
    await assert.rejects(call("verification_plan", input), /Duplicate target/);
    await writeFile(path, original);
    const rtl = join(root, "prim_onehot_enc.sv");
    const bytes = await readFile(rtl);
    await writeFile(rtl, Buffer.concat([bytes, Buffer.from("\n")]));
    await assert.rejects(status(), /Stale inputs/);
    await writeFile(rtl, bytes);
    const store = new Store(root);
    const artifact = await store.get(result.cells[0].waveform, "artifact");
    const blob = store.blobPath(artifact.payload.sha256);
    await chmod(blob, 0o600);
    await writeFile(blob, "{}");
    await assert.rejects(status(), /integrity failed/);
  },
);
