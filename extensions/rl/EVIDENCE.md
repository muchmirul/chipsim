# P0 hardware controls

## Cross-branch checks

**29 December 2026 · local CPU · no model sampling or weight updates.**
The grader ran from an archive of `2395f4aef8a2bd2800fd7ffe01d9d70c5d4a308f`.
The operator tools in this change stay outside the [grader lock](p0-lock.json).
The [reproduction](../../docs/RL_ENVIRONMENT.md#reproduce-the-grader) matched
78/78 verdicts, with 34/34 functional witnesses at seed 7. Local report
digest `f16f891c1fedd7e5a980a66c1b43b6bcb195d756c1021008191f898379fb075d`.
All 26 original pinned successes replayed offline and with new simulations.
The Docker suite passed all 26 tests, including three timer execution
replays. The directed audit and two archived FIFO controls also passed.
The private CPU kit contains the original episodes, pinned source, simulator
and verification commands. A second machine and operator are still required.

The [three-seed pilot](../../docs/RL_ENVIRONMENT.md#three-seed-comparison)
used Prime Agent 0.9.5 and Pi 1.11.0. Both executed the same scripted
counter, stalled FIFO and integrated timer repairs. Each completed nine
attempts, 57 calls and 18 identical simulation retries. All nine pairs
matched with zero denials, missing attempts or exclusions. The environment
seed was 7, the three pairing labels were 11, 22 and 33, and each attempt
allowed 12 calls and 300 seconds. Pilot manifest digest
`21eb1eec4c9d04037a80f88a7b64e27a90347522f6bddb0b723543ed381cfa57`.
A separate run matched eight scenarios per client, including the two
legacy MCP sequences and rejected public-only repairs. These controls test
tool behavior. The 156 model attempts have not started.

Three newly authored [private RTL pairs](../../docs/RL_ENVIRONMENT.md#private-repair-candidates)
passed local qualification twice with identical traces. Each original
failed its target, each repair passed, and both revisions passed their
regression. An inserted cross-split copy with different source bytes was
rejected. The split audit and freeze produced one candidate per split.
No public task was reused as a private repair. Shared port conventions,
semantic overlap and test independence still need independent review.
The pool remains ineligible.

The shared workbench controls ran in a separate checkout of `main`
at `684ee5f2f630a30b1667c3d077d8066acd924e20` plus the new tests.
The same 400 ms task timed out at 100 ms and completed at 10 seconds.
Two concurrent retries after a worker crash launched one generation.
A source edit made the recovered pass stale. The edited target failed.
Removing FIFO replacement readiness after a stall reproduced the same
cycle 13 handshake failure and partial waveform twice. Restoring the
design passed. These tests exercise the workbench and HDL runner.
The restricted P0 solver and its scoring path are unchanged.

## Timer integration

**28 December 2026 · local CPU · scripted actions · zero optimizer updates.**
Base commit `37fd132f1d9f76e86d181320c50b027b2d9e34eb` plus the local
implementation recorded in [the reproduction lock](p0-lock.json).
The grading run captured its source patch under SHA-256
`3216436d66f7a87af6bea74c13408fbcea0614832709a38231f2ee6a007bb978`.
Report SHA-256
`aeff769573998b9b4b1bd7712472a7537205023fd47bc9aaf31eda1ecdf48542`.
The same operator and machine ran the earlier controls. Independent sign-off
remains open. No checkpoint, policy, hosted session or training data was used.

The [pinned runner](../../docs/RL_ENVIRONMENT.md#reproduce-the-grader)
matched **78 of 78** expected results. The 26 assignments took 128 actions.
All six references and six correct alternatives passed. All 34 mutations
had functional witnesses. Six additional public-pass submissions using
mutations from that set earned zero on private checks. The original checkout
also passed its 18 tests, the directed audit and qualification with reduced
witnesses. The expanded Docker suite passed 26 tests, including the 6,000
model schedule checks. Schedule coverage is finite.

For [timer integration](../../docs/RL_ENVIRONMENT.md#timer-integration), the
first divergence was IRQ at cycle 20, relative edge 16. A clear coincided with
a new expiry. The original RTL incorrectly dropped IRQ. A repaired design and
a partial-address implementation both passed public simulation. The private
grader rejected the latter on bus error handling. The regression accepted
the reference and alternative and detected the original defect. All three
controls matched on offline and fresh execution replay.

| Scripted scenario | Calls | Reward | Prime Agent 0.9.5 seconds | Pi 1.11.0 seconds |
| --- | ---: | ---: | ---: | ---: |
| Counter repair | 6 | 1 | 2.70 | 2.44 |
| P0 timer program | 4 | 1 | 1.87 | 1.68 |
| Integrated repair | 7 | 1 | 2.84 | 2.68 |
| Unchanged fault, then finish | 7 | 0 | 2.17 | 2.16 |
| Public-only repair | 7 | 0 | 2.71 | 2.64 |

Both JS loaders used seed 7, 12 calls and 300 seconds per curriculum
episode. After mapping job, episode and submission IDs, observations and call
budgets agreed. Nine deliberate simulation retries per loader returned the
same receipts without additional charges. Neither loader had a denial,
unsupported submission or infrastructure error in these five scripted cases.
Each time is one controller duration during concurrent CPU tests. These
observations cannot estimate model performance or compare client speed.

The separate FIFO MCP controls earned 1 and 0 on each loader. An earlier Pi
FIFO attempt stopped on a changed workbench plan and stale required checks
during submission. It was retained as an infrastructure failure with null
reward. A new run from a fixed source snapshot passed both controls.

Replay the [pass](../../test/fixtures/rl-timer-v1/correct.json) and
[rejected public pass](../../test/fixtures/rl-timer-v1/public-only.json)
from the checkout with the Docker image installed. These public logs contain
scripted solutions. Keep them away from solvers and learners.

```bash
CHIPSIM_RL_DOCKER=1 python3 -B extensions/rl/test_curriculum.py Isolated.test_public_fixtures -v
```

The private archives remain with the operator. Repeat the pinned controls on
a second clean host before accepting the environment. The matched frozen-policy
pilot, 156 development sessions, split approval and learner checks remain open.

## V2 grading

**24 December 2026 · implementation `d7c09d9` · `p0-development-v2`**.
One operator ran the controls on CPU with Python 3.12.3, Node 22.23.1 and
the Docker image recorded [below](#reproduction). No model ran and no weights
changed. The profile remains ineligible for training.

The [six audit submissions](../../rl-foundations-audit.md#what-the-grader-missed)
each passed public simulation and received **0** on the private v2 grade.
All six previously earned 1 on v1. The tests also accepted six alternative
correct implementations and caught six additional faulty variants outside
the qualification catalog. An incomplete grader schedule returned an
infrastructure outcome with null reward.

| Circuit | Seed 7 cycles | Witnessed faults | Selected required coverage |
| --- | ---: | ---: | --- |
| Counter | 391 | 5 | 16 loads, 16 reset states, 128 state/control combinations |
| Handshake FSM | 296 | 5 | 64 state/input combinations including reset |
| One-entry buffer | 196 | 4 | 8 handshakes, 2 reset levels, 16 dequeued data patterns |
| Four-entry FIFO | 440 | 6 | 20 handshakes, 5 reset levels, 16 dequeued data patterns |
| Register bank | 238 | 5 | 64 address/operation pairs, 3 denied-write checks, 32 data readbacks |
| Interrupt timer | 481 | 9 | 64 address/operation pairs, 3 denied-write checks, 64 register patterns, 7 expiry cases |

The seed 7 qualification ran the six references and 34 mutations through
Icarus. Each retained mutation had a reduced reproducer. Separately, the
Python tests checked required coverage for seeds 0–999 in every family.
Those 6,000 schedules were checked against the reference model. Only selected
seeds ran through the simulator. Finite coverage can still miss other defects.

The checkout ran 26 scripted assignments in 128 actions. An offline npm
installation on the same host replayed all 26 v2 archives from recorded
samples and reproduced all 26 with fresh execution. The same installation
replayed the 26 historical v1 archives offline with their original outcomes.
This leaves independent machine and operator reproduction open.

Prime Agent 0.9.5 and Pi 1.11.0 extension loaders agreed on scripted actions,
budgets and grades for the v2 timer program and both original FIFO controls.
No live model or interactive client was evaluated. Type checking and
`npm run verify` passed with 281 tests passed, 173 skipped and zero failed.
The terminal checks passed. Private PDF validation was unavailable.

The implementation digest was
`df0c4288b907c9899386ca1ffd0db1246e8c96b685cd4f20b36fe1f680431a0d`.
The seed 7 report digest was
`01363d56496405a973e0dc8c767b8986669638691b2857588a001b5522f8ce79`.
Report hashes include timing. Compare coverage, witnesses and tool pins on
a new run. Use the [operator commands](../../docs/RL_ENVIRONMENT.md#run-the-controls)
and the following checkout checks with the Docker image installed.

```bash
python3 -B test/fixtures/rl-p0-audit.py
CHIPSIM_RL_DOCKER=1 python3 -B extensions/rl/test_curriculum.py -v
```

All 18 tests passed. Expect six public passes with private reward 0 from
the audit. Verify the full report before interpreting a run as successful.

## Historical v1 controls

**23 December 2026, implementation `d55c47b`, seed 7.** One operator ran the
[CPU controls](../../docs/RL_ENVIRONMENT.md#run-the-controls) from the checkout
and a separate offline npm installation on the same Ubuntu x86-64 host.
All actions were scripted. No model, training data or optimizer was used.

## Reference and fault checks

| Circuit | Reference cycles | Compiling faults exposed | Total edges in reduced triggers | Elapsed seconds |
| --- | ---: | ---: | ---: | ---: |
| Counter | 102 | 4 | 9 | 1.13 |
| Handshake FSM | 104 | 4 | 11 | 2.11 |
| One-entry buffer | 131 | 3 | 8 | 1.58 |
| Four-entry FIFO | 135 | 5 | 29 | 3.75 |
| Register bank | 111 | 4 | 12 | 2.82 |
| Interrupt timer | 240 | 8 | 38 | 16.29 |

Each reference passed. Each mutation changed one site. Every reduced trigger
reproduced the original first divergent signal and values while the reference
continued to pass. The reduction tests legal single-edge deletions. Timings
include Docker launches during concurrent validation and depend on the host.
The qualification report's canonical SHA-256 was
`f75469067830a46e8cdc24e6f27cb919a0bc6df3a9efab9e2c0694822033b997`.
Expect new timings and report digests on rerun.

- **Timer.** With prescale 1, period 3, interrupts enabled and periodic mode,
  the first interrupt appeared at edge 8 relative to the enable write.
  Acknowledgement cleared it at 9. Simultaneous acknowledgement and expiry at
  16 left it asserted. Both the Python cycle model and the reference RTL
  were checked. Tests also cover disabled writes, masking, zero timing and reset.
- **Register programming.** The fixed [experiment](curriculum/bank.chip)
  issued eight transactions. Five reads of CTRL and DATA agreed with the RTL.
  The experiment covers storage masks and retention. Pins, automatic status,
  interrupt timing and native firmware are outside this comparison.
- **Queues.** The compliant producer held valid and payload over stalls.
  Separate changing-payload stress vectors were excluded from scoring.
  Queue depths here are one and four. The older FIFO has separate controls.

## Episode and client checks

One known solution for each of the 26 assignments passed, totaling 128 actions
and 34.54 seconds summed across episodes, including overlapping attempts.
All 26 archives passed offline verification and fresh package execution.
The controls include four modes per circuit and program mode for the two
peripherals. This verifies the test harness. It does not estimate model accuracy.

| Scripted action sequence | Prime Agent 0.9.5 loader | Pi 1.11.0 loader |
| --- | --- | --- |
| Original FIFO repair via MCP | 6 calls, reward 1 | 6 calls, reward 1 |
| FIFO repair passing only public checks | 6 calls, reward 0 | 6 calls, reward 0 |
| P0 timer program | 4 calls, reward 1 | 4 calls, reward 1 |

The native extension comparison exercised the installed JavaScript package
loaders. The installed Prime Agent **CLI** is 0.10.0. Its end-to-end session
and ACP behavior remain unmeasured. The original FIFO Verifiers setup passed
gold and no-op validation plus the three opt-in toolset, public-only and
outage tests. The P0 extension uses its own Docker runner.

## Reproduction

Use revision `d55c47b` for these original v1 results. The same curriculum
commands on the current branch exercise v2.

Use Node 22.23.1, Python 3.12.3 and the Docker image from
[Grader.Dockerfile](Grader.Dockerfile). The local image ID was
`sha256:a04b1cba0b8cc361a1997486c4315068f052616d4a86d4db89ad2e8851366040`.
The curriculum implementation digest was
`9a661147a3711f0f1569893c48853100688a7ae30c23c054fc7010cd1fdfaf20`.
Building the image later may resolve different Debian packages. Record actual
pins on each machine. Use a private output directory outside the repository.

```bash
work=$(mktemp -d)
node scripts/chipsim.mjs rl curriculum qualify "$work/controls" --seed 7
node scripts/chipsim.mjs rl curriculum bank-check "$work/bank"
CHIPSIM_RL_DOCKER=1 python3 -B extensions/rl/test_curriculum.py -v
node extensions/rl/parity.mjs "$work/hosts" "$(npm root -g)/prime-agent" "$(npm root -g)/@earendil-works/pi-coding-agent"
```

The last command assumes both JS loaders are installed at those paths.
All 11 curriculum tests passed. `npm run verify` reported 281 passed, 173
skipped and zero failed. Type checking and offline installation passed.
Private vendor PDF acceptance was unavailable. The 61-tool workbench inventory
was unchanged.

The [curriculum plan](../../plan-temp.md#order-of-execution) still requires
independent reproduction, matched frozen-model trials, private task review,
training-path validation and approval before weight updates. The proposed
1,650 configurations and 13,200 trajectories are capacity targets.

## Progressive hardware controls

2 January 2027, local CPU. No model sampling, optimization or held-out
benchmarks. This is a separate development profile. Reproduce from a
fixed checkout with the [operator instructions](../../docs/PROGRESSIVE_RL.md)
using `qualify NEW_DIRECTORY --seeds 0 1 2 3 4 --transport mcp --liberty LIBRARY --execute`.

| Scripted control | Expected outcome | Observed |
| --- | --- | ---: |
| Known correct answer on each family | Accepted | 50/50 |
| Broken design or unchanged area baseline | Rejected | 50/50 |
| Pass only the visible expression inputs | Zero reward | 5/5 |
| Retain a healthy multi-file design | Accepted unchanged | 5/5 |
| Re-execute these episodes and compare evidence | Same outcome and observations | 110/110 |
| Additional fault checks across all ten families | Detected by independent behavior | 105/105 |
| Faults surviving the public examples | Detected by scripted extra tests | 50/50 |

The area exercise selects between fixed architectures. The two working
alternatives compute the same modular sum, with one adder after an input
mux or two adders before output selection. Each row reports the parallel
baseline followed by the shared adder.

| Bits | Generic cells | Mapped area | Setup slack (ns) | Estimated power (µW) |
| ---: | ---: | ---: | ---: | ---: |
| 4 | 41 → 18 | 38.836 → 25.270 | 1.375 → 1.401 | 14.74 → 10.50 |
| 5 | 60 → 27 | 54.796 → 34.314 | 1.375 → 1.305 | 19.94 → 14.26 |
| 6 | 73 → 33 | 70.756 → 41.230 | 1.326 → 1.281 | 26.66 → 18.21 |
| 7 | 92 → 42 | 81.662 → 48.944 | 1.277 → 1.250 | 31.12 → 22.27 |
| 8 | 105 → 48 | 96.558 → 56.126 | 1.280 → 1.201 | 37.99 → 26.18 |

The smaller implementation traded some timing margin for area at five to
eight bits. All ten measurements had positive hold slack. These are mapped,
pre-layout estimates for a 2 ns clock with 0.2 ns I/O delays and 0.005 pF
load at a single corner. Power uses default switching activity. The flow
uses independent Icarus observations and a combinational Yosys SAT check.
Generic cells and Liberty area units are separate quantities.

Node 22.23.1, Python 3.12.3, the local P0 Docker image identified in
[p0-lock.json](p0-lock.json), Yosys 0.70+286 and OpenSTA 3.1.0 were used.
The external Nangate45 typical Liberty file had SHA-256
`8d540a4d4cf6d09d27c87ad067857a9c0c2eeb023ab7a56e058cd3113db4e9b1`.
Fresh episode IDs, private random sequences and archive hashes vary.
Independent operator reproduction, training approval and measured
policy improvement remain open.

### Clocked control coverage

The table compares the number of required combinations reached by the
initial examples plus seeded traffic against the expanded schedule.
Both use exercise seed 0 and stimulus seed 0. Each column counts distinct
combinations. A row with `rst` asserted counts the state right before reset.

| Exercise | Control combinations checked | Earlier | Expanded |
| --- | --- | ---: | ---: |
| Sequence | Matched prefix × reset × enable × input bit | 19/24 | 24/24 |
| FIFO | Occupancy × reset × push × pop | 17/24 | 24/24 |
| Arbiter | Turn × reset × request mask × acknowledge | 25/32 | 32/32 |
| Pipeline | Stage validity × reset × flush × hold × valid | 34/64 | 64/64 |
| Memory | Reset × read and write addresses × byte subfields | 65/128 | 128/128 |
| Integration | Empty or loaded × reset × select × enable × write × address | 40/64 | 64/64 |
| Regression | Counts 0 and 1 × all controls, plus an event at saturation | 24/33 | 33/33 |

The coverage checker reconstructs state before each input and verifies
each combination on the actual sequence. It does not enumerate all data,
histories or circuit states. The `test_fixed_control_matrix_catches_reset_priority_gaps`
Docker test in [test_progressive.py](test_progressive.py) compares the
two schedules. Two priority defects passed the 201-row pipeline test and
a masked write during reset passed the 199-row memory test. The expanded
585-row pipeline and 1,223-row memory simulations caught all three.
Healthy controls passed both expanded schedules.
