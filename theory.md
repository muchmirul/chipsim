# Why we build ChipSim and its RL environment

When firmware misses an interrupt, which change would fix it? The program
could have disabled the timer. The circuit could have dropped the interrupt.
The test could have sampled the wrong clock edge. All three can produce the
same symptom. Each calls for a different experiment.

**We want people and agents to be able to discover which explanation holds,
repair the design and leave evidence someone else can check.** We also want
to find out whether agents can learn that skill and carry it to an unfamiliar
design. Those goals give us two branches and one downstream experiment.

| Where | Question | What would count as progress? |
| --- | --- | --- |
| `main` · engineering workbench | Can an engineer or agent take a digital design from a brief to a checked handoff? | Another person can reproduce the failure, inspect the change and see which requirements the current revision meets. |
| `rl-env` · reinforcement learning environment | Can we turn that work into a fair, repeatable exercise? | A separate grader accepts different valid solutions, catches known faults and explains which attempts it could score. |
| NoHalt · model training and evaluation | Does practice improve the agent's decisions? | With the same tools and budget, a new checkpoint solves more unseen problems and retains earlier skills. |

## Why we start with behavior over time

A clocked circuit remembers its history. A queue can return the right data on
every ordinary read and still refuse a legal write when full. The decisive
question is what happens on the edge when a reader makes room.

In [ChipSim's first-in, first-out (FIFO) queue experiment][harness],
the contract allowed a full queue to
accept a new item as the old one left. At cycle 13 the queue offered the old
item but refused the new one. Reducing the run to six steps including reset
preserved the failure. Now a reviewer can try a competing explanation.
Does the queue count the items incorrectly, or does it compute readiness
incorrectly even with the right count? A separate fault in the count produced
a different failure.

This is why we keep the stimulus, expected value, observed value and source
revision together. A trace narrows the search. Changing one condition and
replaying the test helps distinguish causes. Keeping the original failure as
a regression test protects the repair when the design changes again.

The terminal lets a person inspect that history. Scripts and agents need
access to the same signals and source locations. The [built-in experiments](README.md#trace-a-missing-acknowledgement)
make it easy to vary one input and see its effect. Their ticks describe the
model. For a claim about specific hardware description language (HDL) code,
run that code in a simulator with a stated test and clock.

## Why the harness belongs on `main`

An agent has to decide what to inspect, which experiment to run, when to
edit and when it has enough evidence to stop. Its **harness** determines
what it can observe and do at each step. The Model Context Protocol (MCP)
is one way to connect to that harness. The command line and native clients
are other ways in.

[VerilogEval][verilogeval] compares simulated outputs against a reference.
[AutoChip][autochip] feeds compiler and simulation feedback into another
design attempt. ChipSim takes both ideas into a project that can outlive a
single conversation. The next client needs to recover the right job, know
which inputs it used and see what still needs checking. Repeating a request
after a lost reply should recover the job. Editing its inputs should make
the old result stale.

The interface itself can block progress. On identical FIFO
sources, [five of six scripted client paths][harness] got stuck on the
second call. For example, a workspace action lacked its project handle.
After the planner supplied calls each client could execute, all six reached
validation. We fixed a tool problem. Whether a model now chooses better
actions remains an open question.

There is a reason to measure this separately. In a [controlled coding-agent
study][multi], the four training harnesses spanned 7.13 percentage points
in solve rate after averaging over model variants. The two reinforcement
learning runs gained an estimated 0.48 and 0.77 points on average on those
interfaces. Those figures describe software tasks on SWE-bench Verified.
They motivate a fixed-model comparison here. The hardware effect could be
different in size or direction.

### What a handoff should prove

[The requested deliverable][lifecycle] determines where to stop. A simulation
answers a question about the inputs exercised. Equivalence checking can
establish that synthesis preserved specified behavior under its assumptions.
Both designs could still share the same specification error. Timing analysis
adds a different question about a particular implementation, library, corner
and constraints. Physical sign-off and measurements on silicon need their own
evidence.

In the [local processor and timer demonstration][harness], enabling the
countdown fixed the programming failure. A client could reopen the evidence
through another interface. Editing the firmware reopened verification.
That is the kind of continuity we want from an end-to-end workbench. The
demonstration ends at a local digital handoff.

## Why we want agents to practice in `rl-env`

In the [separate timer exercise][timer], software cleared an interrupt on the
same edge that a new expiry occurred. The register-transfer level (RTL)
design lost the new event. Correct programming alone could never repair
that defect. This is why the curriculum includes programming, diagnosis,
implementation, repair and verification. An agent has to learn which layer
to change.

We treat debugging as a sequence of decisions with incomplete information.
An agent sees a symptom and chooses a test. The result changes which repair
looks plausible. Inspecting a trace costs an action but may prevent several
bad edits. **Our learning hypothesis is that practice can improve the choice
of experiment as well as the final circuit.** To test it, compare repairs
under the same budget and inspect how often agents localize the failure,
run a relevant check and cite evidence that still applies.

Supervised examples can teach a useful sequence of calls. What happens
when the first trace contradicts the example? Several paths might still
lead to a valid repair. Reinforcement learning (RL) lets us reward the
verified outcome without prescribing every intermediate decision. The
trade-off is that a final score alone says little about which step helped.
We keep the action history for diagnosis and would compare a trained
checkpoint against its supervised starting point on the same unseen tasks.

### Why the solver gets fewer tools

An [episode][contract] fixes the assignment, initial state, allowed actions
and budget. The solver sees the public problem and the results of its own
actions. The operator keeps the reference, private cases and grading tools
outside the solver's reach. A submission must refer to the current public
run. Independent checks determine the outcome.

| Outcome | Reward | Reason |
| --- | --- | --- |
| Verified success | `1` | The submitted work met the episode's checks. |
| Completed failure | `0` | The attempt was scorable and failed. |
| Simulator outage, missing required coverage or operator cancellation | `null` | We lack a valid measurement. Report it separately. |

### Why we test the grader first

A learner can improve its [proxy reward][proxy] by exploiting what the
checker misses. Our [first grader][audit] awarded full credit to six faulty
designs. One buffer stored only seven bits of an eight-bit value. A later
test expected 255 and observed 127. Replaying the original passing tests
perfectly would have preserved the mistake.

The opposite error matters too. A test tied to one implementation can reject
another correct design, a problem documented in the [SWE-bench audit][audit-swe].
[EquivSVA][equiv] groups different implementations by observable behavior
and includes faulty variants. We use both kinds of control to ask whether
the grader can tell the difference.

[Version 2][controls] rejected the six known false passes and accepted six
alternative correct designs. Local reproduction matched **78 of 78 expected
verdicts**, including expected failures. All 34 deliberately inserted faults
had an input sequence exposing them at seed 7. These counts measure the
grader on specific controls. They leave room for undiscovered faults.

## How we will know whether learning helps

[OriGent][origent] shows how a real hardware repair can become an executable
exercise. We want the original to fail the target, the repair to pass it and
existing regressions to stay green. Keep related revisions and equivalent
designs in one split. Otherwise an agent can appear to generalize by
recognizing a renamed example. Public exercises remain development-only.

The [cross-branch experiment][plan] separates three possible explanations
for a higher score.

| Change under test | Hold fixed | What would change our conclusion? |
| --- | --- | --- |
| Client or harness | Checkpoint, tasks, grader, prompt, seeds and budgets | If calls become easier but verified solves stay flat, claim an interface improvement only. |
| Model checkpoint | Harness, independently checked grader, unseen tasks and budgets | If gains disappear on new design families or earlier skills regress, withhold the transfer claim. |
| Grader | Archived submissions and expected controls | If a known fault earns credit or a valid alternative fails, investigate the grader before using its rewards. |

Measure [repeatability][evals] alongside average success. Solving a design
once in three tries is useful when a reviewer can select a candidate.
Solving it three times out of three matters when a workflow runs unattended.
Count only complete triples for those comparisons. Report missing runs,
outages, unsupported success claims and cost per verified solve alongside
the paired results.

### Evidence as of 29 December 2026

- [Inkling 2 Mini][progress] completed 100 planned updates on logic
  expressions. Transfer to clocked RTL remains unmeasured. Keep the
  checkpoint, simulator and evaluation rules pinned while `main` evolves.
  Test a workbench change on the path that uses it. A change confined to
  MCP can leave the restricted solver untouched. Replay any shared tool
  change against the pinned baseline before adopting it.
- [Prime Agent and Pi][controls] matched on nine scripted pairs covering a
  counter, a stalled queue and the integrated timer. The 26 public assignments
  span six circuits. The integrated timer is a separate exercise. These
  scripts establish that the tested actions work through both clients.
- Independent reproduction by a second operator on a clean CPU machine and
  NoHalt review remain open. The planned comparison uses one frozen checkpoint
  across 26 assignments, three seeds and two clients, for **156 development
  attempts**. Training would separately require reviewed private splits,
  validated training records, checkpoint recovery and approval.

The longer-term [curriculum][levels] moves from small circuits to buses,
firmware and integrated systems. At each step the practical test stays the
same. Can someone else start from the saved inputs, reproduce the problem
and verify why the proposed change fixes it?

[harness]: https://github.com/muchmirul/chipsim/blob/3ab94b61af4eead6a8b528aa791360175eb1b533/docs/AGENT_HARNESS_PLAN.md#local-results
[lifecycle]: https://github.com/muchmirul/chipsim/blob/3ab94b61af4eead6a8b528aa791360175eb1b533/docs/CHIP_LIFECYCLE.md#choose-the-deliverable
[timer]: https://github.com/muchmirul/chipsim/blob/a644d9060f96ae4ce87da5793ac4d4e9eb949a21/extensions/rl/EVIDENCE.md#timer-integration
[contract]: https://github.com/muchmirul/chipsim/blob/a644d9060f96ae4ce87da5793ac4d4e9eb949a21/docs/RL_ENVIRONMENT.md#p0-curriculum
[audit]: https://github.com/muchmirul/chipsim/blob/a644d9060f96ae4ce87da5793ac4d4e9eb949a21/rl-foundations-audit.md#what-the-grader-missed
[controls]: https://github.com/muchmirul/chipsim/blob/a644d9060f96ae4ce87da5793ac4d4e9eb949a21/extensions/rl/EVIDENCE.md#cross-branch-checks
[plan]: https://github.com/muchmirul/chipsim/blob/a644d9060f96ae4ce87da5793ac4d4e9eb949a21/rl-env-temp.md#cross-branch-execution-plan
[progress]: https://github.com/muchmirul/chipsim/blob/a644d9060f96ae4ce87da5793ac4d4e9eb949a21/README.md#rl-curriculum-progress
[levels]: https://github.com/muchmirul/chipsim/blob/a644d9060f96ae4ce87da5793ac4d4e9eb949a21/plan-temp.md#readiness-at-each-level
[verilogeval]: https://arxiv.org/abs/2309.07544
[autochip]: https://arxiv.org/abs/2311.04887
[multi]: https://arxiv.org/abs/2609.04518
[proxy]: https://arxiv.org/abs/2209.13085
[audit-swe]: https://openai.com/index/why-we-no-longer-evaluate-swe-bench-verified/
[equiv]: https://arxiv.org/abs/2609.26751
[origent]: https://arxiv.org/abs/2611.38637
[evals]: https://www.anthropic.com/research/demystifying-evals-for-ai-agents
