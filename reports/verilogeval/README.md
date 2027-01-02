# Does ChipSim MCP help an agent review Verilog?

[ChipSim](../../README.md) · [Connect an MCP client](../../README.md#mcp) · [Results CSV](results.csv)

**Inkling-ChipSim passed 103 of 156 tasks with simulator feedback and 92 by
inspection.** Both reviews started from the same draft. The difference was
11 additional passes, or **7.05 percentage points**. The supervised checkpoint
also improved, from 84 to 100 passes.

We ran this local comparison on NVIDIA's [VerilogEval v2 specification-to-RTL
tasks](https://github.com/NVlabs/verilog-eval/tree/c498220d0a52248f8e3fdffe279075215bde2da6).
Each task asks for a Verilog module that behaves as specified. The results
measure one round of review with automatic feedback. The model did not choose
tests or operate the simulator itself.

## Results by model

Each row covers all 156 tasks in the main run on 31 December 2026 (UTC). Compare
the two reviews **within a row**. The models differ in size, training,
quantization and prompt format.

| Model | First draft | Inspection | ChipSim MCP | Net passes | Adjusted p |
| --- | ---: | ---: | ---: | ---: | ---: |
| Inkling-ChipSim, update 100 | 88 | 92 | **103** | +11 | 0.047 |
| Inkling SFT | 82 | 84 | **100** | +16 | 0.002 |
| Qwen4-35B-A3B | 104 | 104 | 113 | +9 | 0.219 |
| Muse Glimmer 1.5 30B | 127 | 133 | 137 | +4 | 0.479 |
| Inkling base, format failure | 0 | 0 | 0 | 0 | 1.000 |

Inkling SFT is the supervised checkpoint. Inkling-ChipSim is the same model
after 100 reinforcement learning updates. Both showed a statistically
significant benefit from feedback at the 0.05 threshold. The Qwen4 and Muse
results were inconclusive. Whether reinforcement learning changed how much
feedback helped also remains uncertain (adjusted interaction p = 0.479).

## Where feedback helped

For Inkling-ChipSim, **all 11 net gains came from the 50 drafts that failed
a public check**. The table groups drafts by the diagnostic ChipSim returned.
The two score columns count final answers that passed the separate grader.

| Draft check | Tasks | Inspection | ChipSim MCP | Only MCP passed | Only inspection passed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Compile error | 12 | 1 | 6 | 6 | 1 |
| Output mismatch | 38 | 3 | 9 | 6 | 0 |
| Passed public checks | 104 | 88 | 88 | 0 | 0 |
| No usable module to test | 2 | 0 | 0 | 0 | 0 |
| **Total** | **156** | **92** | **103** | **12** | **1** |

For example, the shift register on task 085 produced an unexpected output.
Only the revision with feedback passed. On task 066, the edge capture
module failed to compile and only the inspection revision passed.

The public checks also missed defects. Of 104 drafts that passed them,
17 failed independent grading before review. **Use the simulator to guide
repairs and keep separate tests for acceptance.** This benefit varied by
task. In a separate NVIDIA CVDP project study, the same checkpoint passed
30 of 92 tasks by inspection and 28 with ChipSim, an inconclusive difference.

## How we compared the reviews

1. Generate one draft per model and task. Give two independent review
   sessions the original specification and that same draft. Each can keep
   the draft or replace it once.
2. For the assisted review of a usable module, the harness starts a fresh
   simulation job through
   [ChipSim MCP at 1b933ff](https://github.com/muchmirul/chipsim/tree/1b933ffae08de0509fa9aefb995716233150f73b).
   It runs a fixed set of sample inputs and returns the result and a short
   log, including compiler diagnostics or expected and actual output values
   on a mismatch. Inspection receives no simulator output.
3. Grade each submission separately with Icarus Verilog 12 and NVIDIA's
   testbenches and analyzer. Reviewers never see the reference solution or
   grading results. A missing submission counts as a failure.

We used greedy decoding, seed 75 and a 1,024-token limit for the draft and
each review. We retained four tasks whose reference designs failed the stock
analyzer. Excluding them leaves both trained Inkling checkpoints' pass counts
unchanged, out of 152. Fresh grading reproduced the verdicts for all 679
distinct nonempty submissions, counting identical submissions once per task.

## How reliable is the difference?

We grouped related problems into 81 families. A two-sided exact test swaps
the review labels for a whole family at a time. We applied Holm correction
across the 13 planned secondary comparisons on VerilogEval. The pointwise
95% intervals from 10,000 family bootstrap samples were **+2.89 to +11.39**
percentage points for Inkling-ChipSim and **+5.37 to +15.12** for Inkling SFT.
They describe variation across tasks. We ran one generation per condition
and did not measure variation across training runs.

In the main run, base Inkling repeated formatting markers and produced no
usable submissions. In a follow-up allowing 96 reasoning tokens within the
same total limit, it passed 96 tasks by inspection and 107 with MCP.
Inkling-ChipSim went from 95 to 106 and Inkling SFT from 97 to 107.

The [aggregate CSV](results.csv) keeps the main run and follow-ups separate,
including changes to model precision and the Muse prompt date. Each row
counts tasks passed by both reviews, by one review alone or by neither.
For Inkling-ChipSim, 91 passed both ways, 12 passed only with MCP, one passed
only by inspection and 52 failed both ways. The difference in percentage
points is `100 × (12 − 1) / 156 = 7.05`.

These aggregate results let you check the pass counts and differences.
Reproducing the statistical tests requires the outcomes grouped by problem
family. Repeating the experiment also requires the original model files,
harness and test fixtures.

## Try the review on your own RTL

[Connect your client](../../README.md#mcp)
and follow the [MCP agent loop](../../docs/WORKBENCH_MCP.md#agent-loop).
Give the reviewer the first failing input and the expected and actual
outputs, then run your acceptance tests on the revised module.
