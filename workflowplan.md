# ChipSim workflow plan after commit review

This is the earlier planner design review. For the current implementation,
see the [agent harness results](docs/AGENT_HARNESS_PLAN.md#local-results)
and [lifecycle guide](docs/CHIP_LIFECYCLE.md).

## Impact

Local `main` at `12b13d7` documents the B17 project-binding mismatch. It makes frozen-source verification an explicit first step. Upstream `01e0a2c` adds an optional LeanHardware proof gate that the planner must recognize when a project declares it. Follow-up `31187b3` adds fresh proof replay and per-requirement theorem traceability. [B17 feedback](feedback.md) · [Upstream release gate](https://github.com/muchmirul/chipsim/commit/01e0a2cb4b1c7dbbc09c81dba92e0c9d2c1e6f21) · [LeanHardware follow-up](https://github.com/muchmirul/chipsim/commit/31187b3e5a3a75b56083c4196b27ceca77da9d45)

## Workflow and planner

- Publish MCP playbooks for all ten stages: requirements, architecture, verification and test planning, RTL integration, functional verification, synthesis and design-for-test, physical implementation, signoff and local tapeout packaging, fabrication and test handoff, and silicon bring-up. Each playbook defines its inputs, owner, actions, exit evidence, and failure recovery. [Lifecycle playbooks](docs/CHIP_LIFECYCLE.md)
- Add the read-only `chipsim_workflow_plan` and `chipsim://guide/lifecycle` using the existing agent discovery and resource registry. Support the catalog with no arguments and scoped planning with `goal`, `from`, `through`, `target`, `run`, `candidate`, and `profile`. Return stage status, blockers, evidence IDs, and concrete next actions. Preserve the `workflow_status` and `plan` contracts.
- Start with `chipsim_project`. For incoming work tied to a known project or frozen design, use `chipsim_project_preflight` with independently supplied root, revision, or file hashes, including the integration top where relevant. Stop job recommendations on a mismatch. On installations that lack preflight, verify the root and file hashes through the advertised read tools. Successful preflight establishes source identity. Target checks establish verification results.
- Use existing readiness, evidence freshness, and `release_status` to evaluate the selected target and candidate. Surface LeanHardware as an independent, PDK-free proof route when advertised. When selected for release, report its scoped `lean-refinement` evidence and any requirement or review blockers from the native verifier. On a baseline containing `31187b3`, surface the theorem references and require evidence from the selected release run.
- Keep the versioned standards mapping and external handoff index. Project, process-kit, and shuttle rules determine acceptance. A verified archive completes local packaging. Fabrication, packaging, test, and silicon validation advance through attributable records linked to the submitted design, lot, or sample.

## Acceptance

- Through an installed MCP server, exercise an empty specification request, FIFO verification and EQY, netlist-only timing, and the pinned Tiny Tapeout IHP flow through archive retrieval. Also exercise a returned external disposition and show that a full lifecycle stays open after local packaging.
- Cover a wrong root, missing or changed frozen top, wrong-candidate evidence, ambiguous targets, stale constraints, missing timing corners, failed proofs, altered external reports, and reconnect. Verify that planner calls leave project files, jobs, and locks untouched.
- Run the existing LeanHardware counter or FIFO acceptance on the integrated baseline. Show that proof-only work needs no PDK and that a failed or stale declared proof blocks packaging. On a baseline containing `31187b3`, also check fresh release replay and each requirement’s theorem, RTL case, and gate-level case evidence. Run the repository, packed-install, and MCP suites.
