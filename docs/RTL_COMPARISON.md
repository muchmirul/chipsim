# Measure the effect of ChipSim on an RTL agent

`chipsim review-compare` coordinates an offline paired study. It freezes
requests, creates a grading queue without treatment labels and analyzes
the independent grades. The benchmark harness still runs the models and
the official or task-specific graders. Keep problems, answers, score
receipts, checkpoints and private test data in the operator's store.

## What to compare

| Arm | Weights | Feedback | Starting draft |
| --- | --- | --- | --- |
| `inspection` | Original | Read-only inspection, no tools | A |
| `current` | Original | Frozen earlier ChipSim | A |
| `improved` | Original | Reviewed ChipSim build | A |
| `trained` (optional) | New checkpoint | Same reviewed build | A for isolated review behavior, or B for a declared end-to-end comparison |

The primary comparison is `improved` against `current`. Compare each
tool arm with inspection to measure the effect of offering tools. Count
zero-call tasks too. `trained` against `improved` measures a checkpoint
change under the new tools. With a different starting draft it includes
the quality of drafting. Hold sampling, task view, prompt policy, turn,
token and wall-clock limits constant. Start a clean session and independent
working directory per request. Keep graders, gold changes and hidden tests
outside the solving process.

| Suite label | Previously graded selection | Preserve in the grader |
| --- | ---: | --- |
| `verilogeval` | 156 | Task analyzer and grouping by design family |
| `rtllm` | 50 | Functional reference tests beyond the visible examples |
| `cvdp` | 92 | CVDP task and service checks, one verdict per task |
| `hwe-bench` | 211 | Frozen runnable repository selection, revisions and build closure |
| `phoenix-bench` | 413 | Project-specific harness, dependencies and repair scope |
| `siliconbench` | 94 | Task-specific functional and physical gates under identical constraints |

Counts describe the prior evaluated subsets. They do not establish case
identity, official leaderboard coverage or a target result. Use the same
versioned roster and grader for every arm. Maintain an exclusion ledger
before running. Retain unchanged submissions, timeouts and invalid attempts.
Resolve infrastructure failures on the frozen request before scoring.
Overlapping tasks across suites and projects with few independent families
limit interpretation. Never pool the six pass rates.

## 1. Freeze the experiment

The commands below use `chipsim` for `node scripts/chipsim.mjs`. Keep the
study outside any training or example directory. The template contains
opaque sample identifiers, with one request group per suite. Replace all
of them before collecting real evidence.

```sh
umask 077
chipsim review-compare example > plan.json
# Fill the roster, budgets and version digests in plan.json.
chipsim review-compare freeze plan.json jobs.jsonl
```

Archive the printed `pin` separately. All digests are 64 lowercase
hexadecimal SHA-256 values. Use a digest of a stable artifact manifest
for multi-file inputs, including relative paths and content hashes.

- `model` and optional `trainedModel` bind checkpoint, quantization and
  execution configuration. Use `null` if the trained arm is unavailable.
  With a trained arm include `trainedDraft` on every task. It must equal
  `draft` for `draftPolicy:"shared"`. Use `"per-model"` only when the
  training contrast includes a newly generated draft.
- `currentMcp` and `improvedMcp` each bind source revision, actual runtime
  fingerprint, tool inventory, launch configuration and external tool
  versions. A version string alone cannot identify behavior. Verify a
  fresh connection with `project` and `tools/list`. Bind prompts, sampling,
  allowed interventions, case visibility and harness revision to
  `reviewPolicy`. Disclose whether feedback was automatic or agent-initiated.
- `selection:"pilot"` accepts a smaller nonempty set in every suite.
  `"reference-counts"` additionally enforces the six counts above. Each
  suite fixes one independent `grader` digest and one `budget`. Every
  task has opaque `case` and `project` labels, a `problem` digest and the
  original `draft` digest. `project` is the unit of correlated outcomes,
  such as a shared repository or circuit family.
- The generated jobs contain randomized within-task order from stable
  request hashes and the seed. The inspection arm cannot use tools.
  A pilot on public synthetic tasks should precede a locked run.

## 2. Review and blind

For each line in `jobs.jsonl`, the trusted collector resolves the exact
inputs and records one JSON line in `submissions.jsonl`. Echo the actual
request with `id` removed. Verify it against the executed process. The
template below abbreviates hashes and the request object.

```json
{
  "id": "JOB_ID",
  "request": { "pin": "PIN", "suite": "cvdp", "case": "CASE", "other": "include all original request fields here" },
  "answer": "FINAL_ARTIFACT_DIGEST",
  "receipt": "UNIQUE_SOLVER_RECEIPT_DIGEST",
  "status": "submitted",
  "activity": {
    "automatic": { "simulation": 0, "probe": 0, "trace": 0, "other": 0 },
    "agent": { "simulation": 1, "probe": 0, "trace": 0, "other": 0 }
  },
  "cost": {
    "inputTokens": 530, "outputTokens": 320, "turns": 2,
    "toolCalls": 1, "toolMs": 264, "wallMs": 12400
  }
}
```

A simple JavaScript collector can destructure `const {id, ...request} = job`.
Classify each top-level tool request once. `automatic` covers harness
feedback and `agent` covers actions requested by the model. A call to
launch a simulation counts under `simulation`, a stimulus or watch edit
under `probe`, and a trace read under `trace`. Put other calls, including
status polling, under `other`. Include failed calls. The eight counts must
sum to `cost.toolCalls`. Keep the counting convention and automated policy
fixed across the tool arms. A simulator running inside a tool is one
request even if it evaluates hundreds of input patterns.

Use integer totals for the complete review, including retries. Status is
`submitted`, `unchanged`, `timeout` or `invalid`. An unchanged answer
must hash to the starting draft. For a timed-out or invalid attempt use
an explicit failure artifact in the grader store. This avoids substituting
a successful draft after observing a failed attempt.

```sh
chipsim review-compare blind plan.json PIN submissions.jsonl queue.jsonl
```

Archive the printed `seal` separately. Only send `queue.jsonl` and the
necessary problem and answer bytes to the independent grader. Identical
bytes for the same problem are graded once, including drafts. Freeze
grader randomness or use an externally preregistered consistency rule for
unstable graders. Exclude all developer feedback from the grading process.

## 3. Score

For every queue entry the grader returns one line containing `id`,
`grader`, `answer`, a unique `receipt` digest and `verdict` (`pass` or
`fail`). The first three fields must match the queue. A missing verdict,
mismatched hash or duplicate fails validation. The collector must verify
raw artifacts, enforce isolation and authenticate the grader. Digests bind
reported identities. They cannot establish who produced an arbitrary file.

```sh
chipsim review-compare score plan.json PIN submissions.jsonl SEAL grades.jsonl > report.json
```

Read each suite separately. `drafts` counts repaired and damaged drafts.
`contrasts` shows wins, losses, net tasks, percentage-point change, a
leave-one-project-out range, a 4,000-resample project bootstrap interval
and an exact two-sided project sign-flip test. `holmP` corrects across the
six suites for the same contrast. This family can differ from earlier
studies. Other contrasts are secondary. With one project the interval
and leave-one-out range are unavailable. Inspect the number of informative
projects before interpreting any interval. Cost totals cover solving only.
Use `outcomes.ARM.activity` for both request counts and the number of
tasks with any calls, simulations or experiments per initiator. A few busy
tasks can dominate call counts. Avoid interpreting usage as a causal effect
of the tool. The optional `inspection` and `current` comparisons against
`trained` combine the tool and checkpoint changes.

## Check archived labels separately

`chipsim review-compare historical labels.jsonl` reads exactly the six
reference counts. One row contains only `suite`, `case`, `project` and
numeric 0/1 labels `draft`, `inspection` and `current`. For the earlier
Inkling-ChipSim comparison use the evaluated rows with D03, 03 and 04,
or draft_03, pass_03 and pass_04 on CVDP. Use opaque identifiers while
preserving groups. This checks the paired arithmetic only. No new tool
effect can be inferred from archived grades.

Run `node --test test/review-compare.test.js` for a self-contained
collector and grader round trip with constructed labels, malformed
receipts, budget failures and clustering controls. The large synthetic
rehearsal uses 1,016 generated cases and all 4,064 treatment requests.
It checks the data flow only. No model results are produced.
