# Review a hardware change

Run `chipsim design guide rtl-review` for the installed examples and inputs.
Use an `rtl-review` task to compare an edit with the original RTL under one
behavioral contract. The [starter](../examples/rtl-review) checks a four-bit
accumulator with load priority, wraparound and backpressure. Copy it to a
temporary project. A recent Icarus Verilog (`iverilog` and `vvp`) and Yosys
must be on PATH for this example.

```sh
project=$(mktemp -d)
cp -R examples/rtl-review/. "$project/"
node scripts/chipsim.mjs workbench review_context --project "$project" \
  --input '{"spec":"review.json","changed":["step.sv"]}'
node scripts/chipsim.mjs design run --project "$project" --target review --wait
```

Read `job.run` from the completed job. The 64-character run ID identifies
evidence. The job UUID is for status and logs. A failed job can still
publish useful evidence. Use `agent help` → `examples.rtlReview` to find
the installed files. On MCP read `chipsim://guide/rtl-review`.

## Agent repair loop

Use `chipsim_` before each operation on MCP. The CLI is
`chipsim workbench TOOL --project DIRECTORY --input JSON`. In workspace
mode include the project handle. Run trusted HDL only. Managed jobs use
copied inputs and host tools with the operator's permissions. Keep
untrusted submissions in a separate sandbox.

1. Read `project` and `review_context`. With no spec the latter indexes local
   Verilog sources. With `{"spec":"review.json","changed":["step.sv"]}` it
   uses the declared source order, shows affected files, includes, modules,
   packages, missing definitions, tools, sample counts and probe hash.
   The index is heuristic. Check conditional compilation, parameters and
   source order in the real build. Try `{"filelist":"build.f"}` to inspect
   a build before authoring a spec. Use `offset` and `limit` for paging.
   For each affected file, `impactPath` shows a shortest dependency chain
   from an edit, up to 12 files. A changed file list marks the entire
   selected build. `moduleLines` and `packageLines` give the declaration
   lines in the same order as their respective names.
2. Capture a fresh baseline with `job_start`
   `{"target":"review","requestId":"base-1","reuse":false}` and poll
   `job_status` with `{"job":"JOB_UUID","waitMs":10000}` until terminal.
   Preserve request IDs for retries of the same action. Give new runs new IDs.
3. Call `candidate_create` with a label. Keep its `id` and `baseRevision`.
   Pass `candidate` on all calls on that copy. Read and edit the proposed
   source with `file_read` and `file_write` using `expectedHash`. Leave the
   contract and the original tests alone. To reproduce the regression,
   change `prior + data` in `step.sv` to `prior - data`.
4. Start the same target on the candidate with `reuse:false`. Call
   `review_result` with `{"candidate":"UUID","run":"RUN","baseline":"BASE"}`.
   The baseline is in the immediate parent. Without a candidate both runs
   come from this project. Specify `task` when a run has multiple reviews.
   Inspect `inputsCurrent`, `ready`, failing pins and surrounding samples,
   suspected source assignments, the Yosys driver cone, proof scope and
   any physical limits. Follow the attached artifact IDs for full evidence.
   Use `view:"cases"` with `status:"regressed"`, or page `view:"samples"`
   and `view:"formal"`. For compiler logs use `view:"diagnostics"`.
   The summary previews up to 12 messages per group. Recorded diagnostics
   are capped at 32 per stage. Read the stage log for a complete account.
   Sample and case-step indices start at zero. Each
   register crossed adds one to `edgesBack`. A possible driver is a lead
   to check against observed values. `comparison.trace.firstPin` shows the
   first output difference across matching cases. It can differ from the
   first failed expectation if both designs have defects. Inspect
   `earlierWatch`, `comparison.editedAssignments` and
   `comparison.driversInChangedFiles`. The assignment list looks for new
   lines in the top module mentioning the observed output or earlier
   watch. It returns up to eight leads from the first 256 indexed
   assignments to observed signals. A moved or repeated statement can
   be absent from this list. The source excerpts use
   the same line number in each captured file. Check for shifted lines.
5. Test a hypothesis with `review_probe`. Supply the current hash of
   `probes.json` from `review_context.contract.probes.sha256`. For example,
   the following request copies the failing input prefix and adds a child
   wire to the next trace. On a current run with room for a new probe,
   `suggestions[].experiment` can supply the call and arguments. Add a
   project handle in workspace mode. After each write re-read the hash.

   ```json
   {
     "candidate": "UUID",
     "spec": "review.json",
     "expectedHash": "PROBE_SHA256",
     "name": "recompute-sum",
     "watch": ["add_word.prior"],
     "source": { "run": "RUN", "kind": "mismatch" }
   }
   ```

   Use `kind:"formal"` for the defined input prefix of a SAT witness, or
   replace `source` with `steps` containing complete input rows. Expected
   values always come from the spec. Re-run with a new request ID. Current
   watches apply to all samples. Check reset and observation phase if a
   symbolic trace does not reproduce.
   For short failures, `suggestions[].alternatives` offers up to two
   experiments. Each changes one single-bit input other than reset and
   keeps all other stimulus through the failure. The chosen step comes
   from the earlier watch in the same case, a preceding event or the
   mismatch. ChipSim omits prefixes over 8 KiB and those already tested.
   Check `change` and send one proposal's `arguments` to `review_probe`.
   Re-read the probe hash before appending another. Only the rerun can
   show whether the change removed the failure.
6. Compare again after a repair. Use `candidate_diff` to read the exact
   change. Pass its `revision` as `expectedCandidateRevision`, its
   `baseRevision` as `expectedRevision`, plus `candidate` and
   `review:{"baseline":"BASE","run":"REPAIRED_RUN"}` to `candidate_apply`.
   The parent policy in this example requires the candidate to pass
   the entire target. A rejected application leaves the parent unchanged.

When only logs are available, call `review_diagnostics` with `stage`,
`original` and `candidateLog`. Use the same compiler, flags, working
directory and scope on both sides. The result separates added, persistent
and absent messages using normalized text, location and stage. Diagnostics
can shift with line edits. Unsupported constructs and missing dependencies
are identified heuristically. A clean excerpt cannot certify a build.

## Contract

The [manifest](../examples/rtl-review/chipsim.design.json) declares an
`rtl-review` task with `options.spec` pointing to one JSON file. The
[example contract](../examples/rtl-review/review.json) is a complete
`chipsim-rtl-review` version 1 file. No HDL or shell text is evaluated
from the expression language.

| Field | Meaning |
| --- | --- |
| `top`, `sources` | Simple module name and 1–256 relative `.v`, `.sv`, `.vh` or `.svh` paths. List headers too. `includeDirs` selects project directories. Only source units are compiled. |
| `defines`, `filelist` | For explicit sources, `defines` maps names to `true` or unsigned 32-bit integers. Alternatively use one file list in place of `sources`, `includeDirs` and `defines`. |
| `inputs` | Complete input pin map excluding the clock. Use unsigned widths 1–64. Values accept safe JSON integers or decimal, binary or hexadecimal strings. |
| `clock`, `reset` | Omit both for combinational logic. Otherwise name a positive-edge clock and a reset input with explicit active level. Start each case in reset. |
| `state` | Optional register map with `width`, `initial` and `next`. Active reset loads initial values. All transitions read the same old state. |
| `events` | Up to 16 named one-bit predicates on inputs and old reference state. Observe coverage with `eventHits` and the last matching steps through the first failure in `first.events`. |
| `outputs` | Map physical pins to [typed expressions](CONNECTED_CIRCUITS.md) over inputs and updated state. Use `ref`, `bits` with `width`, or `op` with `args`. Operators include bitwise logic, modular add/subtract, equality, unsigned less-than, mux, slice and concat. |
| `cases` | Up to 256 named sequences, each with 1–256 complete input rows under `steps`. For fixed-table mode give every output an integer width and provide `{"inputs":{...},"expected":{...}}` per row. Table mode excludes state, generation, formal and probe files. |
| `generate` | Enable `boundaries`, `pairs`, `stalls` with handshake pins, cycles and optional payload, `fifo` with push, pop, data and depth, or seeded `random` sequences of `steps` rows. `exhaustive` enumerates at most 12 combinational input bits. Specify other protocol-specific overflow, flush and reset priority cases explicitly. |
| `watch`, `probes` | At most 16 simple hierarchical DUT wire names in total. A separate JSON list, initially `[]`, can hold 32 appended named experiments with optional watches. |
| `synthesis`, `formal` | Set `synthesis:true` to measure generic gate counts. Formal or physical analysis also requests Yosys structural checks. `formal.depth` is 1 for combinational equivalence or 1–32 synchronous transitions. |
| `physical` | Optional mapping and analysis under the following constraints. |

A nonempty fixed or generated suite is required. The limit is 8,192 samples
and 150,000 sampled fields. The static index reads up to 512 files, 1 MiB
per file and 16 MiB total. Keep project-relative paths simple, starting
each component with an ASCII letter, digit or underscore. The default
review timeout is 60 seconds. Set `timeoutMs` on the task for larger runs.

The simulator samples two nanoseconds after a rising edge or a combinational
input change. Inputs stay stable through the sample. `preWatch` records
internal values just before the edge, `watch` after settling. A wire feeding
a register may already have changed at the later sample. The first
pre-edge value of each case can still reflect the previous case. It
remains in the trace and is excluded from watch localization. Unknown output bits
fail a comparison. Missing samples, unfinished proofs and missing physical
metrics cannot produce a passing review. The SAT miter starts with a reset
edge in clocked mode and allows free defined inputs thereafter. Each
post-edge observation uses the inputs that drove that edge. A symbolic
trace may also show intermediate frames with a new input. Only frames
marked `sampled` check that observation. No claim is made about hazards
between edges. A bounded proof does not cover arbitrary
future cycles. Multi-clock designs, latches, memories and asynchronous
reset are outside this proof profile.

The bench checks the elaborated width of each connected pin. With Icarus
alone, extra unconnected outputs are outside the observation set. Yosys
structural checks additionally require the complete port set and directions.
The counterexample view keeps undefined bits. A solver witness with an
unknown output can fail even if a sample test never touched that input.

## Inspect a repository build

Set `"filelist":"build.f"` for an ordered list relative to the project root.
For example the following list uses two compile definitions, a local
header directory and a nested list.

```text
+define+SYNCHRONOUS+WIDTH=4
+incdir+include
-F src/parts.f
src/top.sv
```

Use whitespace-separated tokens and `#` or `//` comments. `-F` resolves
entries relative to the nested file, `-f` relative to the root. Paths must
stay inside the project. `-I` and `-D` are supported. Use global defines
only. List files use `.f`, `.flist` or `.lst`. Up to 32 lists, eight levels
of nesting and 1 MiB of list text are supported. The reader collects
literal local `.vh` and `.svh` includes. List macro-selected headers
explicitly. For other flags or generated sources, prepare an equivalent
explicit source set. The reader never runs build scripts or shell expansions.
Changing the lists or discovered header set requires a fresh baseline.

## Reproduce a delayed FIFO error

Copy [the two-word FIFO](../examples/rtl-review-fifo) to a new project.
The `fifo` generator takes separate single-bit `push` and `pop` inputs, a
`data` input and `depth` from 1 to 64. It exercises replacement at capacity,
blocked writes, an empty simultaneous transfer and reset at capacity.
The specification defines the expected behavior for each scenario.

In a candidate, change the `back <= din;` inside `2'b11` to `back <= back;`.
The fresh MCP control observed the following sequence.

| Step | Stimulus | Observed difference |
| ---: | --- | --- |
| 0–2 | Reset and push words 1 and 2 | None |
| 3 | Pop and push 3 while full | The back register holds 2. The reference run stores 3. Both outputs still show 2. |
| 4 | Pop again | The edited output shows 2 instead of 3. |

The comparison reported `back` at `queue.sv` line 29. We tried the
proposed experiment that cleared only `pop` at step 3. The FIFO then
blocked the write while full. The edited design passed with `dout = 2`
after step 4. The unmodified stimulus still failed. This narrowed the
problem to the full replacement transaction. Restoring `back <= din;`
passed both experiments and preserved all four original cases. Named
events describe the expected condition. Check the recorded wires to see
what the DUT did.

## Physical estimates

Install compatible Yosys with ABC and OpenSTA (`sta`). Supply your own local
Liberty file. Copying a PDK into a published example is unnecessary.
Add this optional object to the contract, adapting values to the project.

```json
{
  "physical": {
    "liberty": "cells.lib", "corner": "typical", "periodNs": 2,
    "inputDelayNs": 0.2, "outputDelayNs": 0.2, "loadPf": 0.005,
    "limits": { "minSlackNs": 0, "maxArea": 100, "maxPowerW": 0.001 },
    "placement": {
      "techLef": "tech.lef", "cellLef": "cells.lef",
      "site": "FreePDK45_38x28_10R_NP_162NW_34O",
      "die": [0, 0, 24, 24], "core": [2, 2, 22, 22],
      "horizontal": "metal3", "vertical": "metal4", "rcLayer": "metal3",
      "density": 0.45, "maxUtilization": 0.65, "maxHpwlUm": 300
    }
  }
}
```

Omit `placement` for pre-layout analysis alone. With LEFs and OpenROAD
the adapter also places pins, runs global and detailed placement, checks
legality, exports DEF and estimates parasitics using the specified layer.
Die and core boxes use microns. Record the actual site-grid dimensions.
Check mapped library area units against physical square microns before
applying the same area threshold. Inspect `paths.setup` and `paths.hold`
for endpoints, delays and up to 20 path segments. Check `mostCommonCells`
and `powerComponentsW` before changing logic depth. Power assumes
default activity and an ideal clock. Placement uses half-perimeter wire
length. Routing, DRC, LVS and multi-corner signoff remain separate steps.

## Evidence and limits

The review compares the same contract, tools, runtime, limits and fixed
inputs. Probe lists can grow by appending. Only identical sequences completed
in both runs count as fixed, preserved, regressed or still failing. Added
cases and unobserved results stay separate. A passing simulation covers only
its examples. Review the source of the expected behavior independently.

A parent can set `"reviewGate":{"target":"review","task":"check"}` when
the target requires `check:rtl-review`. Application verifies stored blobs
and current inputs, refuses cached or incomplete evidence, and accepts
only reviewed RTL or appended probe edits. The guard also recomputes the
target graph, runtime and tool file fingerprints without launching jobs.
Other required target checks
must also pass. This controls candidate promotion. Direct file edits and
operating-system access remain under the project owner's control.

Run `npm run test:rtl-review` with Icarus and Yosys, or set
`CHIPSIM_REVIEW_MCP=1` after installing the optional MCP SDK for a fresh
stdio session per scenario. For the physical controls set `CHIPSIM_REVIEW_LIB`
to an external Nangate45 typical Liberty file and `CHIPSIM_REVIEW_LEF` to
the matching directory containing `NangateOpenCellLibrary.tech.lef` and
`NangateOpenCellLibrary.macro.mod.lef`. The controls deliberately tighten
limits to check rejection. `test/rtl-review.test.js` needs no HDL tools.

## Local engineering controls

On 2 January 2027 a scripted MCP client ran three small circuits with
12 deliberately introduced defects. All versions compiled. Each healthy
design passed. The table counts a defect at the first stage that caught
it. Formal checking also found the defects exposed by simulation.

| First detection | Additional defects | Cumulative | Examples |
| --- | ---: | ---: | --- |
| Fixed sequences | 3 | 3/12 | Dropped load, wrong reset polarity, subtraction |
| Generated sequences | 7 | 10/12 | Stalled write, priority, flush, lost data bit and carry |
| SAT check | 2 | 12/12 | Two incorrect outputs at rare adder input pairs |

In a separate accumulator control an edit changed addition to subtraction.
The paired run preserved 22 cases and regressed 8. In the first failure,
the register captured `0xe` instead of `0x0`. The combinational wire
already showed `0xd` after the edge. The register's input cone crossed one
clock boundary to the subtraction at `step.sv` line 2. A directed replay
of the SAT witness reproduced the mismatch. Other controls rejected a
padded port, a hidden undefined output, an incomplete run, a weakened
contract, stale tooling, removed probes and tampered evidence.

| Accumulator estimate | Before placement | After detailed placement |
| --- | ---: | ---: |
| Setup slack (ns) | 1.542100 | 1.538326 |
| Hold slack (ns) | 0.123189 | 0.124469 |
| Estimated power (µW) | 23.08014 | 23.41610 |
| Estimated wire length (µm) | — | 239.1 |

The typical Nangate45 example used a 2 ns clock, 0.2 ns I/O delays and a
0.005 pF load. Mapped cell area was 49.742 library units. OpenROAD
reported 13.83% utilization and zero placement violations. A zero area
budget and a 1 µm wire-length budget each rejected the candidate in
separate controls. Both branches used Node 22.23.1, Icarus 14 development
build `0b46abf2e`, Yosys `0.70+286`, OpenSTA `3.1.0` and OpenROAD
`26Q2-1164-g08f67ee5ec`. The external Liberty file had SHA-256
`8d540a4d4cf6d09d27c87ad067857a9c0c2eeb023ab7a56e058cd3113db4e9b1`.

These controls measure defect detection on authored examples. They cannot
estimate a model's repair rate or establish any improvement on the
[six benchmark suites](RTL_COMPARISON.md).
