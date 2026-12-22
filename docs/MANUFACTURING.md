# Develop and deliver a digital chip through MCP

The first manufacturing profile is `tinytapeout-ihp-v1`, an explicitly pinned
Tiny Tapeout IHP digital flow. It passed the complete cold-cache MCP acceptance
workflow, including retrieval and extracted-archive precheck. The recorded
profile digest, runtime identity, run IDs, check IDs and archive hashes are in
[the native acceptance record](manufacturing-acceptance.json). New or changed
profiles remain `candidate` until matching native acceptance is recorded. Each
project must independently satisfy its release checks; manufacturer acceptance
remains external.

## Agent workflow

Confirm the intended root and tool inventory with `chipsim_project` and the live tool list. Call `chipsim_workflow_plan({goal:"tapeout"})` for a local submission archive or select `lifecycle` to include fabrication, packaging, and silicon-validation handoffs. Read `chipsim://guide/lifecycle` through `chipsim_resource_read`, or find the installed guide under `chipsim agent help` → `connections.lifecycle.documentation`. Those routes also work from a manufacturing project that carries a copy of this guide.

Use `workflow_status` for persisted jobs, recovery, and release state. Operation names below take a `chipsim_` prefix over MCP. Use `environment_check` to inspect tools and the profile cache. Setup is a separate explicit action. If the planner reports `bootstrapRecovery`, replay the original bootstrap parameters and request ID from the journal. [Digital chip lifecycle](CHIP_LIFECYCLE.md)

1. Read `manufacturing_profiles` and the selected profile's prerequisites.
   `environment_setup({profile, requestId})` explicitly downloads its pinned
   external tools, container and public PDK to a user cache. Read job status and
   logs; keep its successful run ID. Cached source trees are verified against
   pinned archives. Installed Python versions and wheel-file hashes are checked;
   incomplete or altered managed virtual environments are rebuilt from the locks. The host needs Linux x86-64, Node 22.13+,
   Python 3.11 or 3.12 with venv, and a working Docker engine. Set
   `CHIPSIM_MANUFACTURING_CACHE` before starting the MCP server to select its cache.
2. Capture the requested behavior, reset semantics, inputs/outputs, clock rate,
   tile size, independent acceptance expectations, author and license. Use
   `project_bootstrap` with the environment run, profile and explicit metadata.
   Existing project files are preserved. The initial testbench deliberately fails
   until the agent implements independently justified tests and hardware.
3. Edit requirements, RTL, `test/tb.sv`, `acceptance.json` and documentation using
   the normal CAS file tools. The testbench top is `tb`; it must assert expected
   hardware behavior and write `results.xml` containing exactly the nonempty
   named cases declared by `acceptance.json`. Emit a report only after each
   corresponding test executed. A simulator exit code alone cannot pass.
4. Run `simulation`, inspect failures/logs/waveforms, and repair the design while
   preserving the independent tests and declared constraints. Add project SBY/EQY
   tasks for requested proofs; all declared proof tasks must gate release.
5. Capture the `release` target with `plan`, review its inputs and task graph,
   then submit the ID as `expectedPlan` in `job_start`. The graph performs RTL tests,
   synthesis, physical hardening, native precheck and gate-level tests. The gate
   test uses the same testbench, the actual produced netlist and pinned PDK cell
   models. Native timing, DRC and LVS outcomes retain their limited scopes.
6. Query `release_status` for the selected run. Missing, skipped, stale,
   inconclusive, corrupted or failed mandatory evidence blocks packaging.
7. Start `release_package({run, requestId})`, then inspect its ordinary managed
   job and artifacts. Retrieve `submission.zip`, checksums, manifest and companion
   evidence using `artifact_read` in bounded byte chunks. Check each chunk hash
   and the complete archive hash after reassembly.

The package is a local deliverable validated against its pinned profile.
Submitting it to a shuttle, paying for fabrication and manufacturer acceptance
remain external actions. Native physical files can be viewed with KLayout;
ChipSim's interactive frontend remains the terminal.

## Verification and implementation

Run `npm run test:mcp:installed -- --native` to install a tarball, run OpenSTA on a mapped netlist through the installed MCP server, and run the complete native IHP acceptance test through that same installation. Set `CHIPSIM_TEST_LEANHARDWARE=1` and configure the [pinned LeanHardware toolchain](LEANHARDWARE.md) to exercise failed proof, fresh release replay, and per-requirement theorem and RTL/gate case evidence. The suite prints the installed server and retains the native acceptance record and retrieved archive in its temporary test project.

`npm run test:manufacturing` uses the official MCP client to start from an empty
project and, by default, an empty managed cache. It installs real pinned
prerequisites, demonstrates a failing independent test, repairs the RTL, hardens
an original counter/XOR design, checks the produced netlist and retrieves its
ZIP through MCP. It also cancels a concurrent setup, checks policy weakening and
declared-proof blockers, and reruns native precheck on the extracted archive.
It requires network access and substantial disk/time for the
container and PDK; missing host prerequisites fail acceptance. Artifacts and logs
are retained at the printed temporary project directory. An explicit
`CHIPSIM_MANUFACTURING_CACHE` selects a reusable cache instead of a cold install.

Fast regression cases in `test/manufacturing.test.js` cover discovery before
manifests, metadata bounds, binary reconstruction and tampering, exact test-case
coverage, source spelling, and pre-manifest durable request replay. A profile is described as supported only after this native suite establishes
its complete delivery workflow. Acceptance metadata changes do not alter the
execution contract or waive any project release checks.

Shared services live in `src/manufacturing/`. Setup and packaging build immutable
plans for the ordinary design worker. `tinytapeout-verify` executes the pinned
container's simulator and synthesizer and parses actual xUnit cases; the existing
`tinytapeout` adapter supplies physical layout/precheck evidence. No provider or
agent turns are started by ChipSim.

## Acceptance freshness and verification detail

Profile discovery compares the acceptance profile digest, runtime source hash,
platform and architecture. Mismatches expose reasons and report `candidate`;
candidate profiles remain executable for native validation. Node version remains
recorded provenance, subject to the installation's supported engine range.

`release_status.verification` preserves individual check scopes, assumptions,
reported contexts (including timing corners), test cases and evidence IDs.
Undeclared proofs are represented by an empty proof list. Analog behavior,
requirement completeness and manufacturer acceptance remain unverified.
Optional `acceptance.json.requirements` maps existing `engineering.requirements`
IDs to arrays of declared case names. Unknown IDs/cases reject release; unmapped
requirements are reported without inventing a completeness score or changing
legacy projects' minimum policy.

`npm run test:manufacturing:matrix` runs counter/XOR, power controller, four-entry
eight-bit FIFO and synchronous 8N1 UART transmitter fixtures. Every fixture runs
an intentional RTL defect against fixed tests, then actual RTL/gate tests,
physical checks, packaging and verified archive retrieval. Default execution
uses a new cache for the first design and shares it with subsequent designs.
`CHIPSIM_MANUFACTURING_CACHE` explicitly selects a warm cache. Retained
`acceptance-record.json` files identify actual runs; they do not automatically
promote a profile. Update native acceptance only after the final runtime passes.

The matrix also exercises source/policy/locked-dependency mutations during
packaging, a source edit after final checksum creation, cancellation while
packaging, and actual owned-container cleanup with an unrelated container kept
running. Test-only preload barriers make these boundaries deterministic and are
never loaded by ordinary product commands. `CHIPSIM_TEST_MANUFACTURING_RACES=1`
enables these scenarios for the single-counter `test:manufacturing` runner too.
The matrix additionally runs native bootstrap server-crash recovery in both
partial-install and lost-reply cases. Package freshness is checked again after
all archive and checksum work, immediately before returning the deliverable.

## Project evidence requirements

A target can opt in to `evidencePolicy`. Each entry refers to a declared engineering requirement. RTL and gate rules use the case names linked by `acceptance.json`. Formal rules name the task, proof kind and optionally a property from the executed model. A BMC rule may also require a minimum depth. Timing rules name a clock that must appear in the native clock and timed path-group reports across all recorded corners. Missing coverage stays unknown and blocks a requirement that needs it.

```json
{
  "evidencePolicy": [
    {"id":"COUNTER-WRAP","kind":"rtl"},
    {"id":"COUNTER-WRAP","kind":"gate"},
    {"id":"RESET","kind":"bmc","task":"resetProof","minDepth":16},
    {"id":"CLOCK","kind":"timing","clock":"clk"}
  ]
}
```

Supported kinds are `rtl`, `gate`, `bmc`, `prove`, `cover`, `equivalence`, `lean-refinement` and `timing`. A `lean-refinement` rule names the proof task and an approved requirement ID that its replay report covers. A project waiver is a nonempty `waiver` reason on a rule. Release status lists the rule, matching check or missing evidence, and any waiver. The pinned manufacturing profile always enforces its own minimum checks. Submission manifests include the captured and evaluated policy digests.

## Optional Lean proof gate

Use the LeanHardware profile to bind reviewed requirements, a generated LeanSpec relation and an imported RTL refinement proof to a manufacturing release. Start the ordinary `proof` or `release` target, inspect the run-scoped `lean-refinement` check and its per-requirement evidence, and use the native release tools for packaging. See the [LeanHardware workflow](LEANHARDWARE.md) for the supported interface, evidence, toolchain and two runnable pilots.

For repeated job polling use `job_status` or `workflow_progress`.
Full planning, freshness and packaging checks read the pinned PDK,
toolchain and evidence. Allow several minutes per full check on a large
project. Configure the MCP client's request timeout for those operations,
or call the equivalent `chipsim workbench` command from a shell.
