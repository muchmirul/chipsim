# ChipSim MCP chipmaking audit

This audit reruns ChipSim reference designs from commit `29008afa28aad7e55e1e40fe59b7a26185730815` using isolated project roots and fresh MCP stdio servers. It covers digital verification, native manufacturing, and the experience of running those workflows through MCP.

- [Native chip releases](reports/chipsim-mcp-native-releases.md) tracks counter/XOR, four-byte FIFO, power-controller, and UART runs from setup through local handoff.
- [Digital workflows and MCP issues](reports/chipsim-mcp-digital-workflows.md) tracks the programmable fixture, ready/valid FIFO, connected circuit, benchmark, and other workbench adapters.

## Main findings

- Exercised all 40 tools and 22 managed adapters advertised by the tested checkout. Read-only probes also exercised `workflow_plan` and `project_preflight` on the separately configured 42-tool bridge. Pi 1.8.0 discovered all 40 tools on an isolated connection.
- Counter/XOR, four-byte FIFO, power controller, and UART all passed their native IHP release checks and produced verified local submission ZIPs. The two Lean pilots also proved refinement of the restored RTL. All four deliberate defects were rejected by independent tests.
- The separate SKY130 HD run produced physical artifacts and passed timing and DRC. LVS failed, so the target stayed at `ready: false`.
- The evidence importer hid a malformed ZIP's diagnostic behind a JSON-RPC internal error. MCP retrieved the verified circuit-session file, while snapshotting required the terminal project view. The detailed report also covers SDK environment, artifact selection and prepared-project documentation issues.

Raw evidence is retained locally under `/home/dev/chipsim-audits/mcp-20261209.4vSJAB`. The reports cite job IDs, run IDs, and artifact hashes. `native-summary.json` indexes all four IHP release and archive pairs.
