// Model-free test. Load the same restricted extension through each host SDK.
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const [destination, prime, pi] = process.argv.slice(2);
if (!destination || !prime || !pi)
  throw new Error(
    "Usage: node extensions/rl/parity.mjs NEW_DIR PRIME_PACKAGE PI_PACKAGE",
  );
const root = fileURLToPath(new URL("../../", import.meta.url)),
  out = resolve(destination);
mkdirSync(out, { mode: 0o700 });
const run = (...args) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [join(root, "scripts/chipsim.mjs"), "rl", ...args],
      { encoding: "utf8" },
    ),
  ).result;
const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const reports = [];
const stable = new Map();
for (const [host, path] of [
  ["prime", prime],
  ["pi", pi],
]) {
  const { loadExtensions } = await import(
    pathToFileURL(resolve(path, "dist/core/extensions/loader.js")).href
  );
  const version = read(resolve(path, "package.json")).version;
  for (const task of ["correct", "public-only", "timer"]) {
    const folder = join(out, host + "-" + task);
    const route = task === "timer" ? ["curriculum"] : [];
    const start = run(
      ...route,
      "reset",
      folder,
      ...(route.length
        ? ["--family", "timer", "--mode", "program"]
        : ["--transport", "mcp"]),
    );
    process.env.CHIPSIM_RL_EPISODE = folder;
    const loaded = await loadExtensions(
      [join(root, "extensions/rl/solver.ts")],
      out,
    );
    assert.deepEqual(loaded.errors, []);
    const tools = loaded.extensions[0].tools;
    assert.deepEqual([...tools.keys()].sort(), [
      "chipsim_act",
      "chipsim_instructions",
    ]);
    const call = async (name, params) =>
      (
        await tools
          .get(name)
          .definition.execute(
            "control",
            params,
            new AbortController().signal,
            undefined,
            { cwd: out },
          )
      ).details;
    let receipt = await call("chipsim_instructions", {});
    assert.equal(receipt.episode, start.episode);
    const actions = route.length
      ? [
          { op: "read" },
          {
            op: "edit",
            artifact: [
              [4, 1],
              [8, 3],
              [16, 1],
              [0, 3],
            ],
          },
          { op: "simulate" },
          { op: "submit", report: "timer control" },
        ]
      : read(
          join(root, "test/fixtures/rl-fifo-v1", task, "episode.json"),
        ).state.events.map((e) => e.request.action);
    const observations = [];
    for (const [i, action] of actions.entries()) {
      if (action.op === "submit") action.job = receipt.observation.job;
      const params = {
        action,
        request_id: "fixed-" + i,
        expected_digest: receipt.digest,
      };
      receipt = await call("chipsim_act", params);
      if (action.op === "simulate")
        assert.deepEqual(await call("chipsim_act", params), receipt);
      assert.equal(receipt.episode, start.episode);
      assert.equal(receipt.remaining, start.calls - i - 1);
      const { episode, remainingSeconds, observation, ...other } = receipt;
      const { job, run: runId, submission, ...fields } = observation;
      if (action.op === "simulate") assert.ok(job);
      if (action.op === "submit") assert.ok(submission);
      observations.push({ ...other, fields });
    }
    const summary = run(...route, "grade", folder);
    assert.equal(summary.result.reward, task === "public-only" ? 0 : 1);
    const record = read(summary.archive).state;
    assert.equal(record.submission?.job, actions.at(-1).job);
    const comparison = { observations, result: summary.result };
    if (stable.has(task)) assert.deepEqual(comparison, stable.get(task));
    else stable.set(task, comparison);
    reports.push({
      host,
      version,
      task,
      assisted: true,
      model: false,
      ...summary,
    });
  }
}
writeFileSync(join(out, "parity.json"), JSON.stringify(reports, null, 2));
console.log(
  JSON.stringify(
    reports.map(({ host, version, task, result }) => ({
      host,
      version,
      task,
      ...result,
    })),
  ),
);
