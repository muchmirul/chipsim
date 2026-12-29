// Public fixtures only. Do not send provider traffic or rewrite planner calls in this test.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, readFile, writeFile, mkdir, rm, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { parseArgs } from "node:util";
import { exportEvidence } from "../src/design/evidence.js";
import { Store } from "../src/design/store.js";
import { candidateRoot, revision } from "../src/workbench/files.js";
const repo = resolve(import.meta.dirname, ".."),
  cli = join(repo, "scripts/chipsim.mjs");
const fixture = JSON.parse(
  await readFile(join(repo, "test/fixtures/harness/fifo.json")),
);
const { values } = parseArgs({
  options: {
    pi: { type: "string" },
    prime: { type: "string" },
    out: { type: "string" },
    probe: { type: "boolean" },
    cli: { type: "boolean" },
    digital: { type: "boolean" },
    only: { type: "string" },
  },
});
const out = values.out && resolve(values.out);
if (out) await mkdir(out, { mode: 0o700 });
const hash = (o) =>
  createHash("sha256").update(JSON.stringify(o)).digest("hex");
const run = (args, input = {}) => {
  let text;
  try {
    text = execFileSync(process.execPath, [cli, ...args], {
      input: JSON.stringify(input),
      encoding: "utf8",
      maxBuffer: 4194304,
    });
  } catch (err) {
    if (!err.stdout) throw err;
    text = err.stdout;
  }
  return JSON.parse(text);
};
async function connect(mode, root) {
  const project = join(root, "fifo"),
    workspace = mode.endsWith("-workspace"),
    selector = workspace
      ? ["--workspace", join(root, "workspace.json")]
      : ["--project", project];
  const scope = workspace ? { project: "fifo" } : {};
  if (mode.startsWith("cli")) {
    const spec = run([
      "workbench",
      "tools",
      ...(workspace ? ["--workspace"] : []),
    ]).result;
    return {
      tools: spec.tools,
      version: process.version,
      invoke: (c, args) => run(c.argv, args),
      call: (op, args) =>
        run(["workbench", op, ...selector, "--input", "-"], {
          ...scope,
          ...args,
        }),
    };
  }
  if (mode.startsWith("mcp")) {
    const require = createRequire(join(repo, "extensions/mcp/package.json"));
    const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
    const {
      StdioClientTransport,
    } = require("@modelcontextprotocol/sdk/client/stdio.js");
    const client = new Client({ name: "chipsim-acceptance", version: "1.0" });
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [cli, "mcp", ...selector],
        cwd: root,
      }),
    );
    const invoke = async (c, args) =>
      (await client.callTool({ name: c.tool, arguments: args }))
        .structuredContent;
    return {
      tools: (await client.listTools()).tools,
      version: client.getServerVersion().version,
      invoke,
      call: (op, args) =>
        invoke({ tool: "chipsim_" + op }, { ...scope, ...args }),
      close: () => client.close(),
    };
  }
  const path = resolve(values[mode]);
  const { loadExtensions } = await import(
    join(path, "dist/core/extensions/loader.js")
  );
  const loaded = await loadExtensions(
    [join(repo, "extensions/chipsim.ts")],
    root,
  );
  assert.deepEqual(loaded.errors, []);
  const tools = loaded.extensions[0].tools;
  const invoke = async (c, args) => {
    assert.ok(tools.has(c.tool), "unregistered " + c.tool);
    return (
      await tools
        .get(c.tool)
        .definition.execute(
          "fixture",
          args,
          new AbortController().signal,
          undefined,
          { cwd: root },
        )
    ).details;
  };
  return {
    tools: [...tools.values()].map(({ definition: { name, parameters } }) => ({
      name,
      parameters,
    })),
    version: JSON.parse(await readFile(join(path, "package.json"))).version,
    invoke,
    call: (op, args) =>
      invoke({ tool: "chipsim_workbench_" + op }, { project, ...args }),
  };
}
async function exercise(mode, root, record) {
  for (const dir of ["fifo", "other"])
    await cp(join(repo, fixture.project), join(root, dir), {
      recursive: true,
      filter: (p) => !p.split("/").includes(".chipsim"),
    });
  await writeFile(
    join(root, "workspace.json"),
    JSON.stringify({
      format: "chipsim-workspace",
      version: 1,
      roots: [root],
      projects: { fifo: "fifo", other: "other" },
    }),
  );
  const project = join(root, "fifo");
  // Freeze both test schedules before opening a client or creating any candidate.
  if (!values.probe)
    for (const dir of ["fifo", "other"]) {
      const base = join(root, dir);
      const manifest = JSON.parse(
        await readFile(join(base, "chipsim.design.json")),
      );
      const directed = JSON.parse(
        await readFile(join(base, "regression.project.json")),
      );
      directed.parameters.MATRIX = 0;
      await writeFile(join(base, "directed.json"), JSON.stringify(directed));
      manifest.tasks.directed = {
        ...manifest.tasks.regress,
        options: { project: "directed.json", debug: false },
      };
      manifest.targets.directed = {
        tasks: ["directed"],
        requiredChecks: ["directed:simulation", "directed:outputs"],
      };
      manifest.targets.digital = {
        tasks: manifest.targets.acceptance.tasks.filter((t) => t !== "debug"),
        requiredChecks: manifest.targets.acceptance.requiredChecks.filter(
          (t) => !t.startsWith("debug:"),
        ),
      };
      await writeFile(
        join(base, "chipsim.design.json"),
        JSON.stringify(manifest),
      );
    }
  const frozen = await revision(project);
  record.fixture = frozen.id;
  let client = await connect(mode, root);
  record.version = client.version;
  record.inventory = hash(client.tools);
  record.tools = client.tools.length;
  record.inventoryBytes = Buffer.byteLength(JSON.stringify(client.tools));
  const request = async (op, args = {}, planned = false) => {
    const start = performance.now(),
      e = { op: planned ? (op.tool ?? op.argv?.[1]) : op, args };
    if (planned && op.argv) e.argv = op.argv;
    record.events.push(e);
    const r = await (planned ? client.invoke(op, args) : client.call(op, args));
    e.ms = Math.round(performance.now() - start);
    e.result = JSON.stringify(r).slice(0, 2048);
    assert.ok(r?.ok, JSON.stringify(r?.error));
    return r.result;
  };
  const follow = (action, inputs = {}) => {
    const c = action.call ?? action;
    assert.deepEqual(
      Object.keys(inputs).sort(),
      [...(action.needs ?? [])].sort(),
    );
    return request(c, { ...c.arguments, ...inputs }, true);
  };
  try {
    const plan = await request("workflow_plan", fixture.plan);
    assert.equal(plan.status, "open");
    const valid = await follow(plan.nextActions[0]);
    assert.equal(valid.valid, true);
    assert.equal((await revision(project)).id, record.fixture);
    if (values.probe) return;
    const focus = await request("workflow_plan", {
      ...fixture.plan,
      focus: "repair",
    });
    record.focusBytes = Buffer.byteLength(JSON.stringify(focus.view));
    assert.ok(focus.view.operations.includes("job_cancel"));
    const schema = await request("resource_read", {
      uri: focus.view.schemaPrefix + "validate",
    });
    assert.equal(JSON.parse(schema.text).name, "validate");
    if (mode.endsWith("-workspace")) {
      const launch = plan.nextActions[1].call;
      const wrong = await client.invoke(launch, {
        ...launch.arguments,
        project: "other",
        requestId: "wrong",
      });
      assert.equal(wrong.error?.code, "STALE_BINDING");
    }
    const wrongTarget = plan.nextActions[1].call;
    assert.equal(
      (
        await client.invoke(wrongTarget, {
          ...wrongTarget.arguments,
          target: "directed",
          requestId: "wrong-target",
        })
      ).error?.code,
      "STALE_BINDING",
    );
    const job = await follow(plan.nextActions[1], {
      requestId: "fifo-regression",
    });
    await client.close?.();
    client = await connect(mode, root);
    const recovered = await request("job_status", {
      requestId: "fifo-regression",
      waitMs: 10000,
    });
    assert.equal(recovered.id, job.id);
    assert.equal(recovered.ready, true);
    const verified = await request("workflow_plan", {
      ...fixture.plan,
      run: recovered.run,
    });
    assert.equal(
      (await follow(verified.stages[0].reviewActions[0])).ready,
      true,
    );
    const receipt = await follow(plan.nextActions[1], {
      requestId: "fifo-regression",
    });
    assert.equal(receipt.id, job.id);
    assert.equal(receipt.deduplicated, true);
    const inspect = await request("artifacts", { run: recovered.run });
    assert.ok(inspect.items.length);
    const blocked = await request("workflow_plan", {
      ...fixture.plan,
      preflight: { expectedRoot: join(root, "other") },
    });
    assert.equal(blocked.status, "blocked");
    assert.deepEqual(blocked.nextActions, []);
    const parent = (
      await request("candidate_create", {
        label: "first",
        requestId: "candidate-parent",
      })
    ).id;
    const candidate = (
      await request("candidate_create", {
        label: "second",
        candidate: parent,
        requestId: "candidate-child",
      })
    ).id;
    const nested = await request("workflow_plan", {
      ...fixture.plan,
      candidate,
    });
    assert.equal(nested.status, "open");
    assert.equal((await follow(nested.nextActions[0])).valid, true);
    const { path, from, to } = fixture.mutation;
    const original = await request("file_read", { candidate, path });
    assert.ok(original.text.includes(from));
    const change = await request("file_write", {
      candidate,
      path,
      text: original.text.replace(from, to),
      expectedHash: original.sha256,
    });
    const stale = nested.nextActions[1].call;
    const rejected = await client.invoke(stale, {
      ...stale.arguments,
      requestId: "stale-launch",
    });
    assert.equal(rejected.error?.code, "STALE_BINDING");
    assert.equal(
      (await request("job_status", { candidate, requestId: "stale-launch" }))
        .state,
      "unknown",
    );
    const wait = async (job, candidate) => {
      for (let i = 0; i < 12; i++) {
        const r = await request("job_status", {
          job,
          ...(candidate ? { candidate } : {}),
          waitMs: 5000,
          diagnose: true,
        });
        if (!["running", "queued", "accepted"].includes(r.state)) return r;
      }
      throw Error("worker deadline");
    };
    const launch = async (id, target = "regression") => {
      let expectedPlan;
      if (["directed", "regression", "digital"].includes(target)) {
        const expectedFiles = frozen.inputs
          .filter((i) =>
            [
              "tb/fifo_tb.sv",
              target === "directed"
                ? "directed.json"
                : "regression.project.json",
            ].includes(i.path),
          )
          .map(({ path, sha256 }) => ({ path, sha256 }));
        assert.equal(expectedFiles.length, 2);
        expectedPlan = (
          await request("plan", { candidate, target, expectedFiles })
        ).plan;
      }
      return wait(
        (
          await request("job_start", {
            candidate,
            target,
            requestId: id,
            reuse: false,
            ...(expectedPlan ? { expectedPlan } : {}),
          })
        ).id,
        candidate,
      );
    };
    const directed = await request("file_read", {
      candidate,
      path: "directed.json",
    });
    const weakened = await request("file_write", {
      candidate,
      path: directed.path,
      text: directed.text + "\n",
      expectedHash: directed.sha256,
    });
    await assert.rejects(launch("weakened", "directed"), /PLAN_INPUT_MISMATCH/);
    await request("file_write", {
      candidate,
      path: directed.path,
      text: directed.text,
      expectedHash: weakened.sha256,
    });
    const broken = await launch("broken", "directed");
    assert.equal(broken.ready, false);
    const logs = await request("job_logs", {
      candidate,
      job: broken.id,
      offset: 0,
    });
    assert.ok(
      JSON.stringify(logs).includes(fixture.witness),
      JSON.stringify(logs).slice(-420),
    );
    const artifacts = await request("artifacts", {
      candidate,
      run: broken.run,
    });
    const wave = artifacts.items.find((a) => a.kind === "waveform");
    assert.ok(wave);
    assert.equal(
      broken.guidance.observation?.cycle,
      "13",
      JSON.stringify(broken.guidance),
    );
    assert.ok(
      broken.guidance.source.sha256,
      JSON.stringify([broken.guidance.source, broken.guidance.evidenceError]),
    );
    const window = await follow(
      broken.guidance.nextActions.find((a) => a.tool === "inspect_recorded"),
    );
    assert.equal(window.trace.artifact, wave.id);
    const exact = await request("inspect_recorded", {
      candidate,
      waveform: wave.id,
      start: "135000",
      end: "141000",
      signals: ["fifo_tb.main_case.in_ready", "fifo_tb.main_case.out_valid"],
    });
    assert.ok(exact.trace.items.length);
    await request("file_write", {
      candidate,
      path,
      text: original.text.replace(from, "(pop || (level < DEPTH))"),
      expectedHash: change.sha256,
    });
    const diff = await request("candidate_diff", { candidate });
    assert.equal(diff.total, 1);
    const repaired = await launch("directed-repair", "directed");
    assert.equal(repaired.ready, true);
    assert.equal(
      (
        await request("checks", {
          candidate,
          target: "directed",
          run: broken.run,
        })
      ).ready,
      false,
    );
    const fixed = await launch("fixed");
    assert.equal(fixed.ready, true);
    const reviewed = await request("workflow_plan", {
      ...fixture.plan,
      candidate,
      run: fixed.run,
    });
    assert.equal(
      (await follow(reviewed.stages[0].reviewActions[0])).ready,
      true,
    );
    assert.equal((await revision(project)).id, record.fixture);
    assert.equal((await revision(join(root, "other"))).id, record.fixture);
    assert.equal(
      (await request("job_status", { candidate: parent, requestId: "fixed" }))
        .state,
      "unknown",
    );
    record.ids = {
      first: job.id,
      firstRun: recovered.run,
      broken: broken.run,
      repaired: repaired.run,
      wave: wave.id,
      waveSha256: wave.sha256,
      fixed: fixed.run,
      parent,
      candidate,
    };
    record.outcomes = {
      ready: true,
      recovered: true,
      staleBlocked: true,
      witness: fixture.witness,
      repair: true,
    };
    if (values.digital) {
      const proof = await launch("eqy", "digital");
      assert.equal(proof.ready, true, JSON.stringify(proof.diagnostics));
      record.ids.equivalence = proof.run;
      record.outcomes.netlistAndEquivalence = true;
    }
    if (out) {
      // Collect the verified closure only after all client-side assertions.
      const store = new Store(await candidateRoot(project, candidate));
      for (const key of ["broken", "repaired", "fixed", "equivalence"]) {
        if (record.ids[key])
          await exportEvidence(store, record.ids[key], join(out, mode, key), {
            maxBytes: 256 * 1048576,
          });
      }
    }
    // Synthetic command lives only in the newly created public test root.
    const policy = JSON.parse(
      await readFile(join(repo, "test/fixtures/harness/recovery.json")),
    );
    const make = (ms) => ({
      adapter: "command",
      inputs: policy.inputs,
      options: {
        command: process.execPath,
        args: [
          "-e",
          "setTimeout(()=>process.exit(require('node:fs').readFileSync('source.txt','utf8')==='before'?0:1)," +
            policy.delayMs +
            ")",
        ],
      },
      timeoutMs: ms,
    });
    const command = {
      format: "chipsim-design",
      version: 1,
      id: "recovery",
      tasks: { slow: make(10000), short: make(policy.timeoutMs) },
      targets: {
        slow: { tasks: ["slow"], requiredChecks: ["slow:execution"] },
        short: { tasks: ["short"], requiredChecks: ["short:execution"] },
      },
    };
    const manifest = await request("file_read", {
      candidate,
      path: "chipsim.design.json",
    });
    await request("file_write", {
      candidate,
      path: "source.txt",
      text: policy.expected,
      expectedHash: null,
    });
    await request("file_write", {
      candidate,
      path: manifest.path,
      text: JSON.stringify(command),
      expectedHash: manifest.sha256,
    });
    const timed = await launch("timeout", "short");
    assert.equal(timed.guidance.category, "timeout");
    const slow = (requestId) =>
      request("job_start", {
        candidate,
        target: "slow",
        requestId,
        reuse: false,
      });
    const cancelled = await slow("cancel");
    await request("job_cancel", { candidate, job: cancelled.id });
    assert.equal((await wait(cancelled.id, candidate)).state, "cancelled");
    const crash = await slow("interrupt");
    let active;
    for (let i = 0; i < 50; i++) {
      active = await request("job_status", { candidate, job: crash.id });
      if (active.tasks?.slow?.state === "running") break;
      await new Promise((r) => setTimeout(r, 40));
    }
    assert.equal(active.tasks?.slow?.state, "running");
    assert.equal(
      active.project,
      join(project, ".chipsim", "candidates", candidate, "project"),
    );
    assert.ok(Number.isInteger(active.owner.pid) && active.owner.pid > 1);
    process.kill(active.owner.pid, "SIGKILL");
    const interrupted = await wait(crash.id, candidate);
    assert.equal(interrupted.guidance.category, "interrupted");
    const source = await request("file_read", {
      candidate,
      path: "source.txt",
    });
    await request("file_write", {
      candidate,
      path: source.path,
      text: "edited",
      expectedHash: source.sha256,
    });
    const retry = await follow(
      interrupted.guidance.nextActions.find((a) => a.tool === "job_retry"),
    );
    assert.equal(retry.generation, 2);
    const old = await wait(crash.id, candidate);
    assert.equal(old.ready, true);
    assert.equal(old.snapshot, crash.snapshot);
    const current = await request("checks", {
      candidate,
      run: old.run,
      target: "slow",
    });
    assert.equal(current.ready, false);
    assert.equal(current.required[0].verdict, "stale");
    Object.assign(record.outcomes, {
      timeout: true,
      cancelled: true,
      interrupted: true,
      staleReceipt: true,
    });
  } finally {
    await client.close?.();
  }
}
async function revisionForHarness() {
  const files = execFileSync(
    "git",
    [
      "ls-files",
      "--cached",
      "--others",
      "--exclude-standard",
      "-z",
      "--",
      "src",
      "extensions",
      "test/fixtures/harness",
      "scripts/test-harness.mjs",
    ],
    { cwd: repo, encoding: "utf8" },
  )
    .split("\0")
    .filter(Boolean)
    .sort();
  const digest = createHash("sha256");
  for (const path of files)
    digest
      .update(path + "\0")
      .update(await readFile(join(repo, path)))
      .update("\0");
  return digest.digest("hex");
}
const tree = await revisionForHarness();
const records = [];
for (const mode of [
  "cli",
  "cli-workspace",
  ...(values.cli ? [] : ["mcp", "mcp-workspace", "prime", "pi"]),
]) {
  if (values.only && mode !== values.only) continue;
  const r = { mode, events: [] };
  records.push(r);
  if (["prime", "pi"].includes(mode) && !values[mode]) {
    r.skip = "supply --" + mode + " PACKAGE";
    continue;
  }
  const root = await mkdtemp(join(tmpdir(), "chipsim-harness-"));
  try {
    await exercise(mode, root, r);
    r.pass = true;
  } catch (e) {
    r.error = e.message.slice(0, 500);
    r.pass = false;
    process.exitCode = 1;
    console.error(mode, r.error);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  if (out)
    await writeFile(join(out, mode + ".json"), JSON.stringify(r, null, 2), {
      mode: 0o600,
    });
}
assert.ok(records.length, "No selected interface");
const completed = records.filter((r) => r.pass);
for (const entry of completed) {
  assert.equal(entry.fixture, completed[0].fixture);
  assert.deepEqual(entry.outcomes, completed[0].outcomes);
}
assert.equal(
  await revisionForHarness(),
  tree,
  "Harness sources changed during the run",
);
const summary = {
  version: 1,
  scope: values.probe ? "validation" : values.digital ? "digital" : "recovery",
  tree,
  revision: execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repo,
    encoding: "utf8",
  }).trim(),
  fixture: hash(fixture),
  clients: records.map(({ events, error, ids, ...r }) => ({
    ...r,
    calls: events.length,
    firstDivergence: error ? events.length : null,
  })),
};
if (out)
  await writeFile(join(out, "summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
