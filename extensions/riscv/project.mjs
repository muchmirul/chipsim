import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { toolIdentity } from "../../src/design/project.js";
import { identity } from "../../src/design/store.js";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const template = (name) => read("templates/" + name);
const digest = (text) => createHash("sha256").update(text).digest("hex");
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const hex = (n) => "0x" + n.toString(16);
const ibexRevision = "38c070939183cc10940b66c8e9e04eeca6b65470";
export const capabilities = {
  format: "chipsim-processor-extension",
  version: 1,
  architecture: "riscv",
  processors: ["picorv32", "ibex"],
  buses: ["mmio", "apb", "axi-lite"],
  isa: "rv32i",
  abi: "ilp32",
  targets: ["firmware", "simulation", "irq", "software", "compare"],
  trace: "chipsim-riscv-trace-v1",
  ibexRevision,
};
export async function doctor() {
  const tools = await Promise.all(
    [
      "riscv64-unknown-elf-gcc",
      "riscv64-unknown-elf-objcopy",
      "riscv64-unknown-elf-addr2line",
      "iverilog",
      "vvp",
      "sv2v",
      "renode",
      "spike",
    ].map((name) =>
      toolIdentity(
        name,
        ["iverilog", "vvp"].includes(name)
          ? ["-V"]
          : name === "spike"
            ? ["-h"]
            : ["--version"],
      ),
    ),
  );
  return tools.map((t) => ({
    ...t,
    version: t.version?.split("\n")[0] || null,
  }));
}
export function settings(opts = {}) {
  const cpu = opts.cpu ?? "picorv32",
    bus = opts.bus ?? "mmio";
  if (
    !capabilities.processors.includes(cpu) ||
    !capabilities.buses.includes(bus)
  )
    throw Error("Unsupported processor or bus");
  function number(key, fallback, lo, hi) {
    const raw = opts[key] ?? String(fallback),
      n = Number(raw);
    if (
      !/^(?:[0-9]+|0x[0-9a-f]+)$/i.test(raw) ||
      !Number.isSafeInteger(n) ||
      n < lo ||
      n > hi
    )
      throw Error("Invalid " + key + " (expected " + lo + ".." + hi + ")");
    return n;
  }
  const base = number("base", 0x10000000, 0x10000000, 0xfffff000),
    ram = number("ram", 16384, 4096, 65536);
  if (base % 4096 || ram % 4096)
    throw Error("base and ram must be 4 KiB aligned");
  if (cpu !== "ibex" && opts.ibex) throw Error("--ibex requires --cpu ibex");
  const gpio = number("gpio", 0x1234, 0, 0xffffffff);
  return {
    cpu,
    bus,
    base,
    ram,
    irq: number("irq", 4, cpu === "ibex" ? 0 : 3, cpu === "ibex" ? 14 : 31),
    wait: number("wait", 1, 0, 31),
    cycles: number("cycles", 4096, 128, 50000),
    gpio,
    expected: number("expected", (gpio + 1) >>> 0, 0, 0xffffffff),
  };
}

async function processor(cpu, root) {
  if (cpu === "picorv32") {
    const source = await read("../../examples/design/soc/picorv32.v");
    if (
      digest(source) !==
      "0836050971b3c6cdd28ac3b1e5719a67fb645161912bef1e472e63995ceb0622"
    )
      throw Error("Unexpected PicoRV32 source");
    return {
      rtl: "`define RISCV_FORMAL\n" + source + "\n`undef RISCV_FORMAL\n",
    };
  }
  if (!root) throw Error("Specify --ibex PATH to the Ibex v2.1.0 checkout");
  const cwd = resolve(root);
  const run = (command, args) =>
    promisify(execFile)(command, args, {
      cwd,
      timeout: 60000,
      maxBuffer: 8 * 1024 * 1024,
    });
  if (
    (await run("git", ["rev-parse", "HEAD"])).stdout.trim() !== ibexRevision ||
    (
      await run("git", ["status", "--porcelain", "--", "rtl", "vendor"])
    ).stdout.trim()
  )
    throw Error("Expected clean Ibex v2.1.0 RTL and vendor sources");
  const files =
    "pkg alu branch_predict compressed_decoder controller counter cs_registers csr decoder dummy_instr ex_block fetch_fifo id_stage if_stage load_store_unit multdiv_fast multdiv_slow pmp prefetch_buffer register_file_ff wb_stage core".split(
      " ",
    );
  const flags = [
    "-DSYNTHESIS",
    "-DRVFI",
    "-Irtl",
    "-Ivendor/lowrisc_ip/ip/prim/rtl",
    "-Ivendor/lowrisc_ip/dv/sv/dv_utils",
    ...files.map((x) => "rtl/ibex_" + x + ".sv"),
  ];
  const { stdout: rtl } = await run("sv2v", flags);
  const headers = new Set();
  for (const file of flags.filter((x) => x.endsWith(".sv"))) {
    const source = await readFile(join(cwd, file), "utf8");
    for (const line of source.split("\n"))
      if (/^\/\/.*copyright/i.test(line)) headers.add(line);
  }
  if (!rtl.includes("module ibex_core "))
    throw Error("Missing converted Ibex core");
  return {
    rtl:
      [...headers].join("\n") +
      "\n// Converted from lowRISC Ibex v2.1.0 with sv2v for ChipSim. See IBEX-NOTICE and IBEX-LICENSE.\n" +
      rtl,
    info: { revision: ibexRevision, sv2v: await toolIdentity("sv2v"), flags },
  };
}
const output = (path, kind = "file") => ({ path, kind });
const binding = (task, output, path) => ({ task, output, path });
const check = (path, name, value, scope) => ({
  path,
  name,
  field: name,
  operator: "eq",
  value,
  scope,
});
function firmware(withIRQ, ibex) {
  const flags = [
    "-march=" + (ibex && withIRQ ? "rv32i_zicsr" : "rv32i"),
    "-mabi=ilp32",
    "-ffreestanding",
    "-nostdlib",
    "-nostartfiles",
    "-mno-relax",
    "-O2",
    "-g",
    "-Wl,--build-id=none",
  ];
  if (withIRQ) flags.push("-DWITH_IRQ");
  if (ibex) flags.push("-DIBEX");
  return {
    adapter: "firmware",
    inputs: ["start.S", "main.c", "platform.h"],
    options: { flags, linker: "link.ld" },
    outputs: [
      output("out/firmware.elf", "firmware"),
      {
        ...output("out/firmware.hex", "memory-image"),
        format: "verilog-byte-hex",
      },
    ],
  };
}
function design(config, files) {
  const { base, ram, cpu, expected } = config;
  const tasks = {},
    targets = {
      firmware: { tasks: ["firmware"], requiredChecks: ["firmware:outputs"] },
    };
  for (const irq of [false, true]) {
    const fw = irq ? "interrupt_fw" : "firmware",
      sim = irq ? "interrupt" : "rtl",
      debug = irq ? "irq_trace" : "trace";
    tasks[fw] = firmware(irq, cpu === "ibex");
    files[sim + ".json"] = json({
      format: "chipsim-hdl-project",
      version: 1,
      language: "verilog",
      standard: "2012",
      sources: ["processor.v", "peripheral.sv", sim + ".sv"],
      assets: ["firmware.hex"],
      top: "soc_tb",
      waveform: "trace.vcd",
    });
    tasks[sim] = {
      adapter: "hdl",
      options: { project: sim + ".json", debug: false },
      bindings: [binding(fw, "out/firmware.hex", "firmware.hex")],
      outputs: [output("out/waveform.json", "waveform")],
    };
    tasks[debug] = {
      adapter: "command",
      inputs: ["trace.mjs", "platform.json"],
      options: { command: "node", args: ["trace.mjs", "decode"] },
      bindings: [binding(sim, "out/waveform.json", "wave.json")],
      outputs: [output("retired.json", "riscv-trace")],
    };
    targets[irq ? "irq" : "simulation"] = {
      tasks: [debug],
      requiredChecks: [
        fw + ":outputs",
        sim + ":simulation",
        sim + ":outputs",
        debug + ":execution",
        debug + ":outputs",
      ],
    };
  }
  tasks.renode = {
    adapter: "renode",
    inputs: ["platform.repl"],
    options: { script: "run.resc" },
    bindings: [binding("firmware", "out/firmware.elf", "firmware.elf")],
    checks: Object.entries({
      word0: config.gpio,
      word1: expected,
      complete: 1,
    }).map(([k, v]) =>
      check("out/mmio.json", k, v, "Renode mapped-memory readback"),
    ),
  };
  targets.software = {
    tasks: ["renode"],
    requiredChecks: [
      "firmware:outputs",
      "renode:execution",
      "renode:word0",
      "renode:word1",
      "renode:complete",
    ],
  };
  tasks.spike = {
    adapter: "command",
    options: {
      command: "spike",
      versionArgs: ["-h"],
      args: [
        "--isa=RV32I",
        "--disable-dtb",
        "--pc=0x10080",
        "-m0x10000:" + hex(ram) + "," + hex(base) + ":0x1000",
        "--log-commits",
        "--log=spike.log",
        "--instructions=" + config.cycles,
        "firmware.elf",
      ],
    },
    bindings: [binding("firmware", "out/firmware.elf", "firmware.elf")],
    outputs: [output("spike.log", "log")],
  };
  tasks.diff = {
    adapter: "command",
    inputs: ["trace.mjs", "platform.json"],
    options: { command: "node", args: ["trace.mjs", "compare"] },
    bindings: [
      binding("trace", "retired.json", "retired.json"),
      binding("spike", "spike.log", "spike.log"),
    ],
    outputs: [output("comparison.json")],
    checks: [
      check(
        "comparison.json",
        "match",
        true,
        "RV32I retired instructions through completion",
      ),
    ],
  };
  targets.compare = {
    tasks: ["diff"],
    requiredChecks: [
      ...targets.simulation.requiredChecks,
      "spike:execution",
      "spike:outputs",
      "diff:execution",
      "diff:outputs",
      "diff:match",
    ],
  };
  return {
    format: "chipsim-design",
    version: 1,
    id: "riscv-" + cpu,
    name: cpu + " " + config.bus + " SoC",
    tasks,
    targets,
  };
}
export async function init(path, opts = {}) {
  const c = settings(opts),
    ibex = c.cpu === "ibex";
  const { rtl, info } = await processor(c.cpu, opts.ibex);
  const files = {
    "processor.v": rtl,
    "trace.mjs": await read("trace.mjs"),
    "platform.json": json({
      ...c,
      capabilitiesSha256: identity(capabilities),
      processorSha256: digest(rtl),
      conversion: info,
    }),
    "platform.h":
      "#define IO_BASE " +
      hex(c.base) +
      "\n#define GPIO_VALUE " +
      hex(c.gpio) +
      "\n#define IRQ_INDEX " +
      c.irq +
      "\n#define IRQ_MASK " +
      hex(2 ** (ibex ? 16 + c.irq : c.irq)) +
      "\n",
    "link.ld": (await template("link.ld")).replace("@RAM@", c.ram),
    "chipsim.lock.json": json({
      format: "chipsim-lock",
      version: 1,
      dependencies: [],
    }),
  };
  files["start.S"] = await template("start.S");
  for (const [f, path] of [
    ["main.c", opts.firmware],
    ["peripheral.sv", opts.peripheral],
  ]) {
    files[f] = path ? await readFile(path, "utf8") : await template(f);
    if (!files[f].trim() || files[f].includes("\0"))
      throw Error("Expected text source for " + f);
  }
  if (ibex)
    for (const name of ["LICENSE", "NOTICE", "CREDITS.md"])
      files["IBEX-" + name] = await readFile(join(opts.ibex, name), "utf8");
  await renderTops(c, files);
  files["platform.repl"] =
    'cpu: CPU.RiscV32 @ sysbus\n    cpuType: "rv32i"\n    timeProvider: empty\nram: Memory.MappedMemory @ sysbus 0x10000\n    size: ' +
    hex(c.ram) +
    "\nwords: Memory.MappedMemory @ sysbus " +
    hex(c.base) +
    "\n    size: 0x1000\n";
  files["run.resc"] = (await read("../../examples/design/soc/run.resc"))
    .replace("cpu PC 0", "cpu PC 0x10080")
    .replace(/0x1000000([048])/g, (_, d) => hex(c.base + Number(d)));
  files["chipsim.design.json"] = json(design(c, files));
  const root = resolve(path);
  await mkdir(root);
  for (const [file, body] of Object.entries(files))
    await writeFile(join(root, file), body, { flag: "wx" });
  return { root, config: c, targets: capabilities.targets };
}

async function renderTops(c, files) {
  const ibex = c.cpu === "ibex";
  const source = (await template("soc.sv"))
    .replace("@CPU@", await template(ibex ? "ibex.sv" : "pico.sv"))
    .replace("@BUS@", await template(c.bus + ".sv"));
  for (const [key, irq] of [
    ["rtl", 0],
    ["interrupt", 1],
  ]) {
    const values = {
      RAM: c.ram,
      VECTOR: "32'h" + (0x10040 + (ibex ? 4 * c.irq : 0)).toString(16),
      RETURN: ibex ? "32'h30200073" : "32'h0400000b",
      IRQ: c.irq,
      WAIT: c.wait,
      BASE: "32'h" + c.base.toString(16),
      GPIO: "32'h" + c.gpio.toString(16),
      EXPECTED: "32'h" + c.expected.toString(16),
      CYCLES: c.cycles,
      WITH_IRQ: irq,
    };
    files[key + ".sv"] = source.replace(/@(\w+)@/g, (_, name) => values[name]);
  }
}

// Pure reference rendering. Never evaluate project code during preflight.
export async function integrationReference(config) {
  const c = settings(config);
  const files = {};
  await renderTops(c, files);
  const manifest = design(c, files);
  return {
    files,
    manifest,
    peripheral: await template("peripheral.sv"),
    linker: (await template("link.ld")).replace("@RAM@", c.ram),
  };
}
