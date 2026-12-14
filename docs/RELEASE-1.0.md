# ChipSim 1.0.0

ChipSim 1.0 is a text-based digital design workbench for the terminal,
command line and MCP. One MCP server can route requests to several registered
projects. Tool profiles support command-line and batch programs, dedicated
EDA adapters and local stdio MCP servers.

## Install and migrate

Download the installation tarball and `SHA256SUMS` from the GitHub release.
Verify the checksum, then install the file with
`npm install --global ./chipsim-1.0.0.tgz`. The standalone CLI requires Node.js
22.13 or newer. Install the optional MCP SDK from the package directory with
`npm ci --prefix extensions/mcp`.

Existing clients can continue to use `chipsim mcp --project DIR`. To use one
connection for several projects, launch with `--workspace FILE` and pass an
explicit project handle. Run `chipsim agent help` and compare the tool
inventory with the reconnected server before resuming existing jobs.

Quick targets are available through existing commands. For project
acceptance, configure an `acceptanceTarget` with declared requirements and
evidence rules. Review its captured target plan and pass its ID as
`expectedPlan` when starting the job. Review the release target the same way
before packaging a Tiny Tapeout IHP archive. Historical evidence remains
readable. Freshness depends on the current runtime, inputs and tool
identities. Optional industry templates are described in the workbench
guide.

## Qualification

See `QUALIFICATION.json` for the exact runtime identity and the scope of
native verification in the distributed build. The verified delivery
boundary is a local digital submission archive. Submission approval,
fabrication, analog behavior and silicon measurements each need their own
evidence. See `CATALOG.json`, `STANDARDS.json` and the two SPDX files for
tool discovery, industry templates and package dependency inventories.
