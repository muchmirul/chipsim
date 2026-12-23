# FIFO repair episodes

Use `chipsim rl help` for the action fields and `chipsim://guide/rl` for this guide.
The CPU development task `fifo-stall-v1` derives a broken design from the
ready/valid FIFO in `examples/design/ready-valid-fifo`. A consumer
stall makes the FIFO repeat a word. The agent sees the interface contract,
the editable module, public checks and edge samples. A separate queue checks the
sealed repair. This profile declares `split=development` and `trainingEligible=false`.
The scripted solution and public starter are development controls.
Keep them out of held-out evaluations and policy updates.

## Give the solver its context

In an `rl-env` checkout, the operator follows `documentation.md` at the repository
root. The solver prompt ships at `extensions/rl/agents.md` under the package root.
For a host that accepts only text, give the solver this short instruction with
the public reset result, then forward only its step receipts.

> Repair the FIFO using the allowed actions. Return one JSON action per turn.
> Read the source, simulate the failure and inspect the trace before editing.
> Send the complete module as the edit text, preserving the interface. Simulate
> your change. Submit the latest passing job ID with a brief explanation.
> If a call is denied, use the latest receipt and remaining budget. Stop at
> submitted or closed. Use finish if you cannot complete the repair.

The controller supplies the digest and request ID for a JSON-only solver.
With Verifiers, the solver calls `instructions` and then `act` with the action,
expected digest and request ID. A host may prefix these names with `chipsim_`.
Keep the full operator guide and the archive out of the solver prompt.

## Try the controller

Use POSIX, Node 22.13 or newer, Python 3.10 or newer, and Icarus Verilog
(`iverilog` and `vvp` on PATH). From a checkout, replace `chipsim` below with
`node scripts/chipsim.mjs`. The local workbench uses only standard Python modules.
For the optional stdio transport, install the SDK with
`npm ci --prefix extensions/mcp` at the package root and add `--transport mcp`
to `demo` or `reset`. The controller opens the existing ChipSim MCP server on
the episode project. Existing MCP clients and tool names stay the same.

```sh
work=$(mktemp -d)
chipsim rl demo "$work/control" > "$work/result.json"
cat "$work/result.json"
pin=$(jq -er '.result.sha256' "$work/result.json")
chipsim rl replay "$work/control" --sha256 "$pin"
chipsim rl replay "$work/control" --sha256 "$pin" --execute "$work/fresh" --transport local
```

The demo reads, simulates, inspects a failing trace, edits, simulates again,
submits and grades. Expect six charged calls and reward 1. The example uses
`jq` for JSON extraction. Keep the trusted SHA-256 separately from the archive.
It covers canonical JSON of the state. The envelope also contains a copy of
the digest. Offline replay needs only `episode.json` in the supplied folder and
the matching implementation. It verifies receipts and recomputes the queue
witness and reward. Execution replay uses a new directory, maps new job and run
IDs, and checks implementation, inventory, tool pins, observations, call costs
and verdict. It uses native grading even for Verifiers archives. It cannot
recreate outages, wall-clock timing or arbitrary external interventions.

## Connect an agent

Run the CLI as a trusted controller. Expose only the reset result and step
receipts to the policy. Keep the episode folder, supervisor commands, unrestricted
workbench, shell and credentials out of its reach. Local public and private
projects run under the controller account. The RTL filter restricts syntax
and edits but provides no OS isolation. Use a disposable isolated worker for
untrusted input, including when using the Docker grading adapter.

```sh
chipsim rl reset "$work/attempt" --calls 12 --seconds 300 --seed 7 > "$work/start.json"
digest=$(jq -er '.result.digest' "$work/start.json")
chipsim rl step "$work/attempt" --id sim-1 --digest "$digest" --input '{"op":"simulate"}'
chipsim rl step "$work/attempt" --id trace-1 --digest "$digest" --input '{"op":"trace"}'
```

- Use a fresh request ID and the latest `result.digest` for each action. Retrying
  identical arguments after interruption recovers the same receipt. A conflicting
  request ID fails. An out-of-profile operation or stale edit consumes a call.
- `read` returns `rtl/rv_fifo.sv`. `logs` and `trace` return bounded simulator
  output and edge samples from the last simulation. Inspect the initial failure
  before editing. Use `--input -` to read JSON from stdin, for example
  `jq -n --rawfile text repair.sv '{op:"edit",text:$text}'` piped to a step.
  Keep the module interface intact. Any edit invalidates the earlier job.
- Simulate again. Send `{"op":"submit","job":"JOB_ID","report":"Repair summary"}`
  with the latest passing `result.observation.job`. The controller verifies project,
  plan, checks and source before sealing the submission. `finish` concedes for zero.
- Run `chipsim rl grade "$work/attempt"` after submission. The private monitor
  samples width/depth pairs 8/4, 3/2 and 16/8. A Python queue checks ordering,
  occupancy, reset, wraparound, stalls and simultaneous transfers. A fresh private
  seed is archived separately from the public seed label. Treat the archive as
  confidential. A public pass alone earns no credit.
- Check `result.result.outcome` in the grade response. Success earns 1 and failure
  earns 0. Infrastructure errors and operator cancellations have null reward.
  Use `chipsim rl cancel "$work/attempt"` between actions or after interruption.
  The top-level `ok` indicates command execution, not design correctness.

## Optional Prime Verifiers v1 controls

From the repository root on Linux x86-64, install the MCP SDK as above.
Use Python 3.12, Docker and a separate virtual environment. Allow time for the
first image build and dependency downloads.

```sh
export CHIPSIM_RL_ROOT="$(mktemp -d)"
venv="$CHIPSIM_RL_ROOT/venv"
uv venv --python 3.12 "$venv"
uv pip install --python "$venv/bin/python" -r extensions/rl/requirements-verifiers.txt
docker build -t chipsim-rl-grader:debian-v1 - < extensions/rl/Grader.Dockerfile
docker image inspect --format '{{.Id}}' python:3.12.8-slim-bookworm chipsim-rl-grader:debian-v1
export PYTHONPATH="$PWD/extensions/rl"
"$venv/bin/vf-validate" chipsim_fifo --runtime.type docker -n 1 --output-dir "$CHIPSIM_RL_ROOT/validation"
"$venv/bin/python" -B extensions/rl/test_verifiers.py -v
```

Keep `CHIPSIM_RL_ROOT` private and retain it after the containers exit. Record
image IDs with the report because tags and Debian package versions can change.
The validation hook calls the per-attempt tools, collects only the sealed RTL,
and calls `vf.grade_submission` with isolated scoring and zero retries. The
verifier checks the transferred bytes before staging private inputs. The tests run
two concurrent toolsets and check a repair that only passes the public tests and an image
without a simulator. These scripted checks do not exercise a model or optimizer.

Run `python3 -B extensions/rl/test_episode.py -v` for native controls.
`chipsim rl expression GROUP_DIR` reads one legacy NoHalt v5 qualification group
with eight sessions and a report. It checks recorded calls, action masks,
verdicts, rewards and centered advantages using the recorded independent checks
and unsupported-answer flags. This read-only import does no fresh inference or
simulation and is ineligible for training.
