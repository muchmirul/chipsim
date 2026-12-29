import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { init } from "../extensions/riscv/project.mjs";
import { connect } from "../extensions/mcp/campaign.mjs";
import timer from "../test/fixtures/harness/timer.json" with { type: "json" };

const base = await mkdtemp(join(tmpdir(), "chipsim-transfer-"));
const root = join(base, "timer");
const cli = (op, args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        "scripts/chipsim.mjs",
        "workbench",
        op,
        "--project",
        root,
        "--input",
        "-",
      ],
      { input: JSON.stringify(args) },
    ),
  ).result;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
let server;
try {
  await init(root, timer.settings);
  await writeFile(
    join(root, "chipsim.workflow.json"),
    JSON.stringify(timer.workflow),
  );
  server = await connect(root);
  const call = (...args) => server.call(...args);
  const report = (await call("project_preflight", { integration: "riscv" }))
    .integration;
  assert.equal(report.status, "configured", JSON.stringify(report.conflicts));
  const source = await call("file_read", { path: "main.c" });
  const edit = (text, expectedHash) =>
    call("file_write", { path: "main.c", text, expectedHash });
  const broken = await edit(
    source.text.replace("REG(12) = 17", "REG(12) = 0"),
    source.sha256,
  );
  const attempt = await call("job_start", {
    target: "irq",
    requestId: "unprogrammed",
  });
  const failed = await call("job_status", { job: attempt.id, waitMs: 10000 });
  assert.equal(failed.state, "failed");
  assert.match(JSON.stringify(failed.diagnostics), /Firmware timeout/);
  await edit(source.text, broken.sha256);
  const { id: workflow } = await call("workflow_start", { requestId: "timer" });
  const receipt = await call("file_write", {
    path: "requirements.txt",
    text: timer.brief,
    expectedHash: null,
  });
  const resume = (args = {}) => call("workflow_resume", { workflow, ...args });
  await resume({
    record: { path: "requirements.txt", sha256: receipt.sha256 },
  });
  const runs = [];
  for (const [index, target] of ["irq", "compare"].entries()) {
    const expectedFiles = Object.entries(report.files)
      .filter(([path]) =>
        [
          "peripheral.sv",
          "main.c",
          "start.S",
          target === "irq" ? "interrupt.sv" : "rtl.sv",
        ].includes(path),
      )
      .map(([path, sha256]) => ({ path, sha256 }));
    const review = await call("plan", { target, expectedFiles });
    const started = await resume({ expectedPlan: review.plan });
    const step = started.steps[index + 1];
    assert.ok(step.job, JSON.stringify(started));
    await server.client.close();
    const job = cli("job_status", { requestId: step.requestId, waitMs: 10000 });
    assert.equal(job.id, step.job);
    assert.equal(job.ready, true, JSON.stringify(job.diagnostics));
    runs.push(job.run);
    server = await connect(root);
    const next = await resume();
    assert.equal(next.cursor, index + 2, JSON.stringify(next));
  }
  assert.equal((await resume()).status, "completed");
  const zip = await call("evidence_bundle", { id: runs[0] });
  let chunk = await call("artifact_read", {
    artifact: zip.artifact,
    limit: 100,
  });
  await server.client.close();
  const bytes = [Buffer.from(chunk.data, "base64")];
  assert.ok(chunk.nextOffset);
  while (chunk.nextOffset !== null) {
    chunk = cli("artifact_read", {
      artifact: zip.artifact,
      offset: chunk.nextOffset,
    });
    bytes.push(Buffer.from(chunk.data, "base64"));
  }
  assert.equal(digest(Buffer.concat(bytes)), zip.sha256);
  const stored = cli("workflow_run_status", { workflow });
  assert.equal(stored.launches, 2);
  await writeFile(join(root, "main.c"), source.text + "\n");
  assert.equal(cli("workflow_run_status", { workflow }).reopen, 1);
  assert.equal(cli("workflow_resume", { workflow }).cursor, 1);
  assert.match(cli("workflow_resume", { workflow }).reason, /budget exhausted/);
  console.log(
    JSON.stringify({
      runs,
      archive: zip.sha256,
      bytes: zip.bytes,
      launches: stored.launches,
    }),
  );
} finally {
  await server?.client.close();
  await rm(base, { recursive: true, force: true });
}
