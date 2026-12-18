# MCP feedback

## Verifying a frozen design on a project-bound MCP connection

ChipSim 0.3.0 returned `programmable-fixture` from `chipsim_project` when the intended target was the Jane Street B17 design. The G3.05 candidate looked relevant by name: five of seven frozen RTL files matched, but `g303_nibble_host.sv` differed and `tt_um_g3_c128_256.v` was absent. A passing run on that candidate would not verify the integrated B17. No such run was started. This was a project-binding mismatch, not a simulator failure.

**How to check:** call `chipsim_project`, then `chipsim_candidate_list`. Use `chipsim_file_list` and compare the `sha256` from `chipsim_file_read` against the intended source manifest, including the top. The comparison is recorded in the ASIC repo at `72ccfa0`, `evidence/G5/g503-cdc-2026-11-21/requirements-review/chipsim-source-check.json`.

**Resolution:** A separate read-only MCP server launched on the G4.06 C128
physical source directory matched all seven `src/` file hashes, including the
integrated top, against the owner-tagged G4.07 `baseline-hw-v0.1` freeze manifest
(SHA-256 `ca9f768f07dd85534beb9587417f84092f8996d705b84d77f17b331c2bb89f82`).
This confirmed source identity only. No B17 job ran, and the fixture was left
unchanged.

**Prevention:** Launch a separate `chipsim mcp --project /absolute/project` for
an intended project and use [project preflight](docs/WORKBENCH_MCP.md#check-a-known-project-or-frozen-source-set)
to check the bound root and the frozen file hashes before work. It reports
mismatches without rebinding either connection.


## evidence_import error envelope hid diagnostics (fixed in working tree)

During a full MCP tool survey on 2026-12-13 (ChipSim 0.3.0 working tree, Prime
Agent client), a failed `chipsim_evidence_import` finalize produced a response
that violated the tool's own output schema, so the MCP client could only report
`arguments.error.code is not a valid bounded string` and the real diagnostic
was hidden. Root cause: the workbench error envelope used `e.code ||
"WORKBENCH_ERROR"`, and a failed `unpack-evidence.py` child process carries a
*numeric* exit status in `code`, which the schema (string) rejects.

Clarification: chunked evidence import itself works end to end. A single-shot
call fails for two legitimate reasons — a non-bundle ZIP is rejected by
`unpack-evidence.py` ("Invalid evidence ZIP inventory"; bundles need
`bundle.json` + `objects/` + `records/` as produced by `chipsim_export`), and
`data` is bounded to 87,384 base64 characters, so large bundles must be
uploaded in ≤64 KiB chunks with `offset` and finalized with `finish: true`.
An earlier note claiming import was unusable conflated these usage errors with
the envelope bug.

**Resolution (working tree, 2026-12-13):** the envelope coerces non-string
codes to `WORKBENCH_ERROR`, and `evidence-import.js` now raises named codes
`INVALID_CHUNK` and `INCOMPLETE_UPLOAD`. Verified via MCP: a malformed ZIP
returns `WORKBENCH_ERROR` with the visible traceback, bad base64 returns
`INVALID_CHUNK`, and a chunked import of a 316 KiB export bundle completes.

## workflow_status re-hashes locked caches on every call (open, root-caused)

`chipsim_workflow_status` took 40+ seconds on a bootstrapped
`tinytapeout-ihp-v1` project and once exceeded a 60-second MCP client timeout.
Root cause (profiled 2026-12-13): with a design present, status computes
`projectSummary` + `checksForTarget`, which re-plans the target; `planDesign`
then calls `verifyDependencies`, re-hashing the full locked manufacturing
cache tree (PDK, support, venvs — multiple GiB). `verifiedDependencies` and
`toolCache` are per-`planDesign`-call, so nothing is reused across calls.

**Prevention (proposal, not applied):** a module-level or TTL cache for
dependency identities, or an explicit fast status path, would fix this. Both
weaken the current always-full-hash guarantee, so this is a design decision
for the repository owner rather than a drive-by fix.

## differences parse errors on unsupported artifacts (fixed in working tree)

`chipsim_differences` returned raw JSON parse errors (`Unexpected token '<',
"<testsuite"...`) for test-report and netlist artifacts. Root cause: the blob
was JSON-parsed before the `chipsim-hdl-comparison` format check.

**Resolution (working tree, 2026-12-13):** parse failures now raise
`UNSUPPORTED_ARTIFACT` ("Expected version-1 mapped HDL comparison report").
Verified via MCP with a test-report artifact.

## Stale Prime Agent stdio binding and project-local setup evidence (verified 2026-12-14)

An existing Prime Agent session still exposed 42 ChipSim tools and was bound to
`programmable-fixture`, even though the saved descriptor had switched to installed
ChipSim 1.0.0 in workspace mode. Process arguments showed old checkout
`mcp --project .../mcp-workbench` servers and new installed `mcp --workspace`
servers coexisting. A fresh session returned 57 tools, both workspace discovery
calls and the expected workspace inventory fingerprint. The bootstrap overwrite
refusal on the fixture was correct. The installed SDK also connected to a fresh
empty directory via both `--project` (55 tools) and a separate `--workspace`
config (57 tools), without changing the fixture or shared config.

**Workaround:** Refresh the affected Prime Agent client's `chipsim` connection
and recheck inventory and root; if it still sees the old descriptor, use a fresh
client. For an unregistered project, start a private `--project` or workspace
connection on a separate empty directory. The shared user cache can be reused,
but the manufacturing setup run is project-local. A clean-root bootstrap with a
confirmed successful setup run ID from the fixture returned raw `ENOENT` for
`.chipsim/design/records/<run>.json`, despite `environment_check` finding the
warm cache. No manifest was created. Run `environment_setup` in the new root
and pass its completed, ready run ID to `project_bootstrap`.

**Improvement (open):** When the requested setup run is absent, give an explicit
project-scoped diagnostic and suggest warm-cache setup in the selected root,
rather than exposing a raw record-path `ENOENT`.
