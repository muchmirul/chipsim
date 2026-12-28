# ChipSim RL environment implementation plan

28 December 2026 · Branch `rl-env` · Proposed work for NoHalt post-training

**First deliverable:** independently reproduce the P0 grader, then demonstrate a programmable interrupt timer episode through Prime and Pi with frozen weights. Publish a replayable pass and a rejected false pass before connecting the learner.

Use [curriculum and readiness](plan-temp.md), [operator instructions](documentation.md), [episode contract](docs/RL_ENVIRONMENT.md) and [existing controls](extensions/rl/EVIDENCE.md) as the baseline. Record the exact commit and local diff for each test. Keep ChipSim main, the active expression trainer, its checkpoints and its evaluation rules unchanged.

### Local implementation status

See [28 December CPU evidence](extensions/rl/EVIDENCE.md#timer-integration).
The local grader reproduced 78 expected results. The episode binding and
isolation tests passed, and the separate timer profile passed scripted replay
through Prime and Pi. Independent reproduction remains open. No frozen-model
trial, training profile approval or optimizer update is claimed.

## 1. Build the environment

ChipSim owns tasks, isolated execution, public observations and private grades. NoHalt owns agent adapters, sampling, learning, checkpoint recovery and independent model evaluation. Implement the following in order. Check off a row only when its evidence is recorded.

| Order | Implementation | Acceptance evidence |
| --- | --- | --- |
| 1 | Reproduce the existing grader on a second clean CPU host. Pin the tool image and task manifests. | Repeat all 26 development assignments, six alternate correct implementations, 34 injected faults and six known false passes. Record expected and actual verdicts. Investigate any disagreement before proceeding. |
| 2 | Review the reset, action and terminal contracts in the [solver guide](extensions/rl/agents.md). Bind task, source tree, top module, tool versions, seed and budgets to each episode. | Reject wrong projects, stale digests, reused IDs with changed arguments and cross-episode receipts. Replay identical retries without a second simulation. |
| 3 | Enforce workspace isolation. Give the solver only its public files, observations and receipts through `chipsim_instructions` and `chipsim_act`. Keep the independent checker, references and private tests on the operator side. | Test path escapes, private-file reads, budget exhaustion, cancellation, worker crashes and cleanup. A failed worker cannot yield a model failure or a pass. |
| 4 | Implement the timer exercise below as the first complete integration test. Reuse existing P0 tasks and add missing controls in a separately versioned development profile. | Reproduce correct behavior, a broken implementation and a misleading public pass from clean resets. Match private outcomes and public evidence on replay. |
| 5 | Compare Prime and Pi with identical weights, public tools, decoding, seeds and budgets. Start with one counter repair and the timer. Then run 26 assignments × 3 seeds × 2 agents = 156 development sessions. | Publish per-agent solves, unsupported claims, invalid actions, retries, elapsed time and infrastructure failures. Explain any action or receipt differences. Keep native MCP comparisons separate. |
| 6 | Author a new training profile. Partition designs by lineage, equivalent behavior and fault family before generating variants. Freeze training, development and private evaluation manifests. | Review split audit, hashes, leakage probes and independent grading. Keep `p0-development-v2` and `fifo-stall-v1` ineligible for training. |
| 7 | Test the NoHalt learner adapter on fresh groups from a single policy revision. Save sampled tokens, log probabilities, tool observations and terminal outcomes separately. | Recompute probabilities, mask all non-model tokens, replay rewards, skip zero-variance groups, restore optimizer state and demonstrate rollback. Obtain profile approval before training. |
| 8 | Add bounded CPU worker queues to overlap independent simulations with generation. Preserve ordering within each episode. Compare serial and concurrent replay before testing a second GPU. | Identical grades and receipt bindings under reordered completions, duplicate delivery and worker restart. Measure verified solves and useful mixed groups per hour, queue delay, memory and cost. Retain serial fallback. |

### Evidence and rewards

- Bind each simulation receipt to the episode, exact source digest, job and result. After an edit, require a new simulation. Require the latest applicable job ID on submission. Test optional short local aliases separately with deterministic resolution and rejection of ambiguous references.
- Keep compilation and public feedback diagnostic. Award correctness only through the independent terminal checker. For verification tasks, require acceptance of correct alternatives and detection of specified faults. Record unsupported claims separately and block promotion on any such claim.
- Preserve the existing reward contract. Trial efficiency bonuses only in a new profile after correctness, with a matched control. Exclude infrastructure errors from learning and report their rate.
- Store public actions, state digests, budget use and receipts in a replay log. Keep private score details in a separate restricted record. Quarantine uncertain launches until reconciled. Never silently repeat a failed attempt.

## 2. Develop the curriculum

Keep the existing P0–P3 hardware levels. These six skills overlap across levels. NoHalt phases describe what the model must demonstrate.

| Skill | ChipSim level | NoHalt phase | First independent check |
| --- | --- | --- | --- |
| Digital logic and state | P0 | 2 | FIFO reset, full replacement and wraparound against an independent queue |
| RTL engineering | P0–P1 | 2 | Parameterized arbiter or UART with stalls and unseen widths |
| Verification and diagnosis | P0–P2 | 3 | Catch hidden mutations, accept correct alternatives and identify first divergence |
| Programmability | P0–P2 | 2–4 | Load new register programs, then firmware, on unchanged hardware |
| Processor and system integration | P2–P3 | 4 | Run a reference workload across processor, bus, memory and interrupts |
| Physical implementation | P2–P3 | 5–6 | Rebuild on a pinned target, meet declared timing and area constraints, check DRC/LVS and repeat functional tests |

For each family, add implementation, repair, verification and diagnosis tasks first. Add extension and optimization where a reference behavior and measurable budget exist. Develop later environments in parallel. Start training at a higher level only after its own qualification and a frozen model pass on the preceding level.

### First end-to-end exercise

1. Publish a timer register map and cycle semantics. A new expiry coinciding with a write-one-to-clear interrupt acknowledgement must leave the interrupt pending.
2. Have the agent program the timer, observe the trace and identify the first incorrect cycle in a faulty version.
3. Require an RTL repair and a fresh simulation receipt. Have the agent construct a regression that detects the original fault and accepts a correct alternative.
4. Independently vary reset, expiry and acknowledgement timing. Replay the submitted register program on the frozen implementation. Reject stale evidence even when an earlier design passed.
5. Extend to a bus wrapper, then processor firmware and synthesis. Give each extension its own task version and acceptance tests. Keep descendants in the same data split.

### Promotion and reporting

Before seeing private results, freeze task counts, budgets, baselines and thresholds. Initial targets for calibration on development data are 85% implementation success, 80% repair success, 90% relevant fault detection, zero unsupported passes, exact deterministic grading replay and at most a three percentage point regression on prior skills. Include false alarms, per-family counts and uncertainty. Insufficient evidence keeps the gate open.

Keep the Jane Street protocol-emulator brief, D07-v2 sources, solutions and derived tests outside training and development. Reserve a clean-room attempt for the independent capstone. Compare with the existing project only after freezing submissions. Record any known prior exposure.

For each milestone record environment revision, task manifest, controls, model and harness versions, failures, decision and next step. Track environment readiness, training authorization and demonstrated skill separately. Update the [branch status](README.md#rl-curriculum-progress) when evidence changes. Record model results in NoHalt's `chip-model/PROGRESS.md` and linked run record.

### Design references

Evaluate [SiliconGym](https://arxiv.org/abs/2611.25658) for asynchronous tool execution, [RTL-Interact](https://arxiv.org/abs/2610.41225) for verification and revision tasks, [GateTruth](https://arxiv.org/abs/2608.12635) for mutation controls and [veriRL](https://github.com/SupreethRao99/veriRL) for environment interfaces. Validate gains locally before adopting a new backend.
