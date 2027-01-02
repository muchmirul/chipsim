#!/usr/bin/env node
// Pack/install outside the checkout without fetching dependencies or launching
// a model provider. Exercise the public process contract agents actually use.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, readFile, writeFile, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
const run = promisify(execFile);
const root = new URL("../", import.meta.url).pathname;
const temporary = await mkdtemp(join(tmpdir(), "chipsim-install-"));
const packageFixture = await mkdtemp(
  join(root, "examples", "package-contents-test-"),
);
try {
  // Prove nested ignore rules apply beneath the explicit examples/ allowlist.
  // A normal sibling must be included, so exclusion cannot pass by skipping
  // the fixture's entire parent directory.
  await writeFile(
    join(packageFixture, "source-marker.txt"),
    "packaging fixture\n",
  );
  for (const name of [
    ".chipsim",
    ".chipsim-agent",
    "node_modules",
    "__pycache__",
  ]) {
    await mkdir(join(packageFixture, "nested", name), { recursive: true });
    await writeFile(
      join(packageFixture, "nested", name, "private-artifact.bin"),
      "not distributable\n",
    );
  }
  const prefix = join(temporary, "installed"),
    cwd = join(temporary, "external project");
  await mkdir(cwd);
  const packed = await run(
    "npm",
    ["pack", "--ignore-scripts", "--json", "--pack-destination", temporary],
    { cwd: root, maxBuffer: 8 * 1048576 },
  );
  const [pack] = JSON.parse(packed.stdout);
  assert.ok(
    !pack.files.some((file) => /\.pdf$/i.test(file.path)),
    "Vendor PDFs must never be packaged",
  );
  assert.ok(
    !pack.files.some((file) => /\.sources\.json$/i.test(file.path)),
    "Extracted manuals must never be packaged",
  );
  assert.ok(
    pack.files.some((file) => file.path.endsWith("/source-marker.txt")),
  );
  for (const path of [
    "LICENSE",
    "ACKNOWLEDGMENTS.md",
    "THIRD_PARTY_NOTICES.md",
    "LICENSES/CC0-1.0.txt",
    "LICENSES/CC-BY-ND-4.0.txt",
    "docs/LICENSING.md",
    "docs/RTL_REVIEW.md",
    "docs/RTL_COMPARISON.md",
    "src/review/adapter.js",
    "src/evaluation/cli.js",
    "examples/rtl-review/review.json",
    "examples/rtl-review-fifo/queue.sv",
    "docs/PROGRESSIVE_RL.md",
    "extensions/rl/progressive/solver.ts",
    "extensions/rl/progressive/runtime.mjs",
    "extensions/rl/progressive_main.py",
    "docs/licensing/software.json",
    "docs/licensing/reference-documents.json",
    "docs/licensing/release-findings.json",
    "extensions/hdl-debug/NOTICE",
    "scripts/verify-licenses.mjs",
    "src/agent/commands.js",
    "extensions/chipsim.ts",
    "src/integrations/extension.js",
    "src/integrations/process.js",
    "src/design/commands.js",
    "src/design/contracts.js",
    "src/design/guide.js",
    "src/design/physical.js",
    "scripts/design-klayout.py",
    "docs/AGENT_EXTENSIONS.md",
    "docs/AGENT_QUICKSTART.md",
    "docs/EVOLUTION_OBJECTIVES.md",
    "src/agent/activity.js",
    "src/agent/work.js",
    "src/tui/work-panel.js",
    "docs/AGENT_CONTROL.md",
    "docs/AGENT_WORK.md",
    "examples/evolution/README.md",
    "examples/evolution/run.py",
    "examples/evolution/search.py",
    "examples/evolution/evaluator.py",
    "examples/evolution/benchmarks.py",
    "examples/evolution/report.py",
    "examples/evolution/command.py",
    "examples/evolution/definitions.py",
    "examples/evolution/feedback.py",
    "examples/evolution/workflow.py",
    "examples/evolution/custom.py",
    "examples/evolution/verification.py",
    "examples/evolution/reproduce.py",
    "examples/evolution/replay_score.py",
    "examples/evolution/counter.benchmark.json",
    "examples/evolution/alu8.benchmark.json",
    "examples/evolution/alu8/reference.sv",
    "examples/evolution/custom-counter/benchmark.json",
    "src/evolution/cli.js",
    "src/evolution/project-info.mjs",
    "docs/EVOLUTION.md",
    "examples/evolution/alu8/benchmark.py",
    "examples/evolution/alu8/alu.sv",
    "examples/evolution/alu8/shared-adder.sv",
    "examples/evolution/alu8/trusted/alu_tb.sv",
    "examples/evolution/alu8/trusted/oracle.py",
    "examples/evolution/alu8/trusted/score.py",
    "examples/evolution/alu8/trusted/cost.py",
    "examples/evolution/counter.sv",
    "examples/evolution/correct-counter.sv",
    "examples/evolution/trusted/counter_tb.sv",
    "examples/evolution/trusted/score.py",
    "examples/evolutionary-example/README.md",
    "examples/evolutionary-example/run.py",
    "examples/evolutionary-example/search.py",
    "examples/evolutionary-example/evaluator.py",
    "examples/evolutionary-example/support.py",
    "examples/evolutionary-example/workflow.py",
    "examples/evolutionary-example/lineage.py",
    "examples/evolutionary-example/project-workflow/README.md",
    "examples/evolutionary-example/project-workflow/workflow.json",
    "examples/evolutionary-example/project-workflow/template/chipsim.design.json",
    "examples/evolutionary-example/project-workflow/template/chipsim.lock.json",
    "examples/evolutionary-example/project-workflow/template/sim.project.json",
    "examples/evolutionary-example/project-workflow/template/counter.sv",
    "examples/evolutionary-example/project-workflow/template/counter_tb.sv",
    "examples/evolutionary-example/project-workflow/template/score.py",
    "examples/evolutionary-example/project-workflow/template/activity.py",
    "docs/EVOLUTION.md",
    "docs/CONNECTED_CIRCUITS.md",
    "docs/AGENT_CIRCUITS.md",
    "examples/connected-circuit/AGENTS.md",
    "examples/connected-circuit/chipsim.design.json",
    "examples/connected-circuit/chipsim.lock.json",
    "src/circuit/model.js",
    "src/circuit/relation.js",
    "src/circuit/bdd.js",
    "src/circuit/hdl.js",
    "src/circuit/import.js",
    "src/circuit/commands.js",
    "src/tui/circuit-panel.js",
    "examples/connected-circuit/swap.json",
    "examples/connected-circuit/load-hold.json",
    "examples/connected-circuit/counter-capture.json",
    "examples/evolutionary-example/counter/README.md",
    "examples/evolutionary-example/counter/EVOLUTION_EXAMPLE.md",
    "examples/evolutionary-example/saturating-adder/README.md",
    "examples/evolutionary-example/saturating-adder/EVOLUTION_EXAMPLE.md",
    "examples/evolutionary-example/saturating-adder/manual-mode.yaml",
    "examples/evolutionary-example/saturating-adder/evolved.sv",
    "examples/evolutionary-example/saturating-adder/demonstration.json",
    "examples/evolutionary-example/saturating-adder/saturating-adder.sv",
    "examples/evolutionary-example/saturating-adder/correct-saturating-adder.sv",
    "examples/evolutionary-example/saturating-adder/trusted/saturating_adder_tb.sv",
    "examples/evolutionary-example/saturating-adder/trusted/score.py",
    "examples/evolutionary-example/priority-encoder/README.md",
    "examples/evolutionary-example/priority-encoder/EVOLUTION_EXAMPLE.md",
    "examples/evolutionary-example/priority-encoder/manual-mode.yaml",
    "examples/evolutionary-example/priority-encoder/evolved.sv",
    "examples/evolutionary-example/priority-encoder/demonstration.json",
    "examples/evolutionary-example/priority-encoder/priority-encoder.sv",
    "examples/evolutionary-example/priority-encoder/correct-priority-encoder.sv",
    "examples/evolutionary-example/priority-encoder/trusted/priority_encoder_tb.sv",
    "examples/evolutionary-example/priority-encoder/trusted/score.py",
    "examples/evolutionary-example/counter/counter.sv",
    "examples/evolutionary-example/counter/correct-counter.sv",
    "examples/evolutionary-example/counter/trusted/counter_tb.sv",
    "examples/evolutionary-example/counter/trusted/score.py",
    "src/agent/context.js",
    "src/agent/program.js",
    "src/program/engine.js",
    "src/program/guides.js",
    "src/tui/program-panel.js",
    "src/tui/visual-panel.js",
    "src/tui/visual-render.js",
    "src/visualization/state-graph.js",
    "src/visualization/flow.js",
    "src/visualization/experiments.js",
    "src/tui/agent-monitor.js",
    "src/tui/activity-panel.js",
    "docs/AGENT_WORKFLOW.md",
    "docs/AGENT_PROJECT.md",
    "docs/DESIGN_INPUTS.md",
    "examples/design/minimal/counter.v",
    "examples/design/minimal/counter_tb.v",
    "examples/design/minimal/sim.project.json",
    "examples/design/minimal/chipsim.design.json",
    "examples/design/minimal/chipsim.lock.json",
    "examples/design/ready-valid-fifo/README.md",
    "examples/design/ready-valid-fifo/chipsim.design.json",
    "examples/design/ready-valid-fifo/chipsim.lock.json",
    "examples/design/ready-valid-fifo/sim.project.json",
    "examples/design/ready-valid-fifo/regression.project.json",
    "examples/design/ready-valid-fifo/netlist.project.json",
    "examples/design/ready-valid-fifo/rtl/rv_fifo.sv",
    "examples/design/ready-valid-fifo/tb/fifo_tb.sv",
    "examples/design/ready-valid-fifo/formal-wrapper.sv",
    "examples/design/ready-valid-fifo/equivalence.eqy",
    "examples/design/ready-valid-fifo/synth.ys",
    "examples/design/ready-valid-fifo/mutate.py",
    "src/hdl/debug/capture.js",
    "docs/CHANGELOG.md",
    "docs/VISUALIZATION.md",
    "docs/TUI.md",
    "docs/DEVELOPMENT.md",
    "docs/MODEL_FORMAT.md",
    "docs/PROGRAMMING.md",
    "docs/EXISTING_SIMULATORS.md",
    "docs/HDL.md",
    "docs/HDL_DEBUG.md",
    "extensions/hdl-debug/COPYING",
    "extensions/hdl-debug/README.md",
    "extensions/hdl-debug/iverilog/apply.py",
    "extensions/hdl-debug/iverilog/chipsim-debug.cc",
    "extensions/hdl-debug/ghdl/apply.py",
    "extensions/hdl-debug/ghdl/grt-chipsim.adb",
    "scripts/build-hdl-debug.sh",
    "src/hdl/debug/recording.js",
    "src/tui/debug-render.js",
    "examples/hdl/counter.sv",
    "examples/hdl/counter.vhdl",
    "src/hdl/vcd.js",
    "src/hdl/run.js",
    "src/hdl/environment.js",
    "src/tables/commands.js",
    "src/tables/csv.js",
    "src/tables/stimulus.js",
    "src/documents/extract-source.js",
    "docs/CSV_INPUTS.md",
    "examples/csv/registers.csv",
    "examples/csv/stimulus.csv",
    "docs/HDL_ENVIRONMENT.md",
    "examples/hdl/environment/baseline.project.json",
    "examples/hdl/environment/tb.sv",
    "scripts/hdl.mjs",
    "examples/hdl/upstream/adder.sv",
    "examples/hdl/upstream/adder.vhdl",
    "examples/hdl/upstream/provenance.json",
    "docs/references/catalog.json",
    "examples/esp32c6-gpio.chip",
    "examples/programs/catalog.json",
    "examples/programs/pio-transfer.chip",
    "examples/programs/tca9534-output.chip",
    "examples/programs/hc00-nand.chip",
    "AGENTS.md",
  ])
    assert.ok(
      pack.files.some((file) => file.path === path),
      `Package missing ${path}`,
    );
  assert.ok(
    !pack.files.some((file) =>
      /(?:^|\/)(?:node_modules|\.chipsim|\.chipsim-agent|__pycache__|tmp|test-results|\.git)\//.test(
        file.path,
      ),
    ),
  );
  assert.ok(
    !pack.files.some((file) =>
      /^(?:src\/ui\/|src\/documents\/(?:pdf|store)\.js$|scripts\/(?:build|serve)\.mjs$|(?:index|chipsim)\.html$|\.generated\/|playwright\.)/.test(
        file.path,
      ),
    ),
    "The installed package must contain only terminal interfaces and headless support tools",
  );
  await run(
    "npm",
    [
      "install",
      "--global",
      "--prefix",
      prefix,
      "--offline",
      "--ignore-scripts",
      "--omit=dev",
      "--no-audit",
      "--no-fund",
      join(temporary, pack.filename),
    ],
    { cwd, maxBuffer: 1048576 },
  );
  const binary = join(prefix, "bin/chipsim");
  const { debugFixture } = await import("../test/fixtures/hdl-debug.mjs");
  const recordingPath = join(cwd, "portable-debug.json");
  await writeFile(recordingPath, JSON.stringify(debugFixture(20)));
  for (const [columns, rows] of [
    [80, 24],
    [120, 40],
  ]) {
    const { stdout } = await run(
      binary,
      [
        "--hdl-debug",
        recordingPath,
        "--view",
        "debug",
        "--at-event",
        "3",
        "--snapshot",
        "--columns",
        String(columns),
        "--rows",
        String(rows),
      ],
      {
        cwd,
        env: {
          ...process.env,
          CHIPSIM_HDL_DEBUG_TOOLS: join(cwd, "no-simulator"),
        },
      },
    );
    for (const title of ["HDL SOURCE", "RTL HARDWARE", "SIGNALS"])
      assert.ok(stdout.includes(title + " · e3"));
  }
  await assert.rejects(
    run(
      binary,
      ["--hdl-debug", recordingPath, "--snapshot", "--at-event", "999"],
      { cwd },
    ),
    (error) => /outside the recording/.test(error.stderr),
  );
  for (const [view, tick, expected] of [
    ["states", "32", "Current: wait · Focus: wait"],
    ["flow", "2", "CAPTURE bit 0"],
    ["compare", "0", "No reference captured"],
  ]) {
    const result = await run(
      binary,
      [
        "--model",
        "pio",
        "--view",
        view,
        "--at",
        tick,
        "--snapshot",
        "--no-color",
      ],
      { cwd, maxBuffer: 1048576 },
    );
    assert.ok(
      result.stdout.includes(expected),
      "Installed visualization failed: " + view,
    );
  }
  const hdlInput = join(cwd, "external.vcd");
  await writeFile(
    hdlInput,
    "$timescale 1ns $end\n$var wire 1 a out $end\n$enddefinitions $end\n0a\n#5\n1a\n#10\n",
  );
  const hdlResult = JSON.parse(
    (
      await run(
        binary,
        ["hdl", "import", hdlInput, "--out", join(cwd, "hdl import")],
        { cwd },
      )
    ).stdout,
  );
  assert.equal(hdlResult.ok, true);
  await writeFile(
    join(cwd, "hdl-map.json"),
    JSON.stringify({ signals: [{ left: "out", right: "out" }] }),
  );
  const compared = JSON.parse(
    (
      await run(
        binary,
        [
          "hdl",
          "compare",
          hdlInput,
          hdlResult.artifacts.waveform,
          "--map",
          join(cwd, "hdl-map.json"),
        ],
        { cwd },
      )
    ).stdout,
  );
  assert.equal(compared.comparison.match, true);
  assert.match(
    (
      await run(binary, ["--vcd", hdlResult.artifacts.waveform, "--snapshot"], {
        cwd,
      })
    ).stdout,
    /HDL waveform replay/,
  );
  const cli = async (args) => {
    const result = await run(binary, ["agent", ...args], {
      cwd,
      maxBuffer: 2 * 1048576,
    });
    if (["work-start", "work-event"].includes(args[0]))
      assert.equal(
        result.stderr,
        "Deprecated agent activity writer; use your external goal controller for new sessions.\n",
      );
    else assert.equal(result.stderr, "");
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.format, "chipsim-agent-result");
    assert.equal(parsed.version, 1);
    assert.equal(parsed.ok, true);
    return parsed;
  };
  const help = await cli(["help"]);
  if (process.platform !== "win32") {
    const rl = JSON.parse((await run(binary, ["rl", "help"], { cwd })).stdout);
    assert.equal(rl.result.guide, help.connections.mcp.resources.rl);
    assert.equal(rl.result.task, "fifo-stall-v1");
    assert.match(
      await readFile(help.documentation["RL_ENVIRONMENT.md"], "utf8"),
      /chipsim rl demo/,
    );
  }
  const work = await cli([
    "work-start",
    cwd,
    "--goal",
    "Installed agent work",
    "--mode",
    "evolution",
  ]);
  const eventPath = join(cwd, "work-event.json");
  await writeFile(
    eventPath,
    JSON.stringify({
      kind: "candidate",
      candidate: "counter-1",
      status: "running",
      message: "Implementing counter",
    }),
  );
  await cli(["work-event", cwd, work.session.id, "--event", eventPath]);
  const workStatus = await cli([
    "work-status",
    cwd,
    "--session",
    work.session.id,
  ]);
  assert.equal(workStatus.candidates[0].id, "counter-1");
  for (const [columns, rows] of [
    [80, 24],
    [120, 40],
  ]) {
    const frame = await run(
      binary,
      [
        "--agent",
        cwd,
        "--snapshot",
        "--columns",
        String(columns),
        "--rows",
        String(rows),
      ],
      { cwd },
    );
    assert.match(frame.stdout, /Installed agent work/);
    assert.match(frame.stdout, /counter-1/);
    assert.equal(frame.stderr, "");
  }
  assert.deepEqual(help.designGuidance.command, ["design", "guide"]);
  const stdinCall = run(
    binary,
    ["workbench", "file_write", "--project", cwd, "--input", "-"],
    { cwd },
  );
  stdinCall.child.stdin.end(
    JSON.stringify({
      path: "connection-check.txt",
      text: "installed stdin JSON\n",
      expectedHash: null,
    }),
  );
  const stdinResult = JSON.parse((await stdinCall).stdout);
  assert.equal(stdinResult.ok, true);
  assert.equal(
    await readFile(join(cwd, "connection-check.txt"), "utf8"),
    "installed stdin JSON\n",
  );
  assert.equal(
    help.connections.cli.script,
    join(prefix, "lib/node_modules/chipsim/scripts/chipsim.mjs"),
  );
  assert.equal(
    help.connections.mcp.dependencyInstall.args.at(-1),
    join(prefix, "lib/node_modules/chipsim/extensions/mcp"),
  );
  for (const name of [
    "AGENT_CONNECTIONS.md",
    "WORKBENCH_MCP.md",
    "TINYTAPEOUT.md",
    "AGENT_EXTENSIONS.md",
  ])
    assert.ok((await readFile(help.documentation[name], "utf8")).length > 100);
  assert.ok(
    (await readFile(help.examples.programmable.guide, "utf8")).includes(
      "two finite control images",
    ),
  );
  for (const topic of ["programmable", "tinytapeout"]) {
    const guide = JSON.parse(
      (await run(binary, ["design", "guide", topic], { cwd })).stdout,
    ).guide;
    assert.ok(guide.recipe.minimumInputs.length);
    assert.equal(
      guide.documentation.connections,
      help.documentation["AGENT_CONNECTIONS.md"],
    );
  }
  const { createWorkbench } = await import(
    pathToFileURL(
      join(prefix, "lib/node_modules/chipsim/src/workbench/service.js"),
    ).href
  );
  const workbench = await createWorkbench(cwd);
  for (const [name, file] of [
    ["rtl-review", "RTL_REVIEW.md"],
    ["rtl-comparison", "RTL_COMPARISON.md"],
    ["progressive", "PROGRESSIVE_RL.md"],
  ])
    assert.equal(
      (await workbench.resource("chipsim://guide/" + name)).text,
      await readFile(help.documentation[file], "utf8"),
    );
  const projectCopy = join(temporary, "installed-rtl-review");
  const reviewGuide = JSON.parse(
    (await run(binary, ["design", "guide", "rtl-review"], { cwd })).stdout,
  ).guide;
  assert.equal(reviewGuide.recipe.example, help.examples.rtlReview.directory);
  assert.equal(
    reviewGuide.recipe.verificationExample,
    help.examples.rtlReview.fifoDirectory,
  );
  assert.equal(
    reviewGuide.documentation.rtlReview,
    help.documentation["RTL_REVIEW.md"],
  );
  await cp(help.examples.rtlReview.fifoDirectory, projectCopy, {
    recursive: true,
  });
  const context = await (
    await createWorkbench(projectCopy)
  ).call("review_context", { spec: "review.json" });
  assert.equal(context.result.contract.cases, 4);
  assert.ok(context.result.contract.events.includes("fullReplacement"));
  assert.equal(
    JSON.parse(
      (await run(binary, ["review-compare", "example"], { cwd })).stdout,
    ).suites.length,
    6,
  );
  const exercises = JSON.parse(
    (await run(binary, ["rl", "progressive", "list"], { cwd })).stdout,
  );
  assert.equal(exercises.result.trainingEligible, false);
  assert.equal(
    (await workbench.resource("chipsim://guide/connections")).text,
    await readFile(help.documentation["AGENT_CONNECTIONS.md"], "utf8"),
  );
  assert.match(
    await readFile(help.examples.rtlVerification.guide, "utf8"),
    /Negative control/,
  );
  const fifoGuide = JSON.parse(
    (await run(binary, ["design", "guide", "rtl"], { cwd })).stdout,
  );
  assert.equal(
    fifoGuide.guide.recipe.verificationExample,
    help.examples.rtlVerification.directory,
  );
  assert.match(
    await readFile(help.documentation["AGENT_QUICKSTART.md"], "utf8"),
    /A manual RTL improvement loop/,
  );
  assert.match(
    await readFile(help.documentation["AGENT_WORK.md"], "utf8"),
    /Live agent work/,
  );
  assert.match(
    await readFile(help.documentation["DESIGN_INPUTS.md"], "utf8"),
    /optional recipes/,
  );
  assert.match(
    await readFile(help.documentation["MODEL_FORMAT.md"], "utf8"),
    /schemaVersion/,
  );
  assert.equal((await cli(["doctor"])).pdfTools.length, 2);
  const installed = join(prefix, "lib/node_modules/chipsim");
  assert.equal(
    help.connections.startHere,
    join(installed, "docs/AGENT_GUIDE.md"),
  );
  assert.match(
    await readFile(help.connections.startHere, "utf8"),
    /Choose the workflow/,
  );
  for (const pilot of ["counter", "fifo"]) {
    const source = join(
      help.examples.leanHardware[pilot],
      "hardware/project.v",
    );
    assert.match(await readFile(source, "utf8"), /module tt_um_chipsim_/);
  }

  const evolutionList = JSON.parse(
    (await run(binary, ["evolution", "list"], { cwd })).stdout,
  );
  assert.equal(evolutionList.ok, true);
  assert.deepEqual(
    evolutionList.result.benchmarks.map((b) => b.id),
    ["counter", "alu8"],
  );
  const customEvolution = JSON.parse(
    (
      await run(
        binary,
        [
          "evolution",
          "validate",
          "--benchmark",
          join(installed, "examples/evolution/custom-counter/benchmark.json"),
        ],
        { cwd },
      )
    ).stdout,
  );
  assert.equal(customEvolution.result.valid, true);
  assert.match(
    (
      await run(
        binary,
        ["evolution", "describe", "--benchmark", "counter", "--format", "text"],
        { cwd },
      )
    ).stdout,
    /Rising-edge clock/,
  );
  const csvBank = JSON.parse(
    (
      await run(
        binary,
        [
          "table",
          "registers",
          join(installed, "examples/csv/registers.csv"),
          "--width",
          "32",
          "--priority",
          "after",
          "--name",
          "Installed CSR",
          "--out",
          join(cwd, "CSV bank"),
        ],
        { cwd },
      )
    ).stdout,
  );
  assert.equal(csvBank.ok, true);
  assert.ok(csvBank.checks.every((check) => check.passed));
  const csvStimulus = join(installed, "examples/csv/stimulus.csv");
  const csvConverted = JSON.parse(
    (
      await run(
        binary,
        [
          "table",
          "stimulus",
          csvStimulus,
          "--model",
          csvBank.artifacts["model.json"],
          "--out",
          join(cwd, "CSV inputs"),
        ],
        { cwd },
      )
    ).stdout,
  );
  assert.equal(csvConverted.ok, true);
  const csvSnapshot = await run(
    binary,
    [
      ...csvBank.tui.slice(1),
      "--inputs",
      csvStimulus,
      "--snapshot",
      "--view",
      "registers",
      "--at",
      "5",
      "--workspace",
      join(cwd, "CSV workspace"),
    ],
    { cwd },
  );
  assert.match(csvSnapshot.stdout, /CONTROL/);
  assert.doesNotMatch(csvSnapshot.stdout, /UNVERIFIED/);
  assert.equal(
    help.documentation["AGENT_CONTROL.md"],
    join(installed, "docs/AGENT_CONTROL.md"),
  );
  for (const name of [
    "AGENT_QUICKSTART.md",
    "EVOLUTION_OBJECTIVES.md",
    "HDL_DEBUG.md",
    "HDL_ENVIRONMENT.md",
    "EVOLUTION.md",
    "CONNECTED_CIRCUITS.md",
    "AGENT_CIRCUITS.md",
  ]) {
    assert.equal(help.documentation[name], join(installed, "docs", name));
    assert.ok((await readFile(help.documentation[name])).length > 100);
  }
  assert.equal(
    help.examples.evolution.guide,
    join(installed, "examples/evolutionary-example/README.md"),
  );
  const connectedCheck = JSON.parse(
    (
      await run(binary, ["circuit", "check", help.examples.circuit.swap], {
        cwd,
      })
    ).stdout,
  );
  assert.equal(connectedCheck.format, "chipsim-circuit-result");
  assert.equal(connectedCheck.coverage.status, "complete-scoped-proof");
  assert.equal(connectedCheck.coverage.assignments, "4");
  assert.equal(
    help.examples.circuit.guide,
    help.documentation["AGENT_CIRCUITS.md"],
  );
  assert.equal(
    help.examples.circuit.instructions,
    join(help.examples.circuit.directory, "AGENTS.md"),
  );
  assert.match(
    await readFile(help.examples.circuit.instructions, "utf8"),
    /old-state snapshot/,
  );
  const copiedCircuit = join(cwd, "managed circuit starter");
  await cp(help.examples.circuit.directory, copiedCircuit, { recursive: true });
  const managedCircuit = JSON.parse(
    (
      await run(
        binary,
        [
          "design",
          "run",
          "--project",
          copiedCircuit,
          "--target",
          "analyze",
          "--wait",
          "--timeout-ms",
          "20000",
        ],
        { cwd },
      )
    ).stdout,
  );
  assert.equal(managedCircuit.job.state, "completed");
  assert.equal(managedCircuit.job.ready, true);
  const connectedBuild = JSON.parse(
    (
      await run(
        binary,
        [
          "circuit",
          "build",
          help.examples.circuit.swap,
          "--out",
          join(cwd, "connected circuit"),
        ],
        { cwd },
      )
    ).stdout,
  );
  assert.equal(connectedBuild.ok, true);
  const connectedFrame = await run(
    binary,
    [
      "--circuit",
      connectedBuild.path,
      "--snapshot",
      "--columns",
      "80",
      "--rows",
      "24",
      "--workspace",
      join(cwd, "connected ui"),
    ],
    { cwd },
  );
  assert.match(connectedFrame.stdout, /CONNECTED STATE/);
  assert.match(connectedFrame.stdout, /ONE-STEP PROBE/);
  assert.equal(
    help.examples.evolution.runner,
    join(installed, "examples/evolutionary-example/run.py"),
  );
  assert.ok(
    (await readFile(help.documentation["AGENT_CONTROL.md"])).length > 100,
  );
  const evolutionHelp = await run(
    "python3",
    [join(installed, "examples/evolutionary-example/run.py"), "--help"],
    { cwd },
  );
  assert.match(evolutionHelp.stdout, /evaluate,evolve/);
  const nativeEvolutionHelp = await run(binary, ["evolution", "--help"], {
    cwd,
  });
  assert.match(nativeEvolutionHelp.stdout, /counter,alu8/);
  await run(
    "python3",
    [
      "-c",
      `
import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from benchmarks import BENCHMARKS
from alu8.benchmark import prepare, replay_testbench
from alu8.trusted.oracle import reference
assert set(BENCHMARKS) == {'counter', 'alu8'}
assert reference(255, 1, 0) == {'result': 0, 'carry': 1, 'zero': 1, 'overflow': 0}
assert 'vectors [0:15]' in replay_testbench(16)
class LocalBridge:
    config = {'debug': False}
prepare(LocalBridge(), BENCHMARKS['alu8'].initial.read_bytes(), Path(sys.argv[2]))
assert (Path(sys.argv[2]) / 'exhaustive.hex').stat().st_size == 524288 * 6
`,
      join(installed, "examples/evolution"),
      join(cwd, "installed-alu-project"),
    ],
    { cwd },
  );
  assert.match(evolutionHelp.stdout, /saturating-adder/);
  assert.match(evolutionHelp.stdout, /priority-encoder/);
  assert.match(evolutionHelp.stdout, /--workflow/);
  assert.match(evolutionHelp.stdout, /--search-timeout/);
  assert.equal(
    help.examples.evolution.workflows["counter-activity"],
    join(
      installed,
      "examples/evolutionary-example/project-workflow/workflow.json",
    ),
  );
  const installedWorkflow = await run(
    "python3",
    [
      "-c",
      "import sys; sys.path.insert(0,sys.argv[1]); from workflow import load_workflow; print(load_workflow(sys.argv[2])['objectives'][0]['name'])",
      join(installed, "examples/evolutionary-example"),
      help.examples.evolution.workflows["counter-activity"],
    ],
    { cwd },
  );
  assert.match(installedWorkflow.stdout, /output_bit_changes/);
  for (const name of ["counter", "saturating-adder", "priority-encoder"]) {
    assert.equal(
      help.examples.evolution.scenarios[name],
      join(installed, "examples/evolutionary-example", name, "README.md"),
    );
    assert.ok(
      (await readFile(help.examples.evolution.scenarios[name])).length > 100,
    );
  }
  const metadata = JSON.parse(
    await readFile(join(installed, "package.json"), "utf8"),
  );
  assert.deepEqual(metadata.pi.extensions, ["./extensions/chipsim.ts"]);
  // Exercise the installed bridge, not a checkout import or PATH-resolved binary.
  const bridgeProbe = await run(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { runChipSim } from ${JSON.stringify(pathToFileURL(join(installed, "src/integrations/process.js")).href)};
    const result = await runChipSim(["agent", "context", "pio"], { cwd: process.cwd() });
    if (!result.ok) throw new Error(JSON.stringify(result));
    console.log(JSON.stringify(result));
  `,
    ],
    { cwd, maxBuffer: 2 * 1048576 },
  );
  assert.equal(JSON.parse(bridgeProbe.stdout).ok, true);
  const controllerProbe = await run(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import {registerChipSim} from ${JSON.stringify(pathToFileURL(join(installed, "src/integrations/extension.js")).href)};
    const tools = new Map();
    const Type = new Proxy({}, {get: () => (value) => value});
    registerChipSim({registerTool: t => tools.set(t.name,t), registerCommand() {}}, Type);
    const call = args => tools.get('chipsim_command').execute('installed-test', {args}, undefined, undefined, {cwd:process.cwd()});
    await call(['design','init','controller project']);
    const catalog = await call(['design','commands']);
    if (!catalog.details.commands.some(c => c.family === 'design' && c.command === 'status')) throw new Error('Controller discovery failed');
    const guide = await call(catalog.details.guidance.command.concat('rtl'));
    if (!guide.details.guide.optional || !guide.details.guide.recipe.minimumInputs.length) throw new Error('Input guidance failed');
    if (!guide.details.guide.starter.directory.startsWith(${JSON.stringify(installed)} + '/')) throw new Error('Starter path escaped installed package');
    const status = await call(['design','status','--project','controller project']);
    if (status.details.ready !== false || !status.details.actions.length) throw new Error('Controller status failed');
    const help = await call(['design','help']);
    if (!help.details.ok) throw new Error(JSON.stringify(help));
    console.log(JSON.stringify(help.details));
  `,
    ],
    { cwd, maxBuffer: 1048576 },
  );
  assert.equal(
    JSON.parse(controllerProbe.stdout).format,
    "chipsim-design-result",
  );
  assert.equal(
    JSON.parse(
      await readFile(
        join(cwd, "controller project/chipsim.design.json"),
        "utf8",
      ),
    ).format,
    "chipsim-design",
  );
  const backendCheck = JSON.parse(
    (await run(binary, ["hdl", "doctor"], { cwd })).stdout,
  );
  if (
    backendCheck.tools
      .filter((t) => ["iverilog", "vvp"].includes(t.command))
      .every((t) => t.available)
  ) {
    const guided = JSON.parse(
      (await run(binary, ["design", "guide", "rtl"], { cwd })).stdout,
    ).guide;
    const starter = join(cwd, "guided chip");
    await cp(guided.starter.directory, starter, {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
    // This gate checks stock backends; debug capture is covered separately.
    const starterConfigPath = join(starter, "chipsim.design.json");
    const starterConfig = JSON.parse(await readFile(starterConfigPath, "utf8"));
    starterConfig.tasks.simulate.options.debug = false;
    await writeFile(starterConfigPath, JSON.stringify(starterConfig));
    const simulated = JSON.parse(
      (
        await run(
          binary,
          [
            "design",
            "run",
            "--project",
            starter,
            "--target",
            "simulation",
            "--wait",
            "--timeout-ms",
            "30000",
          ],
          { cwd, maxBuffer: 2 * 1048576 },
        )
      ).stdout,
    );
    assert.equal(simulated.job.ready, true);
  }
  if (backendCheck.tools.every((tool) => tool.available)) {
    for (const language of ["verilog", "vhdl"]) {
      const hdlRun = JSON.parse(
        (
          await run(
            binary,
            [
              "hdl",
              "run",
              join(installed, `examples/hdl/adder-${language}.project.json`),
              "--no-debug",
              "--out",
              join(cwd, "installed hdl " + language),
            ],
            { cwd },
          )
        ).stdout,
      );
      assert.equal(hdlRun.ok, true);
      assert.ok(hdlRun.tools.every((tool) => tool.available));
    }
  }
  if (
    backendCheck.tools
      .filter((tool) => ["iverilog", "vvp"].includes(tool.command))
      .every((tool) => tool.available)
  ) {
    const injected = JSON.parse(
      (
        await run(
          binary,
          [
            "hdl",
            "run",
            join(
              installed,
              "examples/hdl/environment/compensated.project.json",
            ),
            "--no-debug",
            "--out",
            join(cwd, "installed environment"),
          ],
          { cwd },
        )
      ).stdout,
    );
    assert.equal(injected.ok, true);
    const profile = JSON.parse(
      await readFile(injected.artifacts.environment, "utf8"),
    );
    assert.equal(profile.edges[0].arrivalTick, 150);
  }
  const chipContext = (await cli(["context", "esp32-c6"])).programmingContext;
  assert.equal(chipContext.decision.nativeExecution.available, false);
  assert.ok(chipContext.models.some((model) => model.id === "esp32c6-gpio"));
  for (const document of chipContext.documents) {
    assert.match(document.sourceUrl, /^https:\/\//);
    assert.equal(typeof document.available, "boolean");
    assert.ok(document.path.endsWith(".pdf"));
  }
  const hasPrivateReferences = !!process.env.CHIPSIM_REFERENCE_ROOT;
  if (hasPrivateReferences) {
    const pioContext = (await cli(["context", "pio"])).programmingContext;
    const pioExample = pioContext.examples.find(
      (example) => example.modelId === "pio",
    );
    assert.ok(pioExample.path.startsWith(installed + "/"));
    await cli(["program-check", pioExample.path, "--model", "pio"]);
    const programmed = await cli([
      "program-run",
      pioExample.path,
      "--model",
      "pio",
      "--out",
      join(cwd, "programmed pio"),
    ]);
    const debug = JSON.parse(
      await readFile(programmed.artifacts["debug.json"], "utf8"),
    );
    assert.equal(debug.status, "halted");
    const programmedTrace = JSON.parse(
      await readFile(programmed.artifacts["trace.json"], "utf8"),
    );
    assert.equal(programmedTrace.trace.at(-1).registers.decoded, 179);
    const project = join(cwd, "agent work");
    const prepared = await cli([
      "prepare",
      join(
        process.env.CHIPSIM_REFERENCE_ROOT,
        "docs/references/74hc00/nexperia-74hc00.pdf",
      ),
      "--out",
      project,
    ]);
    assert.ok(prepared.models.length);
    const projectContext = (await cli(["context", project])).programmingContext;
    assert.equal(projectContext.chips[0].id, "74hc00");
    assert.ok(projectContext.models.length);
    assert.match(
      await readFile(join(project, "AGENTS.md"), "utf8"),
      /PROGRAMMING_CONTEXT/,
    );
    assert.match(
      await readFile(join(project, "AGENTS.md"), "utf8"),
      /docs\/CHANGELOG\.md/,
    );
    assert.match(
      await readFile(join(project, "AGENTS.md"), "utf8"),
      /only\s+interactive frontend is the TUI/,
    );
    const instructions = await readFile(join(project, "AGENTS.md"), "utf8");
    for (const [, target] of instructions.matchAll(/\[[^\]]+\]\(([^)]+)\)/g))
      assert.ok((await readFile(join(project, target), "utf8")).length);
    for (const file of [
      "AGENT_QUICKSTART.md",
      "EVOLUTION.md",
      "EVOLUTION_OBJECTIVES.md",
      "CHANGELOG.md",
      "TUI.md",
      "DEVELOPMENT.md",
      "VISUALIZATION.md",
      "DESIGN_INPUTS.md",
      "AGENT_CONTROL.md",
      "AGENT_WORK.md",
    ])
      assert.equal(
        await readFile(join(project, "docs", file), "utf8"),
        await readFile(join(installed, "docs", file), "utf8"),
      );
    assert.equal(
      JSON.parse(
        await readFile(join(project, "programming-context.json"), "utf8"),
      ).format,
      "chipsim-programming-context",
    );
    const model = join(project, prepared.models[0].file);
    const logicExample = projectContext.examples[0];
    assert.equal(logicExample.id, "hc00-nand");
    const logicProgram = await cli([
      "program-run",
      logicExample.path,
      "--model",
      model,
      "--project",
      project,
      "--out",
      join(cwd, "programmed nand"),
    ]);
    const logicTrace = JSON.parse(
      await readFile(logicProgram.artifacts["trace.json"], "utf8"),
    );
    assert.deepEqual(
      logicTrace.trace.map(({ signals }) => signals.pin_1y),
      [1, 1, 0, 1, 1],
    );
    await cli(["search", project, "function"]);
    await cli(["page", project, "1"]);
    await cli([
      "note",
      project,
      "Reviewing this experiment from an installed agent tool",
    ]);
    await cli(["check", model, "--project", project]);
    const result = await cli([
      "run",
      model,
      "--project",
      project,
      "--out",
      join(cwd, "experiment"),
    ]);
    assert.ok(
      (await cli(["activity", project])).events.some(
        (event) => event.command === "run" && event.status === "succeeded",
      ),
    );
    for (const [columns, rows] of [
      [80, 24],
      [120, 40],
    ]) {
      const frame = await run(
        binary,
        [
          ...result.tui.slice(1),
          "--snapshot",
          "--columns",
          String(columns),
          "--rows",
          String(rows),
        ],
        { cwd, maxBuffer: 1048576 },
      );
      assert.match(frame.stdout, /CHIPSIM/);
      assert.match(frame.stdout, /HC00/i);
      assert.equal(frame.stderr, "");
      const monitored = await run(
        binary,
        [
          "--watch",
          project,
          "--view",
          "activity",
          "--snapshot",
          "--columns",
          String(columns),
          "--rows",
          String(rows),
        ],
        { cwd, maxBuffer: 1048576 },
      );
      assert.match(monitored.stdout, /Agent activity/);
      assert.match(monitored.stdout, /WATCH LIVE/);
      assert.match(monitored.stdout, /HC00/i);
      assert.equal(monitored.stderr, "");
    }
    const python = `import json, subprocess, sys
binary, model, project = sys.argv[1:]
for args, expected in [(["check", model, "--project", project], 0), (["check", model], 2)]:
    result = subprocess.run([binary, "agent", *args], capture_output=True, text=True, check=False)
    report = json.loads(result.stdout)
    assert result.returncode == expected, report
    assert report["ok"] == (expected == 0), report
    assert result.stderr == "", result.stderr
print("Python subprocess: success and structured error verified")
`;
    const pythonResult = await run(
      "python3",
      ["-c", python, binary, model, project],
      { cwd },
    );
    process.stdout.write(pythonResult.stdout);
  } else {
    console.log(
      "Private vendor acceptance not run; set CHIPSIM_REFERENCE_ROOT for that separate gate.",
    );
    await assert.rejects(
      cli([
        "program-check",
        join(installed, "examples/programs/pio-transfer.chip"),
        "--model",
        "pio",
      ]),
    );
  }
  console.log(
    `Installed ${pack.filename} offline; Node/Python JSON commands, source-free discovery/snapshots/HDL and package exclusions passed outside checkout; vendor acceptance ${hasPrivateReferences ? "passed with private originals" : "not run"}.`,
  );
} finally {
  await rm(packageFixture, { recursive: true, force: true });
  await rm(temporary, { recursive: true, force: true });
}
