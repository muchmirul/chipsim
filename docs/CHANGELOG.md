# ChipSim behavior changes

## Progressive development exercises

- [Ten hardware families](PROGRESSIVE_RL.md) cover six steps from expressions
  to resource sharing. Exercise faults, healthy designs and a public-only
  pass with a separate Docker grader and recorded or executed replay.
- Run `node --test test/rl-progressive.test.js`. The profile is for
  development. Existing P0 assignments and grader locks remain unchanged.

## Controlled RTL comparisons

- [Freeze six matched suites and blind independent grades](RTL_COMPARISON.md)
  with `chipsim review-compare`. The operator runs the models and graders.
  `test/review-compare.test.js` checks pairing, evidence and cluster statistics.

## Differential RTL review

- [Review RTL changes](RTL_REVIEW.md) with generated and fixed tests, source
  dependencies, recorded driver paths, SAT witnesses and optional timing and
  placement budgets. A parent can require fresh passing evidence for promotion.
- `test/rtl-review.test.js` checks contracts and incomplete evidence.
  `npm run test:rtl-review` exercises managed HDL jobs. Physical checks
  require local libraries. These are development controls.
- `chipsim design guide rtl-review` locates both installed examples. The
  shared expression generator parenthesizes negated size casts so that
  Yosys 0.33 can read the FIFO proof. CI runs that repair over stdio MCP.
- `review_context` follows dependency paths from edited files.
  `review_result` links the first changed output and earlier watched signal
  to edits, and suggests input changes to test the trigger. The FIFO
  control verifies a one-bit change and both runs after the repair.
- On POSIX, replacing existing files with `file_write` or `review_probe`
  preserves their permission bits even when the client's umask differs.
  New files respect the umask. The source suite tests both with a private
  client so the review gate can still reject explicit mode changes.
- The first pre-reset watch remains readable but cannot implicate the last
  case in the next failure. The terminal regression check also waits for
  all expected screen text together, including across split UTF-8 reads.
  Both changes are covered by the source suite.

## Working across branches

Use `chipsim-rl-env` for episodes and `chipsim-main` for engineering.
The [processor example](RL_ENVIRONMENT.md#external-processor-projects)
now uses the sibling checkout for generation and the environment CLI
for execution and verification. The task definitions and grader pins
are unchanged.

## Operator checks for paired trials

- [Three-seed reports](RL_ENVIRONMENT.md#three-seed-comparison) use
  `extensions/rl/trials.py` to freeze assignments separately from model
  seeds. The previous report counted attempts only.
  The new runner excludes them from repeatability rates. `test_trials.py`
  covers duplicate, missing, interrupted and mismatched records.
- Run `parity.mjs` with `--pilot` to compare 18 scripted controls through
  Prime and Pi, including the full FIFO replacement after a stall.
  The pilot is separate from the 156 development slots.
- [Replay the original 26 archives](RL_ENVIRONMENT.md#reproduce-the-grader)
  with `replay_audit.py` and a pinned private report. The runner stops on
  divergence. Fresh controls and independent review remain separate.
- [Private pair checks](RL_ENVIRONMENT.md#private-repair-candidates) in
  `repair_pool.py` require a functional witness, a passing fix and passing
  regressions before freezing. Source overlap and invalid traces are tested.
  No training profile or grading rule changed.

## Interrupt timer and P0 reproduction

- Separate P0 modes could not test an entire repair cycle. Run
  [timer integration](RL_ENVIRONMENT.md#timer-integration) with
  `rl curriculum demo NEW_DIR --family timer --mode integrate`.
  `extensions/rl/curriculum/timer.py` checks the program, first mismatch,
  repair and regression. Public-only and correct fixtures replay through
  `test_curriculum.py`. This profile is development-only.
- A copied episode or replaced folder could misdirect an action. Curriculum
  reset binds the active directory and top module. The native solver supplies
  the episode ID on each step. `episode.py` seals the simulation result hash
  and exports verified public logs with `replay --public NEW_FILE`. Tests
  exercise stale jobs, foreign IDs, lost responses and private-file requests.
- Worker timeouts and malformed output can look like bad RTL.
  `curriculum/sandbox.py` reports infrastructure failures separately.
  The controller quarantines uncertain launches, including recovery after
  deadline. Fault-injection tests check null rewards without relaunch.
- Operators can [repeat 78 comparisons](RL_ENVIRONMENT.md#reproduce-the-grader)
  with `extensions/rl/reproduce.py` and compare scripted clients with
  `parity.mjs`. `curriculum report` counts denied submissions and timer
  false alarms. Split checks exclude public alternatives and timer lineage.
  `freeze-pool` rejects paths outside the manifest directory, including
  symlinks. The split tests cover each rejection.

## External processor compatibility

- Operators preparing future firmware tasks can pipe provider declarations
  into [the processor preflight](RL_ENVIRONMENT.md#external-processor-projects)
  in `extensions/rl/processor-contract.mjs`. It reports supported selections
  and optionally verifies an existing local run, platform pins and named
  required checks. It never scores or enrolls tasks. `test/rl-processor.test.js`
  covers unknown versions, changed declarations, wrong processors, missing
  checks and stale inputs without requiring a processor installation.

## RISC-V integration coverage

- The stock SoC checks firmware writes with interrupts disabled. To exercise
  an interrupt-driven peripheral, run the [opt-in MCP test](DESIGN.md#risc-v-integration-check).
  `test/workbench-mcp.test.js` builds a temporary project using
  `test/fixtures/riscv-irq/`, checks the recorded interrupt pulse and verifies
  a disconnected wire fails. The shipped SoC and runtime adapters are unchanged.

## P0 grading reliability

- **Private RTL tests.** A seed could miss a faulty load, transition, truncated
  word or partial address check. New `rl curriculum reset` and `demo` tasks use
  [v2 grading](RL_ENVIRONMENT.md#p0-grader-versions). The private implementation
  and repair checks in `extensions/rl/curriculum/tasks.py` retain seeded traffic
  and add deterministic cases from `oracle.py`. Missing required cases in
  `coverage.py` yield an unscored infrastructure failure. Public tests stay
  unchanged. The Docker regressions in `extensions/rl/test_curriculum.py`
  cover all six false rewards, additional variants and valid alternatives.
- **Verification and qualification.** `rl curriculum qualify` records coverage
  counts and requires matching reference passes and reduced witnesses for
  34 mutations. `verify` submissions must expose the expanded family-specific
  fault set in `designs.py`. Split checks exclude the new public sources. The
  tests sweep 1,000 schedule seeds per family and reject a formerly passing
  counter verification sequence. These finite checks leave other bugs possible.
- **Compatibility.** `rl curriculum replay` and `report` use historical scoring
  for pinned v1 archives. `episode.py` rejects mixed task versions and fresh
  v1 execution. The native solver routes new P0 actions to the curriculum
  runner. The legacy FIFO, MCP inventory and training eligibility stay unchanged.

## Clocked hardware curriculum

- **Additional assignments.** To exercise skills beyond a single FIFO edit,
  [`rl curriculum list`](RL_ENVIRONMENT.md#p0-curriculum) exposes CPU development
  tasks with RTL, bus writes, test vectors and structured diagnoses as distinct
  submissions. `extensions/rl/curriculum/episode.py` binds receipts to an
  episode and digest. Its isolated Icarus runner uses Docker for public and
  private jobs. The original FIFO contracts and replay files stay unchanged.
- **Fault controls.** `curriculum qualify` verifies reference designs, checks
  legal stream traffic and reduces witnessed faults. `bank-check` compares
  a local CSV-backed program with RTL readbacks for two storage registers.
  `extensions/rl/test_curriculum.py` covers timer priority, producer behavior,
  interrupted jobs and public-only repairs. Enable the Docker lane explicitly.
- **Agent comparison.** `extensions/rl/parity.mjs` drives fixed actions
  through two installed extension loaders. `solver.ts` adds only public
  instructions and one action tool. It leaves the workbench inventory unchanged.
  `curriculum report` replays pinned episodes and separates scripted controls
  from supplied actor traces. It performs no training.
- **Split preparation.** `audit-split` rejects shared declared lineage and
  duplicated configurations. `freeze-pool` snapshots operator-provided private
  inputs only after checking their hashes. The split tests cover changed input,
  duplicate seeds and leakage. A snapshot does not certify eligibility.

## FIFO repair episodes

- **Agent instructions.** When coordinating an experiment from the `rl-env`
  checkout, use the root `AGENTS.md` and `documentation.md`. The separate
  `extensions/rl/agents.md` prompt gives the solver only the action protocol.
  The [installed guide](RL_ENVIRONMENT.md#give-the-solver-its-context) includes
  a shorter prompt for MCP hosts. The documented walkthrough uses existing
  controller commands, preserves retry receipts and leaves weights unchanged.
  The replay controls in `test/rl-environment.test.js` cover both reward outcomes.
- **Reproducible attempts.** A normal workbench session has no policy budget or
  terminal score. [`chipsim rl reset` and `step`](RL_ENVIRONMENT.md) give one
  FIFO project a call limit, deadline, source digest and durable request receipts.
  Resume an interrupted edit or simulation with identical arguments. Stale writes
  and attempts to edit the testbench are denied and recorded. Only the RTL body
  is editable. The optional POSIX supervisor in `extensions/rl/chipsim_rl/episode.py`
  uses the current local workbench or MCP with the existing tool inventory.
- **Independent grading and replay.** Passing the public test can hide broken
  parameter cases. `chipsim rl grade` checks the sealed RTL against the independent
  queue in `fifo.py`. Operator cancellation and infrastructure failures are
  unscored. `chipsim rl replay` checks an externally pinned archive, optionally
  running the same actions in a new project. `test/rl-environment.test.js` covers
  faulty repairs, source drift, duplicate requests, recovery and changed evidence.
- **Agent integration.** `vf-validate chipsim_fifo` exercises artifact transfer
  into a separate Docker grader. `extensions/rl/test_verifiers.py` checks
  concurrent toolsets, a public-only repair and an unavailable simulator.
  Public simulation runs on the trusted controller host. The optional dependencies
  stay outside the CLI and the existing learner.
- **Legacy comparison.** `chipsim rl expression GROUP_DIR` checks stored v5
  qualification groups without regenerating actions. `expression.py` rejects
  mismatched rewards or advantages. `test_episode.py` checks a rejected call and
  token masks. Imported examples and the FIFO demo are development controls.

## OpenTitan testplans and verification campaigns

- `opentitan_testplan` in `src/workbench/opentitan.js` stages an explicit Hjson import graph for pinned DVSim. It reports expanded test mappings and planned covergroups, with no execution. The parser tests reject traversal, missing imports, cycles and duplicate keys.
- `verification_plan` in `src/workbench/verification.js` captures a bounded seed and parameter matrix plus optional proof targets. Review the returned starts. The [example SDK client](VERIFICATION.md) runs them serially under existing managed-job controls and reconnects by request ID.
- `verification_status` verifies current inputs, tools and immutable results. It merges passing waveform witnesses by test and configuration. Failed or missing cells, unsupported coverage, unproven tasks and waivers stay visible. The SDK test in `test/verification.test.js` exercises reconnect, incomplete and complete matrices, optional SBY proof, source drift and corrupt evidence.

## Archived replay evidence and one-shot gate runs

- `input_bind` links a captured producer artifact or a resumable historical upload to its independent size and digest. Bound inputs carry provenance into reviewed plans. `artifact_read` pages binding bytes and `evidence_bundle` returns a verified ZIP for transport. The bridge test checks corrupt chunks, conflicting retries and bundle round trips.
- `inspect_recorded` opens archive evidence without simulation. It reports a log-only recording or returns the requested VCD scope and timestamp window with X, Z and unavailable values preserved. The bridge test checks duplicate timestamps, missing scope and missing trace.
- The `gate-replay` adapter runs a functional Icarus fixture with pinned sources, and `replay-check` assesses exact case IDs and recorded witnesses offline. One-shot grants are consumed before launch, and accepted requests reconnect through the original request ID. The SDK regression covers missing grants, reviewed-plan mismatch, concurrent duplicate submission, reconnect and retry refusal. [Workbench](WORKBENCH_MCP.md#inspect-archived-evidence-and-replay-mapped-netlists) · [Design contract](DESIGN.md#functional-gate-replay-and-recorded-witnesses)

- `image-assemble` verifies a project-owned assembler, its binary, listing and row map against reviewed source and image digests. `wire-check` checks a declared response layout and CRC-16/CCITT-FALSE on positive and malformed frames. MCP fixture tests reject a mismatched image digest and an obsolete length convention.
- Recorded edge windows report signed deviations, peak absolute jitter and the useful-bit/time ratio for fully witnessed windows. Replay bundles carry a local Markdown case summary. Fixture tests cover a late edge, an unknown signal and a truncated recording.

## Agent discovery on workspace connections

The installed agent guides now start workspace discovery with
`chipsim_workspace_projects`. They document how to select a handle, pass it
to project tools, and compare the workspace inventory with installed help.
The single-project connection keeps its own discovery sequence. See the
[connection checks](AGENT_CONNECTIONS.md#check-the-running-mcp-server).

## 2026-12-09 — Provision HDL debug tools for GitHub CI

The source and MCP workflow uses `scripts/build-hdl-debug.sh` to build the pinned simulator observers before `npm run test:mcp`. This gives the clean Ubuntu runner the debug toolchain that the SDK tests need to inspect simulation failures and check nested HDL source freshness. See [qualification lanes](DEVELOPMENT.md#qualification-lanes).

## 2026-12-07 — Replay and traceability for LeanHardware releases

- `chipsim leanhardware doctor` and `chipsim design doctor --target proof` check the pinned upstream commit and the Lean, Lake, Python, PyYAML and Yosys toolchain. Replay uses the same version checks and records executable hashes.
- LeanSpec's authoring brief includes open questions. `author --stage review` runs diagnosis through witness generation and returns concrete traces and competing pin observations for designer review. The FIFO regression checks the empty simultaneous push/pop question against the recorded approval. The MUX regression now generates its decided relation in a fresh LeanSpec run.
- New Lean jobs replay from captured sources. The evidence bundle includes the exact workflow and audit modules compiled by Lean. Both manufacturing pilots gate release on each requirement's mapped RTL and gate cases as well as its checked Lean theorem. The MCP regression checks these links and exercises both proof and simulation failure on deliberate RTL defects. See [the LeanHardware guide](LEANHARDWARE.md).

## 2026-12-07 — Discover and run ChipSim workflows from any agent entry point

- The [ChipSim agent guide](AGENT_GUIDE.md) maps supported project types, workflows, prerequisites and evidence checks. Open it from repository and prepared-project instructions, `agent help` through `connections.startHere`, or MCP through `chipsim://guide/agent`. Agents can compare live capabilities before using optional workflows.
- Installed `agent help` exposes the LeanHardware pilot paths. MCP resolves its guide aliases from the shared discovery inventory and publishes the LeanHardware guide. The discovery and install tests check the same docs and examples across help, prepared projects and the MCP resource handler.

## 2026-12-05 — Reviewed Lean proofs in manufacturing releases

- The optional LeanHardware profile replays upstream LeanSpec diagnosis from reviewed requirements, imports the same RTL used for manufacturing and requires a proof over all finite post-reset pin traces. The counter/XOR and FIFO pilots include designer approvals, independent testbenches, and intentional RTL defects.
- The release service checks the proof top, sources, requirement evidence and supported elaboration before packaging. Failed imports, unresolved review and unproved obligations have separate diagnostics. See the [workflow and reproduction commands](LEANHARDWARE.md).

## Expose current workflow guidance across agent entry points

`agent help`, `workbench tools`, and `design guide` advertise the same lifecycle planner and guide. `agent help` and `workbench tools` expose the intended installation's MCP version and inventory digest. Agents compare those values and the project root with the running server before use. Generated model context, prepared-project instructions and manufacturing bootstrap output now point to the live workflow entry points. The discovery and packed MCP tests cover the command descriptors, resource catalog and generated context. [Agent guide](AGENT_GUIDE.md) · [Connection checks](AGENT_CONNECTIONS.md#check-the-running-mcp-server)

## Resume interrupted bootstrap from the lifecycle planner

When a project bootstrap has an incomplete durable receipt, `chipsim_workflow_plan` exposes the `bootstrapRecovery` record and recommends replay with the original request. The planner leaves the receipt, lock, and partially installed files intact. Native and source-free tests exercise recovery while preserving the project files. The installed native acceptance runner now uses the packed server for both netlist STA and Tiny Tapeout, including the optional LeanHardware release path. [Lifecycle guide](CHIP_LIFECYCLE.md) · [Native acceptance](MANUFACTURING.md#verification-and-implementation)

## Guide digital chip development by deliverable

Agents can call `chipsim_workflow_plan` to enter at requirements, an existing RTL or netlist target, signoff, or an external handoff. The planner uses the bound scope and current verified evidence to identify the next action and the specific deliverable that completes the request. It reads existing jobs, run records, and local or externally attributed dispositions. It performs zero setup, file edits, job submission, or lock recovery. See the [lifecycle playbooks and record format](CHIP_LIFECYCLE.md) and `src/workbench/lifecycle.js`. The MCP regressions cover scoped targets, frozen inputs, stale evidence, external records, and native release packaging.

## 2026-12-05 — Preflight project bindings and frozen sources

A connection can be serving the wrong project even when a candidate looks
relevant. `chipsim_project_preflight` (also `workbench project_preflight`) checks
a known bound root, manifest ID, ChipSim revision and/or up to 64 frozen file
hashes. It rejects mismatches, reports missing and changed files, and never
rebinds, writes files or starts jobs. A match is not behavioral evidence or a
lock on later edits. See [the MCP guide](WORKBENCH_MCP.md#check-a-known-project-or-frozen-source-set).
`src/workbench/preflight.js` shares the read-only implementation across
transports. Tests cover two live SDK connections, candidate scope, and stale,
missing and unsafe inputs.

## 2026-11-19 — Inspect benchmark failures and requirement coverage

- `benchmark_result` separates the job state, a usable measurement and design acceptance. A failed job with a verifiable diagnostic report exposes the outer report and native proof artifacts without a rankable score. EQY traces from an unknown outcome do not by themselves establish a counterexample. A pending result and a wrong proposal digest now have distinct error codes; replay with the same request ID is unchanged.
- The bundled counter retains 80 observations and now checks hold at 15 immediately before an enabled wrap. Prepare a fresh context for the changed fixed inputs. A separate candidate passes the finite simulation but fails to establish required equivalence; the benchmark regressions exercise both failure paths.
- The run-scoped `checks` response distinguishes passing the selected target from evidence for declared project requirements. A declaration alone does not count as verified. See [the workbench guide](WORKBENCH_MCP.md) for the coverage summary and [the benchmark guide](EVOLUTION.md) for result and retry semantics.

## 2026-11-19 — MCP version context after an update

Running stdio servers can retain an earlier tool inventory under the same
package version. Read `chipsim://guide/workbench` on the active connection and
compare its expected version and tool fingerprint with `chipsim_project`.
The guide describes the current candidate, evidence transfer and release
operations and how to reconnect to the same project. The agent discovery test
checks the guide against the installed contract and project response.

## Standalone benchmarking and MCP guide discovery

Current ChipSim provides `chipsim benchmark` and the `chipsim_benchmark_*` MCP tools for scoring one candidate with frozen inputs and verifiable reports. Agents can read `chipsim://guide/evolution` and `chipsim://guide/evolution-objectives` directly from the installed service. Pi Durable handles explicitly requested persistent search through its own MCP connection. The two legacy search launchers and manual Activity writers remain available with deprecation warnings this release.

## 2026-11-18 — Verified Rust prime-agent MCP compatibility

**Context:** Native-extension acceptance covered TypeScript prime-agent, while
Rust 0.10 uses the Python MCP bridge. **Behavior:** The source-checkout
`test/prime-mcp-acceptance.py` exercises the installed `rlm.mcp` client against
real ChipSim stdio servers with isolated configuration replies and temporary
projects. **Checks:** All 32 tools, guide access, structured errors/results, CAS,
project isolation, managed jobs, client reload/replay and binary checksums passed.
The registered descriptor's schemas matched the checkout in a read-only probe.
The report records the validation time, runner checksum and job/run IDs. **Limits:** No
model/provider turns or global configuration writes; the test does not exercise
the Rust daemon/UI. AGENT_CONNECTIONS.md documents error exceptions, connection
reload and explicit environment references for custom manufacturing caches.

## 2026-11-16 — Complete MCP workflow recovery and failure matrix

**Context:** The reliability plan still lacked automated publication/packaging
races and complete helper recovery. **Behavior:** Request-bound bootstrap receipts
reconcile interrupted installation without replacing edited files. SDK journals
retain log cursors, download progress, project identity and the original cache.
Workflow inspection exposes preparation/recovery stages without orphan cleanup.
Diagnostics retain explicit failing cases, and packaging rechecks freshness after
checksum creation. **Checks:** Deterministic job and native packaging barriers,
bootstrap server death, partial/corrupt downloads, concurrent retries, stale locks,
source/policy/dependency edits and owned-container cancellation. See
MCP_RELIABILITY.md for executable coverage and recorded native acceptance.
**Limits:** Explicit retries and acceptance gates remain required; incomplete or
corrupt evidence never establishes a passing release.

## 2026-11-16 — MCP reliability and workflow guidance

Native verification now preserves simulator assertion diagnostics alongside malformed
report findings. Profile support checks runtime and host identity. Workflow discovery
and an official resumable SDK helper expose explicit preparation/run/delivery steps,
durable requests and hash-verified downloads. Release summaries retain verification
scope and optional requirement mappings. The native matrix adds FIFO/UART and the
power controller to counter acceptance. See WORKBENCH_MCP.md, MANUFACTURING.md and
MCP_RELIABILITY.md for commands, limits and test coverage. Existing evidence remains
readable; a changed runtime needs new native acceptance before claiming support.

## 2026-11-16 — Tiny Tapeout digital power-controller example

**Context:** Agents needed a concrete chip-development example using the full MCP
manufacturing path. **Behavior:** `example/power-controller` supplies original
PWM/startup/fault RTL, 14 public-pin cases, source/constraint manifests, native
Tiny Tapeout handoff files and an MCP-only reproduction helper. It uses one IHP
1x1 tile at 50 MHz, a 256-slot PWM period, eight-clock minimum startup and
256-clock power-good timeout. Fault clear requires a stopped request and a clear
fault input. **Checks:** The same fixed tests run on RTL and the physical-flow
netlist; timing/DRC/LVS/native precheck remain required. A separate candidate
intentionally breaks the clear interlock and must fail the unchanged tests. Actual
run IDs, artifact identities and check verdicts are retained in the example's
`VALIDATION.json`; raw support tools and full captured-tool evidence are ignored
by Git and regenerated through MCP. **Limits:** Digital supervision/control for
an external power stage; synchronous control inputs, asynchronous reset, no
analog regulation, gate driver or manufacturer acceptance claim.

## 2026-11-15 — Managed manufacturing setup, verification and delivery tools

**Context:** Agents could edit and simulate RTL through MCP and separately run a
physical adapter, but had no explicit setup/bootstrap or validated delivery
contract. **Behavior:** Shared workbench operations discover pinned profiles,
start durable pre-manifest setup jobs, bootstrap editable projects, inspect
release blockers, package captured submission files and retrieve verified binary
chunks. Setup verifies archived source trees and installed wheel records, repairing
altered managed environments. Bootstrap preserves existing files and starts with a failing testbench.
The release graph adds independent RTL and physical-netlist tests, synthesis and
existing timing/DRC/LVS/precheck gates. Package jobs retain checksum manifests and
companion evidence, and rerun native precheck on the extracted archive;
missing/stale/inconclusive results block release. Labelled owned containers are
stopped alongside their client processes on cancellation.
**Limits:** Linux x86-64 host prerequisites, explicit downloads, pinned Tiny
Tapeout IHP digital profile only. The original counter/XOR fixture passed the
complete cold-cache MCP workflow, all 11 release gates, and all 10 native precheck
cases after archive extraction; evidence identities are recorded in
`docs/manufacturing-acceptance.json`. Local packages do not imply manufacturer acceptance. Ordinary export
and existing physical-adapter pins remain available. **Implementation/checks:**
`src/manufacturing/`, shared workbench/design worker, fast manufacturing tests
and the explicit real `test:manufacturing` MCP runner. See
[MANUFACTURING.md](MANUFACTURING.md).

This log explains changes that affect users or coding agents: the problem, the
new behavior, how to use it, and the boundaries to preserve when extending it.
The topic guides describe the current interface. This log starts with the
changes below; it is not a reconstructed history of earlier features.

## 2026-11-12 — Connect Codex and tools-only prime-agent MCP clients

**Problem/use:** Rust prime-agent 0.10 exposes MCP tools without a resource-read
API, so agents could not retrieve ChipSim's workflow and starter resources.
**Behavior:** `chipsim_resource_read` reads the existing resource allowlist through
the shared workbench contract; the native/CLI forms share it. Server instructions
and discovery advertise the tool. The connection guide includes explicit Codex
and prime-agent MCP registrations and Python discovery calls, and distinguishes
the older TypeScript native extension from Rust prime-agent.
**Checks:** Shared-service and official SDK tests cover guide/schema/starter
retrieval, bounded project reads, invalid URIs and path isolation. Host acceptance
uses protocol calls without provider/model turns; installation remains explicit.

## 2026-11-12 — Keep agent discovery and connection context current

**Problem/use:** Agent guides described MCP as future work, programming context
omitted new connection guides, and input recipes did not cover finite control
images or Tiny Tapeout. **Behavior:** `agent help` and generated programming
context expose `connections`; help, prepared projects and MCP documentation
resources share `src/agent/discovery.js`. `AGENT_CONNECTIONS.md` routes CLI,
native extension and MCP clients to their actual contracts. MCP lists all
cataloged guides and the programmable starter README; `design guide programmable`
and `tinytapeout` describe current inputs and limits. CLI help advertises both
workbench and MCP entry points. Tiny Tapeout discovery includes its measured
`physical-metrics` check alongside timing/DRC/LVS/precheck. Discovery does not probe tools, register clients
or refresh old copied documentation. **Checks:** Source-free discovery/context,
prepared-copy, installed-package and MCP resource tests verify real paths,
content and tool/schema inventories.

## 2026-11-12 — Align native tools with current inspection and worker runtimes

**Problem/use:** Native snapshots lacked circuit/netlist sources, and workbench
tools ran services inside the host runtime despite the existing Node CLI boundary.
**Behavior:** `chipsim_snapshot` accepts `circuit` and `netlist`, shares the TUI
view inventory, and reports source-appropriate default views. `/chipsim` accepts
the corresponding circuit/netlist targets and advertises current launch forms.
Workbench tools invoke the packaged Node CLI with current cwd, literal JSON arguments and
cancellation; `CHIPSIM_NODE` handles compiled/Bun hosts. Workbench arguments
stream over bounded UTF-8 stdin JSON (`--input -`), preserving the
1 MiB file limit without operating-system argv limits. The transport accepts at
most 8 MiB and retains the individual tool/schema bounds. Structured service
failures retain their result envelope and `isError`; process failures still throw.
Managed-job disconnect/cancel semantics are unchanged. **Checks:** Native tool
process/argument/error tests, real workbench calls, host loader checks, snapshots
and installed CLI acceptance; no provider/model turns or settings changes.

## 2026-11-12 — Resolve source freshness from captured HDL origins

**Problem/use:** `workbench source` / `chipsim_source` treated every recording
path as design-root-relative, so `sim/top.sv` could appear current because of an
unrelated root-level `top.sv`. **Behavior:** Managed HDL sources resolve through
the captured task's HDL manifest directory and consumed input inventory;
`currentPath` identifies that design-relative path. Live manifest edits do not
redirect the check. Missing, generated and unmapped inputs remain unknown, and
captured source text and the inspected cursor are preserved.
**Implementation/checks:** `src/workbench/service.js`; nested-source, root-name
collision, invalid live draft, deletion and unmapped-source regressions in
`test/workbench.test.js`. See [workbench inspection](WORKBENCH_MCP.md).

## 2026-11-12 — Keep static netlist controls separate from preserved experiments

**Problem/use:** After `--netlist` or opening a netlist artifact, pressing `1`
showed the previous experiment's waveforms under a synthesized-netlist heading;
Space could then replay that unrelated trace. **Behavior:** Static inspection
allows object navigation, project views and explicit model/data loading.
Simulation/view/edit/save/export shortcuts cannot act on the preserved hidden
model, and the HDL menu omits comparison of that hidden trace. Selecting a model
explicitly exits to Waveforms. Invalid model selections
and failed netlist imports retain the current inspection.
**Implementation/checks:** `src/tui/state.js`, `src/tui/schematic.js`;
`test/workbench.test.js` checks trace/cursor/configuration preservation, and
`scripts/test-netlist-pty.py` (included in `test:tui`) checks real shortcuts,
model exit and terminal restoration at 80×24 and 120×40. See [TUI](TUI.md).

## 2026-11-12 — Recover accepted requests independently of editable manifests

**Problem/use:** Reconnecting with an accepted `job_start` request ID failed if
the design or lock manifest was now an invalid draft. **Behavior:** Lookup of
the durable request binding precedes current-manifest validation. Replays return
the same job/run through missing or invalid manifests and removed targets;
different target/reuse options still conflict. Only new requests validate and
capture current inputs. Execution and explicit cancellation are unchanged.
**Implementation/checks:** `src/design/jobs.js`; real managed-job regressions in
`test/workbench.test.js` cover reconnects, missing/invalid design and lock files,
conflicts and rejection of new requests without duplicate execution. See
[managed design jobs](DESIGN.md) and [workbench tools](WORKBENCH_MCP.md).

## 2026-11-12 — Treat absent metric context as unknown

**Problem/use:** Comparing two run checks with no reported context incorrectly
marked their unit-bearing metrics comparable. **Behavior:** Numeric deltas
require explicit nonempty matching contexts, scopes, fields and units.
Missing/null/empty context yields `comparable: false` and `delta: null`, while
both observed values remain available. Matching explicit contexts still permit
unitful deltas; no whole-design equivalence or aggregate score is inferred.
**Implementation/checks:** `src/design/service.js`; regressions in
`test/workbench.test.js` cover missing and empty nested metadata, matching
contexts, and mismatched corners/scopes/units. See [evidence comparison](DESIGN.md).

## 2026-11-11 — MCP discovery without host filesystem access

**Context:** MCP-only clients could read the workflow overview but detailed guides
and starter files still required direct filesystem access. **Behavior:** Resource
discovery lists installed guides, topic recipes and each programmable starter
file. A fixed resource whitelist prevents arbitrary installation-file reads.
**Checks:** Official SDK acceptance bootstraps every project file by reading MCP
resources and writing through MCP tools before native execution and repair.

## 2026-11-11 — Bounded repeated payload verification

**Context:** Physical runs publish many native artifacts sharing the same captured
inputs. Closure verification repeatedly hashed those inputs for every artifact,
delaying publication and holding the project execution lock. **Behavior:** Each
verification query checks each unique SHA-256/byte-count pair once while still
visiting every evidence record. The next query rechecks payload bytes, so later
corruption is detected. Export still receives record IDs only. Captured source-revision bundles also retain and validate their complete payload inventory when reimported. **Checks:** Shared
payload fanout, repeated queries and corruption regressions in
`test/workbench.test.js`; managed native physical publication.

## 2026-11-11 — Text-first project editing and optional MCP

**Context:** An MCP-only agent could not author ChipSim projects, retain isolated
multi-file candidates, or follow native HDL failures through a shared inspection
API. **Use/behavior:** `chipsim workbench tools` and optional `chipsim mcp --project
PATH` expose bounded file/search/CAS edits, candidate copies, captured revisions,
validation/planning, durable jobs, evidence, linked graph/source/event queries and
exports. The official SDK lives in separately locked `extensions/mcp/`; native
extensions register the same schemas as `chipsim_workbench_TOOL`. Repeated
`job_start` request IDs resolve the original job across clients/reconnects;
conflicting parameters reject. Wait cancellation never cancels execution.
**Limits/preservation:** Standalone CLI remains dependency-free. Root-bound text
operations reject traversal/symlinks and preserve invalid drafts. Atomic writes
cover one file; candidates isolate multiple changes. CAS/locks coordinate ChipSim
clients, not uncooperative external writers. Dead mutation locks report ownership
for explicit recovery. Captured evidence remains immutable and independently
verified. No model providers, network listeners or submission upload are added.
**Implementation/checks:** `src/workbench/`, `extensions/mcp/`, shared design jobs.
Official SDK acceptance creates, runs, diagnoses and repairs native HDL using only
MCP; covers concurrent deduplication, disconnect/reconnect, explicit cancellation,
project isolation, immutable retries, synthesis and portable exports.

## 2026-11-11 — Linked terminal schematic and netlist inspection

**Use/behavior:** `--hdl-debug RUN/debug.json --view schematic` shows bounded real
RTL blocks/ports/signals/connections and recorded values at the shared cursor.
`--netlist YOSYS.json` and verified netlist artifacts expose static synthesized
module/cell/bus connectivity. MCP hardware/trace/source/snapshot tools share IDs
and rendering; source queries report current versus captured hashes. Mapped
comparison queries retain stimulus/time coverage and explicit truncation.
**Limits/preservation:** Static edges never establish observed writers or next
state. Module definitions are labeled separately from elaborated hierarchy;
unknown/X/Z values and partial capture remain visible. Invalid evidence does not
replace a valid inspection. Existing project freshness/run/open controls preserve
the current recording while source changes are assessed.
**Implementation/checks:** `src/workbench/inspect.js`, `src/tui/schematic.js`;
regressions compare MCP/TUI values, identities and exact frames at 80×24/120×40,
partial captures, source staleness and payload corruption; native Yosys inspection.

## 2026-11-11 — Fixed hardware, explicit control-image contracts and comparisons

**Use/behavior:** Optional `engineering` metadata links requirements, role paths
and capability contracts. `program-image` compiles explicit bounded instruction
images to HEX and typed diagnostic reports, rejecting unsupported encodings,
operands, memory overflow, implicit scheduling and resource conflicts before
simulation. `examples/workbench/programmable` loads add and XOR programs into the
same finite hardware. Run comparisons retain per-check verdicts, named/unitful
metric contexts and captured role hashes; cross-candidate comparisons use their
separate evidence stores. **Limits:** Contract consistency is not hardware or
protocol proof; no compiler inserts stalls, rewrites hardware or selects an
architecture. Numeric deltas require matching units/context; absent roles are
unknown. **Checks:** Independent HDL result assertion, two-image hardware identity,
negative contract cases, changed-program freshness and original-snapshot retry.

## 2026-11-11 — Pinned Tiny Tapeout physical-flow adapter

**Use/behavior:** `tinytapeout` runs captured official support tools, pinned
LibreLane and a locked IHP PDK, packages native layout files and runs precheck.
Normalized reports preserve source hashes, nonfinite metrics, resolved corners,
SDCs and original artifacts. Separate timing/DRC/LVS/precheck verdicts gate target
readiness. **Limits:** Explicit `ihp-sg13cmos5l` integration; unavailable, skipped,
missing or corrupt results cannot pass. ChipSim does not install toolchains,
change tile sizes, publish submissions or import private competition HDL. Native
layout viewing stays in KLayout. **Implementation/checks:**
`src/design/tinytapeout.js`, `scripts/tinytapeout-run.py`, explicit
`npm run test:tinytapeout` disposable original counter/XOR fixture. See
[TINYTAPEOUT.md](TINYTAPEOUT.md) for pins, prerequisites and evidence scopes.

## 2026-11-11 — Validate observer events before scope projection

**Context:** Scoped normalization discarded unknown process/signal references and
rewrote event indices before validation, so a corrupt raw stream could become a
complete recording, including an empty recording after dropping an unknown process.
**Use/behavior:** Explicit scoped HDL runs validate raw event identity/order,
monotonic exact timestamps, scheduler metadata, full-graph references, mapped
source locations and values before filtering. Only valid projections are
reindexed, with original `observerSeq` retained. Invalid events outside the
selected hierarchy fail capture instead of being repaired or hidden.
**Preservation/limits:** Valid outside-scope observations are still excluded,
global assertions remain observable, and capture/source/graph budgets and failed
recording diagnostics remain intact. No simulator runs during import/validation.
**Implementation/checks:** `recording.js` shares event/location validators with
`collector.js`. `test/hdl-review-regressions.test.js` compares scoped/unscoped
corruptions (sequence, time, kind, metadata, process/writer/signal, value and source)
and verifies a valid projected stream preserves original order and assertions.

## 2026-11-11 — File-backed Icarus process selection

**Context:** A supported 16,000-process design ran unscoped but scoped execution
threw `spawn E2BIG`, because all selected process IDs occupied one environment value.
**Use/behavior:** Scoped Icarus runs write `capture-processes.txt` after compiling
and pass only its path via `CHIPSIM_DEBUG_PROCESS_FILE`. Native code loads the
bounded version/count/ID format once, checks complete rows, uniqueness, syntax,
count and I/O errors, then uses the selected set for process observation. The
file is retained as a native artifact and exposed as `artifacts.processSelection`.
**Limits/preservation:** Up to 16,384 IDs are supported; an empty set is valid for
combinational scopes. Missing, malformed or truncated selections explicitly fail
capture while preserving source/diagnostic artifacts. Scoped Icarus requires
`capture-process-file-v1` in addition to `capture-scopes-v1`; older builds get
rebuild guidance. Unscoped runs and existing recordings require no new tools.
GHDL retains its native hierarchy filtering. Discovery/import execute no file.
**Implementation/checks:** `run.js`, the Icarus observer and build manifest share
the file contract. Real-backend regressions compare complete 16,000-process
scoped/unscoped recordings and exercise missing files, bad header/count/IDs,
duplicate or overlong rows, truncation, row limits and zero-process capture.

## 2026-11-11 — Stop process monitors before draining logs

**Context:** The child-close handler awaited asynchronous log writes before
clearing its timer. A simulator already exited with code 0 could be reported as
timed out, or cancelled, while only its log callback was still pending.
**Use/behavior:** Child close immediately stops its timeout, capture watchdog and
cancellation listener, then awaits ownership/log writes before returning the
complete result. Log failures still fail the task; they do not signal an exited
process. Running children retain their existing timeout/cancellation behavior.
**Implementation/checks:** `processRun` in `src/hdl/run.js` tracks closed state and
prevents late watchdog actions. Regressions delay log draining past both the
execution timeout and an abort while requiring successful native completion,
and separately require a genuinely running child to time out. Existing tests
retain asynchronous log-failure and live-simulator cancellation coverage.

## 2026-11-11 — Native HDL job diagnostics

**Context:** Managed HDL assertions failed the task but left `job logs` empty,
requiring an artifact search to find the simulator's fatal message.
**Use/behavior:** Native compile/simulation stdout and stderr stream into managed
logs with task/stage/channel labels. UTF-8 split across pipe writes is preserved.
Failed task/job status and compact design status include the first diagnostic
and an artifact ID for the complete native/execution report.
**Limits/preservation:** Per-process diagnostics remain bounded to 1 MiB and job
logs to 16 MiB. Asynchronous log failures fail execution. Query stdout remains one
JSON result; captured artifacts and cursor-based incremental reads are unchanged.
**Implementation/checks:** `src/hdl/run.js`, `src/design/{adapters,jobs,service}.js`;
`test/designer-feedback.test.js` checks split UTF-8, log-write failure and a real
FIFO $fatal available directly through job logs, task status and artifact lookup.

## 2026-11-11 — Declared hierarchy capture and precise limit results

**Context:** A passing FIFO testbench's large reference memory exceeded the debug
object budget with a generic invalid/oversized error. Unrelated harness signals
could consume the observer's native signal budget before DUT observation.
**Use/behavior:** HDL manifests may select `capture.scopes` with 1–16 exact
instance hierarchy prefixes on both Icarus and GHDL. Native observers filter
signals/processes before capture budgets; normalized graphs retain selected
objects/ancestors and connections with retained endpoints. Global assertions
remain recorded and outside-scope failures still fail simulation. Headers mark
scoped recordings; completeness covers only the declared observation hierarchy.
**Diagnostics/gates:** Overflow errors distinguish invalid structure from resource
limits and expose stage/name/observed/maximum. HDL results separate simulation
success from capture completeness; native limit records retain structured counts.
A managed process check reports native process completion; existing execution
and simulation checks retain their task/experiment-and-capture gates. A separate
capture check is available. Failed capture never silently passes a debug task.
**Limits/preservation:** New scopes require observer capability `capture-scopes-v1`;
older fingerprinted tools fail setup with rebuild guidance. Existing unscoped
recordings and runs remain supported. Unknown scopes and no-debug/scoped conflicts
fail explicitly. Scope selection does not alter HDL semantics, source snapshots,
raw size watchdogs or proof scope. Existing recordings are never filtered on import.
**Implementation/checks:** `src/hdl/debug/{capture,collector,recording,tools}.js`,
`run.js`, native observer sources and their build manifest. Regressions cover
structured overflow versus malformed graphs, old observers, a 16,384-word harness,
GHDL oversized harness data, both real backend scopes, nonexistent instances,
global assertion failures, contiguous event replay and full FIFO acceptance.

## 2026-11-11 — Linked signal-name search

**Context:** `/` selected an HDL signal while source/hardware stayed on the previous
object, despite a shared event cursor.
**Use/behavior:** A successful name search routes through common debug selection,
links source and hardware scope, pauses replay and enters BROWSE. `G` returns to
recorded-event following. Ordinary model/waveform search keeps its prior behavior.
**Preservation/checks:** The event cursor, pins, display and replay stops remain
unchanged; a missing match preserves selection. `state.js` reuses
`selectDebugObject`; unit renders at 80x24/120x40 and real PTY search/session checks
cover nested signals and the resulting linked scope/source selection.

## 2026-11-11 — Current target status versus stale history

**Context:** A global stale banner could make a fresh passing target look stale
because an unrelated older run had different inputs.
**Use/behavior:** Project views show READY/BLOCKED/NO RUN for the selected target
and its current short run ID. Current stale evidence is labelled current; older
stale evidence identifies its target and run. No-run and stale states are distinct.
**Preservation/checks:** `src/tui/design-panel.js` still uses shared readiness and
freshness services without executing tools or replacing the active recording.
Mixed current/historical and no-run regressions plus terminal-size inspection
verify the labels; current readiness and artifact byte integrity gates are unchanged.

## 2026-11-11 — Complete ready/valid FIFO starter

**Context:** Extending the minimal simulation starter required assembling synthesis,
netlist binding, fixed-parameter simulation and memory-bearing EQY setup from
separate examples.
**Use/behavior:** `agent help` exposes `examples.rtlVerification`; `design guide rtl`
returns `recipe.verificationExample`. Copy `examples/design/ready-valid-fifo` into
a new project. Its five managed tasks require eleven checks and use an independent
transaction scoreboard, declared DUT capture, actual generated netlist bindings,
SAT induction and a reversible occupancy mutation. The README documents native
first-failure inspection and explicit locks for script-launched tool dependencies.
**Limits/checks:** The minimal counter remains unchanged. No tools/PDKs/providers
are installed by discovery or examples. Formal covers only the declared default
configuration/reset/data scope; generic cells are not physical PPA. Installed
package checks assert guide paths/assets, and real backend acceptance exercises
all five tasks, proof outputs, mutation rejection, preserved tests and byte restore.

## 2026-11-09 — Reusable native evolution sessions after cancellation

**Context:** A missing candidate or interrupted submission wrote a session-wide
`CANCEL` marker, blocking later valid submissions to the same caller-owned session
and allowing cleanup to reach other submissions' jobs.
**Use/behavior:** `chipsim evolution evaluate --session ID` gives each command a
new `evaluations/SESSION/invocations/INVOCATION` directory for configuration,
candidate projects and cancellation. Search workers share their supervisor's
invocation. Cleanup cancels that invocation's jobs and blocks its later stages;
later commands can reuse the session.
**Agent use and limits:** Retry with the same `--session ID` after fixing a missing
candidate or interrupting an evaluation. The session's frozen benchmark inputs,
earlier configurations and evidence remain intact. The caller still owns its
final summary; commands without `--session` retain automatic session closure.
**Implementation and checks:** `examples/evolution/{evaluator,command,search}.py`
share invocation identity while freezing inputs at the session level. Provider-free
contracts check worker cancellation and unrelated invocation isolation; native
workflow regressions check missing candidate, interruption, accepted retry, retained
snapshot/configuration and caller/default session ownership.

## 2026-11-09 — Validate fixed dependencies of custom replay targets

**Context:** Custom benchmark validation skipped replay-only task inputs, so an
evaluation could seal a report whose captured inputs could not replay a saved case.
**Use/behavior:** `chipsim evolution validate --benchmark benchmark.json` and
evaluation now validate the replay dependency graph alongside evaluation/formal
targets. Missing or unlisted scripts, HDL configurations and producer inputs fail
before freezing inputs. The generated `replay-case.json` is allowed for replay.
**Agent use and limits:** Include every fixed replay dependency in `files`; keep
the case file generated by `reproduce --case N`. Validation reads the project
without adding files or probing EDA tools. The generated-input exception applies
only to replay and cannot enter a captured execution plan. Validation establishes
dependency completeness, not the behavioral correctness of an authored recipe.
**Implementation and checks:** `src/evolution/project-info.mjs` validates replay
through the shared `src/design/project.js` planner's read-only generated inputs.
Provider-free tests remove replay scripts/configurations from the inventory and
disk, verify no project mutation, and reject generated inputs in execution plans
or ordinary evaluation stages. Native custom-counter replay still runs after the
original source project is deleted.

## 2026-11-06 — Combined connected-circuit and evolution context

**Context:** The local branch contained the native text evolution workflow while
GitHub's public history contained connected circuits, managed multi-objective
evaluation and source-free packaging. Agents working from different checkouts
could see different commands and incompatible evolution definitions.
**Use/behavior:** The combined checkout supports `circuit` and `evolution` through
the CLI and native agent controller. `AGENT_QUICKSTART.md` routes tasks to circuit
inspection, native benchmark evaluation or the separate `--workflow` runner.
`EVOLUTION.md` documents native benchmark JSON; `EVOLUTION_OBJECTIVES.md` retains
the existing multi-objective JSON contract. `agent help` exposes both guides,
native benchmark paths and connected starters. New prepared projects and their
programming contexts carry the same guide discovery and scope distinctions.
**Preservation:** Existing connected semantics, independent verification,
multi-objective units/weights/lineage and native feedback/reproduction/formal
gates remain available. Public packages exclude private vendor originals;
source-backed tests still require exact private reference bytes. Existing
prepared documentation snapshots are not rewritten automatically.
**Checks:** Combined contract tests, installed guide/link discovery, both command
families and real circuit/evolution backends validate the reconciled interfaces.
Native benchmark tests are now `test/text-evolution-workflow.test.js`; the
existing `test/evolution-workflow.test.js` retains multi-objective coverage.
The process bridge accepts circuit and native evolution result envelopes; the
general-controller regression exercises both real command families.
The native timeout regression preserves a one-second total budget check and,
when it expires during preparation, separately tests an accepted hanging job
with a ten-second budget. Deadline exhaustion before launch does not fabricate
job evidence or change production cancellation semantics.
The post-launch overall-search deadline fixture likewise allows ten seconds
for setup while retaining its indefinite simulator and cancellation assertions.

## 2026-11-04 — Complete agent entry context for text evolution

**Context:** Repository instructions omitted the new evolution workflow, while
prepared-project instructions linked its guide from the wrong directory and
did not distinguish self-managed evaluation sessions from caller-owned sessions.
**Use/behavior:** Start with `AGENTS.md` and `docs/AGENT_QUICKSTART.md`, or discover
installed guide paths with `chipsim agent help`. New prepared projects receive
the quickstart alongside the detailed evolution guide. The entry context covers
workflow selection, prerequisites, a manual improvement loop, retained failure
reports, fixed inputs, formal gates, comparison/reproduction, session ownership,
native tool timeouts and the evidence to return. Provider guidance distinguishes
offline commands from explicitly configured external search.
**Limits/preservation:** Existing prepared folders retain their documentation
snapshot; `agent context` refreshes capabilities, not copied docs. No tool,
provider or agent configuration is changed. Native command behavior is unchanged.
**Implementation/checks:** `src/agent/project.js` copies the new guide,
`commands.js` exposes installed paths, and the extension description advertises
evolution discovery. Preparation and outside-checkout installation checks verify
the copied guides and instruction links.

## 2026-11-04 — Text-based evolution definitions, feedback and reproduction

**Context:** Benchmark-specific feedback omitted counter failures, and comparison
and reproduction required manual inspection of separate artifacts.
**Use/behavior:** `chipsim evolution` adds discovery, validation, evaluate/evolve,
readable or JSON report output, context-aware comparison, full reproduction and
focused failure replay. Custom version-1 JSON definitions connect ordinary design
targets with exact trusted report producers. Each search freezes its fixed inputs;
version-2 evaluation reports capture shared failure cases and managed input snapshots.
The legacy Python commands remain available, and version-1 reports remain readable.
**Formal:** `--formal`, or `formal.required` in a definition, gates acceptance on
the existing EQY adapter. Bundled references cover the counter from its first reset
and the binary combinational ALU. An unproven result is not labeled a counterexample.
**Limits/preservation:** One editable `.v`/`.sv` file, 64 KiB; fixed inputs up to
32 MiB/512 files; up to 32 stages and 16 reported failure cases. Full reproduction
requires the captured tools/runtime/dependencies; focused replay is never a full
benchmark pass. Counter repair scores remain partial progress; custom/ALU
optimization and enabled formal acceptance remain gated. Generic cell counts do
not establish physical PPA. No automatic tool or provider installation occurs.
**Implementation/checks:** Shared Python definitions, feedback, workflow,
verification and replay helpers back the native CLI and example entry point.
Contract and real-tool regressions cover source deletion before replay, sequential
history, changed evidence, comparison contexts and a simulation-passing reset bug
rejected by formal. Agent integration adds evolution discovery, JSON envelopes and
bounded command timeout/cleanup. Packaging checks exercise the installed commands.
See [EVOLUTION.md](EVOLUTION.md) for the complete contracts and test commands.

## 2026-11-04 — Reusable evolution benchmarks and ALU optimization

**Context:** The counter bridge could repair sampled functional behavior but
offered no benchmark selection or measured circuit-size objective.
**Use/behavior:** `examples/evolution/run.py evaluate|evolve --benchmark alu8
--project PROJECT` evaluates an original eight-operation ALU with directed,
fixed-seed random, exhaustive RTL, Yosys synthesis and exhaustive netlist stages.
Only passing candidates score `1/(1+cell_count)`; the omitted benchmark remains
`counter` with its previous behavior. Independent scoring produces per-operation
counts and up to 16 concrete failing vectors. Bounded replays and sealed evaluation
reports are linked through existing terminal candidate/events and evidence APIs.
**Limits/preservation:** 524,288 binary combinations cover the specified settled
ALU interface, not analog behavior or a formal proof. Generic cells are not
physical area, timing or power. ALU requires separately installed Yosys and
defaults to 300 seconds; counter retains 60 seconds. Missing tools, failed or
incomplete stages cannot earn positive fitness. Search/provider configuration
stays external; background reports preserve the inspected recording and cursor.
**Implementation/checks:** The benchmark registry, shared job/evidence bridge
and `alu8/` pack live under `examples/evolution/`. Oracle/report tests and real
Icarus/Yosys acceptance cover binary coverage, flag errors, unknown values,
stage gating, netlist mismatches, measured size and deadlines. Existing counter,
dashboard and installation regressions retain their coverage. See the
[benchmark guide](../examples/evolution/README.md).

## 2026-10-30 — Connected-circuit agent playbook and discovery

**Context:** The feature contract described implementation semantics, but agents
needed a practical source-selection, execution and result-reading procedure.
**Use/behavior:** `docs/AGENT_CIRCUITS.md`, root/scoped `AGENTS.md` and the agent
guides explain authoritative JSON versus RTL, explicit initialization/old-state
sampling, exact commands/result fields, bounded cases, stale recovery, native
tool calls, managed evidence, viewer handoff and reporting. `agent help` and
`design guide circuit` expose installed instructions/starter/RTL paths; agent
contexts link the playbook and new prepared projects copy it.
**Limits/preservation:** Documentation does not install tools, authorize providers
or refresh existing project snapshots. Unsupported hardware remains explicit;
integrity validation, rule coverage and simulation are not interchangeable.
No circuit or ordered model execution semantics change.
**Implementation/checks:** Agent discovery/context/preparation, copied-document
and installed-path checks. Source-free preparation verifies exact guide copies;
installed-package checks exercise the playbook and scoped instructions outside
the checkout. See [AGENT_CIRCUITS.md](AGENT_CIRCUITS.md).

## 2026-10-30 — Copyable managed circuit starter

**Context:** Agents had loose source examples but no ready project showing the
required checks and durable job/evidence loop for connected circuits.
**Use/behavior:** Copy `examples/connected-circuit/` to a new project and read its
`AGENTS.md`. `analyze` checks complete rules using Node; `verify` adds real Icarus
correspondence across all 1024 binary counter/capture edge assignments. Explicit
execution/output/coverage/simulation/correspondence requirements gate readiness;
portable circuit-session outputs support verified terminal inspection.
**Limits/preservation:** The starter is illustrative, not validation of a user's
different hardware. Adapt authoritative source and independent expectations,
preserving required checks. Existing example source bytes and bounds remain
unchanged; Icarus is needed only for the native target.
**Implementation/checks:** The two design manifests and scoped instructions;
managed tests copy the actual project, execute both targets, verify captured
evidence and assert 1024 measured cases. The installed-package gate runs the
Node-only target outside the checkout. See [AGENT_CIRCUITS.md](AGENT_CIRCUITS.md).

## 2026-10-30 — Connected circuit state/next-state contract

**Context:** Ordered JSON assignments and observed trace flow could not express
a first-class wiring contract with simultaneous register updates. Cross-connected
registers need both D expressions to sample old Q, independent of rule order.
**Use/behavior:** `circuit inspect/check/step SOURCE.json` accepts version-1
connected inputs, stored state, combinational nodes, outputs, slices and explicit
port connections. Complete tables or typed unsigned expressions define rules,
numeric priority, load/hold/reset/safety reasons. One-event evaluation samples
one old-state network and commits accepted updates together, then settles outputs.
**Limits/preservation:** One rising clock with explicit initial zero; binary
initialized state only. Async controls, multiple/gated clocks, X/Z, memories,
latches and combinational loops reject. Existing ordered JSON/table semantics
and sessions remain unchanged. This models declared digital behavior, not
physical wiring/layout accuracy or transistor/timing effects.
**Implementation/checks:** `src/circuit/model.js`, `expression.js`, `relation.js`;
independent exhaustive swap/load/counter oracles, reordered declarations/rules,
missing paths, slices, selected mux paths and same-edge old-state capture in
`test/circuit.test.js`. See [CONNECTED_CIRCUITS.md](CONNECTED_CIRCUITS.md).

## 2026-10-30 — Exact rule coverage and native HDL correspondence

**Context:** Trace coverage cannot establish that every permitted binary state
and input combination has an unambiguous next-state rule; enumerated whole-chip
lookup tables are impractical.
**Use/behavior:** `circuit check` uses bounded reduced ordered BDDs to check all
binary old-state/input assignments for missing rules and disagreeing equal-priority
winning writes, returning concrete witnesses. `circuit build` emits the same
model as SystemVerilog and compact SMT-LIB. `circuit run` reuses native Icarus
execution; `circuit verify [--rtl FILE]` compares injected old state, actual
sampled inputs, next Q and settled outputs against the model.
**Limits/preservation:** `complete-scoped-proof` covers rule completeness/agreement
only, not reachability or temporal/HDL equivalence. BDD budget exhaustion is
inconclusive. Native correspondence is simulation-only: exhaustive up to 12 domain
bits/4096 cases, or explicit cases for larger models. Native mismatch is a
counterexample; incomplete execution is inconclusive. Existing destinations are
preserved and failed native runs retain diagnostics/partial evidence.
**Implementation/checks:** `bdd.js`, `hdl.js`, `files.js`; arithmetic checked
against independent expectations, compact 128-bit state, budget exhaustion,
actual Icarus swap/load/capture runs, intentional wrong RTL, unknown outputs and
source/tool/artifact identity checks. See [CONNECTED_CIRCUITS.md](CONNECTED_CIRCUITS.md).

## 2026-10-30 — Authoritative HDL connected-model import

**Context:** An independent handwritten transition table could disagree with
existing RTL, while FSM-only extraction omits datapath state and real wiring.
**Use/behavior:** `circuit import FILE.sv --top NAME --clock CLK --initial JSON
--out NEW_DIRECTORY [--yosys PATH]` runs an existing Yosys, consumes actual
lowered gate/DFF bit connections and initialization, and captures retained-state
source mappings, original bytes, tool version/hash, script, netlist and diagnostics.
Small domains are checked against the original RTL in Icarus using mapped state
injection; larger domains accept explicit `--cases` or remain unverified there.
**Limits/preservation:** One self-contained unsigned compilation unit and a
reviewed binary primitive subset; absent initialization, unsupported cells,
latches/async state, gated clocks and loops reject. Source names do not invent
reset behavior or wiring. Bounds and original-correspondence status stay explicit.
No tool installation, automatic formal proof, PPA or physical reconstruction.
Changed available RTL/tool identities make derived bundles stale.
**Implementation/checks:** `src/circuit/import.js` and real Yosys/Icarus import
regressions in `test/circuit-import.test.js`, including all swap states,
unsupported constructs, retained diagnostics and original-RTL staleness. See
[CONNECTED_CIRCUITS.md](CONNECTED_CIRCUITS.md).

## 2026-10-30 — Terminal connected rules, probes, source and observations

**Context:** Existing trace/source views did not separate a complete connected
relation from one selected step or recorded simulator observations.
**Use/behavior:** `--circuit SOURCE|BUNDLE|SESSION` or `d` opens a checked model;
`O` selects its view. `t/e/o` show static rules, a one-step probe or native
observations, `s/r` frozen authoritative source or generated RTL, `[/]` state,
and `p` an explicit probe snapshot. Q/next Q, selected rule/priority/reason,
connected ports and selected versus structural dependencies are inspectable.
Details wrap and scroll; common native JSON/CSV/VCD exports and portable connected
sessions retain identities. Verification-harness state injection is labeled.
**Limits/preservation:** Probes do not execute HDL or advance a recording. Failed
imports preserve the active model; mode switches preserve cursor/recording.
Portable sessions identify frozen evidence rather than claim current source
agreement. Old session formats remain intact.
**Implementation/checks:** `src/circuit/view.js`, `src/tui/circuit-panel.js` and
load/render/key integrations; unit and actual PTY checks at 80×24/120×40 cover
atomic probes, source/RTL modes, native cursor preservation, stale rejection,
portable reopening and terminal restoration. See [TUI.md](TUI.md).

## 2026-10-30 — Managed connected tasks and installed agent discovery

**Context:** Circuit checks needed the same reproducible job/evidence loop as
other chip-development tools, with scoped readiness and inspectable artifacts.
**Use/behavior:** Managed `circuit` tasks explicitly select check/build/run/verify;
source/options and compiler identity enter their fingerprint. Coverage, native
simulation and correspondence checks are separate target policy choices.
Verified `circuit-session` artifacts open directly. `agent help`, the native
general controller and `design guide circuit` expose installed commands,
examples and documentation; new prepared projects copy the guide.
**Limits/preservation:** Execution success alone is insufficient. No PDF,
provider or additional runtime dependency is added. Existing prepared project
documentation snapshots remain unchanged. Tool execution stays explicit.
**Implementation/checks:** Design adapter/contracts, agent discovery/preparation
and artifact opening; managed jobs verify passing/failed coverage, frozen source
closure and portable artifact inspection. Installed-package checks exercise
discovery, complete coverage, generation and a source-free terminal frame outside
the checkout. See [DESIGN.md](DESIGN.md) and [CONNECTED_CIRCUITS.md](CONNECTED_CIRCUITS.md).

## 2026-10-30 — Isolate evolution invocation state

**Context:** Appending even a rejected manual candidate could overwrite a live
search's session-level adapter configuration, changing subsequent evaluations.
**Use/behavior:** `run.py evaluate --session UUID` now validates inputs before
creating invocation state, then writes an exclusive configuration under
`evaluations/SESSION/invocations/INVOCATION/`. Each call has independent worker
projects and a cancellation marker; output includes both UUIDs. The caller
continues to own closure of an appended session.
**Limits/preservation:** Existing session-level files and other invocations are
preserved. This is application-level input isolation, not an OS sandbox.
**Implementation/checks:** `run.py`, `evaluator.py`, `support.py`;
`test/evolution-workflow.test.js` checks rejected appends, exclusive writes and
cancellation isolation. See [EVOLUTION.md](EVOLUTION.md).

## 2026-10-30 — Project-defined measured evolution objectives

**Context:** Three hardcoded functional-repair goals could not evaluate a chip
developer's own managed RTL flow or measured optimization objectives.
**Use/behavior:** `run.py evaluate|evolve --workflow FILE` accepts explicit fixed
template files, one mutable Verilog/VHDL source, a managed target with required
checks, a named report producer and objective units/directions/ranges/weights.
Frozen input hashes are checked on every copy. The adapter verifies exact run
attempt/artifact identity before accepting finite measured values, normalizes
and weights fitness, and gates it on required readiness checks. A runnable
counter activity example and installed agent discovery demonstrate the format.
**Limits/preservation:** 256 files, 4 MiB/file, 16 MiB total, 64 KiB candidate and
16 objectives. Invalid/incomplete custom reports receive an explicit -1 penalty
without invented measurements. Failed gates retain available raw metrics but
block fitness. Existing built-in scores and zero penalties stay compatible.
Physical PPA needs real tools/reports/libraries/constraints; the example measures
simulation activity only and is not a useful physical optimization benchmark.
**Implementation/checks:** `workflow.py`, evaluator producer lookup and
`project-workflow/`; contract tests cover normalization, units, invalid bounds,
path escape and changed trusted bytes. Real Icarus tests verify independent
correctness gates, sealed evidence and measured activity. Installed checks cover
packaged helper/template discovery. New prepared projects copy
[EVOLUTION.md](EVOLUTION.md); existing project snapshots remain intact.

## 2026-10-30 — Recorded optimizer ancestry and honest unknown labels

**Context:** Evaluator callbacks supplied no parent/generation and the dashboard
incorrectly labeled every missing parent as root. Source hashes also merged
distinct optimizer individuals with identical RTL.
**Use/behavior:** Optimizer evaluations receive unique attempt identities. The
supervisor imports actual checkpoint parent/generation only after matching
evaluator identity and code SHA-256; metrics remain those from managed evaluation.
Finalist remeasurement uses a fresh job and retains observed identity/ancestry.
Candidate rows show root only for explicit generation zero, otherwise unknown.
**Limits/preservation:** Bounded OpenEvolve 0.4.0 checkpoint import; partial,
malformed or unmatched records leave ancestry unknown. Manual parent/generation
flags still record only caller-supplied facts; no guessed generations or metrics.
Migration copies are not new variations. Polling preserves the inspected trace.
**Implementation/checks:** `lineage.py`, evaluator callback and work-panel rows;
checkpoint/protocol tests cover identical-code children, retained metrics and
fresh finalist jobs. Unit/PTY checks inspect both terminal sizes. See
[EVOLUTION.md](EVOLUTION.md) and [AGENT_WORK.md](AGENT_WORK.md).

## 2026-10-30 — Overall evolution deadline

**Context:** Candidate timeouts did not bound manual queue waits or total search
duration, including the final independent evaluation.
**Use/behavior:** `run.py evolve --search-timeout SECONDS` bounds invocation
setup through fresh finalist measurement. Expiry returns 124, fails the owned
session, stops the optimizer process group and requests invocation job
cancellation. Late best-so-far results are not accepted. Candidate CLI waits
also respect the remaining evaluation budget; interrupted launch replies trigger
project job discovery/cancellation.
**Limits/preservation:** POSIX timers/process groups; 1–86400 seconds, default 900. Cleanup/journal writes can take extra time and process-group shutdown
escalates after five seconds. Ctrl-C/SIGTERM remains exit 130. Provider-side
spending limits and SIGKILL recovery remain external; evidence is retained.
**Implementation/checks:** Supervisor timer and evaluator cleanup;
provider-free protocol tests interrupt a queue that returns best-so-far on TERM,
and real managed Icarus checks cancel a hanging finalist. No test starts a model
turn. See [EVOLUTION.md](EVOLUTION.md).

## 2026-10-27 — Developer-authored CSV register experiments

**Context:** Hardware developers maintain register maps in spreadsheets and
source control; requiring a PDF prevented direct experiments with their own
specifications.
**Use/behavior:** `table registers MAP.csv --width N --priority before|after
--name NAME --out NEW_DIRECTORY` validates explicit name/address/mode/reset/mask
columns and creates a runnable source-linked model, demonstration traces,
session, source bundle and fingerprinted original CSV. The TUI attaches CSV
source evidence as one logical page; `d` imports a CSV and `c` opens guided
register creation with that row file selected. Existing row-file prompts accept
the same CSV columns. `design guide` and native command discovery link the guide.
**Limits/preservation:** 1–16 words, width 1–32, 64 KiB, explicit supported
storage modes only. No inferred vendor behavior or RTL generation. Existing
destinations reject; invalid tables produce no result directory. Source hashes
identify authored bytes, not independent hardware truth. PDF gates stay intact.
**Implementation/checks:** `src/tables/`, register-bank builders and source/TUI
loading; `test/csv-inputs.test.js` verifies no-Poppler creation, exact bytes,
source-quote checking, unsigned words, independent results, sessions, both
terminal sizes and output preservation. See [CSV_INPUTS.md](CSV_INPUTS.md).

## 2026-10-27 — CSV model stimulus

**Context:** Spreadsheet/script event schedules required manual JSON conversion.
**Use/behavior:** `--inputs EVENTS.csv`, TUI stimulus loading, agent model runs
and managed model tasks accept named tick/signal/value columns. `table stimulus`
validates against an explicit model and emits a fingerprinted CSV copy and
`inputs.json` for other scripts, without simulation. Native agents use the same
general command tool and structured errors.
**Limits/preservation:** 1 MiB, 10000 events, normalized ticks 0–10000, declared
input widths only; no live HDL injection or trace-to-stimulus conversion. Stable
tick sorting preserves same-pin/tick order. Failed terminal import preserves
the prior trace/configuration; successful replacement supports undo. Unknown or
missing columns/values, invalid UTF-8 and formulas reject.
**Implementation/checks:** `src/tables/stimulus.js`, shared model/CLI/TUI input
paths; CSV regressions cover syntax, bounds, direction, high-bit values,
ordering, real register effects, failed replacement and undo. Installed CLI
tests exercise the same workflow. See [CSV_INPUTS.md](CSV_INPUTS.md).

## 2026-10-27 — Reject native environment time wrap

**Context:** A profile with `timeUnit: "1s"` and an edge at tick 1,000,000,000
could overflow Icarus's native time counter when another module used 1 ps
precision. The run previously succeeded with an incorrect edge timestamp.
**Use/behavior:** `hdl run` now checks native elapsed time before each generated
environment frame. Time wrap fails the run with an explicit diagnostic before
driving the frame. The profile/report, generated source, diagnostics and partial
capture remain inspectable; existing runs are preserved.
**Limits/preservation:** The native design's finest precision determines its
range. Large schedules still work at compatible coarser precision; stimulus
beyond an earlier testbench finish is not executed or certified. This does not
change the declared units, realized random schedule or normal HDL ordering.
**Implementation/checks:** `src/hdl/environment.js` and real-Icarus regression
coverage in `test/hdl-environment-backends.test.js` reproduce fine-precision
overflow and verify the same large schedule at seconds precision. See
[HDL_ENVIRONMENT.md](HDL_ENVIRONMENT.md).

## 2026-10-19 — Expose digital environments to coding agents

**Context:** Digital environment profiles were documented but missing from agent
help, programming-context links and copied project guidance.
**Use/behavior:** Agent discovery now links the environment/debug guides. Newly
prepared projects copy the environment guide and explain explicit DUT wiring,
new runs and schedule inspection. The testbench input recipe links the same
workflow; README and feature guides use Mermaid diagrams.
**Limits/preservation:** No environment semantics, RTL, seeds, defaults or resource
limits change. Existing prepared projects are not refreshed automatically.
Binary stimulus is not analog noise, calibration or a timing proof.
**Checks:** Context/preparation and design-guide tests, environment regressions,
installed documentation discovery and package checks.

## 2026-10-19 — Reproducible digital environment perturbations

**Context:** Timing-offset compensation needs experiments with declared external
delay shifts and disturbances before hardware exists. Rewriting a completed
waveform cannot test the hardware's reaction.
**Use/behavior:** An inline `environment` profile in a SystemVerilog HDL manifest
generates a finite native `chipsim_environment` stimulus module during `hdl run`,
including H-menu/native-tool runs. Explicit testbench wiring exposes both nominal
and disturbed signals to the same source/RTL/waveform viewer. Profiles support
fixed delay, signed trim, seeded bounded per-transition jitter, and half-open
XOR glitches. Whole channel vectors update together. `environment.json` preserves
normalized profile, bit mapping, algorithm/seed, each realized edge and source
fingerprint. Example manifests show no delay, late effects, explicit compensation,
remaining jitter, glitches sampled by a consumer and a retained assertion failure.
**Limits/preservation:** Finite external binary events only; no arbitrary live-net
force/bind, analog amplitude, metastability, clock drift, physical qualification
or automatic calibration/compiler. Timing support cannot advance an event before
its declared source. Collapsed/reordered same-channel arrivals reject rather than
silently clamp/sort. Cross-channel reorder is allowed. Testbenches own clock/reset
and native HDL race handling. Existing manifests, working sessions and data-only
imports are unchanged; new runs never overwrite old ones. A few seeds do not prove
worst-case timing or establish a measured hardware profile.
**Implementation/checks:** `src/hdl/environment.js`, `src/hdl/run.js`, focused pure
generator tests and real stock/observer Icarus tests for DUT sampling, source/report
provenance, reproducibility and preserved failures. Existing HDL, TUI and packed
installation checks cover the shared runner/interface. See
[HDL_ENVIRONMENT.md](HDL_ENVIRONMENT.md).

## 2026-10-19 — Shorter evolution guides with Mermaid diagrams

**Context:** The evolution explanations were too long and used text diagrams.
**Use/behavior:** README summaries and the three `EVOLUTION_EXAMPLE.md` guides
now use shorter factual wording and Mermaid graphs for workflow, hardware and
candidate lineage. Commands, measured scores, evidence links and key limits remain.
**Limits/preservation:** Documentation only; no RTL, scoring, defaults or resource
limits change. **Checks:** Formatting, links, source/result consistency and
installed-package coverage.

## 2026-10-19 — Explain how goal-driven hardware evolution produced each result

**Context:** Result tables alone did not explain how a hardware goal becomes an
editable RTL candidate, a trusted fitness measurement and a selected design.
**Use/behavior:** Each of the three scenario folders now includes
`EVOLUTION_EXAMPLE.md`, linked from its README and the collection guide. The
walkthroughs show the exact goal/ports, faulty baseline, repaired RTL, conceptual
hardware, real manual-mode queue edits, evaluation/selection and fresh finalist
checks. Counter's two sibling variations are distinguished from the single
variation in each new scenario. **Limits/preservation:** Explanations distinguish
agent-authored edits and manual fixtures from optimizer orchestration, measured
functional behavior from formal/PPA claims, and RTL from fabrication-ready layout.
They explain the additional independently measured constraints/tools needed for
broader chip goals. No runtime behavior, scoring inputs or resource limits change.
**Implementation/checks:** Documentation and packaged-file coverage; source/result
cross-checks, relative links, formatting and installed package discovery checks.

## 2026-10-19 — Group three goal-driven RTL evolution examples

**Context:** A counter alone did not show how the agent/OpenEvolve/ChipSim pattern
applies to other goals. **Use/behavior:** `examples/evolutionary-example` now groups
counter, saturating-adder and priority-encoder subfolders. The shared runner accepts
`--example NAME` (counter by default); selection fixes its goal, interface, copied
harness, scorer and expected observation count. Each has a faulty baseline and
manual acceptance fixture. Adder tests cover all 256 unsigned 4-bit input pairs;
encoder tests cover all 256 masks, including empty and competing requests.
**Demonstrations:** Separate real OpenEvolve 0.4.0 manual-mode runs improved adder
136/256 → 256/256 and encoder 9/256 → 256/256, each with one agent-authored
generation-1 variation and a fresh passing finalist. Prompts/checkpoints, run
verification, trusted bytes and independent rescoring were checked. Agent prior
fixture knowledge is disclosed. A time-zero encoder stimulus initialization issue
was fixed before the completed frozen-harness run.
**Limits/preservation:** Manual fixtures are not optimizer-produced discoveries.
Counter's earlier agent-assisted demonstration remains separately described.
No PPA/formal claim, provider setup, automatic install or global registration
change. Old `examples/evolution` commands must use the new collection path;
installed help and packaging checks resolve it. Isolation/trusted producer checks,
explicit lineage, cancellation and fresh finalist evaluation remain shared.
**Implementation/checks:** A fixed example catalog drives the existing bridge;
trusted waveform scorers reject missing/changed stimulus and incomplete duration.
Source-free scorer tests and opt-in real Icarus managed evaluations cover all three;
installation checks cover packaged discovery and offline Python help.

## 2026-10-19 — Document agent-assisted OpenEvolve integration mode

**Context:** The README described individual candidate evaluation and external
provider models but did not explain the now-demonstrated agent-assisted mode.
**Use/behavior:** The integration table and README show the real counter workflow:
OpenEvolve queues candidate prompts, an existing agent supplies diffs, and ChipSim
runs isolated evaluations before a fresh finalist check. The example README gives
OpenEvolve 0.4.0 manual-mode YAML, queue response format and output locations.
**Limits/preservation:** The measured 11/80 → 80/80 result used two generation-1
variations and agent-authored edits with prior fixture knowledge; it is not an
unattended/provider-backed or blind search claim. Fixed tests establish no PPA or
formal equivalence. Queue waiting is not bounded by the candidate timeout. No
runtime behavior, constants, trusted tests, install or provider permissions change.
**Implementation/checks:** Documentation only. The demonstration retained real
OpenEvolve queue/checkpoint provenance, four verified managed runs, independent
waveform rescoring and a separate passing combined-debug recording. Local evidence
is not bundled with the public package; reproduction produces its own records.

## 2026-10-18 — Complete operating context for external agents

**Context:** Agents could discover individual commands but had to combine
separate guides to control a task, report progress and review evolutionary results.
Prepared project instructions were brief, and model-programming context described
native-backend limits too broadly for the separate design workbench.
**Use/behavior:** `docs/AGENT_CONTROL.md` provides the task-to-result procedure,
mode selection, job/evidence control, search preflight, failure recovery and final
handoff. Root and prepared-project `AGENTS.md` route agents to it. `agent help`
exposes the installed guide and absolute evolution guide/runner paths; `prepare`
copies the control guide. Programming context links the operating guides and
scopes its native-execution limit to `.chip` experiments, without claiming that
external tools or target-compatible firmware backends are installed.
**Limits/preservation:** These are instructions and additive discovery metadata,
not new execution capabilities or authorization. Explicit events do not control
an external agent; model/provider installation and paid/private-data operations
still require user approval. No resource, journal or polling constants change.
Old prepared projects keep their copied docs until explicitly regenerated; current
installed guides remain discoverable. Public distribution/private-source boundaries
and all evidence/check gates remain unchanged.
**Implementation/checks:** Agent help/context, prepared guide copying, native tool
documentation, synthetic-PDF project tests and installed-package discovery checks.

## 2026-10-18 — Live agent task and evolution dashboard

**Context:** Prepared-PDF activity monitoring and the design job list did not
show an external agent's objective, candidate lineage or progress across worker
projects. Users needed to follow ordinary agent work and evolution while keeping
a selected simulation available for debugging.
**Use/behavior:** `chipsim --agent PROJECT` opens a live dashboard in Activity
(`8`), and `--design` attaches the same view. `agent work-start`, `work-event`,
and `work-status` publish/read explicit task or evolution sessions in any existing
directory. Native tools expose these commands and `/chipsim --agent PROJECT`
uses the usual host terminal handoff. Candidate metrics/actions are labeled
agent-reported. Linked job/run/artifact evidence remains explicit and verified
when opened; polling does not replace the active debug recording or cursor.
Starting a repeated candidate attempt clears current metrics/evidence but keeps
its history. Opening external evidence preserves the active design's saved cursor.
**Limits/preservation:** This is local monitoring, not an embedded agent or
capture of private reasoning. Unreported external actions remain invisible.
Existing `--watch` behavior is unchanged. Session completion does not cancel
jobs. Bounded journal reads/publications reject oversized input without deleting
history. No provider setup, network transport or web UI is added.
**Implementation/checks:** `src/agent/work.js`, `src/tui/work-panel.js`, shared
CLI/native extension wiring, focused journal/dashboard/extension tests, packed
installation and actual PTY checks at 80×24 and 120×40. See
[AGENT_WORK.md](AGENT_WORK.md).

## 2026-10-18 — External evolutionary RTL evaluation example

**Context:** An optimizer needs real tool feedback and reviewable candidate
artifacts, not a fabricated score or disconnected text progress.
**Use/behavior:** `examples/evolutionary-example/` provides an optional external OpenEvolve
bridge and provider-free evaluation of individual counter RTL candidates. Fixed
stimulus and an independent waveform scorer produce functional results through
managed ChipSim jobs; journal events link the actual runs/artifacts. Scoring
reports are selected by run and trusted task producer, not just a filename.
The external optimizer runs in a separate process so cancellation cannot turn
its best-so-far result into a completed search. Debug capture
is explicit for selected candidates, allowing combined source/RTL/signals review.
**Limits/preservation:** The example measures bounded functional behavior, not
physical area/power/timing or proof. Known candidates exercise integration, not
an LLM evolutionary search. OpenEvolve/model configuration remains external and
is never automatically installed. Existing execution permissions are unchanged;
use OS isolation for untrusted RTL and evaluator scripts.
**Implementation/checks:** `examples/evolutionary-example/`, offline evaluator regression
and real available Icarus runs; no paid-provider call is part of the default tests.

## 2026-10-18 — Exclude live journals from design directory inputs

**Context:** A task capturing a whole project could otherwise include progress
journal writes, invalidating its inputs/cache whenever an agent reported work.
**Use/behavior:** Recursive directory capture and dependency inventories exclude
`.chipsim-agent` alongside the existing internal directories. RTL/test/config
changes still affect fingerprints. Explicit evidence remains in its own store.
**Limits/preservation:** No existing evidence is deleted or modified. This changes
recursive input/dependency fingerprints where journals were previously captured;
recompute affected locks explicitly. Declared individual source inputs are not
silently rewritten.
**Implementation/checks:** `src/design/store.js`, `src/design/project.js`, and a
regression proving journal updates do not change inventory while RTL edits do.

## 2026-10-14 — Public source cleanup and private reference inputs

**Context:** Publisher manuals, source-rich screenshots and prose citations
prevented a clear public source distribution. A current-tree deletion alone
would leave the same content in reachable Git history and old package payloads.
**Use/behavior:** The public repo/package excludes all 34 vendor PDFs and
extracted manual caches. Reference metadata, publisher URLs, page counts and
fingerprints remain. `CHIPSIM_REFERENCE_ROOT` selects a private directory with
the catalog's relative paths for guide checks, built-in source loading, agent
context and design resources. Context reports presence separately from verified
source identity. Example/profile citations now use short factual technical/API
anchors on the original pages. Four original PIO screenshots replace manual-rich
captures; the capture utility no longer imports publisher documents.
**Limits/preservation:** Exact-source hashes, page checks, model behavior and
independent oracles remain. No auto-download, fabricated manual, provider or
runtime dependency is introduced. Explicit source paths and alternate roots
remain explicit. Private originals and the user's existing checkout are kept.
Reachable public history is rewritten; old clones must not be merged/pushed
back. GitHub cached/unreachable views are a separate platform limitation.
**Implementation/checks:** `src/documents/references.js` and its four clients;
`test/references.test.js` covers absent originals, wrong fingerprints, presence
versus verification, explicit-root precedence and invalid paths. Public tests
mark private-original cases skipped rather than claiming source acceptance.
`test:references` validates all private hashes before temporary ignored links,
runs the full suite/verification and removes only its own links. Public install
tests assert PDF/cache/workspace exclusion, source-free snapshots and truthful
missing-reference behavior; private install acceptance uses external originals.

## 2026-10-14 — License scopes, integration credits and publication findings

**Context:** Preparing an open-source release required distinguishing original
MIT code from copied HDL, GPL simulator patches, external tools and vendor PDFs.
Existing vendor notices did not cover the full integration surface or make the
publication blockers discoverable.
**Use/behavior:** `docs/LICENSING.md`, root acknowledgments and the software/PDF
inventories record primary license evidence, every current integration boundary,
all 34 document fingerprints and notice pages. The existing MIT holder/license
is retained and npm metadata now declares MIT for original ChipSim code. CC0 and
CC BY-ND texts accompany the file-specific exceptions. `npm run test:licenses`
checks inventory coverage, copied-source/PDF hashes, required notices and package
metadata. `-- --release` reports open document/collateral/history findings with a
nonzero exit; `npm run verify` includes only the normal inventory check.
**Limits/preservation:** No PDF bytes, model provenance, repository history,
visibility or publication settings are changed. The full current tree/archive
is not cleared for redistribution: 32 PDFs lack an established general grant,
two Raspberry Pi PDFs need scoped review, and copied excerpts/screenshots and
publishable history need review. External tool/PDK/runtime installations are not
a transitive distribution SBOM. A passing inventory check is not permission.
**Implementation/checks:** `scripts/verify-licenses.mjs`, `docs/licensing/` and
package metadata; install tests require the legal documents/texts in the archive.
Pinned upstream files are checked independently of API license classifications.

## 2026-10-14 — Observer attribution and dated upstream modification notices

**Context:** GPL observer recipes retained original source headers but did not
add prominent dated notices to each upstream file they modified.
**Use/behavior:** Explicit observer builds now prefix edited upstream source/build
files with a 2026-10-14 ChipSim change notice and retain their original notices.
Observer sources/recipes carry SPDX/copyright scope; `extensions/hdl-debug/NOTICE`
credits Stephen Williams, Tristan Gingold and their projects. The build installs
that attribution beside the upstream GPL texts. KLayout helper/test scripts
explicitly state MIT under upstream's independently licensed script exception.
**Limits/preservation:** Changes are comments/notices; observation hooks and
simulator behavior are unchanged. Binary redistribution still requires delivery
of complete corresponding source and build scripts, not just local retention.
No broader GHDL runtime exception is granted to new observer code.
**Implementation/checks:** Both `apply.py` recipes, observer headers and
`build-hdl-debug.sh`; exact hash-verified v12_0/v4.1.0 archives are used to check
recipe application, changed-file marking and retention of original notices.
The observer backend and packaging suites cover the existing capture interface.

## 2026-10-14 — Exclude local example workspaces from source packages

**Context:** The explicit `examples/` npm allowlist included ignored nested
`.chipsim` workspaces after examples were run in place. The archive contained
local job logs, generated RTL, static libraries and firmware binaries, outside
the intended source/license inventory.
**Use/behavior:** `npm pack` now applies `examples/.npmignore` to exclude nested
`.chipsim`, `.chipsim-agent`, `node_modules`, Python bytecode and cache folders.
Runnable example inputs remain packaged; local workspaces stay on disk.
**Limits/preservation:** This does not omit or alter pinned vendor PDFs, clear
their redistribution terms, delete local experiments or change Git history.
Explicitly distributing generated runs/binaries still requires their own review.
**Implementation/checks:** `examples/.npmignore`; `test:install` creates nested
private-artifact sentinels plus an included sibling, checks every package path
for excluded directory segments, then runs the installed CLI outside the repo.
The archive dry run verifies that no generated workspace/binary payload remains.

## 2026-10-14 — Source, hardware and signals are the default HDL simulation

**Context:** A normal HDL simulation opened only timestamp waveforms, hiding
Verilog/VHDL source and elaborated hardware behind a separate debug-run action.
**Use/behavior:** `hdl run`, `--hdl PROJECT --hdl-out NEW_DIRECTORY`, native HDL
run tools and managed `hdl` tasks now capture observer events by default. The
interactive launch and H → Run Verilog / VHDL project open the synchronized
source/RTL/signals view. Headless runs return `artifacts.debug` and its TUI
command. `--debug` remains compatible. `--no-debug`, native `debug: false`,
managed `options.debug: false` and H → Run waveform only preserve stock-backend
waveform simulation. Managed planning/doctor resolve the observer tool identity
and reject unavailable observers rather than claiming stock tools can capture.
**Limits/preservation:** Capture needs explicitly installed pinned observers;
missing tools give setup/opt-out advice, never auto-install or silently fall
back. Standalone failed captures preserve diagnostics and partial recordings;
failed interactive runs preserve the current experiment. Imported VCD remains
waveform-only; it cannot recover source/process events. Replay remains recorded
event inspection, not arbitrary statement or CPU-instruction stepping.
**Implementation/checks:** `src/hdl/run.js`, HDL and launch CLIs, `hdl-panel.js`,
managed adapters and native argument mapping. `test/hdl-defaults.test.js` checks
opt-out/duplicate flags, missing-tool artifacts and real default CLI/combined
launch/managed artifacts; stock-waveform and real debug/PTY suites retain both
modes, linked panes, cancellation and failure preservation. Topic and input
recipes document observer setup and explicit opt-out.

## 2026-10-13 — Optional input recipes and a runnable RTL starter

**Context:** Agents need to know what to feed ChipSim and how to prepare missing
files, without requiring every stage or generated output upfront.
**Use/behavior:** `design guide [TOPIC]` returns structured optional recipes for
RTL, testbenches, waveforms, firmware, registers, formal, physical design and
models. It includes missing-input advice and installed example/document paths.
Discovery is linked from `design commands`, `design init`, `agent help`, native
controller descriptions and prepared-project instructions. A five-file minimal
counter includes independent reset/count/hold/wrap assertions and VCD generation.
**Limits/preservation:** The guide writes nothing, executes no tools and adds no
workflow gates. `.asm` requires a compatible explicit assembler task; the
firmware adapter selects `.c`/`.s`/`.S`. Missing reports/waveforms must come from
actual producers. Existing source checks, tool setup permissions and evidence
semantics remain unchanged. **Implementation/checks:** `src/design/guide.js`,
`docs/DESIGN_INPUTS.md`, `examples/design/minimal`; discovery/argument tests,
real Icarus positive/fault runs and installed-package/agent-controller checks.

## 2026-10-13 — Agent control loop and native physical evidence

### Discover and monitor through the general controller

**Context:** Agents had to parse help text, assemble project state from many
queries, and track log offsets themselves. **Use/behavior:** `design commands`
returns the same command/option definitions used by CLI validation, plus native
integration formats. `design status --project PROJECT --target TARGET` returns
current checks, task/tool state, latest evidence and suggested argument arrays.
`--wait --timeout-ms N` on run/retry/job status supports bounded polling; log
`cursor` remains usable at current EOF. **Limits/preservation:** Status never
executes version probes or tasks. Timeout returns the accepted job and leaves it
running; only explicit cancel stops it. Existing typed tools and the default
wait limit remain available. **Implementation/checks:** `src/design/commands.js`,
`service.js`, `cli.js`, `jobs.js`; controller lifecycle, timeout, invalid argument,
staleness and EOF regressions, native bridge and installed-package coverage.
The TUI reuses its already-computed summary when evaluating checks.

### Physical reports become traceable checks

**Context:** Physical completion produced native files but did not establish
timing/DRC/LVS outcomes. **Use/behavior:** An ORFS task's `options.reports` selects
explicit metrics JSON, DRC LYRDB and LVSDB paths. Timing preserves numeric values,
thresholds, stage/corner/units and SDC hashes. KLayout's native readers count DRC
items and inspect LVS comparison status; checks retain original report evidence.
The peripheral fixture requests finish, DRC and LVS. **Limits/preservation:**
Missing/malformed reports, absent rule categories, empty/skipped/warning LVS
comparisons or changed report bytes cannot pass. Declared timing criteria cover
reported paths, not unconstrained coverage or all corners. Rule-deck coverage and
foundry acceptance remain external requirements. **Implementation/checks:**
`src/design/physical.js`, `scripts/design-klayout.py`, adapter/evidence integration;
negative normalization regressions, native KLayout clean/violating and
matching/mismatching databases, and `npm run test:physical` for the real flow.

### OpenROAD-MCP payload failures and connected database inspection

**Context:** OpenROAD-MCP may report command failure inside JSON while omitting
MCP `isError`. **Use/behavior:** The adapter checks both error channels, rejects
truncated or unrecognized responses, and stops further requests on the first
non-passing result. `mcp-results.json` records normalized outcomes alongside the
unaltered JSONL transcript, and the `mcp` check reports sequence completeness.
The peripheral `physical-inspection` target binds the produced ODB to a finite
session with an explicit shared session ID. **Limits/preservation:** The check
proves successful complete calls only; it does not imply a hardware property.
Failed sessions retain output, diagnostics and evidence. No server or provider
is installed by ChipSim. **Implementation/checks:** `src/design/mcp-result.js`,
`adapters.js`; protocol/payload/truncation regressions and optional live-server
acceptance with `npm run test:physical -- --mcp`. See [DESIGN.md](DESIGN.md).

## 2026-10-13 — General command tool for agents

**Context:** An agent needs one discoverable entry point to control ChipSim across
document work, hardware jobs and evidence inspection. **Use/behavior:**
`chipsim_command({args:["help"]})` lists usage; pass literal CLI arguments for
`agent`, `hdl`, `design`, `job`, `artifact`, `checks` or terminal snapshots.
The current call's cwd resolves paths, and existing CLI results/errors return to
the agent. **Limits/preservation:** 128 arguments, 8192 characters each, 64 KiB
total; existing process/output limits apply. Arguments use direct process
invocation; the interactive TUI keeps `/chipsim`. Typed tools, validation and
sealed evidence stay shared. Accepted design jobs survive interruption of the
caller and require explicit `job cancel`. **Implementation/checks:**
`src/integrations/extension.js`; real controller-to-job/artifact/check/snapshot
coverage, literal-path/cwd/cancellation regressions in `test/agent-extension.test.js`,
and installed-package/native-loader checks. See [AGENT_EXTENSIONS.md](AGENT_EXTENSIONS.md).

## 2026-10-13 — Versioned design artifacts and durable jobs

### Captured inputs and connected evidence

**Context:** Native traces and reports did not identify their shared build inputs
or dependent checks. **Use/behavior:** `chipsim design init/plan/run --project`
creates version-1 projects and captures dirty source/configuration bytes before
execution. SHA-256 records link snapshots, plans, attempts, native artifacts and
checks; payload integrity is checked before reuse, inspection and export.
**Limits/preservation:** External dependencies remain installed separately and
must be declared/locked. The worker is not an OS sandbox. Existing standalone
formats remain readable and gain output inventories without fabricated historical
provenance. **Implementation/checks:** `src/design/store.js`, `project.js`,
`evidence.js`; snapshot-during-edit, binding, freshness, corruption and bundle tests
in `test/design.test.js`. Details and limits are in [DESIGN.md](DESIGN.md).

### Durable execution, retry and explicit cancellation

**Context:** A long hardware job should survive its initiating terminal or agent.
**Use/behavior:** `design run` returns an accepted job; `job status/logs/cancel/retry`
reconnects, reads bounded output, cancels owned processes, or retries the original
snapshot. One task executes at a time per project. Failures preserve staging and
available artifacts. **Limits/preservation:** A retry cannot silently use changed
inputs or tools. Closing a waiter or the project TUI does not cancel accepted
jobs. POSIX process ownership and Linux start-time/token recovery are supported.
**Implementation/checks:** `src/design/jobs.js`, `process.js`, detached worker;
real CLI exit, cancellation, retry and killed-worker recovery tests.

### Project, pipeline, artifact and check inspection

**Context:** Users need to follow results to their producer, inputs, consumers and
checks without leaving ChipSim. **Use/behavior:** `chipsim --design PROJECT`
adds four terminal views and linked inspection, plus existing HDL/model viewers
and external KLayout handoff. Background refresh preserves the active experiment.
Inspection state lives separately from evidence. **Limits/preservation:** FST and
physical binaries are retained without claiming internal viewers; VCD cannot
reconstruct process events. **Implementation/checks:** `src/tui/design-panel.js`;
80×24/120×40 render tests and `scripts/test-design-pty.py` navigation, metadata,
resize, saved selection and terminal-restoration checks.

### External adapters and release policies

**Context:** Build success alone does not establish verification. **Use/behavior:**
FuseSoC, PeakRDL, Verilator/cocotb, SBY/EQY, ORFS, firmware, Renode and finite
OpenROAD-MCP sessions publish native evidence through one adapter interface.
PeakRDL additionally exports normalized register metadata. Checks retain scope,
assumptions and supporting artifacts. `chipsim checks` evaluates current policy
and input freshness; missing/inconclusive/invalid evidence blocks readiness.
**Limits/preservation:** Required physical checks need actual platform reports;
no sign-off follows from GDS generation. Renode requires an explicit platform and
project-specific compiled bridge for HDL co-simulation. **Implementation/checks:**
`src/design/adapters.js`, `xunit.js`; independently checked peripheral and PicoRV32
firmware fixtures, empty-suite/timeout/missing-output regressions and the separate
real-tool `npm run test:eda` suite, which retains failures and reports missing tools.

### Shared agent interfaces and portable evidence

**Context:** Agents and the TUI need the same lineage and execution semantics.
**Use/behavior:** Native Pi/prime-agent tools expose design/job/artifact/check
commands, boolean HDL debug flags and event/project snapshots. IDs stay literal;
paths use each call's cwd. `artifact export/import` transfers verified transitive
evidence without executing tools. Historical directories require explicit import
and remain ineligible for automatic reuse. **Implementation/checks:** shared CLI
services, native extension mapping tests, offline bundle/corruption tests and the
existing installed-package checks. No provider registration or runtime npm
dependency is added.

## 2026-10-13 — Synchronized HDL event debugger

### Explicit observer builds for both HDL languages

**Context:** VCD samples cannot reveal process activations, source locations or
same-time scheduling. **Use/behavior:** Explicitly build the optional observers
with `scripts/build-hdl-debug.sh NEW_PREFIX NEW_BUILD_DIRECTORY`, then run
`chipsim hdl doctor --debug` and `chipsim hdl run PROJECT --debug --out NEW_DIRECTORY`.
Icarus v12_0 and GHDL v4.1.0 mcode emit dedicated structured metadata/events,
independent of HDL stdout. The recipe verifies pinned archive hashes, retains
patched source/build logs/licenses, and fingerprints executables/compiler targets.
**Limits/preservation:** Ordinary simulator runs remain available; normal runs
clear observer variables. No npm runtime dependency, automatic build/download,
source rewriting, native-firmware backend or live simulator control is added.
**Implementation/checks:** `extensions/hdl-debug/`, `scripts/build-hdl-debug.sh`,
`src/hdl/debug/tools.js`, `src/hdl/run.js`; fresh-source builds of both recipes
and real instrumented-versus-stock waveform/oracle checks. Setup and licensing
are documented in [HDL_DEBUG.md](HDL_DEBUG.md) and the observer README/notices.

### Ordered after-event recordings and honest RTL relationships

**Context:** Collapsing all updates at one timestamp hid no-change process
activations and deferred updates. **Use/behavior:** `debug.json` preserves
`(runId,eventIndex)`, exact time, backend phase/delta, original source snapshots
and hashes, elaborated hierarchy/ports/processes/operators, static connections,
assertions and sparse digital changes. Sparse checkpoints reconstruct immutable
snapshots forward or backward; execution highlights clear at non-process events.
Generated instances retain identity. Narrow Icarus VPI constants are extended to
their compiler-declared width/signedness. Signed decimal display uses two’s
complement without changing stored bits or unknown logic. Memory words retain an aggregate node
for indexed connections; GHDL flattened composites retain scalar declaration order.
**Limits/preservation:** Graph edges are elaborated RTL, not synthesized hardware
or observed transfers. Static writers never establish a particular event's writer.
Source positions identify process activation, not every executed statement;
Icarus queue regions do not acquire invented delta indices. Runtime-local and
unsupported non-digital data is explicitly outside capture scope.
**Implementation/checks:** `collector.js`, `recording.js`, both native observers;
real generated hierarchy, arrays, functions/tasks, waits/delays, NBA updates,
no-change activations, aliases, wide/signed values and nine-state logic checks.

### Three synchronized terminal panes and linked inspection

**Context:** Chip developers need code, architecture and signals to describe the
same simulation step. **Use/behavior:** Open with `--hdl-debug FILE` or H's Open
debug entry. I shows the combined view; 9/2/1 show source/hardware/signals full
screen for debug recordings. All panes resolve one after-event snapshot. At
110×32 or larger, source/hardware sit above waveforms; compact layouts stack.
F2 focuses, F3 expands/restores, j/k browses, Enter opens complete values/source/
connections and pin/scope choices. G follows the cursor again. `▶` means observed
execution, `*` means a changed value, and BROWSE labels independent source browsing.
**Limits/preservation:** Tab still cycles views and the original numeric views
remain available for behavior models. No declaration is called a flip-flop merely
because it is a variable. Imported text is sanitized before terminal rendering.
**Implementation/checks:** `src/tui/debug-{state,render,panel}.js`, shared state,
render/app/views modules; every fixture event rendered backward in all three
panes/full-screen views, plus real 80×24/120×40 PTY resize/focus/expansion checks.

### Replay stepping and stop conditions

**Context:** Chip developers need to find a process, changed signal or failed
assertion without losing the shared cursor. **Use/behavior:** h/l/arrows or J/N
step saved events; Space replays. K configures process activation, signal change,
exact value, binary edge and assertion/report stops. C seeks the next match;
Space pauses on a match. `--at-event INDEX` makes snapshots reproducible.
**Limits/preservation:** Up to 32 stops; conditions inspect an existing recording
and do not run source or steer a live simulator. Unknown-to-one is not a binary
rising edge. Signal bases, zoom and existing edge/change navigation remain usable.
**Implementation/checks:** recording replay predicates and debug panel/state;
independent event/value/edge assertions and real terminal stop/step/details checks.

### Partial artifacts and atomic failure handling

**Context:** A fault, timeout or capture limit must not erase evidence or replace
a working experiment. **Use/behavior:** Debug runs keep raw observer streams,
source copies, diagnostics and a validated partial `debug.json`. If no valid event
stream exists, an inspectable zero-event source/diagnostic recording is retained.
PARTIAL is visible at the start of the common header; Enter explains completeness.
H installs only successful captures; failed artifacts can be opened explicitly.
**Limits/preservation:** 100,000 events, 512 observed signals, 4096 bits/signal,
64 MiB event data, bounded source/design/portable data. A signal limit retains
observations of the accepted signals. Unsupported types/widths mark the run partial.
Malformed mappings, versions, source hashes, hierarchy, timestamps or values reject
imports before mutation. Names and extension metadata are bounded. Quitting during
capture cancels the owned process and restores terminal mode after saving evidence.
**Implementation/checks:** observer bounds, collector validator, runner/state;
real event/byte/width/signal limits and unsupported types, malformed/truncated streams, compile failure,
assertions, timeout/cancellation and PTY active-run/terminal-cleanup checks.

### Portable sessions and explicit export semantics

**Context:** Reopening a review must reproduce its exact cursor and linked
selection; VCD cannot retain event-debug semantics. **Use/behavior:** S saves
`chipsim-hdl-debug-session` with embedded source/recording, cursor, browsed source,
follow mode, scope, pins/selected signal, focused/maximized pane, stops, format,
zoom and offset. JSON export retains the full recording; CSV contains ordered
event rows. VCD export/menu explicitly label final-value-per-timestamp projection
and loss of intermediate updates, processes, phases/deltas and source/RTL metadata.
**Limits/preservation:** Imports/restores need no simulator or original source
paths and never execute HDL. A partial timestamp may not have settled. Existing
waveform export/comparison limits still apply to a VCD projection.
**Implementation/checks:** recording session validator, model/export adapters and
TUI persistence; atomic corrupt-session tests, exact session round-trip, event
CSV/VCD checks and installed CLI import at both terminal sizes without simulators.

### Counter/handshake examples and discoverable agent workflow

**Context:** The debugger needs small inspectable normal/fault examples in both
languages. **Use/behavior:** `counter-verilog.project.json` and
`counter-vhdl.project.json` run hierarchical reset/valid/ready transfer counters;
the `-fault` variants increment by two and fail their assertion at 26 ns.
`npm run test:hdl-debug` requires both stock and instrumented tools and includes
real PTY review. README, HDL, TUI, visualization and agent guides link the new
workflow; prepared projects now copy HDL and HDL_DEBUG guides.
**Limits/preservation:** Examples are original CC0 test designs, not vendor models
or firmware execution. Matching observations prove the tested experiment only.
No provider or external agent settings are changed.
**Implementation/checks:** `examples/hdl/counter.*`, four project manifests,
`test/hdl-debug*.test.js`, `scripts/test-hdl-debug*.{mjs,py}`, package/install checks
and `src/agent/project.js`; independent transfer/arithmetic expectations and stock
waveform comparisons, plus ordinary HDL/TUI/install/verification regression gates.

## 2026-10-12 — Native Pi and prime-agent extension

### Named tools over the existing local protocol

**Context:** Coding agents previously needed to construct shell commands for
each operation. The user requested direct control from Pi and prime-agent
across projects. **Use/behavior:** Install this checkout with `pi install PATH`
and `prime-agent package install PATH`; the shared `pi.extensions` manifest
registers 17 tools for context, PDF preparation/evidence, checks, simulation,
program execution, activity, HDL and terminal snapshots. Native integration
avoids another server/transport while preserving the versioned CLI boundary.
**Limits/preservation:** File tools still author models/programs. No embedded
provider, native-firmware backend, automatic model interpretation or dependency
installer is added. Existing source hashes, quote/schema/acceptance gates,
new-directory protection, run exports and activity remain authoritative.
Each call uses its current cwd, argument arrays, bounded output/time and owned
process cancellation; failures retain structured CLI diagnostics/artifact paths.
**Implementation/checks:** `extensions/chipsim.ts`, `src/integrations/` and
the package manifest; regression checks cover CLI mapping drift, concurrent cwd,
literal text, real PDFs, source corruption, protected destinations, successful
PIO execution, HDL mismatch, cancellation, limits and outside-checkout install.
Prepared projects copy the new guide and help exposes its current path.
See [Agent extensions](AGENT_EXTENSIONS.md).

### Agent terminal handoff

**Context:** Agents need to show the actual simulation interface after producing
artifacts. **Use/behavior:** `/chipsim [PROJECT]` opens default/watch mode;
`--session FILE`, `--model ID|FILE` and `--vcd FILE` select a saved experiment
or waveform. In Pi/in-process hosts, `q` returns to the same agent.
Prime-agent 0.9.8's default daemon lacks client-terminal/custom-UI access:
the command instead provides a safely quoted separate-terminal launch command;
all simulation tools work in the daemon. **Limits/preservation:** This is a
user slash command in a real interactive terminal. Print/RPC callers use the
snapshot tool. The command waits for idle, releases/restores the host TUI even
on child failure, and does not create a browser frontend or shared model state.
**Implementation/checks:** Shared slash handler with Pi mode/Prime hasUI
compatibility; unit failure restoration/daemon fallback and real ChipSim PTY
handoff through a host lifecycle harness at 80×24/120×40.
Native loader checks run without model requests. Installation is an explicit
host package operation; extension loading/tool calls never edit host settings.

## 2026-10-12 — TUI-only workbench

### One interactive interface

**Context:** A separate browser workbench and HTML walkthrough created confusion
about where to use new simulation features. ChipSim now focuses on terminal use.
**Behavior:** `npm start`, `npm run dev` and `npm run tui` open the same TUI.
The browser frontend, local web server, HTML shell and portable/generated
bundles are removed. Use Space for playback, `g` for state graphs, `v` for bit
flow, and `Y`/`D` for experiment comparison. There is no separate demo playback
button. **Agent use and limits:** Demonstrate actual recorded experiments in the
terminal. The engine, `.chip` debugger, model/agent/HDL headless commands,
JSON/CSV/VCD exports, existing `.chipsim/` workspaces and saved sessions remain
available. Headless commands support reproducible TUI experiments; they do not
provide another interactive frontend. **Implementation/checks:** Removed
`src/ui/`, the web scripts, HTML entry points and browser download helper. Unit and real PTY checks retain
the terminal graph, bit-flow, comparison and source-program workflows at 80×24
and 120×40. See [TUI](TUI.md) and [visual inspection](VISUALIZATION.md).

### Local PDF extraction and persistence

**Context:** PDF.js and IndexedDB existed for the removed browser interface.
**Behavior:** The Poppler extractor and terminal workspace own PDF import,
source verification, table geometry and persistence. Browser-only extraction
and storage modules and the bundled PDF.js license are removed with that
dependency. **Agent use and limits:** Use `d` in the TUI or the headless prepare
and extraction commands; original PDF fingerprints, citations and acceptance
cases still gate model creation. Existing terminal caches and model/session
formats are unchanged; terminal sessions do not embed PDFs. **Implementation/checks:**
`extract-node.js`, `layout.js` and `workspace.js` retain original-PDF, table,
cache-refresh, source-verification, session and terminal import coverage. Only
browser rendering assertions and browser-only tests were removed.

### Contributor, package and agent instructions

**Context:** Web build commands, dependencies and copied guides implied that
contributors should maintain a second frontend. **Behavior:** Removed `build`,
`web`, `dev:web`, `test:ui` and `verify:web`, plus Playwright, esbuild and PDF.js
dependencies/configuration. `npm run verify` checks engine, source and terminal
behavior directly. Prettier remains the only npm development dependency;
there are no npm runtime dependencies. **Agent use and limits:** Current topic
guides and newly prepared projects specify terminal demonstrations and the
TUI-only boundary. Existing prepared projects retain their documentation
snapshot; consult current installed guides for newer behavior.
**Implementation/checks:** `test/tui-only.test.js` rejects web entry points,
toolchains and browser runtime APIs in shipped source. `test-install.mjs`
checks the packed distribution for removed web assets and verifies offline
installation, headless commands, copied documentation and terminal snapshots.
See [Development](DEVELOPMENT.md) and [agent workflow](AGENT_WORKFLOW.md).

Earlier entries describe the interfaces available when those changes were
introduced. Their browser usage and browser-test references are historical;
the current topic guides describe the supported TUI-only workflow.

## 2026-10-09 — Trace-backed visualization and experiment comparison

### Exact transition and assignment observations

**Context:** End-of-tick values cannot explain transient sequential reads or
distinguish explicit self-transitions from retention. **Behavior:** Declarative
simulation records transition indices and completed assignments with stage,
width, before/after and evaluated read values, including same-value writes and
lazy selected branches. JSON exports retain these additive observations.
**Limits:** Only 64 assignments per tick are recorded, while the full count and
execution are preserved. Faults retain the successful prefix, not a fabricated
completed failing write. **Implementation/checks:** `src/model/engine.js` and
`test/visualization.test.js` cover priority, sequential intermediates, lazy
evaluation, self-entry, bounded recording and faults. See [Model format](MODEL_FORMAT.md).

### Directed state graph

**Context:** The event log lacked a node-and-arrow view of possible branches.
**Use/behavior:** `g` or browser States shows the current state, declared paths,
unvisited branches, retention loops and observed transitions. Focus a state and
inspect priority, conditions, transition actions and evidence; select an
observed tick to seek. Browser terminal states have double borders.
**Limits/preservation:** Built-ins describe teaching phases, document models
describe declared rules, and old ambiguous observations do not identify an
edge. HDL signals declare no FSM. Browsing preserves execution and settings.
**Implementation/checks:** `state-graph.js`, terminal/browser visual renderers,
unit, browser and real PTY cases verify branches, readable scrolling through all
64 states, self/hold distinction, current
cursor and safe imported labels. See [Visualization](VISUALIZATION.md).

### Captured bits and actual assignment flow

**Context:** Waveforms alone made it hard to connect serial bits to receiver
state or model reads to writes. **Use/behavior:** `v` or browser Bit flow shows
LSB-first sender/receiver cells, samples, decoded word and DATA/CLK/ACK for all
six examples, or executed ordered assignments for document models. Browser bit
animation follows actual captures of zero, one and repeated values and honors
reduced motion. **Limits:** The receiver is a teaching fixture, timing is
cosmetic, and assignment arrows are evaluated reads rather than physical wiring.
Old traces fall back to observed changes. Tick zero invents no capture; PIO
load stalls invent no launch. **Implementation/checks:** `flow.js`, both visual
renderers and unit/browser/PTY tests cover every example, zero/one, declared
widths, unavailable/Z and ordered reads. See [Visualization](VISUALIZATION.md).

### Frozen reference across experiment edits

**Context:** Existing draft review required identical settings and could not
compare two deliberate stimulus/parameter experiments. **Use/behavior:** `Y`
captures a reference and `D` opens comparison; browser Comparison provides
capture/clear controls. Copies of model data, trace and settings survive live
edits, model changes and session loads. The report separates configuration and
width changes from exact observable differences. **Limits:** References are
in memory; ordinary session saves do not include them. Exact field names imply
no mapping; a match covers one experiment. Draft-review and HDL constraints
remain intact. **Implementation/checks:** `experiments.js`, TUI state and browser
controller; regression tests mutate trace, declaration and parameter data after
capture and exercise success versus timeout. See [Visualization](VISUALIZATION.md).

### Reference loading preserves the working experiment

**Context:** Reviewing a saved run should not replace the active model or
debugger. **Use/behavior:** Enter in terminal Comparison or browser Load reference
accepts a saved session or normalized JSON trace up to 32 MiB. Validation and
comparison preflight precede committing the reference. Sessions replay in
isolation; imported traces are labeled recorded and execute no model definition.
**Limits/preservation:** Rejection retains both reference and active state.
Only the terminal replays program sessions with guide checks; browser users
load the program's exported `trace.json`. Bounds/width checks do not authenticate
recorded observations. **Implementation/checks:** `recordedExperiment`,
`TuiState.loadComparisonFile` and browser handlers, with invalid-session,
malformed-trace and state-preservation regressions. See [Visualization](VISUALIZATION.md).

### Common comparison timeline and unavailable coverage

**Context:** Clamping a shorter experiment to its last sample creates misleading
later comparisons. **Use/behavior:** Comparison extends its cursor to the longer
trace, renders both on one tick axis and marks missing observations unavailable.
`[`/`]` and browser buttons seek differences. Terminal comparison playback can
pass a current terminal outcome to inspect the other trace. Leaving comparison
clamps the cursor to live coverage; saved current cursors stay inside it.
**Limits:** Normalized ticks remain semantic, with no HDL-time conversion.
**Implementation/checks:** Both controllers, comparison renderers and logic-wave
unavailable rendering; unit/browser/PTY checks cover early ends and navigation.
See [TUI](TUI.md) and [Visualization](VISUALIZATION.md).

### Portable comparison report

**Context:** Agents need the settings behind a claimed divergence. **Use/behavior:**
Terminal Comparison → Export and browser Export comparison write a version-1
`chipsim-experiment-comparison` report with sessions, origin labels, all observed
differences and configuration changes. **Limits/preservation:** `null` is
unavailable, distinct from zero/Z; exporting changes no experiment. It is not a
loadable session or acceptance case. Keep recorded reference artifacts alongside
reports. **Implementation/checks:** `comparisonJSON`, visual panel/browser
handlers and export assertions in unit, browser and real PTY tests.

### CLI view alignment and discoverable agent guidance

**Context:** Direct CLI view assignment bypassed Log/graph focus alignment and
agents lacked guidance for new displays. **Use/behavior:** `--view states|flow|compare`
joins existing views, and `setView` aligns selection to `--at`. Numeric views stay
unchanged; letter views appear in Tab, help and their footer. `prepare` copies
`VISUALIZATION.md`, linked from README, workflow and project instructions.
**Limits:** Prepared docs describe the preparing version; existing projects are
not silently updated. **Implementation/checks:** CLI/view catalog, agent project
copy list and packaging/prepared-project assertions; real PTY starts at wait/32
at both recommended sizes. See [Development](DEVELOPMENT.md).

## 2026-10-09 — Program signals and model references

### Initial signal values before execution

**Context:** Loading a `.chip` program creates one initial snapshot at tick zero.
The waveform cursor could obscure that single sample, making the signal pane
look empty even though the model had initial values.

**Behavior:** Program (`9`) and Waveforms (`1`) now display the actual initial
signal values while an attached program has only that snapshot. The pane says
`no waveform history yet` and points to `N` (step) and `C` (continue) in Program.
For the supplied PIO transfer, the initial values are DATA `0x1`, CLK `0x0`, and
ACK `0x0`. Once execution advances time, the usual waveform display returns.
Resetting the program restores the initial display.

**Agent use and limits:** A visible initial value is an observation at tick zero,
not proof that a source statement executed. An assertion can execute without
advancing time. Loading/resetting source still executes no statements. A program
that halts or faults before time advances shows `program halted` or `program
stopped` instead of suggesting that history is still being generated. These are
behavioral model ticks, not CPU instructions or physical clock timing.

**Implementation and checks:** `waveform()` in `src/tui/render.js` handles the
single-snapshot display. `test/program-workspace.test.js` covers both views at
80×24 and 120×40, stepping an assertion versus a wait, reset, halt and fault.
`scripts/test-program-pty.py` exercises the keyboard workflow in a real terminal.
See [Programming](PROGRAMMING.md) and [TUI](TUI.md).

### References follow the active model

**Context:** A workspace containing only an ESP32 manual could show that manual
after opening an RP2040 PIO program. Startup selected the latest cached PDF, and
model changes could retain an unrelated reference when no match existed.

**Behavior:** Startup, model selection, program loading and successful session
restore now select a cached document only when its SHA-256 matches a declared
source of the active model. When no source matches, Sources (`4`) shows that the
model's reference is not loaded and lists its declared sources. Cached documents
remain available. Selection uses the first matching source in model declaration
order. The opening page is its first applicable evidence page, otherwise its
declared PDF start page, otherwise page 1; missing cached pages fall back to 1.
Changing the selected document clears the previous document's search and scroll.

**Agent use and limits:** Use the model's declared source fingerprint to decide
whether a document supports it. A filename, chip name or cached-document order
does not establish that relationship. A rejected session does not change the
current reference or experiment. This change concerns TUI reference selection;
it does not establish additional modeled hardware behavior.

**Implementation and checks:** `TuiState.selectModelDocument()` centralizes the
selection rule. `test/program-workspace.test.js` covers startup, model changes,
program loading, valid/invalid session restore and stale search cleanup.
`test/document-cache.test.js` selects its authored model before inspecting that
model's cache. See [TUI source workflow](TUI.md).

### Load a bundled reference without restarting the experiment

**Context:** The Sources import action previously used the general PDF import
workflow. That workflow can select or install models, which is inappropriate
when the user only wants a running program's reference. An unrelated cached PDF
also prevented the missing bundled reference from being offered.

**Behavior:** For a built-in model with no active document, press `4`, then Enter
to extract and cache its first bundled reference under `docs/references/`. This
works even when other PDFs are cached. The import checks the expected SHA-256
and revalidates linked authored-model citations before saving. A fingerprint or
citation failure leaves the existing source and experiment intact.

**Agent use and limits:** This action attaches evidence; it preserves the model,
parameters, inputs, trace, history, program/debugger position, breakpoints,
timeline cursor, selected signal and zoom. It neither executes the program nor
installs newly discovered models. For an authored model or another manual, use
the documented `d` import workflow. The import is local and requires Poppler.

**Implementation and checks:** `TuiState.loadModelSource()` implements the
reference-only operation; `TerminalApp.sourcesMenu()` invokes it. The workspace
regressions check preservation of an in-progress program and rejection of a
changed fingerprint. The real PTY test opens PIO in an ESP32-only workspace,
imports the RP2040 reference, and checks that the program remains unexecuted.
See [TUI](TUI.md) for general PDF import and source inspection.

### Explicit browsing identifies unrelated PDFs

**Context:** Browsing cached manuals is useful, but an unrelated PDF must not
appear to be evidence for the active model.

**Behavior:** A matching PDF is labeled `Reference for <model>`. An explicitly
chosen unrelated PDF is labeled `Browsing another PDF · model: <model>`. With a
document open, Enter in Sources opens the cached-PDF chooser. Loading a program,
selecting a model or restoring a session applies the matching-reference rule
again.

**Agent use and limits:** Reading another manual does not change the model or
establish provenance. Inspect Model (`5`) for the declared scope and evidence.
`sources()` in `src/tui/render.js` renders these labels;
`test/program-workspace.test.js` checks deliberate browsing and program reload.

### Change context travels with agent projects

**Context:** A feature description alone can leave an agent guessing why a
behavior changed or which assumptions must survive later edits.

**Behavior:** Repository `AGENTS.md` now requires a documented entry for each
added feature or behavior change. Entries explain context, trigger/usage,
observable behavior, limits, implementation pointers and regression coverage.
The README and agent workflow link this log. Newly prepared projects receive
`docs/CHANGELOG.md` and its terminal/development guides, and their `AGENTS.md`
points agents to the log.

**Agent use and limits:** Prepared documentation is a snapshot from the version
that created the project. Existing projects are not rewritten automatically.
Consult the installed checkout's documentation for newer changes, and refresh
actual model capabilities with `chipsim agent context . --model MODEL_ID`.
That command refreshes capability discovery, not copied documentation.
See [Development](DEVELOPMENT.md) for the contribution documentation contract.
`src/agent/project.js` copies the log; prepare and install checks verify it is
available in prepared projects and the installed package.

## 1.0 development — Project routing and reviewed acceptance

- Use `chipsim mcp --workspace FILE` to route explicit project handles from
  one connection. Each handle selects a directory under the host's approved
  roots. Project resources carry their handle and reject conflicting
  selections. The SDK test runs jobs with the same request ID in two projects
  and verifies their files, resources and persisted state stay separate.
- `plan` checks optional reviewed input hashes against captured task inputs.
  `job_start` can bind the reviewed plan ID and rejects drift before
  accepting a new request. Accepted requests remain recoverable by request
  ID. The review test covers omitted files, drift and replay.
- `project_acceptance` checks the configured acceptance target, its reviewed
  plan and all declared requirements. The programmable example exercises
  both ADD and XOR on shared hardware and tests. The negative control
  keeps ADD working while breaking XOR.
- `workflow_progress` reads saved job states without rehashing
  dependencies. Within target planning, instrumented HDL tool discovery
  and verification share a single pass over the observer binaries.
- `npm run typecheck` checks the workspace registry in CI using TypeScript
  and JSDoc. The compiler is a development dependency.

## 1.0 development — Repositories, tool bridge and workflow execution

- `repository_catalog`, `repository_scan`, `workspace_scan` and
  `github_search` expose public tool references, installed executable paths
  and local or remote repository choices. Import uses an exact GitHub commit
  into an empty directory and returns provenance. `project_init` creates
  generic manifests without overwriting an existing project.
- The `mcp-stdio` adapter captures a finite sequence of local text MCP
  calls. Its status describes tool calls. Verifying chip behavior still
  requires declared engineering evidence. The adapter test runs a generic
  text server and preserves the specialized OpenROAD behavior and failure logs.
- `standards_status` reports advisory and enforced evidence gaps. A change
  to a selected standards file changes the acceptance and release graph.
  Enforced gaps block acceptance and packaging.
- `workflow_start`, `workflow_run_status`, `workflow_resume` and
  `workflow_cancel` persist configured target, setup, acceptance, package
  and manual stages. Tests cover decision records, a reviewed job, reconnect
  without duplicate work and resuming after a handoff record.
- The shipped MCP lock resolves `cross-spawn` 7.1.2. Verify the lock with
  `npm audit --prefix extensions/mcp --omit=dev`.
