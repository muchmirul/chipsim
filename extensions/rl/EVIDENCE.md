# P0 hardware controls

**23 December 2026, implementation `d55c47b`, seed 7.** One operator ran the
[CPU controls](../../docs/RL_ENVIRONMENT.md#run-the-controls) from the checkout
and a separate offline npm installation on the same Ubuntu x86-64 host.
All actions were scripted. No model, training data or optimizer was used.

**24 December follow-up.** The [grading audit](../../rl-foundations-audit.md#what-the-grader-missed)
found six additional faulty designs that received full credit on selected
seeds. The original control counts below still describe the recorded run.
The counter rejection test can fail when random traffic omits the trigger.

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
