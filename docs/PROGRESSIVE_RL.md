# Progressive hardware exercises

Use `rl progressive` from the `rl-env` checkout. This CPU profile exercises
the agent's experiments, localization, repair, preservation of working
behavior and resource use. The published exercises and all scripted
controls are development-only. The separate P0 runner and its historical
replay pins remain available. The six steps here do not change P0–P3
readiness or approve a training split.

## Choose an assignment

| Step | Families | What the independent check tests |
| ---: | --- | --- |
| 1 | `expression`, `saturate` | Exhaustive bit-vector arithmetic, output width, carry and saturation |
| 2 | `sequence` | Overlapping 101 detection with disabled cycles and reset |
| 3 | `fifo`, `arbiter`, `pipeline`, `memory` | Full replacement, fair turn updates, flush priority and masked read/write collisions |
| 4 | `integration` | Correct connections across a decoder, clocked store and top-level peripheral |
| 5 | `regression` | Select the right file in an event counter, preserve existing behavior and recognize healthy starters |
| 6 | `share` | Compare equivalent architectures under a synthesis budget and optionally check mapped area, power and slack |

Use an earlier step to isolate a failed skill. In a later step keep logging
whether the solver found the first mismatch, reproduced it and preserved
working behavior. Require fresh evidence across seeds before advancing.
The same ten exercise families are unsuitable as a benchmark of
generalization or as a training corpus.

## Run the controls

Use Node 22.13+, Python 3.10+ and a local Docker daemon. Follow the
[Docker setup](RL_ENVIRONMENT.md#run-the-controls) once. The controller
pins the local `chipsim-rl-grader:debian-v1` image ID at reset. No images
are pulled during an attempt. Step 6 requires host Icarus, vvp and Yosys
with SAT. For MCP install the optional SDK in `extensions/mcp`. For a
mapped study provide a compatible, operator-owned Liberty library and
OpenSTA on PATH. Use a stable checkout throughout each attempt.

```sh
work=$(mktemp -d)
node scripts/chipsim.mjs rl progressive list
node scripts/chipsim.mjs rl progressive demo "$work/fifo" --family fifo
node scripts/chipsim.mjs rl progressive demo "$work/negative" \
  --family expression --control public-only
node scripts/chipsim.mjs rl progressive qualify "$work/controls" \
  --seeds 0 1 2 3 4 --transport mcp --execute
```

Append `--liberty /absolute/path/to/cells.lib` to `qualify` or a `share`
demo or reset for direct area, slack and power measurements. Without it,
the objective is the generic Yosys gate count. `--transport mcp` selects
a fresh stdio connection for read-only source indexing and the constrained
architecture flow. Solver-authored RTL always runs in the isolated simulator.
The optional native solver extension is a separate client of the supervisor.

`qualify` runs 22 scripted controls per seed. For each family it accepts a
known solution and rejects a broken one. The two additional controls preserve
a healthy repository and reject an expression that passes the visible cases
but fails one truth-table input. It separately tests all 21 starter and
architecture faults. Ten further controls, one per family, must pass the
original examples and fail the scripted experiment.
The command requires every control to agree and writes `qualification.json`
under a new private folder. `--execute` rebuilds the evidence by running
the simulator and architecture measurements again. The default replay
reconstructs results from recorded observations.

## Run a solver

1. Create a private parent directory. For example run
   `node scripts/chipsim.mjs rl progressive reset "$work/attempt" --family integration --seed 4 --calls 12 --seconds 300`.
   Give the solver only the [progressive instructions](../extensions/rl/agents.md#progressive-hardware-solver)
   and the public result. Use `instructions FOLDER` to recover the current
   digest, phase and remaining calls.
2. Accept one bounded JSON action at a time. Send
   `node scripts/chipsim.mjs rl progressive step FOLDER --episode UUID --id s1 --digest CURRENT --input -`
   with the action on stdin. Pass the returned public receipt to the solver.
   The digest advances with every accepted turn, including invalid actions.
   Retry a lost response with the identical ID, action and previous digest.
   A pending interrupted operation is unscored.
3. The native alternative is to set `CHIPSIM_RL_EPISODE` to the private
   absolute folder in the supervisor and register only
   `extensions/rl/progressive/solver.ts`. It exposes `chipsim_instructions`
   and `chipsim_act`. Remove general filesystem, shell, MCP and grader
   access from the solver. The extension does not isolate other agent tools.
4. Stop sampling at `submitted` or `closed`. As operator run
   `node scripts/chipsim.mjs rl progressive grade FOLDER`. Save its `sha256`
   separately. Verify with `node scripts/chipsim.mjs rl progressive replay FOLDER --sha256 PIN --execute`.
   Use `cancel FOLDER` for an open attempt. Never pass control scripts,
   the episode directory, grading output or reference code to a solver.

## Reward and evidence

The isolated simulator receives the fixed module interfaces, bounded RTL
and an input monitor. The Python checker computes pin values independently.
Each public job rechecks the starter on the same rows. A trace includes
only public signals. Editing, changing architecture or adding an experiment
invalidates the submission job. The private grader checks the original,
a known-good control and the final submission on the same fresh challenge.
The positive control must match. Before simulation the operator checks
the actual schedule against [required control combinations](../extensions/rl/EVIDENCE.md#clocked-control-coverage).
Each clocked exercise includes deterministic setup and transition tests
as well as seeded traffic. A missing case prevents scoring. The two small
combinational families require all input combinations. The architecture
family uses the separate SAT gate. A new test earns credit only when a
known fault diverges on a stimulus window absent from the public examples.
The integration exercise requires the two fixed modules and connections
through two internal wires. Reimplementing the peripheral in the wrapper
is outside that task.

The controller binds the Docker image, Python and implementation digests,
the managed ChipSim runtime and, for the architecture case, host tool
identities and library hash. These pins are checked again during grading.
The architecture measurement verifies its actual copied library and
managed toolchain against reset. An executed replay requires the original
runtime. For recorded replay the archive must match an external pin.

| Component | Normal repair | Architecture |
| --- | ---: | ---: |
| Independent correctness | 0.60 | 0.40 |
| Preservation of previous passes | 0.10 | 0.10 |
| Verified diagnosis, or correct retention | 0.10 | 0.10 |
| New stimulus that detects a starter or architecture fault | 0.05 | 0.05 |
| Detect a separate fault that survived the public examples | 0.05 | 0.05 |
| Economy, full credit through six actions | 0.10 | 0.10 |
| Verified resource improvement | — | 0.20 |

Every component is zero for incorrect behavior, a regression, an unmet
architecture target or an invalid final submission. Infrastructure
failures and operator cancellations receive `null`. A diagnosis must
cite the original job's first failing signal and step and the injected
source file and line. A healthy review earns retention credit only if
the source is unchanged. Experiment credit is independent of the solver's
own pass claims. Timeouts on the agent budget count as failures.

Step 6 restricts the solver to named, operator-authored implementations.
The host [RTL review](RTL_REVIEW.md) remeasures both implementations,
including a combinational SAT proof. A passing choice saves at least 15%
of the selected area metric. With a library it also requires nonnegative
setup and hold slack and no increase in estimated power at a 2 ns period,
0.2 ns I/O delays and 0.005 pF load. These measurements are single-corner,
pre-layout estimates with default activity. Generic cells have unit cost.
The profile covers neither arbitrary untrusted host synthesis nor routed
signoff.

For a quick regression run use
`CHIPSIM_TEST_PROGRESSIVE=1 node --test test/rl-progressive.test.js`
with Docker and the MCP SDK. See the [measured controls](../extensions/rl/EVIDENCE.md#progressive-hardware-controls)
and the [independent benchmark workflow](RTL_COMPARISON.md).
