# Verification campaigns with OpenTitan testplans

Use `chipsim_opentitan_testplan` to inspect a plan before RTL exists. Use
`chipsim_verification_plan` to bind that plan to reviewed simulation and proof
targets. Only explicit `chipsim_job_start` calls execute the matrix.
`chipsim_verification_status` verifies results and reports missing evidence.
These tools also work through the CLI as `chipsim workbench TOOL --project DIR
--input JSON` and native hosts as `chipsim_workbench_TOOL`.

## Local setup

The optional parser uses lowRISC DVSim 1.52.0, Hjson and tabulate from
[OpenTitan's lock](https://github.com/lowRISC/opentitan/blob/353152fa4db0e9d05103107ecc9884b5ed557747/python-requirements.txt).
Only the Python Testplan module is needed. No simulation recipes are executed by
the parser. Use a separate Python 3.12 environment. From the ChipSim root:

```sh
python3 -m venv /absolute/path/planner
/absolute/path/planner/bin/python -m pip install --require-hashes --no-deps --only-binary=:all: -r extensions/opentitan/requirements.txt
export CHIPSIM_DVSIM_PYTHON=/absolute/path/planner/bin/python
npm ci --prefix extensions/mcp --ignore-scripts
```

Pass that absolute environment variable to the MCP server at launch. The caller
cannot choose the interpreter via tool arguments. Keep the server and parser
outside the editable project. The helper uses isolated Python, a private staging
directory, 10 s timeout and bounded inputs and output. Use trusted projects and
tool profiles. Project files and descriptions are data. A managed job can still
run project code. Use an OS sandbox for untrusted designs.

## Read an upstream plan

Use the [OpenTitan UART plan](https://github.com/lowRISC/opentitan/blob/353152fa4db0e9d05103107ecc9884b5ed557747/hw/ip/uart/data/uart_testplan.hjson)
from that revision. Bind the project to a copy containing these eight files
with paths intact. Verify the expected root and tool inventory with
`chipsim_project` and read `chipsim://guide/verification`. Supply this object
to `chipsim_opentitan_testplan`.

```json
{
  "path": "hw/ip/uart/data/uart_testplan.hjson",
  "imports": [
    "hw/dv/tools/dvsim/testplans/csr_testplan.hjson",
    "hw/dv/tools/dvsim/testplans/alert_test_testplan.hjson",
    "hw/dv/tools/dvsim/testplans/intr_test_testplan.hjson",
    "hw/dv/tools/dvsim/testplans/tl_device_access_types_testplan.hjson",
    "hw/dv/tools/dvsim/testplans/tl_device_access_types_wo_intg_testplan.hjson",
    "hw/dv/tools/dvsim/testplans/stress_all_with_reset_testplan.hjson",
    "hw/ip/uart/data/uart_sec_cm_testplan.hjson"
  ]
}
```

The parser resolves root-relative and then parent-relative Hjson imports,
including the nested TL access plan, and expands test names per DVSim.
Declare the entire import list. Absolute paths, traversal, symbolic links,
duplicate keys, repeated imports, cycles and unused files fail. Limits are 32
files, 1 MiB combined, 512 total points and groups and 384 KiB parser output.
The response contains source digests, versions, stages, descriptions and test
mappings. The 35 testpoints and four covergroups are plans only. This path
does not launch OpenTitan's UVM regression or read simulator coverage databases.

## Run the encoder example

Use a checkout of OpenTitan at the revision above, Icarus and vvp. The
preparer checks the encoder digest, copies its license and creates a **new**
project. The testbench and testplan are ChipSim examples. Add `--formal` to the
preparer to require SBY, Yosys and yosys-abc for two assertions.

```sh
node examples/design/opentitan-onehot/prepare.mjs "$OPENTITAN" "$NEW_PROJECT" --formal
node extensions/mcp/campaign.mjs "$NEW_PROJECT" campaign.json first
# Review sources, checkers, tool profiles, parameters and returned campaign ID.
node extensions/mcp/campaign.mjs "$NEW_PROJECT" campaign.json first "$REVIEWED_ID"
```

The example client uses the official SDK over stdio, checks the bound root
and tool inventory, and runs one worker per project. It returns nonzero on
open obligations. SIGINT, SIGTERM or a 120 s per-job deadline requests
cancellation of the active job. A transport failure leaves accepted work
recoverable. Reconnect with the same batch, plan digest and project. A new
batch runs fresh jobs. Never register a provider or stop other services for
this example.

## Agent workflow

1. Use `chipsim_workflow_plan` with goal `verification` and the desired target.
   Review the RTL, independent expectations, exclusions and frozen files with
   `chipsim_project_preflight`. Keep the judge, DUT, testplan and checker under
   host control for model evaluation. Permit only bounded stimulus edits.
2. Inspect the Hjson plan. Write a version 1 campaign JSON with `dut` as a
   common RTL path, `testplan` as the parser arguments, `cells` as
   `[{"target":"w4_s0","test":"onehot_sweep"}]` and optional `proofs` as an
   array of standalone SBY or EQY target names. Use `rules` to link a unique
   point to an owner, risk, stimulus, checker and distinct sticky waveform flag.
   For example:

   ```json
   {"point":"first","owner":"block-dv","risk":"wrong low bit","stimulus":"enable at zero","checker":"shift reference","signal":"tb.seen_first"}
   ```

   A rule may carry a nonempty `waiver` reason. It stays visible and blocks
   satisfaction. Missing rules, unmapped points and unmeasured covergroups
   also block satisfaction. No automatic release decision follows.
3. Call `chipsim_verification_plan({"path":"campaign.json","batch":"first"})`.
   This probes tools and captures immutable plans. Review the digest and
   every `cells[].start`. Each target must be unique, contain one task, include
   the DUT and require the adapter verdict and outputs. HDL tasks must publish
   `out/waveform.json`. Use top-level integer parameters from 0 to 2147483647,
   including `SEED`. For each test provide the full product of declared
   configurations and seeds. Common test source, simulator, tool and dependency
   identities must match. Limits are 32 cells including proofs and 128 rules.
4. Submit each reviewed `start` unchanged to `chipsim_job_start`. Poll
   `chipsim_job_status` by request ID or job. Retry lost responses using the
   same request. Cancel explicitly with `chipsim_job_cancel`. For a replay of
   just one ordinary cell use `chipsim_job_retry` on its job and retain both run
   IDs. Generation numbers advance. A one-shot job needs fresh operator
   approval and a new batch. Avoid concurrent workers on the same project.
5. Call `chipsim_verification_status({"campaign":"<64 hex digits>"})`.
   Review the exact job, run, snapshot, checks, waveform ID and time for each
   witness. Only complete verified simulations with matching dumped parameters
   and a sticky `TOP.complete` transition count. Each named test needs a
   known 0 to 1 witness for each required point in every configuration across
   its seeds. Unknown, ambiguous or absent flags earn no credit. All jobs must
   pass. Proof targets are additional gates. SBY requires prove mode and an
   assertion inventory. Review scope, assumptions, reachability and vacuity
   separately. Neither a proof nor a simulation replaces the other.
6. For failures use `chipsim_checks`, `chipsim_job_logs`, `chipsim_trace` and
   `chipsim_evidence_bundle`. Retain the failing input and run the identical
   regression on the reviewed fix in a new project. Replan after edits.
   Never promote a generic simulation pass, an interrupted run or a missing
   witness to evidence of closure.

Waveform JSON is limited to 16 MiB per cell. Workbench responses are capped at
512 KiB. Partition larger plans into reviewed scopes. Results describe only
the latest generation of each bound job. They depend on reviewed testbench
instrumentation and independent oracles. They do not certify checker quality,
real defect discovery, complete functional coverage, physical signoff or silicon.

## Select the next case

Read `verification_status.nextGap` and inspect each obligation's tests,
targets, observed assertion signal and configuration gaps. Review
`unresolvedProofs` separately. A witnessed simulation flag covers only
its declared scope. A missing tool or compile failure cannot demonstrate
mutation detection.

From a checkout run `node scripts/test-witness.mjs PATH/prim_onehot_enc.sv`
with the pinned encoder, Icarus and VVP. The FIFO reducer preserves reset
and the first mismatch signature while deleting redundant transactions.
It compiles each replay in a fresh directory and reports the reduced
stimuli. The one-hot controls compare both parity seeds at widths 4 and 8.
