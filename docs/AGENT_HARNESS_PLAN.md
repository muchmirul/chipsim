# ChipSim agent harness implementation plan

**Branch** `main` · **Baseline** `0992b8b` · **29 December 2026** · **Status** local digital checks passed, physical and model gates open

Build a digital chip workbench that an agent can use from a design brief
through a verified local release. The agent should be able to change clients
midway, recover a job, explain a failure, revise the design and show exactly
which checks support delivery. A user asking for one simulation should still
be able to stop there.

**Digital harness commit `53115b1`** on `main`. All six scripted clients completed
the FIFO repair and recovery checks. The next gates are a qualified physical
run, an independent rebuild and approved model trials.

[Branch setup](DEVELOPMENT.md#work-on-both-branches) ·
[Local evidence](#local-results)

[Planner fix](#1-make-planner-actions-callable) ·
[Benchmark](#2-establish-a-repeatable-cross-client-benchmark) ·
[End-to-end delivery](#9-deliver-and-resume-an-end-to-end-project) ·
[Shipping order and checks](#shipping-order-and-checks)

## Local results

Run the workbench from `chipsim-main`. RISC-V is one optional integration
case. The restricted exercises live in `chipsim-rl-env`. The checks ran
before the implementation commit on a working tree based on `0992b8b`.
The [scripted record](agent-harness-results.json) identifies those sources
by `candidate.tree`. Its `revision` field records the base commit. These are public fixtures on
one host. No model, private grading set or training process participated.

| Client | Baseline validation | Current digital suite |
| --- | --- | --- |
| CLI, single and workspace | Missing executable arguments | Both passed |
| MCP SDK, single | Passed | Passed |
| MCP SDK, workspace | Missing project handle | Passed |
| Prime Agent 0.9.5 and Pi 1.11.0 native loaders | Suggested tool absent | Both passed |

The baseline and final validation probes used identical FIFO sources.
The wider digital suite adds fixed directed and netlist targets to both
project copies before the first client connects. The first divergence
on the baseline was call 2 on five paths. Each current path reached
validation on call 2 without rewriting the call. The runner checked
workspace isolation, nested candidates, stale inputs, a changed target,
a weakened schedule, stable request recovery, cancellation, timeout and
interrupted replay. No unexpected cross-project writes or duplicate
accepted jobs were observed. A separate [Prime 0.10.0 MCP check](prime-agent-mcp-acceptance-61.json)
exercised 61 tools' schemas and selected actual invocations through the
installed runtime with isolated configuration. The original
[40-tool record](prime-agent-mcp-acceptance.json) remains historical.

| Evidence | Observation | Boundary |
| --- | --- | --- |
| Discovery | Single-project repair index 501 bytes for 26 names, full CLI registry 91,245 bytes. Workspace 522 bytes for 27 names, full registry 97,509 bytes. | The index omits schemas. Static registration is unchanged. Token counts and model selection errors remain unmeasured. |
| FIFO | At cycle 13 the full queue expected ready/valid 1/1 and observed 0/1. A hash-checked alternative passed the directed case, matrix, synthesized simulation and EQY. | A fresh replay reduced 13 steps to six including reset. The occupancy defect produced a separate LEVEL failure. |
| Verification | The encoder missed the last index on parity seed 0. Seed 1 detected the mutation at widths 4 and 8. Both correct alternatives passed their exercised cases. The four-cell DVSim campaign and SBY proof passed. | The local copy matched the pinned OpenTitan encoder digest. No whole-chip coverage claim. |
| Integration | PicoRV32 and Ibex passed MMIO, APB and AXI-Lite tests with waits. Disconnected IRQ, address overlap and wrong firmware controls were rejected. | Static preflight covers generated wrappers. Spike checks polling retirement. IRQ service is observed on RTL. |
| Timing | OpenSTA 3.1.0 on the fixture library measured setup slack of 7.8 ns with two buffers and 7.9 ns with one. Hold passed. A unit mismatch and changed SDC were rejected. | A single mapped-netlist challenge. Area, power, placement, routing and IHP signoff remain open. |
| Handoff | The APB timer failed with a disabled countdown. Correct programming passed IRQ and reference jobs. MCP and CLI transferred a digest-verified evidence ZIP across reconnect. A firmware edit reopened verification. The budget stopped a third launch. | A local run archive. No physical submission, independent rebuild or external delivery. |
| Counter | The managed MCP baseline rejected the broken counter. Proof tests separately exercised sampled rejection, proof-only rejection, success and replay. | Scripted controls only. |
| Comparison | Synthetic paired-report tests covered missing attempts, outages, duplicate rows, unsupported claims and protocol changes. | The model pilot, transfer set and live improvement estimate remain open. |

### Repeat the checks

Use a checkout with the optional MCP SDK, native packages and EDA tools
available. Choose a new private output directory for each report.

```sh
node scripts/test-harness.mjs --cli --probe
node scripts/test-harness.mjs --digital --pi PI_PACKAGE --prime PRIME_PACKAGE --out NEW_DIRECTORY
node scripts/test-witness.mjs PATH/prim_onehot_enc.sv
node scripts/test-timing-pair.mjs
node scripts/test-handoff.mjs
node --test test/harness.test.js
```

The harness creates temporary projects. Its interruption control kills
only the worker for its own disposable fixture. Keep per-client records
private. They contain local paths, IDs and excerpts. With `--out`, each
client directory retains evidence bundles for the failed case, directed
repair, full matrix and, with `--digital`, equivalence. The summary omits
private details. Omitted native loaders are listed as skipped. Use
`--only mcp` for one path or omit `--digital` to skip synthesis and EQY.
The timing case requires `sta` on PATH. For the timer install the
[processor tools](RISCV.md). For the campaign use the
[pinned dependencies](VERIFICATION.md).

### External experiment protocol

Use the public counter, FIFO and [timer](../test/fixtures/harness/timer.json)
for development. An external operator freezes the checkpoint, cases and
private checks. Run `node scripts/harness-report.mjs protocol.json` before
sampling. Record its digest independently. Then use
`node scripts/harness-report.mjs protocol.json attempts.json DIGEST`.

- The version 1 protocol declares `primary: "verified-rate"`, a fractional
  `margin`, three distinct integer `seeds`, distinct SHA-256 arm identifiers
  `baseline` and `candidate`, and an `assignments` array.
- Each assignment names a unique `id`, `family`, `client`, and `phase`
  (`pilot` or `transfer`). Pin SHA-256 values for `weights`, `prompt`,
  `files`, `tools`, `simulator` and `checks`. Set integer `limits` for
  `elapsedMs`, `operations` and `tokens`. Reserve unseen briefs and a
  separate client for transfer.
- Each externally graded row supplies `protocol`, `revision`, `id`, `seed`,
  `arm`, `status` (`solved`, `failed`, `outage`), a verified `receipt`
  digest for solves, numeric `elapsedMs`, `operations`, `tokens`,
  `toolCost`, `interventions`, `retries`, and booleans `claimed`,
  `wrongProject`, `duplicateLaunch`, `replayMatched`. The reporter checks
  consistency and limits. The operator must authenticate the receipts.
- Compare identical assignment and seed pairs. Report per-arm valid
  counts separately. Compute any/all on complete triples and resample
  assignments with their seeds together for a 95% bootstrap interval.
  Fewer than two clusters yields no interval. Keep the baseline for
  inconclusive results or safety violations. Review every client and
  family before any promotion. No script changes a default.

For rollback, keep the last qualified checkout and client inventory
together. Reconnect to it using a clean project copy. Preserve existing
jobs and export their evidence with the producing installation first.

### Verification record

The local `npm run verify` run passed 292 tests with 182 skipped and
zero failures. Separate opt-in runs passed all 15 MCP checks with
the processor and counter flags, all three benchmark controls, and the
four verification campaign tests. The HDL suite, digital EDA suite,
type check, offline package install, installed MCP and both native
loader tests passed. All 24 saved FIFO evidence bundles reimported and
verified in clean directories on this host.

Private vendor originals were unavailable. No installed ORFS flow or
pinned IHP image was available. Native physical acceptance, an independent
operator and live paired model trials are still required for those claims.

## Ownership and priorities

All ten milestones below are work for ChipSim `main`. The harness includes the
tools, observations, project state, permissions, recovery and evidence an agent
uses. MCP, CLI and native extensions expose the same workbench in different
ways. Keep the terminal as the interactive frontend.

| Owner | Deliverable |
| --- | --- |
| ChipSim `main` | Shared engineering operations, client adapters, public reference projects, reproducible runs, acceptance checks and comparison reports |
| ChipSim `rl-env` | Restricted solver, hidden cases, independent grading, rewards and training eligibility. Retain the [pinned development baseline](https://github.com/muchmirul/chipsim/blob/07a45d3/extensions/rl/EVIDENCE.md#cross-branch-checks). |
| NoHalt | Select and freeze models, run inference, measure retention and decide whether to train. Preserve the expression run's `cac018e` checkout and receipts. |

The [multi-harness study](https://arxiv.org/abs/2609.04518) measured a
7.13 percentage point spread across coding harnesses and mean RL gains of
0.48 and 0.77 points on the training interfaces. Its [limitations](https://arxiv.org/pdf/2609.04518#page=9)
leave the individual causes and transfer to hardware open. Measure ChipSim's
own outcomes with one controlled change at a time.

| NoHalt skill | Main-branch milestone | Demonstration |
| --- | --- | --- |
| 1. Agent foundations | 1–4 | Discover the project, follow the plan and recover after a disconnect |
| 2. RTL engineering | 5 | Localize and fix a stalled FIFO without changing its checker |
| 3. Verification | 6 | Detect hidden defects and accept alternative correct implementations |
| 4. Architecture and integration | 7 | Connect an RTL peripheral, run firmware and verify the interrupt |
| 5. Physical implementation | 8 | Improve a constrained design and revalidate the resulting netlist and layout |
| 6. Autonomous engineering | 9–10 | Deliver an independently rebuildable package from a new brief across clients |

## 1. Make planner actions callable

**Reproduced on the baseline.** Ask for `goal: "simulation"` and
`target: "regression"` on a fresh copy of the
[ready/valid FIFO](../examples/design/ready-valid-fifo/README.md). The first
suggestion was `chipsim_validate` with only the target. Validation succeeded
after manually correcting the workspace and native calls. No model was used.

| Connection | Baseline observation | Required validation call |
| --- | --- | --- |
| Single-project MCP | Works directly, 61 tools | `chipsim_validate({target:"regression"})` |
| Workspace MCP | 63 tools, missing project handle | `chipsim_validate({project:"fifo",target:"regression"})` |
| Native Prime Agent 0.9.5 and Pi 1.11.0 | 98 tools each, suggested name absent | `chipsim_workbench_validate({project:"/path/to/fifo",target:"regression"})` |
| CLI | Planner emits the MCP name | `workbench validate` with the original project or workspace selector and JSON input |

Reproduce the CLI side from a checkout using an unused directory.

```sh
work=$(mktemp -d)
cp -R examples/design/ready-valid-fifo "$work/fifo"
node scripts/chipsim.mjs workbench workflow_plan --project "$work/fifo" \
  --input '{"goal":"simulation","target":"regression"}'
```

- [x] **Capture failing tests first.** Feed the suggested validation action
  directly to the installed client. Tests may fill explicitly declared
  `needs` such as a new request ID. They may never rewrite a name, inject
  a missing project or reconstruct the expected call by hand.
- [x] **Share the operation, bind it once.** For [lifecycle](../src/workbench/lifecycle.js)
  and [workflow](../src/workbench/workflow.js) suggestions, [normalize](../src/workbench/actions.js) the workbench
  operation and typed arguments independently of client spelling. Render
  calls at the CLI, workspace, MCP and native boundaries using the actual
  connection. Preserve the original workspace handle, candidate and target.
  Use literal CLI argument arrays. Keep global tools free of project fields.
- [x] **Keep existing consumers working.** Preserve v1 fields for clients
  that rely on them. Add a versioned callable form for the active client,
  advertise it through discovery and document the fallback. Cover top-level
  and stage `nextActions`, `reviewActions` and recovery suggestions. Keep
  author decisions and external handoffs distinct from executable tools.
- [x] **Check the actual adapter output.** Validate workspace handles with
  [workspace-schema.js](../src/workbench/workspace-schema.js). Reuse the
  registries for [native tools](../src/integrations/extension.js),
  [MCP](../extensions/mcp/server.mjs) and [CLI](../src/workbench/cli.js).
  Reject a conflicting binding. Do not guess a path from a handle or add
  a second prefix when the native extension calls the CLI internally.
- [x] **Prove the whole loop.** After validation, launch an authorized job,
  reconnect, recover it by request ID, inspect current checks and follow the
  review action. Repeat against two workspace roots with identical target
  names and a nested candidate. A wrong binding, changed frozen top or stale
  candidate must block execution. Planning alone must leave files, locks
  and jobs unchanged.

**Exit** — Every proposed tool call resolves to a registered operation and
passes that connection's schema once named inputs are supplied. Require zero
wrong-project calls and zero duplicate launches. Cover both CLI modes, both
MCP modes and both installed native loaders. Start with
[installed MCP tests](../scripts/test-installed-mcp.mjs),
[native host tests](../scripts/test-agent-hosts.mjs) and
[workspace tests](../test/workbench-mcp.test.js).

## 2. Establish a repeatable cross-client benchmark

Begin with the failing case from milestone 1. Save baseline results before
changing the planner. Extend the suite as each engineering stage lands.

- [x] Add a checkout-only runner `scripts/test-harness.mjs` and versioned
  cases in `test/fixtures/harness/`. Run each client against a fresh copy
  of identical inputs. Include a clean success, known failure, stale
  evidence, wrong project, lost reply, cancellation and interrupted retry.
- [x] Capture the revision, fixture hashes, client version, capabilities,
  tool schema digest, arguments, bounded observations, timings, exclusions,
  job and run IDs, artifact hashes and final verdict. Keep raw logs private
  when they include user designs. Publish a redacted summary and the first
  divergence. Map transient IDs explicitly and retain their original values.
- [x] Compare scripted outcomes across CLI, MCP and native hosts. Test a real
  MCP client such as Codex separately from the SDK. Refresh the historical
  [Prime client record](prime-agent-mcp-acceptance-61.json) against the current
  inventory, preserving its original scope. Distinguish registration, actual
  invocation, model-directed execution and independent verification.

**Exit** — Replaying the same public cases yields the same scoped verdicts
and witnesses across supported clients. Report missing tools and unsupported
interfaces separately. A skipped physical run supplies no physical evidence.

## 3. Make discovery proportional to the task

- [x] Use the [lifecycle catalog](../src/workbench/lifecycle-catalog.js)
  to suggest the smallest relevant tool set for inspection, editing,
  verification, integration or release. Start with project identity,
  capability checks and the requested deliverable. Expose deeper schemas,
  examples and paged artifacts on demand.
- [x] Compare the existing full inventory with an opt-in focused view.
  Keep full discovery available. On clients with static registration,
  provide guidance or a separately advertised startup profile. Never
  recommend a hidden tool. Keep cancellation, recovery and evidence access
  available. Report missing dependencies without installing them.

**Exit** — Measure discovery bytes, model-visible tokens where available,
invalid selections and calls to first valid action. Adopt a smaller view
only if it reduces measured overhead and retains every required operation.

## 4. Make failures actionable and recovery safe

- [x] Standardize diagnostics across [jobs](../src/design/jobs.js),
  [adapters](../src/design/adapters.js) and [inspection](../src/workbench/inspect.js).
  Identify the stage, failing check, captured revision, run, artifact and
  earliest observed difference. Include expected and actual values, a short
  excerpt and a bounded follow-up query when the underlying tool supplies them.
- [x] Distinguish invalid requests, unavailable tools, timeouts, cancellation,
  stale inputs, compilation errors, functional mismatches, failed proofs
  and missing evidence. Preserve raw diagnostics and label unknowns.
  Recover a lost reply with the original request. Retry the captured snapshot
  only when appropriate. A source edit requires fresh execution.

**Exit** — Run the [recovery controls](DESIGN.md#recovery-checks) through
each adapter. A 100 ms timeout, a failed assertion and an interrupted job
produce distinct advice. A recovered historical pass stays stale after an edit.

## 5. Close the RTL repair loop

- [x] Link a failing test to a small waveform window, corresponding source
  and captured inputs. Allow a wider trace on request. Preserve unknown
  logic and exact simulation times. Distinguish an observed mismatch from
  a proposed root cause.
- [x] Create an isolated candidate, edit by expected hash, show the diff,
  rerun the failing case and then the wider regression. Bind required
  tests and constraints independently so weakening a test cannot earn a pass.

**Exit** — Reproduce the [FIFO handshake failure](../test/hdl.test.js#L589)
at cycle 13, keeping it distinct from the example's occupancy mutation,
identify the ready/valid mismatch, restore correct behavior and verify
the parameter matrix. Run synthesized-netlist simulation and EQY for the
equivalence deliverable. Retain the failing trace and passing evidence.

## 6. Turn verification gaps into reproducible tests

- [x] Extend [verification campaigns](VERIFICATION.md) to connect each
  requirement to its tests, assertions, coverage gaps and proof scope.
  Suggest the next missing case. Reduce a failure to a small replayable
  sequence that preserves reset and the same first mismatch.
- [x] Exercise reviewed mutations and alternative correct designs. Classify
  compile failures, inconclusive proofs and tool outages independently.
  Keep public examples on `main` and hidden grading data outside the workbench.

**Exit** — Demonstrate the FIFO and OpenTitan one-hot examples with a
missing case, a detected defect and a correct alternative. Report detections,
false alarms, untested requirements and unresolved proof obligations.
Replay the reduced witness from clean inputs.

## 7. Verify a subsystem across RTL and firmware

- [x] Add a preflight report for the integration top, source order, clock
  and reset assumptions, port widths, memory map, bus protocol, interrupt
  wiring and firmware image. Flag conflicts and undecidable properties.
- [x] Extend the [RISC-V example](RISCV.md) with a documented path from
  peripheral specification to firmware, simulation, interrupt service and
  reference comparison. Make setup requirements visible to MCP clients,
  including any CLI-only initialization. Separate bus observations from
  architectural instruction checks.

**Exit** — Rebuild the subsystem in a fresh directory. Demonstrate correct
traffic with waits, a disconnected interrupt, an address conflict and a
wrong result. For each failure, cite the first relevant bus or retirement
event and the corresponding RTL or firmware revision.

## 8. Optimize a design under physical constraints

- [ ] Connect synthesis, equivalence, placement, routing and signoff reports
  to the same frozen target. Compare timing slack, area and measured or
  estimated power only with compatible units, libraries, process corners,
  constraints and activity assumptions. Mark unavailable metrics explicitly.
- [ ] Use a bounded candidate budget. Show the limiting path or constraint,
  propose one change, rerun functional and physical checks and retain the
  best eligible revision. Preserve the baseline when no candidate qualifies.

**Exit** — Use netlist-only timing first, then a pinned
[IHP flow](TINYTAPEOUT.md). Reject a missing corner, stale constraint,
failed equivalence, design-rule violation or layout-versus-schematic failure.
Require all declared checks and a reproducible archive before claiming local
release readiness. Report resource cost even for unsuccessful candidates.

## 9. Deliver and resume an end-to-end project

- [x] Connect the [ten lifecycle stages](CHIP_LIFECYCLE.md) to the
  [resumable workflow](../src/workbench/workflow-run.js). Persist the goal,
  reviewed requirements, assumptions, stage dependencies, budgets, approvals,
  project and candidate identities, request IDs, checkpoints and evidence.
  Reopen affected stages after edits. Keep decisions and external actions
  explicit. Stop on ambiguity, denied approval or exhausted budget.
- [ ] Carry one brief through design, verification, synthesis, physical
  checks and [local packaging](MANUFACTURING.md). Interrupt at a job and
  at artifact transfer, switch clients and resume without duplicate work.
  Export the source, tool pins, checks, assumptions, unresolved items and
  archive digest for an independent rebuild.

**Exit** — Another operator can rebuild the delivered design and check
the declared requirements from clean inputs. A corrupted package or an
edited dependency reopens the relevant check. Fabrication, packaging,
external test and silicon bring-up remain open until attributed records
link to the submission, lot or sample. Never submit externally as a side
effect of local acceptance.

## 10. Measure whether agents actually improve

Use the milestone 2 runner from the first pilot onward. Run model experiments
through the external host after the checkpoint and evaluation set are approved.
ChipSim stays usable without a provider, model weights or credentials.

- [ ] Start with the [counter](../examples/design/minimal/chipsim.design.json)
  and stalled FIFO repairs. Add a managed timer programming case using the
  [interrupt example](DESIGN.md#risc-v-integration-check) as a reference.
  Then add verification, subsystem, timing and
  complete release tasks. Keep these workbench trials separate from the
  restricted `rl-env` pilot and its 156 planned model attempts.
- [ ] Compare baseline and candidate on the same client first. Freeze
  weights, prompts, starting files, tools outside the tested change,
  simulator, acceptance checks, time, token and operation limits. Pair by
  assignment and sampling seed. Start with three seeds per assignment.
  Use identical private checks across arms. Reserve unseen briefs and one
  client configuration for transfer after tuning.
- [x] Report verified solves per valid attempt, first-pass and repaired
  outcomes, any-of-three and all-three on complete triples, missing pairs,
  outages, unsupported claims, retries, elapsed time, tokens, tool cost and
  human interventions. Show per-client and per-family counts and paired
  differences with uncertainty clustered by assignment.

**Exit** — Set the primary metric and acceptable regression margin before
examining results. Require exact scripted replay on unchanged cases, zero
unsupported passes, no duplicate launches and no cross-project writes.
If the live comparison is inconclusive, keep the baseline as default.
Report transfer separately. A faster client on one task establishes only
that result.

## Shipping order and checks

1. **First change** — Land the failing FIFO case and a minimal comparison
   runner with milestone 1. Save the original failure before fixing it.
   Finish milestone 2 before changing tool discovery or diagnostics.
2. **Next changes** — Ship milestones 3 and 4 separately. Build 5 and 6
   on those contracts. Use their verified artifacts in 7 and 8. Exercise
   9 on one supported design before widening the matrix. Repeat 10 for
   material changes and reserve the held-out evaluation for release.
3. **Each change** — Record baseline and candidate commits, supported
   clients, first divergence, test results, exclusions and rollback path.
   Preserve the last qualified contract. Update the [agent guide](AGENT_GUIDE.md),
   [MCP guide](WORKBENCH_MCP.md), installed discovery, prepared-project
   copies and [changelog](CHANGELOG.md) when behavior changes. Verify
   inventory hashes and guide retrieval on a fresh server.

| Scope | Checks from the checkout |
| --- | --- |
| Shared contracts and packaging | `npm run typecheck`, `npm run verify`, `npm run test:install` |
| MCP and client parity | `npm run test:mcp`, `npm run test:mcp:installed`, `node scripts/test-agent-hosts.mjs --pi PI_PACKAGE --prime PRIME_PACKAGE` |
| RTL, verification and integration | `npm run test:hdl`, `npm run test:eda`, [RISC-V regression checks](RISCV.md#regression-checks) |
| Native physical delivery | `npm run test:physical`, `npm run test:manufacturing:matrix`, `npm run test:mcp:installed -- --native` on a qualified host |

Keep the plan current by ticking work only after recording the evidence
and any remaining limitations. A missing tool leaves the affected check open.
