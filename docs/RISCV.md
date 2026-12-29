# RISC-V projects

Use this optional workflow to connect a peripheral to a real processor in RTL,
compile freestanding firmware and check the result. The generator creates a new
[managed design](DESIGN.md). Existing projects keep their own manifests.
Only run trusted projects and toolchains. Command tasks execute code locally.

The generator is part of `chipsim-main`. For an RL compatibility check,
generate the project here, then run and verify it from `chipsim-rl-env`
using the [operator procedure](https://github.com/muchmirul/chipsim/blob/rl-env/docs/RL_ENVIRONMENT.md#external-processor-projects).
That procedure checks the processor contract and awards no reward.

## Check the integration contract

Specify the peripheral register map and IRQ first. Generate a new project
using the CLI, then bind MCP to it. Call `chipsim_project_preflight` with
`{"integration":"riscv"}` and the workspace handle when applicable. Inspect
`integration.status`, `conflicts`, `unknown` and the source hashes.
This read-only report checks the generated top, source order, memory map,
bus and IRQ connections, port assumptions, linker and image bindings.
Review custom RTL separately. A configured report still needs execution.

For the timer case, write 17 to byte offset 12 from `main.c`. The startup
handler acknowledges offset 16. Run `irq`, inspect the first assertion and
handler entry, then check the completion signature. A disconnected line
can leave the timer asserted while retirement remains in the wait loop.
The polling program has a separate `compare` target for Spike. Use
`node scripts/test-handoff.mjs` from a checkout with the MCP and processor
tools installed to exercise both paths across reconnects.

## Start with PicoRV32

In a checkout replace `chipsim` with `node scripts/chipsim.mjs`. Run from a
shell with Node 22.13 or newer and the selected native tools on PATH.

```sh
chipsim riscv capabilities
chipsim riscv doctor
chipsim riscv init my-soc --cpu picorv32 --bus apb --wait 2
chipsim design plan --project my-soc --target irq
chipsim design run --project my-soc --target irq --wait
chipsim checks --project my-soc --target irq
```

Copy the last run's `job.run` SHA-256 into `RUN`. To examine the PicoRV32 handler,
use `chipsim riscv debug my-soc --run "$RUN" --pc 0x10040 --limit 8 --source`.
The debugger verifies historical evidence and displays the first matching
retirement at or after `--offset` (default zero), followed by up to `--limit`
rows (1–128, default 16). It shows PC, instruction word, mnemonic, destination,
writeback, time, cycle, bus transactions and interrupt edges in that cycle
window. `registersAfterFirst` reconstructs integer writes through the first
displayed instruction. Unobserved registers are null except x0. Use `--source`
for ELF line mapping. Build paths can refer to earlier job workspaces. This
is recorded playback. Check freshness with `chipsim checks` after edits.

| Target       | Tools exercised                                                                   | Evidence required                                                               |
| ------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `firmware`   | riscv64-unknown-elf-gcc and objcopy                                               | Linked ELF and byte-addressed Verilog hex                                       |
| `simulation` | Firmware tools, Icarus Verilog and vvp, Node                                      | RTL signature, waveform, completed retirement and bus trace                     |
| `irq`        | Same tools, separate interrupt build                                              | Timer assertion, service, acknowledgement, return, deassertion and signature    |
| `software`   | Firmware tools and [Renode](https://renode.io/)                                   | ELF executed against mapped RAM with all three output words checked             |
| `compare`    | Simulation tools and [Spike](https://github.com/riscv-software-src/riscv-isa-sim) | Matching portable RV32I commits and data transfers through the completion store |

Run the other targets with the same `design run --project my-soc --target TARGET --wait`
syntax. Require `job.ready` and current passing required checks. A successful
build alone says nothing about execution. Use `design doctor --project my-soc
--target TARGET` to inspect project prerequisites. `riscv doctor` reports
executable availability, versions and hashes. It never installs or selects a
fallback. Debug line lookup requires `riscv64-unknown-elf-addr2line`.

## Select the processor and memory map

The default [PicoRV32](https://github.com/YosysHQ/picorv32) source comes from
the shipped SoC example with its original license. The generator checks its
digest before adding the RVFI build define. To use [Ibex v2.1.0](https://github.com/lowRISC/ibex/tree/v2.1.0),
provide a clean local Git checkout and [sv2v](https://github.com/zachjs/sv2v).

```sh
git clone --branch v2.1.0 --depth 1 https://github.com/lowRISC/ibex.git ibex-src
chipsim riscv init ibex-soc --cpu ibex --ibex ibex-src --bus axi-lite --irq 7 \
  --ram 32768 --base 0x20000000 --gpio 0x55 --wait 3
chipsim design run --project ibex-soc --target compare --wait
```

Ibex generation checks revision `38c070939183cc10940b66c8e9e04eeca6b65470`,
converts the selected core and flip-flop register file with RVFI enabled,
and includes the upstream license, notice and credits. Keep them with the
generated Verilog. `platform.json` records settings, the generated processor
digest, capability declaration hash and conversion details. Generation uses an unused directory. Generate
a fresh one for different settings. Editing the JSON alone does not rewire RTL.

- RAM starts at `0x10000`, initially zero. `--ram` is 4096–65536 bytes,
  default 16384, in 4 KiB steps. Reset starts at `0x10080`. The stack grows
  down from the top of RAM. The linker reserves at least 256 bytes.
- A 4 KiB I/O window starts at `--base`, default `0x10000000`, aligned to
  4 KiB in `0x10000000..0xfffff000`. Use decimal or hex numeric options.
- `--bus mmio` uses a direct handshake. `apb` models setup and access.
  `axi-lite` accepts write address and data independently and returns read
  and write responses. All three models have one master, one peripheral,
  32-bit words and one outstanding transfer. `--wait` adds 0–31 cycles
  (default 1). These simulation bridges omit error responses, arbitration,
  and protocol compliance assertions.
- `--irq` defaults to 4. PicoRV32 uses external line 3–31, its custom
  mask/return instructions and fixed vector at `0x10040`. Ibex uses fast
  interrupt index 0–14, machine interrupt bit 16+index, a vectored jump at
  `0x10040 + 4*index`, Zicsr and mret. The interrupt target uses a separate
  ELF. `--cycles` bounds RTL cycles and separately caps Spike instructions
  (128–50000, default 4096). Small limits can intentionally time out.

## Attach a peripheral and program it

Pass `--peripheral my-device.sv --firmware app.c` at initialization or edit
`peripheral.sv`, `main.c` and `start.S` in the new project. Additional sources
need explicit entries in the appropriate manifest. Keep the generated
`peripheral` port contract. `access` pulses once per transfer. Reads are
combinational and `strobe` selects the little-endian write lanes. The supplied
device uses these offsets relative to `IO_BASE` in `platform.h`.

| Byte offset | Behavior                                                                                                    |
| ----------- | ----------------------------------------------------------------------------------------------------------- |
| 0           | GPIO word with byte enables. Firmware writes `--gpio` (default `0x1234`) and reads it back.                 |
| 4           | Result word. `--expected` defaults to GPIO plus one modulo 2³².                                             |
| 8           | A full-word store of 1 completes the test and requires prior GPIO and result writes and checks both values. |
| 12          | Word countdown. Writing 17 arms the example timer.                                                          |
| 16          | Pending interrupt in bit zero. Write one to clear.                                                          |

Keep the completion convention for custom designs or adapt both testbenches
and the reference checks. The bundled C program includes a RAM store/load.
It uses the ILP32 ABI, no standard library, OS, heap or runtime initialization
beyond the generated startup and zeroed memory.

## Agent access and limits

After CLI initialization run `chipsim mcp --project my-soc` with the
[optional MCP dependencies](WORKBENCH_MCP.md). Confirm the root with
`chipsim_project` and read `chipsim://guide/riscv` using `chipsim_resource_read`.
Use `chipsim_file_read` and hash-checked `chipsim_file_write` for project edits.

1. Call `chipsim_job_start` with `{"target":"compare","requestId":"compare-1"}`.
   Use a new request ID for a new execution. Poll `chipsim_job_status` with
   `{"job":"ID","waitMs":1000}`.
2. Call `chipsim_checks` with the target and run ID. Inspect `chipsim_artifacts`
   for that run. Page through `chipsim_artifact_read` by artifact ID, decoding
   the base64 chunks of `retired.json` or `comparison.json`. For the IRQ target
   use `chipsim_trace` on the waveform artifact and object `soc_tb.irq`.
3. Treat the first mismatch, unknown data, a timeout, a missing artifact or
   stale evidence as unresolved. Use the waveform to distinguish bus timing
   from architectural retirement. Native execution is separate from ML grading.

Spike checks one hart's PC, word, integer destination and value, aligned
data addresses, store masks and active bytes, and loaded bytes when written
to a register. It stops at the first full-word completion store. The trace
retains additional cycles for retirement. Spike and Renode use plain memory
in the I/O window. They do not model peripheral side effects, interrupt
service or cycle timing. The comparison assumes aligned RV32I accesses.
This scope excludes arbitrary ISA extensions, RV64, Linux, live JTAG/GDB,
coherent multi-core systems, ISA certification and physical signoff.

## Regression checks

Tested with GCC 13.2, binutils 2.42, Icarus 13.0, sv2v 0.0.13, Renode
1.17.1 and Spike 1.1.1-dev revision `78cc59e5ef665e37cb397f14d32713a85f56bde3`
with commit logging, `--disable-dtb` and `--instructions`. Run from a checkout
after installing MCP dependencies and putting tools on PATH.

```sh
CHIPSIM_IBEX="$PWD/ibex-src" CHIPSIM_TEST_RISCV=1 \
  node --test test/riscv.test.js test/workbench-mcp.test.js
```

The matrix exercises both CPUs on all buses, including boundary IRQs, zero
and maximum wait states, interrupt disconnection, incorrect output, omitted writes, reference
mismatches despite matching final words and evidence corruption. Without the environment switch, generator
and differential unit tests run without native tools.
