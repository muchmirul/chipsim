import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, cp, readFile, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import * as counter from "./fixtures/manufacturing.mjs";
import { extraFixture } from "./fixtures/manufacturing-extra.mjs";
const fixtureName = process.env.CHIPSIM_MANUFACTURING_FIXTURE || "counter";
const fixture = fixtureName === "counter" ? counter : extraFixture(fixtureName);
const {
  manufacturingMetadata,
  cases,
  pilotAcceptance,
  counterRTL,
  counterTestbench,
} = fixture;
const mutation = fixture.mutation || ["count + 1", "count + 2"];
const enabled = process.env.CHIPSIM_TEST_MANUFACTURING === "1";
const cli =
  process.env.CHIPSIM_TEST_MANUFACTURING_CLI ||
  new URL("../scripts/chipsim.mjs", import.meta.url).pathname;
test(
  "official SDK: empty project and managed setup through native manufacturing archive retrieval",
  { skip: !enabled, timeout: 14400000 },
  async (t) => {
    const resume = process.env.CHIPSIM_TEST_MANUFACTURING_RESUME;
    const root = resume
      ? await realpath(resume)
      : await mkdtemp(join(tmpdir(), "chipsim-manufacturing-mcp-"));
    if (resume) {
      assert.equal(dirname(root), await realpath(tmpdir()));
      assert.match(basename(root), /^chipsim-manufacturing-mcp-[A-Za-z0-9]+$/);
    }
    const cache =
      process.env.CHIPSIM_MANUFACTURING_CACHE ||
      (await mkdtemp(join(tmpdir(), "chipsim-manufacturing-cache-")));
    console.log("Native MCP manufacturing evidence:", root, "cache:", cache);
    console.log("Native MCP server:", cli);
    const { Client } =
      await import("../extensions/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js");
    const { StdioClientTransport } =
      await import("../extensions/mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js");
    const connect = async (projectRoot = root) => {
      const client = new Client(
        { name: "chipsim-manufacturing-acceptance", version: "1" },
        { capabilities: {} },
      );
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [cli, "mcp", "--project", projectRoot],
          env: { ...process.env, CHIPSIM_MANUFACTURING_CACHE: cache },
          stderr: "pipe",
        }),
      );
      t.after(() => client.close());
      return client;
    };
    let client = await connect();
    const call = async (name, args = {}, target = client) => {
      const r = (
        await target
          .callTool({ name: "chipsim_" + name, arguments: args }, undefined, {
            timeout: 300000,
          })
          .catch((error) => {
            throw Error(name + ": " + error.message, { cause: error });
          })
      ).structuredContent;
      assert.equal(r.ok, true, JSON.stringify(r));
      return r.result;
    };
    const finish = async (job, target = client) => {
      for (;;) {
        const state = await call(
          "job_status",
          { job: job.id, waitMs: 10000 },
          target,
        );
        console.log(
          job.id,
          state.state,
          Object.keys(state.tasks || {}).join(","),
        );
        if (
          ["completed", "failed", "interrupted", "cancelled"].includes(
            state.state,
          )
        )
          return state;
      }
    };
    const profiles = await call("manufacturing_profiles");
    const profile = profiles.profiles[0].id;
    const update = async (path, text) => {
      const old = await call("file_read", { path });
      return call("file_write", { path, text, expectedHash: old.sha256 });
    };
    let raceDependency, failure, released, otherClient;
    if (resume) {
      failure = await call("job_status", { requestId: "broken" });
      released = await finish(
        await call("job_status", { requestId: "release" }),
      );
      assert.equal(failure.state, "failed");
      assert.ok(failure.diagnostics.some((d) => d.category === "assertion"));
      assert.equal(released.reviewedPlan, released.plan);
      assert.ok(released.reviewedPlan);
      const snapshot = (await call("evidence", { id: released.snapshot }))
        .record;
      const identity = (await call("project")).runtime;
      assert.deepEqual(snapshot.runtime, identity);
      for (const [path, expected] of [
        ["src/project.v", counterRTL],
        ["test/tb.sv", counterTestbench],
      ]) {
        assert.equal(
          snapshot.inputs.find((file) => file.path === path)?.sha256,
          createHash("sha256").update(expected).digest("hex"),
        );
      }
      assert.deepEqual(
        JSON.parse(
          (await call("file_read", { path: "chipsim.design.json" })).text,
        ),
        snapshot.config,
      );
      raceDependency = snapshot.lock.dependencies.find(({ path }) =>
        basename(path).startsWith("chipsim-native-race-dependency-"),
      )?.path;
    } else {
      const initial = await call("workflow_plan", { goal: "tapeout", profile });
      assert.ok(
        initial.nextActions.some(
          (action) => action.tool === "chipsim_environment_setup",
        ),
      );
      const setup = await call("environment_setup", {
        profile,
        requestId: "setup",
      });
      const otherRoot = await mkdtemp(
        join(tmpdir(), "chipsim-manufacturing-concurrent-"),
      );
      otherClient = await connect(otherRoot);
      const waitingSetup = await call(
        "environment_setup",
        { profile, requestId: "parallel-setup" },
        otherClient,
      );
      await call(
        "job_status",
        { job: waitingSetup.id, waitMs: 1000 },
        otherClient,
      );
      await call("job_cancel", { job: waitingSetup.id }, otherClient);
      const cancelledSetup = await finish(waitingSetup, otherClient);
      if (cancelledSetup.state === "failed") {
        const log = await call(
          "job_logs",
          { job: waitingSetup.id },
          otherClient,
        );
        assert.fail("Concurrent setup failed before cancellation: " + log.text);
      }
      assert.equal(cancelledSetup.state, "cancelled");
      await client.close();
      client = await connect();
      assert.equal(
        (await call("environment_setup", { profile, requestId: "setup" })).id,
        setup.id,
      );
      const environment = await finish(setup);
      assert.equal(environment.state, "completed", JSON.stringify(environment));
      await call("project_bootstrap", {
        profile,
        environment: environment.run,
        metadata: manufacturingMetadata,
      });
      if (
        process.env.CHIPSIM_TEST_MANUFACTURING_RACES === "1" &&
        fixtureName === "counter"
      ) {
        const { dependencyIdentity } = await import("../src/design/project.js");
        raceDependency = await mkdtemp(
          join(tmpdir(), "chipsim-native-race-dependency-"),
        );
        await writeFile(join(raceDependency, "data"), "original");
        const lock = JSON.parse(
          (await call("file_read", { path: "chipsim.lock.json" })).text,
        );
        lock.dependencies.push({
          path: raceDependency,
          sha256: await dependencyIdentity(raceDependency),
        });
        await update("chipsim.lock.json", JSON.stringify(lock));
      }
      await update("acceptance.json", JSON.stringify({ cases }));
      await update("test/tb.sv", counterTestbench);
      await update("src/project.v", counterRTL.replace(...mutation));
      failure = await finish(
        await call("job_start", { target: "simulation", requestId: "broken" }),
      );
      assert.equal(failure.state, "failed");
      assert.equal(
        (await call("checks", { target: "simulation" })).ready,
        false,
      );
      const logs = await call("job_logs", { job: failure.id });
      assert.match(
        logs.text,
        new RegExp(fixture.failurePattern || "counter/wrap failed"),
      );
      assert.ok(failure.diagnostics.some((d) => d.category === "assertion"));
      if (process.env.CHIPSIM_TEST_LEANHARDWARE === "1") {
        const { attachLeanProfile } =
          await import("../src/leanhardware/profile.js");
        const directory = "formal/lean";
        await cp(
          new URL(
            "../examples/leanhardware/" + fixtureName + "/",
            import.meta.url,
          ),
          join(root, directory),
          { recursive: true },
        );
        const requirements = JSON.parse(
          await readFile(join(root, directory, "requirements.json")),
        );
        const design = JSON.parse(
          (await call("file_read", { path: "chipsim.design.json" })).text,
        );
        const acceptance = structuredClone(pilotAcceptance);
        attachLeanProfile(design, acceptance, { ...requirements, directory });
        await update("chipsim.design.json", JSON.stringify(design));
        await update("acceptance.json", JSON.stringify(acceptance));
        const negative = await finish(
          await call("job_start", {
            target: "proof",
            requestId: "defective-proof",
          }),
        );
        assert.equal(negative.state, "failed");
        const checks = await call("checks", {
          target: "proof",
          run: negative.run,
        });
        assert.ok(
          checks.checks.some(
            (c) =>
              c.name === "lean-refinement" &&
              c.context?.status === "unproved" &&
              c.context?.phase === "Proof",
          ),
          "The defect must fail a proof on imported RTL: " +
            JSON.stringify(checks),
        );
      }
      await update("src/project.v", counterRTL);
      if (
        process.env.CHIPSIM_TEST_LEANHARDWARE === "1" &&
        fixtureName === "counter"
      ) {
        const proof = await finish(
          await call("job_start", {
            target: "proof",
            requestId: "approved-proof",
          }),
        );
        assert.equal(proof.state, "completed");
        assert.equal(proof.ready, true);
        const proofPlan = await call("workflow_plan", {
          goal: "formal",
          run: proof.run,
        });
        assert.equal(proofPlan.status, "complete");
        assert.equal(proofPlan.profile, null);
        assert.ok(
          proofPlan.stages[0].evidence.checks.some(
            (check) => check.name === "lean-refinement",
          ),
        );
      }
      const reviewed = await call("plan", { target: "release" });
      released = await finish(
        await call("job_start", {
          target: "release",
          requestId: "release",
          expectedPlan: reviewed.plan,
        }),
      );
    }
    assert.equal(released.state, "completed", JSON.stringify(released));
    const status = await call("release_status", { run: released.run });
    assert.equal(status.ready, true, JSON.stringify(status.blockers));
    if (process.env.CHIPSIM_TEST_LEANHARDWARE === "1") {
      assert.equal(released.tasks.lean.state, "completed");
      assert.deepEqual(status.verification.requirements.unmapped, []);
      for (const [id, names] of Object.entries(pilotAcceptance.requirements)) {
        const results = status.verification.requirementResults.filter(
          (r) => r.id === id,
        );
        assert.deepEqual(results.map((r) => r.kind).sort(), [
          "gate",
          "lean-refinement",
          "rtl",
        ]);
        for (const result of results) {
          assert.equal(result.verdict, "pass");
          assert.deepEqual(result.cases, names);
        }
        assert.equal(
          results.find((r) => r.kind === "lean-refinement").theorem,
          "Release.admitted",
        );
      }
    }
    let raceScenarios = [];
    let packaged = resume
      ? await call("job_status", { requestId: "package" })
      : null;
    if (packaged?.state === "completed") {
      assert.equal(packaged.ready, true);
      if (
        process.env.CHIPSIM_TEST_MANUFACTURING_RACES === "1" &&
        fixtureName === "counter"
      ) {
        for (const scenario of [
          "source",
          "policy",
          "dependency",
          "late-source",
          "cancel",
        ]) {
          const state = await call("job_status", {
            requestId: "race-" + scenario,
          });
          assert.equal(
            state.state,
            scenario === "cancel" ? "cancelled" : "failed",
          );
          assert.equal(state.ready, false);
          if (state.run) {
            const run = (await call("evidence", { id: state.run })).record;
            assert.equal(run.readiness.ready, false);
            for (const artifact of run.artifacts) {
              const record = (await call("evidence", { id: artifact }))
                .artifact;
              assert.ok(
                !["submission.zip", "evidence.zip"].includes(record.path),
              );
            }
          }
          raceScenarios.push({
            scenario,
            state: state.state,
            job: state.id,
            run: state.run ?? null,
            ready: false,
          });
        }
        const candidates = await call("candidate_list");
        const candidate = candidates.items.find(
          ({ label }) => label === "native-cancellation",
        );
        assert.ok(candidate);
        const cancelled = await call("job_status", {
          candidate: candidate.id,
          requestId: "cancel-native-container",
        });
        assert.equal(cancelled.state, "cancelled");
        const live = await promisify(execFile)("docker", [
          "ps",
          "-aq",
          "--filter",
          "label=chipsim.job=" + cancelled.token,
        ]);
        assert.equal(live.stdout.trim(), "");
        raceScenarios.push({
          scenario: "native-owned-container-cancellation",
          job: cancelled.id,
          run: cancelled.run,
          state: cancelled.state,
          ready: false,
          ownedContainersRemoved: true,
        });
      }
    } else {
      const originalConfig = await call("file_read", {
        path: "chipsim.design.json",
      });
      const expanded = JSON.parse(originalConfig.text);
      expanded.tasks.review = {
        adapter: "command",
        options: { command: process.execPath, args: ["-e", "process.exit(1)"] },
      };
      expanded.targets.release.tasks.push("review");
      await update("chipsim.design.json", JSON.stringify(expanded));
      assert.equal(
        (await call("release_status", { run: released.run })).ready,
        false,
      );
      const stale = await call("workflow_plan", {
        goal: "tapeout",
        run: released.run,
      });
      assert.equal(stale.stages[0].status, "stale");
      assert.ok(
        stale.nextActions.every(
          (action) => action.tool !== "chipsim_release_package",
        ),
      );
      const blocked = await finish(
        await call("release_package", {
          run: released.run,
          requestId: "stale-graph",
        }),
      );
      assert.equal(blocked.state, "failed");
      await update("chipsim.design.json", originalConfig.text);
      const beforePackaging = await call("workflow_plan", {
        goal: "tapeout",
        run: released.run,
      });
      assert.ok(
        beforePackaging.nextActions.some(
          (action) => action.tool === "chipsim_release_package",
        ),
      );
      const weakened = JSON.parse(originalConfig.text);
      weakened.targets.release.requiredChecks = ["physical:outputs"];
      await update("chipsim.design.json", JSON.stringify(weakened));
      const policyBlocked = await call("release_status", { run: released.run });
      assert.equal(policyBlocked.ready, false);
      assert.ok(
        policyBlocked.blockers.some((b) =>
          b.includes("Mandatory profile check removed"),
        ),
      );
      const addedProof = JSON.parse(originalConfig.text);
      addedProof.tasks.requiredProof = {
        adapter: "sby",
        options: { config: "required.sby" },
      };
      await update("chipsim.design.json", JSON.stringify(addedProof));
      const proofBlocked = await call("release_status", { run: released.run });
      assert.equal(proofBlocked.ready, false);
      assert.ok(
        proofBlocked.blockers.some((b) =>
          b.includes("Declared proof must pass"),
        ),
      );
      await update("chipsim.design.json", originalConfig.text);
      if (
        process.env.CHIPSIM_TEST_MANUFACTURING_RACES === "1" &&
        fixtureName === "counter"
      ) {
        const { packagingRaces } =
          await import("./fixtures/manufacturing-races.mjs");
        raceScenarios = await packagingRaces(
          root,
          released.run,
          raceDependency,
        );
        const { nativeCancellation } =
          await import("./fixtures/native-cancellation.mjs");
        raceScenarios.push(
          await nativeCancellation(call, root, profiles.profiles[0].pins.image),
        );
      }
      packaged = await finish(
        await call("release_package", {
          run: released.run,
          requestId: "package",
        }),
      );
    }
    assert.equal(packaged.state, "completed", JSON.stringify(packaged));
    const deliveryPlan = await call("workflow_plan", {
      goal: "tapeout",
      run: released.run,
    });
    assert.equal(
      deliveryPlan.status,
      "complete",
      JSON.stringify(
        deliveryPlan.stages.map(({ status, reason }) => ({ status, reason })),
      ),
    );
    assert.equal(deliveryPlan.stages[0].evidence.packageRun, packaged.run);
    const full = await call("workflow_plan", {
      goal: "lifecycle",
      run: released.run,
    });
    assert.equal(full.status, "open");
    assert.equal(
      full.stages.find((stage) => stage.id === "signoff").status,
      "verified",
    );
    assert.equal(
      full.stages.find((stage) => stage.id === "manufacturing").status,
      "missing",
    );
    const artifacts = [];
    let offset = 0;
    do {
      const page = await call("artifacts", {
        run: packaged.run,
        offset,
        limit: 200,
      });
      artifacts.push(...page.items);
      offset = page.nextOffset;
    } while (offset !== null);
    let importReceipt;
    if (fixtureName === "counter") {
      const bundle = artifacts.find((a) => a.path === "evidence.zip");
      assert.ok(bundle);
      let offset = 0,
        receiver =
          otherClient ||
          (await connect(
            await mkdtemp(join(tmpdir(), "chipsim-manufacturing-receiver-")),
          ));
      let receipt;
      do {
        const chunk = await call("artifact_read", {
          artifact: bundle.id,
          offset,
          limit: 65536,
        });
        const input = {
          sha256: chunk.sha256,
          bytes: chunk.bytes,
          requestId: "receive-evidence",
        };
        receipt = await call(
          "evidence_import",
          {
            ...input,
            offset,
            data: chunk.data,
            finish: chunk.nextOffset === null,
          },
          receiver,
        );
        if (offset === 0 && chunk.nextOffset !== null) {
          receiver = await connect(otherRoot);
          assert.equal(
            (await call("evidence_import", input, receiver)).nextOffset,
            chunk.nextOffset,
          );
        }
        offset = chunk.nextOffset;
      } while (offset !== null);
      assert.equal(receipt.complete, true);
      importReceipt = receipt;
      assert.equal(receipt.id, released.run);
      assert.equal(
        (await call("evidence", { id: released.run }, receiver)).record.id,
        released.run,
      );
    }
    const archive = artifacts.find((a) => a.path === "submission.zip");
    assert.ok(archive);
    const chunks = [];
    let position = 0;
    let sha256;
    do {
      const chunk = await call("artifact_read", {
        artifact: archive.id,
        offset: position,
        limit: 65536,
      });
      const bytes = Buffer.from(chunk.data, "base64");
      assert.equal(
        createHash("sha256").update(bytes).digest("hex"),
        chunk.chunkSha256,
      );
      sha256 = chunk.sha256;
      chunks.push(bytes);
      position = chunk.nextOffset;
    } while (position !== null);
    const bytes = Buffer.concat(chunks);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256);
    const retrieved = join(root, "retrieved-submission.zip");
    await writeFile(retrieved, bytes);
    await promisify(execFile)("python3", [
      "-c",
      "import zipfile,sys,json,hashlib; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; m=json.loads(z.read('release-manifest.json')); assert all(hashlib.sha256(z.read(f['path'])).hexdigest()==f['sha256'] for f in m['members']); assert any(n.endswith('.gds') for n in z.namelist())",
      retrieved,
    ]);
    const { runtimeIdentity } = await import(
      new URL("../src/design/project.js", pathToFileURL(cli))
    );
    const acceptance = {
      fixture: fixtureName,
      raceScenarios,
      ...(importReceipt ? { importReceipt } : {}),
      root,
      cache,
      server: cli,
      runtime: await runtimeIdentity(),
      profile: profiles.profiles[0].id,
      digest: profiles.profiles[0].digest,
      sourceSha256: createHash("sha256").update(counterRTL).digest("hex"),
      testbenchSha256: createHash("sha256")
        .update(counterTestbench)
        .digest("hex"),
      failure,
      reviewedPlan: released.reviewedPlan,
      release: released,
      package: packaged,
      archive: { artifact: archive.id, sha256 },
      readiness: await call("release_status", { run: released.run }),
    };
    await writeFile(
      join(root, "acceptance-record.json"),
      JSON.stringify(acceptance, null, 2),
    );
    console.log("Acceptance record:", join(root, "acceptance-record.json"));
    await update("src/project.v", counterRTL + "\n// changed after release\n");
    assert.equal(
      (await call("release_status", { run: released.run })).ready,
      false,
    );
    console.log(
      "Verified end-to-end delivery",
      archive.id,
      sha256,
      "retained at",
      root,
    );
  },
);
