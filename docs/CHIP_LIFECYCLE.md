# Plan digital chip development through MCP

For [verification campaigns](VERIFICATION.md) read `chipsim://guide/verification`. Inspect OpenTitan plans with `chipsim_opentitan_testplan`, capture a reviewed matrix with `chipsim_verification_plan`, then use `chipsim_verification_status` to find missing witnesses after managed jobs.

Use the lifecycle planner to choose a deliverable and inspect what the selected project already proves. Current `chipsim agent help` lists all three entry points under `connections.lifecycle`.

| Connection | Discover outcomes | Plan a timing deliverable |
| --- | --- | --- |
| MCP workspace | `chipsim_workspace_projects({})`, then `chipsim_workflow_plan({project:"HANDLE"})` | `chipsim_workflow_plan({project:"HANDLE",goal:"timing",target:"sta"})` |
| Single-project MCP | `chipsim_workflow_plan({})` | `chipsim_workflow_plan({goal:"timing",target:"sta"})` |
| Native Pi or TypeScript prime-agent tools | `chipsim_workbench_workflow_plan({project:"/absolute/project"})` | `chipsim_workbench_workflow_plan({project:"/absolute/project",goal:"timing",target:"sta"})` |
| CLI | `chipsim workbench workflow_plan --project /absolute/project` | `chipsim workbench workflow_plan --project /absolute/project --input '{"goal":"timing","target":"sta"}'` |

On workspace MCP, find the handle with `chipsim_workspace_projects` and confirm its root with `chipsim_project`. On single-project MCP, call `chipsim_project({})`. Compare `serverVersion` and `toolInventorySha256` with the matching workspace or single-project identity in `chipsim agent help`. Read `chipsim://guide/lifecycle` through `resources/read` or `chipsim_resource_read`. Its JSON catalog links to each stage playbook with dependencies, roles, entry evidence, actions, exit criteria, and recovery. Use native `chipsim_workbench_resource_read` or CLI `workbench resource_read` to read the same URIs with an explicit project. [Connection and reload instructions](AGENT_CONNECTIONS.md#check-the-running-mcp-server)

If the user provides an expected binding or frozen sources, check them with `chipsim_project_preflight`. You can pass the same expectations as `preflight` to the planner. Supply independently obtained values and include the integration top in the frozen files. A mismatch returns a blocked plan with the diagnostic and no runnable steps. An older server can confirm the root with `chipsim_project` and compare candidate file hashes through `chipsim_file_read`. Select a different configured handle in workspace mode. In single-project mode, connect to the intended directory. [Project preflight](WORKBENCH_MCP.md#check-a-known-project-or-frozen-source-set)

## Choose the deliverable

| Request | Planner arguments | Evidence at handoff |
| --- | --- | --- |
| Write a specification in an empty project | `{"goal":"requirements"}` | A reviewed requirements baseline, assumptions, and acceptance criteria. |
| Simulate existing RTL | `{"goal":"simulation","target":"regression"}` | Results and logs for the selected tests. Use the ready/valid FIFO example for a working regression target. |
| Verify RTL against a generated netlist | `{"goal":"equivalence","target":"equivalence"}` | In the FIFO example, the EQY verdict, assumptions, and compared revision. Its target produces and binds the netlist. |
| Check timing on an existing mapped netlist | `{"goal":"timing","target":"sta"}` | Timing verdicts scoped to declared constraints, stages, corners, and units. No RTL stages are selected by default. |
| Prepare a local tapeout package | `{"goal":"tapeout","profile":"tinytapeout-ihp-v1"}` | A current native release and verified local archive. Start with the profile-backed setup and bootstrap if the directory is empty. |
| Guide the full silicon lifecycle | `{"goal":"lifecycle"}` | Requirements through sample-linked validation, including externally attributed milestones. |
| Resume at a later physical or external milestone | `{"goal":"lifecycle","from":"signoff","through":"bringup"}` | Scope begins at signoff and finishes at validation. |

The catalog call returns available goals and project targets. A scoped call returns the selected stages, their in-scope dependencies, target options, evidence, and suggested actions. The `from` and `through` stage IDs select an inclusive range. A dependency outside the range becomes an input to the first relevant stage. `target` and `run` select the last managed stage in that range. `candidate` applies to project sources, jobs, and evidence. Target discovery favors the smallest configured task graph with the requested checks and returns equally scoped alternatives when it needs a selection.

For a generic timing target, declare a required `TASK:timing` report check. Use a declared SDC input and `options.context` fields `stage`, `corner`, and `units.time`. Declare separate required timing tasks for distinct modes or corners when the tool produces separate reports. A task expecting multiple reported corners can declare them in `options.context.requiredCorners`. The planner reports which conditions the captured evidence covers. The governing PDK or project supplies the required analyses and thresholds. [Design report checks](DESIGN.md#physical-report-checks)

## Follow the selected connection

Use `nextActions[].call` and stage `reviewActions[].call` on the connection
that produced them. Keep the project, candidate, target and binding intact.
Author decisions and external handoffs remain manual. After reconnecting,
look up accepted work by request ID before requesting another launch.
[Callable actions](WORKBENCH_MCP.md#follow-a-planner-action) ·
[Local harness results](AGENT_HARNESS_PLAN.md#local-results)

## Use the stage tools

Tool names in this table take a `chipsim_` prefix over MCP. Check the live tool inventory before following a recipe. Use `file_list` and `file_read` to find the actual source of truth. Use `file_write` with the hash from the read, or `expectedHash: null` to create a new file. An isolated `candidate_create` can keep changes and runs scoped to a draft.

| Stage | Tool or input recipe | Inspect at handoff |
| --- | --- | --- |
| Requirements | Read source specifications and author the requirements and review record. | Measurable criteria, stable IDs, review disposition, and approval of any material assumption. |
| Architecture | Use `resource_read` for `chipsim://guide/recipes?topic=registers` or `circuit` when the interface needs a register map or connected behavior model. | Interface revisions, allocated requirements, and budgets with their units and conditions. |
| Verification plan | Use the `testbench` and `formal` recipes to define independent stimulus, expected results, and checks before running the DUT. | Case and property names, requirement links, applicable coverage and production-test obligations. |
| RTL | Use the `rtl` recipe and `validate` for source order, top, tool configuration, and declared inputs. Use a configured elaboration or lint target if present. | Captured source identity and any integration checks. |
| Verification | Use `job_start` and `checks` for HDL simulation, cocotb, SBY, EQY, or LeanHardware targets that the project declares. Open `trace`, `source`, or `evidence` for captured observations and diagnostics. | Exact passing cases or proof verdicts, scope, assumptions, requirement links, and pending checks. |
| Synthesis | Run the configured synthesis target and inspect `artifacts` and `hardware` for its netlist. | Netlist identity, selected library, constraints, and applicable equivalence or manufacturing-test results. |
| Physical | Use the `physical` or `tinytapeout` recipe and `environment_check` to identify the required flow and process kit. Run the configured target and inspect its timing and layout artifacts. | Layout, parasitics, and reports tied to the same input graph and physical-tool context. |
| Signoff and tapeout | Use `release_status` and `release_package` for a profile-backed project. Use `artifact_read` to retrieve and verify the exact archive. | Mandatory policy checks, approved dispositions where allowed, release manifest, archive, and checksums. |
| Fabrication, packaging, and test | Record the external recipient's disposition with the submission digest. Link lot, package, and tester records where the request calls for them. | The issuer, submission identity, disposition, and relevant lot or sample IDs. |
| Silicon bring-up | Create a sample-linked record from the test owner's measured results. | Board and firmware versions, test conditions, observed values, pass criteria, and deviations. |

## Follow the plan

1. Read the stage playbook, resolve missing inputs, and preserve the independent test expectations. Record review decisions for requirements, architecture, and the verification plan. A reviewed RTL record can establish a source baseline when project checks cover later stages.
2. Run the explicit tool action when authorized. Fill the named `needs` fields. Save a stable `requestId` before a new job, and use the same project and candidate to recover from a disconnect. Read logs from the last cursor and use a fresh request after changing inputs.
   When `bootstrapRecovery` identifies an interrupted setup of the project files, replay `project_bootstrap` from the original request journal. Use the original `requestId`, metadata, profile, and environment run. The planner returns the captured profile and environment when a single receipt identifies them. Bootstrap checks the existing bytes and finishes installing its original file set.
3. Read `checks` and the cited evidence, then call the planner again. `verified` means the relevant current managed checks passed for the stated scope. `reported` means a cited record carries an accepted external or review disposition. `waitingFor` identifies unfinished stages in the requested range. A tool action under `reviewActions` opens evidence for an already completed stage.
4. For a declared LeanHardware proof, follow the installed proof recipe and the existing `proof` or `release` targets. The planner uses the advertised adapter and run-scoped `lean-refinement` checks. When the release policy requires the proof, packaging depends on the native release verdict. Proof-only work uses the configured proof toolchain and can run without a PDK. [LeanHardware](LEANHARDWARE.md)
5. For tapeout, inspect `release_status`, package the selected run, and verify the chunk and full-file hashes when retrieving the archive. If release metadata requires the external YAML parser, explicitly call `release_status` and package when ready. The planner itself only reads persisted data. Give the recipient the selected design and archive digest, and record the returned disposition. [Manufacturing and archive retrieval](MANUFACTURING.md)

The planner answers which stages and evidence the requested result needs. `workflow_status` shows the workbench's persisted jobs, bootstrap recovery and release status. Use `job_status` and `job_logs` to follow an individual job. Keep the bound project, candidate, request ID, job ID, and selected run together when handing work off or changing clients.

## Cite a review or external disposition

Use a project-local `workflow-evidence.json` when a reviewer, shuttle, foundry, or lab supplies the evidence. The latest dated entry for a stage controls its reported disposition. Use `accepted`, `pending`, or `rejected`. Pin the applicable project inputs or record artifacts to their SHA-256 digests so edits can reopen the affected stage. The issuer and disposition are project-supplied assertions. ChipSim checks the cited bytes and their binding.

```json
{
  "format": "chipsim-workflow-evidence",
  "version": 1,
  "records": [
    {
      "stage": "requirements",
      "issuer": "Design owner",
      "date": "2026-12-07",
      "disposition": "accepted",
      "subject": {
        "inputs": [{"path": "docs/requirements.md", "sha256": "<64 lowercase hex characters>"}]
      },
      "report": {"path": "reviews/requirements.md", "sha256": "<64 lowercase hex characters>"}
    }
  ]
}
```

A report can also use `{"artifact":"<verified artifact ID>"}`. For a returned foundry disposition, use stage `manufacturing`, add `subject.submissionSha256`, and cite the acceptance report. The digest must match the verified package selected in the plan or the pinned local archive for a partial external workflow. For stage `bringup`, add `subject.sample` and cite the measurements. When both external stages are in scope, match the accepted handoff's submission and sample, where recorded. Follow the stage playbook for the applicable lot, package, test conditions, and ownership details.

The lifecycle catalog maps lifecycle and requirements practices to ISO/IEC/IEEE 15288 and 29148. It points to the relevant IEEE standards when a project uses SystemVerilog, UVM, IP-XACT, or UPF, and links sector and process-specific guidance. The project's chosen process, toolchain and governing requirements define its acceptance criteria. [Lifecycle processes](https://www.iso.org/standard/81702.html) · [Requirements engineering](https://www.iso.org/standard/72089.html) · [IEEE standards index](https://www.accellera.org/downloads/ieee)
