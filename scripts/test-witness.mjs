// Replay only checked-in public stimuli with a local simulator. Never treat
// a timeout or a compile failure as a detected mutation.
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { reduceWitness } from "../src/workbench/witness.js";

async function simulate(dut, tb, top, params = []) {
  const cwd = await mkdtemp(join(tmpdir(), "witness-"));
  try {
    await writeFile(join(cwd, "dut.sv"), dut);
    await writeFile(join(cwd, "tb.sv"), tb);
    const exec = (name, args) => {
      const r = spawnSync(name, args, { cwd, timeout: 5000, encoding: "utf8" });
      if (r.error || r.signal) throw r.error ?? Error(r.signal);
      return r;
    };
    const compile = exec("iverilog", [
      "-g2012",
      "-s",
      top,
      "-o",
      "sim",
      ...params,
      "dut.sv",
      "tb.sv",
    ]);
    assert.equal(compile.status, 0, compile.stderr);
    const r = exec("vvp", ["sim"]);
    if (!r.status) return null;
    const first = r.stdout.split("\n").find((l) => l.startsWith("FATAL:"));
    const match = first?.match(
      /: (HANDSHAKE|LEVEL|ORDER|POST_ORDER|ENCODE) (.*)expected(?: ready\/valid)?=(\S+) actual=(\S+)/,
    );
    assert.ok(match, first ?? r.stderr);
    return {
      check: match[1],
      expected: match[3],
      actual: match[4],
      context: match[2].replace(/cycle=\d+ /, ""),
    };
  } finally {
    await rm(cwd, { force: true, recursive: true });
  }
}

const dir = "examples/design/ready-valid-fifo/";
const rtl = await readFile(dir + "rtl/rv_fifo.sv", "utf8");
const tb = await readFile(dir + "tb/fifo_tb.sv", "utf8");
const broken = rtl.replace(" || pop", "");
const ops = [
  "1,1,1,255",
  "0,0,1,0",
  "0,1,1,165",
  "0,0,1,0",
  ...[32, 33, 34, 35, 238, 238, 238, 238].map((n) => "0,1,0," + n),
  "0,1,1,64",
];
const replay = (steps, dut = broken) =>
  simulate(
    dut,
    tb.slice(0, tb.indexOf("        step(1,")) +
      steps.map((s) => "step(" + s + ");").join("\n") +
      "\n$finish;end endmodule",
    "fifo_case",
  );
assert.equal(await replay(ops.slice(0, -1)), null);
const witness = await reduceWitness(ops, replay);
assert.equal(witness.steps.length, 6);
assert.equal(witness.first.check, "HANDSHAKE");
assert.deepEqual(await replay(witness.steps), witness.first);
assert.equal(await replay(ops, rtl.replace(" || pop", " || out_ready")), null);
assert.equal(
  (await replay(ops, rtl.replace("level + 1'b1", "level"))).check,
  "LEVEL",
);
console.log(JSON.stringify({ fifo: witness, detected: 2, falseAlarms: 0 }));
const source = process.argv[2];
if (!source) throw Error("Supply the pinned prim_onehot_enc.sv path");
const encoder = await readFile(source, "utf8");
assert.equal(
  createHash("sha256").update(encoder).digest("hex"),
  "e9a65c74e4478063ea00fc3d80eaff214fdbacfe07e91f13f28ceb725e5ad362",
);
const bench = await readFile("examples/design/opentitan-onehot/tb.sv", "utf8");
for (const width of [4, 8]) {
  const test = (dut, seed) =>
    simulate(dut, bench, "tb", ["-Ptb.WIDTH=" + width, "-Ptb.SEED=" + seed]);
  const mutant = encoder.replace("& en_i", "& en_i & (i != OneHotWidth-1)");
  assert.equal(await test(mutant, 0), null);
  const failure = await test(mutant, 1);
  assert.equal(failure.check, "ENCODE");
  assert.deepEqual(await test(mutant, 1), failure);
  for (const seed of [0, 1]) {
    assert.equal(await test(encoder, seed), null);
    assert.equal(
      await test(
        encoder.replace("(in_i == i) & en_i", "en_i ? (i == in_i) : 1'b0"),
        seed,
      ),
      null,
    );
  }
  console.log(
    JSON.stringify({
      width,
      missingSeed: 1,
      failure,
      detected: 1,
      falseAlarms: 0,
    }),
  );
}
