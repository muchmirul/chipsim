# Versioned design workbench

For RTL repairs run `chipsim design guide rtl-review`. The
[RTL review adapter](RTL_REVIEW.md) compares fresh runs against a shared
specification, traces mismatches and can require a passing candidate before
promotion. Both examples use the managed target `review`.

The [text-first workbench](WORKBENCH_MCP.md) adds shared file/candidate/revision services, optional MCP, stable linked inspection and request-id deduplication. Optional `engineering` metadata declares role paths and requirement links. `program-image` validates explicit finite control-image contracts without changing hardware. The [Tiny Tapeout adapter](TINYTAPEOUT.md) runs pinned native LibreLane/precheck flows and preserves physical reports. Run comparisons include check verdicts, named metrics with units/context, and captured hardware/program/test/constraint role identity; unknown context never produces an invented numeric score.

On `main`, [diagnose a failed job](WORKBENCH_MCP.md#follow-a-planner-action)
using its recorded snapshot, then rerun the target after edits. To
[compare a constrained candidate](WORKBENCH_MCP.md#compare-one-physical-candidate),
keep the library, constraints, test inputs and tool identities fixed.

The native `circuit` adapter captures connected-model sources and compiler
identity, with explicit `check`, `build`, `run` or `verify` operations. It emits
separate coverage/native simulation/correspondence checks and portable
`circuit-session` artifacts. Choose the needed checks in the target policy;
execution success alone is insufficient. See [CONNECTED_CIRCUITS.md](CONNECTED_CIRCUITS.md).

ChipSim records managed work as **input snapshot → task attempt → artifacts →
checks**. A snapshot captures dirty working files as well as effective task
configuration, tool identities, and declared dependency locks. A waveform, proof
result, netlist, physical database, and layout remain in their native formats.
ChipSim stores descriptors and links around them, rather than converting all
payloads to JSON.

## Start a project

For an agent choosing where to start, use `chipsim workbench workflow_plan --project PROJECT` or the equivalent MCP tool. Pick a goal and use the stage playbooks to decide which targets and evidence the deliverable needs. `design plan` captures the execution plan for a configured target. [Digital chip lifecycle](CHIP_LIFECYCLE.md)

Use `chipsim design guide [TOPIC]` and [input preparation](DESIGN_INPUTS.md)
when starting from an idea or partial files. The optional recipes cover minimum
files, testbenches, missing-input preparation and installed starter paths. The
[minimal counter](../examples/design/minimal) is a complete five-file managed
simulation project; its two HDL files and HDL manifest also run standalone.

```sh
chipsim design commands
chipsim design init ./chip-work
# Edit chip-work/chipsim.design.json and add the HDL project and source files.
chipsim design doctor --project ./chip-work
chipsim design plan --project ./chip-work --target simulation
chipsim design run --project ./chip-work --target simulation
chipsim --design ./chip-work
```

`design commands` returns machine-readable command arguments, option bounds,
effects and native integration formats without requiring a project. The same
definitions validate the workbench CLI. `design status --project ./chip-work
--target simulation` reports current readiness, required checks, the latest run,
active jobs, task/tool availability and suggested literal argument arrays. It
does not probe tool versions or execute tasks. A successful status query can
report `ready: false`; `checks` still exits unsuccessfully when readiness is blocked.

For an agent control loop, start a job, poll it briefly, and inspect the result:

```sh
chipsim design run --project ./chip-work --target simulation
chipsim job status JOB_ID --project ./chip-work --wait --timeout-ms 1000
chipsim job logs JOB_ID --project ./chip-work --offset 0 --limit 16384
chipsim design status --project ./chip-work --target simulation
```

`--timeout-ms` accepts 1–60000 and requires `--wait` on run, retry or one job's
status. Timeout returns the job with `waitingStopped: true`, `waitReason: "timeout"`;
the accepted job continues. An unbounded `--wait` retains its one-day limit.
Save log `cursor` as the next byte offset even when `nextOffset` is null: null
means the current end of the file, and running jobs can append more bytes later.

Native HDL stdout/stderr stream into these same logs as `[TASK STAGE CHANNEL]`
entries, including compile errors and `$fatal` diagnostics. UTF-8 values survive
split writes. Stage diagnostics retain their 1 MiB bound and the cumulative log
retains its 16 MiB bound; a log-write failure fails the task. Failed task entries
in `job status` include `diagnostic.message` and an `artifact` ID for the full
native/execution report. Job and `design status` summaries expose the same
diagnostics. Query stdout remains one JSON result.

The terminal header reports the selected target as READY, BLOCKED or NO RUN and
names its current run. Stale history is labelled with the older target and short
run ID. Historical stale results do not replace current readiness or an inspected
recording/cursor. A target without a captured run is distinct from stale evidence.

The [ready/valid FIFO](../examples/design/ready-valid-fifo/README.md) connects
scoped debug, RTL regression, Yosys synthesis, generated-netlist simulation and
EQY induction through ordinary adapters and bindings, with an independent
scoreboard and a reversible negative control. `design guide rtl` returns its
installed `recipe.verificationExample` path.

Initialization creates both manifests without overwriting either existing file.
The generated target expects a `sim.project.json` using the existing HDL manifest
format. The supplied `examples/design/peripheral` project is runnable with Icarus
and provides additional targets for the external tools. It is illustrative
hardware, not a vendor-derived model.

`design run` returns a job ID after acceptance. A detached Node worker continues
after the initiating terminal or agent closes. `--wait` waits for completion;
stopping the wait does not cancel the job. One execution task runs at a time per
project. Separate projects have independent workers. Jobs are local POSIX
processes; Windows process-tree cancellation is not supported by this release.

```sh
chipsim job status JOB_ID --project ./chip-work
chipsim job logs JOB_ID --project ./chip-work --offset 0 --limit 16000
chipsim job cancel JOB_ID --project ./chip-work
chipsim job retry JOB_ID --project ./chip-work
```

Cancellation collects available outputs. Retrying uses the original snapshot and
a new attempt; start a new run to use edited sources. Worker crashes become
`interrupted` on the next status/read. Owned child processes are identified by
PID and Linux process start time before recovery terminates them. Staging remains
available for diagnosis even when publication itself fails.

Workbench/MCP `job_start` replays a previously accepted `requestId` from durable
storage before reading the current manifests. Reconnects still recover the same
job if the design or lock file is missing or an invalid draft. Different
target/reuse parameters remain conflicts; a new request ID must validate the
current inputs before execution. Poll `chipsim_job_status` with either the job ID or its request ID in the same project and candidate scope. Check `chipsim_checks({target, run})` for captured evidence, current target readiness and any stale inputs. See [workbench tools](WORKBENCH_MCP.md).

## Project contract

Both manifests use version 1. Paths in filesets, inputs, bindings and output
declarations are relative to the design manifest directory; traversal and
symbolic links are rejected. Directory inputs are recursively captured, excluding
`.git`, `.chipsim`, `.chipsim-agent`, and `node_modules`. Preserve HDL order in the HDL manifest.

```json
{
  "format": "chipsim-design",
  "version": 1,
  "id": "peripheral",
  "filesets": { "rtl": ["rtl"] },
  "tools": {},
  "tasks": {
    "sim": {
      "adapter": "hdl",
      "options": { "project": "sim.project.json", "debug": false },
      "outputs": [{ "path": "out/waveform.json", "kind": "waveform" }]
    }
  },
  "targets": {
    "simulation": {
      "tasks": ["sim"],
      "requiredChecks": ["sim:simulation", "sim:outputs"]
    }
  }
}
```

A task has an adapter, optional `inputs`, `filesets`, `needs`, `bindings`, `tool`,
`options`, `outputs`, `checks`, and `timeoutMs` (100–86400000). Each target selects
task IDs and required `TASK:CHECK` names. Dependencies are resolved before
execution; missing tasks and cycles reject planning. Bindings both declare a
dependency and copy a verified upstream artifact into the consumer's workspace:

```json
{
  "task": "registers",
  "output": "out/registers.sv",
  "path": "rtl/registers.sv"
}
```

An output declaration has `path`, `kind`, optional `format`, and `required`
(default true). Missing required outputs cannot pass readiness. Other generated
files are retained as artifacts, except intermediate `.o`, `.a`, and `.d` files
unless explicitly declared. Artifacts advertise available inspection features;
FST and binary physical databases are retained without claiming an internal
ChipSim viewer.

Tool profiles under `tools` can specify `command`, `versionArgs`, `args`, and
`env`; a task selects one with `tool`. External tasks can override arguments with
`options.args`, an array passed without a shell. `{workspace}` and `{out}` expand
inside arguments/environment values. Task commands execute only on an explicit
run action; `doctor` and `plan` probe tool versions. Freshness and artifact
inspection never execute configured version commands. `command` is an explicit adapter for custom local workflows, not a
mechanism for interpreting imported evidence.

Declare every source, test, script, library and configuration consumed by a task.
Native HDL adapters discover their manifest's sources/includes/assets; native
model/program adapters include the attached prepared project. Generic external
commands can access the host filesystem, so declaration completeness remains
the project author's responsibility. This is a reproducible-input workbench,
not an operating-system sandbox. Tool options and explicitly supplied environment
values become part of the evidence; do not place credentials in them.

`chipsim.lock.json` has `format: "chipsim-lock"`, `version: 1`, and `dependencies`.
Each external dependency records `path`, `sha256`, and optional `tasks` IDs. Its
digest is the canonical SHA-256 of the sorted recursive `{path,sha256,bytes}`
inventory. Internal symbolic links are recorded as `{path,link}`; their targets
must remain within the inventoried directory. `.git`, `.chipsim`, and `.chipsim-agent` are excluded.
Use `chipsim design lock --project PROJECT --path DIRECTORY` to
calculate a dependency entry without modifying the lock file. Dependencies such
as ORFS and the PDK remain separately installed; a mismatch rejects execution.
Pinned tool executable hashes and reported versions are captured automatically.

## Adapters and native files

| Adapter         | Options / inputs                                                                                                                               | Outputs / checks                                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `hdl`           | `project`, optional `debug` (default true; false selects stock waveform-only); observer Icarus/GHDL project and HDL                            | Existing `out/` debug recordings, VCD, diagnostics; `simulation`                                                                |
| `model`         | `model`, `project`, optional `params`, `inputs`, `ticks`                                                                                       | Existing traces/session; source and model acceptance checks                                                                     |
| `program`       | `program`, `model`, optional prepared `project`, `ticks`, `steps`                                                                              | `.chip` source, traces, program debug and session                                                                               |
| `program-image` | `contract`, `program` (explicit v1 finite image JSON)                                                                                          | `out/program.hex`, `out/program-validation.json`; `program-validation`                                                          |
| `tinytapeout`   | Explicit pinned `python`, `precheckPython`, `pdkRoot`, PDK/image/revision/version options; captured `info.yaml`, `src`, `tt`, `flow-pins.json` | Native layout/submission files, metrics/resolved config/SDCs and xUnit; `timing`, `drc`, `lvs`, `precheck`, `physical-metrics`  |
| `document`      | `manual` PDF                                                                                                                                   | Prepared project under `out/`; `preparation`                                                                                    |
| `waveform`      | `waveform` VCD/JSON                                                                                                                            | `out/waveform.json`; `import`                                                                                                   |
| `compare`       | `left`, `right`, `map`                                                                                                                         | `out/comparison.json`; `comparison`                                                                                             |
| `fusesoc`       | `core`, optional `target`; declared `.core` and source files                                                                                   | Setup-only resolved files, EDAM YAML and backend scripts under `out/`                                                           |
| `peakrdl`       | `rdl`, optional `exportArgs` per exporter                                                                                                      | Register `.sv`, `.h`, IP-XACT `.xml`, normalized metadata `.json` under `out/`                                                  |
| `verilator`     | `top`, declared RTL; optional `flags`, `runArgs`, `buildOnly`                                                                                  | Compiled simulator and configured VCD; process result                                                                           |
| `cocotb`        | `makefile`, optional `simulator`, `makeArgs`, `results` XML path                                                                               | xUnit test results, logs, simulator waveforms; individual `test-N` and aggregate `tests`                                        |
| `sby`           | `config` `.sby`, optional `tasks`, `output`, `scope`, `assumptions`                                                                            | Status files, logs, available counterexamples; `formal`                                                                         |
| `eqy`           | `config` `.eqy`, optional `output`, `scope`, `assumptions`                                                                                     | Partitions, statuses, available counterexamples; `equivalence`                                                                  |
| `orfs`          | `flow` installed flow directory, `config` `.mk`, optional `stages`, `reports`                                                                  | Stage `.v`, `.sdc`, `.odb`, `.spef`, `.gds`, metrics JSON, DRC `.lyrdb`, LVS `.lvsdb`; configured `timing`, `drc`, `lvs` checks |
| `firmware`      | Declared `.c`/`.s`/`.S`, `linker`, optional `compiler`, `objcopy`, `flags`; `.asm` needs an explicit assembler task                            | `out/firmware.elf`, `.map`, `.bin`, byte-oriented `.hex`                                                                        |
| `renode`        | `script` `.resc`, declared `.repl`, firmware, compiled HDL bridge                                                                              | Captured logs and outputs explicitly enabled by the script                                                                      |
| `openroad-mcp`  | Finite `requests` array of `{name,arguments}` tool calls                                                                                       | `mcp-session.jsonl`, `mcp-results.json` and generated native files; `mcp`                                                       |

The optional `leanhardware` adapter captures the RTL source and approved
contract inputs. It regenerates the LeanSpec relation, imports the RTL and
replays the fixed proof, emitting `lean-evidence/replay.json` and a
`lean-refinement` check. Run `chipsim design guide leanhardware` for the
configured inputs and [LeanHardware workflow](LEANHARDWARE.md) for the proof
scope and native release policy.

The `program-image` adapter is separate from `.chip` and native firmware;
`design guide programmable` discovers its fixed-hardware starter. The
`tinytapeout` adapter has its own prerequisites and explicit check policy in
[TINYTAPEOUT.md](TINYTAPEOUT.md); `design guide tinytapeout` discovers them.
The ChipSim MCP server exposes project tools to agents; it is distinct from the
`openroad-mcp` adapter, which invokes a separately installed database tool server.

The Renode adapter runs a project-supplied platform and HDL co-simulation bridge;
it does not infer a bus or synthesize a platform from arbitrary RTL. The MCP
adapter records an explicit bounded session over stdio and does not install or
configure a provider. It captures initialization, requests, responses, stderr
diagnostics and generated files. Tool profiles supply the server command,
arguments and environment; `{workspace}` and `{out}` also expand in request
arguments. Use tool profiles for a pinned installation's syntax.
No dependency is automatically downloaded by ChipSim commands.

OpenROAD-MCP reports errors inside its JSON payload, including when `isError`
is absent. ChipSim checks both forms, stops the sequence on the first failed or
incomplete call, and retains the exact transcript plus normalized results.
Truncated responses and unknown response contracts are inconclusive. Use an
explicit `session_id` in `create_interactive_session` and reuse it on later
calls; sessions are local to that finite task. The `mcp` check establishes complete
successful calls, not timing closure or another hardware property. The supplied
`physical-inspection` target binds the physical task's ODB into such a session,
queries area, and publishes a new ODB and transcript. Install the server separately
and lock its installation and dependencies. The adapter probes `--help` because
OpenROAD-MCP 1.1.0 has no `--version`; the transcript captures server identity.
Tasks that create or use an OpenROAD session also fingerprint the declared
OpenROAD executable. Imported server libraries still need a dependency lock.

All tasks publish `execution` and `outputs` checks. Process success does not imply
test success, proof, timing closure, DRC, or LVS. Empty test suites and unknown
solver results are inconclusive. EQY's top-level `FAIL` means equivalence was not
established; it is not automatically a counterexample. Formal scope and assumptions
remain attached to the exact configuration snapshot.

For tool-specific JSON reports, declare checks with `name`, `path`, `field`
(dot-separated), `operator` (`eq`, `lte`, `gte`), `value`, `scope`, and optional
`assumptions`. Numeric comparisons require finite numbers. Missing/malformed
reports cannot pass. Preserve timing `stage`, `corner`, and `units` under
`options.context`; raw native reports remain available for inspection.

### Physical report checks

An ORFS task opts into native report checks with `options.reports`:

```json
{
  "stages": ["finish", "drc", "lvs"],
  "context": {
    "stage": "finish",
    "corner": "sky130hd typical",
    "units": { "time": "ns" }
  },
  "reports": {
    "timing": {
      "path": "out/logs/6_report.json",
      "metrics": [
        { "field": "finish__timing__setup__ws", "operator": "gte", "value": 0 },
        {
          "field": "finish__timing__drv__setup_violation_count",
          "operator": "eq",
          "value": 0
        },
        {
          "field": "finish__timing__drv__hold_violation_count",
          "operator": "eq",
          "value": 0
        }
      ],
      "assumptions": [
        "Unconstrained paths and other corners are outside this check"
      ]
    },
    "drc": { "path": "out/reports/6_drc.lyrdb" },
    "lvs": { "path": "out/results/6_lvs.lvsdb" }
  }
}
```

Paths are relative to the captured task workspace. Timing field names are exact
top-level native JSON keys, with 1–32 `eq`/`gte`/`lte` finite numeric comparisons.
Every requested metric must exist. Timing also requires a declared stage, corner,
time unit and captured SDC; each result retains observed values, thresholds and
constraint hashes. These criteria cover only the reported paths and selected
corner. They do not establish complete constraints, exception correctness or
multi-corner closure.

After ORFS, ChipSim runs a bounded KLayout reader in the owned job to read the
DRC/LVS databases. Its `chipsim-physical-reports.json` summary fingerprints the
native files; normalization rejects changed or missing bytes. DRC passes only
with zero items and at least one rule category. LVS requires compared circuits,
no extraction errors, and exact matches at circuit/net/device/pin/subcircuit
levels. Mismatches fail; warnings, skipped comparisons, empty databases and
unsupported-platform placeholder text remain inconclusive. Report reading
occurs during execution; later inspection reads sealed evidence only.

Missing reports never become a pass, and failed tool execution prevents a passing
physical verdict. Checks link both the summary and original native reports.
The selected PDK and rule decks define coverage; these checks do not establish
foundry signoff. ORFS and KLayout formats are documented in the
[ORFS flow](https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts) and
[KLayout API](https://www.klayout.de/doc/code/class_NetlistCrossReference.html).

## Inspect, compare and share evidence

```sh
chipsim artifact list --project ./chip-work --limit 20
chipsim artifact inspect ARTIFACT_ID --project ./chip-work
chipsim artifact verify RUN_OR_ARTIFACT_ID --project ./chip-work
chipsim artifact compare LEFT_RUN RIGHT_RUN --project ./chip-work
chipsim checks --project ./chip-work --target simulation
chipsim artifact export RUN_ID --project ./chip-work --out ./evidence-bundle
chipsim artifact import ./evidence-bundle --project ./another-project
```

The terminal opens Project, Pipeline, Artifacts and Checks views through Tab;
`0` returns to Project. `r` accepts the selected target, `X` explicitly cancels
the selected job, and `R` retries it. Enter opens actions and related evidence;
`o` opens an artifact using the existing waveform/debug/session viewer or launches
KLayout for layout. Background updates never replace the active experiment.
Source links, consumers, checks and producer records are available through the
artifact metadata and related-evidence menu. Inspection selections and typed
cursors are saved separately in `sessions/tui.json`.

Checks are evaluated against current target policy and task inputs. An unrelated
file edit leaves a task current; a consumed-input edit marks affected tasks and
their consumers stale. Missing, invalid, stale, failed or inconclusive required
checks block readiness. A target with no required checks cannot be release-ready.
Run comparison reports byte identity and preserved context, not numerical timing
equivalence across different corners or constraints.
Numeric metric deltas additionally require explicit nonempty matching reported
contexts, scopes, fields and units. Absent/null/empty context is unknown, with
`comparable: false` and `delta: null`; the observed quantities remain visible.

Records and payloads live under `.chipsim/design/records` and `objects`, addressed
by SHA-256. Staging and mutable job state live under `jobs`; successful result
pointers publish only after record and payload validation. These hashes detect
changed bytes and links; they are not a signature certifying the author's claims.
Payloads are copied, never hard-linked into writable tool workspaces.

Export bundles include input snapshots and transitive evidence. They are offline
inspection directories containing `bundle.json`, `records/`, and `objects/`.
Replay additionally requires the recorded tools and external dependency locks.
Old directories require explicit import and have unknown provenance, completeness
and check coverage. They cannot be reused automatically. Existing standalone
commands keep their output formats and add `artifacts.json` inventories; use a
design target for captured input snapshots and durable execution.

Limits: 256 tasks per project, 20,000 files per snapshot/collection, 2 GiB per
payload, 16 MiB JSON records, and 16 MiB cumulative process logs per job. Queries
are bounded and paginated. A damaged cache entry is rejected, never accepted as
passing evidence. There is no automatic deletion/garbage collection of evidence.

## Recovery checks

Use the job diagnostic to distinguish a task timeout from a functional
failure. With a new timeout, submit a new request. A retry preserves
the original job's inputs and increases its generation. Reusing a start
request ID returns its existing job. After an edit, check the run against
the current target before relying on a historical pass.

Run these controls from a checkout with Icarus on PATH.

```sh
CHIPSIM_TEST_HDL=1 node --test --test-name-pattern='task timeout|worker crash retry|FIFO review' test/design.test.js test/hdl.test.js
```

The command fixture takes 400 ms. Its 100 ms budget expires and the
10 second budget succeeds. The crash case races two retries after a source
edit and requires one launch, a stale historical result and a failed check
on the edited input. The HDL case removes simultaneous replacement from a
temporary copy of the [FIFO](../examples/design/ready-valid-fifo/README.md).
At cycle 13 the queue is full and both sides want to transfer. Input ready
incorrectly stays low. The partial VCD must repeat and the restored design
must pass. These tests exercise the workbench and HDL runner directly.

## Verification

`node --test test/design.test.js` covers snapshot execution during edits,
dependency bindings, freshness/reuse, detached jobs, cancellation, retry, crash
recovery, corruption, portable bundles, explicit historical imports, inconclusive
results, read-only inspection, MCP protocol failures, and both terminal sizes.
`npm run test:eda` runs the real primary-tool fixtures and fails when required
executables are unavailable. `--core` selects Icarus/GHDL and artifact checks;
`--digital` adds generation, regression, formal, firmware and Renode. The full
suite also requires `CHIPSIM_ORFS_ROOT` pointing to an installed ORFS `flow`
directory and checks physical-flow completion and required native output files.
It does not replace the platform's timing, DRC or LVS acceptance policies. The
standard HDL, debugger, TUI, install and verification suites remain applicable.

`npm run test:physical` isolates the real ORFS flow and native report checks.
Set `CHIPSIM_ORFS_ROOT` to the installed flow directory and put its tools on PATH.
Add `-- --mcp` and set `CHIPSIM_MCP_ROOT` to the server installation directory to
test the connected ODB inspection task. The harness locks those directories,
verifies report evidence, and checks that readiness reflects the native verdicts.
A reported LVS mismatch can therefore pass the integration harness while leaving
the design's `ready` flag false. Missing tools or unreadable reports fail the
harness; no required backend is silently skipped. `CHIPSIM_KEEP_EDA=1` retains a
successful test project too. Native reader acceptance also runs independently:
`klayout -b -r scripts/test-design-reports.py` covers clean/violating DRC,
matching/mismatching LVS and unreadable reports.

The SKY130 HD fixture completed synthesis through GDS with ORFS revision
`8ae3ae362e2e9be94ab1d27b3dd647c8328a783f`, OpenROAD
`v2.0-17598-ga008522d8` and KLayout `0.28.16`. Its explicit die/core areas leave
clearance between I/O pins and the power grid. The final GDS, ODB, SPEF, netlist
and reports passed artifact-integrity verification. The 2024 flow's bundled LVS
inputs are incompatible with the tested KLayout reader (CDL subcircuit separators
and report output selection). The extended check used the same flow with the
SKY130 HD CDL and LVS deck from upstream revision
`479d02aaee049b960ea302bf2043d6816341a160`; the entire resulting flow directory was
fingerprinted in the lock. That run passed the configured timing criteria
(setup slack 17.092 ns, zero reported setup/hold violations) and DRC (zero items,
166 categories). LVS reported mismatches, so the design correctly remained
**not ready**. This is an integration acceptance result, not a tapeout-ready
reference design. The exact upstream inputs are
[CDL](https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts/blob/479d02aaee049b960ea302bf2043d6816341a160/flow/platforms/sky130hd/cdl/sky130hd.cdl)
and [LVS deck](https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts/blob/479d02aaee049b960ea302bf2043d6816341a160/flow/platforms/sky130hd/lvs/sky130hd.lylvs).

The real OpenROAD-MCP 1.1.0 server passed a finite session reading that ODB,
querying area, writing a new ODB and terminating. A separate blocked-command
session failed, stopped subsequent calls, and retained its transcript. Protocol
fixtures additionally cover malformed and truncated responses. The Renode
fixture executes firmware on its declared software platform; RTL co-simulation
continues to require the project's compiled HDL bridge and bus configuration.

### RISC-V integration check

A RISC-V extension can supply project files and reuse the existing `firmware`,
`hdl` and optional `renode` adapters. ChipSim binds the generated HEX or ELF
to a consumer and records its checks and artifacts. The project supplies the
CPU, memory map, bus wiring, interrupt convention, linker script and boot code.
The design planner checks adapter names against the built-in registry in
`src/design/adapters.js`. Placing a new folder under `extensions/` does not
register another adapter. A new external tool can also use an explicit
`command` task with declared inputs, outputs and checks.

To test the processor and peripheral path without the full EDA suite, use a
checkout with Node 22.13+, the MCP SDK installed under `extensions/mcp`, and
`riscv64-unknown-elf-gcc`, `riscv64-unknown-elf-objcopy`, `iverilog` and `vvp`
on PATH. The opt-in test uses a disposable project.

```sh
CHIPSIM_TEST_RISCV=1 node --test --test-name-pattern 'RISC-V core readiness' test/workbench-mcp.test.js
```

The test reuses the [SoC example](../examples/design/README.md) and its
firmware-to-HDL binding. It starts a job through stdio MCP, checks firmware
and waveform artifacts and reads back the timer pending signal changing
from 0 to 1 to 0. The harness checks the load, handler read, acknowledgement
and return over a bus with a wait state. Disconnecting the IRQ through MCP
must invalidate the old result and cause a timeout after the load. This
test uses PicoRV32-specific interrupt instructions and a test-only timer.
It does not qualify other CPUs, standard privileged traps or Renode timing.

## Functional gate replay and recorded witnesses

A task's `inputBindings` entries have `path`, `id` and `sha256`. They copy verified input bytes into the managed workspace as read-only files and retain the binding ID in the captured plan and bundle. Use the independent SHA-256 pin for the intended file. A conflicting project input, producer destination or output is rejected. Bindings stay local to the selected project store.

The `gate-replay` adapter uses Icarus and VVP with fixed functional four-state settings. Declare `options.netlist` as a mapped-netlist input binding, `options.top` as its pinned DUT module, and `options.testbench` as the simulation top. Declare `options.sources` as an array of `{path, sha256}` entries for the reviewed cell and UDP models, harness and pad model. Declare program or vector files through task inputs or bindings. The task runs independently of synthesis and layout. The reproducible plan records the tool executable digests and all captured inputs. Treat the harness as trusted project code.

Declare required VCD and xUnit outputs under `out/`, and set `options.assessment` to an object with `waveform`, `xunit`, `cases` and `samples`. Each sample names a `case`, its fully qualified `signal`, an exact decimal `time` string in VCD units, and `expected` four-state bits. Every case needs a sample. Require `TASK:replay-assessment` and `TASK:outputs` on the target. A successful verdict needs the exact unique case set, successful execution, and matching recorded witnesses. Missing witnesses, skipped or omitted cases, and malformed reports remain visible. A case that independently failed with its complete witness can still be reported when a later case is missing.

Use `replay-check` for a separate offline xUnit/VCD assessment with a declared `evidenceClass`. It accepts the same assessment contract. Source reports or bound upstream artifacts can supply the inputs. Preserve distinct targets for independent reset, collision, and acceptance grants. Qualify timed simulation and project decoders independently before relying on them. The gate adapter has no SDF mode.

### One-shot operator grants

To authorize a scored run, a trusted host operator provisions `.chipsim/design/approvals/<plan-id>.json` outside the MCP client after reviewing the captured plan. The object has `format: "chipsim-job-approval"`, `version: 1`, the absolute `root`, `projectId`, `target`, `plan`, and the approved `requestId`. Pass the same request ID and plan to `job_start` with `reuse: false`. Workbench file tools exclude the grant and claim directories. A claim consumes the grant before the worker starts. Reuse the original request ID to recover the accepted job after reconnect. A different request and `job_retry` cannot spend the same grant. Cancellation and interruption preserve the spent state. Use a separately reviewed plan for any later grant.

### Image and wire fixtures

Use `image-assemble` for a project-owned Python assembler that accepts `assemble SOURCE --capacity BYTES --output-prefix PREFIX`. The options `assembler`, `source`, and optional `support` entries pin each `{path, sha256}`. Set `rowBytes`, `maxRows`, `expectedRows`, `byteOrder` and an independently determined `expectedImageSha256`. Declare the prefix under `out/`, with required `.bin`, `.lst` and `.meta.json` outputs. The row map has `rows` with an `index`, `byte_offset`, `word_hex` and `bytes_hex` per row. Require `TASK:image-assembly`. The binary and each mapped word must agree with the reviewed digest and declared byte order before a downstream job uses the image.

Use `wire-check` to qualify known-good and malformed response bytes offline. Set `options.vectors` to a version-1 `chipsim-wire-vectors` JSON file containing `cases` with unique `id`, `hex`, `resultBytes` and `expectedErrors`. Declare the frame's `prefixBytes`, `lengthOffset`, `statusBytes` counted by the length field, and `crcByteOrder` for CRC-16/CCITT-FALSE. Require `TASK:wire-framing`. Output includes the observed length field, wire length and exact error IDs for each vector. Run project RTL or cocotb with separately pinned peers and vectors. Bind those captured outputs to independent assessment tasks when the project declares those routes.

Replay assessments can include optional `edges` windows with `case`, a one-bit `signal`, `edge` (`rising` or `falling`), decimal-string `start`, `end`, ordered `expected` edge timestamps and `tolerance` in VCD units. Each window returns observed edges and signed deviations. A fully observed matching window with `usefulBits` also reports an exact useful-bit count and elapsed femtoseconds. Unknown logic or an uncovered window yields an inconclusive measurement. Assessment jobs write `out/replay-assessment.json` and `out/replay.md`. Bundles retain the captured inputs, xUnit, waveforms, and reports.
