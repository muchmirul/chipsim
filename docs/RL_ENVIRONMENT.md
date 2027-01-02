# ChipSim hardware episodes

An episode is one attempt to solve a hardware task. Use the CLI from the
`rl-env` checkout. Replace `chipsim` with `node scripts/chipsim.mjs` in the
examples if your installed command points to a different branch.

| Goal | Where to start |
| --- | --- |
| Practice ten circuit families with independent reward checks | [Progressive development profile](PROGRESSIVE_RL.md) |
| Watch a script repair a queue using Icarus Verilog | [FIFO demo](#try-the-controller) |
| Test a solver on one of 26 hardware assignments | [P0 curriculum](#p0-curriculum) and [Docker setup](#run-the-controls) |
| Program, diagnose, repair and test an interrupt timer | [Timer integration](#timer-integration) |
| Verify a saved expression training record | [Expression archives](#expression-archives) |
| Check a RISC-V project generated on `main` | [External processor projects](#external-processor-projects) |

## P0 curriculum

Run `chipsim rl curriculum list` to discover six circuits and 26 development
assignments under `p0-development-v2`.
The existing `chipsim rl demo` still runs the [original FIFO](#fifo-repair-episodes).
All three profiles are development-only. Use the registered task and action schema
from reset. The original FIFO uses `edit.text`. P0 uses `edit.artifact`.

| Family | What the independent model checks |
| --- | --- |
| `counter` | Reset, load priority, enable, saturation and wraparound |
| `fsm` | Request, completion, acknowledgement and recovery from illegal state |
| `buffer`, `fifo` | One or four entries, acceptance, order, stalls and full replacement |
| `bank` | Aligned 32-bit bus, masks, read-only pins and write-one-to-clear flags |
| `timer` | Prescaler, period, one-shot and periodic operation, masking and pending interrupts |

### P0 grader versions

New episodes use v2 task IDs. For `implement` and `repair`, the private
grader combines seeded traffic with deterministic tests. It checks the actual
input schedule against the reference model before running the candidate.

- Counter tests visit all 16 load values and every count, enable, load and
  saturation combination. FSM tests exercise all 64 state and control
  combinations including reset.
- Queue tests exercise every occupancy, valid and ready combination, reset
  from each occupancy, and walking ones and zeros observed on dequeue.
- Both peripherals get reads and writes at each one-hot address, followed by
  readback checks after selected denied writes. Tests check bank data and
  pins, timer register widths and seven cases at a scheduled expiry.

Missing required coverage closes the attempt as an infrastructure error with
null reward. A candidate mismatch earns zero. These are bounded simulation
checks. They cannot establish correctness for every possible input history.
Verification assignments require the expanded set of 34 confirmed mutations
across six families. Each attempt is scored only on its own family. Public
stimulus, the repair and diagnosis starter faults, and programming goals
remain unchanged.

Use `curriculum replay` without `--execute` or `curriculum report` for closed
`p0-development-v1` archives. This preserves historical outcomes, including
false rewards. Use the original pinned checkout for fresh v1 execution.
Start a new episode for a v2 result. Never relabel a v1 archive as v2.

### Run the controls

Use POSIX, Python 3.10+, Node 22.13+ and Docker. Build the image once from the
package root. P0 runs public and private HDL in separate disposable containers
by image ID. They have no network or host mounts, a read-only root, an
unprivileged process and bounded CPU, memory, processes and scratch space.
The independent model runs on the host. Only use a trusted operator environment.
No model provider, GPU or MCP dependency is required for these commands.

```bash
docker build -t chipsim-rl-grader:debian-v1 - < extensions/rl/Grader.Dockerfile
work=$(mktemp -d)
node scripts/chipsim.mjs rl curriculum list
node scripts/chipsim.mjs rl curriculum qualify "$work/controls" --seed 7
node scripts/chipsim.mjs rl curriculum bank-check "$work/transactions"
node scripts/chipsim.mjs rl curriculum demo "$work/timer" --family timer --mode program > "$work/result.json"
pin=$(jq -er '.result.sha256' "$work/result.json")
node scripts/chipsim.mjs rl curriculum replay "$work/timer" --sha256 "$pin"
node scripts/chipsim.mjs rl curriculum replay "$work/timer" --sha256 "$pin" --execute "$work/fresh"
```

The shell example uses `jq`. Keep the pin outside the episode. Execution replay
requires matching implementation, Python and image pins. Offline replay rebuilds
the decisions from the archived samples. A changed request, receipt, stimulus,
submission or grade must fail verification. Outages and cancellations are
unscored. Record a new attempt to test a restored runtime.

`qualify` writes a `p0-controls-v2` report with required coverage counts for
each family. Check that the command succeeded and all six families appear.
It saves the reference, each mutation rule, input schedule, expected
values, Icarus samples and reduced triggers by family. Each trigger must pass
on the reference and reproduce the same first divergent signal and values on
the mutant. Reduction stops when no single legal edge deletion preserves that
mismatch. This does not establish the globally shortest input. Queue producers
hold valid and data until acceptance or reset. The separately recorded
`robustness_only` run deliberately changes stalled data and is excluded from
normal scoring.

`bank-check` executes the fixed `bank.chip` experiment on a developer-authored
CSV storage model and replays its transactions on the bank RTL. It compares
CTRL and DATA readbacks. The independent RTL checks separately cover pins,
sticky flags and the timer. This experiment executes no CPU firmware.

### Reproduce the grader

From the checkout, run `python3 -B extensions/rl/reproduce.py "$work/reproduction"`.
Use the exact image ID, Python version, implementation, runner and task manifest
in [p0-lock.json](../extensions/rl/p0-lock.json). A new image built from the
same tag may differ. Preserve the approved image for the second host. Stop
on any pin mismatch or differing verdict. Keep the output private, including
the checkout patch. The script stores 26 assignments, six audit episodes,
six reference passes, six alternatives and 34 functional mutations. Each
episode is replayed offline. Check `completed=true` and 78 comparisons in
`report.json`. Compare expected and actual verdicts by name across machines.
UUIDs, job IDs, timings and archive hashes differ. Run the Docker tests and
`qualify` above separately for the seed sweep and reduced fault witnesses.
With the original private report and its 26 episode directories, run
`python3 -B extensions/rl/replay_audit.py ORIGINAL NEW_DIR`. It verifies
the [published report digest](../extensions/rl/EVIDENCE.md#timer-integration)
and checks each original archive offline and on fresh simulations. Stop
at the first discrepancy. On a second clean CPU host, record the operator,
revision, tool pins, verdicts, witnesses, wording review, timer and
[FIFO controls](../test/fixtures/rl-fifo-v1/README.md), tamper tests and
missing-tool behavior. A local repeat leaves independent sign-off open.

### Timer integration

`timer-integration-v1` combines the four activities in one sealed episode.
It is separate from the 26 P0 assignments. The exercise uses register writes
on a synchronous bus, with no CPU or firmware. Use the Docker image above.

```bash
work=$(mktemp -d)
for kind in correct broken public-only; do
  node scripts/chipsim.mjs rl curriculum demo "$work/$kind" --family timer \
    --mode integrate --control "$kind" --seed 7 > "$work/$kind.json" || break
  pin=$(jq -er '.result.sha256' "$work/$kind.json") || break
  node scripts/chipsim.mjs rl curriculum replay "$work/$kind" --sha256 "$pin" \
    --public "$work/$kind.public.json" --execute "$work/$kind-fresh" || break
done
```

Expect rewards **1, 0, 0** in order. The unchanged fault fails publicly and
the script concedes. The partial address decoder passes publicly and fails
privately. For an external solver replace `demo` with `reset`, omit `--control`,
and follow the timer section of [the solver guide](../extensions/rl/agents.md).
Use `--scripted` on reset only for operator controls. It marks the origin and
uses the public seed for the checker. External attempts have a separate random
private seed.

| Byte offset | Register | Behavior |
| --- | --- | --- |
| 0 | CTRL | Bit 0 enables, bit 1 repeats. A write restarts count and phase. Bit 2 overrides enable and clears count, phase and pending. |
| 4, 8 | PRESCALE, PERIOD | 32-bit values writable while disabled. |
| 12 | COUNT | Read only. |
| 16 | IRQ_ENABLE | Bit 0 gates the interrupt output. |
| 20 | IRQ_STATUS | Bit 0 holds pending. Write one to acknowledge. A new expiry wins on the same edge. |

Reset is synchronous, active high and takes priority. Reads see pre-edge
state. The first tick arrives PRESCALE + 1 edges after enable. A tick with
old count equal to PERIOD expires the timer, resets count and asserts pending.
Otherwise the tick increments count. One-shot expiry disables counting.
The required program enables periodic interrupts every eight edges. The
host acknowledges at relative edges 9 and 16. The trace uses absolute cycles.

The controller requires an initial program, observed failure, trace inspection,
then a repair with a diagnosis and regression. Each regression row supplies
`[rst, op, addr, wdata, expected_irq]`, with op 0 idle, 1 read and 2 write.
The grader compares post-edge IRQ on the reference, an alternative and the
original fault. It also checks the first divergence, reruns the program on
the sealed repair, varies reset and acknowledgement around expiry, and runs
the private timer coverage suite. Only a fully correct submission earns 1.

### Drive a fresh solver

```bash
node scripts/chipsim.mjs rl curriculum reset "$work/agent" --family counter --mode repair --seed 7 > "$work/start.json"
digest=$(jq -er '.result.digest' "$work/start.json")
node scripts/chipsim.mjs rl curriculum step "$work/agent" --digest "$digest" --id r1 --input '{"op":"read"}'
```

Pass the initial public result and the matching section of
`extensions/rl/agents.md` to the solver. `chipsim rl instructions FOLDER` reads
the original contract. Continue with `curriculum step`, the most recent
`result.digest` and a fresh ID. A retry must use the identical ID, action and
preceding digest. An interrupted job with a saved response reuses it. An
unresolved launch is quarantined to avoid a second execution. Operator-only
`curriculum cancel FOLDER` closes an open attempt. Preserve the archive even
when the command exits nonzero.

Active curriculum directories are bound to their reset location. Use
`step --episode ID` to pin the episode as well. The native solver supplies
this automatically. Simulation observations include `resultSha256` over
the public simulation records. Each edit clears the active job, even for
identical bytes. A missing, interrupted or timed-out worker earns null.
After closure, `replay --sha256 PIN --public NEW_FILE` verifies the private
archive before exporting just the reset contract, requests and receipts.
Do not give the solver the archive or the operator output directory. Public
logs can contain solutions and must stay outside training.

| Mode | Value of `artifact` in the edit action |
| --- | --- |
| `implement` | Complete ASCII RTL, up to 16,384 characters. Start with the returned header. A prior failure is unnecessary. |
| `repair` | Complete corrected RTL. First simulate and inspect the faulty design with `trace`. |
| `program` | For bank or timer only, a list of aligned `[address,value]` writes per the goal. The host applies reset and probes the response. |
| `verify` | 1–128 legal input rows in the order of `inputs`, starting in reset. The reference must pass and every retained hidden mutant must diverge. |
| `diagnose` | After simulating and tracing, supply `cycle`, `signal`, `expected`, `actual`, `cause` from the provided codes and a reduced `trigger` of at most 64 rows. |

`simulate` returns a public job. `trace` returns up to 16 edge samples.
`logs` returns the verdict and witness. For diagnosis the public check accepts
a well-formed answer for grading. The grader checks the cause and reproducer.
Use `submit` with the latest passing job and a nonempty report of up to 1,024
characters. Any edit invalidates old evidence. For a submitted or closed attempt
run `chipsim rl curriculum grade FOLDER`. Read `result.result.reward` and
`result.result.outcome`. A verified pass earns 1. A completed failure earns 0.
A simulator outage or cancellation earns null. A public pass alone is insufficient.

### Client and dataset checks

The optional `extensions/rl/solver.ts` extension registers just
`chipsim_instructions` and `chipsim_act` for the absolute directory bound by
`CHIPSIM_RL_EPISODE` at load time. Use a fresh isolated host per solver.
Disable all other tools and repository context in the harness. Loading this
extension alone cannot restrict a host that already provides shell or file access.
The original Verifiers taskset below remains scoped to `fifo-stall-v1`.

From a checkout, run `node extensions/rl/parity.mjs NEW_DIR PRIME_PACKAGE PI_PACKAGE`
with the package roots containing `dist/core/extensions/loader.js`. This runs
both archived FIFO action sequences via MCP. Separately it runs counter
and FIFO repairs, timer configuration and three timer integration controls through
the two native loaders. It maps fresh identifiers, checks duplicate requests
and compares observations, call budgets and grades. The test uses assisted
actions. It does not run a model, ACP session or optimizer.

`curriculum report FILE.json` takes an array of objects with `folder` and
the external `sha256` for each completed P0 attempt. It replays each archive
and groups costs, outcomes, first valid calls, denials and verification
detections by task and origin. `unsupportedSubmissions` counts denied submit
actions. Check free-text pass claims separately before promotion. For model attempts include `client`, `policy`,
`assisted` and `turns` in the private input. Each turn contains exact input IDs
`prefix`, generated `ids`, `logp`, emitted JSON string `output` and prefix-zero,
completion-one `mask`. Optional `replayedLogp` is compared within 0.00001.
The caller must supply independently recomputed probabilities. Preserve raw
model requests and responses in the trainer. The report cannot attest to the
model identity, tokenizer or optimizer state.

### Three-seed comparison

Use the operator-only [trial runner](../extensions/rl/trials.py). Keep plans,
archive pins, retry logs, model turns and private reports outside the solver.
The [scripted pilot](../extensions/rl/parity.mjs) exercises both installed
clients on counter repair, a full FIFO replacement after a stall and timer
integration. It runs 18 controls with fixed actions. The seed labels test
pairing without sampling. The default parity command also covers the legacy
MCP path and negative controls separately.

```bash
umask 077
work=$(mktemp -d)
node extensions/rl/parity.mjs "$work/pilot" PRIME_PACKAGE PI_PACKAGE --pilot
jq '.groups.overall' "$work/pilot/report.json"
python3 -B extensions/rl/test_trials.py
```

The pilot saves an example `config.json`. To prepare all 156 P0 slots use
the commands below. Add `--pilot` to `freeze` for a separate pilot plan.
Preserve the returned manifest digest and the operator code independently.
An environment seed of 7 fixes the fault and public inputs. The plan draws
one private seed per assignment and shares it across clients and attempts.
Only the model sampling seed changes within each triple.

```bash
runner=extensions/rl/trials.py
plan="$work/plan.json"
python3 -B "$runner" freeze "$work/pilot/config.json" "$plan" > "$work/index.json"
pin=$(jq -r .sha256 "$work/index.json")
python3 -B "$runner" start "$plan" --pin "$pin" counter/repair/11/prime "$work/attempt"
# After the host has completed and graded the planned attempts
python3 -B "$runner" report "$plan" --pin "$pin" "$work/entries.json"
```

Give the solver only the public reset and restricted actions. Save each
start's `binding` outside the episode. Grade with `chipsim rl curriculum grade`.
For each recorded slot add one object to the entries array with `folder`,
`binding`, the grade's external `sha256` and `retryIds` for repeated requests.
Missing slots stay missing. Duplicate slots or episodes, changed pins and
retries without a charged request are errors.

Live runs wait for independent grader acceptance and NoHalt review. Freeze
each arm separately. Replace the example's `arm` with `model` or `assisted`,
supply SHA-256 values for `checkpoint`, `base`, `prompt` and `tools`, and
include objects describing `decoding`, `retryPolicy` and `thresholds`.
Use the returned `samplingSeed` in the host. Each model entry must also
include that seed, `client`, `policy` (checkpoint digest), `assisted`,
`turns` as above and an independently reviewed count of `unsupportedClaims`.
The operator must verify actual inference settings and free text against host
logs. These scripts verify episode replay and declared bindings only.

Success rates use scored attempts. Any-of-three and all-three rates require
three scored attempts per client. Missing pairs lack at least one archive.
Excluded pairs include missing pairs, outages and cancellations. Costs sum
all recorded attempts. A zero denominator gives null. The paired result
shows Prime minus Pi over valid pairs and separately over complete triples.
The latter uses a 95% percentile interval from 2,000 assignment resamples
(seed 7), keeping all paired seeds together. Fewer than two complete
assignments give no interval. Small samples and scripted controls provide
no evidence for promotion.

### Private repair candidates

`curriculum audit-split FILE.json` checks a curator-provided array of assignments.
Each row declares `configuration`, `family`, `mode`, `split`, `lineage`,
`equivalence`, `faultFamily` and `source` (lowercase SHA-256 of the RTL bytes).
Family labels are `registers`, `fsm`, `ready-valid`, `fifo`, `arbiter`, `pipeline`,
`memory` and `verification`. Keep related assignments together. Changing a seed
does not create another assignment. Review equivalence classes manually.
Sources must resolve to regular files within the manifest directory. The
public controls, their alternate implementations and timer lineage cannot
enter training or held-out splits.
`curriculum freeze-pool FILE.json --out NEW_DIR` also requires each row's
`path` relative to the manifest and all three splits (`train`, `development`,
`held-out`). It checks source bytes before writing separate snapshots.
Use only trusted private manifests. This creates an **ineligible candidate**
for review. It supplies no private designs or permission to update weights.

Before freezing, qualify private pairs using
`python3 -B extensions/rl/repair_pool.py FILE.json NEW_REPORT.json`.
Each private row also needs a P0 port `interface`, a relative fixed RTL
path `repair`, a relative oracle JSON path `tests`, and their respective
digests `fixedSha256` and `testsSha256`. The oracle supplies `target` and
`regression` traces, each with one `inputs` array in port order and an
`expected` signal object per cycle. Use independent expected values.
Both revisions must compile and pass regressions. Only the original must
fail the target with a known signal value. The report saves the first
mismatch. The operator checks renamed RTL and repeated test suites.
This finite screen cannot prove semantic independence. Keep all pair
metadata, snapshots and traces private pending independent review.

## FIFO repair episodes

Use `chipsim rl help` for the action fields and `chipsim://guide/rl` for this guide.
The CPU development task `fifo-stall-v1` derives a broken design from the
ready/valid FIFO in `examples/design/ready-valid-fifo`. A consumer
stall makes the FIFO repeat a word. The agent sees the interface contract,
the editable module, public checks and edge samples. A separate queue checks the
sealed repair. This profile declares `split=development` and `trainingEligible=false`.
The scripted solution and public starter are development controls.
Keep them out of held-out evaluations and policy updates.

## Give the solver its context

In an `rl-env` checkout, the operator follows `documentation.md` at the repository
root. The solver prompt ships at `extensions/rl/agents.md` under the package root.
For a host that accepts only text, give the solver this short instruction with
the public reset result, then forward only its step receipts.

> Repair the FIFO using the allowed actions. Return one JSON action per turn.
> Read the source, simulate the failure and inspect the trace before editing.
> Send the complete module as the edit text, preserving the interface. Simulate
> your change. Submit the latest passing job ID with a brief explanation.
> If a call is denied, use the latest receipt and remaining budget. Stop at
> submitted or closed. Use finish if you cannot complete the repair.

The controller supplies the digest and request ID for a JSON-only solver.
With Verifiers, the solver calls `instructions` and then `act` with the action,
expected digest and request ID. A host may prefix these names with `chipsim_`.
Keep the full operator guide and the archive out of the solver prompt.

## Try the controller

Use POSIX, Node 22.13 or newer, Python 3.10 or newer, and Icarus Verilog
(`iverilog` and `vvp` on PATH). From a checkout, replace `chipsim` below with
`node scripts/chipsim.mjs`. The local workbench uses only standard Python modules.
For the optional stdio transport, install the SDK with
`npm ci --prefix extensions/mcp` at the package root and add `--transport mcp`
to `demo` or `reset`. The controller opens the existing ChipSim MCP server on
the episode project. Existing MCP clients and tool names stay the same.

```sh
work=$(mktemp -d)
chipsim rl demo "$work/control" > "$work/result.json"
cat "$work/result.json"
pin=$(jq -er '.result.sha256' "$work/result.json")
chipsim rl replay "$work/control" --sha256 "$pin"
chipsim rl replay "$work/control" --sha256 "$pin" --execute "$work/fresh" --transport local
```

The demo reads, simulates, inspects a failing trace, edits, simulates again,
submits and grades. Expect six charged calls and reward 1. The example uses
`jq` for JSON extraction. Keep the trusted SHA-256 separately from the archive.
It covers canonical JSON of the state. The envelope also contains a copy of
the digest. Offline replay needs only `episode.json` in the supplied folder and
the matching implementation. It verifies receipts and recomputes the queue
witness and reward. Execution replay uses a new directory, maps new job and run
IDs, and checks implementation, inventory, tool pins, observations, call costs
and verdict. It uses native grading even for Verifiers archives. It cannot
recreate outages, wall-clock timing or arbitrary external interventions.

## Connect an agent

Run the CLI as a trusted controller. Expose only the reset result and step
receipts to the policy. Keep the episode folder, supervisor commands, unrestricted
workbench, shell and credentials out of its reach. Local public and private
projects run under the controller account. The RTL filter restricts syntax
and edits but provides no OS isolation. Use a disposable isolated worker for
untrusted input, including when using the Docker grading adapter.

```sh
chipsim rl reset "$work/attempt" --calls 12 --seconds 300 --seed 7 > "$work/start.json"
digest=$(jq -er '.result.digest' "$work/start.json")
chipsim rl step "$work/attempt" --id sim-1 --digest "$digest" --input '{"op":"simulate"}'
chipsim rl step "$work/attempt" --id trace-1 --digest "$digest" --input '{"op":"trace"}'
```

- Use a fresh request ID and the latest `result.digest` for each action. Retrying
  identical arguments after interruption recovers the same receipt. A conflicting
  request ID fails. An out-of-profile operation or stale edit consumes a call.
- `read` returns `rtl/rv_fifo.sv`. `logs` and `trace` return bounded simulator
  output and edge samples from the last simulation. Inspect the initial failure
  before editing. Use `--input -` to read JSON from stdin, for example
  `jq -n --rawfile text repair.sv '{op:"edit",text:$text}'` piped to a step.
  Keep the module interface intact. Any edit invalidates the earlier job.
- Simulate again. Send `{"op":"submit","job":"JOB_ID","report":"Repair summary"}`
  with the latest passing `result.observation.job`. The controller verifies project,
  plan, checks and source before sealing the submission. `finish` concedes for zero.
- Run `chipsim rl grade "$work/attempt"` after submission. The private monitor
  samples width/depth pairs 8/4, 3/2 and 16/8. A Python queue checks ordering,
  occupancy, reset, wraparound, stalls and simultaneous transfers. A fresh private
  seed is archived separately from the public seed label. Treat the archive as
  confidential. A public pass alone earns no credit.
- Check `result.result.outcome` in the grade response. Success earns 1 and failure
  earns 0. Infrastructure errors and operator cancellations have null reward.
  Use `chipsim rl cancel "$work/attempt"` between actions or after interruption.
  The top-level `ok` indicates command execution, not design correctness.

## Optional Prime Verifiers v1 controls

From the repository root on Linux x86-64, install the MCP SDK as above.
Use Python 3.12, Docker and a separate virtual environment. Allow time for the
first image build and dependency downloads.

```sh
export CHIPSIM_RL_ROOT="$(mktemp -d)"
venv="$CHIPSIM_RL_ROOT/venv"
uv venv --python 3.12 "$venv"
uv pip install --python "$venv/bin/python" -r extensions/rl/requirements-verifiers.txt
docker build -t chipsim-rl-grader:debian-v1 - < extensions/rl/Grader.Dockerfile
docker image inspect --format '{{.Id}}' python:3.12.8-slim-bookworm chipsim-rl-grader:debian-v1
export PYTHONPATH="$PWD/extensions/rl"
"$venv/bin/vf-validate" chipsim_fifo --runtime.type docker -n 1 --output-dir "$CHIPSIM_RL_ROOT/validation"
"$venv/bin/python" -B extensions/rl/test_verifiers.py -v
```

Keep `CHIPSIM_RL_ROOT` private and retain it after the containers exit. Record
image IDs with the report because tags and Debian package versions can change.
The validation hook calls the per-attempt tools, collects only the sealed RTL,
and calls `vf.grade_submission` with isolated scoring and zero retries. The
verifier checks the transferred bytes before staging private inputs. The tests run
two concurrent toolsets and check a repair that only passes the public tests and an image
without a simulator. These scripted checks do not exercise a model or optimizer.

Run `python3 -B extensions/rl/test_episode.py -v` for native controls.

## Expression archives

`chipsim rl expression GROUP_DIR` checks a saved `simulate-v5` group from
the Inkling 2 Mini logic exercises. Supply a directory containing
`report.json` and eight session JSON files. The command checks the recorded
tool calls, action masks, verdicts, rewards and advantages against the report.
It reads existing records without generating new answers or running a
simulation. The result has `trainingEligible=false`.

## External processor projects

Use this operator-only preflight to check a separately installed processor
extension before designing a firmware or subsystem assignment. It accepts
data from a trusted provider. It does not install a plugin, import provider
code, launch a simulation or grant solver access. Existing P0 and FIFO
episodes do not call it.

The version 1 provider declaration uses format `chipsim-processor-extension`.
Supply identifiers for `architecture`, `isa`, `abi` and `trace`, and unique
lists of `processors`, `buses` and `targets`. Each identifier is at most 80
lowercase ASCII letters, digits or `_.+-`, starting with a letter or digit.
The lists declare supported combinations. Select one processor, bus and
target. Pin any required architecture, ISA, ABI and trace with the optional
`--architecture`, `--isa`, `--abi` and `--trace` flags.

Start in `chipsim-rl-env` with [both checkouts](DEVELOPMENT.md#work-on-both-branches)
side by side. The [processor generator](https://github.com/muchmirul/chipsim/blob/main/docs/RISCV.md)
runs from `chipsim-main`. If that checkout is elsewhere, set `PROVIDER`
to its absolute CLI script path. The `compare` target needs the RISC-V
compiler, objcopy, Icarus Verilog and Spike on `PATH`.

```sh
PROVIDER=../chipsim-main/scripts/chipsim.mjs
BRIDGE=extensions/rl/processor-contract.mjs
WORK=$(mktemp -d)
node "$PROVIDER" riscv capabilities > "$WORK/provider.json"
node "$BRIDGE" --cpu picorv32 --bus apb --target compare --isa rv32i \
  < "$WORK/provider.json"
node "$PROVIDER" riscv init "$WORK/soc" --bus apb
```

A compatible declaration has `evidence=null`. Inspect the generated design,
tool choices and command tasks before running them. Execute trusted projects
from `chipsim-rl-env` so the run and evidence check use the same runtime
fingerprint. The optional `main` workbench integration report describes
the generated files. It cannot supply the RL operator's run evidence.
Capture the run ID from `job.run` in the result.

```sh
node scripts/chipsim.mjs design run --project "$WORK/soc" --target compare \
  --wait > "$WORK/job.json"
RUN=$(node -p 'require(process.argv[1]).job.run' "$WORK/job.json")
node "$BRIDGE" --cpu picorv32 --bus apb --target compare --isa rv32i \
  --project "$WORK/soc" --run "$RUN" --require diff:match < "$WORK/provider.json"
```

For evidence, use a target that captures both `processor.v` and
`platform.json` as managed inputs. The platform must record `cpu`, `bus`,
`processorSha256` (exact RTL bytes) and `capabilitiesSha256` (ChipSim
`identity` of the provider declaration). The preflight checks the named
run against current inputs, tool fingerprints, required checks and captured
configuration. Repeat `--require task:check` for every operator requirement.
Missing, stale or incompatible evidence exits nonzero. Record the resulting
run, snapshot, hashes and required check IDs with the experiment.

A match is a compatibility check for reviewed projects. A provider can
declare its own capabilities and supply its own tests. An independent oracle,
isolated grader, pinned provider, private coverage and split qualification
are still needed for training. Both modes always return `reward=null` and
`trainingEligible=false`. No P2 or P3 assignment is registered by this check.
