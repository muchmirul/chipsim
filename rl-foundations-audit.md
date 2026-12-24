# ChipSim digital design and agent training audit

**24 December 2026 · `rl-env` · reviewed revision `f314562`.** This review covers digital design from Boolean logic through a reproducible local layout and release package. Analog design, foundry approval, fabricated parts and measured silicon require separate evidence.

**Update after the audit** — [P0 v2](extensions/rl/EVIDENCE.md#v2-grading) now rejects all six faulty submissions. The results below describe v1 at the reviewed revision. The remaining training gates still apply.

**Original decision — keep P0 in development.** ChipSim already has useful tools at both ends of the design flow. The RL runner starts midway through the fundamentals, at clocked modules, and stops at register transactions. More urgently, six deliberately faulty implementations received full reward. Correct the grading checks before collecting training trajectories. The proposed additions below extend [the curriculum](plan-temp.md#curriculum-and-progression) and [environment plan](chipsim-rl-env-plan.md#execution-order-and-acceptance-gates). The original audit left the grader unchanged.

## What the grader missed

The [original controls](extensions/rl/EVIDENCE.md) establish that 26 scripted solutions passed and 28 specific faults were exposed. I tested six other defects through the actual `implement` episode path, including edit, public simulation, submission and private grade. Each passed publicly and earned **1** privately at the listed development seed. I then ran each reference and defective module against extra legal inputs using the same isolated Icarus engine. All six references passed and all six defects failed.

| Circuit | New fault | Seed for both schedules | First mismatch under extra inputs, cycle zero based |
| --- | --- | ---: | --- |
| Counter | Loading 5 stores 0 | 6 | Cycle 6, count 0 instead of 5 |
| Handshake FSM | Busy ignores done if request dropped | 7 | Cycle 24, state 1 instead of 2 |
| One-entry buffer | Stores only seven data bits | 7 | Cycle 8, head 127 instead of 255 |
| Four-entry FIFO | Same truncation on write | 7 | Cycle 14, head 127 instead of 255 |
| Register bank | Range check ignores upper address bits | 7 | Cycle 2, read at `0x80000000` misses error |
| Timer | Same partial address check | 7 | Cycle 2, same missing error |

These targeted counterexamples demonstrate specific false rewards. They cannot estimate a population error rate. In ordinary episodes the private seed is [drawn separately](extensions/rl/curriculum/episode.py). The fixed seeds above make the failure reproducible. No model participated.

### Reproduce the audit

For the original results use revision `81c1015`, which added the fixture to the reviewed version. On the current branch the same fixture exercises v2 and should report zero reward for every defect. With the [P0 Docker image](extensions/rl/EVIDENCE.md#reproduction) installed, run the following. The [audit fixture](test/fixtures/rl-p0-audit.py) uses temporary episodes and prints actual rewards and witnesses. Completion means the measurement ran successfully. A reward of 1 for any of these defective candidates is a grading failure.

```bash
node scripts/chipsim.mjs rl curriculum list
node scripts/chipsim.mjs circuit check examples/connected-circuit/swap.json
CHIPSIM_TEST_CIRCUIT=1 node --test test/circuit.test.js test/agent-discovery.test.js test/rl-curriculum.test.js
python3 -B test/fixtures/rl-p0-audit.py
CHIPSIM_RL_DOCKER=1 python3 -B extensions/rl/test_curriculum.py -v
```

The Node tests with Icarus available passed 15 checks. The optional Z3 test was skipped. The [connected-circuit tests](test/circuit.test.js) exercised 4 swap, 16 load/hold and 1,024 counter/capture cases against generated RTL, plus selected 64-bit cases. These are useful workbench controls for future P0 exercises.

The Docker suite passed 10 of 11 tests on this run. [test_public_only_and_costs](extensions/rl/test_curriculum.py) expected 0 and received 1 for the counter defect. Its random private seed can make a rerun pass. The fixture pins seed 6 to reproduce that failure. Image, Python and implementation pins matched the December 23 record.

### Why it happens

The [vector generator](extensions/rl/curriculum/oracle.py) uses a fixed prefix and seeded traffic. I counted distinct input cases from the seed 7 qualification schedule and from the extra directed tests. Queue occupancy and FSM state come from the reference **before** the sampled edge. Reset edges are excluded.

| Selected coverage measure | Seed 7 private | Extra directed tests |
| --- | ---: | ---: |
| Counter values loaded | 14/16 | 16/16 |
| FSM state × request × done × inject | 23/32 | 32/32 |
| Buffer occupancy × valid × ready | 8/8 | 8/8 |
| FIFO occupancy × valid × ready | 16/20 | 20/20 |
| Bit 31 set on address, read and write, per peripheral | 0/2 | 2/2 |

Even 8/8 buffer control combinations missed a lost data bit. Across private seeds 0–999, 210 schedules omitted loading 5 and 585 omitted the busy-state case with request low, done high and inject low. These counts come from generated vectors. Only the listed episodes were graded in this probe. The two bus generators sample a narrow list of addresses, so varying only the seed cannot exercise the high-address case.

### First acceptance gate

1. Preserve the v1 fixtures, code pins and historical receipts. Version any changed grading contract and new evidence separately. Keep these public probes out of training and sealed evaluation.
2. Require deterministic cases before random traffic. Cover all small control combinations, reset from every state, counter carry and saturation, legal stalls and replacements, and walking ones and zeros across the data path. Vary each address bit, exercise alignment and access permissions, check the error response and read back state after denied writes. Cross timer expiry with mask, clear, reprogram and reset.
3. Verify generator coverage automatically across seeds 0–999. Run the six fixed episodes and additional unseen variants through the new grader. Require zero false rewards on these negative controls, passing references and alternative correct RTL, and retained detection of the 28 original faults. Preserve the public-only regression with a deterministic failing example. Record coverage separately from correctness.
4. Have a second operator reproduce the new controls. Keep the original independent FIFO replay, client parity, data isolation, learning and approval [gates](plan-temp.md#readiness-at-each-level). These checks qualify an environment. Only a frozen model evaluated on unseen designs can demonstrate skill.

## What is covered and what to add

The second column describes the plan **before this audit**. The third distinguishes runnable RL assignments from other tools in the repository. The last column proposes new tasks and evidence. This audit did not rerun the full firmware, synthesis, formal or physical flows.

| Layer | Prior curriculum | Evidence on the branch | Next graded outcome |
| --- | --- | --- | --- |
| Specification and digital logic | Starts at P0 clocked circuits | [Function tables](docs/FUNCTION_TABLES.md) and [connected circuits](docs/CONNECTED_CIRCUITS.md) support logic and state analysis. No standalone combinational RL task | Derive truth tables from requirements, compose gates, muxes, encoders and decoders, and expose missing or conflicting rows. Exhaust small domains. |
| Architecture and budgets | Pipelines and PPA appear separately | The [lifecycle planner](docs/CHIP_LIFECYCLE.md#use-the-stage-tools) includes requirements and architecture | Choose a serial or pipelined implementation under an interface, cycle and area budget. Check an independent workload, including stalls and reset. Match each requirement to its check. |
| Arithmetic and representation | P1 datapaths assume these skills | Fixed-width counter and bit masks. No arithmetic family | Build a full adder, comparator, shifter and ALU. Check signed extension, overflow vs carry, truncation, zero, illegal operations and shift boundaries. |
| State, storage and hierarchy | P0 registers and queues, P1 SRAM | Six fixed [designs](extensions/rl/curriculum/designs.py). Each [submission](extensions/rl/curriculum/sandbox.py) preserves one clocked module header | Add flip-flop, shift register, ROM, register file and RAM variants. Specify latency, reset, collision and byte enables. Compose child modules under a pinned manifest and test multiple widths and depths. |
| Interfaces, clocks and resets | P1 buses, P2 crossing domains | P0 has ready/valid and a one-edge register bus | Exercise protocol errors, wait states, fair arbitration and reset release. Check synchronizer structure, clock ratios, independent resets and asynchronous FIFO properties. Simulation cannot establish metastability safety. |
| Verification and debug | P0 test generation, P2 proof | [Verify](extensions/rl/curriculum/tasks.py) supplies up to 128 rows to a host monitor. Diagnosis receives a mismatch and must supply a cause and reduced trigger | Separate assisted diagnosis from raw trace debugging. Have agents write independent checkers, assertions and reproducing tests. Require reference passes, fault witnesses and reachable proof assumptions. Reuse [verification campaigns](docs/VERIFICATION.md). |
| Hardware and software | Timer A–E, driver F and integration G | P0 programs submit writes. The [SoC fixture](examples/design/README.md) separately runs compiled RV32I on PicoRV32 | Generate register definitions, test compatible RTL and firmware independently, boot and check MMIO, interrupts and application output under held-out inputs. |
| Synthesis and timing | P2 proof and PPA | [FIFO workbench](examples/design/ready-valid-fifo/README.md) has synthesis, netlist simulation and equivalence | Require structural checks early. Later compare equivalent mapped implementations with fixed libraries, constraints and corners. Reject unconstrained paths or removed clocks. |
| Physical design, test and delivery | P3 stops at subsystem integration | [ASIC example](examples/design/README.md) and [Tiny Tapeout IHP](docs/MANUFACTURING.md) already define scoped physical checks and local packaging | Grade floorplan, power grid, placement, clock tree, routing, extracted timing and layout checks. Add scan tasks on supported libraries. Rebuild a local release and diagnose a failing change. |
| Handoff and bring-up | No explicit RL outcome | [Lifecycle planner](docs/CHIP_LIFECYCLE.md) distinguishes managed evidence from external reports | Verify checksums, revisions, tool identities and outstanding risks. Diagnose supplied board traces against the specification. Require external records for fabrication and real measurements. |

## Proposed progression and references

### P0 — establish the primitives

Follow the progression in [Boolean logic](https://www.nand2tetris.org/project01), [arithmetic](https://www.nand2tetris.org/project02) and [memory](https://www.nand2tetris.org/project03). Adopt explicit widths and signed operations from the [lowRISC coding guide](https://github.com/lowRISC/style-guides/blob/master/VerilogCodingStyle.md). Treat a reusable primitive as a behavior contract with interchangeable implementations, following [OpenTitan primitives](https://opentitan.org/book/hw/ip/prim/index.html).

- Start with a combinational profile with no artificial clock or reset. Specify ports, widths, signedness, legal inputs, settled outputs and the treatment of unknown or undriven values. Exhaust all eight full-adder inputs and all 512 combinations of two four-bit operands and carry-in. Verify sum, carry and signed overflow against independent arithmetic. Reject a carry/overflow swap. Hold out an odd width and a structurally different implementation.
- Add a clocked profile with explicit pre-edge transfers and settled post-edge observations, as illustrated by the [cocotb timing model](https://docs.cocotb.org/en/stable/timing_model.html). Distinguish unknowns, high impedance and explicitly ignored outputs. Check reset priority, hold and simultaneous events. Use a small synchronous RAM to teach read latency and collision policy before adding bus timing.
- Use [Yosys structural checks](https://yosyshq.readthedocs.io/projects/yosys/en/0.43/cmd/check.html) for loops, multiple drivers and undriven wires. Inspect inferred storage separately to catch unexpected latches. Reuse the connected-circuit checker for small binary relations. Its swap example covered four assignments at one edge. That result has no temporal or RTL equivalence guarantee.

### P1 and P2 — build and verify one reusable peripheral

Track design and verification progress independently, following [OpenTitan development stages](https://opentitan.org/book/doc/project_governance/development_stages.html). For each requirement record an acceptance condition, an independent check and the artifacts it produced. A working implementation can still have unverified cases.

Keep the [timer contract](plan-temp.md#first-end-to-end-project--programmable-interrupt-timer) as the thread through the levels. Publish a register map and timing requirements. Derive RTL interfaces and C headers from a reviewed source, following [OpenTitan reggen](https://opentitan.org/book/util/reggen/). Keep an independent transaction model to catch a shared generator mistake.

1. **P1** — Compose counter, prescaler, sticky status, interrupt output and a bus wrapper. Permit bounded edits to multiple design files. Freeze the harness, build recipe and expected interfaces. Inject a dropped write under stall and a stale header. Require evidence tying each failure to a requirement and a reproducer.
2. **P2** — Cross-test a compiled driver against reference hardware and candidate RTL against a reference driver. Test the combined pair on an interrupt-capable platform. Check actual bus transactions, interrupt service and acknowledgement. Use the [Ibex co-simulation approach](https://ibex-core.readthedocs.io/en/latest/03_reference/cosim.html) for a later processor task comparing retired instructions and memory accesses to an independent model.
3. **P2 verification** — Use [MCY](https://yosyshq.readthedocs.io/projects/mcy/en/stable/methodology.html) as a reference for filtering unobservable mutations. Use [SBY](https://yosyshq.readthedocs.io/projects/sby/en/latest/) for bounded checks, proofs and cover witnesses, and [EQY](https://yosyshq.readthedocs.io/projects/eqy/en/latest/) for equivalence. Report bounds and assumptions. Reject vacuous success, timeout or unknown as proof. Compare area, timing and power only after correctness, with fixed activity inputs for power.

### P3 — finish a system and repair it after implementation

Use two explicit milestones. The first integrates CPU, memory, interconnect, timer, interrupt controller and application. A private monitor checks boot, legal transactions, interrupt order and output. The second hardens a small identified block or the whole subsystem where the platform permits. State exactly which design reached layout.

Use [OpenROAD Flow Scripts](https://openroad-flow-scripts.readthedocs.io/en/latest/user/UserGuide.html) and [LibreLane](https://librelane.readthedocs.io/en/stable/getting_started/newcomers/index.html) as the implementation references. Pin RTL, process kit, macros, IO constraints, libraries, clocks, timing exceptions, corners and decks. Require gate-level behavior, setup and hold checks, design-rule checks and layout-versus-schematic comparison for the declared scope. Introduce a timing failure and require a repair with fresh downstream evidence. On a suitable target, test [scan insertion](https://openroad.readthedocs.io/en/latest/main/openroad/dft/README.html), shift behavior and functional-mode equivalence separately. Report unmeasured power integrity, test coverage and sign-off limits.

## Measuring agent progress

[VerilogEval](https://github.com/NVlabs/verilog-eval) is a useful specification-to-RTL baseline. Two research preprints suggest broader tests. [SILICONBENCH](https://arxiv.org/abs/2612.20526) uses repository tasks with private downstream checks. [FluxBench](https://arxiv.org/abs/2607.17528) examines tool use and engineering changes through physical implementation. Use their task patterns for comparison. Keep public benchmark solutions and derivatives out of the private training pool.

- **Separate the tool surface from scoring.** Keep ChipSim MCP and the local workbench as execution paths. Provide the solver only scoped actions, bounded reports and editable candidate files. Keep oracles, scripts, private seeds, constraints and tool configuration outside its control. Rebuild submissions independently in isolated workers. Treat missing tools as infrastructure exclusions.
- **Match cost to the skill.** Use short CPU simulations for frequent rollouts, synthesis and scoped proof for selected engineering tasks, and full physical runs for a smaller evaluation set. Require every declared gate on a scored attempt. A skipped required check cannot earn success. Track tool time, queue time and tokens per verified solve, including failed attempts.
- **Measure transfer.** Split by source repository, design lineage, equivalent behavior, fault mechanism and derived firmware before creating variants. Compare frozen parent and candidate under equal budgets on unseen tasks. Publish sample sizes, uncertainty, family solve rates, regressions, false accepts and false rejections, assisted runs and failure stage. Include one new peripheral carried through integration so timer memorization cannot establish generality.

The [existing pool estimate](plan-temp.md#proposed-training-pool) predates these additions. Rebudget only after measuring pilot costs and independently reviewing new families. A claim of superior training performance needs matched evaluations and independent reproduction.
