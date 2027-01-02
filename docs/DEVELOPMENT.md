# Developing ChipSim

## Work on both branches

| Directory | Branch | Work |
| --- | --- | --- |
| `chipsim-main` | `main` | Engineering tools, MCP, RTL verification and optional RISC-V projects |
| `chipsim-rl-env` | `rl-env` | Solver episodes, independent grading, replay and training readiness |

For a new workspace, run these commands once from the parent directory.
They create two working directories that share one Git repository.

```sh
git clone --branch rl-env https://github.com/muchmirul/chipsim.git chipsim-rl-env
git -C chipsim-rl-env worktree add -b main ../chipsim-main origin/main
git -C chipsim-rl-env worktree list
```

For existing checkouts, use `git worktree list` to locate each branch.
Keep the directory holding the shared `.git` intact. Run the following
commands from the common parent to check the active tools.

```sh
node chipsim-main/scripts/chipsim.mjs workbench tools
node chipsim-rl-env/scripts/chipsim.mjs rl curriculum list
```

Use the same checkout to launch and verify a managed run. After moving
a checkout, update any absolute paths in client registrations, reload the
client and [verify the connection](AGENT_CONNECTIONS.md#check-the-running-mcp-server).
A design project has its own directory and evidence store.

## Check the agent harness

From `chipsim-main`, run `node scripts/test-harness.mjs --cli --probe` for
a read-only planner check on disposable FIFO copies. Run
`node --test test/harness.test.js test/agent-discovery.test.js` to check
workflow recovery, the installed guide list and client contracts.
[Full digital suite and separate release gates](AGENT_HARNESS_PLAN.md#repeat-the-checks)

## Agent discovery and packaging

`src/agent/discovery.js` is the shared installed documentation and agent
connection inventory, including the MCP guide aliases. The [ChipSim agent guide](AGENT_GUIDE.md)
routes each task to a supported workflow. Keep CLI help, generated programming context, copied
prepared-project guides and MCP resources on that inventory; add topic recipes
to `src/design/guide.js` when adapters need discoverable preparation guidance.
Native workbench tools use the same Node CLI boundary as older named tools.
Their JSON arguments use bounded stdin (`--input -`) to preserve file-size
limits across operating-system argv limits.
Tests must exercise current native workbench calls, snapshot source parity and
MCP guide discovery, not only extension registration. See
[AGENT_CONNECTIONS.md](AGENT_CONNECTIONS.md).

For [reviewing RTL](RTL_REVIEW.md), `src/review/` builds the contract,
captures tool output and compares the evidence. Use `node --test
test/rtl-review.test.js test/review-compare.test.js` for the source checks.
`npm run test:mcp` includes candidate promotion and formal replay with
Icarus, Yosys and the SDK. To run just the RTL checks over MCP, use
`CHIPSIM_REVIEW_MCP=1 npm run test:rtl-review`. The optional physical
checks require the library inputs listed in the guide.
`src/evaluation/` handles the [controlled comparison](RTL_COMPARISON.md).

Text-first project services live in `src/workbench/`; CLI, native extensions and the optional `extensions/mcp/` SDK transport share their schemas and execution/evidence services. `npm run test:mcp` exercises the official SDK and native HDL/Yosys; `npm run test:tinytapeout` runs the explicit external physical toolchain on disposable public fixtures. Neither runner substitutes archived results.

`src/tables/` owns bounded CSV parsing, model-stimulus validation and the
`table registers|stimulus` headless commands. Register CSV reuses the explicit
register-bank interpreter and source/check gate, with CSV provenance and one
logical source page. Preserve exact input bytes/hashes, source-kind labels,
ordering and atomic stimulus replacement. CSV parsing must never execute
spreadsheet formulas or infer missing masks, resets or widths. Regressions in
`test/csv-inputs.test.js` cover independent register results, malformed files,
source verification, no-Poppler operation, output preservation and both terminal
sizes. See [CSV_INPUTS.md](CSV_INPUTS.md).

Vendor PDFs and extracted manuals are private inputs, excluded from public Git
and npm distributions. The default tests/verification run without them and mark
private-source cases skipped. For the complete original-source suite, use
`CHIPSIM_REFERENCE_ROOT=/absolute/private/root npm run test:references -- --verify`.
See [private reference setup](LOCAL_REFERENCES.md); do not replace source checks
with generated vendor PDFs or claim that skipped cases passed.

Before adding dependencies, copying code or committing vendor material, read
[Licensing](LICENSING.md) and preserve file-specific copyright/license notices.
Update `docs/licensing/software.json`, the document review and acknowledgments
when relevant. `npm run test:licenses` checks local inventory coverage, pinned
bytes, notices and package metadata; `npm run verify` includes it. The separate
`npm run test:licenses -- --release` check fails while publication findings are
open. A passing inventory check does not prove redistribution permission.

`src/design/` owns immutable storage, dependency planning, adapters, durable jobs,
evidence queries and the headless CLI. `scripts/design-worker.mjs` is the detached
worker; `src/tui/design-panel.js` uses the same services as native agent tools.
Do not infer tests/proofs from process success. Keep captured input bytes separate
from mutable workspaces, verify records/payloads before reuse or export, preserve
failed staging and use explicit job cancellation. See [DESIGN.md](DESIGN.md) and
`test/design.test.js`; `npm run test:eda` adds real external backend acceptance.

`src/design/commands.js` is the workbench CLI validation/discovery contract;
`contracts.js` describes native integration boundaries. `service.js` supplies
compact target status without probing tools. `guide.js` supplies advisory input
recipes and installed starter paths through `design guide`; it must not read a
project, run tools, write scaffolds or impose new execution gates. Keep these
recipes consistent with adapter behavior and `docs/DESIGN_INPUTS.md`.
Physical checks live in
`physical.js`; the explicit ORFS execution step invokes `scripts/design-klayout.py`
to read native verification databases before sealing them. Inspection must not
invoke this reader. `mcp-result.js` normalizes OpenROAD-MCP JSON payload errors
and truncation independently of transport success. Regression coverage is in
`test/design-reports.test.js`; `klayout -b -r scripts/test-design-reports.py`
checks native readers, and `npm run test:physical -- --mcp` tests connected
ORFS/KLayout/OpenROAD-MCP installations with required tools and locks.

Read `AGENTS.md` before changing simulation behavior or adding a model. The TUI is the only interactive interface. Headless commands share its engine, source checks and trace formats so coding agents can prepare reproducible experiments for terminal inspection. No frontend build is required.

[AGENT_QUICKSTART.md](AGENT_QUICKSTART.md) is the common agent entry guide.
It is linked from repository instructions, copied into new prepared projects,
and returned by `agent help`. Keep it aligned with public commands and the
prepared-project template (`docs/AGENT_PROJECT.md`, installed as root `AGENTS.md`).
Links in that template must resolve from the prepared project root.

`src/evolution/cli.js` transports native evolution commands to the shared
`examples/evolution/command.py` evaluator. Definitions, frozen inputs, feedback,
verification and replay remain shared with the legacy Python entry point.
Reuse design jobs, artifacts and the EQY adapter; search belongs to separately
configured OpenEvolve. See [EVOLUTION.md](EVOLUTION.md) for contracts, acceptance
gates and real-tool regression commands. The installation check verifies guide
discovery and copied instructions outside the checkout.

## Architecture

`src/circuit/` owns the version-1 connected-state contract, typed expressions,
explicit connections, one-event old-state evaluation, bounded exact BDD rule
checks, SystemVerilog/SMT emission and reviewed Yosys gate/flop import. It does
not change the ordered JSON engine or implement an HDL simulator. Native runs
reuse `runHDL`; managed tasks reuse snapshots, jobs and check/evidence APIs.
`src/tui/circuit-panel.js` separates static source/rules, probes and observations.
See [CONNECTED_CIRCUITS.md](CONNECTED_CIRCUITS.md) and `test/circuit*.test.js`.
Use real Icarus/Yosys gates when configured, independent expectations, all four
swap states, same-edge capture, intentional mismatch and inconclusive budgets.
Keep unsupported constructs explicit and preserve old sessions/semantics.

`src/agent/work.js` owns the local agent-work session/event contract and bounded
journal reads. `src/tui/work-panel.js` reads that journal for the live dashboard
and follows explicit links through existing design evidence APIs. Population
search remains external; `examples/evolutionary-example/` demonstrates the evaluator bridge.
Keep agent-reported metrics separate from verified evidence, preserve the active
debug recording during polling, and stop timers on terminal exit. No model
provider, hidden agent execution, automatic edited-RTL loading or web frontend
belongs in this layer. See [AGENT_WORK.md](AGENT_WORK.md).

The external bridge's `workflow.py` validates and freezes explicit managed
inputs/objectives; `evaluator.py` accepts verified reports by producer identity.
`run.py` owns invocation isolation, cancellation and the POSIX overall deadline;
`lineage.py` matches optimizer checkpoints to actual evaluated code/identities.
Keep population search and provider configuration external. The runnable custom
activity flow and full contract are described in [EVOLUTION_OBJECTIVES.md](EVOLUTION_OBJECTIVES.md).
Run both evolution test files, with `CHIPSIM_TEST_EVOLUTION=1` for real Icarus
evaluation and finalist/cancellation checks. Protocol fixtures must make no
provider requests. Packaging tests validate installed discovery and snapshots.

`src/visualization/` derives graphs, bit-flow observations and general experiment
comparisons from shared traces. Engine transition indices and evaluated reads
must preserve ordered actions, lazy selection, self-transition semantics,
repeated writes and fault prefixes. Capture is bounded to 64 observations per
tick while all actions still execute. `src/tui/visual-render.js`/`visual-panel.js`
render them. Reference capture copies model data, trace and session; imports
preflight without installing a model or changing live
state. Comparison uses common normalized ticks and unavailable coverage. Keep
draft review's identical-experiment constraints and HDL's explicit units.
See [Visualization](VISUALIZATION.md), `test/visualization.test.js`,
and `scripts/test-visuals-pty.py`.

`src/hdl/` owns bounded digital VCD parsing, exact BigInt time conversion, external Icarus/GHDL execution and explicit mapped-signal comparison. `scripts/hdl.mjs` exposes one-JSON-result commands under `chipsim hdl`; it shares process I/O helpers, without changing the existing agent protocol. `waveformModel` adapts recorded timestamp samples for TUI inspection; it does not install a declarative chip model or invent PDF provenance. `src/tui/hdl-panel.js` handles import/run/compare prompts and cancellation. Model trace exports now include signal/register declarations for width-checked comparisons. Run `npm run test:hdl` with both simulators for real HDL, independent arithmetic and actual datasheet-model oracles, failures and PTY interaction.

`src/hdl/environment.js` validates and resolves finite binary environment profiles
into exact, deterministic generated HDL and an edge report. `run.js` snapshots
that source before normal execution; import/replay never executes it. Keep timing
units/PRNG mapping stable within profile version 1, preserve same-channel arrival
order by rejection, and coalesce concurrent endpoints before emitting whole
vectors. Do not imply arbitrary live-net injection, analog noise or measured
calibration. See [HDL_ENVIRONMENT.md](HDL_ENVIRONMENT.md).

`src/agent/context.js` derives programming guidance from the pinned document catalog and actual model declarations. `prepare` writes a readable context, structured JSON and agent instructions; `context` refreshes discovery for existing projects against fresh original-PDF extraction and executable model acceptance cases. Invalid models are excluded with diagnostics. Chip identification requires an exact catalog fingerprint. Unknown manuals retain unknown architecture; native firmware support must never be inferred from a guide's presence. Context exposes access modes, inputs and parameters without inventing capabilities, and distinguishes built-in scenarios from programmable instruction engines.

`src/program/` parses bounded `.chip` experiments, verifies programming-guide page quotations, and steps source statements against the existing model interpreter. Register statements use the shared addressed-access adapter. The debugger retains only the executed trace prefix, stops before breakpoints and restores earlier states by deterministic replay. `src/agent/program.js` shares this engine with `src/tui/program-panel.js` and session replay. Source checks and model acceptance cases precede program execution; runtime assertions remain independent behavioral expectations. No native compiler, ELF loader or CPU backend is installed. See `PROGRAMMING.md` and `EXISTING_SIMULATORS.md`.

`src/agent/` exposes the process interface for external coding agents. `commands.js` parses a strict versioned JSON protocol; `project.js` prepares isolated PDF/text/model folders and bounded page/search results; `model.js` verifies actual PDF citations and acceptance cases, then exports a trace and portable TUI session. `io.js` bounds file reads and owns new output directories without replacing experiments. It reuses the existing document analyzers, validator, engine and exporters. The CLI shim is `scripts/agent.mjs`, dispatched by the installable `chipsim agent` command. See `AGENT_WORKFLOW.md`; `npm run test:install` packs, installs offline under a temporary prefix, and tests public commands through Node/Python from another directory. No coding-agent provider runs inside ChipSim.

A model provides a common interface: ID, name, summary, scope, fidelity, parameters, signals, topology, source references, assumptions, `simulate(parameters, options)`, and `recipe(parameters)`. Every snapshot carries `tick`, `state`, `phase`, `signals`, `registers`, active node IDs, event text, evidence IDs, and structured changes. Built-in snapshots also retain `original` values for regression inspection. Playback selects snapshots from deterministic traces rather than mutating a running engine.

`src/models/index.js` adapts six built-in architecture modules and registers declarative models. Built-ins retain their mechanism-specific behavior; `src/core/protocol.js` shares payload normalization, edge planning, frame boundaries, ACK stimulus, and terminal outcomes. Resource constraints deliberately produce different stalls, drift, or missed deadlines.

`src/model/validate.js` validates the declarative contract. `src/model/engine.js` evaluates bounded expressions and transitions without dynamic code execution. `src/model/stimulus.js` validates timed input events for both models and callers. Imported models must pass acceptance cases before registration; attached documents verify exact evidence quotations and page numbers.

`src/model/profiles/` compiles exact reviewed datasheet versions into JSON models. Imports require the pinned PDF hash, validate cited excerpts against the extracted pages, and run acceptance cases before persistence. The Nexperia 74HC595 profile is the first automatic path for a chip beyond the six architecture examples; existing authored source-linked models take precedence. See `DOCUMENT_PROFILES.md` to extend this registry.

`src/model/profiles/esp32c6-gpio.js` covers GPIO output word aliases independently of the I/O-expander core: positive output enables, 31 valid bits in 32-bit words, and unsupported alias reads. Register metadata supports `wo` write actions without a `value`; executable side effects and errors remain model rules.

`src/model/registers/gpio-expander.js` generates shared GPIO actions for the independently reviewed PCA9555 and TCA9534 profiles. Factories provide every byte address, label, and writable reset value; source-specific evidence and scope stay in the wrappers. It supports one or two eight-bit ports with per-bit direction, input-only inversion, latch readback, physical-level interrupt baselines, and released drivers. It is a trusted model construction helper, not a PDF classifier. Keep the independent one-/two-port byte and mixed-operation oracles when changing it.

`src/model/tables/` reads positioned function tables and compiles exhaustive binary or bounded edge-triggered logic into the shared model language. `src/documents/layout.js` normalizes Poppler word geometry for table analysis. `src/model/from-document.js` applies reviewed profiles first, then data-derived tables. Table layout, symbol interpretation, indexed pin mapping, model generation, and scenario/check generation are separate modules. Sequential table compilation stores clock history in declared registers and retained state in output signals; it uses the existing JSON interpreter. `src/model/table-metadata.js` validates source-table snapshots before display. See `FUNCTION_TABLES.md` for supported symbols, bounds, and rejected cases.

`centered-headers.js` enumerates bounded contiguous header partitions, requiring a unique centered match for explicit input/output roles and hierarchical enable/select subgroups. It joins tightly adjacent numeric header suffixes without merging data cells. Preserve negative missing/ambiguous-header cases and original-PDF extraction checks. The HD74HC138 original PDF supplies a complete six-input/eight-output regression oracle.

`layout-notes.js` joins bounded, matching-indentation numbered footnotes before validating the entire definition. `typed-pins.js` reads positioned NAME/NO./TYPE/DESCRIPTION roles with a complete local input-role legend. `clock-patterns.js` defines steady/transition clock masks and documented edge matching. Sequential list rows explicitly retain all outputs and store the clock pair before history changes; tightly positioned Q0 needs a local previous-state definition and one Q column. Neither helper supplies missing cells or infers package replication. Keep these syntactic rules independent of part names and fingerprints, with real PDFs, negative ambiguity cases, Poppler extraction, and independent sequential oracles as regression evidence.

`src/model/templates.js` suggests conservative source excerpts and builds local scenarios using `src/model/builders/`. Counter, FIFO, and shifter rules are explicitly declared assumptions. Source matching confirms provenance, not circuit correctness. The builder validates generated definitions and checks before the TUI or headless command installs them.

`src/model/register-tables/read.js` extracts bounded structural byte-register inventories from positioned headers and rows, independently of device names or fingerprints. It preserves unknown defaults, leaves all operation masks unresolved, and never installs a model. `from-document.js` exposes these as `registerTables` separately from executable models. Poppler scans up to 32 register-table pages in addition to the function-table budget. The terminal uses fresh inventories to prefill source-linked authoring with the same unresolved templates. See `REGISTER_BANKS.md` for supported layouts and review requirements.

`src/model/register-bank/read.js` validates explicit address/mode/reset/mask rows; `build.js` produces uniform-width register actions with named access logs and optional validated transaction metadata. Balanced expression trees support the full 16-word bound without raising interpreter limits. `src/tui/register-bank-editor.js` owns its guided prompts. `src/tui/authoring.js` shares bounded regular-file loading, retry prompts, and unique catalog IDs with the behavior-table editor. Hardware-set events and their before/after bus ordering are explicit developer choices; no register semantics are inferred from names or PDF prose. See `REGISTER_BANKS.md`.

`src/model/builders/sourced.js` supplies the shared quotation/provenance/acceptance gate for developer-authored builders. `src/model/behavior-table/read.js` validates entered state/input/output rules and exhaustive agreeing coverage; `build.js` compiles them to the existing JSON language with named states and visible state codes. These rules are entered data, never an automatic PDF interpretation. Only retained output columns add a prior-state dimension. `src/tui/behavior-table-editor.js` owns prompts and bounded local rule-file loading; parsing/model behavior stay outside the terminal controller. Rule/source errors restore the authoring prompt before committing any model.

`src/model/tables/retained-read.js` exhausts level-sensitive input/prior-output cases with explicit no-change semantics and requires complete agreeing rows. `retained-build.js` generates bounded actions, initial-state parameters, a Gray-code demonstration, acceptance cases, and source metadata. It shares the JSON engine, indexed-pin resolver, importer, rendering, and exports; it never invents a clock edge or package wiring. Unnumbered table IDs use their ordinal on the page so source identity remains stable despite differing extracted line counts. Multi-word headings must be adjacent within one source text item or a narrow word-spacing gap; separated column labels cannot be merged to hide a missing cell.

`src/core/logic.js` defines released-driver state Z, guarded truth evaluation, and VCD bit encoding. Only explicitly declared tri-state output signals can store Z; input stimulus and internal registers remain numeric. The interpreter must reject Z in numeric/boolean operations and conditions rather than relying on JavaScript coercion. Combinational table compilation supports explicitly defined Z outputs; sequential Z tables are still outside automatic scope. The terminal waveform renderer preserves released, unknown and numeric values distinctly.

`behavior-table/behavior.js` is the pure table-to-model generator. `authoring.js` stores a portable bounded draft and compares its regenerated behavior against imported JSON, independent of object key order. `builders/assumptions.js` shares scenario/provenance wording. Optional authoring records never execute code; mismatches reject import. Legacy recovery requires exact regeneration, not a model name match. Extra independent cases remain part of revisions.

## Terminal interface

The native Pi/prime-agent adapter is `extensions/chipsim.ts` plus
`src/integrations/extension.js` and `process.js`. Host-supplied TypeBox builds
the tool schemas; no standalone runtime dependency is added. Each call runs
the existing packaged CLI with current `ctx.cwd`, bounded output/time and
owned-process cancellation. CLI JSON is the authority, including failed-run
artifacts and comparison mismatches. `/chipsim` suspends/restores an accessible
host TUI; prime-agent's default daemon gets a separate-terminal launch command.
headless tools never request keyboard input. See [Agent extensions](AGENT_EXTENSIONS.md)
for native-loader/PTY checks and compatibility boundaries. The install test
checks the manifest, included entry/docs and bridge outside the checkout.

`src/agent/activity.js` publishes bounded, atomic per-command activity records and
a latest-successful-run pointer inside prepared projects. `commands.js` records
source retrieval and forwards staged progress from `model.js`, preserving one
JSON stdout result and existing outcomes if journaling fails. `agent note` adds
explicit milestones; `agent activity` exposes recent events to headless callers.

`src/tui/agent-monitor.js` polls these records and model files, discovers legacy
completed runs, verifies published artifacts and the source before loading a
session without persistence. Failed or partial candidates leave the current
experiment intact. `activity-panel.js` renders the eighth view with safe complete
detail wrapping, filtering, browse/follow controls and a summary in other views.
Run loading defers while editing/overlays/dwfv are active, can be paused with `W`,
and preserves inspection through `TuiState.loadSession` options. Monitoring must
not execute model code, start a provider, write to the agent's model files or
install partially authored definitions. The Node monitor tests and real
`scripts/test-agent-monitor-pty.py` exercise concurrently running agent commands;
the latter is included in `npm run test:tui`.

`src/tui/state.js` owns model selection, configuration, trace navigation, source search, and sessions. `src/tui/app.js` owns keyboard input, prompts, playback, and external-viewer handoff. `src/tui/render.js` composes terminal frames. `text.js` owns safe cell-width formatting and complete-text wrapping; `waveform.js` draws bounded complete-value labels and marks columns containing multiple trace values. `trace-detail.js` builds the read-only step/transaction/evidence inspector without changing simulation rules. `src/tui/workspace.js` stores copied PDFs, extracted text, and model JSON under `.chipsim/`; it uses atomic JSON replacement. Keep simulation behavior out of these modules.

`src/tui/source-simulations.js` owns the source-specific chooser and explicit find/create workflow. Read-only choices derive from installed models, not cached analysis IDs. Finding forces a fresh local extraction/hash check before previewing compiler results; creating one reserves a new ID and uses the normal source/check gate. Preserve active experiments on preview/cancel and existing models on creation. Menu items can provide a `detail` string, with bounded `h/l` scrolling for scope. Related built-in examples must remain distinguishable from document models.

`src/documents/cache.js` versions extracted source data and merges fresh extraction with stable document identity. The Poppler extractor stamps the version. Old caches refresh on demand when opening the terminal register-bank builder, using the saved workspace PDF. Verify the unchanged SHA-256 and all linked model citations before persisting; preserve models and experiments without rebuilding or reinstalling them. Replace stale analysis and scan-limit metadata rather than spreading the old record over new data. Refresh never installs newly compiled behavior. Bump the extraction version when newly retained source data needs a cache upgrade; avoid extracting all manuals during startup.

`src/core/trace-diff.js` compares bounded contiguous normalized traces by state, phase, signals, and registers, preserving released/zero/unavailable distinctions and ignoring presentation/log wording. `src/tui/trace-review.js` owns the read-only difference menus and portable comparison export. It captures the baseline session and proposed definition without seeking the working trace or installing a model. Equivalence is limited to the compared experiment.

Behavior-table revisions use `TuiState.previewRevision` to validate/check/simulate without mutation. Saves preserve compatible experiments, back up the prior session, atomically write the model, then commit state. Session loading likewise preflights parameters, inputs, and duration before installation; valid faulting traces remain loadable for inspection. Restore backs up the current session first. Failed writes leave the working model intact, although an already-written backup can remain. Edit drafts and file prompts stay in `behavior-table-editor.js`; no source inference occurs there.

Input-pin experiments use `TuiState.driveInput`: replace one pin/tick event, validate widths/direction, simulate before committing, and retain the cursor. A fault rejects the experiment without replacing the previous trace/stimulus. Shared-pin compilation resolves pin declarations in `src/model/tables/pins.js`; common controls are emitted once and remain consistent across every indexed channel.

`src/tui/stimulus.js` owns atomic event experiments, exact raw-event indices, and bounded model-local input/duration history. `stimulus-editor.js` owns terminal prompts and menus for scheduling and editing. Neither interprets datasheet semantics. The Stimulus view filters display rows while preserving original event indices, marks superseded same-pin/tick rows and unreachable events, and formats complete 32-bit values at the recommended terminal sizes. `views.js` supplies one catalog to the renderer, keyboard navigation, and snapshot CLI. Bulk input imports and history playback share the same simulate-before-commit path as direct pin edits. Addressed accesses record their whole transaction only after the existing acceptance/status checks succeed.

Addressed experiments use optional validated `registerInterface`/`registerMap` metadata (`src/model/register-interface.js`). `src/model/register-access.js` inserts a next-tick access and restores future accesses' original bus fields while rephasing request tokens. `TuiState.accessRegister` simulates before committing and rejects faults or unaccepted/error results atomically. Reads, writes, ignored read-only writes, reset priority, and interrupts remain model actions, not implicit adapter behavior. The reviewed PCA9555 and TCA9534 factories demonstrate this contract; see `MODEL_FORMAT.md` and `DOCUMENT_PROFILES.md`.

`src/documents/extract-node.js` runs Poppler using argument arrays without a shell. It preserves one-based PDF page numbers and hashes the original bytes. `src/documents/recognize.js` uses pinned fingerprints or conservative name matches and associates authored models by source SHA-256. Recognition selects existing behavior; it does not invent a chip implementation. A newly attached source revalidates installed models.

The terminal runtime uses Node.js built-ins and has no npm runtime dependencies. Node.js 22.13+ is required. Poppler is required only for PDF extraction. Python 3 on POSIX is needed for the real terminal test. Rust and dwfv are optional external tools, with no Rust dependency in ChipSim.

```sh
npm start
npm start -- --document path/to/manual.pdf
npm start -- --model pio --snapshot --at 2 --view registers
```

`npm run dev` also launches the TUI directly. Changes take effect on restart. JSON in `models/` is loaded at launch; user models live in the selected workspace. See `docs/TUI.md` for keyboard controls and optional dwfv integration.

## TUI-only interface boundary

`npm ci` installs the pinned contributor formatter. `npm start`, `npm run dev`
and `npm run tui` launch the same terminal application. State graphs, bit flow,
waveforms and comparisons belong in `src/tui/`; shared observations and engine
code remain independent of presentation. Poppler is the PDF extraction backend,
and `.chipsim/` is the persistent terminal workspace.

The browser frontend, server, HTML bundles, IndexedDB storage, PDF.js extractor,
and web build/test dependencies have been removed. Do not add alternate
interactive frontends or HTML simulation demos. `test/tui-only.test.js` enforces
this boundary; `npm run test:install` also checks the packed distribution for
removed web entry points. Headless model, agent and HDL commands remain support
tools for terminal experiments and automated verification.

## Add a model

Prefer declarative JSON for a bounded peripheral scenario; see `docs/MODEL_FORMAT.md` and `examples/timer.model.json`. Importing JSON with `d` requires no rebuild. Each model needs independently justified acceptance cases and explicit source evidence/assumptions. The guided builder provides a starting point; edit and review its assumptions before claiming it describes a particular device.

For behavior beyond the expression language, add a reviewed simulator under `src/models/`, adapt snapshots to the common interface, and register it in the catalog. Keep rendering separate from simulation. Preserve architecture-specific mechanisms and regression coverage.

## Document each feature and behavior change

Update the relevant topic guide alongside the implementation. Add an entry to
[the behavior change log](CHANGELOG.md) for each distinct added or changed
behavior, including bug fixes that change what a user or agent observes. Use
this structure:

- **Context:** the original problem or use case and why the change is needed.
- **Behavior:** the trigger, command or keys, and the resulting observable behavior.
- **Agent use and limits:** a concrete example, applicable scope, preserved state,
  failure behavior, compatibility considerations and remaining limits.
- **Implementation and checks:** the responsible modules and meaningful checks
  that protect the behavior.

Keep current usage in the topic guide and the reason for the change in the log.
Link new guides from `AGENTS.md` and the README. For prepared-project workflows,
update `docs/AGENT_PROJECT.md` and the documentation copied by
`src/agent/project.js`; verify the documentation also reaches the installed
package. Do not invent retrospective release dates or claim unimplemented
behavior. Existing projects retain their prepared documentation snapshot.

## Checks

- `npm test`: numeric formats, built-in width/ACK combinations and constraints, model execution order, wrapping, provenance, builders, and terminal state/rendering.
- `npm run test:tui`: real POSIX PTY interaction, raw mode restoration, navigation, numeric inputs, export, resize, and PDF-to-model creation.
- `npm run verify`: all unit and PTY checks plus all pinned PDF fingerprints and reviewed profile checks, model coverage, example acceptance cases, documentation existence, and the TUI-only architecture boundary.
- `npm run test:dwfv -- /path/to/dwfv`: optional real VCD parser interoperability for six built-ins, two generated scenarios, entered register banks, reviewed profiles, and compiled function-table models, including unknown register values.
- `npm run test:install`: offline installation outside the checkout, package contents, headless commands and terminal snapshots.
- `npm run format`: Prettier for repository JavaScript, JSON, and Markdown.

Tests store temporary terminal workspaces outside the repository.

## Review limits

Quote verification normalizes whitespace and confirms the quote exists on the cited page. PDF text extraction can differ from the printed layout in hyphenation or ligatures; choose robust excerpts and verify them against the original PDF with Poppler. Scanned documents require OCR outside ChipSim.

Timing is normalized, not cycle accurate. eTPU distinguishes capture arrival from shared service time; adjustable ACK capture remains independent of final CLK bookkeeping. VCD files declare a conventional time unit for viewer compatibility, and explicitly label timestamps as normalized ticks. Registers with no value yet are exported as unknown, not zero.

No LLM integration is present. Complete binary function tables can produce models from their content; they do not establish behavior beyond the table scope. Arbitrary-chip modeling still requires developer interpretation and verification. Importing an unfamiliar manual offers local source search, guided scenarios, a constrained model format, and acceptance checks; it does not reconstruct a complete chip automatically.

## HDL observer and synchronized replay

`extensions/hdl-debug/` contains versioned GPL observer patches and original
collector sources for Icarus v12_0 and GHDL v4.1.0 mcode. The explicit optional
`scripts/build-hdl-debug.sh` recipe verifies archive hashes, patches fresh sources,
builds both backends, retains source/logs/licenses and fingerprints installed
binaries. No native build or HDL execution occurs on import or npm installation.

`src/hdl/debug/collector.js` normalizes the dedicated observer stream;
`recording.js` validates identity/references/source hashes/time/value bounds and
reconstructs immutable snapshots through sparse checkpoints. `model.js` adapts
those snapshots for existing terminal renderers and labels timestamp projection
loss. Keep event semantics and metadata outside the UI.

`src/tui/debug-state.js`, `debug-render.js` and `debug-panel.js` own linked
selection, responsive three-pane rendering and replay stops. Resolve the cursor
snapshot once per combined render. A process marker means observed activation;
static read/write/alias relationships never establish the writer of a particular
event. Render imported text through terminal sanitization. Session validation
must complete before installation; failures preserve the active experiment.

Run `npm run test:hdl-debug` with both stock and instrumented simulators, alongside
`npm run verify`, `npm run test:tui`, `npm run test:hdl`, and `npm run test:install`.
The new suite uses independent adder/handshake oracles, stock waveform comparison,
real scheduling/logic/limit/failure captures, backward reconstruction and actual
PTY controls/resize/cancellation. See [HDL_DEBUG.md](HDL_DEBUG.md) for the contract.

## Managed manufacturing services

`src/manufacturing/` supplies versioned profiles, explicit cache setup, project
bootstrap, containerized digital verification and release validation/packaging.
Services share the workbench schemas and ordinary durable design worker, including
pre-manifest setup plans. Read [MANUFACTURING.md](MANUFACTURING.md) for inputs,
limits, native acceptance and binary retrieval. A profile remains `candidate`
until its actual integrated physical acceptance is demonstrated. New profile
versions must pin and test the entire compatible tool/PDK/submission contract.

## Qualification lanes

GitHub Actions runs the source suite, the official SDK lifecycle checks with `CHIPSIM_TEST_BENCHMARK=1 npm run test:mcp`, the install smoke test and `npm run test:mcp:installed`. Before the SDK tests, it builds the [pinned HDL debug tools](HDL_DEBUG.md#install-the-optional-capture-tools) and points `CHIPSIM_HDL_DEBUG_TOOLS` at the resulting install. The SDK tests use these tools to generate and inspect real HDL debug recordings. The installed test packages the working tree, installs the shipped SDK lock and retries a captured checkout job through the installed stdio server.

When agent discovery changes, keep `agent help`, `workbench tools`, generated
programming context, copied project guidance and the MCP catalog aligned. Verify
the running `project` identity against the installed discovery result. Use
`npm run test:mcp:installed -- --native` to add real OpenSTA and IHP acceptance on
an equipped host. [Agent discovery](AGENT_GUIDE.md) · [MCP usage](WORKBENCH_MCP.md)

For a release, use an equipped Linux x86-64 Docker host. Run `npm run test:hdl`, `npm run test:hdl-debug`, `npm run test:eda -- --digital`, `npm run test:physical -- --mcp` and `npm run test:manufacturing:matrix`. Use an empty ChipSim cache for initial setup and share it with the following fixtures. The counter harness transfers the final evidence bundle between two independent SDK clients. Run the installed Prime client acceptance harness and retain its result. Archive the exact runtime/profile digests, negative controls, check IDs, submission ZIPs, bootstrap recovery and import receipts before refreshing the profile acceptance record.

### Assemble the GitHub release assets

`npm run release:bundle -- NEW_DIRECTORY --candidate` assembles a tarball,
catalogs, SPDX inventories and checksums for local installation tests. Use
`--matrix-log FILE` in place of `--candidate` once the four native fixtures
and two bootstrap recovery tests pass. The bundler verifies the runtime and
profile identity, reviewed plan IDs, passing checks and retrieved archive
hashes against the retained qualification records. Run the remaining source,
install, licensing and physical checks before publishing the GitHub release.

Measure workflow latency with
`node scripts/test-workbench-performance.mjs --project DIR --target NAME`.
Pass `--waveform FILE` to include trace import and
`--progress-p95-ms 250` to check the reference fixture's warm polling
budget. The benchmark measures current workflow status and full planning
separately from saved job progress. It also times declared dependency checks
and project revision inventory.
