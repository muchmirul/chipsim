import { join } from "node:path";
import { mkdir, writeFile, rm } from "node:fs/promises";
import { readBounded } from "../agent/io.js";
import { readWaveform } from "../hdl/io.js";
import { limits as waveformLimits } from "../hdl/vcd.js";
import { assessEdges, validateEdgeWindows } from "./replay-timing.js";
import { execute } from "./process.js";
import { parseXunit } from "./xunit.js";
import { hash, localPath } from "./store.js";
import { problem } from "../workbench/files.js";

const identifier = /^[A-Za-z_][\w$]{0,127}$/;
const timestamp = /^(0|[1-9]\d{0,39})$/;
const digest = /^[a-f0-9]{64}$/;
const sourcePath = /^[A-Za-z0-9_][A-Za-z0-9_./-]*\.(v|sv)$/;
const classes = ["rtl", "functional-gate", "model"];

export function validateReplay(task) {
  if (!["gate-replay", "replay-check"].includes(task.adapter)) return;
  const o = task.options || {};
  const check = o.assessment;
  if (
    !check ||
    !Array.isArray(check.cases) ||
    !check.cases.length ||
    check.cases.length > 1024 ||
    check.cases.some(
      (id) => typeof id !== "string" || !id.trim() || id.length > 128,
    ) ||
    new Set(check.cases).size !== check.cases.length
  )
    throw Error("Replay requires 1–1024 unique required case IDs");
  if (
    !Array.isArray(check.samples) ||
    !check.samples.length ||
    check.samples.length > 512
  )
    throw Error("Replay requires 1–512 declared waveform witnesses");
  for (const sample of check.samples) {
    if (
      !check.cases.includes(sample.case) ||
      typeof sample.signal !== "string" ||
      !sample.signal ||
      sample.signal.length > 512 ||
      !timestamp.test(sample.time) ||
      typeof sample.time !== "string" ||
      !/^[01XZ]+$/.test(sample.expected) ||
      typeof sample.expected !== "string" ||
      sample.expected.length > 4096
    )
      throw Error(
        "Witness requires case, exact timestamp, fully qualified signal and expected four-state bits",
      );
  }
  if (
    check.cases.some(
      (id) => !check.samples.some((sample) => sample.case === id),
    )
  )
    throw Error("Every required case needs a witness");
  validateEdgeWindows(check.edges ?? [], check.cases);
  localPath(check.waveform);
  localPath(check.xunit);
  if (!check.waveform.endsWith(".vcd") || !check.xunit.endsWith(".xml"))
    throw Error("Replay assessment requires a VCD and xUnit XML");
  if (task.adapter === "replay-check") {
    if (!classes.includes(o.evidenceClass))
      throw Error("Declare the recorded evidence class");
    return;
  }
  if (
    Object.keys(o).some(
      (key) =>
        !["netlist", "top", "testbench", "sources", "assessment"].includes(key),
    )
  )
    throw problem(
      "UNSUPPORTED_REPLAY_OPTION",
      "Gate replay accepts only functional Icarus options",
    );
  if (
    !identifier.test(o.top) ||
    !identifier.test(o.testbench) ||
    o.top === o.testbench ||
    !sourcePath.test(o.netlist) ||
    !Array.isArray(o.sources) ||
    !o.sources.length ||
    o.sources.length > 128 ||
    task.tool ||
    o.command ||
    task.needs?.length ||
    task.bindings?.length
  )
    throw Error(
      "Gate replay requires explicit DUT/testbench tops, a bound mapped netlist and fixed sources, with no producer tasks or tool override",
    );
  if (!task.inputBindings?.some(({ path }) => path === o.netlist))
    throw Error("Gate replay netlist must come from a pinned input binding");
  const paths = new Set([o.netlist]);
  for (const source of o.sources) {
    if (
      !source ||
      !sourcePath.test(source.path) ||
      !digest.test(source.sha256) ||
      paths.has(source.path)
    )
      throw Error(
        "Gate replay sources require unique HDL paths and reviewed SHA-256 pins",
      );
    localPath(source.path);
    paths.add(source.path);
  }
  if (
    [check.waveform, check.xunit].some(
      (path) =>
        !path.startsWith("out/") ||
        !task.outputs?.some(
          (output) => output.path === path && output.required !== false,
        ),
    )
  )
    throw Error(
      "Gate replay requires declared VCD and xUnit outputs under out/",
    );
}

export async function requireMappedTop(store, payload, top) {
  const contents = await readBounded(
    store.blobPath(payload.sha256),
    64 * 1048576,
  );
  if (hash(contents) !== payload.sha256)
    throw problem(
      "INPUT_DIGEST_MISMATCH",
      "Netlist bytes changed during inspection",
    );
  // Ignore normal comments and quoted strings when checking the module declaration.
  const code = contents
    .toString("utf8")
    .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:[^"\\]|\\.)*"/g, " ");
  const declarations = code.matchAll(
    /(?:^|[\s;])module\s+(?:(?:automatic|static)\s+)?([A-Za-z_][\w$]*)(?=[\s#(;])/g,
  );
  for (const match of declarations) if (match[1] === top) return;
  throw problem(
    "NETLIST_IDENTITY_MISMATCH",
    "Expected top module declaration is absent",
    { top },
  );
}

export async function verifyReplayInputs(task, inputs, store) {
  if (task.adapter !== "gate-replay") return;
  const { netlist, top, sources } = task.options;
  const captured = inputs.find((input) => input.path === netlist);
  const record = await store.get(captured.binding, "input-binding");
  if (record.kind !== "mapped-netlist" || record.top !== top)
    throw problem(
      "NETLIST_IDENTITY_MISMATCH",
      "Mapped netlist binding top or kind differs from the target",
    );
  await requireMappedTop(store, record.payload, top);
  for (const source of sources)
    if (
      inputs.find((input) => input.path === source.path)?.sha256 !==
      source.sha256
    )
      throw problem(
        "INPUT_DIGEST_MISMATCH",
        "Replay source differs from its reviewed digest",
        { path: source.path },
      );
}

export async function checkReplay(workspace, options, execution) {
  const { assessment, evidenceClass = "functional-gate" } = options;
  const {
    cases: expectedCases,
    xunit,
    waveform,
    samples,
    edges = [],
  } = assessment;
  const result = {
    expectedCases,
    cases: [],
    requiredMissing: [...expectedCases],
    witnesses: [],
    edgeWindows: [],
    verdict: "inconclusive",
    evidenceClass,
    diagnostics: [],
  };
  try {
    result.cases = parseXunit(
      (await readBounded(join(workspace, xunit), 1048576)).toString("utf8"),
    );
    result.requiredMissing = expectedCases.filter(
      (id) => !result.cases.some((entry) => entry.name === id),
    );
  } catch (error) {
    result.diagnostics.push("xUnit unavailable or malformed: " + error.message);
  }
  try {
    const wave = await readWaveform(join(workspace, waveform));
    result.timescale = wave.timescale;
    result.semantics = wave.semantics;
    result.edgeWindows = edges.map((window) => assessEdges(wave, window));
    const eventAt = new Map(wave.events.map((entry, i) => [entry.time, i]));
    const widths = new Map(wave.signals.map(({ id, width }) => [id, width]));
    result.witnesses = samples.map((sample) => {
      const at = eventAt.get(sample.time);
      const width = widths.get(sample.signal);
      let observed = null;
      if (at !== undefined && width === sample.expected.length)
        for (let i = at; i >= 0; i--)
          if (Object.hasOwn(wave.events[i].changes, sample.signal)) {
            observed = wave.events[i].changes[sample.signal];
            break;
          }
      return {
        ...sample,
        observed,
        observation: "direct",
        verdict:
          observed === null
            ? "inconclusive"
            : observed === sample.expected
              ? "pass"
              : "fail",
      };
    });
  } catch (error) {
    result.diagnostics.push(
      "Waveform unavailable or malformed: " + error.message,
    );
  }
  const names = result.cases.map(({ name }) => name);
  const exactCases =
    names.length === expectedCases.length &&
    !result.requiredMissing.length &&
    new Set(names).size === names.length &&
    names.every((name) => expectedCases.includes(name));
  const invalidCases =
    names.some((name) => !expectedCases.includes(name)) ||
    new Set(names).size !== names.length;
  if (invalidCases)
    result.diagnostics.push("Duplicate, unexpected or malformed case ID");
  const witnesses = [...result.witnesses, ...result.edgeWindows];
  const complete =
    witnesses.length === samples.length + edges.length &&
    witnesses.every(({ verdict }) => verdict !== "inconclusive");
  const completedFailedCase =
    !invalidCases &&
    result.cases.some(({ name, verdict }) => {
      if (verdict !== "fail") return false;
      const expected = [...samples, ...edges].filter(
        (sample) => sample.case === name,
      );
      const recorded = witnesses.filter((witness) => witness.case === name);
      return (
        recorded.length === expected.length &&
        recorded.every((witness) => witness.verdict !== "inconclusive")
      );
    });
  if (
    completedFailedCase ||
    (exactCases &&
      complete &&
      result.cases.every(({ verdict }) => verdict !== "inconclusive") &&
      witnesses.some(({ verdict }) => verdict === "fail"))
  )
    result.verdict = "fail";
  else if (
    execution.ok &&
    exactCases &&
    complete &&
    result.cases.every(({ verdict }) => verdict === "pass") &&
    witnesses.every(({ verdict }) => verdict === "pass")
  )
    result.verdict = "pass";
  return result;
}

function replayMarkdown(result) {
  const markdown = (value) =>
    String(value)
      .replace(/[\r\n|]/g, " ")
      .replace(
        /[&<>]/g,
        (part) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
          })[part],
      )
      .replaceAll("[", "\\[");
  const observed = new Map(
    result.cases.map(({ name, verdict }) => [name, verdict]),
  );
  return [
    "# Replay assessment",
    "",
    `Evidence class **${result.evidenceClass}**. Verdict **${result.verdict}**.`,
    "",
    "| Required case | Recorded xUnit verdict |",
    "| --- | --- |",
    ...result.expectedCases.map(
      (name) => `| ${markdown(name)} | ${observed.get(name) ?? "Missing"} |`,
    ),
    "",
    "Open the captured plan through ChipSim evidence to recover the source pins and tool identities.",
    "Use the accompanying replay-assessment.json for observed and expected values, recorded edge windows and diagnostics.",
    "",
  ].join("\n");
}

export async function executeReplay(task, context) {
  const options = task.definition.options;
  const { workspace } = context;
  const out = join(workspace, "out");
  await mkdir(out, { recursive: true });
  let process = { ok: true };
  const gate = task.definition.adapter === "gate-replay";
  if (gate) {
    const { netlist, testbench, sources } = options;
    const timeoutMs = task.definition.timeoutMs ?? 120000;
    const invoke = (tool, args, timeout, capture) =>
      execute(tool.path, args, {
        ...context,
        cwd: workspace,
        timeoutMs: timeout,
        capture,
      });
    const binary = join(out, "replay.vvp");
    const started = Date.now();
    try {
      process = await invoke(
        task.tools[0],
        [
          "-g2012",
          "-DGL_TEST",
          "-s",
          testbench,
          "-o",
          binary,
          ...sources.map(({ path }) => "./" + path),
          "./" + netlist,
        ],
        timeoutMs,
      );
      if (process.ok)
        process = await invoke(
          task.tools[1],
          [binary],
          Math.max(1, timeoutMs - (Date.now() - started)),
          [
            {
              path: join(workspace, options.assessment.waveform),
              limit: waveformLimits.bytes,
            },
            { path: join(workspace, options.assessment.xunit), limit: 1048576 },
          ],
        );
    } finally {
      await rm(binary, { force: true });
    }
  }
  const result = await checkReplay(workspace, options, process);
  await writeFile(
    join(out, "replay-assessment.json"),
    JSON.stringify(result, null, 2),
  );
  await writeFile(join(out, "replay.md"), replayMarkdown(result));
  return {
    ...process,
    ok: process.ok && result.verdict === "pass",
    assessment: result.verdict,
    reason:
      process.reason ||
      (result.verdict === "pass"
        ? null
        : "Replay assessment " + result.verdict),
  };
}
