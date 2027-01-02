# Text-first engineering and MCP

For [RISC-V projects](RISCV.md), run `chipsim riscv init NEW_DIR` from
the CLI, then bind MCP to the generated design. Check the integration
with `chipsim_project_preflight({"integration":"riscv"})`. Review
`chipsim://guide/riscv` before starting a firmware or interrupt target.

For [verification campaigns](VERIFICATION.md) read `chipsim://guide/verification`. Inspect OpenTitan plans with `chipsim_opentitan_testplan`, capture a reviewed matrix with `chipsim_verification_plan`, then use `chipsim_verification_status` to find missing witnesses after managed jobs.

ChipSim keeps HDL, control programs, tests and constraints as project text. Its
terminal and headless tools inspect captured execution and netlists. There is no
browser UI and no second hardware language required. External decision systems
(such as Notion) remain authoritative for requirements and architecture decisions.
Optional `engineering` metadata in `chipsim.design.json` links requirement IDs/HTTPS
URLs, candidate labels, `hardware`, `program`, `tests`, `constraints` path arrays,
and `capabilityContracts` paths. These labels do not establish verification.

## Install and connect

Read the [ChipSim agent guide](AGENT_GUIDE.md) through `chipsim://guide/agent`
to choose the workflow. When using an older running server, read the available
quickstart at `chipsim://guide/quickstart` and check its live inventory before
using a recipe or tool. `chipsim://guide/recipes?topic=leanhardware` discovers the
optional proof recipe on installations that support it.

On a workspace connection, call `chipsim_workspace_projects({})` first. Pass the selected handle as `project` to `chipsim_project` and subsequent project tools. On a single-project connection, call `chipsim_project({})`. Confirm the returned root before editing or starting a job. Check `diagnostic` when targets are missing or the manifest is an invalid draft. Read `chipsim://guide/lifecycle` for digital development and call `chipsim_workflow_plan` for the selected project. For one-file scoring read `chipsim://guide/evolution`. Use the separately registered Pi Durable connection for persistent search and goal tracking when requested.

### Review an RTL edit

Use [RTL review](RTL_REVIEW.md) or `chipsim://guide/rtl-review` for the
accumulator and FIFO examples. Read `chipsim://guide/recipes?topic=rtl-review`
for their installed paths. `chipsim_review_context` maps dependencies and
lists tests. `chipsim_review_diagnostics` distinguishes errors in two logs.
Use `chipsim_review_result` to compare verified runs and locate the first
changed pin, earlier watched signals and possible source edits. Use
`chipsim_review_probe` to append a directed test, try a suggested one-bit
change or replay a failure. A project with `reviewGate` requires both run
IDs in `chipsim_candidate_apply`. On POSIX a text replacement preserves
the existing file's permission bits. The client umask governs new files.

### Check your connection's version

This inventory belongs to `chipsim-main`. To [select the checkout](AGENT_CONNECTIONS.md#select-the-checkout),
check the script path and compare the fingerprint below with the live server.

This guide describes ChipSim `1.0.0` with **65 MCP tools** in single-project mode and
`toolInventorySha256` `8bb583bdbc192bf8c89a8f7299d6052cb63c731711aa1d353ed3b4531e4d7c33`.
Workspace mode includes two additional tools and its own fingerprint. Compare
`serverVersion` and `toolInventorySha256` with the matching `expectedIdentity`
in installed help under `connections.mcp` or `connections.mcp.workspace`. Source checkouts can change their tools within the same
package version. A running stdio server keeps the tool definitions it loaded at
startup, while a guide read can pick up newer files from disk.

If either value differs, reconnect the ChipSim MCP session so the client starts
a fresh server from the intended installation. Call `chipsim_project` again
and refresh discovery with `tools/list`. On a tools-only host, read
`chipsim://schema/tools` through `chipsim_resource_read` for the server's
current schemas. Confirm the same project root and resume jobs with their
existing request IDs or job IDs. If the client manages the connection, ask it
to reload the MCP session before using any newly advertised operation.

### Follow a planner action

For a FIFO regression call `chipsim_workflow_plan` with
`{"goal":"simulation","target":"regression","focus":"repair"}`. On a
workspace connection include `project`. Check the root, permissions and
requested deliverable before executing anything.

1. Inspect `nextActions` on the plan or stage and `reviewActions` on completed
   stages. Use a version 1 `call` only on the same connection. For MCP and
   native clients pass `call.arguments` to `call.tool`. With the CLI pass
   `call.argv` as literal arguments after `chipsim` and write the JSON
   arguments on stdin. Add only the inputs named in `needs`. A request ID
   must be stable across lost replies. Approval remains a separate decision.
2. Keep `expectedBinding` for a proposed launch. It checks the canonical
   project or candidate root, source revision and target. On
   `STALE_BINDING`, repeat preflight and planning. Pin independently reviewed
   test files with `plan.expectedFiles` and use its `expectedPlan` for
   controlled launches. A planner binding alone grants no permissions.
3. On another connection, locate the same root and candidate and call
   `job_status` with the original request ID. A retry replays captured inputs.
   Use a new request after an edit. Read `checks` for current readiness.
   When `call` is absent, the legacy `tool` and `arguments` still describe the
   operation. Resolve it against the live registry and select the project
   explicitly. Leave author and external actions to their owners.

Choose `inspect`, `repair`, `verify`, `integrate` or `release` for `focus`.
The optional `view` gives operation names and a playbook. CLI discovery
also accepts `chipsim workbench tools --workspace --focus verify`.
Retrieve one shared schema with `chipsim://schema/tools/validate` or the
full list with `chipsim://schema/tools`. Native hosts add a project path.
Static registration stays unchanged.

For a failure set `diagnose: true` on `job_status`. The optional
`guidance` includes the first recorded diagnostic, observed values when
available, source and snapshot references, and bounded follow-up calls.
Use `inspect_recorded` with a managed waveform artifact ID and exact
decimal-string `start` and `end` timestamps. Check the returned timescale.
A cycle number alone does not establish a timestamp or root cause.
Read raw logs and verify any `evidenceError` before relying on a conclusion.

### Compare one physical candidate

Supply a baseline and a challenger via `compare` with their respective
candidate IDs when applicable. For example, add this optional field.

```json
{"objective":{"kind":"slack","check":"sta:setup","field":"setup","unit":"ns","design":"mapped.v","constraints":"design.sdc","library":"cells.lib"}}
```

Only the named HDL file may vary. Freeze target configuration, tools and
other inputs. Declare the metric check as required, report the matching
stage, corner, unit and scope, and include the library and SDC in that
task. Maximize slack or minimize `area` or `power`. Power requires an
`activity` file and `powerMethod` of `estimated` or `measured` in the
context. Check `selection.eligible` and `reasons`. A tie or unavailable
comparison retains the baseline. This read-only decision covers the
declared target. Include required equivalence, DRC and LVS checks for a
physical release and verify the archive separately.

### Changes in this inventory

- Use `chipsim_workflow_plan` and `chipsim://guide/lifecycle` for a goal-scoped digital chip workflow. Match the selected project and candidate with preflight, then check stage evidence and follow the suggested actions. [Digital chip lifecycle](CHIP_LIFECYCLE.md)
- Use `chipsim_project_preflight` to reject the wrong connection, unexpected
  project ID or revision, or missing/changed frozen source files before work.
- Use `chipsim_environment_check` to inspect prerequisites before setup.
- Recover isolated work with `chipsim_candidate_list`, review it with
  `chipsim_candidate_diff`, and apply it with `chipsim_candidate_apply`.
- Transfer a verified evidence bundle to another project with
  `chipsim_evidence_import`. Use the original request ID to resume an upload.
- Use `candidateResource` from `chipsim_benchmark_prepare` to read the frozen
  baseline. The resource works through both resource APIs.
- Read `comparison` and `changes` in release discovery. A changed task graph
  blocks packaging. Policy-only changes re-evaluate verified evidence and may
  require a new package. Inspect the structured requirement, proof and timing
  fields before reporting readiness.

Start with [AGENT_CONNECTIONS.md](AGENT_CONNECTIONS.md) for CLI/native/MCP
selection and a client process descriptor. MCP exposes the workbench family
listed by tools/list, not all CLI families. Native tools use the packaged Node
CLI and require no MCP SDK.

The standalone CLI remains dependency-free. Install the optional, separately
locked official MCP SDK package from the ChipSim installation:

```sh
npm ci --prefix extensions/mcp
chipsim mcp --project /absolute/project/directory
```

Configure an MCP client to launch `chipsim` with arguments
`["mcp", "--project", "/absolute/project/directory"]`. Standard output is reserved
for the SDK's stdio protocol. Diagnostic errors use stderr. Use
`--project DIRECTORY` for one explicit root or `--workspace FILE` for multiple
registered roots. A project directory may initially be empty. This is a local
trusted development service:
authored task commands execute with the user's permissions. Root-bound file tools
are not a sandbox for HDL tools or arbitrary declared task commands.

The official SDK negotiates the supported protocol version. No HTTP listener,
model provider, telemetry or agent-client configuration is installed. The MCP
transport uses the same bounded JSON schemas and services as:

```sh
chipsim workbench tools
chipsim workbench project --project .
chipsim workbench file_read --project . --input '{"path":"engine.sv"}'
```

For larger CLI arguments, `--input -` reads UTF-8 JSON from stdin, bounded to
8 MiB before normal schema/file limits. Native workbench tools use this route
automatically so valid 1 MiB file writes are not limited by argv size.

Native Pi/prime-agent extensions expose `chipsim_workbench_TOOL` with the same
schemas plus an explicit `project`; `chipsim_command` also accepts this family.
`chipsim://guide/connections` covers setup, `chipsim://guide/workbench` is this guide and `chipsim://schema/tools` describes the shared schemas with unprefixed workbench names. MCP `tools/list` gives the actual `chipsim_` tool names and schemas. Additional agent guides are listed under `chipsim://docs/NAME.md`,
from the same inventory as installed help and prepared-project copies.
Resource discovery also lists the detailed design/HDL/debug/physical
guides and all ten programmable starter files (including README) under
`chipsim://examples/programmable/FILE`. Read those resources to bootstrap a
project entirely through MCP; recipe details use
`chipsim://guide/recipes?topic=rtl`. Project file/evidence resources support `candidate`, `offset`, `limit`.

Hosts that expose tools without resource APIs can call
`chipsim_resource_read({uri: "chipsim://guide/connections"})`, then read
`chipsim://guide/workbench`. It returns `{uri, mimeType, text}` in the normal
workbench result envelope and uses the same resource allowlist and bounds.
Put candidate and paging parameters in project resource URIs. Native stage artifact URIs may also carry `benchmarkJob`. Read `candidateResource` when benchmark preparation returns it. Resource reads are scoped to this server.

## Check a known project or frozen source set

Call `chipsim_project_preflight` before editing or running a known design. Pass
one or more of `expectedRoot`, `expectedId`, `expectedRevision`, and
`expectedFiles`, using values from your intended project or an independent
frozen manifest. Do not copy the expected hashes from the connection you are
checking.

```javascript
chipsim_project_preflight({
  expectedRoot: "/absolute/frozen-project",
  expectedFiles: [{ path: "rtl/top.sv", sha256: expectedTopSha256 }],
});
```

- `expectedRoot` compares the exact canonical directory bound at server startup.
  It is **not** a selector. On `PROJECT_ROOT_MISMATCH`, use a separately named
  connection launched with `chipsim mcp --project /absolute/frozen-project`. The
  original connection is neither changed nor redirected.
- `expectedId` checks the ID from valid design and lock manifests. Missing or
  invalid manifests make the ID unavailable. Omit this assertion for a raw
  source directory. `expectedRevision` checks the ChipSim digest reported by
  `chipsim_project`, not a Git commit hash.
- `expectedFiles` takes 1–64 unique project-relative paths (up to 1024 characters
  each) with lowercase SHA-256 digests. Include the top-level module and every
  required source. If a revision is requested, hashes come from the same revision
  scan. Otherwise only those files are read using the 1 MiB UTF-8 file limit.
  `PROJECT_SOURCE_MISMATCH` reports `match`, `changed`, or `missing` for each path
  under `error.details.files`. Unsafe paths and unreadable files fail the call.
- To check a candidate, pass its `candidate` ID. The bound `root` is still the
  parent connection; `activeRoot` is the selected candidate directory. Use the
  same candidate on follow-up calls.

The tool also works as `chipsim workbench project_preflight --project DIRECTORY`
with `--input JSON` or `--input -`. It creates no snapshot or job. A match is
source provenance for the requested scope, not behavioral verification or a
lock against subsequent edits. Inspect the captured plan or run inputs before
claiming that a job used those bytes.

## Find the right tool

Use the `chipsim_` prefixes for the operations in this table. The live inventory determines what's available, including `environment_check`, `candidate_list`, `candidate_diff`, `candidate_apply` and `evidence_import`. Check `tools/list` when reconnecting to a different installation.

| Need | Operations |
| --- | --- |
| Inspect project, frozen inputs and tool prerequisites | `project`, `project_preflight`, `environment_check`, `workflow_status`, `resource_read` |
| Plan a digital chip deliverable | `workflow_plan`, then its stage resources under `chipsim://guide/lifecycle` |
| Find, read and edit project text | `file_list`, `file_read`, `file_search`, `file_write`, `revision` |
| Work in a candidate and apply a reviewed change | `candidate_create`, `candidate_list`, `candidate_diff`, `candidate_apply` |
| Plan and run a design target | `validate`, `plan`, `job_start`, `job_status`, `job_logs`, `job_cancel`, `job_retry`, `checks` |
| Run one frozen benchmark measurement | `benchmark_prepare`, `benchmark_start`, `benchmark_result` |
| Inspect or transfer evidence | `artifacts`, `artifact_read`, `evidence`, `compare`, `export`, `evidence_import` |
| Inspect captured hardware, waveforms or source | `hardware`, `trace`, `source`, `differences`, `snapshot` |
| Prepare or deliver a pinned manufacturing project | `manufacturing_profiles`, `environment_setup`, `project_bootstrap`, `release_status`, `release_package` |

Read successful results from `structuredContent` where the client exposes it. Some tools-only clients return the decoded object directly. Other clients expose the equivalent JSON text content. Read `ok` and then `result` or `error.code` and `error.message`. MCP reports `isError` when `ok` is false. For `EDIT_CONFLICT`, reread and reconcile the edit. For `REQUEST_CONFLICT`, distinguish recovery of the existing action from a genuinely new request.

For `benchmark_result`, `BENCHMARK_PENDING` means the original job is still running; poll it. A `CANDIDATE_HASH_MISMATCH` on `benchmark_start` will not resolve by retrying. A failed benchmark job can still have a verified diagnostic report. Read the returned `artifact` without `benchmarkJob` for the full outer report; use `evidence.benchmarkJob` with a native stage artifact from `formal.diagnostics`. Do not treat diagnostics (`measured: false`, `score: null`) as a scored design. See [EVOLUTION.md](EVOLUTION.md#score-a-candidate-over-mcp).

## Agent loop

1. Discover `chipsim_project`, list/search/read files. Build `chipsim.design.json`
   and `chipsim.lock.json` using file tools if absent; `design guide` documents
   adapters. Create an isolated candidate before changing several files.
2. Use `chipsim_file_write` with the SHA-256 from a read. `expectedHash: null`
   means create only. Conflicts return `EDIT_CONFLICT`; read again before retrying.
   Writes atomically replace one file. Invalid drafts remain available. Candidate
   copies have their own jobs/evidence; pass their ID on every relevant call.
3. Validate a target and use `plan` to inspect captured inputs and tool identities when needed. The plan probes configured tools. Start the target with a unique `requestId`.
   A repeated request ID with the same target/options returns the same job even
   after reconnect and source edits, including missing or invalid design/lock
   drafts. Only new request IDs validate the current manifests. Different
   parameters still return `REQUEST_CONFLICT` while drafts are invalid.
   Use a new ID for a new run; `job_retry` reuses the original snapshot explicitly.
4. Poll status and byte-cursor logs. Call `job_status` with exactly one of `job` or `requestId`. Pass the same `candidate` if the job was created in a candidate. A request lookup that returns `state: "unknown"` has no recorded binding in this scope. Recover a lost submission by replaying the same arguments and ID. Pass the returned log cursor as the next `offset`. Accepted, executing, process completion,
   simulation, capture and target readiness are separate facts. Bounded waiting or
   disconnecting never cancels a job. `job_cancel` explicitly stops owned processes.
5. Inspect actual checks and verified artifacts, including failures, partial
   captures and unsupported/inconclusive results. Artifact IDs link source,
   hierarchy, connections, events, assertions, trace values and reports.
6. Repair text, rerun, compare and export verified run evidence. Keep independent
   tests and declared constraints fixed. A failure is evidence, not permission to
   weaken acceptance criteria. Export includes captured sources/configuration,
   tool/dependency identities and native outputs; install those tools to reproduce.

For a selected run, read `checks.ready` as a verdict on that target, not on the whole project. `requirementCoverage` summarizes the declarations and evidence policy captured **for that run**: `covered` and `unverified` list requirement IDs. A declared ID needs applicable evidence rules and verified passing evidence for each; a waiver is not proof. For example, `ready: true` with `requirementCoverage.status: "unverified"` means the target passed but no declared requirement was demonstrated. `not-declared` is not a verification pass, and `unavailable` means no usable captured run. Inspect `requirementResults` and `comparison` separately when evaluating current policy.

For example, use these arguments for an explicitly authorized run when `project` lists a target named `simulation`. Replace the example request ID with a unique value for this run. If working in an isolated candidate, include the same `candidate` ID from inspection through evidence retrieval.

| MCP tool | Arguments and value to retain |
| --- | --- |
| `chipsim_environment_check` (when listed) | `{"target":"simulation"}` to inspect prerequisites. |
| `chipsim_validate` | `{"target":"simulation"}` to check the manifest and inputs. |
| `chipsim_job_start` | `{"target":"simulation","requestId":"run-counter-01"}`. Save the returned job `id`. |
| `chipsim_job_status` | `{"requestId":"run-counter-01","waitMs":1000}` or `{"job":"JOB_UUID"}`. Save the returned `run` when published. |
| `chipsim_checks` | `{"target":"simulation","run":"RUN_SHA256"}`. Check `ready`, the source comparison and each required verdict. |
| `chipsim_artifacts` | `{"run":"RUN_SHA256"}`. Follow a selected artifact ID through `chipsim_evidence` or `chipsim_artifact_read`. |

Files are UTF-8, at most 1 MiB, with 32,768-code-point response pages; text offsets count
Unicode code points. Search is literal, returning lines, hashes and skipped-file
counts. Lists/graphs/events use offset pagination (maximum 200 items). Responses
are bounded to 512 KiB. Symlinks, traversal and internal store/dependency edits are
rejected. Content hashes and cooperating-client locks prevent lost updates; an
external editor must coordinate with an in-progress write. If a process dies
while holding a mutation lock, `PROJECT_BUSY` reports its owner and path. Confirm the recorded owner is dead and all cooperating clients have stopped before explicitly removing a stale lock. Candidate edits are isolated files, not an atomic multi-file edit of the
original root. Select a candidate directory for continued development.

Benchmark evaluation uses the same managed jobs and supports recovery by request ID. See [standalone benchmarking and durable search](EVOLUTION.md#standalone-benchmarking-and-durable-search) for capture, measurement and report inspection.

To read a native report or waveform through the same MCP connection, pass the returned `evidence.benchmarkJob` to `chipsim_artifacts` with the stage run ID. Pass that same `benchmarkJob` to `chipsim_artifact_read` with the selected artifact ID. The server verifies the outer job and its captured stage evidence before opening the stage workspace.

## Linked inspection

`chipsim_hardware` returns real elaborated RTL or Yosys module definitions, not
inferred circuitry from arbitrary source text. Objects and edges keep artifact-
local IDs. Queries include child objects, literal signal search, connections,
fanin and fanout. Yosys cells/ports/buses retain their native type/direction and
source attributes; a module definition is not an elaborated instance hierarchy.
Open Yosys JSON through `chipsim --netlist YOSYS.json` or a verified netlist
artifact in the project panel. Static inspection keeps the prior experiment
hidden and unchanged: simulation/view/edit/export shortcuts cannot operate it,
and the HDL menu does not offer comparison of that hidden trace.
Use Tab for project views, `m` to select a model, or `H`/`d` to load other data.
Waveforms only expose recorded signals. None of these views invent next-state
logic or classify every variable as storage. Existing connected-circuit contracts
remain the explicit supported route for hypothetical state evaluation.

`chipsim_trace` retains exact time, scheduler order, X/Z and capture status. Static
writers and observed process events are distinct. `chipsim_source` reads captured
source bytes and reports current-file freshness where a path can be resolved.
For managed HDL artifacts, `currentPath` is relative to the design root and comes
from the captured task's HDL manifest directory and consumed input inventory.
Nested projects therefore check their actual source, even if the live manifest
is now an invalid draft. Missing, generated or unmapped inputs retain unknown
freshness; a same-named root file is not substituted.
Source changes never replace a recording or move its cursor. `checks` reports
stale target evidence; validate/run/open through the project panel to refresh.

`chipsim_snapshot` returns the same terminal rendering as:

```sh
chipsim --hdl-debug RUN/debug.json --view schematic --at-event 3
```

Tab reaches Schematic; j/k selects objects, Enter opens linked details, F2 changes
panes, J/N changes the shared event cursor. Graph truncation is explicit. Both
80×24 and 120×40 layouts are supported. Physical layout artifacts remain native
files for KLayout; the terminal diagram makes no physical placement claim.

## Programmable fixture

`examples/workbench/programmable` is an original four-word hardware fixture with
add and XOR control programs. Its finite `program-image` adapter reads explicit
`chipsim-program-contract` and `chipsim-program` v1 JSON. It validates opcode and
operand widths, memory depth, consecutive issue cycles, instruction duration and
finite resource occupancy. It emits `out/program.hex` and typed diagnostics in
`out/program-validation.json`; it never rewrites hardware, inserts waits or
reorders instructions. Resource reservation work is bounded to one million.
These contract checks do not prove the hardware obeys the contract.

```sh
chipsim design run --project examples/workbench/programmable --target simulation --wait
chipsim design run --project examples/workbench/programmable --target synthesis --wait
```

The default simulation uses optional native debug tools. A failed program
validation gates the downstream simulator. Replace `program.json` with the second
program to exercise the same hardware with a different control image. Real HDL
assertions remain an independent acceptance condition. A Yosys synthesis target
produces inspectable netlist JSON; generic cell counts are not physical PPA.
Run comparisons calculate numeric deltas only for matching explicit, nonempty
reported contexts, scopes, metric fields and units. Missing/null/empty contexts
leave `comparable: false` and `delta: null`, while retaining both observed values.

## Physical flow and verification

See [Tiny Tapeout integration](TINYTAPEOUT.md) for the pinned native physical flow,
precheck and evidence boundaries. No challenge-specific private HDL or decision
documents are copied into this repository, and no template size is silently
changed. Measured quantities retain their names, units and scope; there is no
invented competition score or automatically selected architecture.

Implementation: `src/workbench/`, `extensions/mcp/`, shared `src/design/` services,
and `src/tui/schematic.js`. `npm run test:mcp` uses the official SDK client to
create/edit/run/inspect/repair/reproduce a design solely through MCP, including
reconnection, concurrent clients, cancellation, synthesis and two control images.
`test/workbench.test.js` covers CAS conflicts, root bounds, source freshness,
partial/corrupt evidence, graph identity and both terminal sizes.

## Manufacturing development and delivery

[Manufacturing](MANUFACTURING.md) describes `manufacturing_profiles`, explicit
managed `environment_setup`, `project_bootstrap`, `release_status` and
`release_package`. Setup works before design manifests exist and uses the same
job lifecycle. `artifact_read` returns base64 byte chunks, chunk SHA-256, full
payload SHA-256 and the next byte offset (maximum 65,536 bytes per chunk).
Only verified artifact IDs can be read; it does not open arbitrary host paths.
Ordinary evidence export retains its existing meaning. A manufacturing package
requires the selected profile's minimum checks and complete native files.

## Guided workflow and resumable client

Use `workflow_plan` to select stages for the requested deliverable. For example,
`chipsim_workflow_plan({goal:"tapeout",profile:"tinytapeout-ihp-v1"})` guides a
local submission archive, including the required profile and release evidence.
If `bootstrapRecovery` is present, recover the original `project_bootstrap`
request from the journal using its original parameters. Choose a new request ID
for a genuinely new submission. [Digital chip lifecycle](CHIP_LIFECYCLE.md)

`workflow_status` inspects persisted jobs, the bound project/candidate, release
blockers and suggested explicit actions. It does not start jobs or repair locks.
YAML metadata requiring a configured parser is deferred to an explicit
`release_status` call; workflow discovery does not execute that parser.
`project` reports `serverVersion` and `toolInventorySha256` to diagnose a stale
connection. Existing clients retain their existing fields and tools.

Create an empty project directory before preparation; bootstrap preserves existing
files. Install `extensions/mcp` dependencies and run `node extensions/mcp/workflow.mjs
--help` for the official SDK helper. Use `prepare --project DIR --profile ID
--metadata FILE --state JOURNAL`, `run --project DIR --target TARGET --state
JOURNAL`, `deliver --project DIR --run RUN --out DIR --state JOURNAL`, or
`resume --state JOURNAL`. Each operation uses a new journal outside design
inputs. Preparation explicitly installs the pinned dependencies. Journals retain
request identities before submission; replay never silently starts a replacement
run. Downloads verify chunk and whole-file hashes, including existing partial
bytes. Destination conflicts stop the operation. Ctrl-C requests cancellation;
unexpected disconnection leaves jobs durable. Failed jobs require explicit retry.
New helper journals capture the selected manufacturing cache and replay it even
if the client's current environment changes. Journals also retain per-generation
log cursors, bounded log tails and verified download byte progress. Root device
and inode identities reject a project directory replaced at the same path.

`project_bootstrap` accepts an optional `requestId`. A durable receipt records the
intended file inventory before installation. Repeating the same request checks
all existing owned files and installs missing whole top-level destinations after
an interrupted bootstrap. Edited files, extra captured files, altered templates or changed
request parameters stop reconciliation. Calls without a request ID retain the
create-only contract. The official helper supplies a persistent bootstrap request
ID and therefore reconciles a lost server response on resume. A server killed while
owning the project mutation lock leaves that lock intact. Confirm its reported
owner is dead and all project clients are stopped before explicitly removing it;
resume then verifies the receipt. The helper never steals that lock.
Legacy journals that lack that identity still require explicit inspection. A dead helper's exclusive journal lock must be removed only after
confirming no client owns it; locks are never silently stolen.

Native failures retain bounded current-task log excerpts, source locations when
reported, exit status and report diagnostics. An unfinished xUnit report does
not hide a simulator assertion or become a passing test. Unknown test identity
remains null. Historical evidence lacking new diagnostic fields remains readable.

Workflow stages distinguish profile selection, bootstrap, bootstrap recovery,
active jobs, failures, implementation/verification, release, packaging and ready
delivery. Suggested calls retain explicit request IDs and metadata requirements;
inspection never executes configured tools or mutates orphan job state.

Structured diagnostics use an explicit recorded failing case when available,
list multiple failed cases, and leave unknown attribution null. Both native
process failures and zero-exit reports containing failures remain nonpassing.

## Readiness and handoff between clients

`checks` and `release_status` compare the captured target's full execution graph with the current graph. Inspect `comparison` for captured and current graph and policy digests and `changes` for the affected tasks. An added independent task requires a passing run of the changed target. A change confined to the target policy can reuse captured checks that satisfy the new policy. A completed simulation-only project reaches the terminal `verified` stage.

Use `environment_check` before selecting a target or starting manufacturing setup. Its observer section describes locally installed debug capabilities. Supplying a target inspects its executable paths without running configured version commands. A profile cache reported present still needs the ordinary pinned setup verification.

Use `candidate_create` with a stable `requestId` to recover the same candidate after a lost reply. A candidate selector on creation identifies its parent. `candidate_list` accepts a request ID and pagination. `resource_read` inherits an explicit candidate for project URIs and reports a conflict if the URI names a different candidate. `benchmark_prepare` provides a read-only `candidateResource` and the SHA-256 of the captured baseline.

1. Read `candidate_diff` for the candidate's base revision, current revision and changed file digests. Page through all changes and read candidate file contents as needed.
2. Send `candidate_apply` with `candidate`, `expectedRevision` equal to the base, and `expectedCandidateRevision` equal to the reviewed revision. The destination is the candidate's original parent. A conflicting edit returns `EDIT_CONFLICT`. Accepted changes have a recovery receipt in the destination until its revision matches the selected candidate.
3. To deliver manufacturing evidence to a second project, read the package job's `evidence.zip` with `artifact_read` and pass each chunk's `offset` and base64 `data` to the receiving project's `evidence_import`. Use the same `requestId`, whole-file `sha256` and total `bytes` throughout. Omit data to query the next offset after a reconnect. Use `finish:true` on the final chunk. The receiver validates the ZIP and its complete evidence closure before publishing its root. Verify the returned ID with `evidence`.

## Reviewed Lean evidence in a manufacturing run

Use the LeanHardware profile to bind reviewed requirements, a generated LeanSpec relation and an imported RTL refinement proof to a manufacturing release. Start the ordinary `proof` or `release` target, inspect the run-scoped `lean-refinement` check and its per-requirement evidence, and use the native release tools for packaging. See the [LeanHardware workflow](LEANHARDWARE.md) for the supported interface, evidence, toolchain and two runnable pilots.

## Connect to several projects

Use `chipsim mcp --workspace /absolute/path/to/workspace.json` for one
connection to several project directories. The host provides the workspace
file. Entries resolve beside that file unless given as absolute paths.

```json
{
  "format": "chipsim-workspace",
  "version": 1,
  "roots": ["/home/me/designs"],
  "projects": {
    "counter": "/home/me/designs/counter",
    "fifo": "/home/me/designs/fifo"
  }
}
```

Call `chipsim_workspace_projects` for the handles and connection identity.
Pass `project` on each project operation. For example, call
`chipsim_project({"project":"fifo"})` and confirm the resulting root and
runtime fingerprint. Project resource URIs carry `?project=fifo`. Job IDs,
request IDs, candidate IDs and artifact IDs resolve inside the selected
project. Workspace directories must exist within the approved roots, use
canonical paths without symlinks, and be disjoint. Start the server again
after editing its workspace file. Use `chipsim workbench tools --workspace`
to compare the workspace inventory digest. Use
`chipsim workbench TOOL --workspace FILE --input JSON` for the same operations
from a shell. Single-project mode continues to use `--project DIRECTORY`.

## Review a target and check project acceptance

1. Call `plan` for the desired target. Include any reviewed source pins in
   `expectedFiles`. Each pin must appear in the captured task graph with the
   expected digest. A matching file elsewhere in the directory is insufficient.
2. Review the captured task definitions, inputs, tool identities and
   dependencies. Send its plan ID as `expectedPlan` in `job_start`. ChipSim
   captures the current plan under the project lock and rejects a mismatch
   before accepting the job. Replay an accepted request with the same
   arguments to recover it.
3. Poll `workflow_progress` for saved job state. This query skips freshness
   checks. Use `checks` for the chosen target or `project_acceptance` for the
   current design's configured `acceptanceTarget`. The latter requires a
   reviewed plan, a currently passing run and evidence for every declared
   requirement. For quick development, `job_start` also accepts requests
   without a reviewed plan. A passing quick target is reported as
   `target-passed` in `workflow_status`.

The programmable example has separate quick simulation and two-program
acceptance targets. Acceptance uses the same RTL and testbench for ADD and
XOR, with one required simulation result from each program.

## Find designs and attach tools

Use `repository_catalog` to search bundled starters, public repositories and
tool profiles. Executable paths report availability. Use `workspace_scan`
with a zero-based approved root index to find local repositories and known
manifests. Use `repository_scan` for a selected project. `github_search`
sends an explicit query to the GitHub repository search API.

To import, select a registered empty project directory and pass an exact
40-character commit and the GitHub `owner/repository` to `project_import`.
The operation keeps the Git checkout and import receipt. Review the checked
out source, build files and profiles, then explicitly enable execution using
`project_enable_imported_tools` with the imported commit. Repositories with
symlinks or submodules need a separate local preparation step. For generic
RTL projects, `project_init` creates editable design and lock manifests. Use
the local scan and input recipes to choose source order, top, constraints
and independent tests before running.

Use the existing `command` adapter for programs that take an argument
array. Use `mcp-stdio` for a local server. Set the executable, argument array
and any environment overrides in a tool profile. Declare the server inputs
and the finite list of tool calls in the task options. The transcript and
text or structured results are available as evidence. An `mcp` check
means the specified text-protocol calls completed successfully. Engineering
checks must interpret their outputs or use a specialized adapter.

## Select industry evidence requirements

A project may include `chipsim.standards.json`. For example, the following
profile uses two project requirements as evidence for the research template.

```json
{
  "format": "chipsim-standards",
  "version": 1,
  "profiles": [{
    "id": "research",
    "mode": "advisory",
    "requirements": {
      "reproducibility": ["REP-1"],
      "experiment-verification": ["TEST-1"]
    }
  }]
}
```

Use `standards_status` to list the built-in templates and inspect the mapping.
Choose disabled, advisory or enforced per profile. Enforced gaps block project
acceptance and manufacturing packaging. Define an array of obligation IDs for
a custom profile. The templates organize evidence under user-selected
engineering objectives. Refer to the applicable source standards and
qualified reviewers for product-specific interpretations and signoff.

## Run a configured sequence

Define the sequence in `chipsim.workflow.json`.

```json
{
  "format": "chipsim-workflow",
  "version": 1,
  "stages": [
    {"id":"scope","kind":"decision","prompt":"Record the agreed test scope"},
    {"id":"check","kind":"target","target":"acceptance"},
    {"id":"review","kind":"acceptance"},
    {"id":"handoff","kind":"handoff","prompt":"Record the delivery receipt"}
  ]
}
```

Call `workflow_start` with a stable request ID. Use `workflow_resume` with
its `workflow` ID to advance. For target stages supply the reviewed
`expectedPlan`. For a setup stage name its manufacturing `profile` and
supply `setup: true` when ready to run it. A decision, edit or handoff stage
needs a nonempty local record with its path and SHA-256. A package stage
requires a preceding acceptance stage and completed release target. A
workflow stores stage outcomes and job requests, so a new connection can
call `workflow_run_status` and resume the same run. Inspect failed jobs
before using `retry: true` with the required updated approval.

A workflow can add a catalog `goal`, up to 32 short `assumptions`, and
`maxLaunches` from 1 through 128. Each stage may name its `lifecycle` ID
to retain the playbook and catalog dependencies. The configured steps
execute in order. Record reviewed requirements with a decision stage.
A launch reservation consumes budget once, including retries with new
request IDs. Polls and replayed requests reuse the reservation. Cancel a
denied workflow explicitly. Changing the definition requires a new review.

`workflow_run_status` reports `reopen` when a completed record, target,
acceptance or archive fails revalidation. Resume reconciles active work
and pauses for fresh approvals at the first affected step. Later steps
are also reopened. The latest four superseded checkpoints per step remain
in its history. A completed local package exposes artifact IDs and digests.
Submission and external test decisions stay with the owner.

## Inspect archived evidence and replay mapped netlists

Start with workspace discovery and preflight against independent root, revision and file pins. Use `inspect_recorded` when the evidence was collected by an earlier run.

1. Call `input_bind` with a stable `requestId`, a logical relative `path`, `kind`, an independently pinned `sha256` and `bytes`. Supply `artifact` to bind a captured producer artifact in the selected project. Otherwise supply `original` identifying the originating run and file, then stream base64 `data` in chunks of at most 64 KiB with `offset` and optional `chunkSha256`. Omit data to query the durable offset and set `finish: true` when all bytes are present. For mapped Verilog also include `top`. ChipSim checks the module declaration in netlists up to 64 MiB. Other uploads support up to 2 GiB. The logical path is metadata.
2. Pass the returned binding IDs to `inspect_recorded` as `netlist`, `log`, `reports` or `waveform`. For a VCD window set the fully qualified `scope` or `signals`, and decimal `start` and `end` in the captured timebase. The response includes recorded changes, preceding values when available, and the last recorded timestamp. Same-timestamp changes reflect the final dump values. X and Z stay distinct and unavailable signals stay null. For a log-only record, pass the documented `missingTraceReason`. FST stays downloadable and returns an unsupported-reader status. A VCD alone cannot certify capture completeness or identify simulator sample regions.
3. Retrieve bindings and archives using `artifact_read`. Verify each `chunkSha256` and the overall digest. `evidence_bundle` packages the verified closure of a run or binding as an evidence ZIP, with a 256 MiB payload budget and Python 3. Use `evidence_import` to inspect it on another compatible installation. Uploaded inputs identify their original evidence and remain outside the managed run list.

For a new approved functional replay, declare a `gate-replay` task with a pinned mapped-netlist `inputBindings` entry and a harness/cell source inventory. Review `plan` and then start with `expectedPlan`, the operator-granted `requestId` and `reuse: false`. Gate replay automatically requires a one-shot grant. Other scored targets can declare `approval: "one-shot"`. Use the target's approved case list and `replay-assessment` check. Inspect the actual case subset and waveform witnesses after a failure. [Design manifest and grant format](DESIGN.md#functional-gate-replay-and-recorded-witnesses)

For program-image assembly, offline wire fixtures and edge measurements, use the [declared design adapters](DESIGN.md#image-and-wire-fixtures). A qualified project must provide independent protocol peers, decoder expectations and any sealed evaluator or timed-simulation backend.
