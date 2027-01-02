// Checked backends. A tool exit code is never a proof or a physical measurement.
import { verilog } from "../circuit/expression.js";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { json } from "../design/store.js";
import { unitFiles } from "./simulation.js";
import { requireThat } from "./spec.js";

const readRTL = (spec) =>
  "read_verilog -sv " +
  [
    ...spec.includeDirs.map((p) => "-I" + p),
    ...spec.flags,
    ...unitFiles(spec),
  ].join(" ");
const signal = (kind, id, w) => kind + " [" + (w - 1) + ":0] " + id;
const bits = (v) => v.width + "'h" + v.initial.toString(16);
export function miter(spec) {
  const {
    inputs,
    outputs,
    clock,
    data: { top, reset },
    states,
    expressions,
  } = spec;
  const ins = { ...inputs, ...(clock ? { [clock]: 1 } : {}) };
  const ports = ["output rv_bad"];
  const bind = [];
  for (const [n, w] of Object.entries(ins)) {
    ports.push(signal("input", "rv_in_" + n, w));
    bind.push("." + n + "(rv_in_" + n + ")");
  }
  const mismatch = [];
  for (const [n, w] of Object.entries(outputs)) {
    ports.push(
      signal("output", "rv_actual_" + n, w),
      signal("output", "rv_expected_" + n, w),
    );
    bind.push("." + n + "(rv_actual_" + n + ")");
    mismatch.push("(rv_expected_" + n + " != rv_actual_" + n + ")");
  }
  const lines = [
    "module chipsim_review_proof(" + ports.join(", ") + ");",
    top + " rv_dut(" + bind.join(", ") + ");",
  ];
  const ref = (n) => (Object.hasOwn(ins, n) ? "rv_in_" : "rv_state_") + n;
  for (const [n, state] of Object.entries(states))
    lines.push(signal("reg", ref(n), state.width) + ";");
  for (const [n, v] of Object.entries(states)) {
    lines.push(
      "always @(posedge " +
        ref(clock) +
        ") " +
        ref(n) +
        " <= (" +
        ref(reset.port) +
        " == 1'b" +
        reset.active +
        ") ? " +
        bits(v) +
        " : " +
        verilog(v.next, ref) +
        ";",
    );
  }
  for (const [n, e] of Object.entries(expressions))
    lines.push("assign rv_expected_" + n + " = " + verilog(e, ref) + ";");
  // Yosys step t+1 exposes the state updated by inputs at t. Check it
  // with those same inputs. Do not constrain consecutive input vectors:
  // every finite prefix has an extension holding its last input, so this
  // checks every post-edge observation, including back-to-back changes.
  let sample = "";
  if (clock) {
    const held = [];
    for (const [name, w] of Object.entries(inputs)) {
      const saved = "rv_sample_" + name;
      lines.push(
        signal("reg", saved, w) + ";",
        "always @(posedge " +
          ref(clock) +
          ") " +
          saved +
          " <= " +
          ref(name) +
          ";",
      );
      held.push("(" + saved + " == " + ref(name) + ")");
    }
    sample = "(" + held.join(" && ") + ") && ";
  }
  lines.push(
    "assign rv_bad = " + sample + "(" + mismatch.join(" | ") + ");",
    "endmodule",
  );
  return lines.join("\n") + "\n";
}

function validatePorts(spec, m) {
  const ins = { ...spec.inputs, ...(spec.clock ? { [spec.clock]: 1 } : {}) };
  requireThat(
    m &&
      Object.keys(m.ports).length ===
        Object.keys(ins).length + Object.keys(spec.outputs).length,
    "DUT port set differs from contract",
  );
  for (const [direction, entries] of [
    ["input", ins],
    ["output", spec.outputs],
  ])
    for (const [name, w] of Object.entries(entries)) {
      const p = m.ports[name];
      requireThat(
        p && p.direction === direction && p.bits.length === w,
        "DUT direction or width mismatch for " + name,
      );
    }
}
function validateFormal(spec, m) {
  const clk = spec.clock && m.ports[spec.clock].bits[0];
  for (const c of Object.values(m.cells)) {
    requireThat(
      !/latch|mem|anyconst|anyseq|initstate|assume|assert|cover|check|tribuf|sr$|fsm|^\\/.test(
        c.type,
      ),
      "unsupported proof cell " + c.type,
    );
    if (/ff/.test(c.type))
      requireThat(
        spec.clock &&
          c.type === "$dff" &&
          c.connections.CLK.length === 1 &&
          c.connections.CLK[0] === clk &&
          parseInt(c.parameters.CLK_POLARITY, 2) === 1,
        "formal requires one positive-edge clock and synchronous reset",
      );
    for (const [p, bits] of Object.entries(c.connections)) {
      if (spec.clock && p !== "CLK")
        requireThat(!bits.includes(clk), "data depends on the clock");
    }
  }
  if (spec.clock)
    for (const n of Object.keys(spec.outputs))
      requireThat(
        !m.ports[n].bits.includes(clk),
        "clock used as direct output",
      );
}
export async function elaborate(spec, run, workspace) {
  const top = spec.data.top;
  const r = await run(
    "synthesis",
    "yosys",
    [
      "-Q",
      "-T",
      "-p",
      readRTL(spec) +
        "; hierarchy -check -top " +
        top +
        "; proc; flatten; opt_clean; check -assert; write_json out/logic.json",
    ],
    ["out/logic.json"],
  );
  if (!r.ok)
    return {
      report: {
        verdict: "inconclusive",
        reason: r.reason || "Yosys elaboration failed",
      },
    };
  const netlist = await json(join(workspace, "out/logic.json"));
  const m = netlist.modules[top];
  validatePorts(spec, m);
  let generic;
  if (spec.data.synthesis) {
    const mapped = await run(
      "generic",
      "yosys",
      [
        "-Q",
        "-T",
        "-p",
        readRTL(spec) +
          "; synth -top " +
          top +
          " -flatten -noabc; check -assert; tee -o out/generic.json stat -json",
      ],
      ["out/generic.json"],
    );
    requireThat(mapped.ok, "generic synthesis did not complete");
    const data = await json(join(workspace, "out/generic.json"));
    const stats = data.modules?.["\\" + top];
    requireThat(
      stats &&
        stats.num_memories === 0 &&
        stats.num_processes === 0 &&
        Number.isSafeInteger(stats.num_cells),
      "incomplete generic synthesis report",
    );
    const { $scopeinfo: annotations = 0, ...histogram } =
      stats.num_cells_by_type;
    requireThat(
      Object.entries(histogram).every(
        ([key, n]) => key.startsWith("$_") && Number.isSafeInteger(n) && n > 0,
      ) &&
        Object.values(histogram).reduce((sum, n) => sum + n, 0) ===
          stats.num_cells - annotations,
      "generic synthesis contains unsupported or unmapped cells",
    );
    generic = {
      cells: stats.num_cells - annotations,
      histogram,
      scope:
        "Generic Yosys cells before technology mapping. Counts use unit cost per cell.",
    };
  }
  return {
    netlist,
    report: {
      generic,
      verdict: "pass",
      cells: Object.keys(m.cells).length,
      registerCells: Object.values(m.cells).filter((c) =>
        /ff|latch/.test(c.type),
      ).length,
      scope:
        "Yosys elaboration and structural checks before technology mapping",
    },
  };
}

function witness(log, spec, depth) {
  const frames = new Map();
  for (const line of log.split(/\r?\n/)) {
    const row =
      /^\s*(?:(\d+)\s+)?\\rv_(in|actual|expected|bad)(?:_(\w+))?\s+\S+\s+\S+\s+([01xXzZ]+)\s*$/.exec(
        line,
      );
    if (!row) continue;
    const [, t, group, key, value] = row,
      step = Number(t ?? 1);
    if (!frames.has(step))
      frames.set(step, { step, in: {}, expected: {}, actual: {} });
    const frame = frames.get(step);
    if (group === "bad") frame.bad = value;
    else frame[group][key] = value;
  }
  const rows = [...frames.values()];
  requireThat(
    rows.length === (spec.clock ? depth + 1 : 1),
    "incomplete SAT witness",
  );
  for (const [i, frame] of rows.entries()) {
    requireThat(
      frame.step === i + 1 &&
        /^[01x]$/i.test(frame.bad ?? "") &&
        Object.entries(spec.inputs).every(
          ([name, width]) =>
            frame.in[name]?.length === width && /^[01]+$/.test(frame.in[name]),
        ) &&
        Object.entries(spec.outputs).every(
          ([name, width]) =>
            frame.expected[name]?.length === width &&
            frame.actual[name]?.length === width,
        ),
      "incomplete SAT witness at step " + (i + 1),
    );
    frame.sampled =
      !spec.clock ||
      (i > 0 &&
        Object.keys(spec.inputs).every(
          (name) => rows[i - 1].in[name] === frame.in[name],
        ));
    frame.failed = frame.sampled && frame.bad !== "0";
  }
  requireThat(
    rows.some((row) => row.failed),
    "no complete failing SAT observation",
  );
  return rows;
}
export async function prove(spec, netlist, run, workspace) {
  const {
    top,
    formal: { depth },
    reset,
  } = spec.data;
  const scope = spec.clock
    ? "Bounded synchronous post-edge equivalence from reset. Input sequences are free after reset. Each output is observed with the inputs used for that edge."
    : "Combinational equivalence on defined inputs.";
  validateFormal(spec, netlist.modules[top]);
  await writeFile(join(workspace, "out/property.sv"), miter(spec));
  const sequence = spec.clock
    ? " -seq " +
      (depth + 1) +
      " -set-init-undef -set-at 1 rv_in_" +
      reset.port +
      " " +
      reset.active +
      " -prove-skip 1"
    : "";
  const script =
    readRTL(spec) +
    "; read_verilog -sv out/property.sv; prep -top chipsim_review_proof -flatten; check -assert; " +
    "sat -enable_undef -set-def-inputs" +
    sequence +
    " -prove rv_bad 0 -show-ports -dump_json out/counterexample.json";
  const r = await run(
    "formal",
    "yosys",
    ["-Q", "-T", "-p", script],
    ["out/counterexample.json"],
  );
  const meta = { depth, scope };
  if (r.ok && /^SAT proof finished - no model found: SUCCESS!$/m.test(r.text))
    return { ...meta, verdict: "pass" };
  if (r.ok && /^SAT proof finished - model found: FAIL!$/m.test(r.text)) {
    const frames = witness(r.text, spec, depth);
    return {
      ...meta,
      verdict: "fail",
      trace: "out/counterexample.json",
      frames,
    };
  }
  return {
    ...meta,
    verdict: "inconclusive",
    reason: r.reason || "No conclusive SAT proof result",
  };
}

export function timingScript(spec, placement = null) {
  const { liberty, periodNs, inputDelayNs, outputDelayNs, loadPf } =
    spec.data.physical;
  return (
    [
      ...(placement
        ? ["read_lef " + placement.techLef, "read_lef " + placement.cellLef]
        : []),
      "read_liberty " + liberty,
      "read_verilog out/mapped.v",
      "link_design " + spec.data.top,
      "set_cmd_units -time ns -capacitance fF",
      "report_units",
      "create_clock -name review_clk -period " +
        periodNs +
        (spec.clock ? " [get_ports " + spec.clock + "]" : ""),
      "set_input_delay " +
        inputDelayNs +
        " -clock review_clk [all_inputs -no_clock]",
      "set_output_delay " + outputDelayNs + " -clock review_clk [all_outputs]",
      "set_load " + loadPf * 1000 + " [all_outputs]",
      ...(placement
        ? [
            "initialize_floorplan -die_area {" +
              placement.die.join(" ") +
              "} -core_area {" +
              placement.core.join(" ") +
              "} -site " +
              placement.site,
            "make_tracks",
            "place_pins -hor_layers " +
              placement.horizontal +
              " -ver_layers " +
              placement.vertical,
            "global_placement -density " + placement.density,
            "detailed_placement",
            "check_placement -verbose",
            "report_design_area_metrics",
            "set_wire_rc -signal -layer " + placement.rcLayer,
            "set_wire_rc -clock -layer " + placement.rcLayer,
            "estimate_parasitics -placement",
            "write_def out/placed.def",
          ]
        : []),
      "check_setup -verbose",
      "report_checks -path_delay max -digits 6",
      "report_checks -path_delay min -digits 6",
      "report_worst_slack -max -digits 6",
      "report_worst_slack -min -digits 6",
      "puts REVIEW_POWER_BEGIN",
      "report_power -digits 6",
      "puts REVIEW_TIMING_COMPLETE",
    ].join("\n") + "\n"
  );
}
function timingPath(block, type, slack) {
  const startpoint = /^Startpoint: (.+)$/m.exec(block)?.[1];
  const endpoint = /^Endpoint: (.+)$/m.exec(block)?.[1];
  const kind = /^Path Type: (\w+)/m.exec(block)?.[1];
  const pathSlack = Number(
    /^\s*(\S+)\s+slack \((?:MET|VIOLATED)\)/m.exec(block)?.[1],
  );
  requireThat(
    startpoint &&
      endpoint &&
      kind === type &&
      Math.abs(pathSlack - slack) <= 0.000002,
    "missing or inconsistent " + type + " timing path",
  );
  const arrival = block.split("data arrival time")[0];
  const segments = [];
  for (const match of arrival.matchAll(
    /^[ \t]*([+0-9.eE-]+)[ \t]+([+0-9.eE-]+)[ \t]+[\^v][ \t]+(\S+)[ \t]+\(([^)\n]+)\)[ \t]*$/gm,
  )) {
    const [, delay, at, pin, cell] = match;
    if (!Number.isFinite(Number(delay)) || !Number.isFinite(Number(at)))
      continue;
    segments.push({
      pin: pin.slice(0, 160),
      cell: cell.slice(0, 100),
      delayNs: Number(delay),
      arrivalNs: Number(at),
    });
  }
  return {
    startpoint: startpoint.slice(0, 240),
    endpoint: endpoint.slice(0, 240),
    slackNs: pathSlack,
    segments: segments.slice(0, 20),
    truncated: segments.length > 20,
  };
}
export function readTiming(text, libArea, limits) {
  requireThat(
    /^REVIEW_TIMING_COMPLETE$/m.test(text) &&
      !/^\s*(?:Error|Warning)\b/im.test(text),
    "missing, incomplete or ambiguous OpenSTA report",
  );
  requireThat(
    /^\s*time\s+1ns\s*$/m.test(text) && /^\s*capacitance\s+1fF\s*$/m.test(text),
    "requires ns and fF timing units",
  );
  const take = (re, n = 1) => Number(re.exec(text)?.[n]);
  const power = text.split("REVIEW_POWER_BEGIN\n").at(-1);
  const total =
    /^Total[ \t]+(\S+)[ \t]+(\S+)[ \t]+(\S+)[ \t]+(\S+)[ \t]+[0-9.]+%[ \t]*$/m.exec(
      power,
    );
  const m = {
    area: libArea,
    setupSlackNs: take(/^worst slack max\s+(\S+)/m),
    holdSlackNs: take(/^worst slack min\s+(\S+)/m),
    powerW: Number(total?.[4]),
  };
  requireThat(
    text.includes("REVIEW_POWER_BEGIN\n") &&
      /\(Watts\)/.test(power) &&
      Object.values(m).every(Number.isFinite) &&
      m.area > 0 &&
      m.powerW > 0,
    "no usable mapped area, timing paths or power estimate",
  );
  const powerComponentsW = {
    internal: Number(total[1]),
    switching: Number(total[2]),
    leakage: Number(total[3]),
  };
  requireThat(
    Object.values(powerComponentsW).every(Number.isFinite) &&
      Math.abs(
        Object.values(powerComponentsW).reduce((a, b) => a + b, 0) - m.powerW,
      ) <=
        m.powerW * 0.00001,
    "inconsistent power components",
  );
  const blocks = text
    .split(/(?=^Startpoint: )/m)
    .filter((b) => b.startsWith("Startpoint: "));
  requireThat(blocks.length === 2, "expected setup and hold timing paths");
  const paths = {
    setup: timingPath(blocks[0], "max", m.setupSlackNs),
    hold: timingPath(blocks[1], "min", m.holdSlackNs),
  };
  const violated = [];
  if (Math.min(m.setupSlackNs, m.holdSlackNs) < limits.minSlackNs)
    violated.push("minSlackNs");
  if (m.area > limits.maxArea) violated.push("maxArea");
  if (m.powerW > limits.maxPowerW) violated.push("maxPowerW");
  return {
    verdict: violated.length ? "fail" : "pass",
    violated,
    metrics: m,
    startpoint: paths.setup.startpoint,
    endpoint: paths.setup.endpoint,
    paths,
    powerComponentsW,
  };
}

export async function measure(spec, run, workspace) {
  const { physical: p, top } = spec.data;
  const script =
    readRTL(spec) +
    "; synth -top " +
    top +
    " -flatten -noabc; check -assert; " +
    "dfflibmap -liberty " +
    p.liberty +
    "; abc -liberty " +
    p.liberty +
    "; clean; " +
    "tee -o out/stat.json stat -json -liberty " +
    p.liberty +
    "; write_verilog -noattr -noexpr -nodec out/mapped.v";
  const mapping = await run(
    "mapping",
    "yosys",
    ["-Q", "-T", "-p", script],
    ["out/stat.json", "out/mapped.v"],
  );
  requireThat(mapping.ok, "technology mapping failed");
  const stats = await json(join(workspace, "out/stat.json"));
  const m = stats.modules?.["\\" + top];
  requireThat(
    m?.num_cells > 0 &&
      m.num_memories === 0 &&
      m.num_processes === 0 &&
      !Object.keys(m.num_cells_by_type).some(
        (s) => s !== "$scopeinfo" && s.startsWith("$"),
      ) &&
      !/unknown area|area .* is unknown/i.test(mapping.text),
    "unmapped or unknown cell area",
  );
  await writeFile(join(workspace, "out/timing.tcl"), timingScript(spec));
  const sta = await run("timing", "sta", [
    "-no_init",
    "-exit",
    "out/timing.tcl",
  ]);
  requireThat(sta.ok, "OpenSTA failed");
  const mapped = Object.entries(m.num_cells_by_type).filter(
    ([key]) => key !== "$scopeinfo",
  );
  const cells = mapped.reduce((sum, [, n]) => sum + n, 0);
  requireThat(
    cells > 0 &&
      cells === m.num_cells - (m.num_cells_by_type.$scopeinfo ?? 0) &&
      mapped.every(([, n]) => Number.isSafeInteger(n) && n > 0),
    "inconsistent mapped cell counts",
  );
  return {
    ...readTiming(sta.text, m.area, p.limits),
    cells,
    mostCommonCells: mapped
      .sort((a, b) => b[1] - a[1])
      .slice(0, 16)
      .map(([type, count]) => ({ type: type.slice(0, 120), count })),
    assumptions: p,
    scope:
      "Single-corner pre-layout estimate. Liberty area units, ideal clock, explicit I/O load and delays, default switching activity, no routed parasitics.",
  };
}

// Keep post-placement estimates separate from zero-wire-load timing.
// OpenROAD may snap the requested core to the site grid. Return the actual
// core area and keep the warning in evidence. Other warnings need review.
export function readPlacement(log, data, physical) {
  const options = physical.placement;
  const warnings = log.split("\n").filter((line) => /^\[WARNING /.test(line));
  requireThat(
    data.flow__errors__count === 0 &&
      data.flow__warnings__count === warnings.length &&
      warnings.every(
        (line) =>
          line.startsWith("[WARNING IFP-0028]") && line.includes("snapped to"),
      ),
    "ambiguous placement report, review OpenROAD warnings and errors",
  );
  const extra = {
    utilization: data.design__instance__utilization,
    coreAreaUm2: data.design__core__area,
    hpwlUm: data.route__wirelength__estimated,
    violations: data.design__violations,
  };
  requireThat(
    Object.values(extra).every((v) => Number.isFinite(v) && v >= 0) &&
      Number.isInteger(extra.violations) &&
      extra.utilization > 0 &&
      extra.coreAreaUm2 > 0 &&
      /^\s*distance\s+1um\s*$/m.test(log),
    "missing placement evidence or unsupported units",
  );
  const timing = readTiming(log, data.design__instance__area, physical.limits);
  const violated = [...timing.violated];
  if (extra.violations) violated.push("placementViolations");
  if (extra.utilization > options.maxUtilization)
    violated.push("maxUtilization");
  if (extra.hpwlUm > options.maxHpwlUm) violated.push("maxHpwlUm");
  return {
    ...timing,
    verdict: violated.length ? "fail" : "pass",
    metrics: { ...timing.metrics, ...extra },
    violated,
    warnings,
    assumptions: options,
    scope:
      "OpenROAD detailed placement. Area in square microns, estimated half-perimeter wire length, one routing layer for estimated parasitics, ideal clock and default activity. Routing, DRC and LVS remain separate.",
  };
}

export async function place(spec, run, workspace) {
  const options = spec.data.physical.placement;
  await writeFile(
    join(workspace, "out/placement.tcl"),
    timingScript(spec, options),
  );
  const result = await run(
    "placement",
    "openroad",
    [
      "-no_init",
      "-no_splash",
      "-threads",
      "1",
      "-exit",
      "-metrics",
      "out/placement.json",
      "out/placement.tcl",
    ],
    ["out/placement.json", "out/placed.def"],
  );
  requireThat(result.ok, "OpenROAD placement did not complete");
  const data = await json(join(workspace, "out/placement.json"));
  return readPlacement(result.text, data, spec.data.physical);
}
