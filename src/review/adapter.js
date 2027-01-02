import { appendFile, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { execute } from "../design/process.js";
import { identity, hash } from "../design/store.js";
import { readSpec, requireThat } from "./spec.js";
import { sourceIndex, cone } from "./repository.js";
import { testbench, iverilogArgs, samples, diagnostics } from "./simulation.js";
import { elaborate, prove, measure, place } from "./analysis.js";

export const reportFile = "out/review.json";
export function toolsFor(spec) {
  return [
    ["iverilog", ["-V"]],
    ["vvp", ["-V"]],
    ...(spec.modeling ? [["yosys", ["-V"]]] : []),
    ...(spec.data.physical ? [["sta", ["-version"]]] : []),
    ...(spec.data.physical?.placement ? [["openroad", ["-version"]]] : []),
  ];
}
export async function reviewTools(task, root) {
  return toolsFor((await readSpec(root, task.options.spec)).spec);
}

function runner(task, context, report) {
  const { workspace, signal, owners, log } = context;
  const deadline = Date.now() + (task.definition.timeoutMs ?? 60000);
  return async (stage, command, args, outputs = []) => {
    const pinned = task.tools.find((t) => t.command === command);
    requireThat(pinned?.available, "missing tool " + command);
    const path = join(workspace, "out", stage + ".log");
    const timeoutMs = deadline - Date.now();
    requireThat(timeoutMs > 0, "review timeout");
    const result = await execute(pinned.path, args, {
      cwd: workspace,
      signal,
      owners,
      log: path,
      timeoutMs,
      capture: outputs.map((f) => ({
        path: join(workspace, f),
        limit: 16 * 1048576,
      })),
    });
    const text = await readFile(path, "utf8");
    report.stages.push({
      stage,
      ok: result.ok,
      code: result.code,
      reason: result.reason,
      log: "out/" + stage + ".log",
    });
    const findings = diagnostics(text, stage, 33);
    if (findings.length > 32) report.truncatedStages.push(stage);
    report.diagnostics.push(...findings.slice(0, 32));
    if (log)
      await appendFile(
        log,
        "[review " +
          stage +
          "] " +
          (result.ok ? "completed" : result.reason || "failed") +
          "\n" +
          text.slice(-2048) +
          "\n",
      );
    if (!result.ok && result.reason)
      throw new Error(stage + ": " + result.reason);
    return { ...result, text };
  };
}

function summary(report) {
  const suggestions = [];
  const first = report.simulation?.first;
  const check = (stage, v) => {
    if (v && v.verdict !== "pass")
      suggestions.push({
        stage,
        advice: v.reason ?? "Review the recorded evidence before a new run.",
      });
  };
  if (report.compilation?.verdict !== "pass")
    suggestions.push({
      stage: "compile",
      advice:
        "Inspect the first compiler error and missing definitions. Check source order and dependencies before editing.",
    });
  if (first)
    suggestions.push({
      stage: "simulation",
      advice:
        "Compare the first divergent pin and inputs with the preceding cycles. Inspect its driver and test a nearby boundary.",
      sample: first.sample,
      signal: first.signal,
      case: first.case,
      events: first.events,
    });
  else check("simulation", report.simulation);
  if (report.formal?.verdict === "fail")
    suggestions.push({
      stage: "formal",
      advice:
        "Replay the symbolic input trace as a directed case. Check reset and observation phase before accepting a repair.",
    });
  else check("formal", report.formal);
  check("synthesis", report.synthesis);
  if (report.physical?.violated?.length) {
    const advice = {
      minSlackNs:
        "Inspect the reported startpoint, endpoint, path and setup/hold slack before changing logic depth or pipelining.",
      maxArea:
        "Inspect the mapped cell histogram for replicated logic, oversized arithmetic or registers.",
      maxPowerW:
        "Check load and switching assumptions, then examine the mapped high-activity logic.",
    };
    for (const limit of report.physical.violated)
      suggestions.push({ stage: "physical", limit, advice: advice[limit] });
  } else check("physical", report.physical);
  if (report.placement?.violated?.length)
    suggestions.push({
      stage: "placement",
      advice:
        "Inspect cell utilization, floorplan area, placement violations, pin distances and the estimated critical path before moving logic or changing the core.",
    });
  else check("placement", report.placement);
  return suggestions;
}
function failureText(r) {
  const first = r.simulation?.first;
  if (first)
    return (
      "Mismatch cycle=" +
      first.step +
      " expected " +
      first.signal +
      "=" +
      first.expected +
      " actual=" +
      first.actual +
      " in " +
      first.case
    );
  if (r.error) return r.error;
  if (r.compilation?.verdict === "fail")
    return (
      r.diagnostics.find((d) => d.category !== "warning")?.message ??
      r.compilation.reason ??
      "Compilation failed"
    );
  if (r.formal?.verdict === "fail")
    return "Proof failed. Inspect the counterexample.";
  return r.suggestions[0]?.advice ?? "Incomplete RTL review";
}

export async function executeReview(task, context) {
  const { workspace } = context,
    path = (p) => join(workspace, p);
  const { spec, inputs, tests, sha256, experiments } = await readSpec(
    workspace,
    task.definition.options.spec,
  );
  requireThat(
    inputs.length === task.inputs.length &&
      inputs.every((p) => task.inputs.some((f) => f.path === p)),
    "captured inputs differ from spec",
  );
  const report = {
    format: "chipsim-rtl-report",
    version: 1,
    task: task.task,
    spec: sha256,
    top: spec.data.top,
    controls: Object.keys(spec.inputs).filter(
      (n) => spec.inputs[n] === 1 && n !== spec.data.reset?.port,
    ),
    stages: [],
    diagnostics: [],
    truncatedStages: [],
    sources: Object.fromEntries(
      task.inputs
        .filter((f) => spec.sources.includes(f.path))
        .map((f) => [f.path, f.sha256]),
    ),
    suite: tests.map((t) => ({ key: t.key, sha256: t.sha256 })),
    probes: experiments.map((c) => identity(c)),
    probeSha256:
      task.inputs.find((f) => f.path === spec.data.probes)?.sha256 ?? null,
    probeFile: spec.data.probes ?? null,
    configuration: identity({
      spec: sha256,
      definition: task.definition,
      sources: spec.sources,
      includeDirs: spec.includeDirs,
      defines: spec.flags,
      runtime: task.runtime,
      tools: task.tools,
      dependencies: task.dependencies,
      fixed: task.inputs.filter(
        (f) => !spec.sources.includes(f.path) && f.path !== spec.data.probes,
      ),
    }),
  };
  const checks = [
    "compilation",
    "simulation",
    ...(spec.modeling ? ["synthesis"] : []),
    ...(spec.data.formal ? ["formal"] : []),
    ...(spec.data.physical ? ["physical"] : []),
    ...(spec.data.physical?.placement ? ["placement"] : []),
  ];
  const run = runner(task, context, report);
  await mkdir(path("out"));
  await mkdir(path("review-work"));
  try {
    const index = await sourceIndex(workspace, spec.sources, spec.includeDirs);
    const { inventory } = index;
    report.dependencies = inventory.map((i) => ({
      file: i.file,
      dependencies: i.dependencies,
      missing: i.missing,
      conditional: i.conditional,
    }));
    const observed = new Set([...spec.watch, ...Object.keys(spec.outputs)]);
    report.observedAssignments = inventory
      .flatMap((file) =>
        file.drivers.filter(
          (d) => d.module === spec.data.top && observed.has(d.signal),
        ),
      )
      .slice(0, 256);
    const bench = testbench(spec, tests);
    await writeFile(path("review-work/bench.sv"), bench);
    report.benchSha256 = hash(bench);
    const built = await run("compile", "iverilog", iverilogArgs(spec), [
      "review-work/sim",
    ]);
    const incompatible =
      /port .*expects \d+ bit(?:\(s\)|s)?[, ]|dangling input port|implicit definition of wire|(?:pruning|padding) \d+ high bits/i.test(
        built.text,
      );
    report.compilation = {
      verdict: built.ok && !incompatible ? "pass" : "fail",
      ...(incompatible ? { reason: "Port connection or width mismatch" } : {}),
    };
    if (report.compilation.verdict === "pass") {
      const simulated = await run(
        "simulate",
        "vvp",
        ["review-work/sim"],
        ["review-work/samples.txt", "out/review.vcd"],
      );
      if (simulated.ok) {
        const result = await samples(workspace, spec, tests);
        const trace =
          result.trace.map((row) => JSON.stringify(row)).join("\n") + "\n";
        requireThat(
          Buffer.byteLength(trace) <= 32 * 1048576,
          "sample trace exceeds 32 MiB",
        );
        await writeFile(path("out/samples.jsonl"), trace);
        report.simulation = result.report;
        if (result.report.first) {
          const signal = result.report.first.signal;
          report.assignments = inventory
            .flatMap((e) =>
              e.drivers.filter(
                (d) => d.module === spec.data.top && d.signal === signal,
              ),
            )
            .slice(0, 16);
        }
      } else
        report.simulation = {
          verdict: "fail",
          reason: "Simulator terminated with an error",
        };
    }
    if (spec.modeling && built.ok) {
      const { netlist, report: status } = await elaborate(spec, run, workspace);
      report.synthesis = status;
      if (netlist) {
        if (spec.data.formal)
          report.formal = await prove(spec, netlist, run, workspace);
        const frame = report.formal?.frames?.find((f) => f.failed);
        const signal =
          report.simulation?.first?.signal ??
          (frame &&
            Object.keys(frame.expected).find(
              (n) => frame.expected[n] !== frame.actual[n],
            ));
        if (signal) {
          report.cone = cone(netlist, spec.data.top, signal);
          report.assignments ??= inventory
            .flatMap((e) =>
              e.drivers.filter(
                (d) => d.module === spec.data.top && d.signal === signal,
              ),
            )
            .slice(0, 16);
        }
        if (spec.data.physical)
          report.physical = await measure(spec, run, workspace);
        if (spec.data.physical?.placement)
          report.placement = await place(spec, run, workspace);
      }
    }
  } catch (e) {
    report.error = String(e.message).slice(0, 512);
  } finally {
    await rm(path("review-work"), { recursive: true, force: true });
  }
  for (const key of checks)
    report[key] ??= {
      verdict: "inconclusive",
      reason: report.error ?? "Prerequisite did not complete",
    };
  report.verdict = checks.some((k) => report[k].verdict === "fail")
    ? "fail"
    : report.error || checks.some((k) => report[k].verdict !== "pass")
      ? "inconclusive"
      : "pass";
  report.suggestions = summary(report);
  const data = JSON.stringify(report);
  requireThat(Buffer.byteLength(data) <= 8 * 1048576, "report exceeds 8 MiB");
  await writeFile(path(reportFile), data + "\n");
  const ok = report.verdict === "pass";
  const diagnostic = ok ? undefined : failureText(report);
  if (context.log)
    await appendFile(
      context.log,
      diagnostic
        ? diagnostic + "\n"
        : "All requested RTL review checks passed.\n",
    );
  return {
    ok,
    code: ok ? 0 : 1,
    reason: ok ? null : context.signal?.aborted ? "cancelled" : diagnostic,
    diagnostic,
    nativeResult: report,
    reportSha256: hash(data + "\n"),
  };
}

export function reviewChecks(execution) {
  const r = execution.nativeResult;
  function check(name, subject, scope, evidence) {
    return {
      name,
      verdict: subject?.verdict ?? "inconclusive",
      scope,
      assumptions: [],
      evidence: [reportFile, ...evidence],
    };
  }
  const out = [
    check("rtl-review", r, "All configured RTL checks on captured inputs", []),
    check(
      "compilation",
      r?.compilation,
      "Icarus Verilog compilation and connection checks",
      ["out/compile.log"],
    ),
    check(
      "simulation",
      r?.simulation,
      "Generated and fixed sample sequences, post-edge for clocked designs",
      ["out/samples.jsonl", "out/review.vcd"],
    ),
  ];
  if (r?.synthesis)
    out.push(
      check(
        "synthesis",
        r.synthesis,
        r.synthesis.scope ?? "Structural synthesis",
        ["out/logic.json", "out/generic.json"],
      ),
    );
  if (r?.formal)
    out.push(
      check("formal", r.formal, r.formal.scope ?? "RTL equivalence", [
        "out/formal.log",
        "out/property.sv",
        "out/counterexample.json",
      ]),
    );
  if (r?.physical)
    out.push(
      check(
        "physical",
        r.physical,
        r.physical.scope ?? "Mapped design limits",
        ["out/timing.log", "out/stat.json", "out/mapped.v"],
      ),
    );
  if (r?.placement)
    out.push(
      check(
        "placement",
        r.placement,
        r.placement.scope ?? "OpenROAD placement checks",
        ["out/placement.log", "out/placement.json", "out/placed.def"],
      ),
    );
  return out;
}
