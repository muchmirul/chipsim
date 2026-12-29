import { readText } from "./files.js";
import { identity } from "../design/store.js";
import { integrationReference } from "../../extensions/riscv/project.mjs";

export async function subsystemReport(root) {
  const files = {},
    conflicts = [],
    unknown = [];
  const report = {
    profile: "riscv",
    setup: "chipsim riscv init (CLI only)",
    files,
    conflicts,
    unknown,
    scope:
      "Static comparison with the generated subsystem. Run simulation and irq for bus behavior and compare for the supported retirement prefix.",
  };
  async function read(path) {
    const file = await readText(root, path);
    files[path] = file.sha256;
    return file.text;
  }
  try {
    const config = JSON.parse(await read("platform.json"));
    const { cpu, base, ram, bus, irq, wait } = config;
    if (
      ![ram, base, irq, wait].every(Number.isSafeInteger) ||
      !["ibex", "picorv32"].includes(cpu) ||
      !["apb", "mmio", "axi-lite"].includes(bus)
    )
      throw Error("Invalid platform settings");
    Object.assign(report, {
      cpu,
      bus,
      wait,
      irq,
      top: "soc_tb",
      clock: "clk rising, 10 ns period",
      reset: "resetn active low, released on fourth falling edge",
      regions: [
        { start: 65536, bytes: ram },
        { start: base, bytes: 4096 },
      ],
      widths: { offset: 12, wdata: 32, rdata: 32, strobe: 4, irq: 1 },
      firmware: "firmware.hex",
    });
    if (65536 + ram > base && base + 4096 > 65536)
      conflicts.push("RAM and MMIO overlap");
    const ref = await integrationReference(config);
    const { tasks } = JSON.parse(await read("chipsim.design.json"));
    const header = await read("platform.h");
    if (
      !header.includes("#define IO_BASE 0x" + base.toString(16) + "\n") ||
      !header.includes("#define IRQ_INDEX " + irq + "\n") ||
      !header.includes(
        "#define IRQ_MASK 0x" +
          (2 ** (cpu === "ibex" ? irq + 16 : irq)).toString(16) +
          "\n",
      )
    )
      conflicts.push("Firmware address or IRQ mismatch");
    if ((await read("link.ld")) !== ref.linker)
      conflicts.push("Linker memory map changed");
    await read("main.c");
    await read("start.S");
    await read("processor.v");
    if (files["processor.v"] !== config.processorSha256)
      conflicts.push("Processor revision differs from platform");
    const rtl = await read("peripheral.sv");
    if (rtl !== ref.peripheral) {
      unknown.push("Custom peripheral behavior needs simulation");
      if (rtl.split(");")[0] !== ref.peripheral.split(");")[0])
        unknown.push("Custom port widths require elaboration");
    }
    report.sources = {};
    for (const sim of ["rtl", "interrupt"]) {
      const path = sim + ".json";
      const project = JSON.parse(await read(path));
      report.sources[sim] = project.sources;
      if (identity(project) !== identity(JSON.parse(ref.files[path])))
        conflicts.push(path + " top, source order or HDL settings changed");
      const source = await read(sim + ".sv");
      if (source !== ref.files[sim + ".sv"]) {
        if (
          !source.includes(
            cpu === "ibex" ? ".irq_fast_i(irq ?" : ".irq(irq_bus)",
          ) ||
          !source.includes(".irq(irq)")
        )
          conflicts.push(sim + " IRQ connection changed");
        else
          unknown.push(
            sim +
              " wrapper changed. Review clock, reset, bus and interrupt wiring.",
          );
      }
      for (const name of [
        sim,
        sim === "interrupt" ? "interrupt_fw" : "firmware",
      ])
        if (
          !tasks?.[name] ||
          identity(tasks[name]) !== identity(ref.manifest.tasks[name])
        )
          conflicts.push(name + " firmware build or image binding changed");
    }
    unknown.push("Image bytes and runtime behavior require fresh managed runs");
  } catch (error) {
    conflicts.push(error.message.slice(0, 256));
  }
  return {
    ...report,
    status: conflicts.length
      ? "blocked"
      : unknown.length > 1
        ? "review"
        : "configured",
  };
}
