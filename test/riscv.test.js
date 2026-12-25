import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { init, settings, capabilities } from "../extensions/riscv/project.mjs";
import { compare, decode, format } from "../extensions/riscv/trace.mjs";
import { checksForTarget } from "../src/design/service.js";
import { debug } from "../extensions/riscv/cli.mjs";

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), "chipsim-processor-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return join(root, "design");
}

test("processor generator validates profiles, uses explicit sources and preserves existing projects", async (t) => {
  for (const bad of [
    { cpu: "other" },
    { bus: "ahb" },
    { base: "0x10000001" },
    { ram: "129" },
    { irq: "2" },
    { cpu: "ibex", irq: "15" },
    { cycles: "0" },
    { wait: "32" },
    { gpio: "0x100000000" },
    { ibex: "unused" },
  ])
    assert.throws(() => settings(bad));
  const p = await project(t);
  await assert.rejects(init(p, { cpu: "ibex" }), /checkout/);
  await init(p, {
    gpio: "0xffffffff",
    peripheral: "extensions/riscv/templates/peripheral.sv",
    firmware: "extensions/riscv/templates/main.c",
  });
  await assert.rejects(init(p), /EEXIST/);
  const read = (file) => readFile(join(p, file), "utf8");
  assert.equal(JSON.parse(await read("platform.json")).expected, 0);
  assert.deepEqual(
    Object.keys(JSON.parse(await read("chipsim.design.json")).targets).sort(),
    [...capabilities.targets].sort(),
  );
  for (const file of ["interrupt.sv", "rtl.sv", "link.ld"])
    assert.doesNotMatch(await read(file), /@\w+@/);
});

test("differential check requires matching instruction, writeback, address, lanes and data through DONE", () => {
  const log =
    "core   0: 3 0x00010080 (0x00100093) x1  0x00000001\ncore   0: 3 0x00010084 (0x00102423) mem 0x00000008 0x00000001\n";
  const trace = {
    format,
    instructions: [
      { pc: 0x10080, insn: 0x00100093, rd: 1, value: 1 },
      { pc: 0x10084, insn: 0x00102423, rd: 0, value: 0 },
    ],
    transactions: [{ address: 8, mask: 15, data: 1, write: true }],
  };
  assert.equal(compare(trace, log, 0).match, true);
  for (const key of [
    "pc",
    "insn",
    "rd",
    "value",
    "address",
    "mask",
    "data",
    "write",
  ]) {
    const changed = structuredClone(trace);
    const row =
      key in changed.instructions[0]
        ? changed.instructions[0]
        : changed.transactions[0];
    row[key] = 0;
    assert.equal(compare(changed, log, 0).match, false, key);
  }
  for (const bad of ["", log.split("\n")[0], "broken\n" + log])
    assert.equal(compare(trace, bad, 0).match, false);
  assert.throws(
    () => decode({ format: "chipsim-waveform", version: 1, events: [] }, 0),
    /Incomplete/,
  );
});

const native = process.env.CHIPSIM_TEST_RISCV === "1";
async function run(p, target, success = true) {
  const args = [
    "scripts/chipsim.mjs",
    "design",
    "run",
    "--project",
    p,
    "--target",
    target,
    "--wait",
  ];
  const { stdout } = await promisify(execFile)(process.execPath, args, {
    timeout: 90000,
    maxBuffer: 1024 * 1024,
  }).catch((error) => {
    if (success || !error.stdout) throw error;
    return error;
  });
  const { job } = JSON.parse(stdout);
  assert.equal(job.ready, success, JSON.stringify(job));
  return job.run;
}

for (const cpu of capabilities.processors)
  for (const bus of capabilities.buses)
    test(
      "native " + cpu + " " + bus + " Spike commits, source debug and IRQ",
      { skip: !native },
      async (t) => {
        const p = await project(t);
        const index = capabilities.buses.indexOf(bus);
        const irq = (cpu === "ibex" ? [0, 4, 14] : [3, 4, 31])[index];
        const opts = {
          cpu,
          bus,
          irq,
          base: "0x20000000",
          ram: [4096, 16384, 65536][index],
          wait: [0, 1, 31][index],
          gpio: index === 2 ? "0xffffffff" : "12345",
        };
        if (cpu === "ibex") opts.ibex = process.env.CHIPSIM_IBEX;
        const { config } = await init(p, opts);
        const compared = await run(p, "compare");
        const a = await debug(p, {
          run: compared,
          pc: "0x10080",
          limit: "128",
          source: true,
        });
        assert.match(a.instructions[0].source, /start\.S:\d+/);
        assert.equal(a.registersAfterFirst[0], 0);
        assert.ok(
          a.transactions.some(
            (row) =>
              row.address === config.base + 4 &&
              row.data === config.expected &&
              row.write,
          ),
        );
        const runId = await run(p, "irq");
        const b = await debug(p, { run: runId, limit: "128" });
        assert.deepEqual(
          b.interrupts.map((e) => e.asserted),
          [true, false],
        );
        assert.ok(
          b.instructions.some(
            (i) => i.pc === 0x10040 + (cpu === "ibex" ? 4 * irq : 0),
          ),
        );
        assert.ok(
          b.instructions.some(
            (i) => i.insn === (cpu === "ibex" ? 0x30200073 : 0x0400000b),
          ),
        );
        if (bus === "mmio") await run(p, "software");
      },
    );

test(
  "native design rejects missing interrupt, incorrect signature and corrupted evidence",
  { skip: !native },
  async (t) => {
    const p = await project(t);
    await init(p);
    const id = await run(p, "simulation");
    const path = join(p, "interrupt.sv");
    await writeFile(
      path,
      (await readFile(path, "utf8")).replace(".irq(irq_bus)", ".irq(32'b0)"),
    );
    await run(p, "irq", false);
    const fw = join(p, "main.c");
    await writeFile(
      fw,
      (await readFile(fw, "utf8")).replace("REG(0) + 1", "REG(0) + 2"),
    );
    await run(p, "simulation", false);
    const store = join(p, ".chipsim/design");
    const record = async (id) =>
      JSON.parse(await readFile(join(store, "records", id + ".json"), "utf8"));
    const artifacts = await Promise.all(
      (await record(id)).artifacts.map(record),
    );
    const trace = artifacts.find((a) => a.kind === "riscv-trace");
    await rm(join(store, "objects", trace.payload.sha256));
    await writeFile(join(store, "objects", trace.payload.sha256), "{}");
    await assert.rejects(debug(p, { run: id }), /blob|corrupt|digest|payload/i);
  },
);

test(
  "reference mismatch blocks readiness even with matching output words",
  { skip: !native },
  async (t) => {
    const p = await project(t);
    await init(p);
    const fw = join(p, "main.c");
    const device = join(p, "peripheral.sv");
    await writeFile(
      fw,
      (await readFile(fw, "utf8")).replace(
        "scratch = GPIO_VALUE;",
        "scratch = GPIO_VALUE; (void)REG(20);",
      ),
    );
    await writeFile(
      device,
      (await readFile(device, "utf8")).replace(
        "default: rdata = 0;",
        "default: rdata = 99;",
      ),
    );
    const runId = await run(p, "compare", false);
    const { required } = await checksForTarget(p, "compare", runId);
    assert.deepEqual(
      required
        .filter((r) => r.verdict !== "pass")
        .map((r) => [r.name, r.verdict]),
      [["diff:match", "fail"]],
    );
  },
);

test(
  "zero-valued reset state cannot substitute for firmware writes",
  { skip: !native },
  async (t) => {
    const p = await project(t);
    await init(p, { gpio: "0xffffffff" });
    const fw = join(p, "main.c");
    await writeFile(
      fw,
      (await readFile(fw, "utf8")).replace("REG(4) = result;", ""),
    );
    await run(p, "simulation", false);
  },
);
