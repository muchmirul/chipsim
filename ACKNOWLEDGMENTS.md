# Acknowledgments

ChipSim is built by Muchmirul Yusa Setiaji and contributors. It benefits from the
work of the following projects and communities. These credits describe actual
use, integration or research; they do not imply endorsement.

| Project / people                                                                                                                                                                                                                                                     | Contribution to ChipSim                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| [lowRISC](https://github.com/lowRISC), OpenTitan and DVSim contributors | Optional external RTL fixture and testplan parser. |
| [Pi](https://github.com/earendil-works/pi), Mario Zechner and contributors; [prime-agent](https://github.com/PrimeIntellect-ai/prime-agent), Prime Intellect and contributors                                                                                        | Native extension hosts for ChipSim tools and terminal handoff.                                                |
| [TypeBox](https://github.com/sinclairzx81/typebox), Haydn Paterson and contributors                                                                                                                                                                                  | Host-supplied tool parameter schemas.                                                                         |
| [dwfv](https://github.com/psurply/dwfv), Pierre Surply                                                                                                                                                                                                               | Terminal waveform navigation reference and optional external VCD viewer. ChipSim implements its own renderer. |
| [Icarus Verilog](https://github.com/steveicarus/iverilog), Stephen Williams and contributors; [GHDL](https://github.com/ghdl/ghdl), Tristan Gingold and contributors                                                                                                 | External HDL simulation and the upstream foundations for the optional GPL observer patches.                   |
| [cocotb](https://github.com/cocotb/cocotb), its contributors, Potential Ventures and SolarFlare                                                                                                                                                                      | External Python HDL testing; two unchanged CC0 adder examples are included as interoperability fixtures.      |
| [PicoRV32](https://github.com/YosysHQ/picorv32), Claire Xenia Wolf / YosysHQ                                                                                                                                                                                         | The unchanged ISC processor source in the firmware/RTL example.                                               |
| [FuseSoC](https://github.com/olofk/fusesoc) and [Edalize](https://github.com/olofk/edalize), Olof Kindgren and contributors                                                                                                                                          | External core resolution and build preparation.                                                               |
| [PeakRDL](https://github.com/SystemRDL/PeakRDL), its exporters and [SystemRDL Compiler](https://github.com/SystemRDL/systemrdl-compiler), Alex Mykyta and contributors                                                                                               | External register RTL/header/IP-XACT generation and register metadata extraction.                             |
| [Verilator](https://github.com/verilator/verilator), Wilson Snyder and contributors                                                                                                                                                                                  | External compiled HDL simulation.                                                                             |
| [Yosys](https://github.com/YosysHQ/yosys), [SymbiYosys](https://github.com/YosysHQ/sby), [EQY](https://github.com/YosysHQ/eqy), Claire Xenia Wolf and contributors; [Z3](https://github.com/Z3Prover/z3), Microsoft and contributors                                 | External synthesis, formal verification, equivalence checking and SMT solving.                                |
| [OpenSTA](https://github.com/The-OpenROAD-Project/OpenSTA), Parallax Software | External static timing and power analysis. |
| [OpenROAD](https://github.com/The-OpenROAD-Project/OpenROAD), [OpenROAD-flow-scripts](https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts) and [OpenROAD-MCP](https://github.com/The-OpenROAD-Project/OpenROAD-MCP), The OpenROAD Authors and contributors | External physical design, native artifacts and finite database inspection sessions.                           |
| [KLayout](https://www.klayout.de/), Matthias Koefferlein and contributors                                                                                                                                                                                            | External layout/report reading and DRC/LVS database inspection.                                               |
| [SkyWater SKY130 PDK](https://github.com/google/skywater-pdk), SkyWater Technology Foundry, Google and contributors                                                                                                                                                  | Separately installed process/cell data used by the physical integration fixture.                              |
| [Renode](https://github.com/renode/renode), Antmicro and contributors                                                                                                                                                                                                | External software-platform execution; project-supplied bridges can add RTL co-simulation.                     |
| [rp2040js](https://github.com/wokwi/rp2040js), Uri Shaked and contributors; [rp2040-pio-emulator](https://github.com/NathanY3G/rp2040-pio-emulator), NathanY3G and contributors; [rp2040pio](https://github.com/soundpaint/rp2040pio), soundpaint and contributors   | Native PIO simulator research and debugger references. These are not bundled backends.                        |
| [Poppler](https://poppler.freedesktop.org/) and contributors                                                                                                                                                                                                         | External PDF metadata, text and positioned-word extraction.                                                   |
| [Node.js](https://nodejs.org/), [Python](https://www.python.org/) and their contributors                                                                                                                                                                             | Separately installed runtime and helper/test infrastructure.                                                  |
| [GNU](https://www.gnu.org/) compiler and build-tool contributors; [curl](https://curl.se/), Daniel Stenberg and contributors; [Flex](https://github.com/westes/flex) and contributors                                                                                | External firmware compilation and explicit observer build prerequisites.                                      |
| [Prettier](https://github.com/prettier/prettier), James Long and contributors                                                                                                                                                                                        | Development formatting.                                                                                       |
| [Pillow](https://github.com/python-pillow/Pillow), Secret Labs, Fredrik Lundh, Alex Clark and contributors; [DejaVu fonts](https://dejavu-fonts.github.io/), Bitstream, Tavmjong Bah and contributors                                                                | Documentation screenshot rendering. Font and library binaries are not bundled.                                |

[OpenEvolve](https://github.com/algorithmicsuperintelligence/openevolve), by
Asankhaya Sharma and contributors, provides the optional external evolutionary
optimizer for the [counter evaluation example](examples/evolutionary-example/README.md).
It is separately installed under Apache-2.0; no upstream code is copied here.

We thank Wenji Fang, Ziyi Yang, Peichen Xie, Xian Zhang, Ruize Tang, Tianyu Chen,
Fan Yang, Jing Wang, Yao Lu, Mengming Li, Wenkai Li, Zhiyuan Yan, Hongce Zhang,
and Zhiyao Xie for making LeanHardware available. ChipSim's optional proof
workflow uses LeanSpec to diagnose specifications and the LeanRTL importer to
translate Verilog into the model checked against the reviewed pin contract.
[LeanHardware paper](https://arxiv.org/abs/2612.05355) ·
[Pinned source](https://github.com/hkust-zhiyao/LeanHardware/tree/e739e2a03e9419e4d57427552532abb40f151d06)

Raspberry Pi, Arm, Synopsys, Texas Instruments, Nexperia, Renesas Electronics,
Cypress / Infineon, Freescale / NXP, Espressif and XMOS provide the hardware
documentation used for source verification and bounded behavioral models.
Their copyright and trademark notices remain theirs. XMOS XTC / xsim and the
Pico SDK / ESP-IDF guides are programming references, not bundled toolchains.
See the [reference audit](docs/licensing/reference-documents.json) for every
document and its publisher.

The [licensing guide](docs/LICENSING.md) records license scopes, primary sources,
distribution obligations and unresolved publication issues. Credits here do not
grant permission to redistribute a project, manual, font, PDK or generated IP.
