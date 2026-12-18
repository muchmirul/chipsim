# Native chip releases through MCP

The official SDK manufacturing harness starts each design in an empty project and uses the existing pinned `tinytapeout-ihp-v1` cache. It runs an intentional RTL defect against the original testbench before restoring the approved RTL. The counter/XOR and four-byte FIFO also run a negative control against the reviewed Lean refinement proof. This audit used a warm cache on Linux x86-64 with Docker. The selected profile digest was `0bb747d594079d6c104c8407a8fc3c4624d527e6e3b76267959cf11c688b991e`.

The artifacts are for local Tiny Tapeout handoff. Fabrication, shuttle acceptance, and silicon bring-up are outside this run.

## Counter/XOR

- The rejected RTL simulation run was `9c30bd06eed9f1a6facfe0428383701a76186756d8784a5a3dec42f77611b525`. The same defect was separately rejected by fresh Lean refinement in `c4e174e8f811e2713bfd132b72447ccdd326eb4be8e1181dcb1a67571ce2dab9`. The approved RTL passed its standalone proof in `1653b5a577d6a62990e4e15c2eb35a895844fd346316da3675e2947bf080ee49`.
- Release job `84bb6a34-07e9-4a79-9291-fdc836b7e53b` published run `6b1d436a47287e3cb5afd563cf66c271c5853111b3db4393160d0ab45f95819f`. All 12 required checks passed, including the RTL and gate-level pin tests, reviewed refinement, synthesis, timing, DRC, LVS, and native precheck. The release links both declared requirements to passing RTL, gate and Lean evidence. Native worst setup and hold slack were 11.244 ns and 0.155 ns, with zero reported violations.
- Package job `49482916-f03f-46fc-b73f-d91e7247e39e` published run `ec7be1c67b5e202727c73c9f3b29421f3bec19576d6b2e94d1a99591a1b0d76c`. The submission archive has SHA-256 `690052faf703efe85e9ff14f27e68ceedea6d4fa3068e1fffce2723d23740f91`. The client verified each chunk, the complete archive, the listed members and the native GDS entry. It also imported the 20,164,024-byte companion evidence archive into an independent project and recovered the original release run after reconnecting mid-upload.
- The stale-graph packaging control was correctly blocked. The harness also verified that weakened policy, a declared proof omitted from the release graph, and a post-release RTL change could not reuse the passing release.
- Project and archived evidence are under `native-tmp/chipsim-manufacturing-mcp-Kv5imZ/` in the [audit evidence directory](../repo.md). Open `acceptance-record.json` and `retrieved-submission.zip` there.

## Four-byte FIFO

- The write-pointer mutation failed its independent pin-order check in run `a0012761b9560d57927c9580821b6313cd75ee138e0b736a2578366d6ace424a`. Fresh Lean replay rejected the changed RTL in the `Proof` phase with status `unproved` in run `fc01c1e15f81df14e9f9cc2521c26212ccca32a7bf8770a086fc4efcdb8d0d56`.
- The restored RTL passed all 12 checks in release job `430818de-8bfb-48bb-bb9a-5a001393812b`, run `d1e355281d575a1343cafd229f9ad622cdc1469add6e5cb348a72587afffc9ad`. The `QUEUE` and `PINS` requirements link to passing Lean, RTL and gate-level evidence. Synthesis, physical timing, DRC, LVS, and native precheck passed. Worst setup and hold slack were 12.831 ns and 0.127 ns with zero reported violations.
- Package job `a3c4def3-d977-422d-99a8-25f1eb7c9085` published `81655e60ff4c34c9abbe1fadc791788acaa5d16dcb5e351ba50a42ce67df17f4`. Submission ZIP SHA-256 `33f596aef25659450d8a90fb3a288bc9b8c4b223cdb353827bcb795339de45c6`. The record and verified ZIP are under `native-tmp/chipsim-manufacturing-mcp-Xux2Q1/` in the [audit evidence directory](../repo.md).

## Power controller

- The mutation let `clear_fault` bypass the request-off interlock. The fixed testbench observed the wrong fault state and rejected run `3d47d26d85e72c83555bed98abb0a4b90ba75275128b143746e31f04d8e2f2e3`.
- Restored RTL passed 14 independent cases in both RTL and gate simulation. All 11 release checks passed. Release job `5c9905e8-f2ed-441b-b2eb-b19a313825b3` published run `54890b21e15d8cabee82b18a815168d4bde87e436b97aeefeeafa20befcba4b4`. Worst setup and hold slack were 10.115 ns and 0.116 ns with zero reported violations.
- Package job `d3d31db1-11fb-478b-b826-39557605cef5` published `9c644b47807dd50ad2d49c65286b8261e48338f9742e8f3964b6b3b5da4a892b`. Submission ZIP SHA-256 `c5d265b6bfc5259e8583acf5e8cc1dc6dee32d29504abeec7504ca000c4d5413`. The record and verified ZIP are under `native-tmp/chipsim-manufacturing-mcp-08Xt6P/` in the [audit evidence directory](../repo.md).

## Synchronous 8N1 UART

- The mutation drove the wrong start bit. The fixed testbench rejected the resulting frame in run `09b4d8a6e36a9422adbad9e5dd33890c79a26e1cef5529b2870c2d83f2c8a066`.
- The single named public-pin contract case passed in both RTL and gate simulation. All 11 release checks passed. Release job `607fc756-4f02-4bd3-b115-889e6f61f5a2` published run `eec42cd13eb9c79e1be57b4ed9855d96ba18be795c24edd7674b7f7253ac1542`. Worst setup and hold slack were 13.567 ns and 0.172 ns with zero reported violations.
- Package job `c01a79a9-28f8-48e8-b14a-07bdd37ddfd5` published `c55d88467b9d9abe59c3a999e9c5c7dc31cc8945e6033fb3ee141a871c42c7d7`. Submission ZIP SHA-256 `a918c4934b56475ecbc4a43f06bed35c231065357d69434ff8518b201c01169f`. The record and verified ZIP are under `native-tmp/chipsim-manufacturing-mcp-TgWOwn/` in the [audit evidence directory](../repo.md).

## Reproduction

From a checkout of the tested commit with the official MCP SDK installed, a compatible Docker engine and the documented pinned external tools, use the repository harness. The harness prints each fresh project directory and the accepted run IDs. Set `CHIPSIM_MANUFACTURING_CACHE` to an existing compatible cache to reproduce the warm-cache route.

```sh
npm ci --prefix extensions/mcp
CHIPSIM_TEST_MANUFACTURING=1 CHIPSIM_TEST_LEANHARDWARE=1 \
  CHIPSIM_MANUFACTURING_FIXTURE=counter node --test test/manufacturing-mcp.test.js
```

Use `fifo` for the second Lean pilot. Set `CHIPSIM_TEST_LEANHARDWARE=0` for `power` or `uart`. The proof tools and release checks are listed in the [LeanHardware guide](../docs/LEANHARDWARE.md) and [manufacturing guide](../docs/MANUFACTURING.md).
