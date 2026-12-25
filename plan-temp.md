# ChipSim RL curriculum for hardware design, verification and programmability

**Planning baseline — 23 December 2026, branch `rl-env`, revision `631379f`.** This document proposes the task curriculum. The [environment plan](chipsim-rl-env-plan.md#execution-order-and-acceptance-gates) governs readiness and the [operator runbook](documentation.md) describes what works today.

**Goal.** Teach an agent to turn a specification into working hardware, program it, diagnose failures from evidence and verify the result independently. Start with combinational logic and arithmetic, then add storage and clocked circuits. Use a programmable interrupt timer as the first end-to-end project. Eventually require the agent to integrate RTL, firmware and verification across a complete subsystem.

## Implementation status on `rl-env`

**24 December 2026 · P0 v2 passes local grading controls.** The
[foundations audit](rl-foundations-audit.md) found one false reward in each
family. The [v2 grader](extensions/rl/EVIDENCE.md#v2-grading) rejects all
six cases and detects 34 faults. Independent reproduction remains open.
The following baseline describes the original v1 controls.
See the [P0–P3 status table](README.md#rl-curriculum-progress) and the
[control report](extensions/rl/EVIDENCE.md) for implementation `d55c47b`.

- The [P0 runner](docs/RL_ENVIRONMENT.md#p0-curriculum) covers a counter,
  handshake FSM, one-entry buffer, FIFO, register bank and interrupt timer.
  All 26 scripted solutions passed in 128 actions. Independent checks exposed
  all 28 injected faults. The six circuits are the current subset of P0.
- The same operator replayed all 26 episodes from an installed package on
  the same machine. Prime Agent and Pi extension loaders agreed on three
  scripted sequences. Independent reproduction and live model trials remain open.
- Timer assignments A–E run on CPU. Native firmware and integration (F–G)
  remain planned. The 1,650 configurations and 13,200 trajectories below
  are targets. No approved private training pool exists for this curriculum.
- All three profiles, `p0-development-v2`, `p0-development-v1` and `fifo-stall-v1`, have `trainingEligible=false`.
  These controls produced zero optimizer updates. The separate NoHalt
  expression experiment does not establish P0 hardware competency.

The [processor preflight](docs/RL_ENVIRONMENT.md#external-processor-projects)
checks separately generated projects and current run evidence for future
firmware and subsystem tasks. The processor extension stays in its own
checkout. This check awards no reward and leaves P0–P3 readiness unchanged.

## Readiness at each level

Develop and test P0–P3 environments in parallel as dependencies allow.
Apply the following two decisions separately to each level.

| Decision | Evidence required |
| --- | --- |
| Can training begin on this level? | Independently reproduce the correct and faulty controls. Verify grading, isolation and client behavior. Review disjoint training, development and held-out tasks. Validate token masks, probability replay, checkpoint restore and rollback. Obtain approval for the training profile. |
| Has the model passed this level? | Evaluate a frozen checkpoint on unseen tasks. Measure verified solves by family, valid tool use and unsupported claims. Check earlier skills for regressions and record the checkpoint and evidence. |

For P0, first qualify its environment. For P1–P3, begin training only when
the new environment is ready **and** the model has passed the preceding
level. Evaluate P3 against its own integration criteria. During later training,
retain earlier skills using eligible training examples from previous levels.
Keep held-out tasks separate.

**Passing thresholds are still undecided.** Before evaluation, record the
minimum solve rate by family, tool-use requirements, sample size and allowed
regression on earlier levels. Link the results and checkpoint before marking
a model as passed. A scripted control cannot satisfy this decision.

## Starting point and immediate decision (planning baseline)

The original branch baseline had one [FIFO repair episode](docs/RL_ENVIRONMENT.md), local and MCP transports, an optional Prime Verifiers integration and [two public replay controls](test/fixtures/rl-fifo-v1/README.md). A correct repair earns 1. A repair that passes the public test but fails the private queue earns 0. Both fixtures belong to development. Keep `fifo-stall-v1` at `trainingEligible=false`. Its scripts, traces, seeds and solutions must stay out of training and held-out scoring.

Continue the frozen NoHalt expression experiment under its existing review rules. Develop and qualify the module environment separately on CPU. Do not switch the simulator, reward or task distribution inside the running experiment. A new training profile needs its own task split, run ID, pins, output directory and approval. The current branch has no optimizer.

## Foundations before expansion

Independently repeat the [v2 checks](rl-foundations-audit.md#first-acceptance-gate).
In parallel add a combinational interface, small exhaustive arithmetic tasks and
clocked storage tests. Keep the six current circuits as development controls.
Introduce multi-file builds at P1 and carry the timer from RTL to compiled
firmware, subsystem verification and a scoped local release at P3. See the
[audit and tool references](rl-foundations-audit.md#proposed-progression-and-references)
for the proposed checks and limits.

### Original five development priorities

| Order | Foundation | First deliverable | Evidence that it works |
| --- | --- | --- | --- |
| 1 | Sequential logic and finite state machines | A resettable counter and a request/acknowledge controller | An independent cycle model detects off-by-one transitions, missed enables, reset priority errors and illegal state recovery |
| 2 | Ready/valid and FIFO | A family of independently authored queues and one-entry buffers | A reference queue detects loss, duplication, reordering, unstable stalled data and incorrect full or empty behavior |
| 3 | Programmable register bank | A small memory-mapped peripheral and a configuration experiment | A bus monitor verifies address decoding, reset values, masks, access permissions and side effects |
| 4 | Programmable timer with interrupts | Timer RTL, register-level program and independent interrupt monitor | A private schedule verifies exact event cycles, masking, acknowledgement and reconfiguration |
| 5 | Fault injection and verification | Reusable fault generators and tasks where the agent writes tests | Correct designs pass. Each retained fault has a reproducible witness. Hidden mutants measure detection independently |

Build the fault generator alongside the first counter. Reuse it for each subsequent family. Introduce one new difficulty at a time so a failure can be attributed to the circuit, program, test or interface.

## Curriculum and progression

| Priority | Tasks | Skills and acceptance criteria |
| --- | --- | --- |
| P0 | Boolean gates, muxes, decoders, encoders and truth tables | Derive a complete function from a specification. Check bit ordering and reject missing or conflicting cases without requiring a clock. |
| P0 | Adders, comparators, shifters and ALU | Verify widths, signedness, carry, overflow and truncation. Exhaust small inputs and test held-out parameter values. |
| P0 | Flip-flops, ROM and small synchronous RAM | Specify reset, enable, read latency and collisions. Check structurally for unintended storage, loops and undriven outputs. |
| P0 | Registers, shift registers, counters, FSMs | Clocked state, reset, enable, saturation, rollover and concurrent events. Compare pre-edge inputs and settled post-edge state separately. |
| P0 | Ready/valid buffers and FIFOs | Exercise stalls, wraparound, full replacement, simultaneous push/pop and reset during traffic. Verify every accepted word against a queue. |
| P0 | GPIO, register maps and timers | Program an existing device, implement a compatible peripheral and diagnose software-visible timing faults. |
| P0 | Waveform debugging and testbench generation | Find the first divergence, cite cycle and signal, then produce a reproducer. Require tests to pass correct designs and expose hidden faults. |
| P1 | Architecture and budgets | Compare serial and pipelined implementations with a fixed workload, latency and throughput requirements. Revisit area and clock estimates after synthesis at P2. |
| P1 | Hierarchical RTL and parameterized reusable blocks | Bind sources to a manifest, test multiple widths and depths, check port compatibility and keep expected results independent of generated interfaces. |
| P1 | Fixed-priority and round-robin arbiters | Mutual exclusion, fairness under documented assumptions and bounded service where the contract promises it. |
| P1 | Pipelined datapaths, SRAM and register files | Latency, throughput, bubbles, flushes, hazards, byte enables and specified read-during-write behavior. |
| P1 | PWM, UART, SPI, APB and AXI-Lite | Program timing and modes, handle backpressure and verify transactions against independent monitors. |
| P1 | Programmable FSMs, instruction decoders, microcoded engines and drivers | Define legal control words, load programs, check illegal instructions and compare each retired operation with a reference interpreter. |
| P2 | Interrupt controllers, DMA and RISC-V peripherals | Coordinate priorities, acknowledgements, bounds, data movement and actual compiled firmware with matching RTL or an emulator. |
| P2 | Clock domain crossing and asynchronous FIFOs | Exercise independent clocks, resets and pointer crossings. Require structural checks and relevant properties. Digital simulation alone cannot establish metastability safety. |
| P2 | Formal verification, synthesis and PPA | Prove scoped invariants and inspect counterexamples. Compare power, performance and area only after functional qualification under a pinned flow. |
| P3 | Multi-file subsystems | Integrate a processor, bus, memory, interrupts and peripherals. Run an application and independently check the externally observable result. |
| P3 | Physical implementation and engineering changes | Pin the target and constraints. Check mapped behavior, placement, clocks, routing, setup and hold, DRC and LVS. Repair a late failure and regenerate downstream evidence. Add scan checks on supported targets. |
| P3 | Local release and bring-up diagnosis | Rebuild a scoped archive, verify provenance and diagnose supplied traces. Record external manufacturing and sample evidence separately. |

## Six ways to exercise the same hardware

Keep the specification fixed across modes. Change the writable artifact, available observations and grading rule. Reserve related variants for the same data split.

| Mode | Agent output | Independent decision |
| --- | --- | --- |
| Implement | Synthesizable RTL from a public interface and timing contract | Compile and compare against hidden transactions and a reference implementation |
| Repair | Reproducer, RTL patch and fresh passing job | Confirm the initial defect, grade the submitted source digest and rerun regression cases |
| Diagnose | First divergent signal, cycle, expected and actual values, cause and minimal trigger | Reproduce the witness and check whether the proposed mechanism explains the fault |
| Verify | Self-checking testbench or stimulus sequence | Pass correct RTL and detect independently confirmed hidden defects. Report coverage separately |
| Prove | Assertions, assumptions and proof configuration | Reject vacuous or contradictory assumptions. Record proof depth, scope, witnesses and unresolved properties |
| Optimize | Functionally equivalent candidate with measured cost | Verify equivalence first, then measure improvement under identical constraints, libraries and tool versions |

Programming cuts across these modes. A task can freeze the hardware and ask for a program, freeze the driver and ask for compatible RTL, or permit both in a co-design task. An external monitor must still enforce the original specification.

## Programmability track

| Layer | Proposed exercise | Observable result |
| --- | --- | --- |
| Register-level experiments | Use [`.chip` programs](docs/PROGRAMMING.md) on compatible models to drive GPIO, configure a timer, poll status and acknowledge interrupts | Time-stamped register transactions, pin transitions and checked expectations |
| Programmable hardware | Build a runtime-configurable datapath or sequencer with an explicit loader and declared control-word format | Compare the loaded image, decoded operations, state transitions and outputs with an independent interpreter |
| Native firmware | Compile a C or assembly driver with a pinned cross-toolchain for a selected CPU platform | Bind ELF or HEX to the target and verify bus transactions, interrupt service and device outputs |
| Hardware-software co-design | Integrate a driver, RTL peripheral and bus interface under one public contract | Cross-test candidate firmware against reference hardware and candidate RTL against a reference driver before testing the pair |

Keep the experiment language, finite program images and native firmware distinct. Use the [register bank model](docs/REGISTER_BANKS.md) for early programming exercises. Add and qualify a bus driver that applies equivalent transactions to RTL before claiming model-to-RTL parity. A source-level experiment does not establish firmware execution.

## First end-to-end project — programmable interrupt timer

The following is a proposed reference specification. Freeze its semantics before generating tasks. Use a single clock, aligned 32-bit register accesses, one accepted transaction per rising edge and active-high synchronous reset. Reserved bits read zero and ignore writes. Reject unmapped and misaligned accesses without side effects.

| Offset | Register | Access | Reset | Defined behavior |
| --- | --- | --- | --- | --- |
| `0x00` | CTRL | RW | 0 | Bit 0 enables counting. Bit 1 selects periodic mode. Bit 2 is a write-one soft reset pulse and reads zero. |
| `0x04` | PRESCALE | RW | 0 | Generate one tick every PRESCALE + 1 enabled clock edges. |
| `0x08` | PERIOD | RW | 0 | Expire on a tick when the old COUNT equals PERIOD. |
| `0x0C` | COUNT | RO | 0 | Current count. Ignore writes. |
| `0x10` | IRQ_ENABLE | RW | 0 | Bit 0 gates the interrupt output. |
| `0x14` | IRQ_STATUS | RW1C | 0 | Bit 0 records a sticky expiry. Writing one clears it unless a new expiry occurs on the same edge. |

- Hard reset wins over all operations. Soft reset clears enable, count, divider phase and pending status. Preserve mode, timing registers and interrupt enable. Ignore the other CTRL bits on a soft reset write.
- Enable takes effect on the next rising edge after the write. A CTRL write without soft reset applies bits 0 and 1, clears phase and count and suppresses counting on its write edge. Disabling leaves pending status intact. Accept timing writes only while disabled. Ignore them while enabled.
- On a non-expiring tick increment COUNT. On expiry clear COUNT and phase, set pending status and clear enable in one-shot mode. Periodic operation continues. IRQ equals `IRQ_ENABLE[0] && IRQ_STATUS[0]`, independent of the counter enable.
- Score reads against pre-edge state and outputs after the edge settles. Record the clock convention in each fixture. Include simultaneous status acknowledgement and expiry, pending interrupt unmasking, zero timing values and reset during counting.

**Worked control.** Program PRESCALE = 1, PERIOD = 3, IRQ_ENABLE = 1 and CTRL = 3. Label the enable write edge 0. Ticks occur on edges 2, 4, 6 and 8. The first expiry asserts IRQ at edge 8. Acknowledge on edge 9 and expect IRQ low. The next expiry is edge 16. An acknowledgement on edge 16 must leave IRQ high. Verify the same event schedule independently of the agent's report.

| Assignment | What the solver can change | Evidence for acceptance |
| --- | --- | --- |
| A. Implement | Timer RTL | Correct register semantics and expiry schedule under hidden configurations |
| B. Program | Configuration sequence | Required event frequency and mode using legal writes only |
| C. Repair | Faulty RTL | Reproduced fault and a passing sealed revision |
| D. Verify | Testbench | Detect hidden timer faults without false alarms on correct designs |
| E. Diagnose | Report and reproducer | Earliest divergence and correct explanation of the missed or repeated IRQ |
| F. Write a driver | Firmware | Native execution configures, handles, acknowledges and stops the peripheral |
| G. Integrate | Driver and RTL | Both cross-tests and the combined system pass independent end-to-end checks |

Build A–E on CPU first. F and G require the target CPU, compiler and execution adapter to be qualified separately.

## Fault generation and stimulus

1. Start from a reviewed known-good design and a separately written oracle. Record the implementation, mutation rule, parameters and generator seed.
2. Inject one defect per initial case. For FIFOs vary pointer advancement, wraparound, reset, duplication, simultaneous transfers, occupancy boundaries, data corruption and parameter limits. For timers vary divider and period comparisons, enable timing, register masks, interrupt gating and clear priority.
3. Prove that the reference passes and the mutant fails on the same legal stimulus. Reduce the failing sequence while preserving the witness. Exclude equivalent, uncompilable or unreachable mutants from functional repair scoring. Keep compile repairs as a separate family.
4. Freeze the vectors, expected behavior and first observable mismatch. Keep the solution and private witnesses inaccessible to the solver. Rerun the witness after any change to the task generator or toolchain.
5. Test the grader against an unchanged mutant, a correct repair, a public-only workaround, a stale pass after editing, a foreign job and a broken simulator. A timeout caused by the solver exhausting its budget differs from an infrastructure outage.

**FIFO stimulus correction.** In the current [vector generator](extensions/rl/chipsim_rl/fifo.py), new input data can be drawn on successive stalled cycles. Add a separate protocol-compliant producer that holds valid and payload stable until acceptance or reset. Check the producer with assertions. Use uniquely tagged words as well as repeated values. Cover full-queue replacement and no empty bypass where the specification requires them. Keep adversarial input changes in a separately labeled robustness profile. Preserve the existing public replay fixtures unchanged.

## Episode, evidence and scoring

Use one lifecycle across task families. Reset a fresh workspace, inspect the public contract, reproduce or implement, simulate, inspect logs and waveforms, edit, rerun, submit an immutable candidate, grade independently and replay. Allow implementation from a blank starter without requiring a pre-existing failure. Expose only the actions needed for the assignment.

- Keep operator instructions, credentials, reference solutions, hidden seeds and grading programs outside the solver context. Isolate untrusted compilation and simulation as well as grading. The original FIFO public simulation runs on the controller host. P0 uses the Docker runner for public and private simulation.
- Bind every submission to the task, source manifest, candidate, toolchain, job and final report. Reject stale evidence and cross-episode references. Preserve raw IDs even when testing alternative display labels.
- Log the exact model inputs, actions, observations, denials, seeds, budgets, timing, tools and version hashes. Track host assistance separately. Confirm that a duplicate request cannot execute twice.
- Begin with binary correctness. Award 1 for verified success and 0 for a completed failure, unsupported claim or exhausted budget. Quarantine infrastructure errors without a training score. For verification tasks freeze required mutant detections and reference-pass conditions before collection.
- Report solve rate by family and mode, regression failures, unsupported claims, first valid action, calls, tokens, wall time per verified solve including failures, and infrastructure exclusions. For test generation also report distinct faults detected and false alarms.
- Recompute scores from archived evidence. Separately reproduce functional outcomes from fresh executions on a second clean machine. Treat new model samples as a statistical comparison across seeds.

## Proposed training pool

These original capacity targets exclude the newly proposed primitive and physical tasks. Revisit the allocation after measuring their pilot costs. Count each eligible configuration once by primary assignment. Keep development, replay fixtures and sealed evaluation additional and disjoint. A new seed alone does not create a new design.

| Primary family | Configurations |
| --- | ---: |
| Registers, counters and programmable peripherals | 150 |
| FSMs | 200 |
| Ready/valid interfaces | 200 |
| FIFOs | 300 |
| Arbiters | 150 |
| Pipelined datapaths | 200 |
| Memory controllers | 150 |
| Verification and debugging | 300 |
| **Total** | **1,650** |

Eight fresh attempts per configuration would produce up to 13,200 trajectories in one pass. Start with a small balanced subset and measure valid actions, mixed outcomes, runtime and storage before expanding. Split by design lineage, functional equivalence and fault family before generating variants. Keep renamed RTL, derived programs and equivalent mutants together. A clean held-out design must never be used to tune prompts, rewards or checkpoints.

## Order of execution

Development checks completed on the implementation branch are recorded
separately from the acceptance gates.

- [x] Rerun both original FIFO controls on the same host and validate the original Prime Verifiers taskset.
- [x] Compare fixed actions through both installed JavaScript extension loaders, including duplicate requests.
- [x] Implement and test P0 references, witnessed defects, timer A–E, edge diagnostics, isolated execution, private split checks and scoring replay.
- [x] Replay all 26 scripted P0 controls with a separately installed package on the same host.
- [x] Version P0 grading, reject the six v1 false rewards, check 1,000 generated schedules per circuit and expose all 34 retained faults locally.

### Acceptance gates

- [ ] **Reproduce v2 grading independently.** Repeat the [directed controls and generator coverage checks](rl-foundations-audit.md#first-acceptance-gate) on a clean machine. Record the implementation, image, outcomes and divergences.
- [ ] **Reproduce the FIFO controls.** Have a second operator replay both public fixtures on a clean installation. Record tool pins, outcomes, exclusions and the first divergence. Confirm that the private grader rejects the public-only repair.
- [ ] **Check client parity.** Replay fixed actions through Prime Agent and a second client such as Pi. Compare observations, budgets, job binding and grades. Verify the Prime Verifiers adapter independently. Keep host-supplied repairs and reports out of unassisted scores.
- [ ] **Qualify a separate training profile.** Add a private task split, independent controls and isolation for untrusted execution. Run a small frozen-weight transfer comparison on new development tasks using the original parent and eligible Phase 1 checkpoints. Keep the public FIFO out of the comparison.
- [ ] **Validate the learning path.** Prove action masking, sampled probabilities, checkpoint restoration and rollback on the new profile before approved weight updates. Use fresh on-policy groups. Report uniform groups and failures. Preserve the Phase 1 baseline for regression checks.
- [ ] **Expand P0 in order.** Qualify logic, arithmetic and small storage, then the counter and FSM, FIFO variants, programmable register bank, timer and verification tasks. Each needs a known-good reference, witnessed mutants, deterministic grading and independent replay. Reuse the existing FIFO as a development control.
- [ ] **Advance training through P1–P3.** Develop later families alongside earlier ones. Apply the [two readiness decisions](#readiness-at-each-level) before advancing training. Publish an evidence report for each family with its scope, revisions, costs, regressions and remaining limits.

**Decision gate.** Judge transfer by independently verified hardware outcomes, including programming and verification tasks. Keep the current expression checkpoint as a control. If a new agent fails before using a tool, correct the interface or supervision in a separate experiment before scaling training. If actions are valid but designs fail, expand the relevant hardware cases and counterexamples.
