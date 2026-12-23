# FIFO replay controls

Both scripted attempts used ChipSim `4d10ffc1fdfc25fbf6e7121fa14e7402290e6234`
on 23 December 2026. These are public development fixtures. Their grader seeds,
sources and results are intentionally visible. Never reuse these cases for
held-out tasks or on-policy learning.

| Attempt | Public result | Independent grade | Replayed with installed local workbench |
| --- | --- | --- | --- |
| `correct` via MCP stdio | Pass | Native queue accepted the repair | Success, 6 calls, reward 1 |
| `public-only` via Verifiers and MCP | Pass | Isolated Docker grader caught incorrect output at width 3, depth 2, cycle 9 | Same witness, 6 calls, reward 0 |

The initial design failed at cycle 11. Both controls used a 12-call limit and
300 seconds. Replay ran from an offline npm installation on the same host,
with fresh projects and new job IDs. The native grader also reproduced the
successful Verifiers control. Removing Icarus from the grading image produced
an unscored infrastructure error. An untouched solver earned zero.

## Reproduce from the repository root

```sh
fixtures=test/fixtures/rl-fifo-v1
correct=725b90ca2e15bbb77300453f75a090f4e623448d7f02c2d57d9c9637783b8428
public_only=a9d7ddf7bb205341b10c2302edd41b75fdd00b8fdccfb419975679a114f35ccb
node scripts/chipsim.mjs rl replay "$fixtures/correct" --sha256 "$correct"
node scripts/chipsim.mjs rl replay "$fixtures/public-only" --sha256 "$public_only"
work=$(mktemp -d)
node scripts/chipsim.mjs rl replay "$fixtures/correct" --sha256 "$correct" --execute "$work/correct" --transport local
node scripts/chipsim.mjs rl replay "$fixtures/public-only" --sha256 "$public_only" --execute "$work/public-only" --transport local
```

Offline replay checks the recorded evidence without running an HDL tool.
Fresh execution requires matching tools and implementation. If a pin differs,
record the divergence and run a new control under its own identity. Keep the
original fixture and pins intact. Use [the operator guide](../../../docs/RL_ENVIRONMENT.md)
to rebuild the Docker grading path. Record the operator, machine, image IDs,
revision, checks, exclusions and first difference for a separate reproduction.
A second operator on an independent machine is still required.

## Recorded environment

- Ubuntu 24.04.5 x86-64, Node 22.23.1, Python 3.12.3, host Icarus 13.0,
  MCP SDK 1.32.2. Exact executable digests are in each archive under `state.tools`.
- Verifiers 0.5.2 and Renderers 0.4.1. The [dependency lock](../../../extensions/rl/requirements-verifiers.txt)
  had SHA-256 `d3aad82725ab5e7118230ec51f4ff466cb6aa7749c1ae3469299427dd0d0154b`.
- Solver image `python:3.12.8-slim-bookworm` had local image ID
  `sha256:2199a62885a12290dc9c5be3ca0681d367576ab7bf037da120e564723292a2f0`.
- Grader image `chipsim-rl-grader:debian-v1` used Debian Icarus 11.0 and had local image ID
  `sha256:a04b1cba0b8cc361a1997486c4315068f052616d4a86d4db89ad2e8851366040`.
  The Dockerfile uses apt. Rebuilding at a later date can resolve a different package.
