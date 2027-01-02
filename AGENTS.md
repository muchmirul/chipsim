# Working on ChipSim

ChipSim is a local TUI hardware behavior workbench. The terminal is the only interactive frontend; headless commands support coding agents, reproducible runs and terminal artifacts. Do not add a browser frontend, web server, HTML simulation, or web build toolchain. Keep the six supplied architecture examples usable, and make new document-backed models use the same inspection, waveform, and trace interface.

Run the episode controller from `chipsim-rl-env`. The sibling directory
`chipsim-main` contains the engineering harness and optional processor
generator. Confirm the active branch and use its local Node CLI.
[Work on both branches](docs/DEVELOPMENT.md#work-on-both-branches)

## When asked to train an agent on ChipSim

Check the [branch status](README.md#rl-curriculum-progress) and
[readiness criteria](plan-temp.md#readiness-at-each-level) first. Track
environment implementation, training approval and demonstrated model skill
separately. When a milestone changes, update the status table and link the
supporting evidence. Keep scripted controls out of model pass rates.

You are coordinating the experiment. Start with [the training runbook](documentation.md)
in the `rl-env` checkout. Give the model only the [solver instructions](extensions/rl/agents.md),
its public reset result and its own step receipts. Keep these repository instructions,
the solution, unrestricted MCP tools, archive and grader outside the solver context.

The [processor preflight](docs/RL_ENVIRONMENT.md#external-processor-projects)
checks separately generated projects and current run evidence for future
firmware and subsystem tasks. Generate the project in `chipsim-main`, then run and verify
the target from `chipsim-rl-env`. This check awards no reward and leaves P0–P3 readiness unchanged.

For `progressive-development-v1`, use `node scripts/chipsim.mjs rl progressive list`,
the [operator guide](docs/PROGRESSIVE_RL.md) and the dedicated
`extensions/rl/progressive/solver.ts` extension. Give the agent only the
progressive section of `extensions/rl/agents.md` and its public receipts.

For P0 hardware tasks run `node scripts/chipsim.mjs rl curriculum list` and
follow the [P0 operator guide](docs/RL_ENVIRONMENT.md#p0-curriculum). Use the
`curriculum` subcommand for the whole attempt. Check the Docker image before
reset. Give the solver only the P0 section of the prompt. These assignments use
`edit.artifact`, while the original FIFO uses `edit.text`. Keep both development
profiles and any private split snapshots out of optimizer inputs.

1. Record the checkout revision. Run `node scripts/chipsim.mjs rl help` from
   the repository root. Use this CLI throughout so an older global install
   cannot silently supply a different task. The [installed operator guide](docs/RL_ENVIRONMENT.md)
   is also available through `chipsim://guide/rl`.
2. Validate the CPU environment in a fresh private directory with
   `node scripts/chipsim.mjs rl demo "$(mktemp -d)/control"`. Expect six calls
   and verified reward 1. Check the [replay controls](test/fixtures/rl-fifo-v1/README.md)
   for the public-only repair that must score zero.
3. For an agent attempt, use a fresh `rl reset` and map one model action to
   one `rl step`, or use the Prime Verifiers taskset. Preserve IDs, digests
   and receipts across retries. Grade only the sealed submission or inspect a
   closed episode. Count infrastructure errors separately from model failures.
4. Check the split and eligibility before handing any result to a learner.
   `fifo-stall-v1` is development-only. Never train on these examples or
   change their flag. If asked for weight updates, report the missing training
   profile and the outstanding [acceptance gates](chipsim-rl-env-plan.md#execution-order-and-acceptance-gates).
   Preserve active training runs, model services and checkpoints.
5. Report source revision, transport, scripted or model-generated actions,
   assistance, calls, terminal outcome, reward, archive pin and optimizer
   update count. Clearly label skipped checks and missing dependencies.

## Read first

Start with the [ChipSim agent guide](docs/AGENT_GUIDE.md) for the workflow map,
project and evidence contracts, and source layout. Use `chipsim agent help`
for the installed copy or read `chipsim://guide/agent` on MCP. The following
guides cover the selected workflow in depth.

- [FIFO repair episodes](docs/RL_ENVIRONMENT.md) covers optional CPU agent
  controls, independent scoring and replay over the workbench or stdio MCP.
- `docs/AGENT_CONNECTIONS.md`: choose CLI, Pi/prime-agent native tools or the
  optional MCP stdio server. Installed `agent help` returns current `connections`,
  documentation and example paths. Keep `src/agent/discovery.js`, generated
  context, prepared-project copies and MCP resources synchronized.
- `docs/WORKBENCH_MCP.md`: project file edits/CAS, candidates, durable request
  IDs, verified hardware/source/trace inspection and bounded MCP resources.
- `docs/CHIP_LIFECYCLE.md`: goal-scoped planning for partial work and the full
  digital chip lifecycle. Use the live `workflow_plan` catalog and its stage
  playbooks to choose evidence and next actions.
- `docs/MANUFACTURING.md` covers explicit managed setup, profile-backed digital development, required release checks, validated submission archives and binary MCP retrieval.
- `docs/LEANHARDWARE.md` covers pinned LeanSpec replay, approved contracts, all-trace RTL proofs, requirement evidence and the counter/XOR and FIFO manufacturing pilots.
- `docs/TINYTAPEOUT.md`: the separate pinned local physical adapter and native
  precheck; external tools/PDK are explicit prerequisites.

- `docs/LOCAL_REFERENCES.md`: public checkouts contain metadata, not vendor PDFs.
  Keep publisher originals outside the public tree, use CHIPSIM_REFERENCE_ROOT,
  preserve their bytes/hashes, and use the explicit private acceptance runner.

- `docs/LICENSING.md`: original MIT scope, copied-source exceptions, external
  integration licenses, vendor-document review and unresolved publication
  findings. Preserve exact source bytes/notices and maintain acknowledgments.

- `README.md`: user workflow, setup, and current limits.
- `docs/AGENT_QUICKSTART.md`: workflow selection and the native evolution baseline/edit/evaluate loop.
- `docs/EVOLUTION.md`: `chipsim benchmark`, MCP scoring, Pi Durable integration, feedback, comparison, reproduction and formal gates.
- `docs/EVOLUTION_OBJECTIVES.md`: the separate project-defined multi-objective runner (`--workflow`), including Verilog/VHDL, units, weights and search budgets.
- `docs/DESIGN_INPUTS.md`: optional chip-development input recipes and missing-file preparation. Use `chipsim design guide [TOPIC]` to discover formats, minimum files and installed examples. Inspect existing work, then create/find/prepare missing prerequisites within the user's scope; generated outputs need producers, not mandatory user uploads. `.asm` needs an explicit compatible assembler task; VCD is a recorded result. These recipes are advisory and do not impose stage ordering.
- `docs/AGENT_CONTROL.md`: agent operating procedure, task/mode selection, execution/evidence controls, live reporting, evolution budgets and recovery.
- `docs/AGENT_WORK.md`: explicit work-event contract, lifecycle, monitoring keys and trust boundaries.
- `docs/AGENT_WORKFLOW.md`: installable headless commands, source verification, and coding-agent compatibility.
- `docs/AGENT_EXTENSIONS.md`: shared Pi/prime-agent native tools, global/local registration, cancellation, and TUI handoff.
- `docs/PROGRAMMING.md`: experiment source, line debugging, guide citations and native-backend limits. Before programming a chip, run `chipsim agent context CHIP_ID` or `chipsim agent context PROJECT --model MODEL_ID`; use the actual declared inputs/registers and applicable guides. Prepared projects include `PROGRAMMING_CONTEXT.md` and `programming-context.json`. Do not silently replace a native firmware request with an experiment script.
- `docs/FUNCTION_TABLES.md`: local data-derived combinational/sequential logic compilation and limits.
- `docs/REGISTER_BANKS.md`: explicit sourced register maps, masks, bus/event ordering, and limits.
- `docs/CSV_INPUTS.md`: developer-authored register maps and stimulus, exact CSV bytes, one logical source page, and explicit width/order without PDF inference.
- `docs/BEHAVIOR_TABLES.md`: developer-entered custom logic/state machines, step semantics, provenance, and limits.
- `docs/CONNECTED_CIRCUITS.md`: separate versioned connected wiring/state contract, old-state atomic updates, BDD rule coverage, generated/native HDL correspondence and reviewed Yosys import. Preserve existing ordered JSON semantics; unsupported constructs and resource exhaustion must never pass silently.
- `docs/AGENT_CIRCUITS.md`: operating playbook for choosing a circuit source of truth, probing/checking/generating/importing, managed target readiness, evidence and recovery. Installed starter instructions are in `examples/connected-circuit/AGENTS.md`.
- `docs/DOCUMENT_PROFILES.md`: reviewed automatic datasheet compilation and extension requirements.
- `docs/ESP32_C6_GPIO.md`: GPIO word transactions, atomic aliases, logical output observation and boundaries.
- `docs/ESP32_C6_PCNT.md`: the user-selected ESP32-C6 manual, single-channel scope, signed counts and terminal experiments.
- `docs/TUI.md`: primary terminal interface, keys, source workflow, and dwfv interoperability.
- `docs/VISUALIZATION.md`: state graphs, actual assignment/bit-flow observations, frozen references, comparison coverage and limits.
- `docs/MODEL_FORMAT.md`: the declarative model contract and execution order.
- `docs/DEVELOPMENT.md`: source layout, verification, and extension points.
- `docs/CHANGELOG.md`: context, usage, limits and regression coverage for feature and behavior changes.
- `docs/HDL.md`: external Icarus/GHDL runs, waveform import, exact time and mapped comparisons.
- `docs/HDL_ENVIRONMENT.md`: finite SystemVerilog input schedules with delay,
  seeded jitter and XOR glitches. Wire the generated `chipsim_environment`
  outputs explicitly in the testbench. Inspect `environment.json` and DUT samples;
  rerun after edits. This is digital stimulus, not analog noise or calibration.
- `docs/HDL_DEBUG.md`: optional observer builds, synchronized source/RTL/signal event replay, portable sessions, capture limits and real-backend/PTY checks.
- `docs/REFERENCES.md`: pinned vendor PDFs and model scope.

Edit the terminal modules, shared engine, and model JSON directly; no frontend build is required. Do not reintroduce a monolithic simulation script.

## Commands

Use Node.js 22.13 or newer:

```sh
npm ci
npm start
npm test
npm run verify
```

`npm start` and `npm run dev` launch the TUI. The default verification checks the source-free engine/builder/terminal tests and real PTY interaction. Source-backed cases are explicitly skipped without private originals; use the private acceptance runner to verify pinned vendor sources and reviewed document profiles. PDF import requires Poppler's `pdfinfo` and `pdftotext`; the PTY test requires Python 3 on POSIX.

For terminal changes, inspect the affected view at 80×24 and 120×40, and run `npm run test:tui`. Run `npm run test:install` for CLI/packaging changes. `npm run verify` covers the TUI-only architecture boundary as well as engine, source and terminal behavior. Keep parameters, stimulus, source verification, and export formats shared between terminal and headless commands.

## Operating ChipSim as an external agent

Read [the agent control guide](docs/AGENT_CONTROL.md) before driving a user task.
It covers both ordinary implementation and external evolutionary search. Start
with `chipsim agent help` and `chipsim design commands`; use their installed
paths and argument contracts rather than guessing flags or tool availability.
Read [agent connections](docs/AGENT_CONNECTIONS.md) for transport selection.
On MCP, confirm the bound root with `chipsim_project`. Use project preflight if
the server advertises it for a known root or frozen sources. `workbench tools`
discovers shared schemas. Native `chipsim_workbench_TOOL` calls take a project path.
MCP `chipsim_TOOL` uses the bound project or a workspace handle from
`chipsim_workspace_projects`. These tools are for the operator.
Compare the live MCP server's `serverVersion` and `toolInventorySha256` with
`connections.mcp.expectedIdentity` for a single project or
`connections.mcp.workspace.expectedIdentity` for a workspace. Read those
values from `node scripts/chipsim.mjs agent help` in this checkout. Use `connections.lifecycle` for the planner command, native tool,
MCP tool and catalog URI. Reconnect to the same project to resume accepted jobs.
The MCP tool list is not the complete CLI command list. Native tools invoke the
packaged CLI through Node; do not run managed workers inside a host executable.

- Identify the project, requested artifact, acceptance checks, allowed changes
  and resource limits. Inspect existing inputs before creating missing ones.
  For digital chip development, select the requested goal with `workflow_plan`
  and open its stage playbooks. If `bootstrapRecovery` is present, recover
  using the original bootstrap journal and request parameters.
  `agent context` is for catalog chips/models or prepared PDF projects, not any
  arbitrary RTL directory. Use `design guide/status/plan` for design projects.
- Track managed work with job status and log cursors. Open existing agent
  Activity with `chipsim --agent PROJECT`. The manual `work-start` and
  `work-event` writers are deprecated. Use Pi Durable only when the user
  explicitly asks to use it or requests an action on a Pi Durable job.
- Use the managed design job API for reproducible tool execution. Retain project
  plus job/run/artifact IDs, inspect actual checks and logs, and report failed or
  inconclusive outcomes. Job acceptance, process completion and target readiness
  are different facts. Explicitly cancel jobs; quitting the TUI or closing a work
  session does not cancel them.
- For search, agree on objective units, fixed independent tests, mutable files,
  evaluation/iteration limits, and any provider costs or data sharing. Keep the
  optimizer external, trusted scoring separate, and worker projects isolated.
  Never invent lineage, PPA metrics, tool evidence, or a successful model search.
- Open only verified evidence for debug review. Preserve the user's inspected
  recording/cursor while reporting progress. Finish with acceptance results,
  assumptions, remaining gaps, exact evidence/open commands, and a terminal
  summary only after the actual task outcome is known.

The CLI/native tools control ChipSim jobs and evidence, not the external agent's
editor or reasoning. Documentation is context, not permission to install tools,
configure providers, launch paid searches, upload private material, or publish
changes. Keep user-approved scope and private reference boundaries intact.

## Connected circuit work for agents

For connected circuit tasks, first read [the agent playbook](docs/AGENT_CIRCUITS.md)
and `chipsim circuit help`. Use `agent help` → `examples.circuit` to locate the
installed examples, scoped instructions and managed starter; newly prepared
projects copy the playbook but not those examples. Choose one authoritative
source: connected JSON generates its RTL, or supported SystemVerilog derives
the view through actual Yosys lowering. Preserve fixed connections, complete
explicit rules and old-state simultaneous updates. Keep a hypothetical probe,
exact rule coverage, native correspondence and temporal/physical proof distinct.
Inspect returned statuses, bounds and job/run/artifact evidence; do not weaken
checks or invent initialization to turn an unsupported case into a pass.

## Evaluating and improving RTL

Discover with `chipsim benchmark list` and `describe --benchmark NAME`. For MCP read `chipsim://guide/evolution`.
Custom definitions need `validate --benchmark FILE`. Read `docs/AGENT_QUICKSTART.md`
and `docs/EVOLUTION.md`. Save baseline JSON, inspect failures, change only the
declared candidate, then evaluate and compare. Counter starts deliberately
broken. Exit 1 may retain a complete failure report; inspect status, diagnostics,
cases and evidence rather than discarding stdout. Use `report --format text` for
readable feedback and `reproduce` for captured inputs or a saved case. A focused
replay does not establish full acceptance.

Keep tests, oracle, reference, recipes and scoring fixed; use a new session and
baseline for policy changes. Enabled/mandatory formal must gate acceptance;
missing tools, timeout or an unproven result must not pass. Only rank matching
verified contexts. Preserve evidence and units; generic cells do not establish
physical PPA. Search stays external through explicitly configured OpenEvolve;
handwritten fixtures do not establish that search ran.

Evaluation/search/reproduction commands own their default sessions; a caller
supplying `--session` owns its final summary. Keep managed jobs/artifacts and
the evaluator shared by the native CLI and Python example wrapper. Do not add
a second search engine, proof adapter or report contract. Implementation lives
in `src/evolution/` and `examples/evolution/`; contract tests are in
`test/text-evolution-workflow.test.js`, with native/formal/ALU opt-ins in the guide.
CLI or copied-document changes require `npm run test:install`.

## Creating a simulation from a manual

1. Define a useful, bounded peripheral scenario: e.g. FIFO transfer, counter match, interrupt acknowledgment. A PDF is a source, not an executable hardware model.
2. Prefer `chipsim agent prepare manual.pdf --out chip-work` for external coding agents. Read the prepared `AGENTS.md`, search with `chipsim agent search chip-work "term"`, and retrieve bounded pages with `chipsim agent page chip-work 123`. Follow `nextOffset` for additional text. Alternatively extract with `B` in the TUI or `npm run extract -- manual.pdf manual.sources.json`. The CLI requires Poppler's `pdfinfo` and `pdftotext`. Preserve the PDF SHA-256 and **one-based PDF page numbers**, including front matter.
3. Read the relevant sections, reset values, register widths, ordering rules, peripheral diagrams, and errata if supplied. Use exact short quotes and cite their PDF page. Do not fabricate sources, bit fields, addresses, internal structures, timings, or reset behavior.
4. Author a schema-version-1 JSON model following `docs/MODEL_FORMAT.md`. Use `examples/timer.model.json` as a syntax example. Its timer rules are explicitly illustrative; do not copy its assumptions as vendor facts.
5. Declare what is modeled, what is omitted, and which behavior is an assumption. Distinguish vendor-specified behavior from a developer-selected test scenario. Keep normalized ticks separate from physical cycles.
6. Add executable acceptance cases covering reset, normal operation, boundaries, and at least one relevant failure or disabled condition. Derive expected results independently from the documented behavior. Width wrapping, input ordering, terminal latching, and deadlines need specific expectations where relevant.
7. For prepared projects, use `chipsim agent check path/to/chip.model.json --project chip-work`, then `chipsim agent run path/to/chip.model.json --project chip-work --out chip-work/runs/first`. Both freshly extract the fingerprinted PDF and reject missing sources or failed cases. A run exports all trace formats and a TUI session. The older bundle commands remain available but permit missing-source warnings:

   ```sh
   npm run model -- validate path/to/chip.model.json --sources manual.sources.json
   npm run model -- simulate path/to/chip.model.json --ticks 100 --format json --out trace.json
   ```

8. Import the PDF and model JSON with `d` in the TUI. Confirm that source verification succeeds, inspect transitions and register changes, and export a trace. A quote match proves textual provenance; it does not prove the interpretation or silicon accuracy.
9. For a checked-in model, put JSON under `models/`, restart the TUI, and add focused tests. Check redistribution terms before checking in a new vendor PDF. Add reference provenance to the manifest and notices when appropriate; preserve existing PDF bytes and hashes.

If a manual does not specify enough behavior, report the gap and offer an explicit configurable assumption. Do not claim that an invented model was generated accurately from the datasheet.

## Architecture and invariants

- `extensions/chipsim.ts` and `src/integrations/` adapt the stable CLI to both
  Pi and prime-agent. Keep registration side-effect free, use the current
  context's cwd, argument arrays and the packaged CLI path, propagate failures
  and cancellation, and restore the host terminal on handoff failures. Tests
  must not start provider/model turns. Only explicitly requested installation
  may register the package in agent settings; never alter unrelated settings
  or register/configure providers. Preserve the dependency-free standalone CLI.

- `src/hdl/` imports bounded digital waveform data independently of executable document models. Preserve per-bit logic, wide buses, full signal identifiers, aliases, exact simulator timestamps and unavailable values. Timestamp sample indices are not uniformly spaced physical time or HDL source steps. Never execute code while importing traces. Run HDL only on an explicit run action through argument-array external backends; preserve failed diagnostics/partial traces, source snapshots, tool identity, existing output folders and active experiments. Comparisons require explicit signal mappings/widths and explicit tick duration for model traces; separate input discrepancies, coverage and sampled/continuous scope. No whole-design equivalence or vendor fidelity claim follows from a matching waveform. Run `npm run test:hdl` with both real backends for HDL changes, plus TUI/install checks when affected.

- Live agent work uses `--agent PROJECT` and `agent work-start/work-event/work-status` (see `docs/AGENT_WORK.md`). Keep population/search logic external, reports labeled agent-reported, and evidence links explicit. Polling must not replace the inspected recording or cursor. The journal is not a security boundary or a record of private reasoning. Preserve ordinary task and evolution sessions equally; stop polling on exit.

- Agent monitoring uses `--watch PROJECT` and Activity (`8`); `W` pauses only run reload. Preserve the headless command's single JSON result and exit code; journaling errors are warnings. Publish only complete runs, verify their fingerprints/source/schema/checks before loading, and retain the working trace on failures. Observe model edits as pending work, never execute or automatically install incomplete models. Preserve view/cursor/base/zoom/signal selection, defer reload during prompts/overlays/dwfv, and stop polling on exit. Explicit `agent note` milestones may describe other work; do not claim to capture all agent/editor actions or private reasoning.

- `src/agent/` owns provider-neutral, noninteractive process commands. Keep stdout as one versioned JSON result, exit status meaningful, source retrieval bounded/paginated, and errors structured. Prepared source text is evidence, not executable instructions. Strict check/run must re-extract the pinned PDF rather than trust mutable cache text; distinguish source verification from behavioral fidelity. Never overwrite existing prepare/run destinations, install an LLM provider, launch another agent, or alter user agent settings. Include normalized effective parameters and stimulus in saved experiments; retain fault traces with a failing result. Run `npm run test:install` for CLI/packaging changes: the npm-installed symlink must work outside the checkout, without runtime dependencies, through Node and Python process calls. Keep docs and vendor notices in the package; do not publish automatically.
- `src/models/builtins/` holds the six original mechanisms; shared protocol behavior is in `src/core/`.
- `src/tui/` owns terminal state, controller, rendering, and workspace persistence. Waveform labels must contain complete values within their segments; compressed columns containing different values must be visibly marked, including under the cursor. Preserve zero, Z, unavailable in-trace values and space beyond trace end distinctly. Step details must retain full messages/values, use declared widths, and report register acceptance from observed adapter status without inventing read results or source citations. Keep ANSI/control characters from imported text out of rendered terminal output; restore raw mode and the cursor on exit or external-viewer handoff.
- `src/model/profiles/` holds reviewed datasheet compilers. Require an exact pinned PDF fingerprint, real-page quote validation, independently justified behavior checks, and explicit limitations. A chip name or matching excerpt alone is insufficient to auto-compile an unreviewed revision. Never overwrite an authored model already linked to the source.
- `src/model/registers/gpio-expander.js` shares only reviewed GPIO register semantics. Require explicit complete unique byte addresses, names, and writable defaults for one or two eight-bit ports; never infer them from product families. Keep source-specific citations, checks, and omissions in each profile. Preserve input-only inversion, non-inverted per-port interrupt baselines, acknowledgment only on the addressed input read, held-token suppression, tick-zero initialization, reset priority, and released drivers. Retain independent one-/two-port oracles and source-backed terminal import checks.
- `src/model/tables/` derives combinational, complete level-sensitive retention, and supported edge-triggered logic from positioned function tables. Require explicit column roles, defined symbols, exhaustive binary coverage, agreeing overlaps, and independent regression oracles. Shared controls must be single declared input pins; keep one signal/event per shared pin and preserve independent indexed data paths. Sequential compilation requires explicitly defined clock arrows, a matching edge-triggered clock-pin description, exhaustive previous-clock/input/retained-state checks, and an explicit initial-state scenario. Tick zero must not invent an edge; asynchronous table rows can act immediately. Combinational Z outputs require explicit local high-impedance definitions and exhaustive binary-input coverage. Numbered header footnotes must have complete local symbol definitions; timing/prose qualifications require review. Reject undefined active edges, conflicting rows, missing/merged cells, and unsupported state/tri-state semantics; never fill them by guesswork. `src/model/from-document.js` applies the shared interpretation policy.
- Centered group headers require exactly one contiguous nonempty column partition matching each group center within two PDF points. Hierarchical enable/select groups must also match inside the input span; reject unsupported qualifiers, missing names, and misalignment. Join numeric signal suffixes only when tightly adjacent in header geometry (at most 0.75 points), never in data rows. Do not infer polarity, bit significance, pin numbers, or logic from names; derive outputs from complete agreeing rows and verify an independent real-source oracle.
- Level-sensitive retention requires explicit no-change outputs and complete agreeing coverage for every current-input/prior-output case. Apply level rows immediately, including tick zero; do not manufacture edges or fill gaps with hold. Keep initial bits as scenario choices and package mapping limited to validated pin declarations. Reject symbolic retained references, ambiguous complementary headings, setup qualifiers, and release states in this path.
- Sequential Q0 is supported only with one literal Q output and a complete local previous-state definition. Clock comma lists belong only on the documented clock column in all-output-hold rows; steady H/L must not masquerade as an edge. Record previous/current pairs before updating clock history, and initialize tick zero as steady. Require original symbols to match normalized mask metadata. Typed pin roles need positioned NAME/NO./TYPE/DESCRIPTION columns, one numbered pin, type I, and a complete local input-role legend; conflicting declarations reject. Bounded wrapped numbered definitions must validate in full, including qualifiers. Generic unindexed table headings establish one instance, not package replication. Keep original-PDF extraction regressions and independent multi-step behavior checks when extending these rules.
- `src/model/templates.js` and `src/model/builders/` provide guided, sourced peripheral scenarios. Their generated rules are explicit assumptions, not inferred vendor behavior. `builders/sourced.js` shares the provenance/check gate with developer-entered `behavior-table/` models. Entered tables require complete agreeing state/input/retained-output coverage; do not infer missing holds, row priority, reset, or clock semantics. Tick zero initializes the chosen scenario, and rows execute from tick one. Keep entered rows visible as assumptions; do not mark these as automatically extracted `sourceTable` data. Generated exhaustive cases verify entered-rule consistency; add independent multi-step oracles and original-source examples for fidelity. Keep terminal prompts/file I/O in `behavior-table-editor.js`, bounded to regular text files, and preserve the working model on authoring errors.
- `src/model/register-tables/` extracts structural review inventories, never executable peripheral behavior. Require positioned complete hex/register/protocol/power-up headings, literal byte addresses, explicit byte access, and eight-bit binary/X defaults. Validate all optional control-bit columns, literal-address agreement and exhaustive combinations. Reject missing cells, qualifiers/continuations, duplicate facts and malformed geometry; preserve X as unknown and masks as unresolved. Do not infer masks, side effects, reset domains, pin behavior or ordering from table labels. Recompute inventories from source geometry rather than trusting saved analysis metadata. Drafts must remain separate from compiled models; retain both original-source/extraction-engine comparisons and negative cases.
- `src/model/register-bank/` compiles explicit developer-entered register rows; never imply they were automatically interpreted from the PDF. Require every address, mode, reset word and mask, unique bounded identifiers, uniform declared word width, and explicit before/after hardware-set ordering. Preserve pre-clear reads, mask-protected bits, unsigned bit 31, reset dominance and token initialization. Synthetic set inputs reassert every step while held; they are not physical pins. Keep full 16-word bounds within existing expression/transition limits using balanced trees. Source/check gating stays shared with builders; filesystem access and prompt retries stay in terminal modules. Preserve actual-source scratch-storage tests and independent byte/32-bit oracles.
- Behavior-table `authoring` metadata must exactly reproduce bounded generated behavior and assumptions; reject stale drafts on import. Preserve additional independent cases when revising. Legacy recovery requires complete exact reproduction. Preview revisions without mutation; save only compatible experiments, back up the old session, atomically write before installation, and clear stimulus history on replacement. Session validation failures must never partially install a definition; valid fault traces must remain inspectable. Keep original source fingerprints and require the original attached PDF for guided revision.
- `src/model/validate.js` is the authoritative model validator. `src/model/engine.js` interprets bounded expressions and state transitions. Imported models are data: never execute embedded JavaScript, `eval`, or dynamic functions.
- Only declared `triState: true` output signals can hold literal `"Z"`. It denotes a released driver, not an external bus voltage. Keep inputs and registers numeric. Never coerce Z through arithmetic, bitwise operations, conditions, numeric formatting, or VCD encoding; equality/inequality can compare it explicitly. Do not infer pull-ups, floating-node voltage, or contention. CSV/JSON/VCD and the terminal waveform renderer must preserve Z.
- Input events drive **input** signals only, before a model step, and hold values until changed. Actions can write declared registers and output signals only.
- Terminal stimulus edits and history playback must validate/simulate before committing inputs, duration, trace, or history. Filtering must retain original event indices; preserve imported same-pin/tick order and mark superseded rows. New scheduling/moves reject collisions, while direct cursor driving deliberately replaces that pin/tick. Document scheduling may extend duration within 10000 ticks; built-in events outside the produced trace stay visible. Undo/redo is bounded and model-local, restores whole addressed transactions, and does not persist in sessions. Keep prompts separate from event/state handling.
- Optional register-interface metadata describes addressed experiments, never implicit chip semantics. Write-action entries use `wo` and omit `value`; never manufacture readback or display the target latch as alias storage. Menus offer only Write for these entries; unsupported reads must be handled explicitly by the model. Keep side effects in executable model actions, with source evidence and independent checks. Inserting an access must preserve later intended accesses, including held bus fields and rephased request tokens. Commit stimulus/trace changes only after successful simulation and accepted status; failed accesses must preserve the previous configuration.
- Actions execute in order; values wrap at their declared width. At most one transition is taken per tick. Terminal states latch, while externally driven signals remain observable.
- Built-in DATA transfers are LSB-first, with 8 or 12 bits. CLK rising edges sample DATA. Payload inputs accept decimal and `0x`, `0b`, `0o`; plain digit strings are decimal. A display change must preserve numerical values and playback position.
- Preserve architecture-specific constraints. PRU polling, PIO FIFO stalls, UDB logic, FlexIO host branching, XMOS pending writes, and eTPU capture/service behavior must not collapse into identical mechanisms.
- Draft trace comparisons must use identical experiment parameters, input events, and duration, and leave model, configuration, history, and cursor unchanged. Preserve zero, unavailable values, and Z distinctly. Compare observable state/phase/signals/registers without treating log wording or styling as hardware differences. Identical traces establish only the compared experiment, not whole-model equivalence.
- CSV, JSON, and VCD describe the same trace. JSON includes model provenance and parameters; VCD time units are normalized ticks, not a claim of nanosecond timing.
- No LLM integration is requested for this stage. Document bytes and text stay local. Do not introduce model providers, API keys, uploads, telemetry, or background network calls.
- A manual can have multiple reviewed peripheral profiles. Preserve all exact matches and reserve distinct result IDs; singular profile selection must be explicit when ambiguous. The source simulation chooser uses installed models, never cached analysis IDs. Its explicit find action must rehash saved PDF bytes, preserve experiments during preview/cancel, and create only the selected result under an unused ID. Label related architecture examples separately; do not present them as newly compiled device behavior.
- Version extracted source caches in `documents/cache.js`; upgrade old records on demand from the saved PDF bytes. Require an unchanged fingerprint and valid existing model citations before saving. Replace obsolete scan/analysis data, retain document identity, and preserve authored models, experiment parameters, inputs, history and cursor. Do not install compiled models or rebuild the trace during cache refresh. Missing/changed sources or failed verification must leave the prior cache and experiment intact.
- Sanitize imported document/model text before terminal rendering. Validate geometry and references before displaying imported models. Do not trust document metadata or imported JSON.

## Finishing changes

After each distinct ChipSim change, run the usual checks and ask the user
once whether to benchmark it. A change shared by both branches needs one
question. Recommend the smallest relevant suite and briefly explain why.
For documentation-only edits, recommend skipping unless there is a
measurable effect.

> Should we benchmark this change on [recommended suites], choose other
> suites, run all six, or skip benchmarking?

Wait for explicit approval before running benchmarks and stay within the
chosen scope. If the user already chose or declined benchmarks for this
change, follow that decision without asking again. Routine tests and
verification can proceed independently. For MCP comparisons, follow the
[paired comparison guide](docs/RTL_COMPARISON.md) and hold the model,
drafts and budgets fixed.

Keep the agent guide, installed discovery, prepared-project copies and MCP
resources in sync when adding a workflow. Test discoverability through the
packed CLI and MCP rather than assuming the guide is visible.

For changes that affect MCP, update the agent-facing behavior under
`chipsim://guide/workbench` in `docs/WORKBENCH_MCP.md`. If the tool contracts
change, take the expected tool count from `chipsim workbench tools` and the
package version and inventory fingerprint from `chipsim_project` on a fresh
MCP server. Verify the guide is readable using `chipsim_resource_read` and
that the new server agrees with it.

For every added feature or behavior change, update its topic guide and add a `docs/CHANGELOG.md` entry. Document the original problem or use case, the action/command that triggers it, the observable behavior, applicable limits and preserved state, implementation pointers, and meaningful regression coverage. Document each distinct behavior individually; a list of changed files is insufficient. Keep instructions discoverable from the README and agent workflow. When an agent-project workflow changes, update the prepared-project instructions and copied documentation as needed. See `docs/DEVELOPMENT.md` for the entry format.

Run the checks appropriate to what changed. Keep `README.md` and model documentation aligned with actual behavior. Report what works, what was tested, and material remaining limits. Describe automatic simulation only for the actually compiled scope: a reviewed profile, a validated supported function table, or an authored model linked to that PDF. Never describe arbitrary unfamiliar PDF import as automatic chip simulation unless the implementation actually models that chip behavior and has been verified.
