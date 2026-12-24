# P0 hardware controls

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
