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
