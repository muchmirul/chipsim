# MCP feedback

## Verifying a frozen design on a project-bound MCP connection

ChipSim 0.3.0 returned `programmable-fixture` from `chipsim_project` when the intended target was the Jane Street B17 design. The G3.05 candidate looked relevant by name: five of seven frozen RTL files matched, but `g303_nibble_host.sv` differed and `tt_um_g3_c128_256.v` was absent. A passing run on that candidate would not verify the integrated B17. No such run was started. This was a project-binding mismatch, not a simulator failure.

**How to check:** call `chipsim_project`, then `chipsim_candidate_list`. Use `chipsim_file_list` and compare the `sha256` from `chipsim_file_read` against the intended source manifest, including the top. The comparison is recorded in the ASIC repo at `72ccfa0`, `evidence/G5/g503-cdc-2026-11-21/requirements-review/chipsim-source-check.json`.

**Workaround:** connect a separate server registered with `chipsim mcp --project /absolute/project` for the intended workbench. Keep the existing fixture intact. **Suggestion:** let callers supply an expected project ID and revision or source manifest at preflight; report wrong or missing files before offering a verification run.
