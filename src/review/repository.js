import { files } from "../design/store.js";
import { readText } from "../workbench/files.js";
import { posix } from "node:path";
import { readSpec, requireThat } from "./spec.js";
import { readFilelist } from "./filelist.js";

// A bounded source index for navigation, never a replacement for elaboration.
// Preserve locations while dropping comments and strings containing HDL text.
function scrub(text) {
  return text.replace(
    /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"/g,
    (m) => m.replace(/[^\n]/g, " "),
  );
}
const keywords = new Set(
  "always always_comb always_ff always_latch case casex casez default else end endcase endgenerate endmodule for foreach function generate if initial input int logic module output parameter reg return signed task unique wire while automatic assign begin integer localparam inout".split(
    " ",
  ),
);

function inspect(file, content) {
  const code = scrub(content);
  const modules = [],
    packages = [],
    uses = new Set(),
    includes = [],
    drivers = [];
  let current = null;
  const raw = content.split(/\r?\n/);
  const lines = code.split(/\r?\n/);
  const conditional =
    code.includes("\u0060ifdef") || code.includes("\u0060ifndef");
  for (const [index, line] of lines.entries()) {
    const loc = { path: file, line: index + 1 };
    const incl = /^\s*\x60include\s+"([^"\n]+)"/.exec(raw[index]);
    if (incl && line.trim().startsWith("\u0060include")) includes.push(incl[1]);
    for (const m of line.matchAll(
      /\b(module|package)\s+(?:automatic\s+)?([A-Za-z_]\w*)/g,
    )) {
      if (m[1] === "module") {
        current = m[2];
        modules.push({ name: current, ...loc });
      } else packages.push({ name: m[2], ...loc });
    }
    for (const m of line.matchAll(/\b([a-zA-Z_]\w*)\s*::/g))
      uses.add("package:" + m[1]);
    // The complete statement scan below handles parameterized instances.
    if (current)
      for (const m of line.matchAll(
        /\b([A-Za-z_]\w*)\s*(?:\[[^\]\n]+\]\s*)?(?:<=|=(?!=))/g,
      )) {
        if (!keywords.has(m[1]) && drivers.length < 5000)
          drivers.push({ ...loc, module: current, signal: m[1] });
      }
    if (/\bendmodule\b/.test(line)) current = null;
  }
  for (const match of code.matchAll(
    /\b([A-Za-z_]\w*)\s+(?:#\s*\((?:[^()]|\([^()]*\))*\)\s*)?([A-Za-z_]\w*)\s*\(/g,
  )) {
    if (!keywords.has(match[1]) && !keywords.has(match[2]))
      uses.add("module:" + match[1]);
  }
  return {
    file,
    modules,
    packages,
    uses: [...uses],
    includes,
    conditional,
    drivers,
  };
}

export async function sourceIndex(root, paths, includeDirs = []) {
  requireThat(paths.length <= 512, "narrow the project to 512 source files");
  let used = 0;
  const inventory = [],
    defs = new Map(),
    duplicates = new Set();
  for (const path of paths) {
    const { text, bytes, sha256 } = await readText(root, path);
    used += bytes;
    requireThat(used <= 16 * 1024 * 1024, "review source index exceeds 16 MiB");
    const info = inspect(path, text);
    for (const [kind, items] of [
      ["module", info.modules],
      ["package", info.packages],
    ])
      for (const item of items) {
        const key = kind + ":" + item.name;
        if (defs.has(key)) duplicates.add(key);
        else defs.set(key, path);
      }
    inventory.push({ ...info, sha256 });
  }
  const known = new Set(paths);
  for (const entry of inventory) {
    const dependencies = new Set(),
      missing = [];
    for (const name of entry.uses) {
      const dest = defs.get(name);
      if (!dest) missing.push(name);
      else if (dest !== entry.file) dependencies.add(dest);
    }
    for (const name of entry.includes) {
      const dirs = [posix.dirname(entry.file), ".", ...includeDirs];
      const match = dirs
        .map((d) => posix.join(d, name))
        .find((p) => known.has(p));
      if (match) dependencies.add(match);
      else missing.push("include:" + name);
    }
    entry.dependencies = [...dependencies].sort();
    entry.missing = missing;
  }
  return { inventory, duplicates: [...duplicates].sort() };
}

export function impact(index, changed) {
  const consumers = new Map(index.inventory.map((i) => [i.file, []]));
  for (const item of index.inventory)
    for (const dep of item.dependencies) consumers.get(dep)?.push(item.file);
  // Multi-source BFS finds a shortest path and terminates on include cycles.
  const queue = [...new Set(changed)].filter((path) => consumers.has(path));
  const chains = new Map(queue.map((path) => [path, [path]]));
  for (let i = 0; i < queue.length; i++) {
    const path = queue[i];
    for (const next of consumers.get(path)) {
      if (chains.has(next)) continue;
      chains.set(next, [...chains.get(path), next]);
      queue.push(next);
    }
  }
  return {
    files: queue.sort(),
    chains,
    outsideScope: changed.filter((p) => !consumers.has(p)),
  };
}

async function buildContext(root, path) {
  try {
    const { text } = await readText(root, "chipsim.design.json");
    const { tasks, targets, reviewGate } = JSON.parse(text);
    const reviews = Object.entries(tasks).flatMap(([name, t]) =>
      t?.adapter === "rtl-review" && (!path || path === t.options?.spec)
        ? [
            {
              task: name,
              spec: t.options?.spec,
              targets: Object.entries(targets)
                .filter(([, v]) => v.tasks?.includes(name))
                .map(([k]) => k)
                .slice(0, 16),
            },
          ]
        : [],
    );
    return {
      reviews: reviews.slice(0, 32),
      truncated: reviews.length > 32,
      gate: reviewGate ?? null,
    };
  } catch (error) {
    return error.code === "ENOENT"
      ? null
      : {
          diagnostic:
            "Could not index build entries. Validate chipsim.design.json.",
        };
  }
}

export async function context(
  root,
  { spec: path, filelist, changed = [], offset = 0, limit = 12 },
) {
  requireThat(
    path === undefined || filelist === undefined,
    "choose spec or filelist",
  );
  const capture = path !== undefined ? await readSpec(root, path) : null;
  const build =
    filelist !== undefined ? await readFilelist(root, filelist) : null;
  const lists = capture?.lists ?? build?.files ?? [];
  const dirs = capture?.spec.includeDirs ?? build?.includeDirs ?? [];
  const sources =
    capture?.spec.sources ??
    build?.sources ??
    (await files(root)).filter((p) => /\.(sv|v|svh|vh)$/.test(p));
  const index = await sourceIndex(root, sources, dirs);
  const changedList = lists.find((e) => changed.includes(e.path))?.path;
  const affected = impact(
    index,
    changedList
      ? [...sources, ...changed.filter((p) => !lists.some((e) => e.path === p))]
      : changed,
  );
  const items = index.inventory.slice(offset, offset + limit).map((f) => ({
    path: f.file,
    sha256: f.sha256,
    affected: affected.chains.has(f.file),
    ...(affected.chains.has(f.file)
      ? {
          impactPath: changedList
            ? [changedList, f.file]
            : affected.chains.get(f.file).slice(0, 12),
        }
      : {}),
    modules: f.modules.slice(0, 32).map((x) => x.name),
    moduleLines: f.modules.slice(0, 32).map((x) => x.line),
    packages: f.packages.slice(0, 32).map((x) => x.name),
    packageLines: f.packages.slice(0, 32).map((x) => x.line),
    dependencies: f.dependencies.slice(0, 16),
    unresolved: f.missing.slice(0, 16),
    truncated:
      (affected.chains.get(f.file)?.length ?? 0) > 12 ||
      f.modules.length > 32 ||
      f.packages.length > 32 ||
      f.dependencies.length > 16 ||
      f.missing.length > 16,
    conditional: f.conditional,
  }));
  const result = {
    scope:
      "Static Verilog index. Confirm inferred dependencies and conditional branches with a real build.",
    build: await buildContext(root, path),
    ...(lists.length
      ? {
          filelists: lists,
          includeDirs: dirs,
          defines: capture?.spec.data.defines ?? build?.defines,
        }
      : {}),
    items,
    total: sources.length,
    nextOffset: offset + limit < sources.length ? offset + limit : null,
    affectedCount: affected.files.length,
    outsideScope: affected.outsideScope,
    duplicateDefinitions: index.duplicates.slice(0, 16),
    unresolvedCount: index.inventory.reduce(
      (sum, f) => sum + f.missing.length,
      0,
    ),
  };
  if (capture) {
    const { tests, spec, sha256, probeHash, experiments } = capture;
    result.contract = {
      sha256,
      top: spec.data.top,
      includeDirs: spec.includeDirs,
      defines: spec.data.defines ?? {},
      inputs: spec.inputs,
      outputs: spec.outputs,
      clock: spec.clock,
      reset: spec.data.reset ?? null,
      events: Object.keys(spec.events),
      watch: spec.watch,
      cases: tests.length,
      samples: tests.reduce((s, c) => s + c.steps.length, 0),
      examples: tests
        .slice(0, 3)
        .map((t) => ({ key: t.key, first: t.steps[0] })),
      tools: [
        "iverilog",
        "vvp",
        ...(spec.modeling ? ["yosys"] : []),
        ...(spec.data.physical ? ["sta"] : []),
        ...(spec.data.physical?.placement ? ["openroad"] : []),
      ],
      formalDepth: spec.data.formal?.depth ?? null,
      probes: spec.data.probes
        ? {
            path: spec.data.probes,
            sha256: probeHash,
            remaining: 32 - experiments.length,
          }
        : null,
    };
  }
  return result;
}

// Trace concrete driver cells in the flattened pre-optimization Yosys graph.
// Traversing a register crosses a clock boundary. A fan-in edge is a possible
// dependency, not proof of which assignment produced a wrong value.
export function cone(netlist, top, signal) {
  const m = netlist.modules?.[top];
  if (!m?.ports?.[signal]) return null;
  const edges = new Map(),
    names = new Map();
  for (const [name, n] of Object.entries(m.netnames))
    if (!n.hide_name)
      for (const bit of n.bits) {
        if (typeof bit === "number" && !names.has(bit)) names.set(bit, name);
      }
  for (const [key, c] of Object.entries(m.cells)) {
    const input = [],
      output = [];
    for (const [pin, bits] of Object.entries(c.connections)) {
      const dir = c.port_directions?.[pin];
      if (dir === "input") input.push(...bits);
      if (dir === "output") output.push(...bits);
    }
    for (const bit of output)
      if (typeof bit === "number") edges.set(bit, { key, c, input });
  }
  const queue = m.ports[signal].bits.map((bit) => ({
    bit,
    distance: 0,
    edgesBack: 0,
  }));
  const seen = new Set(),
    drivers = [];
  for (let i = 0; i < queue.length && drivers.length < 32 && i < 4096; i++) {
    const { bit, distance, edgesBack } = queue[i],
      edge = edges.get(bit);
    if (!edge || seen.has(edge.key)) continue;
    seen.add(edge.key);
    const { c, input } = edge;
    const reg = /dff|latch|mem/i.test(c.type);
    const locations = [
      ...String(c.attributes?.src ?? "").matchAll(
        /(?:^|\|)([^|:]+):(\d+)\.\d+/g,
      ),
    ].map((m) => ({ path: m[1], line: Number(m[2]) }));
    drivers.push({
      signal: names.get(bit) ?? null,
      cell: c.type,
      distance,
      edgesBack,
      register: reg,
      locations: locations.slice(0, 4),
      inputs: [
        ...new Set(input.map((b) => names.get(b)).filter(Boolean)),
      ].slice(0, 12),
    });
    if (distance < 12)
      for (const b of input)
        if (typeof b === "number" && queue.length < 4096)
          queue.push({
            bit: b,
            distance: distance + 1,
            edgesBack: edgesBack + Number(reg),
          });
  }
  return {
    signal,
    drivers,
    bounded: true,
    scope: "Possible fan-in of a failing pin, up to 12 levels and 32 cells.",
  };
}
