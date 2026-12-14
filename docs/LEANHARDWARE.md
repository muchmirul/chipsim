# Lean verification for a Tiny Tapeout release

ChipSim can require a proof of the public pin behavior before synthesizing a design. The optional `leanhardware` adapter runs HKUST LeanHardware's LeanSpec diagnosis and symbolic RTL importer on the project snapshot. The native Tiny Tapeout IHP release then runs RTL and gate simulations, synthesis, physical design, timing, layout checks and archive prechecks. Start with the [counter/XOR](../examples/leanhardware/counter) or the [four-byte FIFO](../examples/leanhardware/fifo). Each includes the original RTL, an independent testbench and bootstrap metadata under `hardware/`. Use `chipsim agent help` → `examples.leanHardware` to locate both pilots in the active installation.

Wenji Fang and coauthors describe the two-stage method in the [LeanHardware paper](https://arxiv.org/abs/2612.05355).

## Set up the proof tools

For agent-guided proof work, confirm `leanhardware` in `chipsim_project` →
`capabilities.adapters`, then use `chipsim_workflow_plan({goal:"formal",target:"proof"})`
with the configured proof target. Use the `tapeout` goal when the proof gates a
local release. Check the selected run's `lean-refinement` result, theorem links,
scope and assumptions. [Lifecycle planner](CHIP_LIFECYCLE.md)

The Linux x86-64 pilots use Python 3.12.3 with PyYAML 6.0.1, Git, Lean/Lake 4.29.0 with `leanchecker` from the same distribution, and Yosys build `4970ad5a1` from OSS CAD Suite 2025-10-15. Install the usual [manufacturing environment](MANUFACTURING.md) for physical delivery. The proof target can run without a PDK.

| External dependency | Release or commit | SHA-256 of the Linux x86-64 archive |
| --- | --- | --- |
| Lean | [v4.29.0](https://github.com/leanprover/lean4/releases/tag/v4.29.0) · `lean-4.29.0-linux.tar.zst` | `089f7e513ed3e9436d191f4986330c0b53809c86b5997f5eb7f25550c374fa48` |
| OSS CAD Suite | [2025-10-15](https://github.com/YosysHQ/oss-cad-suite-build/releases/tag/2025-10-15) · `oss-cad-suite-linux-x64-20251015.tgz` | `73f83cc60fc2635e231d323933c3f19db5cb16b304644a3460bf540dc5d3d17c` |
| LeanHardware | [e739e2a03e9419e4d57427552532abb40f151d06](https://github.com/hkust-zhiyao/LeanHardware/tree/e739e2a03e9419e4d57427552532abb40f151d06) | ChipSim reads source from the exact Git object on every replay. |

For example, with the two verified archives extracted into the same cache directory, configure the shell that starts ChipSim or its MCP server.

```sh
cache="$HOME/.cache/chipsim/leanhardware"
mkdir -p "$cache"
git clone https://github.com/hkust-zhiyao/LeanHardware "$cache/upstream"
export CHIPSIM_LEANHARDWARE_ROOT="$cache/upstream"
export PATH="$cache/lean-4.29.0-linux/bin:$cache/oss-cad-suite/bin:$PATH"
chipsim leanhardware doctor
```

The doctor reports the checked upstream revision, checkout path, tool versions, and executable hashes. On a configured project, `chipsim design doctor --project PROJECT --target proof` includes the same result in the proof task's capabilities. The normal replay checks these dependencies again, reads the local Git object, and builds a new workspace without downloading a model or calling an agent.

## Prepare and review a design

1. Write `requirements.json` with a top name, identified requirements, explicit assumptions and open questions. Include clock and reset polarity, sample timing, enable behavior, and how simultaneous or boundary operations behave at the pins. Preserve the original requirement IDs when revising a design.
2. Start an authoring case with `chipsim leanhardware author --case mychip --work NEW_DIR --requirements requirements.json --stage new`. The source brief includes the requirement IDs, assumptions, and every open question. Request `--stage prompt1` and `--stage prompt2` for the upstream extraction and formalization briefs. The working files belong under `NEW_DIR/upstream/data/part1/local/mychip/base/authored/round1/`. A designer or their coding agent supplies `extraction.json`, `Partial.lean`, `probe.json` and `decisions.json`.
3. Run the case with `--stage review` to validate the draft and return LeanSpec's distinguishing input traces and possible pin observations as JSON. Show the observations to the designer and record their choice against the affected requirement ID. Update the requirement prose, remove answered questions, and start a new case with the resulting requirements. Keep the prior case and the designer's decision with the project. With the resolved draft in place, `--stage run` records convergence. Archive the final reviewed inputs in the project's `stage1/` directory. The release path replays that final reading.
4. Write an executable `Contract.lean`, a port mapping in `Relation.lean`, and `Handoff.lean`. The handoff proves that the original LeanSpec relation admits exactly the executable model's output for every finite input trace. Include a concrete, independently expected trace in `Handoff.witness`. For the FIFO this includes simultaneous push and pop on an empty queue.
5. Record designer approval in `review.json` with `status`, `reviewer`, `contractSha256` and `requirementsSha256`. Hash the exact file bytes. A change to either file requires renewed approval. The reviewed pilot files illustrate the format. Both approvals cover behavior at the pins.
6. Implement the RTL and `Proof.lean`. Its fixed obligation relates the executable contract to the newly imported RTL. The FIFO proof uses a ring-buffer invariant to connect the physical pointers, occupancy and memory to an ordered list of bytes. The proof covers full replacement, empty operations, wraparound, disable and later resets.

## Run the proof and deliver the layout

For a direct cold replay from the repository root, use a new output directory.

```sh
pilot=examples/leanhardware/counter
python3 scripts/leanhardware.py replay --top tt_um_chipsim_delivery_counter \
  --source "$pilot/hardware/project.v" --contract "$pilot" --output /tmp/counter-proof
```

For a manufacturing project, bootstrap with the pilot's `hardware/metadata.json`, install its RTL as `src/project.v`, its testbench as `test/tb.sv`, and its acceptance cases as `acceptance.json`. Copy the reviewed proof files and `stage1/` into `formal/lean/`. Preview both manifest changes with the following command.

```sh
chipsim leanhardware profile PROJECT formal/lean > manifests.json
```

Apply the two named JSON values to `chipsim.design.json` and `acceptance.json` using the ordinary project file writes with their current hashes. The resulting `proof` target can run independently. The release manifest requires a checked theorem for each approved requirement. Map requirement IDs to named cases in `acceptance.json` under `requirements`, as shown in both pilots. The profile then also requires each mapped case to pass in both RTL and gate-level simulation.

```sh
chipsim design run --project PROJECT --target proof
chipsim design run --project PROJECT --target release
```

Each new job runs the Lean proof from source. The job ID and run-scoped checks show when replay finishes. With MCP, start `job_start` on `release`, inspect `release_status` for that run, then call `release_package` and retrieve `submission.zip` and `evidence.zip` through `artifacts` and `artifact_read`. The evidence contains all compiled Lean sources, including the generated Stage 1 relation and audit module, the imported RTL module, compiler logs, theorem dependencies, tool identities, SHA-256 hashes and physical reports. A later edit to proof inputs, source or runtime makes the old release stale. Submission to a shuttle is a separate action.

## Interpreting the proof

The profile checks one unconditional RTL source, default elaboration and the Tiny Tapeout pin interface. All state must sample the rising edge of `clk` with synchronous reset. Outputs are observed immediately after each sampled edge with inputs held. The first observation follows an active-low reset. Subsequent inputs, trace length, starting register values and the importer's symbolic choices are universally quantified. The digital model excludes analog timing, metastability and pad electrical behavior. The physical flow supplies its own timing, DRC and LVS evidence.

A cold replay builds LeanSpec and LeanRTL from the pinned source, runs the diagnosis, imports the captured RTL, compiles both fixed targets and runs `leanchecker`. The report lists standard axioms and any native LRAT evaluations used by Lean's bit-vector solver. The FIFO uses native LRAT and therefore also trusts the Lean native compiler and runtime. The upstream Verilog frontend and symbolic importer are part of the translation trust base for both pilots. The finite diagnostic frame supplies witness and property checks. The unbounded handoff and RTL refinement are separate theorem obligations. `unproved`, `review-required`, `unsupported` and `tool-error` block release and preserve their diagnostics.

Run the native MCP regression for either pilot from a development checkout with the MCP SDK and manufacturing tools installed.

```sh
CHIPSIM_TEST_MANUFACTURING=1 CHIPSIM_TEST_LEANHARDWARE=1 \
  CHIPSIM_MANUFACTURING_FIXTURE=fifo node --test test/manufacturing-mcp.test.js
```

Repeat with `CHIPSIM_MANUFACTURING_FIXTURE=counter`. Each regression changes an RTL update and requires both a simulation failure and a proof failure, restores the approved candidate, then exercises packaging and ZIP retrieval.

The development checkout also contains two Stage 1 regressions. Run `python3 test/fixtures/leanhardware-mux/run.py` to produce a converged MUX relation from pinned LeanSpec, import a fresh 2:1 MUX and check HKUST's stateless handoff and refinement targets. The test also rejects a constant-output candidate and a vacuous handoff. Run `python3 test/fixtures/leanhardware-review/run.py` to see the two competing pin observations for simultaneous requests on an empty FIFO and verify the recorded approval for the pop-first reading. The upstream agent-driven MUX experiment additionally requires a configured authoring backend and working Bubblewrap user namespaces.
