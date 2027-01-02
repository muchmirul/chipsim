import { fileURLToPath } from "node:url";
import { lifecycleDiscovery } from "../agent/discovery.js";

const installed = (path) =>
  fileURLToPath(new URL("../../" + path, import.meta.url));
const input = (role, formats, whenMissing) => ({ role, formats, whenMissing });

// Advisory knowledge, not another planner or an execution policy. Keep paths
// relative to the installed package, so discovery works outside the checkout.
const recipes = {
  leanhardware: {
    purpose:
      "Review requirements, replay a Lean RTL refinement proof, and gate digital manufacturing.",
    adapters: ["leanhardware", "tinytapeout-verify", "tinytapeout"],
    minimumInputs: [
      input(
        "Reviewed pin contract",
        ["requirements.json", "Contract.lean", "review.json"],
        "Resolve design questions and bind approval to the specification digests.",
      ),
      input(
        "Hardware and proof",
        [
          "one SystemVerilog top",
          "stage1/Partial.lean",
          "Relation.lean",
          "Handoff.lean",
          "Proof.lean",
        ],
        "Import the source used for manufacturing and replay the post-reset trace theorem.",
      ),
    ],
    tools: [
      "HKUST LeanHardware e739e2a",
      "Lean/Lake 4.29.0",
      "Yosys 4970ad5a1",
      "Python 3.12",
    ],
    outputs: [
      "imported Lean module",
      "proof replay report",
      "release evidence",
    ],
    example: "examples/leanhardware",
    commands: [
      ["leanhardware", "--help"],
      ["design", "run", "--project", "PROJECT", "--target", "proof"],
    ],
    notes: ["See docs/LEANHARDWARE.md for setup and scope."],
  },
  programmable: {
    purpose:
      "Keep fixed RTL separate from explicit finite control images and compare captured hardware/program roles.",
    adapters: ["program-image", "hdl", "command"],
    minimumInputs: [
      input(
        "Explicit capability contract",
        ["chipsim-program-contract v1 JSON"],
        "Declare wordWidth, depth, instruction encodings, cycle durations and finite resource capacities; validate against the actual RTL interface.",
      ),
      input(
        "Control program",
        ["chipsim-program v1 JSON"],
        "Declare supported op/value words and exact consecutive issue cycles. No implicit waits, scheduling, native ISA inference or hardware rewriting.",
      ),
      input(
        "Independent hardware and harness",
        ["RTL", "HDL manifest/testbench"],
        "Create the actual loader/engine and independent result assertions. Bind out/program.hex to the HDL manifest asset path; contract validation alone does not prove hardware behavior.",
      ),
    ],
    tools: [
      "Node.js for program-image",
      "Icarus/GHDL observer tools for default HDL debug",
      "Yosys for the starter's synthesis target",
    ],
    outputs: [
      "out/program.hex",
      "out/program-validation.json",
      "recorded HDL evidence",
      "Yosys JSON netlist",
    ],
    example: "examples/workbench/programmable",
    commands: [
      ["design", "run", "--project", "PROJECT", "--target", "simulation"],
      ["--netlist", "YOSYS.json"],
    ],
    notes: [
      "The starter runs two four-word images against unchanged hardware and independent assertions. Engineering role labels and matching image encodings do not establish whole-design equivalence or physical PPA.",
    ],
  },
  tinytapeout: {
    purpose:
      "Run the pinned local Tiny Tapeout/LibreLane IHP physical flow and native precheck without uploading a submission.",
    adapters: ["tinytapeout"],
    minimumInputs: [
      input(
        "Project sources and flow configuration",
        ["info.yaml", "src/", "tt/", "flow-pins.json"],
        "Prepare the real top, RTL and explicit flow configuration; capture the reviewed public support-tool bytes and exact revision/image/version pins. Preserve the requested tile size.",
      ),
      input(
        "Installed locked physical dependencies",
        [
          "ihp-sg13cmos5l PDK",
          "LibreLane Python",
          "precheck Python",
          "digest-pinned container",
        ],
        "Locate compatible installed dependencies; inventory the PDK in chipsim.lock.json, declare python/precheckPython/pdkRoot, and follow docs/TINYTAPEOUT.md. No implicit downloads or tool installation.",
      ),
    ],
    tools: [
      "Explicit LibreLane and precheck Python environments",
      "Docker with the pinned LibreLane image",
      "Locked ihp-sg13cmos5l PDK",
    ],
    outputs: [
      "native layout and submission files",
      "metrics/resolved configuration/SDCs",
      "precheck xUnit XML",
      "separate timing/DRC/LVS/precheck verdicts",
    ],
    notes: [
      "There is no bundled runnable PDK/project. The explicit test:tinytapeout runner prepares a disposable public fixture only after required external paths are supplied. Missing/skipped physical checks remain inconclusive; packaging submission files never publishes them.",
    ],
  },
  circuit: {
    purpose:
      "Inspect complete connected state/next-state rules and verify supported HDL correspondence.",
    adapters: ["circuit", "hdl", "sby", "eqy"],
    minimumInputs: [
      input(
        "Authoritative circuit source",
        ["chipsim-circuit JSON", "self-contained SystemVerilog"],
        "Declare fixed wiring, initialized binary state, a single rising clock and complete explicit table/equation rules; or import supported RTL using an existing Yosys and explicit initial inputs.",
      ),
    ],
    tools: [
      "Node.js for connected checks/build/probes",
      "Icarus for native run/correspondence",
      "Yosys for explicit RTL import",
    ],
    outputs: [
      "connected relation",
      "symbolic coverage",
      "SystemVerilog",
      "SMT-LIB",
      "native observations",
      "portable circuit session",
    ],
    commands: [
      ["circuit", "help"],
      ["circuit", "check", "SOURCE.json"],
      ["circuit", "verify", "SOURCE.json", "--out", "NEW_DIRECTORY"],
      ["--circuit", "SOURCE_OR_BUNDLE.json"],
    ],
    example: "examples/connected-circuit",
    notes: [
      "Static connections, one-step probes and native observations are separate. Complete rule coverage is not reachability or whole-chip/physical proof.",
      "The first subset rejects asynchronous controls, latches, multiple/gated clocks, X/Z, memories and combinational loops. No PDF is required.",
      "Existing ordered JSON models retain their execution semantics. Read docs/CONNECTED_CIRCUITS.md for the versioned contract and bounds.",
      "Read docs/AGENT_CIRCUITS.md for the agent workflow. Copy the example to a new project and read its AGENTS.md; analyze checks complete rules with Node, verify adds actual Icarus correspondence over 1024 one-edge cases.",
    ],
  },
  rtl: {
    purpose: "Build and simulate new digital hardware from RTL.",
    adapters: ["hdl", "verilator"],
    minimumInputs: [
      input(
        "Design under test",
        [".v", ".sv", ".vhd", ".vhdl"],
        "Find existing RTL or author it from the intended ports, widths, clock/reset and behavior; record design choices.",
      ),
      input(
        "Simulation harness/testbench",
        [".v", ".sv", ".vhd", ".vhdl"],
        "Create clock/reset and stimulus where applicable, independently expected results, a bounded end/timeout, and waveform dumping.",
      ),
      input(
        "HDL manifest",
        ["sim.project.json"],
        "Create chipsim-hdl-project version 1 with ordered sources, language/standard, testbench top and waveform filename; include headers/assets actually consumed.",
      ),
    ],
    managedInputs: ["chipsim.design.json", "chipsim.lock.json"],
    tools: [
      "Pinned Icarus/GHDL observer tools for default source / RTL / signal debug capture; stock Icarus (iverilog + vvp) or GHDL for explicit waveform-only runs",
    ],
    outputs: [
      "debug.json",
      "VCD",
      "waveform.json",
      "logs",
      "managed artifacts/checks",
    ],
    commands: [
      ["hdl", "run", "PROJECT/sim.project.json", "--out", "NEW_RUN_DIRECTORY"],
      ["design", "doctor", "--project", "PROJECT", "--target", "simulation"],
      ["design", "run", "--project", "PROJECT", "--target", "simulation"],
      ["--design", "PROJECT"],
    ],
    example: "examples/design/minimal",
    verificationExample: "examples/design/ready-valid-fifo",
    notes: [
      "HDL runs capture debug events by default and require observer tools (docs/HDL_DEBUG.md). Use --no-debug for standalone waveform-only simulation, or options.debug:false for managed hdl tasks. Missing observers are a setup failure, not a silent fallback.",
      "The example has three simulation files: counter.v, counter_tb.v and sim.project.json. DUT and testbench can share a source file; separate files make reuse clearer.",
      "The two design manifests add durable jobs and evidence. design init creates only those manifests; the agent prepares missing HDL files before running.",
      "A VCD is generated by the testbench/simulator; it is not required before the first run. No assembly, PDF, PDK or physical constraints are needed for this example.",
      "Use $fatal for failing Verilog checks and $finish for normal completion; a printed error alone need not fail the process. Select the testbench as simulation top and the DUT as synthesis top.",
    ],
  },
  "rtl-review": {
    purpose:
      "Compare an RTL edit with the original, isolate a failure and verify a repair.",
    adapters: ["rtl-review"],
    minimumInputs: [
      input(
        "Verilog or SystemVerilog design",
        [".v", ".sv", "optional headers or local file list"],
        "Use review_context to inspect sources, source order, dependencies and build definitions before editing.",
      ),
      input(
        "Independent pin, clock and behavior contract",
        ["chipsim-rtl-review v1 JSON"],
        "Derive expected outputs from the specification. Use reference expressions for generated cases and SAT, or a fixed table for known samples.",
      ),
    ],
    managedInputs: ["chipsim.design.json", "chipsim.lock.json"],
    tools: [
      "Icarus Verilog and vvp",
      "Yosys for driver paths, synthesis and optional SAT",
      "OpenSTA with Liberty for timing and power, plus OpenROAD with LEF for placement",
    ],
    outputs: ["out/review.json", "out/samples.jsonl", "out/review.vcd"],
    example: "examples/rtl-review",
    verificationExample: "examples/rtl-review-fifo",
    commands: [
      [
        "workbench",
        "review_context",
        "--project",
        "PROJECT",
        "--input",
        '{"spec":"review.json"}',
      ],
      ["design", "run", "--project", "PROJECT", "--target", "review", "--wait"],
      [
        "workbench",
        "review_result",
        "--project",
        "PROJECT",
        "--input",
        '{"run":"RUN_ID"}',
      ],
    ],
    notes: [
      "Copy the example to a new trusted project. Capture the baseline before creating a candidate. Reuse the exact tests and compare fresh runs.",
      "Inspect the first differing pin and prior watched values. Add a directed case with review_probe and repeat after a repair.",
      "Use chipsim://guide/rtl-review for the candidate_apply policy, bounded proof scope and physical assumptions.",
    ],
  },
  testbench: {
    purpose: "Verify RTL using HDL stimulus/assertions or Python cocotb tests.",
    adapters: ["hdl", "verilator", "cocotb"],
    minimumInputs: [
      input(
        "DUT and interface contract",
        ["HDL", "design specification"],
        "Inspect or create the DUT; establish ports, reset polarity, clock edges, transactions and independently justified expected behavior.",
      ),
      input(
        "One chosen harness",
        [
          "HDL testbench + HDL manifest",
          "Python tests + cocotb Makefile + design task",
        ],
        "Reuse a suitable test or author reset, normal, boundary and disabled/failure cases. Python tests need the DUT top, simulator and test module configured.",
      ),
      input(
        "Consumed test data, when used",
        [".hex", ".bin", "vectors", "reference model"],
        "Generate or obtain real vectors/images from their source; declare files or bind upstream outputs, including imported Python helpers.",
      ),
    ],
    tools: [
      "Chosen HDL simulator",
      "For cocotb: cocotb-config, make, Python and the configured simulator",
    ],
    outputs: [
      "logs",
      "configured VCD",
      "cocotb xUnit results.xml with per-test checks",
    ],
    example: "examples/design/peripheral",
    notes: [
      "HDL tests execute stimulus/assertions; ChipSim runs the simulator and preserves evidence. Plain HDL failures are reflected in process status/logs, not structured per-assertion results.",
      "cocotb normalizes tests and test-N checks from xUnit. Declare any waveform as an output and configure the simulator to emit it; results.xml is not a waveform.",
      "For finite digital delay/jitter/glitches, use a SystemVerilog manifest environment profile and explicitly wire chipsim_environment.disturbed to the DUT (docs/HDL_ENVIRONMENT.md; examples/hdl/environment). Re-run after edits; replay does not inject stimulus. This is not analog noise or physical calibration.",
      "Record seeds, parameters and vector inputs when using randomized tests. Seed matrices, merged functional coverage and verification-plan management are not built-in features; use explicit tasks/reports if needed.",
      "Do not weaken an expected result to match a failing DUT or treat waveform existence as test success.",
    ],
  },
  waveform: {
    purpose: "Inspect an existing recorded digital waveform.",
    adapters: ["waveform", "compare"],
    minimumInputs: [
      input(
        "Recorded signals",
        [".vcd", "ChipSim waveform JSON"],
        "Locate the original simulation output or prepare/run RTL and a testbench. Do not invent a passing trace or infer a complete design from recorded samples.",
      ),
    ],
    tools: ["Node.js only for inspection/import"],
    outputs: ["waveform.json", "terminal inspection or snapshot"],
    commands: [
      ["--vcd", "TRACE.vcd"],
      ["hdl", "import", "TRACE.vcd", "--out", "NEW_RUN_DIRECTORY"],
    ],
    notes: [
      "No RTL, manifest or simulator is needed to view a supported VCD. It cannot rerun the design or provide source/event debug history by itself. Real/string/event VCD variables and FST/analog traces are outside the current importer.",
      "Comparisons additionally need an explicit mapping JSON and aligned time assumptions; a match is limited to the compared observations.",
    ],
  },
  firmware: {
    purpose:
      "Compile software for a selected CPU and execute it in a matching RTL or emulator platform.",
    adapters: ["firmware", "hdl", "renode", "command"],
    minimumInputs: [
      input(
        "CPU/ISA, ABI and memory map",
        ["RTL/platform definition", "architecture specification"],
        "Select or implement a CPU and its memory/peripheral wiring; establish reset vector, instruction set and address map before writing assembly.",
      ),
      input(
        "Program and startup",
        [".c", ".S", ".s"],
        "Find or author code for that ISA/toolchain, including entry point, stack and initialization needed by the program.",
      ),
      input(
        "Linker layout",
        [".ld"],
        "Create a linker script matching the actual memory map and boot address, not a guessed vendor address.",
      ),
      input(
        "Execution harness",
        ["HDL testbench + HDL manifest", ".resc + .repl"],
        "Prepare a matching RTL memory loader/testbench or Renode platform/script, completion/timeout and observable checks. RTL co-simulation with Renode also needs a project-supplied compiled bridge.",
      ),
    ],
    tools: [
      "Matching cross GCC and objcopy configured on the firmware task",
      "Selected HDL simulator or Renode",
    ],
    outputs: [
      "firmware.elf",
      "firmware.map",
      "firmware.bin",
      "firmware.hex",
      "execution logs and configured traces",
    ],
    example: "examples/design/soc",
    notes: [
      "The built-in firmware adapter selects .c/.s/.S inputs. .asm is toolchain/dialect dependent and is not automatically compiled; configure an explicit command task with the correct assembler and arguments, or convert to supported assembler source after verifying compatibility.",
      "Bind produced ELF/HEX into the consumer and declare it in the HDL assets or emulator inputs. The default objcopy Verilog HEX is byte-oriented; the loader's word width, offsets and endianness must agree.",
      "Assembly does not describe the circuit and fixed-function hardware needs no firmware. The .chip experiment engine does not execute native assembly or ELF.",
    ],
  },
  registers: {
    purpose:
      "Generate a register block or resolve reusable IP before consuming it in RTL tasks.",
    adapters: ["peakrdl", "fusesoc"],
    minimumInputs: [
      input(
        "Register/IP specification",
        ["SystemRDL .rdl", "FuseSoC .core + HDL"],
        "Define the register map/access/reset behavior or find compatible licensed IP with pinned revisions and all dependencies; do not infer behavioral semantics from names.",
      ),
    ],
    tools: ["PeakRDL exporters or FuseSoC, for the selected task"],
    outputs: [
      "SystemVerilog",
      "C header",
      "IP-XACT XML",
      "register JSON",
      "FuseSoC EDAM/backend scripts",
    ],
    example: "examples/design/peripheral",
    notes: [
      "For a local behavioral register experiment without a PDF or EDA tools, use chipsim table registers MAP.csv --width 32 --priority before --name NAME --out NEW_DIRECTORY. Required CSV columns are name,address,mode,reset,mask; explicit storage/side-effect rules only, not generated RTL. See docs/CSV_INPUTS.md.",
      "These are optional entry points. Bind generator outputs to consumers instead of requiring them to exist beforehand. FuseSoC currently performs setup only; declare and lock resolved dependencies. Generated and handwritten RTL are not assumed equivalent.",
    ],
  },
  formal: {
    purpose: "Prove selected properties or compare two HDL implementations.",
    adapters: ["sby", "eqy"],
    minimumInputs: [
      input(
        "Property problem",
        ["HDL assertions/assumptions + .sby", "gold/gate HDL + .eqy"],
        "Write properties and justified environment assumptions for SBY, or produce both implementations and an explicit matching configuration for EQY. Do not manufacture a missing netlist or proof status.",
      ),
    ],
    tools: ["SBY + Yosys + selected solver, or EQY + its configured engines"],
    outputs: ["status", "proof logs", "available counterexamples/partitions"],
    example: "examples/design/peripheral",
    notes: [
      "Formal can run independently of simulation. Simulation testbenches are not formal harnesses; record proof bounds, assumptions and scope. Failed or inconclusive results remain evidence.",
    ],
  },
  physical: {
    purpose:
      "Synthesize and implement RTL using a declared technology and constraints.",
    adapters: ["orfs", "openroad-mcp"],
    minimumInputs: [
      input(
        "Synthesizable design",
        [".v", ".sv", "generated netlist/IP"],
        "Prepare or generate synthesizable RTL and the DUT top; keep behavioral testbench delays and stimulus out of the synthesis fileset.",
      ),
      input(
        "Flow configuration and constraints",
        ["config.mk", ".sdc"],
        "Prepare the real top, clocks, I/O constraints, floorplan, stage/corner/units and report paths for the chosen target; mark unresolved requirements explicitly.",
      ),
      input(
        "Installed technology and flow",
        [
          "ORFS/platform directory",
          "Liberty/LEF/technology files",
          "DRC/LVS decks and dependencies",
        ],
        "Locate or obtain a compatible licensed platform/toolchain, record source/revision, and hash declared dependencies with design lock. Do not fabricate PDK files or signoff reports.",
      ),
    ],
    tools: [
      "ORFS, Yosys, OpenROAD, KLayout and platform dependencies",
      "Optional OpenROAD-MCP for database inspection",
    ],
    outputs: [
      "netlist",
      "SDC",
      "ODB/DEF",
      "SPEF",
      "GDS",
      "metrics JSON",
      "LYRDB",
      "LVSDB",
    ],
    example: "examples/design/peripheral",
    notes: [
      "Configure timing/DRC/LVS report checks and run the corresponding flow stages. A GDS file or successful command alone is not physical verification or foundry signoff.",
      "For the separate pinned IHP Tiny Tapeout/LibreLane adapter, use design guide tinytapeout and docs/TINYTAPEOUT.md; its input contract differs from ORFS.",
      "Bind an existing/generated ODB to finite OpenROAD-MCP calls if inspection is useful; this is optional and does not create a proof of correctness.",
    ],
  },
  model: {
    purpose:
      "Explore a bounded behavior from a manual or an existing teaching model.",
    adapters: ["document", "model", "program"],
    minimumInputs: [
      input(
        "Behavioral starting point",
        [
          "built-in ID",
          "searchable PDF + sourced model JSON",
          "optional .chip experiment",
        ],
        "Use agent context to inspect available models/capabilities. If only a PDF exists, prepare/search it and author bounded behavior with source citations and independent acceptance cases where no reviewed model is available.",
      ),
    ],
    tools: ["Node.js", "Poppler for PDF preparation/source verification"],
    outputs: [
      "prepared source project",
      "trace JSON/CSV/VCD",
      "session/debug JSON",
    ],
    commands: [
      ["--model", "pio"],
      ["agent", "context", "CHIP_OR_PROJECT"],
      ["agent", "prepare", "MANUAL.pdf", "--out", "NEW_PROJECT"],
    ],
    notes: [
      "The built-in demo needs no input file. A PDF alone is not executable hardware. These models/experiments are not automatically synthesizable RTL or native firmware.",
    ],
  },
};

const formats = [
  {
    extensions: [".json"],
    role: "Explicit finite program/capability contract or static Yosys netlist",
    support:
      "program-image consumes chipsim-program and chipsim-program-contract v1 JSON. --netlist inspects Yosys modules/cells/ports without simulation values. Inspect the declared format; an arbitrary JSON file is not an executable chip.",
    guide: "programmable",
  },
  {
    extensions: [".csv"],
    role: "Developer-authored register maps or normalized model stimulus",
    support:
      "table registers creates a bounded register model/session without a PDF. --inputs accepts tick,signal,value CSV; table stimulus validates and converts it to JSON. These are explicit binary/word rules, not inferred RTL or analog timing.",
    guide: "registers",
  },
  {
    extensions: [".v", ".sv"],
    role: "Hardware or HDL testbench source",
    support:
      "External HDL simulation; synthesizable subsets feed synthesis. A source file alone may lack stimulus, a top or dependencies.",
    guide: "rtl",
  },
  {
    extensions: [".f", ".flist", ".lst"],
    role: "Ordered local Verilog source list",
    support:
      "Review project-relative paths, nested file lists, include directories and simple global defines with review_context. Build scripts and shell substitutions are unsupported.",
    guide: "rtl-review",
  },
  {
    extensions: [".vhd", ".vhdl"],
    role: "VHDL hardware/testbench",
    support:
      "External GHDL simulation; the supplied physical flow expects Verilog-compatible RTL/netlists.",
    guide: "rtl",
  },
  {
    extensions: [".vcd"],
    role: "Recorded digital signal values",
    support:
      "Direct import/replay and simulation output, not executable RTL, a testbench or a proof.",
    guide: "waveform",
  },
  {
    extensions: [".asm"],
    role: "Assembly in a toolchain-specific dialect",
    support:
      "Conditional via an explicit assembler task; no universal ISA/parser or automatic .asm input selection.",
    guide: "firmware",
  },
  {
    extensions: [".s", ".S", ".c"],
    role: "Firmware source",
    support:
      "The firmware adapter invokes a configured cross compiler; execution additionally needs the matching CPU/platform.",
    guide: "firmware",
  },
  {
    extensions: [".py", "Makefile"],
    role: "cocotb testbench and simulator configuration",
    support:
      "External cocotb task consumes HDL and emits xUnit results plus configured waveforms.",
    guide: "testbench",
  },
  {
    extensions: [".chip"],
    role: "ChipSim experiment script",
    support: "Drives a declared model; not native assembly.",
    guide: "model",
  },
];

export function designGuidance() {
  return {
    command: ["design", "guide"],
    optional: true,
    description:
      "Choose inputs by goal; inspect existing files, then create/find/prepare missing prerequisites before execution. This is advisory, not an enforced workflow.",
    documentation: installed("docs/DESIGN_INPUTS.md"),
    lifecycle: lifecycleDiscovery(),
    topics: Object.keys(recipes),
  };
}

export function designGuide(topic = "overview") {
  if (topic !== "overview" && !Object.hasOwn(recipes, topic)) {
    const error = new Error(
      "Unknown guide topic: " +
        topic +
        ". Use overview or " +
        Object.keys(recipes).join(", ") +
        ".",
    );
    error.exitCode = 2;
    throw error;
  }
  const recipe = recipes[topic];
  return {
    format: "chipsim-design-guide",
    version: 1,
    topic,
    ...designGuidance(),
    agentPreparation: [
      "Choose the smallest useful target from the user's intent and existing files. Recipes are optional: skip irrelevant stages, revisit them or combine them with an existing workflow.",
      "Inventory existing inputs, generated inputs, missing files and missing tools. Reuse valid project work; do not overwrite files or ask for generated outputs as mandatory uploads.",
      "For missing inputs, search the project/installed examples first; author design RTL, harnesses and configuration within the requested scope, or locate compatible licensed upstream IP/tool/PDK sources and record revisions. Do useful preparation before running; explain actual blockers.",
      "Resolve material unknowns such as ISA, interfaces, memory map and clock/reset requirements from available evidence or ask for them. Record reasonable illustrative choices as assumptions; never present them as vendor facts.",
      "Declare every consumed source, helper, header, test vector and configuration. For generated files, add a producer task and an artifact binding; do not require the file to pre-exist or insert placeholder evidence.",
      "Probe required installed tools with doctor after inputs exist. Tool installation follows the agent's existing permissions; this guidance does not install tools, providers or modify agent settings.",
      "Run an appropriate check/simulation, inspect failures and artifacts, and report scope and remaining gaps. Logs, waveforms, reports, proofs and layout come from real execution; never fabricate passing results.",
    ],
    formats,
    workflows: Object.entries(recipes).map(([id, r]) => ({
      id,
      purpose: r.purpose,
      command: ["design", "guide", id],
    })),
    ...(recipe
      ? {
          recipe: {
            ...recipe,
            ...(recipe.example ? { example: installed(recipe.example) } : {}),
            ...(recipe.verificationExample
              ? { verificationExample: installed(recipe.verificationExample) }
              : {}),
          },
        }
      : {}),
    starter: {
      directory: installed("examples/design/minimal"),
      files: [
        "counter.v",
        "counter_tb.v",
        "sim.project.json",
        "chipsim.design.json",
        "chipsim.lock.json",
      ],
      action:
        "Copy to a new directory or adapt the source/manifest examples to the requested design. The first three files suffice for hdl run; all five support managed design run. This command only describes them and writes nothing.",
      target: "simulation",
    },
    documentation: {
      inputs: installed("docs/DESIGN_INPUTS.md"),
      design: installed("docs/DESIGN.md"),
      hdl: installed("docs/HDL.md"),
      rtlReview: installed("docs/RTL_REVIEW.md"),
      environment: installed("docs/HDL_ENVIRONMENT.md"),
      csv: installed("docs/CSV_INPUTS.md"),
      circuit: installed("docs/CONNECTED_CIRCUITS.md"),
      circuitAgent: installed("docs/AGENT_CIRCUITS.md"),
      programming: installed("docs/PROGRAMMING.md"),
      connections: installed("docs/AGENT_CONNECTIONS.md"),
      workbench: installed("docs/WORKBENCH_MCP.md"),
      tinytapeout: installed("docs/TINYTAPEOUT.md"),
    },
    argumentConvention:
      "Command arrays omit the chipsim executable. Uppercase placeholders are replaced with actual paths/IDs; never pass them literally. Commands are alternatives or suggestions, not an automatic sequence.",
  };
}
