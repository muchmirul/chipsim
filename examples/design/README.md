# Artifact graph integration fixtures

For fixed hardware with two explicit control images, use the separate
[programmable fixture](../workbench/programmable/README.md), discoverable through
`design guide programmable` and `agent help` → `examples.programmable`.
The pinned Tiny Tapeout/LibreLane path uses `design guide tinytapeout` and
[its physical guide](../../docs/TINYTAPEOUT.md), rather than the ORFS fixtures below.

[`ready-valid-fifo`](ready-valid-fifo/README.md) is the complete memory-bearing
RTL example: scoped observer debug, a three-configuration independent scoreboard,
Yosys synthesis, generated-netlist simulation and EQY induction. Its acceptance
target requires all eleven checks. A reversible occupancy mutation demonstrates
failure diagnosis, stale checks and exact-byte recovery. Its README explains
fixed netlist parameters, memory/partition proof setup and launcher dependency locks.

`minimal` is a five-file counter project with a self-checking Verilog testbench.
Default simulation needs the [Icarus observer tools](../../docs/HDL_DEBUG.md)
and produces linked source/RTL/signal recordings. For stock Icarus
(`iverilog`/`vvp`) waveform-only execution, set the HDL task's `options.debug`
to `false`. Copy it to a new directory and adapt the RTL/tests. `chipsim design guide rtl` discovers its installed path;
the [input guide](../../docs/DESIGN_INPUTS.md) explains each file and optional
next stages. No preexisting waveform, firmware or PDK is required.

`peripheral` is a two-word scratch register design with independent reset,
write, hold and readback tests. Default simulation uses the same Icarus
observer tools (or explicit `options.debug: false` for stock waveform-only):

```sh
chipsim design run --project examples/design/peripheral --target simulation --wait
chipsim --design examples/design/peripheral
```

The `debugging` target explicitly requires a debug artifact; the normal
`simulation` target also captures one by default. `generation`
needs PeakRDL and FuseSoC. `verification` adds Verilator/cocotb, Yosys, SBY with
Z3, and EQY. The RDL generator is exercised separately from the hand-authored
peripheral; no equivalence between those implementations is claimed.

`asic` uses SKY130 HD through a locally installed ORFS. Set `physical.options.flow`
to that installation's `flow` directory and record its platform/flow dependency
digests in `chipsim.lock.json`. It requests `finish`, `drc` and `lvs`, then checks
the configured final metrics, KLayout DRC report and LVS database. Missing decks,
unsupported reports or incomplete comparisons block readiness. Timing covers the
reported constrained paths at the typical corner; other corners and constraint
coverage remain outside this fixture. A produced GDS does not satisfy the policy
by itself. See [physical checks](../../docs/DESIGN.md#physical-report-checks).

`physical-inspection` additionally requires OpenROAD-MCP 1.1.0 on PATH. It binds
the physical task's ODB into a finite session, reads the database, queries design
area and saves an inspected ODB. Its policy checks the MCP session and outputs;
use `asic` to evaluate the timing/DRC/LVS policy. Lock the server installation
and dependencies for `inspect-physical` as well as the ORFS/PDK installation.

The `soc` example compiles a freestanding RV32I program with
`riscv64-unknown-elf-gcc` and its matching `objcopy`. The `simulation` target
loads a byte-oriented HEX image into the Icarus PicoRV32 testbench. Firmware
writes 1 to `0x10000008` to signal completion. The testbench expects
`0x1234` and `0x1235` at `0x10000000` and `0x10000004`. An early trap,
timeout or incorrect result fails the simulation.

The `software` target runs the ELF on a separate Renode platform.
`renode:execution` covers process completion. The required `renode:complete`,
`renode:word0` and `renode:word1` checks evaluate the three values recorded
in `out/mmio.json`. This exercises software behavior on mapped memory.
RTL co-simulation requires a project-specific compiled bridge.

The stock example has interrupts disabled. See the separate
[RISC-V integration check](../../docs/DESIGN.md#risc-v-integration-check)
for a timer interrupt and a disconnected-wire control.

PicoRV32 is copied unchanged from YosysHQ/picorv32 commit
`ef203c2b0a3fb793280f5114941416c425c5b461`, file `picorv32.v`, SHA-256
`0836050971b3c6cdd28ac3b1e5719a67fb645161912bef1e472e63995ceb0622`.
Source: https://github.com/YosysHQ/picorv32/blob/ef203c2b0a3fb793280f5114941416c425c5b461/picorv32.v
The ISC permission and copyright notice remain at the top of the file.
The surrounding ChipSim fixture is illustrative and has no silicon fidelity claim.
