# Using ChipSim as an agent training environment

**28 December 2026 · Inkling 2 Mini post-training is underway.** NoHalt runs
Phase 1 on small logic expressions using ChipSim for simulation feedback.
The [P0 curriculum](README.md#rl-curriculum-progress) still awaits independent
verification before training.

**Current capability on `rl-env`** — [P0 development exercises run on CPU](README.md#rl-curriculum-progress).
P1–P3 are planned. The original `fifo-stall-v1` and current `p0-development-v2`
profiles report `split=development` and `trainingEligible=false`. Use them to
test the agent loop and scoring. No P0 model has passed evaluation. This branch
has no optimizer or `chipsim rl train` command.

The [processor preflight](docs/RL_ENVIRONMENT.md#external-processor-projects)
checks separately generated projects and current run evidence for future
firmware and subsystem tasks. The processor extension stays in its own
checkout. This check awards no reward and leaves P0–P3 readiness unchanged.

The [P0 grading audit](rl-foundations-audit.md#what-the-grader-missed)
found six false rewards in v1. [Grader v2](docs/RL_ENVIRONMENT.md#p0-grader-versions)
rejects all six. Run `python3 -B test/fixtures/rl-p0-audit.py` with the Docker
grader installed. Expect six public passes and six private zero rewards.
Keep the audit outside solver context. Use offline replay for historical v1
archives and a fresh reset for v2.

Check [environment and model readiness](plan-temp.md#readiness-at-each-level)
separately. Developing a later level can proceed while earlier levels are being
qualified. Report scripted outcomes and model outcomes separately.

| Who is running | What to give them |
| --- | --- |
| Coding agent setting up the experiment | [AGENTS.md](AGENTS.md) and this runbook |
| Model solving one episode | [Solver context](extensions/rl/agents.md), public reset result and its own step receipts |
| Operator checking reproducibility | [Replay controls and expected results](test/fixtures/rl-fifo-v1/README.md) |
| Engineer connecting a learner | [Training handoff](#training-handoff) and [acceptance gates](chipsim-rl-env-plan.md#execution-order-and-acceptance-gates) |

### Choose the correct profile

- Use the [P0 operator guide](docs/RL_ENVIRONMENT.md#p0-curriculum) for the
  26 new assignments. Discover them with `node scripts/chipsim.mjs rl curriculum list`.
  A first end-to-end control is `node scripts/chipsim.mjs rl curriculum demo "$(mktemp -d)/timer" --family timer --mode program`.
  Build the Docker image first. See [measured controls](extensions/rl/EVIDENCE.md).
- Sections 1–4 below walk through the original FIFO task, which retains its
  native and MCP transports. Pass only the corresponding section of the solver
  instructions. The P0 runner uses separate commands and accepts a typed
  `artifact` field for edits.

### Task to give a coding agent

> In the ChipSim `rl-env` checkout, read `AGENTS.md` and `documentation.md`.
> Check the current task and eligibility. Run the CPU control and replay both
> archived repairs. If a model client is configured for this experiment,
> give it `extensions/rl/agents.md` and run one fresh development attempt with
> 12 calls and 300 seconds. Keep the solution and grader private. Report
> scripted and model results separately, including failures, exclusions and
> replay pins. Explain what remains before the first eligible learner update.

## 1. Check the checkout

Run the shell blocks in Bash from the ChipSim repository root. Use the branch CLI
explicitly because an installed `chipsim` may point to a different revision.
The native runner uses POSIX, Node 22.13+, Python 3.10+, Icarus Verilog and
standard Python modules. The examples also use `jq`.

```bash
git status --short --branch
git rev-parse HEAD
node --version
python3 --version
command -v iverilog vvp jq
node scripts/chipsim.mjs rl help | jq -e '.result | select(.task == "fifo-stall-v1")'
```

If Icarus is installed under this machine's micromamba directory, run
`export PATH="$PATH:$HOME/.local/share/micromamba/bin"` in this shell before the
checks. For MCP, run `npm ci --prefix extensions/mcp` once in a fresh checkout.
The controller starts its own project-bound stdio server. Existing MCP clients
keep their normal workbench tools.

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
   held-out design families. Require explicit training eligibility. Keep the
   existing NoHalt expression experiment and its checkpoint directory separate.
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
