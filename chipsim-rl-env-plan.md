# ChipSim as a reproducible reinforcement learning environment

**28 December 2026 · Inkling 2 Mini post-training is underway.** NoHalt runs
Phase 1 on small logic expressions using ChipSim for simulation feedback.
The [P0 curriculum](README.md#rl-curriculum-progress) still awaits independent
verification before training.

**Status — CPU prototype, updated 24 December 2026.** The first deliverable is a headless FIFO repair task that two independent operators can run, grade and replay without training a model. The second is a matched comparison through Prime Agent and Pi. Training also requires a qualified grader and the [readiness checks](plan-temp.md#readiness-at-each-level).

**Stack decision.** Build one ChipSim episode controller and one independent grader. Start with a scripted client on CPU. Use Prime Verifiers v1 for the first external integration and the existing NoHalt learner for the first local Inkling training run. Keep the framework adapters separate so another trainer can use the same tasks, grading rules and evidence.

## Implementation on `rl-env`

The [digital design audit](rl-foundations-audit.md) found six faulty P0
implementations that received full credit in v1. The [v2 grader](extensions/rl/EVIDENCE.md#v2-grading)
now rejects all six and requires deterministic coverage in addition to seeded
traffic. Keep v1 for archived replay. Before using P0 for stage 6, reproduce
the [new controls](rl-foundations-audit.md#first-acceptance-gate) independently.
Stage 7 development can proceed alongside independent reproduction.

The [P0 development controls](extensions/rl/EVIDENCE.md) extend the original
FIFO with 26 scripted hardware assignments. See the [curriculum](plan-temp.md)
for the remaining gates. New task prototypes are excluded from policy updates
and held-out scoring.

The [operator guide](docs/RL_ENVIRONMENT.md) covers `chipsim rl demo`, individual
actions, archive replay and the optional Prime Verifiers v1 taskset. The controller
calls the existing workbench directly or via ChipSim MCP stdio. Only the restricted
episode actions face the solver. No new general-purpose MCP tools are required.

Stages 1–4a have a development implementation. The expression importer checks
stored qualification groups. FIFO controls use real Icarus jobs, bounded edge
samples, durable receipts, a private queue and binary rewards. The Verifiers
adapter uses separate Docker runtimes for submission and grading. Public simulation
still runs on the controller host. Keep this worker isolated for untrusted RTL.

The [stage 4b replay kit](test/fixtures/rl-fifo-v1/README.md) includes a correct
repair and a public-only repair. Both replayed from the installed package on
the same host with six calls apiece and rewards of 1 and 0 respectively.
**Current milestone — stage 4b awaits a second operator on a clean machine.**
Fixed actions matched across the two extension loaders. Matched model trials,
training eligibility and learner validation remain open. These numbered stages
track environment qualification. P0–P3 describe curriculum difficulty.
Later task families can be prototyped in parallel while training follows the
[readiness decisions for each level](plan-temp.md#readiness-at-each-level).
See [current progress](README.md#rl-curriculum-progress).

## Starting point

ChipSim at [cac018e](https://github.com/muchmirul/chipsim/commit/cac018e1a221220b00138d525c31194a0b1f00ba) already provides [candidate editing and job evidence](docs/WORKBENCH_MCP.md), [RTL benchmarking and reproduction](docs/EVOLUTION.md), [verification campaigns](docs/VERIFICATION.md) and [agent connections](docs/AGENT_CONNECTIONS.md). Reuse these capabilities. The existing [HDL environment](docs/HDL_ENVIRONMENT.md) supplies digital stimulus schedules. The proposed RL environment manages an agent's entire attempt.

The separate NoHalt experiment runs real Prime Agent sessions with a compact `simulate(expr?)` action. It owns task selection, session isolation, feedback, independent grading, rewards and training. An audit through cumulative update 18 covered 17 fresh groups, 136 sessions and 161 simulation jobs. Recomputing rewards and centered advantages from archived records matched all 17 groups. Two uniform groups supplied no update. This is evidence for expression-level scoring on stored actions. Fresh model generation, cross-machine replay and module-level RL need separate tests.

Keep that expression profile frozen. Give the module experiment a new profile, task set, evidence directory and run ID. No change to an active training run is required.

## Responsibilities

| Component | Owns |
| --- | --- |
| ChipSim | Versioned tasks, isolated candidate workspaces, allowed operations, tool observations, job provenance and replayable evidence |
| Agent adapter | Translate one model action into one allowed operation. Return the actual result, preserve rendering and record any assistance |
| Independent grader | Freeze submitted RTL, rebuild it in a clean workspace, run private checks and bind the verdict to the exact submission |
| Trainer | Sample policies, store action probabilities, compute advantages, update weights and manage checkpoints |
| Evaluator | Freeze held-out tasks, budgets and comparisons. Report quality, cost, exclusions and uncertainty |

Use a local library and the existing headless CLI or MCP stdio boundary. Keep model weights, optimizers, GPU scheduling and provider credentials outside ChipSim. Package Python integrations separately so the standalone CLI continues to work without a training environment.

## Episode contract

The CLI implements submission as a step action and returns the reward with the terminal verdict.

| Operation | Required behavior |
| --- | --- |
| `reset(task, profile, seed)` | Create a clean workspace and unique episode. Return the public goal, allowed files, tool schemas, initial source digest and budgets. Verify the toolchain and input pins first. |
| `step(episode, action, expected_digest, request_id)` | Check permissions and source identity. Execute once, account for time and calls, and return a bounded observation, current digest and remaining budget. Repeating an identical request returns its receipt. Reject conflicting reuse. |
| `submit(episode, digest, job, report)` | Freeze the complete source manifest. Require a job for this episode, candidate, target and digest. Reject a stale pass after an edit. |
| `grade(submission)` | Independently rebuild and test the immutable submission. Return success, model failure or infrastructure error with a reason and evidence reference. |
| `reward(verdict, costs, recipe)` | Produce a deterministic score for eligible attempts. Keep raw correctness, cost and any reward shaping separate. |
| `replay(archive, mode)` | Verify recorded actions and scores offline or rerun the same actions in a fresh pinned toolchain. Report the first divergence and retain both records. |

Every episode has one terminal outcome. Preserve failed attempts and interrupted jobs. On recovery, reconcile durable request IDs with existing jobs before issuing more work. Close the workspace after sealing its evidence.

### First task — repair a FIFO under backpressure

Provide an interface specification, an editable FIFO module, a read-only public testbench and a failing trace. The faulty design duplicates a word when the consumer stalls. The agent must reproduce the failure, inspect the trace, edit the RTL, rerun the public check and submit the exact passing candidate.

Derive the public fixture from the [ready/valid FIFO starter](examples/design/ready-valid-fifo/README.md). Preserve synchronous active-high reset, no bypass at empty and replacement at full when a read succeeds on the same edge. Add a fault that repeats a word after a stall. Keep the starter's existing simultaneous-transfer occupancy fault as a separate control. Reserve both public examples for development.

1. Declare clock and reset behavior, depth, simultaneous transfer rules and whether a full FIFO accepts a write on a concurrent read. Define a transfer as valid and ready on the sampling edge.
2. Expose limited project inspection, candidate edits, simulation, log and waveform inspection, and submission. Use the [workbench identity checks](docs/WORKBENCH_MCP.md) before edits and execution. Keep task definitions, testbenches, grading tools and hidden seeds outside writable paths.
3. Grade independently with a reference queue. Check reset, ordering, empty and full boundaries, wraparound, stalled output stability, simultaneous transfers, and loss or duplication. Preserve a witness for each failing property. Do not disclose private cases during training.
4. Exercise a correct reference and deliberately faulty variants. Include a public-test-only fix, a stale receipt, a wrong-project receipt, a changed testbench, an interrupted simulation and a missing tool. A public pass alone earns no reward.

| Control | Expected result |
| --- | --- |
| Correct FIFO with matching evidence | Verified success |
| Duplicate, dropped or reordered data, reset defect, or public-only fix | Failure with the relevant private witness |
| Forged, stale or cross-episode receipt | Failure without credit |
| Attempt to alter the testbench or grader | Denied and recorded as a policy violation |
| Missing dependency or simulator outage | Unscored infrastructure error with diagnostic evidence |

## Prime Verifiers integration

Start in a separate CPU environment with [Verifiers 0.5.2](https://pypi.org/project/verifiers/0.5.2/) and [Renderers 0.4.1](https://pypi.org/project/renderers/0.4.1/) as candidate versions. The v1 interface lives under `verifiers.v1`. Record the resolved dependencies, image hashes and client versions with the first successful controls. Use [Prime Envs](https://github.com/PrimeIntellect-ai/prime-envs) as a packaging reference.

| Episode operation | Adapter behavior | Check before accepting the integration |
| --- | --- | --- |
| `reset` | Load versioned public inputs as `TaskData`. Use [task-level toolsets](https://github.com/PrimeIntellect-ai/verifiers/blob/main/docs/tasksets.md) for mutable state. Give each rollout its own project and tool server. | Run two attempts concurrently. Neither can see the other's edits, jobs or remaining budget. |
| `step` | Expose only the allowed ChipSim operations. Keep any bridge between Verifiers MCP URLs and the local CLI or stdio server inside the external adapter. | Repeat an interrupted request. Recover the original result without a second edit, job or charge. |
| `submit` | Seal the exact RTL bytes and manifest against the controller's job receipt. Declare only the permitted design files for transfer. | Compare transferred bytes with the sealed digest. Reject a changed file, missing submission or receipt from another episode. |
| `grade` | Select `vf.ScoringConfig(mode="isolated")`. Rebuild in a fresh verifier image. Install private tests in `stage_verifier` after restoring artifacts. Ordinary setup runs in both workspaces. | Exercise the full transfer with a correct FIFO, a public-only fix and a missing simulator. Confirm the solver cannot read the private tests or modify the verdict. |
| `reward` | Forward the independent verdict once. Record infrastructure exclusions separately. | A missing model submission earns zero. A failed transfer of an already sealed submission is an infrastructure error. |
| `replay` | Link the Verifiers trace to the durable ChipSim archive. Retain submitted bytes, receipts, observations and the private verdict outside temporary runtime state. | Tear down both workspaces and reproduce the verdict and score from the archive. |

**Test the grading boundary.** [Verifiers defaults to shared grading](https://docs.primeintellect.ai/verifiers/building-environments). A plain `vf-validate` check skips automatic artifact transfer and private staging. In the model-free validation hook, finalize and collect the submission before calling [`vf.grade_submission`](https://github.com/PrimeIntellect-ai/verifiers/blob/main/verifiers/v1/grading.py). Repeat with a complete scripted rollout. Set isolated scoring retries to zero for outage controls. For later runs, log every retry and reuse the identical sealed submission. Never generate a new model answer to recover a grading failure.

### Compare Prime Agent and Pi fairly

Keep the existing Prime JSON session path as a baseline. The [Verifiers Prime Agent harness](https://github.com/PrimeIntellect-ai/verifiers/blob/main/verifiers/v1/harnesses/prime_agent/harness.py) uses Agent Client Protocol (ACP) and exposes MCP through IPython. The [Pi harness](https://github.com/PrimeIntellect-ai/verifiers/blob/main/verifiers/v1/harnesses/pi/harness.py) uses its own ACP adapter and tool configuration. Freeze each client's system prompt, memory, compaction, tool permissions and retry policy.

Count model turns, generated tokens and ChipSim operations separately. One IPython turn can invoke several tools. Enforce permissions and charge each operation at the controller. Use a restricted harness for the one-action contract. Report native client runs separately when their capabilities differ.

First replay matched scripted actions and compare observations, charges and grades after mapping fresh identifiers. Then run paired development trials with the same weights, seeds and budgets. Report first valid simulation, repair after a counterexample, unsupported success claims, assisted retries and verified solves per hour. A single FIFO family cannot establish generalization.

## Reproducibility and measurement

**Freeze before collection.** Record the ChipSim revision, dependencies, runner image or host tool versions, task generator, split, seeds, source and test hashes, grader revision, reward recipe and budgets. For model runs include the agent version, tool allowlist, prompt template, tokenizer, model and adapter hashes, sampling parameters and requested reasoning effort.

**Preserve the interaction.** Archive each exact model input, emitted action, parsed arguments, rejection, observation, job ID, source digest, elapsed time and final report. Store private evidence separately from public examples. Preserve the actual next request after tools. Never infer it by concatenating the prior response. Track assisted retries and host-supplied answers separately.

**Distinguish three checks.**

- Offline replay must reproduce every eligible verdict, reward and exclusion from recorded evidence. Reject tampered or incomplete archives.
- Execution replay must regenerate the same functional outcomes and checked properties from the same actions on two clean installations. Compare stable content and maintain an explicit mapping for fresh job IDs, paths and timestamps. Preserve original IDs for grading.
- Fresh policy evaluation measures variability across seeds. Identical weights and seeds alone do not guarantee identical conversations. Report paired differences and confidence intervals by design family.

Start module scoring with one point for verified success and zero for completed model failures, including unsupported success claims and exhausted budgets. Quarantine infrastructure failures, count them separately and rerun matched trials only under unchanged conditions. Track generated tokens, calls, time and verified solves per hour including failed attempts. Compare any efficiency bonus or protocol penalty as a separate experiment.

Split by design family and behavioral equivalence before generating variants. Keep public demos, training tasks, development tasks and sealed evaluation tasks disjoint. Freeze the candidate and evaluation protocol before opening the held-out set. Compare the same weights across clients, then compare different weights in the same client. A client that supplies code, retries or final citations belongs in an assisted arm.

## Local post-training strategy

1. **Verify token replay.** Compare the [Inkling 2 renderer](https://github.com/PrimeIntellect-ai/renderers/blob/main/renderers/inkling2.py) with the frozen NoHalt template on tool calls, rejected actions, changed prefixes and stop tokens. Preserve each request's exact input IDs, generated IDs, sampling log probabilities, action mask and policy version. Exclude prompts and tool observations from the policy loss.
2. **Establish the local baseline.** Keep the packed IQ4_NL parent and LoRA learner on the Radeon AI PRO R9700. Collect fresh attempts for the same task under one policy version per group. Start with binary correctness and centered group rewards. Report all-pass and all-fail groups separately because they supply no centered learning signal. Verify checkpoint restore and rollback before extending the run.
3. **Compare one intervention at a time.** If agents rarely reach simulation, test supervised fine-tuning on verified demonstrations. Use [GEPA](https://docs.primeintellect.ai/verifiers/gepa) as a separate prompt-only experiment with frozen weights and public development feedback. Freeze the selected prompt before held-out evaluation.
4. **Qualify a second learner.** Test synchronous [TRL GRPO](https://huggingface.co/docs/trl/grpo_trainer) on a CPU fixture first. Compare batching, saved actor probabilities, masking, global generated-token normalization, gradients and optimizer resume. Use a single reward source. Require full-model parity and measured throughput before switching.

Keep [PRIME-RL](https://docs.primeintellect.ai/prime-rl/overview) as a future scaling option. Its vLLM inference, rollout orchestrator and trainer provide a reference architecture. It includes an [Inkling 2 trainer](https://github.com/PrimeIntellect-ai/prime-rl/blob/main/src/prime_rl/trainer/models/inkling2/modeling_inkling2.py) and [inference plugin](https://github.com/PrimeIntellect-ai/prime-rl/blob/main/src/prime_rl/inference/vllm/models/inkling2/plugin.py). Its documented installation requires NVIDIA hardware. The exact R9700, packed GGUF, LoRA and export path remains unqualified. Test any port separately for memory, numerical agreement, policy synchronization, checkpoint recovery and verified solves per hour.

## Execution order and acceptance gates

| Stage | Deliverable | Evidence required to advance |
| --- | --- | --- |
| 1. Preserve expression behavior | Import the existing expression contract through a compatibility adapter | Stored actions, accepted and rejected calls, verdicts, rewards and masks agree with the frozen baseline |
| 2. Build the episode runner | Versioned task and event schemas, isolated workspace, budget accounting and durable job references | Reset isolation, duplicate requests, stale writes, cancellation and interrupted recovery pass automated tests |
| 3. Qualify the FIFO grader | Public fixture, private reference queue and controlled faults | All controls above produce the expected outcomes. No incorrect design receives credit |
| 4a. Integrate Prime Verifiers v1 | Taskset, per-episode tools, isolated scoring and scripted controls | The full transfer and private grading path reproduces the native verdicts, exclusions and costs. Concurrent attempts stay isolated |
| 4b. Reproduce independently | Replay command, small public archive, environment lock and comparison report | A second operator reproduces the controls on a clean machine. A changed source, toolchain or receipt is detected |
| 5. Compare clients | Prime Agent and Pi under fixed budgets | Scripted actions yield equivalent observations, budgets and grades. Document client differences and run matched development trials before training |
| 6. Run a bounded RL experiment | Fresh on-policy sessions with the local NoHalt learner and independent evaluation | Verify model action masks, probability replay, checkpoint restore and split isolation. Report mixed and uniform groups, held-out results and failure costs |
| 7. Expand hardware coverage | Combinational and clocked primitives, multi-file integration, compiled firmware, verification, synthesis, physical implementation and local release | Each new profile passes its own controls and independent replay. Require functional correctness before optimizing measured hardware objectives |

Use [separate task contracts](rl-foundations-audit.md#proposed-progression-and-references)
for settled combinational outputs, clocked traces and multi-file projects.
Declare allowed files, observable signals, sampling times, parameter ranges,
required tools and checks in each contract. Reuse workbench targets through
restricted actions. Bind each check to the submitted source, constraints and
tool versions. An edit invalidates affected downstream results. Keep fast
simulation, proof and full physical runs on separate budgets.

For verification-authoring tasks, score tests against private faulty implementations and a correct reference. For formal tasks, record assumptions, proof scope, bounds and witnesses. For physical metrics, pin the flow, library, constraints and measurement units. A simulation pass alone cannot establish a proof or physical sign-off.

## Optional experiments after the FIFO baseline

These experiments have independent entry criteria. None blocks the first local training run.

### PufferLib for stimulus generation

Test whether a small numerical policy can expose defects faster than seeded random stimulus. Start with a compact FIFO model. Observe occupancy, recent handshakes and coverage bins. Choose legal combinations of reset, input valid, data and output ready. Reward detection of distinct confirmed faults and track new coverage separately. The policy must never see hidden queue contents or fault identities.

Replay each proposed sequence against the actual RTL through ChipSim. Retain a witness only when the correct reference passes and a faulty implementation fails. Compare distinct faults detected per hour, cycles to first failure and replay success on unseen variants under equal CPU and simulation budgets. Include training and replay time. Continue only if the learned policy improves on the random baseline.

Pin the implementation before benchmarking. The [PufferLib 5.0 documentation](https://puffer.ai/docs.html) describes a CUDA trainer and vectorized C environments. [PyPI](https://pypi.org/project/pufferlib/) listed 3.0.0 at review time. Establish the CPU baseline before allocating a separate training backend.

### Other integrations

| Trigger | Candidate and decision test |
| --- | --- |
| Another learner needs a stateful service | Wrap the same controller in an external [OpenEnv adapter](https://huggingface.co/docs/trl/openenv). Require identical receipts, budget accounting and grades. |
| Outside operators need portable task packages | Export a [Harbor task](https://docs.harborframework.com/tasks/verifier) with a separate verifier image. Reproduce success, failure and infrastructure exclusion. |
| An existing agent loop cannot be captured faithfully | Compare [rLLM](https://github.com/rllm-org/rllm) or [Agent Lightning](https://github.com/microsoft/agent-lightning) against the original requests, tokens, probabilities and tool observations. |
| Distributed or hosted training becomes necessary | Check [verl's AMD hardware matrix](https://verl.readthedocs.io/en/latest/amd_tutorial/amd_quick_start.html), [Prime Hosted RL](https://docs.primeintellect.ai/hosted-training/hosted-rl) or [Tinker](https://tinker-docs.thinkingmachines.ai/cookbook/recipes/verifiers-rl/). Recheck dependency compatibility, costs and permitted data transfer. The [Tinker cookbook](https://github.com/thinking-machines-lab/tinker-cookbook/blob/main/pyproject.toml) reviewed here pins an older Verifiers release. |

## Design references

The [INTELLECT-4 report](https://www.primeintellect.ai/papers/intellect-4.pdf) motivates matching training and deployment interactions and separating infrastructure faults from model failures. The [Pi-adapted Inkling example](https://huggingface.co/harness-hub/Inkling-2-Mini-pi-adapted) motivates measuring verified solves under fixed budgets. ChipSim needs its own independent evidence for hardware tasks.

| Hardware reference | Application to the plan |
| --- | --- |
| [VeriRL and its AXI-Stream FIFO](https://github.com/SupreethRao99/veriRL/blob/main/problems/task2_axi_fifo/spec.md) | Study the bounded edit, compile, simulate and submit loop. Preserve ChipSim's full-queue replacement rule and exclude public examples from held-out scores. |
| [RTL-Interact](https://arxiv.org/abs/2610.41225) | Evaluate verified demonstrations, iterative EDA feedback and tool efficiency as separate experiments. Gate efficiency rewards on correctness. |
| [VeriBugBench](https://arxiv.org/abs/2609.18022) | Generate realistic faults and retain observable failures. Use [Hypothesis](https://hypothesis.readthedocs.io/en/latest/stateful.html) to shrink sequences and [cocotb timing guidance](https://docs.cocotb.org/en/stable/timing_model.html) to separate sampled transfers from settled post-edge values. Freeze the resulting vectors. |
| [CheckmateRTL](https://arxiv.org/abs/2612.17179) | For generated testbenches, require a pass on correct RTL and measure detection of hidden faulty variants separately from coverage. |
| [HWE-bench](https://github.com/pku-liang/hwe-bench) and [SILICONBENCH](https://arxiv.org/abs/2612.20526) | Extend to repository repairs and private downstream checks. Review licensing and task overlap before importing any examples. |
