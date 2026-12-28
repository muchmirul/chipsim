# ChipSim

ChipSim is a terminal workbench for digital hardware. Simulate a circuit,
trace a signal back to the RTL that drove it, and compare a fix against the
original run. Coding agents can run the same checks through the CLI or MCP.

**[Inkling 2 Mini post-training is underway](#rl-curriculum-progress).**
NoHalt is training the model to test logic expressions with ChipSim and use
simulation results to correct its answers.

[Quick start](#quick-start) · [HDL debugging](#run-and-debug-hdl) ·
[Design projects](#design-projects) · [Coding agents](#coding-agents) ·
[RL curriculum](#rl-curriculum-progress) · [Models and datasheets](#models-and-datasheets)

## Quick start

Use **Node.js 22.13+** and a terminal at least **80 × 24**. The six built-in
experiments run directly from the checkout with no extra dependencies.
These instructions use the `rl-env` branch.

```sh
git clone --branch rl-env https://github.com/muchmirul/chipsim.git
cd chipsim
node scripts/chipsim.mjs --model pio
```

### See what happens when a device stops responding

The PIO example sends eight bits and waits for an acknowledgement (ACK).
Try losing the ACK and find the first tick where the two runs differ.

1. Press **Space** to play the default transfer. It finishes at tick **35**.
2. Press **Y** to save that run as the reference.
3. Press **p** and change ACK to `missing`.
4. Press **D** to compare. At tick **35** the original transfer succeeds
   while the new one keeps waiting. It times out at tick **40**.

![PIO waveforms and register values at the selected tick](docs/screenshots/waveforms.png)

| To do this | Press |
| --- | --- |
| Step backward or forward and inspect the current event | `h` / `l`, then Enter |
| Switch between waveforms, hardware blocks and the event log | `1`, `2`, `3` |
| Follow state changes or see which bits moved | `g` or `v` |
| Change the model or edit its parameters | `m` or `p` |
| Save a session or export CSV, JSON or VCD | `S` or `x` |
| Show help or quit | `?` or `q` |

The PIO, PRU, FlexIO, PSoC UDB, XMOS and eTPU examples teach transfer
mechanisms. Each tick represents one model step. Even when a VCD export
labels ticks as 1 ns, the model makes no prediction about physical timing.
See [visual inspection](docs/VISUALIZATION.md) and [terminal controls](docs/TUI.md).

### Inspect one tick from a script

Use `--snapshot` to print a single frame in a shell, CI log or agent session.
These commands show the PIO state just after the last bit leaves the device
and again when the acknowledgement arrives.

```sh
node scripts/chipsim.mjs --model pio --view states --at 32 --snapshot
node scripts/chipsim.mjs --model pio --view states --at 35 --snapshot
```

Look for `state wait` in the first frame and `state success` in the second.
Switch to `--view flow --at 2` to inspect the first bit the receiver captured.

### Install the CLI

The remaining examples use `chipsim` from the repository root. To run them
without installing, substitute `node scripts/chipsim.mjs` for `chipsim`.

```sh
npm install --global --prefix "$HOME/.local" --ignore-scripts "$PWD"
export PATH="$HOME/.local/bin:$PATH"
chipsim agent doctor
```

Keep the checkout and add the `export` line to your shell configuration.
Install simulators and other hardware tools separately as needed.

## Run and debug HDL

**Have a waveform already?** Open it with `chipsim --vcd trace.vcd`.
ChipSim preserves simulator timestamps. To see which process changed a signal,
capture a debug recording when you run the design.

### Trace a signal to its source

Install the [Icarus or GHDL observer builds](docs/HDL_DEBUG.md). ChipSim
captures linked source, RTL and signals by default. Run this Verilog counter
with the Icarus observer and choose a fresh output directory for each run.

```sh
chipsim hdl doctor --debug
chipsim --hdl examples/hdl/counter-verilog.project.json --hdl-out tmp/counter-debug
```

Press **I** to see all three panes, **/** to find a signal and **h** or **l**
to step through events. Two events can share a timestamp. The panes follow
the selected event, so you can inspect the assignment that changed the value.
Use Tab to open the schematic.

Reopen the recording on a machine without a simulator with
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

Copy the [minimal design](examples/design/minimal) to a new directory. Its
testbench checks reset, counting, hold and wraparound. Use the Icarus observer
above, or set the task's `options.debug` to `false` for stock Icarus.

```sh
cp -R examples/design/minimal ../my-chip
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
Run `design run` again to include source edits.

**Check `ready` before using the result.** A target needs a policy that
names its required checks. Every required check must pass for the current
inputs. A job can finish successfully while the target still reports
`ready: false`. Inspect `checks.requirementCoverage` to see which requirements
the checks cover.

### Share a reproducible result

Use the run ID from the project and a new export directory. The bundle
includes the verified snapshot and the evidence from its dependencies.

```sh
chipsim artifact verify RUN_ID --project ../my-chip
chipsim artifact export RUN_ID --project ../my-chip --out ../evidence-bundle
chipsim artifact import ../evidence-bundle --project ../another-project
```

You can inspect the bundle offline. To rerun it, supply compatible tools and
the locked dependencies. See [design projects and evidence](docs/DESIGN.md).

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

## Coding agents

Start with the project's `AGENTS.md` and the [agent quickstart](docs/AGENT_QUICKSTART.md).
Bring your own model and provider. Choose the connection your agent supports.

### Shell

```sh
chipsim agent help
chipsim design guide rtl
chipsim design status --project ../my-chip --target simulation
```

The first command lists installed guides and examples. The second explains
which files you need for RTL simulation. The last reports current checks and
suggests what to do next. For other inputs, see [design recipes](docs/DESIGN_INPUTS.md).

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

For multiple designs, use `chipsim mcp --workspace FILE` and call
`chipsim_workspace_projects` to select a project. The [connection guide](docs/AGENT_CONNECTIONS.md)
covers client setup and reload checks. The [workbench guide](docs/WORKBENCH_MCP.md)
covers editing, running jobs and inspecting evidence.

### Pi and prime-agent

Install the [native extension](docs/AGENT_EXTENSIONS.md) with the command for your host.

```sh
pi install /absolute/path/to/chipsim
prime-agent package install /absolute/path/to/chipsim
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

## RL curriculum progress

**Inkling 2 Mini · 28 December 2026.** NoHalt recorded **80 of 100 planned
updates accepted** in Phase 1. The model practices testing small logic
expressions, revising answers after counterexamples and citing the simulation
job that verified each answer.

ChipSim's hardware curriculum has its own [readiness criteria](plan-temp.md#readiness-at-each-level).
All [26 P0 development runs](extensions/rl/EVIDENCE.md) used scripted solutions
on CPU. P0 model training and held-out evaluation are still pending.

| Level | Scope | Training readiness |
| --- | --- | --- |
| P0 · Foundations | 26 assignments across six circuits | Grader v2 awaits independent reproduction |
| P1 · Digital engineering | Arbiters, pipelines, memory and buses | Planned |
| P2 · Advanced hardware | DMA, firmware, clock crossings and formal verification | Planned |
| P3 · System integration | CPU, peripherals, physical checks and release | Planned |

Why repeat the grading checks? Six [faulty submissions](rl-foundations-audit.md#what-the-grader-missed)
passed public simulation and earned full credit under the original grader.
[Grader v2](extensions/rl/EVIDENCE.md#v2-grading) rejected all six and
accepted six alternative correct implementations. A second operator still
needs to reproduce these results on another machine.

List the assignments or run the original scripted FIFO repair. The demo
requires POSIX, Python 3.10+, Icarus Verilog and a new output directory.

```sh
chipsim rl curriculum list
chipsim rl demo tmp/fifo-demo
```

The demo inspects a failing trace, repairs the RTL and submits it for
independent grading. Expect six charged calls and reward 1. To reproduce the
results, [run the P0 controls](docs/RL_ENVIRONMENT.md#run-the-controls)
and [replay both FIFO controls](test/fixtures/rl-fifo-v1/README.md) on a clean machine.
Keep the [operator runbook](documentation.md) private during an episode.
Give the solver only its [task instructions](extensions/rl/agents.md).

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

Press **6** to open the registers and step through ticks **3** and **4**.
The input sets both low bits of `STATUS` to 1. Writing `0x01` then clears
only the lowest bit, leaving `0x02`. This is the write-one-to-clear rule
specified by `w1c` in the map.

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
