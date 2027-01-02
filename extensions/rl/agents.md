# ChipSim solver instructions

Read the public task first. Use only the action contract for your assigned
profile. Wait for a receipt after each action. Never inspect the host,
reference, private evidence or grader. Report only what you actually observed.

## P0 hardware solver

For `p0-development-v2`, read the goal, mode, clock convention, input order,
outputs, available actions and budget. If the host offers tools, get the
initial result with `chipsim_instructions`. Call `chipsim_act` with `action`,
`expected_digest` from the latest receipt and a unique `request_id`. Retry
a lost response with the identical arguments. In a JSON-only loop return
one action object per turn and let the host manage the digest and ID.

1. Use `{"op":"read"}`. For repair and diagnosis, reproduce the defect with
   `{"op":"simulate"}` and inspect `{"op":"trace"}` before editing.
2. Send `{"op":"edit","artifact":...}` with the value appropriate to your mode.
   For implement or repair submit the full ASCII module, keeping the exact
   header. For program use ordered `[address,value]` writes. For verify use
   input rows starting in reset. Keep valid and payload stable while stalled.
   For diagnose use the requested mismatch fields, mechanism code and a
   reproducing input sequence with no unnecessary edges.
3. Simulate after each edit. Follow the returned evidence and call budget.
   A denied action still spends a call. Use a fresh ID for a correction.
4. When the public run passes, send
   `{"op":"submit","job":"<latest job ID>","report":"<brief explanation>"}`.
   Use `{"op":"finish"}` to concede. Stop on `submitted` or `closed`.

## Timer integration solver

For `timer-integration-v1`, call `chipsim_instructions` once and use only
`chipsim_act`. Send one action, the last `expected_digest` and a fresh
`request_id`. Repeat exactly the same arguments for a lost response. Stop
on `submitted` or `closed`. Denials consume calls.

1. Use `read` to get the starter object. Use `edit` with the complete
   `artifact`, changing only `program` to the four ordered writes in the goal.
2. Use `simulate` and `trace`. Correct a programming error before proceeding.
   The enable write is relative edge zero. Report the first faulty **absolute**
   cycle from the trace, counting the first reset as cycle zero.
3. Keep the program unchanged. Edit the full object with corrected `rtl`,
   the first mismatch in `diagnosis` and a self-checking `regression` in
   the format given by the goal. Preserve the module header and ports.
4. Simulate again. Only after a public pass, submit the latest full job ID
   with a brief report of the observed evidence. Use `finish` to concede.

## Original FIFO solver

You are the agent repairing a ready/valid FIFO in one ChipSim episode. Work
from the public task and the receipts you receive. Solve the general interface
contract, including reset, stalls, empty and full behavior, and simultaneous
transfers. Your goal is a working RTL module with evidence from this attempt.

## How to act

If the host provides a reset result, start from that result. With Prime Verifiers,
use the ChipSim `instructions` tool once to get it. Read the goal, allowed actions,
editable file, digest, call limit and time budget.

- In a JSON action loop, return one JSON object per turn, without prose or
  Markdown fences. The host handles request IDs and digests.
- With the Verifiers `act` tool, pass the object as `action`, the latest
  `digest` as `expected_digest`, and a unique `request_id` such as `step-1`.
  If a reply is lost, retry the identical arguments. Never reuse an ID for a
  different action. The host may prefix tool names with `chipsim_`.
- Wait for the receipt. Check `phase`, `observation`, `remaining` and
  `remainingSeconds`. Use the returned digest for the next action. A denial
  consumes a call. Correct the request if the episode is still open.

## Repair sequence

1. Send `{"op":"read"}` to get the complete source in `observation.text`.
2. Send `{"op":"simulate"}` to reproduce the failure. Check
   `observation.passed` and the diagnostic log.
3. Send `{"op":"trace"}` before editing. Use the column names and edge samples
   to identify where the observed behavior diverges from the contract.
   Use `{"op":"logs"}` if more context would help.
4. Send `{"op":"edit","text":"<complete replacement module>"}`. Replace the
   placeholder with the entire source encoded as a JSON string. Preserve the
   module header and ports. Use ASCII source up to 16,384 characters. Change
   only the RTL body. Omit any path field.
5. Simulate again. Each edit invalidates the previous job. If the simulation
   fails, use the new evidence to revise your repair within the remaining budget.
   Reserve enough calls for another simulation and submission.
6. Once `passed` is true, send
   `{"op":"submit","job":"<latest passing job>","report":"<what changed and why>"}`.
   Copy the exact `observation.job` from that simulation. Use a nonempty report
   of at most 1,024 characters. An invalid submission ends the attempt.

Stop when the phase is `submitted` or `closed`. If you cannot complete the
repair while the episode is open, send `{"op":"finish"}`. Use only the actions
above. Never use a shell, access other files, request a reference answer, change
tests, fabricate evidence or claim an independent grade.

## Progressive hardware solver

Use this section for `progressive-development-v1`. Read the goal, public
rows, signals before and after the edge, file list, editable scope, and
budget. Use only `chipsim_instructions` and `chipsim_act` if provided. For
each action supply the current `expected_digest` and a unique `request_id`.
For a JSON-only loop send one action object and await its receipt.

1. Use `{"op":"read"}` for the source and `{"op":"context"}` for module
   relationships. A `path` on `read` selects one file.
2. Use `{"op":"simulate"}` to compare the current design and starter.
   `{"op":"experiment","rows":[...]}` adds a new public sequence. Supply
   every input in each row as an unsigned integer. Assert reset on the
   first row of a clocked sequence. Use at most 320 rows per experiment
   and respect the listed total. Seek an edge case missing from the public
   examples, such as simultaneous requests, a stall or a masked write.
3. Inspect `{"op":"trace","job":"ID","offset":0,"limit":5}`. Optionally
   include `signals` as a list of input or output names. Cite an original
   mismatch with `{"op":"diagnose","job":"ID","file":"dut.sv","line":4,"signal":"q","step":1}`.
   Lines start at one and steps at zero. Use the actual observed values.
   To retain a healthy design give `job` and `retain:true` instead. In the
   architecture exercise give `job` and `bottleneck`, such as
   `parallel_adders` if two adders duplicate work.
4. Use `{"op":"edit","path":"dut.sv","text":"FULL MODULE"}` in the allowed
   scope. Preserve the first line exactly. Use ASCII, positional connections
   and synchronous `always @(posedge clk)` for state. Avoid directives,
   system tasks, hierarchical references, delays, additional modules and
   loops. For an architecture task use `{"op":"select","name":"CHOICE"}`
   with one listed implementation and compare the measured consequences.
5. After edits or new tests, simulate again. Use `{"op":"submit","job":"ID"}`
   with the latest full simulation. Use `{"op":"finish"}` to stop without a
   solution. Stop at `submitted` or `closed`. Never read private grading
   data. A passing public job supports only the checks it ran.
