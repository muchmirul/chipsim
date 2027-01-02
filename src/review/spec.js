// The oracle is data. Reuse the connected-circuit type checker and interpreter.
import {
  fields,
  expression,
  evaluate,
  literal,
  mask,
  width,
} from "../circuit/expression.js";
import { identity } from "../design/store.js";
import { safePath, readText } from "../workbench/files.js";

import {
  readFilelist,
  requireThat,
  reviewPath,
  macroFlags,
} from "./filelist.js";
export { requireThat } from "./filelist.js";

const own = (v, key) => Object.hasOwn(v, key);
const simple = (name) =>
  typeof name === "string" &&
  /^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(name) &&
  !/^(?:__proto__|prototype|constructor|rv_.*|chipsim_review.*)$/.test(name);
function port(name) {
  requireThat(simple(name), "invalid or reserved identifier: " + name);
  return name;
}
function list(a, max, min = 0) {
  requireThat(
    Array.isArray(a) && a.length >= min && a.length <= max,
    "expected " + min + ".." + max + " entries",
  );
  return a;
}
function watchPaths(paths) {
  const watch = list(paths, 16);
  requireThat(
    watch.every(
      (w) =>
        typeof w === "string" &&
        w.length <= 256 &&
        w.split(".").length <= 6 &&
        w.split(".").every(simple),
    ) && new Set(watch).size === watch.length,
    "invalid or duplicate watch path",
  );
  return watch;
}
function named(o, min = 1, max = 32) {
  requireThat(
    o && typeof o === "object" && !Array.isArray(o),
    "expected named fields",
  );
  const entries = list(Object.entries(o), max, min);
  entries.forEach(([name]) => port(name));
  return entries;
}
function natural(value, min, max) {
  requireThat(
    Number.isSafeInteger(value) && value >= min && value <= max,
    "expected integer " + min + ".." + max,
  );
  return value;
}
function placement(v) {
  fields(v, [
    "techLef",
    "cellLef",
    "site",
    "die",
    "core",
    "horizontal",
    "vertical",
    "rcLayer",
    "density",
    "maxUtilization",
    "maxHpwlUm",
  ]);
  for (const p of [v.techLef, v.cellLef])
    requireThat(reviewPath(p).endsWith(".lef"), "expected a project LEF file");
  for (const n of [v.site, v.horizontal, v.vertical, v.rcLayer]) port(n);
  const valid = (a) =>
    list(a, 4, 4).every((n) => Number.isFinite(n) && n >= 0 && n <= 100000) &&
    a[2] > a[0] &&
    a[3] > a[1];
  requireThat(
    valid(v.die) &&
      valid(v.core) &&
      v.core.every((n, i) => (i < 2 ? n >= v.die[i] : n <= v.die[i])),
    "expected die and enclosed core coordinates in microns",
  );
  requireThat(
    [v.density, v.maxUtilization].every(
      (x) => Number.isFinite(x) && x > 0 && x <= 1,
    ) &&
      Number.isFinite(v.maxHpwlUm) &&
      v.maxHpwlUm >= 0,
    "invalid placement limits or target density",
  );
}
function physical(v) {
  fields(
    v,
    [
      "liberty",
      "corner",
      "periodNs",
      "inputDelayNs",
      "outputDelayNs",
      "loadPf",
      "limits",
    ],
    ["placement"],
  );
  if (own(v, "placement")) placement(v.placement);
  requireThat(
    reviewPath(v.liberty).endsWith(".lib"),
    "expected a Liberty .lib file",
  );
  requireThat(
    typeof v.corner === "string" && /^[a-zA-Z0-9_.-]{1,64}$/.test(v.corner),
    "name the library corner",
  );
  const valid = (n) => Number.isFinite(n) && n >= 0 && n <= 1e8;
  requireThat(
    valid(v.periodNs) &&
      v.periodNs > 0 &&
      valid(v.inputDelayNs) &&
      valid(v.outputDelayNs) &&
      valid(v.loadPf),
    "invalid timing assumptions",
  );
  fields(v.limits, [], ["minSlackNs", "maxArea", "maxPowerW"]);
  requireThat(
    Object.keys(v.limits).length &&
      Object.entries(v.limits).every(([key, n]) =>
        key === "minSlackNs" ? Number.isFinite(n) : valid(n),
      ),
    "set explicit finite physical limits",
  );
}
export function validateTask(task) {
  if (task.adapter !== "rtl-review") return;
  fields(task.options, ["spec"]);
  requireThat(
    reviewPath(task.options.spec).endsWith(".json"),
    "expected a JSON spec",
  );
  for (const k of ["inputs", "bindings", "inputBindings", "filesets"])
    requireThat(!task[k]?.length, "declare review inputs in the spec only");
  requireThat(!task.tool, "use the standard tool identities");
}
export function validateGate(config) {
  const gate = config.reviewGate;
  if (gate === undefined) return;
  fields(gate, ["target", "task"]);
  requireThat(
    typeof gate.target === "string" &&
      typeof gate.task === "string" &&
      Object.hasOwn(config.targets, gate.target) &&
      config.tasks[gate.task]?.adapter === "rtl-review" &&
      config.targets[gate.target].tasks.includes(gate.task) &&
      config.targets[gate.target].requiredChecks?.includes(
        gate.task + ":rtl-review",
      ),
    "reviewGate must select a target requiring its named rtl-review check",
  );
}
export function compileSpec(data) {
  fields(
    data,
    ["format", "version", "top", "sources", "inputs", "outputs"],
    [
      "clock",
      "reset",
      "state",
      "includeDirs",
      "defines",
      "generate",
      "cases",
      "probes",
      "watch",
      "events",
      "formal",
      "synthesis",
      "physical",
    ],
  );
  requireThat(
    data.format === "chipsim-rtl-review" && data.version === 1,
    "expected chipsim-rtl-review version 1",
  );
  port(data.top);
  for (const [key, value] of Object.entries(data))
    requireThat(value !== null, key + " must not be null");
  const sources = list(data.sources, 256, 1).map(reviewPath);
  requireThat(
    sources.every((p) => /\.(?:svh?|vh?)$/.test(p)) &&
      sources.some((p) => /\.s?v$/.test(p)) &&
      new Set(sources).size === sources.length,
    "list unique Verilog sources and headers in compilation order",
  );
  const includeDirs = list(data.includeDirs ?? [], 32).map(reviewPath);
  const flags = macroFlags(data.defines ?? {});
  const inputs = Object.fromEntries(
    named(data.inputs).map(([n, w]) => [n, width(w)]),
  );
  const clock = own(data, "clock") ? port(data.clock) : null;
  requireThat(!!clock === own(data, "reset"), "a clocked design needs a reset");
  if (clock) {
    fields(data.reset, ["port", "active"]);
    requireThat(
      typeof data.reset.port === "string" &&
        own(inputs, data.reset.port) &&
        inputs[data.reset.port] === 1 &&
        [0, 1].includes(data.reset.active),
      "reset must be a declared 1-bit input",
    );
  }
  const stateEntries = named(data.state ?? {}, 0);
  requireThat(!stateEntries.length || clock, "state requires a clock");
  const outputEntries = named(data.outputs);
  const names = [
    ...Object.keys(inputs),
    ...stateEntries.map((t) => t[0]),
    ...outputEntries.map((t) => t[0]),
    ...(clock ? [clock] : []),
  ];
  requireThat(
    new Set(names).size === names.length,
    "duplicate port or state name",
  );
  const types = { ...inputs };
  for (const [n, v] of stateEntries) {
    fields(v, ["width", "initial", "next"]);
    types[n] = width(v.width);
  }
  const budget = { count: 0 };
  const states = Object.fromEntries(
    stateEntries.map(([n, v]) => {
      const next = expression(v.next, types, budget);
      requireThat(next.width === types[n], "next width mismatch for " + n);
      return [
        n,
        { width: types[n], initial: literal(v.initial, types[n]), next },
      ];
    }),
  );
  // Integer output widths mean that every fixed row supplies its own independent expectation.
  const table = typeof outputEntries[0][1] === "number";
  const expressions = table
    ? {}
    : Object.fromEntries(
        outputEntries.map(([n, v]) => [n, expression(v, types, budget)]),
      );
  const outputs = Object.fromEntries(
    outputEntries.map(([n, v]) => [n, table ? width(v) : expressions[n].width]),
  );
  // Event predicates describe the trigger, not the result. Evaluate them
  // on the applied inputs and the old reference state, never on the DUT.
  const events = Object.fromEntries(
    named(data.events ?? {}, 0, 16).map(([n, v]) => {
      const predicate = expression(v, types, budget);
      requireThat(predicate.width === 1, "event must be one bit: " + n);
      return [n, predicate];
    }),
  );
  if (table)
    requireThat(
      !stateEntries.length && !data.generate && !data.formal && !data.probes,
      "table mode needs complete fixed cases only",
    );
  if (data.probes !== undefined)
    requireThat(
      reviewPath(data.probes).endsWith(".json") &&
        !["chipsim.design.json", "chipsim.lock.json"].includes(data.probes),
      "expected JSON probe file",
    );
  if (data.synthesis !== undefined)
    requireThat(
      typeof data.synthesis === "boolean",
      "synthesis must be boolean",
    );
  if (data.physical !== undefined) physical(data.physical);
  if (data.formal !== undefined) {
    fields(data.formal, ["depth"]);
    natural(data.formal.depth, 1, clock ? 32 : 1);
  }
  const watch = watchPaths(data.watch ?? []);
  const modeling = !!(data.synthesis || data.physical || data.formal);
  const gen = data.generate;
  if (gen !== undefined) {
    fields(
      gen,
      [],
      [
        "boundaries",
        "pairs",
        "exhaustive",
        "random",
        "seed",
        "steps",
        "stalls",
        "fifo",
      ],
    );
    for (const [key, value] of Object.entries(gen))
      requireThat(value !== null, key + " must not be null");
    for (const n of ["boundaries", "pairs", "exhaustive"])
      if (own(gen, n))
        requireThat(typeof gen[n] === "boolean", n + " must be boolean");
    natural(gen.random ?? 0, 0, 256);
    natural(gen.seed ?? 1, 0, 0xffffffff);
    natural(gen.steps ?? 1, 1, 64);
    if (gen.exhaustive)
      requireThat(
        !clock && Object.values(inputs).reduce((a, b) => a + b, 0) <= 12,
        "exhaustive generation requires at most 12 combinational input bits",
      );
    if (gen.stalls) {
      fields(gen.stalls, ["valid", "ready", "cycles"], ["payload"]);
      const { valid, ready, cycles } = gen.stalls;
      natural(cycles, 1, 32);
      requireThat(
        clock &&
          new Set([valid, ready, data.reset.port]).size === 3 &&
          [valid, ready].every(
            (k) => typeof k === "string" && own(inputs, k) && inputs[k] === 1,
          ),
        "stalls require separate 1-bit valid and ready inputs",
      );
      if (own(gen.stalls, "payload")) {
        const payload = gen.stalls.payload;
        fields(
          payload,
          [],
          Object.keys(inputs).filter(
            (n) => ![valid, ready, data.reset.port].includes(n),
          ),
        );
        for (const [name, value] of Object.entries(payload))
          literal(value, inputs[name]);
      }
    }
    if (gen.fifo) {
      fields(gen.fifo, ["push", "pop", "data", "depth"]);
      const { push, pop, data: word, depth } = gen.fifo;
      natural(depth, 1, 64);
      requireThat(
        clock &&
          new Set([push, pop, word, data.reset.port]).size === 4 &&
          [push, pop, word].every(
            (k) => typeof k === "string" && own(inputs, k),
          ) &&
          inputs[push] === 1 &&
          inputs[pop] === 1,
        "FIFO tests need a clock, one-bit push and pop, and a data input",
      );
    }
  }
  const spec = {
    data,
    inputs,
    outputs,
    clock,
    states,
    expressions,
    events,
    table,
    watch,
    modeling,
    sources,
    includeDirs,
    flags,
  };
  return spec;
}

const toHex = (v) => "0x" + v.toString(16);
function values(raw, types) {
  fields(raw, Object.keys(types));
  return Object.fromEntries(
    Object.entries(types).map(([name, bits]) => [
      name,
      literal(raw[name], bits),
    ]),
  );
}
const hexFields = (o) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, toHex(v)]));
function generated(spec) {
  const {
    inputs,
    clock,
    data: { generate: g, reset },
  } = spec;
  if (!g) return [];
  const keys = Object.keys(inputs).filter((n) => n !== reset?.port);
  const base = Object.fromEntries(
    Object.keys(inputs).map((k) => [
      k,
      reset?.port === k ? 1 - reset.active : 0,
    ]),
  );
  const largest = Object.fromEntries(
    keys.map((k) => [k, toHex(mask(inputs[k]))]),
  );
  const cases = [];
  const push = (name, items) => {
    const rows = items.map((v) => ({ ...base, ...v }));
    if (clock) rows.unshift({ ...base, [reset.port]: reset.active });
    cases.push({ name, steps: rows });
  };
  if (g.exhaustive) {
    const bits = Object.values(inputs).reduce((a, b) => a + b, 0);
    for (let i = 0; i < 2 ** bits; i++) {
      let left = i;
      const row = {};
      for (const k of keys) {
        row[k] = left % 2 ** inputs[k];
        left >>= inputs[k];
      }
      push("exhaustive-" + i, [row]);
    }
  }
  if (g.boundaries) {
    push("zero", [{}]);
    push("all-high", [largest, largest]);
    for (const k of keys) {
      const max = mask(inputs[k]),
        sign = (max + 1n) >> 1n;
      let i = 0;
      for (const v of new Set([1n, max, max - 1n, sign, sign - 1n])) {
        push("edge-" + k + "-" + i++, [
          { [k]: toHex(v) },
          { ...largest, [k]: toHex(v) },
          {},
        ]);
      }
    }
    if (clock)
      push("reset-active", [
        largest,
        { ...largest, [reset.port]: reset.active },
        {},
        largest,
      ]);
  }
  if (g.pairs)
    for (let i = 0; i < keys.length; i++)
      for (const b of keys.slice(i + 1)) {
        const a = keys[i],
          x = { [a]: largest[a] },
          y = { [b]: largest[b] };
        push("pair-" + a + "-" + b, [x, { ...x, ...y }, y, {}]);
      }
  if (g.stalls) {
    const { valid, ready, cycles } = g.stalls;
    const stalled = { ...g.stalls.payload, [valid]: 1, [ready]: 0 };
    push("backpressure", [
      ...Array(cycles).fill(stalled),
      { ...stalled, [ready]: 1 },
      { [ready]: 1 },
    ]);
  }
  if (g.fifo) {
    const { depth, push: write, pop: read, data } = g.fifo;
    const enqueue = (n) => ({
      [write]: 1,
      [data]: toHex(BigInt(n) & mask(inputs[data])),
    });
    const dequeue = { [read]: 1 };
    const fill = Array.from({ length: depth }, (_, i) => enqueue(i + 1));
    const drain = Array(depth + 1).fill(dequeue);
    const both = { ...enqueue(depth + 1), ...dequeue };
    push("fifo-full-replace", [...fill, both, ...drain]);
    push("fifo-full-stall", [...fill, enqueue(depth + 1), {}, ...drain]);
    push("fifo-empty-transfer", [dequeue, both, ...drain]);
    push("fifo-reset-full", [
      ...fill,
      { ...both, [reset.port]: reset.active },
      ...drain,
    ]);
  }
  let seed = g.seed ?? 1;
  // Scramble high and low bits before narrowing to single-bit controls.
  const next = () => {
    seed = (seed + 0x9e3779b9) >>> 0;
    let x = Math.imul(seed ^ (seed >>> 16), 0x21f0aaad);
    x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
    return BigInt((x ^ (x >>> 15)) >>> 0);
  };
  for (let i = 0; i < (g.random ?? 0); i++) {
    const seq = [];
    for (let n = 0; n < (g.steps ?? 1); n++) {
      const row = {};
      for (const k of keys)
        row[k] = toHex(((next() << 32n) | next()) & mask(inputs[k]));
      seq.push(row);
    }
    push("sample-" + i, seq);
  }
  return cases;
}

export function withProbes(spec, probes) {
  list(probes, 32);
  const extra = probes.flatMap((probe) => {
    fields(probe, ["name", "steps"], ["watch"]);
    return watchPaths(own(probe, "watch") ? probe.watch : []);
  });
  requireThat(!spec.table || !probes.length, "table mode cannot take probes");
  return {
    ...spec,
    watch: watchPaths([...new Set([...spec.watch, ...extra])]),
  };
}

export function compileCases(spec, probes = []) {
  spec = withProbes(spec, probes);
  const {
    table,
    clock,
    states,
    inputs,
    outputs,
    data: { cases = [], reset },
  } = spec;
  const tests = [];
  let samples = 0;
  const labels = new Set();
  function add(group, { name, steps }, original) {
    fields(original, ["name", "steps"], group === "probe" ? ["watch"] : []);
    requireThat(
      typeof name === "string" &&
        /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,179}$/.test(name),
      "invalid case name",
    );
    const key = group + "/" + name;
    requireThat(!labels.has(key), "duplicate test " + key);
    labels.add(key);
    let state = Object.fromEntries(
      Object.entries(states).map(([n, v]) => [n, v.initial]),
    );
    const sequence = list(steps, 256, 1).map((step, i) => {
      requireThat(
        ++samples <= 8192 &&
          samples *
            (Object.keys(inputs).length +
              Object.keys(outputs).length +
              Object.keys(spec.events).length +
              spec.watch.length * (clock ? 2 : 1)) <=
            150000,
        "too many test samples or ports",
      );
      if (table) fields(step, ["inputs", "expected"]);
      const ins = values(table ? step.inputs : step, inputs);
      const resetting = clock && Number(ins[reset.port]) === reset.active;
      requireThat(
        !clock || i || resetting,
        "start every clocked case in reset",
      );
      const ref = (n) => (own(ins, n) ? ins[n] : state[n]);
      const active = Object.entries(spec.events)
        .filter(([, expr]) => evaluate(expr, ref) === 1n)
        .map(([name]) => name);
      if (clock)
        state = Object.fromEntries(
          Object.entries(states).map(([n, v]) => [
            n,
            resetting ? v.initial : evaluate(v.next, ref),
          ]),
        );
      const expected = table
        ? values(step.expected, outputs)
        : Object.fromEntries(
            Object.entries(spec.expressions).map(([n, expr]) => [
              n,
              evaluate(expr, ref),
            ]),
          );
      return {
        inputs: hexFields(ins),
        expected: hexFields(expected),
        ...(active.length ? { events: active } : {}),
      };
    });
    tests.push({ key, sha256: identity(sequence), steps: sequence });
  }
  for (const c of list(cases, 256)) add("fixed", c, c);
  for (const c of generated(spec)) add("generated", c, c);
  requireThat(tests.length, "define a nonempty fixed or generated suite");
  for (const c of list(probes, 32)) add("probe", c, c);
  return tests;
}

export async function readSpec(root, path) {
  const { text, sha256 } = await readText(root, reviewPath(path));
  const { filelist, ...raw } = JSON.parse(text);
  let lists = [];
  if (filelist !== undefined) {
    requireThat(
      !["sources", "includeDirs", "defines"].some((k) => own(raw, k)),
      "choose filelist or explicit sources, includeDirs and defines",
    );
    const build = await readFilelist(root, filelist);
    lists = build.files;
    Object.assign(raw, {
      sources: build.sources,
      includeDirs: build.includeDirs,
      defines: build.defines,
    });
  }
  const spec = compileSpec(raw);
  const { sources, probes, physical } = spec.data;
  const inputs = [
    path,
    ...lists.map((list) => list.path),
    ...sources,
    ...(probes ? [probes] : []),
    ...(physical ? [physical.liberty] : []),
    ...(physical?.placement
      ? [physical.placement.techLef, physical.placement.cellLef]
      : []),
  ];
  requireThat(new Set(inputs).size === inputs.length, "duplicate input path");
  for (const p of inputs) await safePath(root, p);
  const extra = probes ? await readText(root, probes) : null;
  const experiments = extra ? JSON.parse(extra.text) : [];
  const tests = compileCases(spec, experiments);
  return {
    spec: withProbes(spec, experiments),
    lists,
    sha256,
    inputs,
    tests,
    experiments,
    probeHash: extra?.sha256 ?? null,
  };
}
