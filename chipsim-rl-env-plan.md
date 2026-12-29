# ChipSim as a reproducible reinforcement learning environment

This document describes the original design for a reinforcement learning
(RL) environment. The prototype lives on the [`rl-env` branch](https://github.com/muchmirul/chipsim/tree/rl-env#rl-curriculum-progress).
Use that branch's [operator runbook](https://github.com/muchmirul/chipsim/blob/rl-env/documentation.md)
to try a scripted repair or check whether a task is ready for training.

## Starting point

Inkling 2 Mini completed 100 updates on small logic expressions in Prime Agent sessions.
The model calls `simulate` to test an expression and receives a verdict and
a job ID. A separate trainer selects tasks, computes rewards and updates
the model. ChipSim supplies simulation feedback.

An early audit through update 18 covered 136 sessions and 161 simulation
jobs. Recomputing rewards and advantages from saved actions reproduced all
17 groups. Two groups had identical outcomes across attempts, so they
produced no weight update. This checks how recorded expressions were scored.
Hardware modules require their own tasks, grader and evaluation.

The [workbench recovery checks](docs/DESIGN.md#recovery-checks) on `main`
cover timeouts, retries, stale results and a repeatable FIFO failure.
The [cross-branch plan](https://github.com/muchmirul/chipsim/blob/rl-env/rl-env-temp.md#cross-branch-execution-plan)
keeps solver actions, scoring and paired client reports on `rl-env`.

For module tasks, reuse ChipSim's [candidate workspaces](docs/WORKBENCH_MCP.md),
[RTL benchmarks](docs/EVOLUTION.md), [verification campaigns](docs/VERIFICATION.md)
and [agent connections](docs/AGENT_CONNECTIONS.md). Give each experiment its
own task profile, run ID and evidence directory.

## Responsibilities

| Component | Owns |
| --- | --- |
| ChipSim | Versioned tasks, isolated candidate workspaces, allowed operations, tool observations, job provenance and replayable evidence |
| Agent adapter | Translate one model action into one allowed operation. Return the actual result, preserve rendering and record any assistance |
| Independent grader | Freeze submitted RTL, rebuild it in a clean workspace, run private checks and bind the verdict to the exact submission |
| Trainer | Sample policies, store action probabilities, compute advantages, update weights and manage checkpoints |
| Evaluator | Freeze held-out tasks, budgets and comparisons. Report quality, cost, exclusions and uncertainty |

Use a local library and the existing headless CLI or MCP stdio boundary. Keep model weights, optimizers, GPU scheduling and provider credentials outside ChipSim. Support a scripted client first, then Prime Agent and Pi. A Prime Verifiers adapter should translate the same episode contract without duplicating the grader.

## Proposed episode contract

These operations describe a new interface. They are not installed commands.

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

## Reproducibility and measurement

**Freeze before collection.** Record the ChipSim revision, dependencies, runner image or host tool versions, task generator, split, seeds, source and test hashes, grader revision, reward recipe and budgets. For model runs include the agent version, tool allowlist, prompt template, tokenizer, model and adapter hashes, sampling parameters and requested reasoning effort.

**Preserve the interaction.** Archive each exact model input, emitted action, parsed arguments, rejection, observation, job ID, source digest, elapsed time and final report. Store private evidence separately from public examples. Preserve the actual next request after tools. Never infer it by concatenating the prior response. Track assisted retries and host-supplied answers separately.

**Distinguish three checks.**

- Offline replay must reproduce every eligible verdict, reward and exclusion from recorded evidence. Reject tampered or incomplete archives.
- Execution replay must regenerate the same functional outcomes and checked properties from the same actions on two clean installations. Compare stable content and maintain an explicit mapping for fresh job IDs, paths and timestamps. Preserve original IDs for grading.
- Fresh policy evaluation measures variability across seeds. Identical weights and seeds alone do not guarantee identical conversations. Report paired differences and confidence intervals by design family.

Start module scoring with one point for verified success and zero for completed model failures, including unsupported success claims and exhausted budgets. Quarantine infrastructure failures, count them separately and rerun matched trials only under unchanged conditions. Track generated tokens, calls, time and verified solves per hour including failed attempts. Compare any efficiency bonus or protocol penalty as a separate experiment.

Split by design family and behavioral equivalence before generating variants. Keep public demos, training tasks, development tasks and sealed evaluation tasks disjoint. Freeze the candidate and evaluation protocol before opening the held-out set. Compare the same weights across clients, then compare different weights in the same client. A client that supplies code, retries or final citations belongs in an assisted arm.

## Execution order and acceptance gates

| Stage | Deliverable | Evidence required to advance |
| --- | --- | --- |
| 1. Preserve expression behavior | Import the existing expression contract through a compatibility adapter | Stored actions, accepted and rejected calls, verdicts, rewards and masks agree with the frozen baseline |
| 2. Build the episode runner | Versioned task and event schemas, isolated workspace, budget accounting and durable job references | Reset isolation, duplicate requests, stale writes, cancellation and interrupted recovery pass automated tests |
| 3. Qualify the FIFO grader | Public fixture, private reference queue and controlled faults | All controls above produce the expected outcomes. No incorrect design receives credit |
| 4. Reproduce independently | Replay command, small public archive, environment lock and comparison report | A second operator reproduces the controls on a clean machine. A changed source, toolchain or receipt is detected |
| 5. Connect clients | Prime Agent, a second client such as Pi, and a Prime Verifiers adapter | Scripted actions yield equivalent observations, budgets and grades. Document client-specific differences before model comparisons |
| 6. Run a bounded RL experiment | Fresh on-policy sessions, versioned learner and independent evaluation | Verify model action masks, probability replay, checkpoint restore and split isolation. Report mixed and uniform groups, held-out results and failure costs |
| 7. Expand hardware coverage | Sequential RTL, multi-file integration, verification authoring, formal properties, synthesis and power, performance and area tasks | Each new profile passes its own controls and independent replay. Require functional correctness before optimizing measured hardware objectives |

For verification-authoring tasks, score tests against private faulty implementations and a correct reference. For formal tasks, record assumptions, proof scope, bounds and witnesses. For physical metrics, pin the flow, library, constraints and measurement units. A simulation pass alone cannot establish a proof or physical sign-off.

## Design references

The [INTELLECT-4 report](https://www.primeintellect.ai/papers/intellect-4.pdf) motivates matching training and deployment interactions and separating infrastructure faults from model failures. The [Pi-adapted Inkling example](https://huggingface.co/harness-hub/Inkling-2-Mini-pi-adapted) motivates measuring verified solves under fixed budgets. ChipSim needs its own independent evidence for hardware tasks.
