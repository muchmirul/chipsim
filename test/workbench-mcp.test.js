import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  rm,
  readdir,
  readFile,
  writeFile,
  realpath,
  cp,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
const enabled = process.env.CHIPSIM_TEST_MCP === "1";
const cli = new URL("../scripts/chipsim.mjs", import.meta.url).pathname;
async function connect(root, t, mode = "--project") {
  const { Client } =
    await import("../extensions/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js");
  const { StdioClientTransport } =
    await import("../extensions/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [cli, "mcp", mode, root],
    stderr: "pipe",
    env: { ...process.env },
  });
  const client = new Client(
    { name: "chipsim-acceptance", version: "1.0.0" },
    { capabilities: {} },
  );
  let stderr = "";
  transport.stderr?.on("data", (chunk) => (stderr += chunk));
  await client.connect(transport);
  t.after(() => client.close());
  const raw = async (name, args = {}) =>
    (await client.callTool({ name: "chipsim_" + name, arguments: args }))
      .structuredContent;
  const call = async (name, args = {}) => {
    const result = await raw(name, args);
    assert.equal(result?.ok, true, JSON.stringify(result) + "\n" + stderr);
    return result.result;
  };
  return { client, raw, call };
}
test(
  "official SDK: frozen source preflight rejects the wrong server without rebinding",
  { skip: !enabled },
  async (t) => {
    const fixture = await realpath(
      await mkdtemp(join(tmpdir(), "chipsim-mcp-fixture-")),
    );
    const frozen = await realpath(
      await mkdtemp(join(tmpdir(), "chipsim-mcp-frozen-")),
    );
    t.after(() =>
      Promise.all(
        [fixture, frozen].map((path) =>
          rm(path, { recursive: true, force: true }),
        ),
      ),
    );
    const contents = "module frozen; endmodule\n";
    await writeFile(join(fixture, "top.sv"), "module fixture; endmodule\n");
    await writeFile(join(frozen, "top.sv"), contents);
    const expectedFiles = [
      {
        path: "top.sv",
        sha256: createHash("sha256").update(contents).digest("hex"),
      },
    ];
    const wrong = await connect(fixture, t);
    const correct = await connect(frozen, t);
    const { tools } = await correct.client.listTools();
    const contract = tools.find(
      (tool) => tool.name === "chipsim_project_preflight",
    );
    assert.equal(contract.annotations.readOnlyHint, true);
    assert.equal(contract.inputSchema.properties.expectedFiles.maxItems, 64);
    const { serverVersion, toolInventorySha256 } =
      await correct.call("project");
    const { text } = await correct.call("resource_read", {
      uri: "chipsim://guide/workbench",
    });
    assert.ok(
      text.includes(
        `ChipSim \`${serverVersion}\` with **${tools.length} MCP tools**`,
      ),
    );
    assert.ok(text.includes(toolInventorySha256));

    const args = { expectedRoot: frozen, expectedFiles };
    const rejected = await wrong.client.callTool({
      name: contract.name,
      arguments: args,
    });
    assert.equal(rejected.isError, true);
    assert.equal(
      rejected.structuredContent.error.code,
      "PROJECT_ROOT_MISMATCH",
    );
    assert.equal((await wrong.call("project")).root, fixture);
    assert.equal(
      (await correct.call("project_preflight", args)).files[0].status,
      "match",
    );
    assert.deepEqual(await readdir(fixture), ["top.sv"]);
    assert.deepEqual(await readdir(frozen), ["top.sv"]);
  },
);

async function finish(call, id) {
  for (let i = 0; i < 60; i++) {
    const job = await call("job_status", { job: id, waitMs: 1000 });
    if (["completed", "failed", "cancelled", "interrupted"].includes(job.state))
      return job;
  }
  throw new Error("Job did not finish");
}

test(
  "official SDK: MCP-only create, failure inspection, repair, immutable retry, two programs and native synthesis",
  { skip: !enabled, timeout: 180000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "chipsim-mcp-hdl-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { call, raw, client } = await connect(root, t);
    assert.match(
      (await call("resource_read", { uri: "chipsim://guide/connections" }))
        .text,
      /Connect an agent/,
    );
    assert.equal(
      (await raw("resource_read", { uri: "file:///etc/passwd" })).ok,
      false,
    );
    const listed = await client.listTools();
    assert.ok(listed.tools.length >= 20);
    assert.ok(listed.tools.every((t) => t.inputSchema && t.outputSchema));
    assert.match(
      (await client.readResource({ uri: "chipsim://guide/workbench" }))
        .contents[0].text,
      /Agent loop/,
    );
    const inventory = (await client.listResources()).resources;
    for (const [uri, section] of [
      ["chipsim://guide/evolution", /Score a candidate over MCP/],
      [
        "chipsim://guide/evolution-objectives",
        /Persistent search and legacy runner/,
      ],
    ]) {
      assert.ok(inventory.some((r) => r.uri === uri));
      const { text } = await call("resource_read", { uri });
      assert.match(text, section);
      assert.equal((await client.readResource({ uri })).contents[0].text, text);
    }
    const resources = inventory.filter((r) =>
      r.uri.startsWith("chipsim://examples/programmable/"),
    );
    assert.equal(resources.length, 10);
    assert.ok(resources.some((r) => r.name.endsWith("README.md")));
    for (const resource of inventory.filter((r) =>
      r.uri.startsWith("chipsim://docs/"),
    ))
      assert.ok(
        (await client.readResource({ uri: resource.uri })).contents[0].text
          .length > 100,
      );
    assert.match(
      (await client.readResource({ uri: "chipsim://guide/connections" }))
        .contents[0].text,
      /Connect an agent/,
    );
    for (const resource of resources)
      await call("file_write", {
        path: resource.uri.split("/").at(-1),
        text: (await client.readResource({ uri: resource.uri })).contents[0]
          .text,
        expectedHash: null,
      });
    const hardware = await call("file_read", { path: "engine.sv" });
    const broken = await call("file_write", {
      path: "engine.sv",
      text: hardware.text.replace("value + instruction", "value - instruction"),
      expectedHash: hardware.sha256,
    });
    await call("validate", { target: "simulation" });
    const other = await connect(root, t);
    const [a, b] = await Promise.all([
      call("job_start", { target: "simulation", requestId: "broken" }),
      other.call("job_start", { target: "simulation", requestId: "broken" }),
    ]);
    assert.equal(a.id, b.id);
    assert.ok(a.deduplicated || b.deduplicated);
    await client.close();
    const fresh = await connect(root, t);
    assert.equal(
      (
        await fresh.call("job_start", {
          target: "simulation",
          requestId: "broken",
        })
      ).id,
      a.id,
    );
    const failed = await finish(fresh.call, a.id);
    assert.equal(failed.state, "failed");
    assert.equal(
      (await fresh.call("checks", { target: "simulation" })).ready,
      false,
    );
    assert.equal(
      (
        await fresh.raw("job_start", {
          target: "synthesis",
          requestId: "broken",
        })
      ).error.code,
      "REQUEST_CONFLICT",
    );
    const artifacts = await fresh.call("artifacts", { run: failed.run });
    const debug = artifacts.items.find((a) => a.kind === "hdl-debug");
    assert.ok(debug, JSON.stringify(artifacts));
    const graph = await fresh.call("hardware", {
      artifact: debug.id,
      query: "value",
    });
    assert.ok(graph.items.length);
    const object = graph.items.find((o) => o.observed);
    assert.ok(object);
    const trace = await fresh.call("trace", {
      artifact: debug.id,
      object: object.id,
      limit: 5,
    });
    assert.ok(trace.items.length);
    assert.ok(object.source);
    const source = await fresh.call("source", {
      artifact: debug.id,
      source: object.source.file,
    });
    assert.ok(source.text.includes("module"));
    const screen = await fresh.call("snapshot", {
      artifact: debug.id,
      object: object.id,
      columns: 80,
      rows: 24,
    });
    assert.match(screen.text, /SCHEMATIC/);
    await fresh.call("file_write", {
      path: "engine.sv",
      text: hardware.text,
      expectedHash: broken.sha256,
    });
    const success = await fresh.call("job_start", {
      target: "simulation",
      requestId: "fixed",
    });
    const done = await finish(fresh.call, success.id);
    assert.equal(done.state, "completed", JSON.stringify(done));
    assert.equal(
      (await fresh.call("checks", { target: "simulation" })).ready,
      true,
    );
    const image = await fresh.call("file_read", { path: "program.json" }),
      second = await fresh.call("file_read", { path: "second-program.json" });
    await fresh.call("file_write", {
      path: "program.json",
      text: second.text,
      expectedHash: image.sha256,
    });
    assert.equal(
      (await fresh.call("checks", { target: "simulation" })).ready,
      false,
    );
    const secondJob = await fresh.call("job_start", {
      target: "simulation",
      requestId: "second",
    });
    const secondDone = await finish(fresh.call, secondJob.id);
    assert.equal(secondDone.state, "completed");
    assert.equal(
      (await fresh.call("file_read", { path: "engine.sv" })).sha256,
      hardware.sha256,
    );
    const comparison = await fresh.call("compare", {
      left: done.run,
      right: secondDone.run,
    });
    assert.ok(comparison.artifacts.some((a) => a.change === "changed"));
    assert.equal(comparison.roles.hardware.identical, true);
    assert.equal(comparison.roles.program.identical, false);
    assert.equal(comparison.roles.tests.identical, true);
    const invalid = JSON.parse(second.text);
    invalid.instructions[0].value = 100;
    const secondImage = await fresh.call("file_read", { path: "program.json" });
    await fresh.call("file_write", {
      path: "program.json",
      text: JSON.stringify(invalid),
      expectedHash: secondImage.sha256,
    });
    const invalidJob = await fresh.call("job_start", {
      target: "simulation",
      requestId: "invalid",
    });
    const invalidDone = await finish(fresh.call, invalidJob.id);
    assert.equal(invalidDone.state, "failed");
    assert.equal(
      (await fresh.call("file_read", { path: "engine.sv" })).sha256,
      hardware.sha256,
    );
    const retried = await fresh.call("job_retry", { job: success.id });
    assert.equal(retried.snapshot, success.snapshot);
    assert.equal((await finish(fresh.call, retried.id)).state, "completed");
    const synthesis = await fresh.call("job_start", {
      target: "synthesis",
      requestId: "synthesis",
    });
    const synthesized = await finish(fresh.call, synthesis.id);
    assert.equal(synthesized.state, "completed");
    const netlist = (
      await fresh.call("artifacts", { run: synthesized.run })
    ).items.find((a) => a.path === "netlist.json");
    assert.ok(netlist);
    assert.equal(
      (await fresh.call("hardware", { artifact: netlist.id })).abstraction,
      "synthesized-module-definitions",
    );
    const bundle = await fresh.call("export", {
      id: done.run,
      destination: "release",
    });
    assert.ok(bundle.objects > 0);
    assert.equal(
      (await fresh.raw("file_read", { path: "../../etc/passwd" })).ok,
      false,
    );
  },
);

test(
  "official SDK: separate roots, candidate jobs, bounded waits and explicit cancellation",
  { skip: !enabled, timeout: 30000 },
  async (t) => {
    const roots = await Promise.all(
      [1, 2].map(() => mkdtemp(join(tmpdir(), "chipsim-mcp-isolation-"))),
    );
    t.after(() =>
      Promise.all(
        roots.map((root) => rm(root, { recursive: true, force: true })),
      ),
    );
    const a = await connect(roots[0], t),
      b = await connect(roots[1], t);
    for (const [client, name] of [
      [a, "first"],
      [b, "second"],
    ])
      await client.call("file_write", {
        path: "identity.txt",
        text: name,
        expectedHash: null,
      });
    assert.equal(
      (await a.call("file_read", { path: "identity.txt" })).text,
      "first",
    );
    assert.equal(
      (await b.call("file_read", { path: "identity.txt" })).text,
      "second",
    );
    const config = {
      format: "chipsim-design",
      version: 1,
      id: "cancel",
      tasks: {
        wait: {
          adapter: "command",
          inputs: ["wait.mjs"],
          options: { command: process.execPath, args: ["wait.mjs"] },
        },
      },
      targets: {
        wait: { tasks: ["wait"], requiredChecks: ["wait:execution"] },
      },
    };
    for (const [path, text] of [
      ["chipsim.design.json", JSON.stringify(config)],
      [
        "chipsim.lock.json",
        JSON.stringify({
          format: "chipsim-lock",
          version: 1,
          dependencies: [],
        }),
      ],
      ["wait.mjs", 'setTimeout(()=>console.log("finished"),20000)'],
    ])
      await a.call("file_write", { path, text, expectedHash: null });
    const candidate = await a.call("candidate_create", {
      label: "cancel test",
    });
    const started = await a.call("job_start", {
      candidate: candidate.id,
      target: "wait",
      requestId: "cancel",
    });
    const waiting = await a.call("job_status", {
      candidate: candidate.id,
      job: started.id,
      waitMs: 50,
    });
    assert.equal(waiting.waitingStopped, true);
    assert.equal((await b.raw("job_status", { job: started.id })).ok, false);
    await a.call("job_cancel", { candidate: candidate.id, job: started.id });
    const done = await finish(
      (name, args) => a.call(name, { ...args, candidate: candidate.id }),
      started.id,
    );
    assert.equal(done.state, "cancelled");
  },
);

test(
  "official SDK: nested HDL freshness and accepted requests survive invalid live drafts",
  { skip: !enabled, timeout: 30000 },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "chipsim-mcp-nested-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { call, raw } = await connect(root, t);
    const text =
      "module top; reg clk=0; always #1 clk=~clk; initial #5 $finish; endmodule\n";
    const config = {
      format: "chipsim-design",
      version: 1,
      id: "nested",
      tasks: {
        simulate: {
          adapter: "hdl",
          options: { project: "sim/run.json" },
          outputs: [{ path: "out/debug.json", kind: "hdl-debug" }],
        },
      },
      targets: {
        simulation: {
          tasks: ["simulate"],
          requiredChecks: ["simulate:simulation"],
        },
      },
    };
    const files = {
      "top.sv": text,
      "sim/top.sv": text,
      "sim/run.json": JSON.stringify({
        format: "chipsim-hdl-project",
        version: 1,
        language: "verilog",
        top: "top",
        sources: ["top.sv"],
        waveform: "trace.vcd",
        timeoutMs: 2000,
      }),
      "chipsim.design.json": JSON.stringify(config),
      "chipsim.lock.json": JSON.stringify({
        format: "chipsim-lock",
        version: 1,
        dependencies: [],
      }),
    };
    for (const [path, text] of Object.entries(files))
      await call("file_write", { path, text, expectedHash: null });
    const args = { target: "simulation", requestId: "nested" };
    const job = await call("job_start", args),
      done = await finish(call, job.id);
    assert.equal(done.state, "completed", JSON.stringify(done));
    const artifact = (await call("artifacts", { run: done.run })).items.find(
      (a) => a.path === "out/debug.json",
    );
    const graph = await call("hardware", {
      artifact: artifact.id,
      query: "clk",
    });
    const object = graph.items.find((o) => o.observed && o.source);
    assert.ok(object);
    const sourceArgs = { artifact: artifact.id, source: object.source.file };
    const source = await call("source", sourceArgs);
    assert.equal(source.currentPath, "sim/top.sv");
    assert.equal(source.stale, false);
    const current = await call("file_read", { path: "sim/top.sv" });
    await call("file_write", {
      path: "sim/top.sv",
      text: text + "// actual nested source changed\n",
      expectedHash: current.sha256,
    });
    const manifest = await call("file_read", { path: "chipsim.design.json" });
    await call("file_write", {
      path: "chipsim.design.json",
      text: "{ unfinished draft",
      expectedHash: manifest.sha256,
    });
    const changed = await call("source", sourceArgs);
    assert.equal(changed.currentPath, "sim/top.sv");
    assert.equal(changed.stale, true);
    assert.equal(changed.text, text);
    const replay = await call("job_start", args);
    assert.equal(replay.id, job.id);
    assert.equal(replay.run, done.run);
    assert.equal(replay.deduplicated, true);
    assert.equal(
      (await raw("job_start", { ...args, reuse: false })).error.code,
      "REQUEST_CONFLICT",
    );
    assert.equal(
      (await raw("job_start", { ...args, requestId: "new" })).ok,
      false,
    );
  },
);

test(
  "stdio candidate selectors, durable handoff and conflict detection",
  { skip: !enabled },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "chipsim-candidate-sdk-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const a = await connect(root, t),
      b = await connect(root, t);
    const original = await a.call("file_write", {
      path: "design.v",
      text: "root",
      expectedHash: null,
    });
    const created = await a.call("candidate_create", {
      label: "one",
      requestId: "create",
    });
    const candidate = created.id;
    const edited = await b.call("file_write", {
      candidate,
      path: "design.v",
      text: "candidate",
      expectedHash: original.sha256,
    });
    assert.equal(
      (await b.call("candidate_create", { label: "one", requestId: "create" }))
        .id,
      candidate,
    );
    assert.equal(
      (await b.call("candidate_list", { requestId: "create" })).items[0].id,
      candidate,
    );
    const uri = "chipsim://project/files/design.v";
    assert.equal(
      JSON.parse((await b.call("resource_read", { candidate, uri })).text)
        .result.sha256,
      edited.sha256,
    );
    const child = (
      await b.call("candidate_create", { candidate, label: "child" })
    ).id;
    assert.equal(
      (await b.call("file_read", { candidate: child, path: "design.v" }))
        .sha256,
      edited.sha256,
    );
    assert.equal(
      (
        await a.raw("resource_read", {
          candidate,
          uri: uri + "?candidate=" + child,
        })
      ).error.code,
      "CANDIDATE_CONFLICT",
    );
    const delta = await b.call("candidate_diff", { candidate });
    assert.equal(delta.items[0].before.sha256, original.sha256);
    const changed = await a.call("file_write", {
      path: "design.v",
      text: "other",
      expectedHash: original.sha256,
    });
    const apply = {
      candidate,
      expectedRevision: delta.baseRevision,
      expectedCandidateRevision: delta.revision,
    };
    assert.equal(
      (await b.raw("candidate_apply", apply)).error.code,
      "EDIT_CONFLICT",
    );
    await a.call("file_write", {
      path: "design.v",
      text: "root",
      expectedHash: changed.sha256,
    });
    assert.equal(
      (await b.call("candidate_apply", apply)).revision,
      delta.revision,
    );
    assert.equal(
      (await a.call("file_read", { path: "design.v" })).sha256,
      edited.sha256,
    );
  },
);

test(
  "tools-only benchmark baseline is readable and can be run without authoring RTL",
  { skip: !enabled || process.env.CHIPSIM_TEST_BENCHMARK !== "1" },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "chipsim-baseline-sdk-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const { client, call } = await connect(root, t);
    const { resourceTemplates } = await client.listResourceTemplates();
    assert.ok(
      resourceTemplates.some(
        (template) =>
          template.uriTemplate ===
          "chipsim://project/benchmark-baseline/{context}{?candidate}",
      ),
    );
    const prepared = await call("benchmark_prepare", { benchmark: "counter" });
    const { text } = await call("resource_read", {
      uri: prepared.candidateResource,
    });
    const { createHash } = await import("node:crypto");
    assert.equal(
      createHash("sha256").update(text).digest("hex"),
      prepared.candidateHash,
    );
    const job = await call("benchmark_start", {
      context: prepared.context,
      candidateHash: prepared.candidateHash,
      content: text,
      requestId: "baseline",
    });
    assert.equal((await finish(call, job.id)).state, "completed");
    assert.equal(
      (await call("benchmark_result", { job: job.id })).accepted,
      false, // The built-in counter is a deliberately failing starting candidate.
    );
  },
);

test(
  "official SDK: workspace selects each project and scopes resources and requests",
  { skip: !enabled },
  async (t) => {
    const root = await realpath(
      await mkdtemp(join(tmpdir(), "chipsim-mcp-workspace-")),
    );
    t.after(() => rm(root, { recursive: true, force: true }));
    const alpha = join(root, "alpha"),
      beta = join(root, "beta");
    const config = join(root, "workspace.json");
    const fixture = new URL(
      "../examples/workbench/programmable/",
      import.meta.url,
    );
    await Promise.all([
      cp(fixture, alpha, { recursive: true }),
      cp(fixture, beta, { recursive: true }),
    ]);
    await writeFile(
      config,
      JSON.stringify({
        format: "chipsim-workspace",
        version: 1,
        roots: ["."],
        projects: { alpha: "alpha", beta: "beta" },
      }),
    );
    const { client, raw, call } = await connect(config, t, "--workspace");
    const workspace = await call("workspace_projects");
    assert.deepEqual(workspace.projects, [
      { project: "alpha", root: alpha },
      { project: "beta", root: beta },
    ]);
    const catalog = await call("repository_catalog", { query: "iverilog" });
    assert.equal(catalog.tools[0].name, "Icarus Verilog");
    assert.ok(catalog.adapters.includes("mcp-stdio"));
    const scan = await call("workspace_scan", { root: 0 });
    assert.deepEqual(
      scan.items.map(({ root }) => root),
      [alpha, beta],
    );
    assert.equal((await raw("project")).ok, false);
    assert.equal((await raw("project", { project: "../beta" })).ok, false);
    assert.equal(
      (await call("project", { project: "alpha" })).toolInventorySha256,
      workspace.toolInventorySha256,
    );
    assert.equal((await call("project", { project: "beta" })).root, beta);
    const before = await call("file_read", {
      project: "alpha",
      path: "program.json",
    });
    await call("file_write", {
      project: "alpha",
      path: "program.json",
      expectedHash: before.sha256,
      text: before.text + "\n",
    });
    const res = await client.readResource({ uri: before.resource });
    assert.equal(
      JSON.parse(res.contents[0].text).result.text,
      before.text + "\n",
    );
    assert.equal(
      (await call("file_read", { project: "beta", path: "program.json" }))
        .sha256,
      before.sha256,
    );
    assert.equal(
      (await raw("resource_read", { project: "beta", uri: before.resource }))
        .error.code,
      "PROJECT_CONFLICT",
    );
    for (const project of ["alpha", "beta"]) {
      const manifest = await call("file_read", {
        project,
        path: "chipsim.design.json",
      });
      const design = JSON.parse(manifest.text);
      design.targets.image = {
        tasks: ["image"],
        requiredChecks: ["image:program-validation"],
      };
      await call("file_write", {
        project,
        path: "chipsim.design.json",
        expectedHash: manifest.sha256,
        text: JSON.stringify(design),
      });
    }
    const start = (project) =>
      call("job_start", { project, target: "image", requestId: "shared-id" });
    const first = await start("alpha"),
      second = await start("beta");
    assert.notEqual(first.id, second.id);
    for (const [project, job] of [
      ["alpha", first],
      ["beta", second],
    ]) {
      const finished = await finish(
        (tool, args) => call(tool, { project, ...args }),
        job.id,
      );
      assert.equal(finished.state, "completed");
      const replay = await call("job_status", {
        project,
        requestId: "shared-id",
      });
      assert.equal(replay.id, job.id);
      const progress = await call("workflow_progress", { project });
      assert.equal(progress.freshness, "not-evaluated");
      assert.deepEqual(
        progress.jobs.map(({ id }) => id),
        [job.id],
      );
    }
  },
);

test(
  "official SDK: acceptance requires both programs on the reviewed hardware",
  {
    skip: !enabled,
    timeout: 60000,
  },
  async (t) => {
    const root = await mkdtemp(join(tmpdir(), "chipsim-mcp-xor-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    await cp(
      new URL("../examples/workbench/programmable/", import.meta.url),
      root,
      { recursive: true },
    );
    const { call } = await connect(root, t);
    const engine = await call("file_read", { path: "engine.sv" });
    const update = (text, expectedHash) =>
      call("file_write", { path: "engine.sv", text, expectedHash });
    const broken = await update(
      engine.text.replace("value ^ instruction[3:0]", "value"),
      engine.sha256,
    );
    const run = async (target, requestId, reviewed = false) => {
      const plan = reviewed && (await call("plan", { target }));
      const job = await call("job_start", {
        target,
        requestId,
        ...(plan ? { expectedPlan: plan.plan } : {}),
      });
      return finish(call, job.id);
    };
    assert.equal((await run("simulation", "quick-add")).ready, true);
    assert.equal((await call("project_acceptance")).ready, false);
    const failed = await run("acceptance", "broken-xor", true);
    assert.equal(failed.state, "failed");
    assert.equal(
      (await call("project_acceptance", { run: failed.run })).ready,
      false,
    );
    await update(engine.text, broken.sha256);
    const unreviewed = await run("acceptance", "quick-both");
    assert.equal(unreviewed.ready, true);
    assert.equal(
      (await call("project_acceptance", { run: unreviewed.run })).ready,
      false,
    );
    const accepted = await run("acceptance", "reviewed-both", true);
    const status = await call("project_acceptance", { run: accepted.run });
    assert.equal(status.ready, true, JSON.stringify(status));
    assert.deepEqual(status.coverage.covered, ["FIXED-HARDWARE-TWO-PROGRAMS"]);
    const research = (mode) =>
      JSON.stringify({
        format: "chipsim-standards",
        version: 1,
        profiles: [
          {
            id: "research",
            mode,
            requirements: {
              "experiment-verification": ["FIXED-HARDWARE-TWO-PROGRAMS"],
            },
          },
        ],
      });
    const standards = await call("file_write", {
      path: "chipsim.standards.json",
      text: research("advisory"),
      expectedHash: null,
    });
    const advised = await run("acceptance", "advisory", true);
    const advisory = await call("project_acceptance", { run: advised.run });
    assert.equal(advisory.ready, true);
    assert.equal(
      advisory.standards.assessments[0].checks[0].status,
      "unmapped",
    );
    await call("file_write", {
      path: "chipsim.standards.json",
      text: research("enforced"),
      expectedHash: standards.sha256,
    });
    assert.equal(
      (await call("project_acceptance", { run: advised.run })).ready,
      false,
    );
    const enforced = await run("acceptance", "enforced", true);
    const required = await call("project_acceptance", { run: enforced.run });
    assert.equal(required.ready, false);
    assert.deepEqual(required.standards.blockers, ["research/reproducibility"]);
  },
);

test(
  "RISC-V core readiness: firmware binding, PicoRV32 IRQ, trace and disconnected wire",
  { skip: process.env.CHIPSIM_TEST_RISCV !== "1", timeout: 120000 },
  async (t) => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "chipsim-irq-")));
    t.after(() => rm(root, { recursive: true, force: true }));
    const soc = new URL("../examples/design/soc/", import.meta.url);
    const irq = new URL("./fixtures/riscv-irq/", import.meta.url);
    for (const file of ["chipsim.lock.json", "link.ld", "picorv32.v"])
      await cp(new URL(file, soc), join(root, file));
    for (const file of ["start.S", "soc_tb.sv"])
      await cp(new URL(file, irq), join(root, file));

    // Reuse the stock firmware -> HDL binding with a different peripheral.
    const manifest = async (file) =>
      JSON.parse(await readFile(new URL(file, soc), "utf8"));
    const design = await manifest("chipsim.design.json");
    design.tasks.firmware.inputs = ["start.S"];
    delete design.tasks.renode;
    delete design.targets.software;
    const sim = await manifest("sim.project.json");
    sim.sources = ["picorv32.v", "soc_tb.sv"];
    await writeFile(join(root, "chipsim.design.json"), JSON.stringify(design));
    await writeFile(join(root, "sim.project.json"), JSON.stringify(sim));

    const { call } = await connect(root, t);
    const target = "simulation";
    const run = async (requestId) => {
      const { id } = await call("job_start", { target, requestId });
      return finish(call, id);
    };
    const done = await run("connected");
    assert.equal(done.state, "completed", JSON.stringify(done));
    const checks = await call("checks", { target, run: done.run });
    assert.equal(checks.ready, true);
    const { items } = await call("artifacts", { run: done.run });
    for (const kind of ["firmware", "memory-image", "waveform"])
      assert.ok(
        items.some((a) => a.kind === kind && a.bytes > 0),
        kind,
      );
    const artifact = items.find((a) => a.kind === "waveform").id;
    const object = "soc_tb.pending";
    const trace = await call("trace", { artifact, object });
    assert.deepEqual(
      trace.items.map((e) => e.changes[object]),
      ["0", "1", "0"],
    );

    const path = "soc_tb.sv";
    const harness = await call("file_read", { path });
    assert.match(harness.text, /\.irq\(irq\)/);
    await call("file_write", {
      path,
      text: harness.text.replace(".irq(irq)", ".irq(32'b0)"),
      expectedHash: harness.sha256,
    });
    assert.equal((await call("checks", { target })).ready, false);
    const broken = await run("disconnected");
    assert.equal(broken.state, "failed");
    assert.equal(
      (await call("checks", { target, run: broken.run })).ready,
      false,
    );
    const logs = await call("job_logs", { job: broken.id });
    assert.match(logs.text, /IRQ timeout at phase 1/);
  },
);

test(
  "RISC-V extension: discover, run and inspect captured results over MCP",
  { skip: process.env.CHIPSIM_TEST_RISCV !== "1", timeout: 120000 },
  async (t) => {
    const { init } = await import("../extensions/riscv/project.mjs");
    const root = await mkdtemp(join(tmpdir(), "chipsim-processor-mcp-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const dir = join(root, "soc");
    await init(dir, { bus: "apb" });
    const { call } = await connect(dir, t);
    assert.match(
      (await call("resource_read", { uri: "chipsim://guide/riscv" })).text,
      /chipsim riscv init/,
    );
    for (const target of ["compare", "irq"]) {
      const { id } = await call("job_start", {
        target,
        requestId: "soc-" + target,
      });
      const done = await finish(call, id);
      assert.equal(done.state, "completed", JSON.stringify(done));
      assert.equal(
        (await call("checks", { target, run: done.run })).ready,
        true,
      );
      const { items } = await call("artifacts", { run: done.run, limit: 100 });
      const artifact = items.find((a) => a.kind === "riscv-trace").id;
      const chunk = await call("artifact_read", { artifact, limit: 65536 });
      assert.equal(chunk.nextOffset, null);
      const trace = JSON.parse(Buffer.from(chunk.data, "base64"));
      assert.equal(trace.instructions[0].pc, 0x10080);
      assert.equal(trace.interrupts.length, target === "irq" ? 2 : 0);
    }
  },
);
