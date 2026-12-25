import { parseArgs, promisify } from "node:util";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { Store } from "../../src/design/store.js";
import { verifyEvidence } from "../../src/design/evidence.js";
import { capabilities, doctor, init } from "./project.mjs";

const help = `chipsim riscv capabilities | doctor
chipsim riscv init NEW_DIR [--cpu picorv32|ibex] [--ibex CHECKOUT]
  [--bus mmio|apb|axi-lite] [--base ADDRESS] [--ram BYTES]
  [--irq INDEX] [--wait CYCLES] [--cycles LIMIT] [--gpio WORD] [--expected RESULT]
  [--firmware FILE.c] [--peripheral FILE.sv]
chipsim design run --project DIR --target firmware|simulation|irq|software|compare --wait
chipsim riscv debug DIR --run RUN_SHA256 [--offset INDEX] [--pc ADDRESS]
  [--limit COUNT] [--source]
See docs/RISCV.md or chipsim://guide/riscv for tool requirements and scope.`;

function integer(text, lo, hi) {
  const value = Number(text);
  if (
    !/^(?:[0-9]+|0x[0-9a-f]+)$/i.test(text) ||
    !Number.isInteger(value) ||
    value < lo ||
    value > hi
  )
    throw Error("Expected integer " + lo + ".." + hi);
  return value;
}
export async function debug(root, opts) {
  if (!/^[a-f0-9]{64}$/.test(opts.run))
    throw Error("Expected --run RUN_SHA256");
  const store = new Store(root);
  const run = await verifyEvidence(store, opts.run);
  if (run.format !== "chipsim-run") throw Error("Expected a run");
  const artifacts = await Promise.all(
    run.artifacts.map((id) => store.get(id, "artifact")),
  );
  function file(kind) {
    const found = artifacts.filter(
      (a) => a.kind === kind && a.completeness === "complete",
    );
    if (found.length !== 1)
      throw Error("Expected one complete " + kind + " artifact");
    return store.blobPath(found[0].payload.sha256);
  }
  const trace = JSON.parse(await readFile(file("riscv-trace"), "utf8"));
  if (trace.format !== capabilities.trace) throw Error("Unsupported trace");
  const { instructions, transactions, interrupts } = trace;
  const limit = integer(opts.limit ?? "16", 1, 128);
  let start = integer(opts.offset ?? "0", 0, instructions.length - 1);
  if (opts.pc !== undefined) {
    const pc = integer(opts.pc, 0, 0xffffffff);
    start = instructions.findIndex((row, i) => i >= start && row.pc === pc);
    if (start < 0) throw Error("PC not reached in this trace window");
  }
  const rows = instructions.slice(start, start + limit);
  const registers = Array(32).fill(null);
  registers[0] = 0;
  for (const { rd, value } of instructions.slice(0, start + 1)) {
    if (rd) registers[integer(String(rd), 1, 31)] = value;
  }
  if (opts.source) {
    const { stdout } = await promisify(execFile)(
      "riscv64-unknown-elf-addr2line",
      [
        "-e",
        file("firmware"),
        ...rows.map((row) => "0x" + row.pc.toString(16)),
      ],
      { timeout: 5000, maxBuffer: 65536 },
    );
    const lines = stdout.trimEnd().split("\n");
    rows.forEach((row, i) => (row.source = lines[i]));
  }
  const lo = instructions[start - 1]?.cycle ?? 0,
    hi = rows.at(-1).cycle;
  const inWindow = (event) => event.cycle > lo && event.cycle <= hi;
  return {
    run: run.id,
    offset: start,
    total: instructions.length,
    timescale: trace.timescale,
    registersAfterFirst: registers,
    instructions: rows,
    transactions: transactions.filter(inWindow),
    interrupts: interrupts.filter(inWindow),
  };
}
export async function main([cmd, ...args]) {
  const output = (result) => console.log(JSON.stringify(result, null, 2));
  if (!cmd || ["help", "--help", "-h"].includes(cmd)) return console.log(help);
  if (cmd === "capabilities" && !args.length) return output(capabilities);
  if (cmd === "doctor" && !args.length) return output(await doctor());
  if (!["init", "debug"].includes(cmd)) throw Error(help);
  const keys =
    cmd === "init"
      ? [
          "cpu",
          "ibex",
          "bus",
          "base",
          "ram",
          "irq",
          "wait",
          "cycles",
          "expected",
          "gpio",
          "peripheral",
          "firmware",
        ]
      : ["run", "offset", "pc", "limit", "source"];
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: Object.fromEntries(
      keys.map((k) => [k, { type: k === "source" ? "boolean" : "string" }]),
    ),
  });
  if (positionals.length !== 1) throw Error(help);
  return output(await (cmd === "init" ? init : debug)(positionals[0], values));
}
