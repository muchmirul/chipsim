# ChipSim

ChipSim is a terminal workbench for digital hardware. Simulate a circuit
and trace signal changes back to Verilog or VHDL source. Coding agents can
run the same checks from the command line or through the Model Context
Protocol (MCP).

[Quick start](#quick-start) · [VerilogEval](#chipsim-mcp-on-verilogeval) ·
[HDL debugging](#run-and-debug-hdl) · [RTL review](docs/RTL_REVIEW.md) ·
[Design projects](#design-projects) · [RISC-V](#risc-v-projects) ·
[Coding agents](#coding-agents) · [Models and datasheets](#models-and-datasheets)

Use `main` for chip design, simulation, verification and agent tools.
For hardware training exercises, see the [`rl-env` branch](https://github.com/muchmirul/chipsim/tree/rl-env#rl-curriculum-progress).

[Why we build ChipSim and its RL environment](theory.md)

## ChipSim MCP on VerilogEval

**Inkling-ChipSim passed 103 of 156 tasks with feedback, up from 92 by
inspection.** In a local study on NVIDIA's VerilogEval v2, each model
reviewed its draft twice, once by inspection and once with compiler and
simulation feedback from [ChipSim MCP](#mcp). A separate grader tested
both answers.

| Model | Inspection | With ChipSim MCP | Net gain |
| --- | ---: | ---: | ---: |
| Inkling-ChipSim | 92 (59.0%) | **103 (66.0%)** | +11 |
| Inkling after supervised fine-tuning | 84 (53.8%) | **100 (64.1%)** | +16 |
| Qwen4-35B-A3B | 104 (66.7%) | 113 (72.4%) | +9 |
| Muse Glimmer 1.5 30B | 133 (85.3%) | 137 (87.8%) | +4 |

Only the two Inkling gains were statistically significant after correction
for multiple comparisons. Of the 12 tasks Inkling-ChipSim solved only with
feedback, six drafts had compile errors and six produced incorrect outputs.
Inspection alone solved one task that the assisted review missed.

[Results for all models, methods and limitations](reports/verilogeval/README.md) ·
[Results CSV](reports/verilogeval/results.csv) · [Run a paired comparison](docs/RTL_COMPARISON.md)

## Quick start

Use **Node.js 22.13+** and a terminal at least **80 × 24**. The six built-in
experiments run directly from the checkout with no extra dependencies.

```sh
git clone --branch main https://github.com/muchmirul/chipsim.git chipsim-main
cd chipsim-main
node scripts/chipsim.mjs --model pio
```

For both branches on one machine, see [the two-checkout setup](docs/DEVELOPMENT.md#work-on-both-branches).

### Trace a missing acknowledgement

The programmable I/O (PIO) example sends eight bits and waits for an
acknowledgement (ACK). Compare a successful transfer with one that times out.

1. Press **Space** to play the transfer. It succeeds at tick **35**.
2. Press **Y** to capture the reference.
3. Press **p**, select **ACK** and choose `missing`.
4. Press **D** to compare. At tick **35** the new run is still waiting.
   It times out at tick **40**.

![PIO waveforms and register values at the selected tick](docs/screenshots/waveforms.png)

| To do this | Press |
| --- | --- |
| Step backward or forward and inspect the current event | `h` / `l`, then Enter |
| Switch between waveforms, hardware blocks and the event log | `1`, `2`, `3` |
| Follow state changes or see which bits moved | `g` or `v` |
| Change the model or edit its parameters | `m` or `p` |
| Save a session or export CSV, JSON or VCD | `S` or `x` |
| Show help or quit | `?` or `q` |

Press **m** to try PRU, FlexIO, PSoC UDB, XMOS or eTPU. In these examples,
each tick is one model step. The 1 ns spacing in exported waveform files
is a display convention. See [visual inspection](docs/VISUALIZATION.md)
and [terminal controls](docs/TUI.md).

### Inspect one tick from a script

Use `--snapshot` to print one frame. Compare the PIO state after the last
bit leaves the device and when the acknowledgement arrives.

```sh
node scripts/chipsim.mjs --model pio --view states --at 32 --snapshot
node scripts/chipsim.mjs --model pio --view states --at 35 --snapshot
```

Look for `state wait` in the first frame and `state success` in the second.
Switch to `--view flow --at 2` to inspect the first bit the receiver captured.

### Optional command-line installation

The remaining examples use `chipsim`. From `chipsim-main`, use
`node scripts/chipsim.mjs` to run this branch directly. A global install
can replace an existing `chipsim` command.

```sh
npm install --global --prefix "$HOME/.local" --ignore-scripts "$PWD"
export PATH="$HOME/.local/bin:$PATH"
chipsim agent doctor
```

Keep the checkout and add the `export` line to your shell configuration.
Install simulators and other hardware tools separately as needed.

## Run and debug HDL

Open an existing Value Change Dump (VCD) waveform with `chipsim --vcd trace.vcd`.
It shows signal values at simulator timestamps. To see which line of hardware
description language (HDL) code drove a signal, record a debug session.

### Trace a signal to its source

Install the [Icarus or GHDL observer builds](docs/HDL_DEBUG.md). ChipSim
links source code, register-transfer level (RTL) connections and signals.
This Verilog counter needs the Icarus observer and a fresh output directory.

```sh
chipsim hdl doctor --debug
chipsim --hdl examples/hdl/counter-verilog.project.json --hdl-out tmp/counter-debug
```

Press **I** to see all three panes, **/** to find a signal and **h** or **l**
to step through events. Two events can share a timestamp. The panes follow
the selected event, so you can inspect the assignment that changed the value.
Use Tab to open the schematic.

Replay the recording without a simulator using
`chipsim --hdl-debug tmp/counter-debug/debug.json`.

### Compare Verilog and VHDL

With stock Icarus and GHDL, use `--no-debug` for waveform capture. These two
adders implement the same operation. The comparison file pairs their signals.

```sh
chipsim hdl run examples/hdl/adder-verilog.project.json --no-debug --out tmp/verilog-run
chipsim hdl run examples/hdl/adder-vhdl.project.json --no-debug --out tmp/vhdl-run
chipsim hdl compare tmp/verilog-run/trace.vcd tmp/vhdl-run/trace.vcd \
  --map examples/hdl/adder-compare.json
```

Map signals of compatible widths. When comparing HDL against a behavioral
model, specify how long each model tick represents.

If the traces disagree, start at the first differing timestamp. Check the
mapped inputs before debugging the outputs. The testbenches may have driven
different values. By default ChipSim compares both waveforms at every
recorded change, so a short pulse between clock edges can explain a mismatch.
The [HDL guide](docs/HDL.md#map-signals-and-time-explicitly) explains how
to compare only at chosen sample times.

For a timing experiment, use the [SystemVerilog examples](examples/hdl/environment/README.md)
to introduce delay, seeded jitter or glitches. The testbench drives the
disturbed input and records the nominal signal alongside it. The saved edge
schedule lets you reproduce the digital stimulus. See [environment profiles](docs/HDL_ENVIRONMENT.md).

## Design projects

A project connects source files, tool settings and verification targets.
Each run records the inputs it used, including uncommitted edits. You can
trace an artifact back to its producer and see which checks need repeating
after a change.

Already have RTL? Run `chipsim design guide rtl` to check the required inputs.
Use `chipsim design init NEW_PROJECT` to create the project manifests, then
add your source files and testbench. The [project contract](docs/DESIGN.md#project-contract)
explains how to declare tasks, dependencies and outputs.

### Run the counter

Copy the [counter](examples/design/minimal) to a new directory. Its testbench
checks reset, counting, hold and wraparound.

```sh
cp -R examples/design/minimal ../my-chip
```

For **stock Icarus**, open `../my-chip/chipsim.design.json` and add
`"debug": false` inside `tasks.simulate.options` next to `"project"`.
With the **Icarus observer**, run the example as supplied.

```sh
chipsim design doctor --project ../my-chip --target simulation
chipsim design run --project ../my-chip --target simulation
chipsim design status --project ../my-chip --target simulation
chipsim --design ../my-chip
```

Press Tab to move through **Project**, **Pipeline**, **Artifacts** and
**Checks**. Open an artifact to inspect its inputs, consumers and results.
Press **0** to return to the project.

### Follow a job and check the result

`design run` returns a job ID. The job continues after you close the terminal.
Replace `JOB_ID` with that ID to reconnect.

```sh
chipsim job status JOB_ID --project ../my-chip --wait --timeout-ms 1000
chipsim job logs JOB_ID --project ../my-chip --offset 0 --limit 16384
chipsim checks --project ../my-chip --target simulation
```

Use the returned log cursor as the next offset. The timeout limits how long
the status command waits. To stop a running job explicitly, use
`chipsim job cancel JOB_ID --project ../my-chip`.

If a tool fails, inspect the saved diagnostics. To repeat the same inputs
after fixing a tool installation, use `chipsim job retry JOB_ID --project ../my-chip`.
Run `design run` again to include source edits. The [recovery checks](docs/DESIGN.md#recovery-checks)
show why a prior pass can become stale.

**Check `ready` before using the result.** A target needs a policy that
names its required checks. Every required check must pass for the current
inputs. A job can finish successfully while the target still reports
`ready: false`. Inspect `checks.requirementCoverage` to see which requirements
the checks cover.

### Share a reproducible result

Once the job finishes, use its `job.run` value as `RUN_ID`. Export to a new
directory. The bundle contains the snapshot and the evidence it depends on.

```sh
chipsim artifact verify RUN_ID --project ../my-chip
chipsim artifact export RUN_ID --project ../my-chip --out ../evidence-bundle
```

To inspect the bundle offline in another existing project, run
`chipsim artifact import ../evidence-bundle --project ../another-project`.
To rerun it, supply compatible tools and the locked dependencies.
See [design projects and evidence](docs/DESIGN.md).

### Go beyond the counter

| Goal | Example or guide |
| --- | --- |
| Check a FIFO through simulation, synthesis, netlist simulation and equivalence | [Ready/valid FIFO](examples/design/ready-valid-fifo/README.md) |
| Map OpenTitan testplans to simulation seeds, waveform evidence and formal checks | [Verification campaigns](docs/VERIFICATION.md) |
| Generate registers, run cocotb, or test firmware against an RV32I core | [Integration examples](examples/design/README.md) |
| Inspect timing, layout and DRC/LVS reports from OpenROAD and KLayout | [Physical checks](docs/DESIGN.md#physical-report-checks) |
| Trace pin requirements to proofs and package a Tiny Tapeout submission | [Lean verification](docs/LEANHARDWARE.md) and [power controller](example/power-controller/README.md) |

Physical checks cover the configured corners, constraints and rule decks.
The [manufacturing workflow](docs/MANUFACTURING.md) produces a local archive.
The manufacturer reviews submissions separately.

## RISC-V projects

Use the [RISC-V extension](docs/RISCV.md) to test firmware against PicoRV32
or Ibex RTL. This example checks how PicoRV32 handles a timer interrupt
on a system with an APB bus.

```sh
chipsim riscv doctor
chipsim riscv init my-soc --cpu picorv32 --bus apb --wait 2
chipsim design plan --project my-soc --target irq
```

For the interrupt test, check that `chipsim riscv doctor` finds
`riscv64-unknown-elf-gcc`, `riscv64-unknown-elf-objcopy`, `iverilog` and `vvp`.

```sh
chipsim design run --project my-soc --target irq --wait
chipsim checks --project my-soc --target irq
```

Look for `job.ready: true` and passing checks for the interrupt request,
acknowledgement and return to the program.
For instruction-level replay, pass the run ID from `job.run` to
[`chipsim riscv debug`](docs/RISCV.md#start-with-picorv32).

## Coding agents

The [agent harness](docs/AGENT_HARNESS_PLAN.md#local-results) supports
planning, repair and job recovery across CLI, MCP, Pi and Prime Agent.
Physical release and model evaluation have separate acceptance checks.

Read the project's `AGENTS.md` and the [agent quickstart](docs/AGENT_QUICKSTART.md).
Use your own model and choose one connection. The shell example uses
[`../my-chip` from the counter walkthrough](#run-the-counter).

### Shell

```sh
chipsim agent help
chipsim design guide rtl
chipsim workbench workflow_plan --project ../my-chip \
  --input '{"goal":"simulation","target":"simulation","focus":"repair"}'
```

The planner lists the next steps without launching a job. Review the
[callable actions](docs/WORKBENCH_MCP.md#follow-a-planner-action) before execution. See [design recipes](docs/DESIGN_INPUTS.md)
for other inputs.

### MCP

Install the optional server dependencies from the checkout. Configure your
client to launch the second command with an absolute project path.

```sh
npm ci --prefix extensions/mcp
chipsim mcp --project /absolute/path/to/project
```

Call `chipsim_project` to confirm the project root and available tools. Read
`chipsim://guide/agent` for the workflow. For an existing RTL directory, run
`chipsim_project_preflight` to check the inputs before starting a job.
Managed commands can execute project code, so use a trusted project or an
isolated environment.

For RISC-V, point the server at the generated `my-soc` directory. Run
`chipsim_project_preflight` with `{"integration":"riscv"}` and review the
[firmware and interrupt checks](docs/RISCV.md#check-the-integration-contract).

For multiple designs, use `chipsim mcp --workspace FILE` and call
`chipsim_workspace_projects` to select a project. The [connection guide](docs/AGENT_CONNECTIONS.md)
covers client setup and reload checks. The [workbench guide](docs/WORKBENCH_MCP.md)
covers editing, running jobs and inspecting evidence.

### Pi and prime-agent

Choose the [native extension](docs/AGENT_EXTENSIONS.md) command for your host.

```sh
# Pi
pi install /absolute/path/to/chipsim-main

# prime-agent
prime-agent package install /absolute/path/to/chipsim-main
```

Open `chipsim --agent /path/to/project` and press **8** to follow
[agent activity](docs/AGENT_WORK.md). Press **o** to inspect linked evidence
or **L** for job logs. Verify reported results against the hardware checks.

### Evaluate RTL candidates

Start with `chipsim benchmark list` and `chipsim benchmark describe --benchmark alu8`.
The [evaluation guide](docs/EVOLUTION.md) shows how to run a candidate,
reproduce a failing case and compare measured results. Rank only candidates
with `measured: true`.

For a persistent search, use Pi Durable's ChipSim evaluator. Track progress
with the Pi job ID and verify the finalist with a fresh ChipSim run.
[Project objectives](docs/EVOLUTION_OBJECTIVES.md) define correctness checks,
metrics and units. The [worked example](examples/evolutionary-example/project-workflow/README.md)
measures simulation activity. Measuring power, performance or area requires
reports from the corresponding tools.

### Inkling 2 Mini post-training

Inkling 2 Mini completed 100 training updates on logic expressions.
The [`rl-env` branch](https://github.com/muchmirul/chipsim/tree/rl-env#rl-curriculum-progress)
provides the `chipsim rl` commands for scripted hardware exercises.
Independent reproduction and model trials on those exercises remain open.

## Models and datasheets

### Start with a register map

Use the bundled CSV files to build a 32-bit register bank and drive it with
a sequence of input events. Each stimulus row specifies `tick,signal,value`.

```sh
chipsim table registers examples/csv/registers.csv --width 32 --priority after \
  --name "Example CSR" --out tmp/csv-bank
chipsim --document tmp/csv-bank/source.csv --model tmp/csv-bank/session.json \
  --inputs examples/csv/stimulus.csv
```

Press **6** for registers and **l** to step forward. At tick 3, `STATUS`
becomes `0x03`. At tick 4, writing `0x01` clears only the lowest bit,
leaving `0x02`. The map calls this rule `w1c` (write one to clear).

The [CSV guide](docs/CSV_INPUTS.md) defines the columns and event order.
For logic with state, use [behavior tables](docs/BEHAVIOR_TABLES.md) or
[connected circuits](docs/CONNECTED_CIRCUITS.md) to specify wiring and
next-state rules.

### Work from a datasheet

Install Poppler's `pdfinfo` and `pdftotext` and supply a searchable PDF up to
**80 MiB**. Follow [private reference setup](docs/LOCAL_REFERENCES.md) to
set `CHIPSIM_REFERENCE_ROOT`. Vendor PDFs stay outside the repository.

ChipSim can compile [reviewed profiles](docs/DOCUMENT_PROFILES.md) for exact
document revisions and [supported function tables](docs/FUNCTION_TABLES.md).
For other manuals, preparation may produce only indexed pages. Use the
[model format](docs/MODEL_FORMAT.md) to define missing behavior and assumptions.
Source checks verify the document hash, page citations and acceptance cases.

For example, prepare the reviewed ESP32-C6 manual in a new directory and
open the GPIO experiment.

```sh
chipsim agent prepare "$CHIPSIM_REFERENCE_ROOT/docs/references/esp32-c6/espressif-esp32-c6-trm.pdf" \
  --out ../chip-work
chipsim agent context ../chip-work --model esp32c6-gpio
chipsim --document ../chip-work/manual.pdf \
  --model ../chip-work/models/esp32c6-gpio.model.json \
  --program examples/esp32c6-gpio.chip
```

Press **9** for the program, **N** to step or **C** to continue. The
[`.chip` program](docs/PROGRAMMING.md) enables the logical GPIO driver,
pulses it and checks latch readback. It models register behavior and omits
pin routing. Native firmware needs a compatible processor or platform.

Save a session with **S**. To verify its sources later, supply the original
PDF again.

### Check the same GPIO experiment from a script

```sh
chipsim agent program-check examples/esp32c6-gpio.chip \
  --model ../chip-work/models/esp32c6-gpio.model.json --project ../chip-work
chipsim agent program-run examples/esp32c6-gpio.chip \
  --model ../chip-work/models/esp32c6-gpio.model.json --project ../chip-work \
  --out ../chip-work/runs/gpio-pulse
```

`program-check` verifies the source, model cases and program syntax.
`program-run` executes the assertions and saves a trace and replayable session.
Choose a fresh output directory each time. To review completed runs as an
agent publishes them, open `chipsim --watch ../chip-work` in another terminal.
See [example programs](examples/programs/README.md) and the
[agent workflow](docs/AGENT_WORKFLOW.md).

## Development and license

Run `npm ci`, `npm test` and `npm run verify` from the checkout. Public checks
skip cases that require private manuals. With `CHIPSIM_REFERENCE_ROOT` set,
run `npm run test:references -- --verify` for those cases. The
[development guide](docs/DEVELOPMENT.md) lists tool-specific suites and
the [changelog](docs/CHANGELOG.md) records behavior changes.

Original ChipSim code uses the [MIT license](LICENSE). See
[acknowledgments](ACKNOWLEDGMENTS.md), [third-party notices](THIRD_PARTY_NOTICES.md)
and [licensing notes](docs/LICENSING.md) for integration credits and exceptions.
