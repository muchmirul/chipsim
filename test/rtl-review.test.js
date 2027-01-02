import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  writeFile,
  rm,
  cp,
  symlink,
  chmod,
  stat,
} from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  compileSpec,
  compileCases,
  readSpec,
  validateGate,
  validateTask,
} from "../src/review/spec.js";
import { checkSamples, compareLogs } from "../src/review/simulation.js";
import { readTiming, readPlacement } from "../src/review/analysis.js";
import { context, cone } from "../src/review/repository.js";
import {
  alternatives,
  compareReports,
  compareSamples,
} from "../src/review/comparison.js";
import { createWorkbench } from "../src/workbench/service.js";
import { workbenchTools, validate } from "../src/workbench/schema.js";
import { fileURLToPath } from "node:url";

const example = fileURLToPath(
  new URL("../examples/rtl-review", import.meta.url),
);
const logic = {
  format: "chipsim-rtl-review",
  version: 1,
  sources: ["inv.sv"],
  top: "inv",
  inputs: { a: 3 },
  outputs: { y: { op: "not", args: [{ ref: "a" }] } },
  generate: { exhaustive: true },
};
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), "review-unit-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("deterministic reset, simultaneous inputs, wrap, backpressure and seeded samples", async () => {
  const { spec, tests } = await readSpec(example, "review.json");
  assert.deepEqual(compileCases(spec), tests);
  assert.equal(tests.length, 30);
  const select = (key) => tests.find((t) => t.key === key).steps;
  assert.deepEqual(
    select("fixed/wrap").map((t) => t.expected.total),
    ["0x0", "0xf", "0x0"],
  );
  for (const test of tests) assert.equal(test.steps[0].inputs.rst, "0x1");
  const stalled = select("generated/backpressure");
  assert.deepEqual(
    stalled.map((t) => t.expected.total),
    ["0x0", "0x0", "0x0", "0x0", "0xf", "0xf"],
  );
  assert.ok(
    select("generated/pair-valid-ready").some(
      (r) => r.inputs.valid === r.inputs.ready && r.inputs.valid === "0x1",
    ),
  );
  const altered = structuredClone(spec.data);
  altered.generate.seed++;
  const alt = compileCases(compileSpec(altered));
  assert.notEqual(alt.at(-1).sha256, tests.at(-1).sha256);
  assert.equal(alt[0].sha256, tests[0].sha256);
  assert.throws(
    () => compileCases(spec, [{ name: "bad", steps: [stalled[1].inputs] }]),
    /in reset/,
  );
});

test("exhaustive truth table, signed boundary bit patterns and simultaneous state updates", () => {
  const all = compileCases(compileSpec(logic));
  assert.equal(all.length, 8);
  assert.deepEqual(
    all.map((t) => Number(t.steps[0].expected.y)),
    [7, 6, 5, 4, 3, 2, 1, 0],
  );
  const inp = { r: 0 };
  const spec = compileSpec({
    ...logic,
    clock: "clk",
    reset: { port: "r", active: 0 },
    inputs: { r: 1 },
    state: {
      x: { width: 1, initial: 0, next: { ref: "z" } },
      z: { width: 1, initial: 1, next: { ref: "x" } },
    },
    outputs: { a: { ref: "x" }, b: { ref: "z" } },
    generate: undefined,
    cases: [{ name: "swap", steps: [inp, { r: 1 }, { r: 1 }] }],
  });
  assert.deepEqual(
    compileCases(spec)[0].steps.map((s) => s.expected),
    [
      { a: "0x0", b: "0x1" },
      { a: "0x1", b: "0x0" },
      { a: "0x0", b: "0x1" },
    ],
  );
});

test("table oracle rejects incomplete, unknown, duplicate, malformed and over-budget inputs", () => {
  const { generate, ...base } = logic;
  const row = { inputs: { a: 7 }, expected: { y: "0b000" } };
  const table = {
    ...base,
    outputs: { y: 3 },
    cases: [{ name: "given", steps: [row] }],
  };
  const spec = compileSpec(table);
  assert.equal(compileCases(spec)[0].steps[0].expected.y, "0x0");
  for (const patch of [
    { formal: { depth: 1 } },
    { generate },
    { probes: "p.json" },
    { cases: [] },
    { cases: [...table.cases, ...table.cases] },
    { cases: [{ name: "missing", steps: [{ inputs: { a: 1 } }] }] },
    { cases: [{ name: "bad", steps: [{ ...row, expected: { y: 8 } }] }] },
    { cases: [{ name: "extra", steps: [{ ...row, inputs: { a: 2, b: 1 } }] }] },
  ]) {
    assert.throws(() => compileCases(compileSpec({ ...table, ...patch })));
  }
  for (const patch of [
    { sources: ["../x.v"] },
    { sources: ["out/copy.v"] },
    { sources: ["foo;bar.sv"] },
    { top: "inv; exit" },
    { inputs: { a: 13 } },
    { inputs: { a: 0 } },
    { inputs: { a: 65 } },
    { clock: "a" },
    { inputs: { a: 1 }, outputs: { a: { ref: "a" } } },
    { watch: ["foo[1]"] },
    { watch: ["a", "a"] },
    { watch: null },
    { generate: { random: 257 } },
    { generate: { random: 200, steps: 64 } },
    { probes: "chipsim.design.json" },
    { formal: { depth: 2 } },
    { extra: true },
    { physical: { liberty: "x.lib" } },
  ]) {
    assert.throws(() => compileCases(compileSpec({ ...logic, ...patch })));
  }
  assert.throws(() =>
    validateTask({
      adapter: "rtl-review",
      options: { spec: "r.json", shell: "test" },
    }),
  );
  assert.throws(() =>
    validateGate({
      reviewGate: { target: "t", task: "q" },
      tasks: {},
      targets: { t: { tasks: ["q"] } },
    }),
  );
});

test("X and Z fail their case and a missing terminator or sample cannot pass", () => {
  const spec = compileSpec(logic),
    tests = compileCases(spec).slice(0, 2);
  const { report } = checkSamples(spec, tests, "0 111\n1 x0z\nEND\n");
  assert.equal(report.first.actual, "0bx0z");
  assert.equal(report.first.sample, 1);
  assert.equal(report.passed, 1);
  assert.equal(report.verdict, "fail");
  for (const data of [
    "0 111\n1 110",
    "0 111\nEND",
    "0 111\n1 110\n2 101\nEND",
    "0 111\n1 00\nEND",
  ]) {
    assert.throws(() => checkSamples(spec, tests, data));
  }
});

test("FIFO generator, pre-transition event coverage and bounded corner checks", async () => {
  const fifo = fileURLToPath(
    new URL("../examples/rtl-review-fifo/", import.meta.url),
  );
  const { spec, tests } = await readSpec(fifo, "review.json");
  assert.deepEqual(
    tests.map((t) => t.key),
    [
      "generated/fifo-full-replace",
      "generated/fifo-full-stall",
      "generated/fifo-empty-transfer",
      "generated/fifo-reset-full",
    ],
  );
  const steps = tests[0].steps;
  assert.deepEqual(steps[3].events, ["fullReplacement", "read"]);
  assert.deepEqual(
    steps.map((s) => s.expected.dout),
    ["0x0", "0x1", "0x1", "0x2", "0x3", "0x0", "0x0"],
  );
  for (const [key, value] of [
    ["depth", 0],
    ["depth", 65],
    ["push", "pop"],
    ["pop", "din"],
    ["data", "rst"],
  ]) {
    const d = structuredClone(spec.data);
    d.generate.fifo[key] = value;
    assert.throws(() => compileSpec(d));
  }
  assert.throws(
    () => compileSpec({ ...spec.data, events: { bad: { ref: "size" } } }),
    /one bit/,
  );
  assert.throws(
    () => compileSpec({ ...spec.data, events: { bad: { ref: "count" } } }),
    /undeclared/,
  );
});

test("contrast experiments edit one control and omit prefixes already exercised", () => {
  const inputs = { rst: "0x1", write: "0x0", read: "0x0" };
  const rows = [
    { case: "a", step: 0, inputs },
    {
      case: "a",
      step: 1,
      inputs: { ...inputs, rst: "0x0", write: "0x1", read: "0x1" },
      events: ["conflict"],
    },
    { case: "a", step: 2, inputs: { ...inputs, rst: "0x0" } },
  ];
  const failure = {
    sample: 2,
    case: "a",
    step: 2,
    events: { conflict: 1, empty: 2 },
  };
  const options = alternatives(rows, failure, ["read", "write"]);
  assert.equal(options.length, 2);
  assert.deepEqual(options[0].change, {
    step: 1,
    signal: "read",
    before: "0x1",
    after: "0x0",
    events: ["conflict"],
  });
  assert.deepEqual(options[0].steps, [
    inputs,
    { ...rows[1].inputs, read: "0x0" },
    rows[2].inputs,
  ]);
  assert.equal(rows[1].inputs.read, "0x1");
  const more = [
    ...rows,
    ...options[0].steps.map((inputs, step) => ({ case: "b", inputs, step })),
  ];
  assert.deepEqual(alternatives(more, failure, ["read", "write"]), [
    options[1],
  ]);
  assert.deepEqual(alternatives(rows, failure, []), []);
});

test("compare matched pins and phases without borrowing a watch from another case", async () => {
  const { spec, tests } = await readSpec(example, "review.json");
  const rows = tests.slice(0, 1);
  const a = checkSamples(
    spec,
    rows,
    "xxxx 0 0000 0000\n1111 1 1111 1110\n0000 2 0000 0001\nEND\n",
  ).trace;
  const b = structuredClone(a);
  b[1].preWatch.sum = "0x1";
  b[2].actual.total = "0xe";
  b[0].watch.extra = "0xf";
  const delta = compareSamples(a, b);
  assert.equal(delta.changedSamples, 1);
  assert.equal(delta.firstPin.earlierWatch.phase, "pre-edge");
  assert.equal(delta.firstWatch.step, 1);
  assert.equal(delta.firstPin.expected, "0x0");
  assert.equal(compareSamples(a, [...a, ...b]).firstPin, null);
  assert.throws(() => compareSamples(a, b.slice(1)), /shorter/);
  b[2].step = 0;
  assert.throws(() => compareSamples(a, b), /context/);
  a[2].step = 0;
  a[2].case = b[2].case = "other";
  b[2].preWatch.sum = "0x9";
  assert.equal(compareSamples(a, b).firstPin.earlierWatch, null);
  assert.equal(compareSamples([a[2]], [b[2]]).firstWatch, null);
  for (const prefix of ["0 0000 0000", "xxxx 0 0000 00", "bad 0 0000 000"])
    assert.throws(() => checkSamples(spec, rows, prefix + "\nEND\n"));
});

test("distinguish persistent, new, shifted, unsupported and absent diagnostics", () => {
  const err = "lib.sv:4: error: Unknown module type: fifo";
  const a = "step.sv:22: syntax error";
  const b = "%Error-WIDTH: alu.sv:22:19: truncation";
  const logs = compareLogs({
    stage: "compile",
    original: [err, a].join("\n"),
    candidateLog: [
      err,
      err,
      b,
      "step.sv:24: syntax error",
      "calc.v:1: sorry: unsupported mode",
    ].join("\n"),
  });
  assert.equal(logs.persistent.length, 1);
  assert.equal(logs.persistent[0].category, "dependency");
  assert.deepEqual(
    logs.added.map((d) => d.path),
    ["alu.sv", "step.sv", "calc.v"],
  );
  assert.equal(logs.added[0].column, 19);
  assert.equal(logs.added.at(-1).category, "unsupported");
  assert.equal(logs.absent[0].line, 22);
  assert.equal(logs.truncated, false);
  assert.equal(
    compareLogs({
      stage: "compile",
      original: "",
      candidateLog: Array.from(
        { length: 70 },
        (_, i) => "a.v:" + i + ": syntax error",
      ).join("\n"),
    }).truncated,
    true,
  );
});

test("no fix credit for unobserved tests, altered oracle or retracted probes", () => {
  const row = { key: "A", sha256: "x" };
  const prior = {
    configuration: "t",
    task: "review",
    probes: [],
    sources: {},
    diagnostics: [],
    suite: [row],
  };
  const current = {
    ...prior,
    simulation: { cases: [{ ...row, verdict: "pass" }] },
  };
  const d = compareReports(prior, current);
  assert.equal(d.summary.counts.unobserved, 1);
  assert.equal(d.summary.counts.fixed, 0);
  assert.throws(
    () => compareReports({ ...prior, probes: ["y"] }, current),
    /retained/,
  );
  assert.throws(
    () => compareReports(prior, { ...current, configuration: "other" }),
    /different/,
  );
  assert.throws(
    () =>
      compareReports(
        { ...prior, suite: [{ ...row, sha256: "changed" }] },
        current,
      ),
    /retained/,
  );
});

test("file lists cannot forward shell commands, unsupported flags, cycles or outside inputs", async (t) => {
  const root = await temp(t);
  const filelist = "sources.f";
  const write = (body) => writeFile(join(root, filelist), body);
  await writeFile(join(root, "unit.sv"), "module unit; endmodule");
  await write(
    "# module order\n+incdir+. -D TOKEN -DNUM=4 ./unit.sv // a comment",
  );
  const config = await context(root, { filelist });
  assert.deepEqual(config.defines, { TOKEN: true, NUM: 4 });
  await assert.rejects(
    context(root, { spec: "file.json", filelist }),
    /choose/,
  );
  for (const problem of [
    "-f sources.f",
    "-F sources.f",
    "-I",
    "-o hacked.sv",
    "-v lib.sv",
    "../other.sv",
    "/other.sv",
    "unit.sv unit.sv",
    "$(echo foo).sv",
    "+define+TEST=system() unit.sv",
    "-DDUP=1 -DDUP=2 unit.sv",
    "+incdir+../cache unit.sv",
    "-D__proto__ unit.sv",
    "-DNUM=12345678901 unit.sv",
  ]) {
    await write(problem);
    await assert.rejects(context(root, { filelist }));
  }
  await write("unit.sv");
  await writeFile(
    join(root, "review.json"),
    JSON.stringify({ ...logic, filelist }),
  );
  await assert.rejects(readSpec(root, "review.json"), /choose/);
  if (process.platform !== "win32") {
    await symlink("unit.sv", join(root, "link.sv"));
    await write("link.sv");
    await assert.rejects(context(root, { filelist }), /symbolic/);
  }
});

test("transitive header, parameterized instance and package dependencies", async (t) => {
  const d = await temp(t);
  const sources = {
    "types.sv": "package types; endpackage",
    "cfg.svh": "// module fake; endmodule",
    "leaf.sv": '\x60include "cfg.svh"\nmodule leaf; import types::*; endmodule',
    "top.sv":
      "module top;\n leaf #(.N(5)) x(); other o(); /* bad inst(); */ endmodule",
    "copy.v": "module top; endmodule",
  };
  for (const [path, text] of Object.entries(sources))
    await writeFile(join(d, path), text);
  const c = await context(d, { changed: ["types.sv", "README"] });
  assert.equal(c.affectedCount, 3);
  assert.deepEqual(c.duplicateDefinitions, ["module:top"]);
  const get = (name) => c.items.find((i) => i.path === name);
  assert.deepEqual(get("leaf.sv").dependencies, ["cfg.svh", "types.sv"]);
  assert.deepEqual(get("top.sv").unresolved, ["module:other"]);
  assert.deepEqual(get("top.sv").impactPath, ["types.sv", "leaf.sv", "top.sv"]);
  assert.deepEqual(get("leaf.sv").moduleLines, [2]);
  assert.deepEqual(get("types.sv").packageLines, [1]);
  assert.equal(get("cfg.svh").impactPath, undefined);
  assert.deepEqual(c.outsideScope, ["README"]);
  assert.equal((await context(d, { limit: 1 })).nextOffset, 1);
  const cell = (type, A, Y) => ({
    type,
    connections: { A: [A], Y: [Y] },
    port_directions: { A: "input", Y: "output" },
  });
  const top = {
    ports: { q: { bits: [1] } },
    cells: { d: cell("$dff", 2, 1), a: cell("$add", 1, 2) },
    netnames: {},
  };
  const deps = cone({ modules: { top } }, "top", "q");
  assert.deepEqual(
    deps.drivers.map((r) => r.edgesBack),
    [0, 1],
  );
});

test(
  "a private client keeps existing file permissions and creates private new files",
  { skip: process.platform === "win32" },
  async (t) => {
    const dir = await temp(t);
    const path = join(dir, "probes.json");
    await writeFile(path, "[]");
    await chmod(path, 0o640);
    const url = new URL("../src/workbench/files.js", import.meta.url).href;
    await promisify(execFile)(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import {readText, writeText} from " +
          JSON.stringify(url) +
          ";" +
          'process.umask(0o077); const file=await readText(process.cwd(),"probes.json");' +
          'await writeText(process.cwd(),{path:file.path, expectedHash:file.sha256, text:"[ ]"});' +
          'await writeText(process.cwd(),{path:"new.sv", expectedHash:null,text:"// new"});',
      ],
      { cwd: dir },
    );
    assert.equal((await stat(path)).mode & 0o777, 0o640);
    assert.equal((await stat(join(dir, "new.sv"))).mode & 0o777, 0o600);
  },
);

test("an agent can add watched inputs by hash, never expectations or hidden paths", async (t) => {
  const dir = await temp(t);
  await cp(example, dir, { recursive: true });
  const api = await createWorkbench(dir);
  async function call(name, args) {
    const r = await api.call(name, args);
    assert.ok(r.ok, JSON.stringify(r.error));
    validate(workbenchTools.find((e) => e.name === name).outputSchema, r);
    return r.result;
  }
  const c = await call("review_context", {
    spec: "review.json",
    changed: ["step.sv"],
  });
  assert.equal(c.affectedCount, 2);
  const a = {
    spec: "review.json",
    name: "agent",
    expectedHash: c.contract.probes.sha256,
    watch: ["add_word.sum"],
    steps: [{ rst: 1, ready: 0, load: 1, valid: 1, data: 1 }],
  };
  const r = await call("review_probe", a);
  assert.deepEqual(r.expectedLast, { total: "0x0" });
  assert.equal(r.remaining, 31);
  assert.deepEqual(r.watch, ["sum", "add_word.sum"]);
  assert.equal((await api.call("review_probe", a)).error.code, "EDIT_CONFLICT");
  for (const extra of [
    { expected: { total: 1 } },
    { watch: ["x;bad"] },
    { steps: [{ ...a.steps[0], total: 3 }] },
    { steps: [] },
    { spec: "../x.json" },
  ]) {
    assert.equal(
      (
        await api.call("review_probe", {
          ...a,
          expectedHash: r.sha256,
          ...extra,
        })
      ).ok,
      false,
    );
  }
  const after = await call("review_context", { spec: "review.json" });
  assert.equal(after.contract.probes.sha256, r.sha256);
  assert.equal(after.contract.cases, c.contract.cases + 1);
  assert.equal((await api.call("review_result", { run: r.sha256 })).ok, false);
});

test("timing and placement reports fail closed on incomplete or inconsistent evidence", () => {
  const limits = { minSlackNs: 0, maxPowerW: 0.01, maxArea: 4 };
  const log = [
    "time 1ns",
    "capacitance 1fF",
    "distance 1um",
    "Total 0 0 0 9999 100.0%",
    "Startpoint: a",
    "Endpoint: b",
    "Path Type: max",
    "  0.05   0.75 ^ U1/Z (MUX_X1)",
    "  0.04   slack (MET)",
    "Startpoint: c",
    "Endpoint: d",
    "Path Type: min",
    " -0.1    slack (VIOLATED)",
    "worst slack max 0.04",
    "worst slack min -0.1",
    "REVIEW_POWER_BEGIN",
    "Power (Watts)",
    "Total 0.1 0.1 0.1 0.3 100.0%",
    "REVIEW_TIMING_COMPLETE",
  ].join("\n");
  assert.deepEqual(readTiming(log, 3, limits).violated, [
    "minSlackNs",
    "maxPowerW",
  ]);
  const timing = readTiming(log, 3, limits);
  assert.equal(timing.paths.hold.startpoint, "c");
  assert.equal(timing.paths.setup.segments[0].cell, "MUX_X1");
  assert.equal(timing.powerComponentsW.internal, 0.1);
  for (const partial of [
    log.replace("0.1 0.1 0.1", "0.2 0.2 0.1"),
    log.replace("Path Type: min", "Path Type: max"),
    log.replace("0.04   slack", "0.05   slack"),
    log.replace("1ns", "1ps"),
    log.replace("0.3", "nan"),
    log.replace("REVIEW_TIMING_COMPLETE", ""),
    log + "\nWarning: ignored constraints",
    log.replace("-0.1", "INF"),
  ]) {
    assert.throws(() => readTiming(partial, 3, limits));
  }
  const placement = {
    limits,
    placement: { maxHpwlUm: 8, maxUtilization: 0.4 },
  };
  const data = {
    flow__errors__count: 0,
    flow__warnings__count: 0,
    design__instance__area: 3,
    design__instance__utilization: 0.6,
    design__core__area: 5,
    route__wirelength__estimated: 10,
    design__violations: 1,
  };
  assert.deepEqual(readPlacement(log, data, placement).violated.slice(-3), [
    "placementViolations",
    "maxUtilization",
    "maxHpwlUm",
  ]);
  assert.throws(() =>
    readPlacement(log, { ...data, flow__warnings__count: 1 }, placement),
  );
  assert.throws(() =>
    readPlacement(log, { ...data, design__violations: null }, placement),
  );
});
