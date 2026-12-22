import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { realpath, mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { identity as recordIdentity } from "../src/design/store.js";
import { createWorkbench } from "../src/workbench/service.js";
import { assessEdges } from "../src/design/replay-timing.js";
import { parseVCD } from "../src/hdl/vcd.js";
import { checkReplay } from "../src/design/replay.js";

const sha = (data) => createHash("sha256").update(data).digest("hex");
const cli =
  process.env.CHIPSIM_BRIDGE_CLI ||
  new URL("../scripts/chipsim.mjs", import.meta.url).pathname;
const useSDK = process.env.CHIPSIM_TEST_MCP === "1";
const waveform = [
  "$timescale 1 ns $end",
  "$scope module tb $end",
  "$var wire 1 a drive $end",
  "$var wire 1 b line $end",
  "$upscope $end",
  "$enddefinitions $end",
  "#0",
  "xa",
  "zb",
  "#5",
  "1a",
  "#5",
  "xb",
  "#20",
].join("\n");

async function fixture(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), "chipsim-replay-")));
  const project = join(root, "fixture");
  const workspace = join(root, "workspace.json");
  await mkdir(project);
  await writeFile(
    workspace,
    JSON.stringify({
      format: "chipsim-workspace",
      version: 1,
      roots: [root],
      projects: { fixture: project },
    }),
  );
  t.after(() => rm(root, { recursive: true, force: true }));
  return { root, project, workspace };
}

async function connect(t, workspace) {
  const { Client } =
    await import("../extensions/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js");
  const { StdioClientTransport } =
    await import("../extensions/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js");
  const connection = new Client({ name: "bridge-fixture", version: "1" });
  await connection.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [cli, "mcp", "--workspace", workspace],
      stderr: "pipe",
    }),
  );
  t.after(() => connection.close());
  return {
    close: () => connection.close(),
    list: () => connection.listTools(),
    raw: async (name, args) =>
      (await connection.callTool({ name: "chipsim_" + name, arguments: args }))
        .structuredContent,
  };
}

const invoke =
  (raw) =>
  async (tool, args = {}) => {
    const result = await raw(tool, args);
    assert.equal(result?.ok, true, JSON.stringify(result));
    return result.result;
  };

function binding(requestId, kind, content, extra = {}) {
  const data = Buffer.from(content);
  return {
    requestId,
    path: requestId,
    kind,
    sha256: sha(data),
    bytes: data.length,
    original: "archived bridge fixture",
    ...extra,
  };
}

async function upload(call, args, data) {
  let offset = 0;
  do {
    const chunk = data.subarray(offset, offset + 65536);
    const reply = await call("input_bind", {
      ...args,
      offset,
      data: chunk.toString("base64"),
      chunkSha256: sha(chunk),
      finish: offset + chunk.length === data.length,
    });
    assert.equal(reply.nextOffset, offset + chunk.length);
    if (reply.complete) return reply.binding;
    offset = reply.nextOffset;
  } while (offset < data.length);
  throw Error("Upload did not complete");
}

async function download(call, { id, payload }) {
  const parts = [];
  let offset = 0;
  do {
    const chunk = await call("artifact_read", { artifact: id, offset });
    const data = Buffer.from(chunk.data, "base64");
    assert.equal(sha(data), chunk.chunkSha256);
    assert.equal(chunk.sha256, payload.sha256);
    assert.equal(chunk.offset, offset);
    parts.push(data);
    offset = chunk.nextOffset;
  } while (offset !== null);
  const data = Buffer.concat(parts);
  assert.equal(data.length, payload.bytes);
  assert.equal(sha(data), payload.sha256);
  return data;
}

test("historical input binding resumes, authenticates pages and preserves missing and four-state samples", async (t) => {
  const { project } = await fixture(t);
  const wb = await createWorkbench(project);
  const raw = wb.call;
  const call = invoke(raw);
  const data = Buffer.from("T1 failed\n".repeat(11000));
  const args = binding("reset.log", "log", data);
  const first = data.subarray(0, 65536);
  assert.equal(
    (
      await raw("input_bind", {
        ...args,
        data: first.toString("base64"),
        chunkSha256: sha("wrong"),
      })
    ).error.code,
    "INVALID_CHUNK",
  );
  assert.equal(
    (await call("input_bind", { ...args, data: first.toString("base64") }))
      .nextOffset,
    first.length,
  );
  assert.equal((await call("input_bind", args)).nextOffset, first.length);
  assert.equal(
    (
      await raw("input_bind", {
        ...args,
        data: Buffer.from("corrupt").toString("base64"),
      })
    ).error.code,
    "EDIT_CONFLICT",
  );
  assert.equal(
    (await raw("input_bind", { ...args, finish: true })).error.code,
    "INCOMPLETE_UPLOAD",
  );
  const log = await upload(call, args, data);
  assert.deepEqual(await download(call, log), data);
  assert.equal(
    (await raw("input_bind", { ...args, sha256: sha("wrong") })).error.code,
    "REQUEST_CONFLICT",
  );
  const altered = Buffer.from("AB");
  assert.equal(
    (
      await raw("input_bind", {
        ...binding("pinned.log", "log", "AC"),
        data: altered.toString("base64"),
        finish: true,
      })
    ).error.code,
    "INPUT_DIGEST_MISMATCH",
  );
  const wrong = binding(
    "same-size.v",
    "mapped-netlist",
    "module suspect; endmodule",
    { top: "approved" },
  );
  assert.equal(
    (
      await raw("input_bind", {
        ...wrong,
        data: Buffer.from("module suspect; endmodule").toString("base64"),
        finish: true,
      })
    ).error.code,
    "NETLIST_IDENTITY_MISMATCH",
  );
  const inspection = await call("inspect_recorded", {
    log: log.id,
    missingTraceReason: "VCD was never captured",
  });
  assert.equal(inspection.status, "log-only");
  assert.equal(inspection.trace.reason, "VCD was never captured");
  assert.equal(inspection.log.provenance.kind, "historical-upload");
  assert.equal(
    (await raw("inspect_recorded", { log: log.id, start: "0" })).error.code,
    "MISSING_TRACE",
  );
  const trace = await upload(
    call,
    binding("sample.vcd", "vcd", waveform),
    Buffer.from(waveform),
  );
  assert.equal(
    (await raw("inspect_recorded", { waveform: trace.id, scope: "missing" }))
      .error.code,
    "UNKNOWN_SCOPE",
  );
  const inspected = await call("inspect_recorded", {
    waveform: trace.id,
    scope: "tb",
    start: "5",
    end: "5",
  });
  assert.deepEqual(inspected.trace.initial, {
    "tb.drive": "X",
    "tb.line": "Z",
  });
  assert.deepEqual(inspected.trace.items, [
    { time: "5", changes: { "tb.drive": "1", "tb.line": "X" } },
  ]);
  assert.equal(inspected.trace.captureComplete, null);
  assert.equal(
    (await call("trace", { artifact: trace.id, object: "tb.line", at: 0 }))
      .values["tb.line"],
    "Z",
  );
  assert.equal(
    (await raw("evidence", { id: log.id })).result.record.id,
    log.id,
  );
});

test("edge windows distinguish jitter, truncation and unknown samples", () => {
  const wave = parseVCD(waveform + "\n#21\n0a\n#22\n1a\n#25");
  const interval = {
    case: "T1",
    signal: "tb.drive",
    start: "20",
    end: "25",
    edge: "rising",
    expected: ["23"],
    tolerance: "1",
    usefulBits: 4,
  };
  const receipt = assessEdges(wave, interval);
  assert.deepEqual(receipt.observed, ["22"]);
  assert.equal(receipt.peakAbsoluteJitterTicks, "1");
  assert.deepEqual(receipt.rate, { bits: 4, elapsedFemtoseconds: "5000000" });
  assert.equal(
    assessEdges(wave, { ...interval, tolerance: "0" }).verdict,
    "fail",
  );
  assert.equal(
    assessEdges(wave, { ...interval, end: "26" }).verdict,
    "inconclusive",
  );
  assert.equal(
    assessEdges(wave, { ...interval, start: "0" }).verdict,
    "inconclusive",
  );
});

test("a complete case needs a waveform witness, and an abort leaves an actual case subset", async (t) => {
  const { project } = await fixture(t);
  const options = {
    assessment: {
      waveform: "sample.vcd",
      xunit: "sample.xml",
      cases: ["T1", "T2"],
      samples: [
        { case: "T1", signal: "tb.drive", time: "0", expected: "1" },
        { case: "T2", signal: "tb.line", time: "5", expected: "X" },
      ],
    },
  };
  await writeFile(join(project, "sample.vcd"), waveform);
  for (const [xml, verdict] of [
    ['<testcase name="T1"><failure/></testcase>', "fail"],
    ['<testcase name="T1"/><testcase name="T1"/>', "inconclusive"],
    [
      '<testcase name="T1"/><testcase name="T2"><skipped/></testcase>',
      "inconclusive",
    ],
    ['<testcase name="T1"/><testcase name="T2"/>', "fail"],
    ['<testcase name="T1"/><malformed', "inconclusive"],
  ]) {
    await writeFile(
      join(project, "sample.xml"),
      "<testsuite>" + xml + "</testsuite>",
    );
    assert.equal(
      (await checkReplay(project, options, { ok: true })).verdict,
      verdict,
    );
  }
  await rm(join(project, "sample.vcd"));
  await writeFile(
    join(project, "sample.xml"),
    '<testsuite><testcase name="T1"/><testcase name="T2"/></testsuite>',
  );
  const missing = await checkReplay(project, options, { ok: true });
  assert.equal(missing.verdict, "inconclusive");
  assert.deepEqual(missing.requiredMissing, []);
  assert.deepEqual(missing.witnesses, []);
});

const dut =
  "module mapped(input enable, output pin, output internal); assign pin = enable ? 1'bx : 1'bz; assign internal = 1'bx; endmodule\n";
const harness = ` \`timescale 1ns/1ns
module tb;
  reg enable = 0;
  wire pin, internal;
  mapped dut(enable, pin, internal);
  integer report;
  initial begin
    $dumpfile("out/wave.vcd"); $dumpvars(0, tb);
    #5 enable = 1;
    #5;
    report = $fopen("out/results.xml", "w");
    $fdisplay(report, "<testsuite><testcase name=\\\"reset\\\"/></testsuite>");
    $fclose(report);
    $finish;
  end
endmodule
`;

test(
  "workspace MCP discovers, approves and reconnects to one functional replay of an isolated fixture",
  { skip: !useSDK, timeout: 120000 },
  async (t) => {
    const { project, workspace } = await fixture(t);
    const first = await connect(t, workspace);
    const discovered = await invoke(first.raw)("workspace_projects");
    assert.equal(discovered.projects[0].root, project);
    const raw = (name, args) =>
      first.raw(name, { project: "fixture", ...args });
    const call = invoke(raw);
    assert.equal(
      (await first.raw("project", { project: "wrong" })).error.code,
      "UNKNOWN_PROJECT",
    );
    const identity = await call("project");
    const help = JSON.parse(
      execFileSync(process.execPath, [cli, "agent", "help"]),
    );
    assert.equal(
      identity.toolInventorySha256,
      help.connections.mcp.workspace.expectedIdentity.toolInventorySha256,
    );
    assert.equal(identity.serverVersion, help.toolVersion);
    assert.equal(
      (await first.list()).tools.length,
      help.connections.mcp.tools.length + 2,
    );
    assert.match(
      (await call("resource_read", { uri: "chipsim://guide/workbench" })).text,
      /inspect_recorded/,
    );

    const bound = await upload(
      call,
      binding("mapped.v", "mapped-netlist", dut, { top: "mapped" }),
      Buffer.from(dut),
    );
    await call("file_write", {
      path: "tb.sv",
      text: harness,
      expectedHash: null,
    });
    const writeManifest = (manifest, expectedHash) =>
      call("file_write", {
        path: "chipsim.design.json",
        text: JSON.stringify(manifest),
        expectedHash,
      });
    const manifest = {
      format: "chipsim-design",
      version: 1,
      id: "replay-fixture",
      tasks: {
        replay: {
          adapter: "gate-replay",
          timeoutMs: 10000,
          inputBindings: [
            { path: "mapped.v", id: bound.id, sha256: bound.payload.sha256 },
          ],
          outputs: [
            { path: "out/wave.vcd", kind: "waveform-vcd" },
            { path: "out/results.xml", kind: "xunit" },
          ],
          options: {
            netlist: "mapped.v",
            top: "mapped",
            testbench: "tb",
            sources: [{ path: "tb.sv", sha256: sha(harness) }],
            assessment: {
              cases: ["reset"],
              waveform: "out/wave.vcd",
              xunit: "out/results.xml",
              samples: [
                { case: "reset", signal: "tb.pin", time: "0", expected: "Z" },
                { case: "reset", signal: "tb.pin", time: "5", expected: "X" },
                {
                  case: "reset",
                  signal: "tb.internal",
                  time: "5",
                  expected: "X",
                },
              ],
            },
          },
        },
      },
      targets: {
        "gate.reset": {
          tasks: ["replay"],
          requiredChecks: ["replay:replay-assessment", "replay:outputs"],
        },
      },
    };
    await call("file_write", {
      path: "chipsim.lock.json",
      text: JSON.stringify({
        format: "chipsim-lock",
        version: 1,
        dependencies: [],
      }),
      expectedHash: null,
    });
    await writeManifest(manifest, null);
    await call("project_preflight", {
      expectedRoot: project,
      expectedId: "replay-fixture",
      expectedFiles: [{ path: "tb.sv", sha256: sha(harness) }],
    });
    const target = "gate.reset";
    const workflow = await call("workflow_plan", {
      target,
      goal: "verification",
    });
    assert.equal(
      workflow.targets.some((entry) => entry.target === target),
      true,
    );
    const plan = await call("plan", {
      target,
      expectedFiles: [{ path: "mapped.v", sha256: bound.payload.sha256 }],
    });
    assert.equal(plan.tasks.length, 1);
    assert.equal(
      plan.tasks[0].inputs.find(({ path }) => path === "mapped.v").binding,
      bound.id,
    );
    assert.ok(
      plan.tasks[0].tools.every((tool) => tool.available && tool.sha256),
    );
    const request = {
      target,
      expectedPlan: plan.plan,
      requestId: "fixture-grant",
      reuse: false,
    };
    assert.equal(
      (await raw("job_start", request)).error.code,
      "APPROVAL_REQUIRED",
    );
    assert.equal(
      (await raw("job_start", { ...request, expectedPlan: "0".repeat(64) }))
        .error.code,
      "REVIEWED_PLAN_MISMATCH",
    );
    assert.equal(
      (await call("job_status", { requestId: request.requestId })).state,
      "unknown",
    );
    const approvals = join(project, ".chipsim", "design", "approvals");
    await mkdir(approvals);
    await writeFile(
      join(approvals, plan.plan + ".json"),
      JSON.stringify({
        format: "chipsim-job-approval",
        version: 1,
        root: project,
        projectId: "replay-fixture",
        plan: plan.plan,
        target,
        requestId: request.requestId,
      }),
    );
    const [accepted, duplicate] = await Promise.all([
      call("job_start", request),
      call("job_start", request),
    ]);
    assert.equal(accepted.id, duplicate.id);
    assert.equal(
      (await raw("job_start", { ...request, requestId: "duplicate" })).error
        .code,
      "APPROVAL_SPENT",
    );
    await first.close();

    const second = await connect(t, workspace);
    const resumedRaw = (name, args) =>
      second.raw(name, { project: "fixture", ...args });
    const resumed = invoke(resumedRaw);
    let job;
    for (let i = 0; i < 30; i++) {
      job = await resumed("job_status", {
        requestId: request.requestId,
        waitMs: 1000,
      });
      if (["failed", "completed", "interrupted"].includes(job.state)) break;
    }
    assert.equal(job.id, accepted.id);
    assert.equal(job.state, "completed", JSON.stringify(job));
    assert.equal(job.ready, true);
    assert.equal(
      (await resumed("checks", { target, run: job.run })).ready,
      true,
    );
    assert.equal(
      (await resumedRaw("job_retry", { job: job.id })).error.code,
      "APPROVAL_SPENT",
    );
    const { items } = await resumed("artifacts", { run: job.run });
    const captured = items.find(({ path }) => path === "out/wave.vcd");
    const derived = await resumed(
      "input_bind",
      binding(
        "fixture-wave.vcd",
        "vcd",
        await download(resumed, {
          id: captured.id,
          payload: captured,
        }),
        { artifact: captured.id, original: undefined },
      ),
    );
    assert.equal(derived.binding.provenance.artifact, captured.id);
    assert.equal(
      (
        await resumed("inspect_recorded", {
          waveform: derived.binding.id,
          scope: "tb",
        })
      ).status,
      "waveform",
    );
    const zip = await resumed("evidence_bundle", { id: job.run });
    const bytes = await download(resumed, { id: zip.artifact, payload: zip });
    assert.equal(bytes.subarray(0, 2).toString(), "PK");
    const imported = await resumed("evidence_import", {
      requestId: "fixture-bundle",
      bytes: bytes.length,
      sha256: zip.sha256,
      data: bytes.toString("base64"),
      finish: true,
    });
    assert.equal(imported.id, job.run);

    // Recover the same job if the server stopped after persisting the approval
    // claim and before writing the request alias.
    await rm(
      join(
        project,
        ".chipsim",
        "design",
        "requests",
        recordIdentity(request.requestId) + ".json",
      ),
    );
    assert.equal(
      (await resumed("job_status", { requestId: request.requestId })).id,
      job.id,
    );
    assert.equal((await resumed("job_start", request)).id, job.id);

    const cancelledManifest = structuredClone(manifest);
    cancelledManifest.targets["gate.cancel"] = manifest.targets[target];
    const stalledHarness = harness.replace(
      "#5 enable",
      "repeat (100000000) #5; enable",
    );
    cancelledManifest.tasks.replay.options.sources = [
      { path: "stall.sv", sha256: sha(stalledHarness) },
    ];
    await resumed("file_write", {
      path: "stall.sv",
      text: stalledHarness,
      expectedHash: null,
    });
    await resumed("file_write", {
      path: "chipsim.design.json",
      text: JSON.stringify(cancelledManifest),
      expectedHash: sha(JSON.stringify(manifest)),
    });
    const { plan: cancelledPlan } = await resumed("plan", {
      target: "gate.cancel",
    });
    const cancelRequest = {
      target: "gate.cancel",
      expectedPlan: cancelledPlan,
      requestId: "cancel-fixture",
      reuse: false,
    };
    await writeFile(
      join(approvals, cancelledPlan + ".json"),
      JSON.stringify({
        format: "chipsim-job-approval",
        version: 1,
        root: project,
        projectId: manifest.id,
        plan: cancelledPlan,
        target: cancelRequest.target,
        requestId: cancelRequest.requestId,
      }),
    );
    const longJob = await resumed("job_start", cancelRequest);
    assert.equal(
      (await resumed("job_cancel", { job: longJob.id })).cancellationRequested,
      true,
    );
    let final;
    for (let i = 0; i < 20; i++) {
      final = await resumed("job_status", {
        requestId: cancelRequest.requestId,
        waitMs: 1000,
      });
      if (
        ["completed", "failed", "interrupted", "cancelled"].includes(
          final.state,
        )
      )
        break;
    }
    assert.equal(final.state, "cancelled");
    assert.equal((await resumed("job_start", cancelRequest)).id, longJob.id);
    assert.equal(
      (await resumedRaw("job_retry", { job: longJob.id })).error.code,
      "APPROVAL_SPENT",
    );
    assert.equal(
      (await resumedRaw("environment_check", { target: "timing.sdf" })).error
        .code,
      "TARGET_UNAVAILABLE",
    );
  },
);

test(
  "assembled images and corrected response-length vectors run as declared MCP targets",
  { skip: !useSDK, timeout: 120000 },
  async (t) => {
    const { project, workspace } = await fixture(t);
    const client = await connect(t, workspace);
    const raw = (tool, args) =>
      client.raw(tool, { project: "fixture", ...args });
    const call = invoke(raw);
    const put = (path, text, expectedHash = null) =>
      call("file_write", { path, text, expectedHash });
    const source = "[4660, 153]";
    const sourcePath = "source.json";
    const assembler = `import json
import pathlib
import sys
cmd, src, cap_flag, cap, out_flag, prefix = sys.argv[1:]
assert (cmd, cap_flag, out_flag) == ("assemble", "--capacity", "--output-prefix")
words = json.loads(pathlib.Path(src).read_text())
data = b"".join(word.to_bytes(2, "little") for word in words)
assert len(data) <= int(cap)
pathlib.Path(prefix + ".bin").write_bytes(data)
rows = [dict(index=i, byte_offset=i*2, word_hex=f"{word:04x}", bytes_hex=word.to_bytes(2, "little").hex()) for i, word in enumerate(words)]
pathlib.Path(prefix + ".lst").write_text("\\n".join(row["word_hex"] for row in rows))
pathlib.Path(prefix + ".meta.json").write_text(json.dumps(dict(rows=rows)))
`;
    await put(sourcePath, source);
    await put("assembler.py", assembler);
    const good = "811800000102030405060708090a0b0c0d0e0f10111213141516ac0a";
    const cases = [
      { id: "discover", hex: good, resultBytes: 23, expectedErrors: [] },
      {
        id: "read",
        hex: "821100000102030405060708090a0b0c0d0e0f44de",
        resultBytes: 16,
        expectedErrors: [],
      },
      {
        id: "old-oracle",
        hex: "811700000102030405060708090a0b0c0d0e0f1011121314151663cf",
        resultBytes: 23,
        expectedErrors: ["LENGTH_FIELD"],
      },
      {
        id: "bad-crc",
        hex: good.slice(0, -2) + "0b",
        resultBytes: 23,
        expectedErrors: ["CRC16"],
      },
      {
        id: "truncated",
        hex: good.slice(0, -4),
        resultBytes: 23,
        expectedErrors: ["WIRE_SIZE", "CRC16"],
      },
    ];
    const vectorText = (vectors) =>
      JSON.stringify({
        version: 1,
        format: "chipsim-wire-vectors",
        cases: vectors,
      });
    const pinnedVectors = vectorText(cases);
    await put("vectors.json", pinnedVectors);
    await put(
      "chipsim.lock.json",
      JSON.stringify({ format: "chipsim-lock", version: 1, dependencies: [] }),
    );
    const manifest = {
      format: "chipsim-design",
      version: 1,
      id: "assembly-wire-fixture",
      tasks: {
        assembly: {
          adapter: "image-assemble",
          options: {
            assembler: { path: "assembler.py", sha256: sha(assembler) },
            source: { path: sourcePath, sha256: sha(source) },
            outputPrefix: "out/program",
            expectedImageSha256: sha(Buffer.from("34129900", "hex")),
            maxRows: 2,
            expectedRows: 2,
            rowBytes: 2,
            byteOrder: "little",
          },
          outputs: [".bin", ".lst", ".meta.json"].map((suffix) => ({
            path: "out/program" + suffix,
            kind: "program-image",
          })),
        },
        wire: {
          adapter: "wire-check",
          options: {
            vectors: "vectors.json",
            frame: {
              prefixBytes: 2,
              lengthOffset: 1,
              statusBytes: 1,
              crcByteOrder: "little",
            },
          },
        },
      },
      targets: {
        "image.assemble": {
          tasks: ["assembly"],
          requiredChecks: ["assembly:image-assembly"],
        },
        "bench.decode": {
          tasks: ["wire"],
          requiredChecks: ["wire:wire-framing"],
        },
      },
    };
    const manifestText = JSON.stringify(manifest);
    await put("chipsim.design.json", manifestText);
    await call("project_preflight", {
      expectedRoot: project,
      expectedId: manifest.id,
    });
    const run = async (target, requestId) => {
      const { plan } = await call("plan", { target });
      const accepted = await call("job_start", {
        target,
        expectedPlan: plan,
        requestId,
        reuse: false,
      });
      for (let i = 0; i < 20; i++) {
        const current = await call("job_status", { requestId, waitMs: 1000 });
        assert.equal(current.id, accepted.id);
        if (
          ["completed", "failed", "interrupted", "cancelled"].includes(
            current.state,
          )
        )
          return current;
      }
      throw Error("Bridge job did not settle");
    };

    const assembled = await run("image.assemble", "known-image");
    assert.equal(assembled.ready, true, JSON.stringify(assembled));
    const image = (await call("artifacts", { run: assembled.run })).items.find(
      (item) => item.path === "out/program.bin",
    );
    assert.equal(
      (await download(call, { id: image.id, payload: image })).toString("hex"),
      "34129900",
    );

    const decoded = await run("bench.decode", "corrected-oracle");
    assert.equal(decoded.ready, true, JSON.stringify(decoded));
    const receipt = (await call("artifacts", { run: decoded.run })).items.find(
      (item) => item.path === "out/wire-assessment.json",
    );
    const observed = JSON.parse(
      await download(call, { id: receipt.id, payload: receipt }),
    );
    assert.deepEqual(
      observed.cases.map((entry) => entry.lengthField),
      [24, 17, 23, 24, 24],
    );
    assert.deepEqual(observed.cases[2].errors, ["LENGTH_FIELD"]);

    const wrongOracle = cases.map((entry) =>
      entry.id === "old-oracle" ? { ...entry, expectedErrors: [] } : entry,
    );
    await put("vectors.json", vectorText(wrongOracle), sha(pinnedVectors));
    assert.equal((await run("bench.decode", "old-oracle")).ready, false);
    manifest.tasks.assembly.options.expectedImageSha256 = "0".repeat(64);
    await put(
      "chipsim.design.json",
      JSON.stringify(manifest),
      sha(manifestText),
    );
    assert.equal((await run("image.assemble", "wrong-image")).ready, false);
  },
);
