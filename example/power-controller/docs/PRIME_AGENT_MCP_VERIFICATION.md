# Prime Agent MCP verification of the power controller

Generated using Prime Agent with Qwen 4 (model `MTP_qwen4_35b_a3b`),
2026-12-13. This record describes a full ChipSim MCP tool survey and a fresh
re-verification of this design with the updated ChipSim working tree
(0.3.0, tool inventory `5435d683...90eb0`).

## Why a fresh project

The checked-in manifests pin the original run's machine-local `/tmp`
manufacturing cache, which no longer exists. The README keeps them as the
historical snapshot; fresh verification bootstraps a new project instead. The
persistent managed cache at `~/.cache/chipsim/manufacturing/0bb747d5...`
(profile `tinytapeout-ihp-v1`) was intact and reused, and the pinned
LibreLane image was already local.

## Workflow performed

1. `environment_setup` — re-bound the environment to the persistent cache.
2. `project_bootstrap` — fresh project from the pinned profile; the
   power-controller `src/project.v`, `src/config.json`, `test/tb.sv`,
   `acceptance.json` and docs were installed unchanged. Every SHA-256 matches
   `delivery/release-manifest.json` (`project.v` `5425fb01...`, `tb.sv`
   `432e3530...`).
3. `validate` + `job_start` target `simulation` — completed, no diagnostics.
4. Full MCP survey through a dedicated stdio server bound to the fresh
   project: discovery, preflight, files, candidates (create/diff/apply),
   revision, jobs (start/status/logs/cancel/retry), checks, artifacts,
   evidence, trace, snapshot, export, compare, hardware, benchmarks,
   release status/package, resource read.

## Results

- Simulation: 14/14 acceptance cases pass; `rtl:tests` and `rtl:outputs`
  pass. A `job_retry` re-run produced a second captured run; `compare` shows
  the two runs' `results.xml` identical.
- Synthesis: target completed; `chipsim_hardware` reads the synthesized
  netlist connectivity (port/bit mappings of `tt_um_chipsim_power_controller`).
- `workflow_plan` reports the verification stage `verified` after all activity.
- Release packaging correctly blocks: "No captured release run" (physical
  gates were not re-run; the original verified delivery in `delivery/` stands).
- Benchmark pipeline (prepare/start/result) exercised on the reference
  counter; measured metrics reported without invented aggregates.

## Tool survey outcome

39 of 42 MCP tools exercised successfully. Issues found, filed in the
repository `feedback.md`, and fixed in the working tree the same day:

- The workbench error envelope leaked Node's numeric child-process exit code
  as `error.code`, violating the output schema and hiding diagnostics. Codes
  are now coerced to strings, `evidence_import` raises named `INVALID_CHUNK` /
  `INCOMPLETE_UPLOAD` codes, and `chipsim_differences` returns a clean
  `UNSUPPORTED_ARTIFACT` for unsupported artifact types. Chunked evidence
  import was verified end to end after the fix (probe, 64 KiB chunks, finish).
- `chipsim_workflow_status` latency (>40 s, once over the MCP timeout) was
  root-caused: status re-plans the target and `verifyDependencies` re-hashes
  the multi-gigabyte locked manufacturing cache on every call. Caching would
  weaken the always-full-hash guarantee, so it is left open as an owner design
  decision (see `feedback.md`).

`chipsim_source` and `chipsim_differences` require debug-recording and mapped
trace artifacts respectively, which these runs do not produce; their guards
behaved as documented.

## Reproduce

The verification workspace (fresh project, survey scripts, raw tool results,
export bundles) is kept outside the repository at `/home/dev/chipsim-verify`.
From a clone, rebuild with `environment_setup` + `project_bootstrap` against
the persistent cache, install the sources above, and run the `simulation`
target. See `docs/CHIP_LIFECYCLE.md` in the ChipSim repository for the
lifecycle planner workflow.
