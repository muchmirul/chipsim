import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

const [source, root, mode, ...extra] = process.argv.slice(2);
if (!source || !root || extra.length || (mode && mode !== "--formal"))
  throw Error("Usage: node prepare.mjs OPENTITAN_ROOT NEW_PROJECT [--formal]");
const dut = "prim_onehot_enc.sv";
const rtl = await readFile(join(source, "hw/ip/prim/rtl", dut));
if (
  createHash("sha256").update(rtl).digest("hex") !==
  "e9a65c74e4478063ea00fc3d80eaff214fdbacfe07e91f13f28ceb725e5ad362"
)
  throw Error(
    "Expected OpenTitan 353152fa4db0e9d05103107ecc9884b5ed557747 encoder",
  );
await mkdir(root);
await writeFile(join(root, dut), rtl);
await copyFile(join(source, "LICENSE"), join(root, "LICENSE.opentitan"));
for (const file of ["tb.sv", "onehot_testplan.hjson"])
  await copyFile(new URL(file, import.meta.url), join(root, file));
const save = (path, value) =>
  writeFile(join(root, path), JSON.stringify(value, null, 2) + "\n");
const tasks = {},
  targets = {},
  cells = [];
for (const WIDTH of [4, 8])
  for (const SEED of [0, 1]) {
    const target = "w" + WIDTH + "_s" + SEED;
    const project = target + ".json";
    await save(project, {
      format: "chipsim-hdl-project",
      version: 1,
      name: target,
      language: "verilog",
      standard: "2012",
      sources: [dut, "tb.sv"],
      top: "tb",
      waveform: "trace.vcd",
      timeoutMs: 5000,
      parameters: { WIDTH, SEED },
    });
    tasks[target] = {
      adapter: "hdl",
      options: { project, debug: false },
      outputs: [{ path: "out/waveform.json", kind: "waveform" }],
    };
    targets[target] = {
      tasks: [target],
      requiredChecks: [target + ":simulation", target + ":outputs"],
    };
    cells.push({ target, test: "onehot_sweep" });
  }
if (mode) {
  for (const file of ["encoder.sby", "properties.sv"])
    await copyFile(new URL(file, import.meta.url), join(root, file));
  tasks.proof = {
    adapter: "sby",
    inputs: [dut, "properties.sv"],
    options: {
      config: "encoder.sby",
      solvers: ["yosys-abc"],
      scope: "All binary enables and indices at widths 4 and 8",
      assumptions: [],
    },
    outputs: [{ path: "out/status", kind: "report" }],
  };
  targets.proof = {
    tasks: ["proof"],
    requiredChecks: ["proof:formal", "proof:outputs"],
  };
}
await save("chipsim.design.json", {
  format: "chipsim-design",
  version: 1,
  id: "onehot",
  name: "OpenTitan encoder",
  tasks,
  targets,
});
await save("chipsim.lock.json", {
  format: "chipsim-lock",
  version: 1,
  dependencies: [],
});
await save("campaign.json", {
  version: 1,
  dut,
  testplan: { path: "onehot_testplan.hjson" },
  cells,
  proofs: mode ? ["proof"] : [],
  rules: ["first", "last", "disabled"].map((point) => ({
    point,
    owner: "block-dv",
    risk: "wrong output bit",
    stimulus: "exhaustive address and enable",
    checker: "independent shift and case inequality",
    signal: "tb.seen_" + point,
  })),
});
