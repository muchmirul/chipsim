# Running ChipSim hardware exercises

Use this runbook on `rl-env` to check a scripted solution, connect an agent
or reproduce a grade. An **episode** is one attempt at a task. The **solver**
chooses actions. The **controller** runs them and records the results.
An independent **grader** tests the submitted design.

[Inkling 2 Mini post-training](README.md#rl-curriculum-progress) uses small
logic expressions. The hardware exercises here test the environment on CPU.
They report `trainingEligible=false`. A separate trainer handles weight updates.

## Choose your role

| Who is running | What to give them |
| --- | --- |
| Coding agent setting up the experiment | [AGENTS.md](AGENTS.md) and this runbook |
| Model solving one episode | [Solver context](extensions/rl/agents.md), public reset result and its own step receipts |
| Operator checking reproducibility | [Pinned P0 grader](docs/RL_ENVIRONMENT.md#reproduce-the-grader) and [FIFO controls](test/fixtures/rl-fifo-v1/README.md) |
| Operator comparing Prime and Pi | [Scripted pilot and three-seed report](docs/RL_ENVIRONMENT.md#three-seed-comparison) |
| Curator checking private revisions | [Repair qualification and split checks](docs/RL_ENVIRONMENT.md#private-repair-candidates) |
| Engineer connecting a learner | [Training handoff](#training-handoff) and [acceptance gates](chipsim-rl-env-plan.md#execution-order-and-acceptance-gates) |

## Choose the exercise

- **Progressive hardware practice.** Run `node scripts/chipsim.mjs rl progressive list`
  and follow the [six-step guide](docs/PROGRESSIVE_RL.md). Use `rl progressive`
  throughout. Give the solver only the progressive section of the prompt.
  Use its dedicated solver extension for a supervised agent run.

- **First run — FIFO repair.** Follow sections 1–4 below. The original
  `fifo-stall-v1` task uses Icarus Verilog on the host. Its edits use
  `edit.text`. You can run it locally or through MCP.
- **P0 — 26 hardware assignments.** Start with
  `node scripts/chipsim.mjs rl curriculum list`. Follow the
  [P0 setup](docs/RL_ENVIRONMENT.md#run-the-controls) to build the Docker
  image and try the timer. Use `rl curriculum` throughout. This profile
  uses `edit.artifact` for edits, including its own FIFO exercises.
- **Timer integration.** Run the [three controls](docs/RL_ENVIRONMENT.md#timer-integration)
  with `--family timer --mode integrate`. Give the solver only the timer
  instructions. The [pinned reproduction](docs/RL_ENVIRONMENT.md#reproduce-the-grader)
  covers the original P0 catalog separately.
- **Processor compatibility.** The [processor preflight](docs/RL_ENVIRONMENT.md#external-processor-projects)
  checks projects generated on `main` for future firmware tasks. It returns
  a compatibility result without awarding a score.

For the [P0 audit](rl-foundations-audit.md#what-the-grader-missed), run
`python3 -B test/fixtures/rl-p0-audit.py` after building the Docker image.
Expect six public passes and six private scores of zero. Use offline replay
for archived v1 results and start a new episode to test v2.

### Task to give a coding agent

> In the ChipSim `rl-env` checkout, read `AGENTS.md` and `documentation.md`.
> Check the current task and eligibility. Run the CPU control and replay both
> archived repairs. For client checks, run the scripted Prime and Pi pilot.
> Keep solutions, plans and grading inputs private. Report failures,
> exclusions and replay pins. Live comparison waits for independent grader
> acceptance and NoHalt checkpoint review.

## 1. Check the checkout

Run the shell blocks in Bash from `chipsim-rl-env`. Use the branch CLI
explicitly because an installed `chipsim` may point to a different revision.
Only the [processor example](docs/RL_ENVIRONMENT.md#external-processor-projects)
uses `../chipsim-main/scripts/chipsim.mjs` to generate a project.
[Two-checkout setup](docs/DEVELOPMENT.md#work-on-both-branches)
The native runner uses POSIX, Node 22.13+, Python 3.10+, Icarus Verilog and
standard Python modules. The examples also use `jq`.

```bash
git status --short --branch
git worktree list
git rev-parse HEAD
node --version
python3 --version
command -v iverilog vvp jq
node scripts/chipsim.mjs rl help | jq -e '.result | select(.task == "fifo-stall-v1")'
```

If a tool is missing, add its installation directory to `PATH` and repeat
the checks. For MCP, run `npm ci --prefix extensions/mcp` once in a fresh
checkout. The controller starts a server for the episode's project.

## 2. Prove the environment works

Use a private directory outside the repository. Each new episode and execution
replay needs a destination that does not yet exist.

```bash
umask 077
work=$(mktemp -d)
printf 'Run directory %s\n' "$work"
node scripts/chipsim.mjs rl demo "$work/control" --transport local > "$work/control.json"
jq -e '.ok and (.result.trainingEligible == false) and
  (.result.result | .outcome == "success" and .reward == 1 and .calls == 6)' "$work/control.json"
pin=$(jq -er '.result.sha256' "$work/control.json")
node scripts/chipsim.mjs rl replay "$work/control" --sha256 "$pin"
```

Stop and inspect the JSON if a command fails or the assertion prints `false`.
Keep the pin independently of `episode.json`. It hashes the canonical state,
so a file checksum is a different value. With the optional MCP SDK installed,
repeat the same actions in a fresh project through the other transport.

```bash
node scripts/chipsim.mjs rl replay "$work/control" --sha256 "$pin" \
  --execute "$work/mcp-replay" --transport mcp
```

Expect the same six calls and reward, with fresh job IDs. The demo supplies a
known repair. Record it as scripted. Use the [two archived controls](test/fixtures/rl-fifo-v1/README.md)
to check that a public pass can still earn zero. Run
`python3 -B extensions/rl/test_episode.py -v` for interruption, fault, stale
receipt and isolation tests. Check for skipped HDL tests if Icarus is missing.

## 3. Run one agent attempt

The controller owns the workspace, tools, budgets and grade. The solver receives
only [its instructions](extensions/rl/agents.md) and public observations. Keep
the full repository, supervisor shell, archive, private tests and credentials
outside its reach. Run untrusted RTL on an isolated disposable worker. The public
simulator runs on the controller host even when a Docker verifier grades the
submission.

Choose a **single** route for the attempt.

- **CLI** — Use the walkthrough below. The host maps each model response to
  exactly one step. Set `--transport mcp` on reset to use the existing ChipSim
  MCP implementation. The default `local` route uses the workbench directly.
- **Prime Verifiers** — Follow the [isolated setup](docs/RL_ENVIRONMENT.md#optional-prime-verifiers-v1-controls).
  The taskset `chipsim_fifo` supplies a fresh toolset for each attempt.
  `instructions` returns the initial result and `act(action, expected_digest,
  request_id)` returns a receipt directly. Verifiers handles submission transfer
  and grading. Keep `CHIPSIM_RL_ROOT` private. `vf-validate` exercises scripted
  controls. A model client and learner are separate integrations.

### CLI walkthrough

Continue in the same shell with `$work` from section 2. The first three actions
below show how to drive the protocol manually. For an unassisted attempt let
the model select **every** action, including those first three. Record any host
help separately.

```bash
episode="$work/attempt"
node scripts/chipsim.mjs rl reset "$episode" --calls 12 --seconds 300 --seed 7 \
  > "$work/start.json"
jq -e '.ok and .result.phase == "open" and (.result.trainingEligible == false)' "$work/start.json"
jq '.result' "$work/start.json"
```

The host should retain each action, its request ID and the **preceding** receipt
before execution. This helper uses the preceding receipt to supply the digest.
Its first argument is the previous receipt name and its second is a fresh,
host-chosen ID. Use simple names such as `s1` and `s2`.

```bash
chipsim_episode_step() {
  local previous="$1" id="$2" digest
  digest=$(jq -er '.result | select(.phase == "open") | .digest' "$work/$previous.json") || return 1
  node scripts/chipsim.mjs rl step "$episode" --id "$id" --digest "$digest" \
    --input - < "$work/$id.action" > "$work/$id.json" || return 1
  jq -e '.result' "$work/$id.json"
}

printf '%s\n' '{"op":"read"}' > "$work/s1.action"
chipsim_episode_step start s1
printf '%s\n' '{"op":"simulate"}' > "$work/s2.action"
chipsim_episode_step s1 s2
printf '%s\n' '{"op":"trace"}' > "$work/s3.action"
chipsim_episode_step s2 s3
```

Expect a failing public simulation and nonempty edge samples. Let the solver
reason from the source, goal and trace. For a manual walkthrough, save the
proposed complete module as `$work/repair.sv`. For a JSON-speaking model, save
its exact edit object as `$work/s4.action` and skip the conversion with `jq`.

```bash
jq -nc --rawfile text "$work/repair.sv" '{op:"edit",text:$text}' > "$work/s4.action"
chipsim_episode_step s3 s4
jq -e '.result.observation.edited == "rtl/rv_fifo.sv"' "$work/s4.json"
printf '%s\n' '{"op":"simulate"}' > "$work/s5.action"
chipsim_episode_step s4 s5
```

Check `phase` and `observation` after every step. If the edit was denied or the
test failed, return the evidence to the solver and continue with fresh IDs. The
following manual example assumes step five passed. Replace the sample report
with the solver's explanation. Sending a wrong job ID ends the attempt.

```bash
jq -ec '.result | select(.phase == "open" and .observation.passed == true) |
  {op:"submit",job:.observation.job,report:"Repaired stall handling and reran the public regression."}' \
  "$work/s5.json" > "$work/s6.action" && chipsim_episode_step s5 s6
```

Once the phase is `submitted` or `closed`, stop sampling. Only the operator
runs the native grader. Retain its JSON even if the command exits nonzero.

```bash
node scripts/chipsim.mjs rl grade "$episode" > "$work/grade.json"
jq '.result | {episode,split,trainingEligible,result,archive,sha256}' "$work/grade.json"
```

## 4. Interpret the evidence

| Observation | Controller response |
| --- | --- |
| Lost response or pending request | Retry with exactly the same ID, previous digest and action. For example, rerun `chipsim_episode_step s1 s2` using the saved files. |
| `observation.denied` | The call was charged. If still open, correct the action with a new ID and the latest digest. |
| `observation.passed=true` | A public check passed. Submit the matching job before any further edit. |
| `result.result.outcome=success` | Independent grade succeeded. Reward 1. |
| `failure` | Reward 0. Includes a wrong design, invalid submission, concession or exhausted budget. |
| `infrastructure` or `cancelled` | Null reward. Exclude from learning and count separately. Inspect the recorded reason. |
| Top-level `ok=false` | Inspect `error` or the infrastructure result. Preserve the failed attempt. |

Use `node scripts/chipsim.mjs rl cancel "$episode"` only as an operator between
actions or after interruption. A solver can concede with `{"op":"finish"}`.
A successful shell command alone says nothing about the verified outcome.

## Training handoff

ChipSim provides the environment. A separate learner owns policy sampling,
token probabilities, optimization and checkpoints. The current development
task is useful for testing that connection. Never flip its eligibility flag
or feed the public fixtures, scripted repairs or archived expression sessions
into a policy update.

Before a weight update, follow the [project plan](chipsim-rl-env-plan.md#execution-order-and-acceptance-gates).

1. Have a second operator reproduce both controls on a clean machine. Compare
   Prime Agent and Pi using matched actions, budgets and then development trials.
2. Qualify a **separate training profile** with disjoint training, development and
   held-out design families. Require explicit training eligibility. Store hardware
   checkpoints separately from the Inkling 2 Mini expression checkpoints.
3. Collect fresh attempts under one frozen policy version per group. Save the
   actual input IDs, generated IDs, sampling log probabilities and action mask
   at each turn. Mask prompts and tool observations out of the policy loss.
4. Replay probabilities, verify reward and exclusion handling, and test restore
   and rollback. For centered binary rewards, uniform groups have zero learning
   signal. Report them separately from mixed groups.
5. Run a bounded update only after these checks. Evaluate independently on the
   held-out split. Keep an audit trail from each update to its eligible episodes.

For each run, report the revision, task and split, tools, model or scripted
source, assistance, budgets, attempts, verified outcomes, exclusions, elapsed
time, evidence location and whether any weights changed. A development run
should explicitly report **zero optimizer updates**.
