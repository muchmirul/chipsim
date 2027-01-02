#!/usr/bin/env node
import { documentProfiles } from "../src/model/profiles/index.js";
import { readFile } from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import { delimiter, dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TuiState } from "../src/tui/state.js";
import { TerminalApp } from "../src/tui/app.js";
import { screenText } from "../src/tui/render.js";
import { normalizeParameters } from "../src/model/engine.js";
import { views } from "../src/tui/views.js";
import { AgentMonitor } from "../src/tui/agent-monitor.js";
export async function main(args = process.argv.slice(2)) {
  if (args[0] === "rl") {
    const { spawnSync } = await import("node:child_process");
    const progressive = args[1] === "progressive";
    const discover = args.length === 2 && args[1] === "help";
    const script = new URL(
      progressive
        ? "../extensions/rl/progressive_main.py"
        : "../extensions/rl/run.py",
      import.meta.url,
    );
    const child = spawnSync(
      "python3",
      [
        "-B",
        "-E",
        "-s",
        fileURLToPath(script),
        ...args.slice(progressive ? 2 : 1),
      ],
      {
        stdio: discover ? ["inherit", "pipe", "inherit"] : "inherit",
        env: {
          ...process.env,
          PATH: dirname(process.execPath) + delimiter + process.env.PATH,
        },
      },
    );
    if (child.error) throw child.error;
    if (discover) {
      const help = JSON.parse(child.stdout);
      if (help.ok) {
        help.result.commands.push("progressive");
        help.result.progressive = "chipsim rl progressive list";
      }
      process.stdout.write(JSON.stringify(help) + "\n");
    }
    process.exitCode = child.status ?? 1;
    return;
  }
  if (args[0] === "review-compare")
    return (await import("../src/evaluation/cli.js")).main(args.slice(1));
  if (args[0] === "leanhardware")
    return (await import("../src/leanhardware/cli.js")).main(args.slice(1));
  if (args[0] === "workbench")
    return (await import("../src/workbench/cli.js")).main(args.slice(1));
  if (args[0] === "mcp") {
    let module;
    try {
      module = await import("../extensions/mcp/server.mjs");
    } catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND")
        throw new Error(
          "Optional MCP dependencies are not installed. Run npm ci --prefix extensions/mcp in the ChipSim installation, then chipsim mcp --project DIRECTORY.",
        );
      throw error;
    }
    return module.start(args.slice(1));
  }
  if (args[0] === "evolution" || args[0] === "benchmark")
    return (await import("../src/evolution/cli.js")).main(
      args.slice(1),
      args[0] === "benchmark",
    );
  if (args[0] === "circuit")
    return (await import("../src/circuit/commands.js")).main(args.slice(1));
  if (args[0] === "table")
    return (await import("../src/tables/commands.js")).main(args.slice(1));
  if (["design", "job", "artifact", "checks"].includes(args[0])) {
    return (await import("../src/design/cli.js")).main(args);
  }
  if (args[0] === "agent") {
    const agent = await import("./agent.mjs");
    return agent.main(args.slice(1));
  }
  if (args[0] === "hdl") {
    const hdl = await import("./hdl.mjs");
    return hdl.main(args.slice(1));
  }
  const usage = `ChipSim · terminal hardware behavior workbench\nUsage: npm start -- [options]\n  --model pio|pru|flexio|udb|xmos|etpu|model.json\n  --document manual.pdf|map.csv Import source evidence; CSV uses one logical source page
  --list-profiles              List reviewed automatic document profiles
  --vcd trace.vcd|waveform.json Read-only HDL waveform replay
  --circuit SOURCE.json|BUNDLE/circuit.json Connected state, rules and native observations
  --netlist YOSYS.json         Static synthesized module/port/bus connectivity
  --hdl-debug RUN/debug.json   Synchronized source / RTL / signal event replay
  --at-event INDEX             Initial event cursor for a debug recording
  --hdl project.json          Run HDL with source / RTL / signal debug by default
  --hdl-out NEW_DIRECTORY     Required with --hdl; preserve run artifacts
  --no-debug                  With --hdl: ordinary waveform-only simulation
  --agent PROJECT            Live agent goals, candidates, events and debug evidence
  --design PROJECT           Open the versioned project workbench; 0 returns to Project\n  --dwfv /path/to/dwfv        Optional external viewer command
  --watch PROJECT             Monitor agent activity and completed runs\n  --workspace .chipsim        Persistent local workspace directory\n  --program experiment.chip   Load a source experiment; 9 opens line debugger\n  --params parameters.json    Parameter overrides\n  --inputs events.json|csv    Timed input stimulus\n  --ticks 100                 Duration for document models\n  --snapshot                  Print one terminal frame without a TTY\n  --at 0 --columns 120 --rows 40  Snapshot dimensions and cursor\n  --view wave|inspect|log|sources|model|registers|stimulus|activity|program|states|flow|compare|debug|circuit|schematic|project|pipeline|artifacts|checks\n  --no-color                  Disable colored text\n  --help                      Show this help\n\nInside the TUI: ? help · m models · p params · i pins · d import · c create · q quit.\nVisuals: g states · v bit flow · Y capture reference · D compare.\nOptional waveform viewer: V opens the exported trace in installed dwfv.\n`;
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(usage);
    process.stdout.write(
      "Agent guide: chipsim agent help (connections.startHere, installed guides and examples).\nWorkbench tools: chipsim workbench tools · workbench TOOL --project DIRECTORY --input JSON.\nDigital chip workflow: chipsim workbench workflow_plan --project DIRECTORY · see docs/CHIP_LIFECYCLE.md.\nMCP stdio server: chipsim mcp --project DIRECTORY (optional SDK installation; see AGENT_CONNECTIONS.md).\nCSV tables: chipsim table registers|stimulus · table help.\nProject commands: chipsim design commands · design guide [TOPIC] · design status --project PROJECT · design help · job · artifact · checks.\nHardware episodes: chipsim rl help or chipsim rl progressive list (optional Python 3).\nPaired RTL studies: chipsim review-compare help.\nBenchmarks: chipsim benchmark help · benchmarks, evaluation, reports, comparison and reproduction.\nLeanHardware: chipsim leanhardware --help · reviewed specs and proof-gated manufacturing profiles.\nModel context: chipsim agent context CHIP_OR_PREPARED_PROJECT · PDF search, validation and trace artifacts without a TTY.\n",
    );
    return;
  }
  if (args.includes("--list-profiles")) {
    process.stdout.write(
      "Reviewed automatic document profiles (exact PDF fingerprints):\n" +
        documentProfiles
          .map(
            (profile) =>
              `${profile.id} · ${profile.name}\n  PDF: ${profile.source.path}\n  SHA-256: ${profile.source.sha256}`,
          )
          .join("\n") +
        "\nOpen with --document PATH. Other PDFs can compile supported function tables or remain available for guided modeling.\n",
    );
    return;
  }
  const options = {};
  const values = new Set([
    "model",
    "document",
    "dwfv",
    "workspace",
    "watch",
    "program",
    "params",
    "inputs",
    "ticks",
    "at",
    "columns",
    "rows",
    "view",
    "vcd",
    "circuit",
    "netlist",
    "hdl",
    "hdl-out",
    "hdl-debug",
    "at-event",
    "design",
    "agent",
  ]);
  for (let i = 0; i < args.length; i++) {
    const key = args[i].slice(2);
    if (
      !args[i].startsWith("--") ||
      (!values.has(key) && !["snapshot", "no-color", "no-debug"].includes(key))
    )
      throw new Error("Unknown option " + args[i]);
    if (values.has(key)) {
      if (!args[i + 1] || args[i + 1].startsWith("--"))
        throw new Error("Missing value for --" + key);
      options[key] = args[++i];
    } else options[key] = true;
  }
  if (!options.snapshot && (!process.stdin.isTTY || !process.stdout.isTTY))
    throw new Error(
      "ChipSim needs an interactive terminal. Use --snapshot for text output or --help for usage.",
    );
  if (
    (options.vcd ||
      options.hdl ||
      options["hdl-debug"] ||
      options.circuit ||
      options.netlist) &&
    [
      "model",
      "document",
      "watch",
      "agent",
      "program",
      "params",
      "inputs",
      "ticks",
    ].some((key) => options[key])
  )
    throw new Error(
      "HDL waveform launches use their recorded configuration; open other experiments separately.",
    );
  if (
    [
      options.vcd,
      options.hdl,
      options["hdl-debug"],
      options.circuit,
      options.netlist,
    ].filter(Boolean).length > 1
  )
    throw new Error(
      "Choose --vcd, --hdl, --hdl-debug, --circuit, or --netlist.",
    );
  if (!!options.hdl !== !!options["hdl-out"])
    throw new Error("--hdl requires --hdl-out NEW_DIRECTORY.");
  if (options["no-debug"] && !options.hdl)
    throw new Error("--no-debug requires --hdl.");
  const state = new TuiState({ workspace: options.workspace || ".chipsim" });
  await state.initialize();
  if (options.agent && (options.design || options.watch))
    throw new Error("Choose --agent, --design, or --watch.");
  let designPanel, workPanel;
  const designProject =
    options.design ||
    (options.agent && existsSync(resolve(options.agent, "chipsim.design.json"))
      ? options.agent
      : null);
  if (designProject) {
    if (options.watch || options.hdl)
      throw new Error(
        "Open --design separately from --watch or --hdl; start project jobs from Pipeline.",
      );
    const { DesignPanel } = await import("../src/tui/design-panel.js");
    designPanel = await new DesignPanel(state, designProject).initialize();
  }
  if (options.agent || options.design) {
    const { WorkPanel } = await import("../src/tui/work-panel.js");
    workPanel = await new WorkPanel(
      state,
      options.agent || options.design,
    ).initialize();
    if (options.agent) state.view = "activity";
  }
  if (options.vcd) await state.loadWaveformFile(options.vcd);
  if (options.circuit) await state.loadCircuitFile(options.circuit);
  if (options.netlist) await state.loadNetlistFile(options.netlist);
  if (options["hdl-debug"]) await state.loadDebugFile(options["hdl-debug"]);
  if (options.hdl) {
    const { runHDL } = await import("../src/hdl/run.js");
    const { result, waveform, recording } = await runHDL(
      options.hdl,
      options["hdl-out"],
      { debug: !options["no-debug"] },
    );
    if (!result.ok)
      throw new Error(
        "HDL run failed: " +
          result.error +
          "; diagnostics: " +
          result.artifacts.diagnostics,
      );
    if (recording) state.installDebugRecording(recording);
    else state.installWaveform(waveform);
  }
  let monitor;
  if (options.watch) {
    if (["params", "inputs", "ticks"].some((key) => options[key]))
      throw new Error(
        "--watch loads completed run configurations; use agent run to change parameters, inputs or duration.",
      );
    monitor = await new AgentMonitor(state, options.watch).initialize();
    state.view = "activity";
  }
  if (options.document) await state.loadFile(options.document);
  if (options.model) {
    if (state.models.some((m) => m.id === options.model))
      state.selectModel(options.model);
    else await state.loadFile(options.model);
  }
  if (
    options.program &&
    ["params", "inputs", "ticks"].some((key) => options[key])
  )
    throw new Error(
      "--program declares its own parameters, inputs and time advancement.",
    );
  if (options.program) await state.loadProgramFile(options.program);
  if (options.params) {
    const supplied = JSON.parse(
      await readFile(resolve(options.params), "utf8"),
    );
    state.config.parameters = normalizeParameters(state.model.parameters, {
      ...state.config.parameters,
      ...supplied,
    });
    state.rebuild();
  }
  if (options.inputs)
    state.setInputs(
      await (
        await import("../src/tables/stimulus.js")
      ).readInputFile(resolve(options.inputs), state.model.signals),
    );
  if (options.ticks) state.setDuration(Number(options.ticks));
  if (options.at) {
    if (state.hdlDebug)
      throw new Error("Use --at-event for an HDL debug event cursor.");
    const tick = Number(options.at);
    if (!Number.isInteger(tick) || tick < 0 || tick >= state.trace.length)
      throw new Error("--at must be 0–" + (state.trace.length - 1));
    state.seek(tick);
  }
  if (options["at-event"] !== undefined) {
    if (!state.hdlDebug)
      throw new Error("--at-event requires an HDL debug recording.");
    const index = Number(options["at-event"]);
    if (
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= state.hdlDebug.data.events.length
    )
      throw new Error("--at-event is outside the recording.");
    state.seek(index);
  }
  if (options.view) {
    if (!views.includes(options.view))
      throw new Error("Unknown view " + options.view);
    state.setView(options.view);
  }
  if (options.snapshot) {
    for (const key of ["columns", "rows"])
      if (options[key]) {
        const value = Number(options[key]);
        if (!Number.isInteger(value) || value < 20 || value > 500)
          throw new Error("--" + key + " must be 20–500");
        state[key] = value;
      }
    process.stdout.write(screenText(state) + "\n");
    return;
  }
  const app = new TerminalApp(state, {
    color: !options["no-color"],
    viewer: options.dwfv || process.env.CHIPSIM_DWFV || "dwfv",
    onExit: (code) => process.exit(code),
  });
  if (designPanel) {
    app.designPanel = designPanel;
    designPanel.onChange = () => app.draw();
    designPanel.external = () => app.external;
  }
  if (workPanel) {
    app.workPanel = workPanel;
    workPanel.onChange = () => app.draw();
    workPanel.external = () => app.external;
  }
  if (monitor) {
    app.monitor = monitor;
    monitor.onChange = () => app.draw();
    monitor.external = () => app.external;
  }
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => app.close());
  process.once("uncaughtException", (error) => {
    process.stderr.write(error.stack + "\n");
    app.close(1);
  });
  process.once("exit", () => {
    if (!app.closed) app.close();
  });
  app.start();
  monitor?.start();
  designPanel?.start();
  workPanel?.start();
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
)
  main().catch((error) => {
    process.stderr.write("ChipSim: " + error.message + "\n");
    process.exitCode = 1;
  });
