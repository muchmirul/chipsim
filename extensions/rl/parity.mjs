// Model-free test. Load the same restricted extension through each host SDK.
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
const [destination, prime, pi, option] = process.argv.slice(2);
if (!destination || !prime || !pi || (option && option !== "--pilot"))
  throw new Error(
    "Usage: node extensions/rl/parity.mjs NEW_DIR PRIME_PACKAGE PI_PACKAGE [--pilot]",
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
const pilot = option === "--pilot";
const reports = [],
  entries = [];
const plan = join(out, "plan.json");
const trials = (...args) =>
  JSON.parse(
    execFileSync(
      "python3",
      ["-B", join(root, "extensions/rl/trials.py"), ...args],
      { encoding: "utf8" },
    ),
  );
const config = {
  arm: "scripted",
  checkpoint: "scripted",
  clients: {
    prime: read(resolve(prime, "package.json")).version,
    pi: read(resolve(pi, "package.json")).version,
  },
  environmentSeed: 7,
  samplingSeeds: [11, 22, 33],
  calls: 12,
  seconds: 300,
};
let frozen;
if (pilot) {
  const path = join(out, "config.json");
  writeFileSync(path, JSON.stringify(config));
  frozen = trials("freeze", path, plan, "--pilot");
}
const stable = new Map();
const scenarios = {
  counter: ["counter", "repair", "correct"],
  fifo: ["fifo", "repair", "correct"],
  timer: ["timer", "program", "correct"],
  integration: ["timer", "integrate", "correct"],
  "integration-broken": ["timer", "integrate", "broken"],
  "integration-public-only": ["timer", "integrate", "public-only"],
};
const templates = new Map();
for (const [task, [family, mode, control]] of Object.entries(scenarios)) {
  if (pilot && !["counter", "fifo", "integration"].includes(task)) continue;
  const args = ["--family", family, "--mode", mode, "--seed", "7"];
  if (task === "fifo") args.push("--fault", "lost-replacement");
  const demo = run(
    "curriculum",
    "demo",
    join(out, "template-" + task),
    ...args,
    "--control",
    control,
  );
  const actions = read(demo.archive).state.events.map((e) => e.request.action);
  templates.set(task, { args, actions });
}
for (const [host, path] of [
  ["prime", prime],
  ["pi", pi],
]) {
  const { loadExtensions } = await import(
    pathToFileURL(resolve(path, "dist/core/extensions/loader.js")).href
  );
  const version = read(resolve(path, "package.json")).version;
  const tasks = pilot
    ? [...templates.keys()]
    : ["correct", "public-only", ...templates.keys()];
  const seeds = pilot ? config.samplingSeeds : [null];
  const schedule = tasks.flatMap((task) =>
    seeds.map((seed) => ({ task, seed })),
  );
  for (const { task, seed } of schedule) {
    const name = [host, task, ...(pilot ? [seed] : [])].join("-");
    const folder = join(out, name);
    const template = templates.get(task);
    const route = template ? ["curriculum"] : [];
    let trial;
    if (pilot) {
      const [family, mode] = scenarios[task];
      const slot = [family, mode, seed, host].join("/");
      trial = trials("start", plan, "--pin", frozen.sha256, slot, folder);
      assert.equal(trial.client, host);
      assert.equal(trial.samplingSeed, seed);
    }
    const start =
      trial?.reset ??
      run(
        ...route,
        "reset",
        folder,
        ...(route.length
          ? [...template.args, "--scripted"]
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
    const actions = template
      ? structuredClone(template.actions)
      : read(
          join(root, "test/fixtures/rl-fifo-v1", task, "episode.json"),
        ).state.events.map((e) => e.request.action);
    const observations = [];
    const retryIds = [];
    for (const [i, action] of actions.entries()) {
      if (action.op === "submit") action.job = receipt.observation.job;
      const params = {
        action,
        request_id: "fixed-" + i,
        expected_digest: receipt.digest,
      };
      receipt = await call("chipsim_act", params);
      if (action.op === "simulate") {
        assert.deepEqual(await call("chipsim_act", params), receipt);
        retryIds.push(params.request_id);
      }
      assert.equal(receipt.episode, start.episode);
      assert.equal(receipt.remaining, start.calls - i - 1);
      const { episode, remainingSeconds, observation, ...other } = receipt;
      const { job, run: runId, submission, ...fields } = observation;
      if (action.op === "simulate") assert.ok(job);
      if (receipt.phase === "closed" && action.op !== "finish") {
        const closed = run(...route, "grade", folder);
        throw new Error(
          JSON.stringify({ host, task, folder, result: closed.result }),
        );
      }
      if (action.op === "submit") assert.ok(submission);
      observations.push({ ...other, fields });
    }
    const summary = run(...route, "grade", folder);
    assert.equal(
      summary.result.reward,
      task.endsWith("public-only") || task.endsWith("broken") ? 0 : 1,
    );
    if (template) {
      run(
        ...route,
        "replay",
        folder,
        "--sha256",
        summary.sha256,
        "--public",
        join(out, name + ".json"),
      );
      if (task.endsWith("broken"))
        assert.equal(observations.at(-2).fields.passed, false);
      if (task.endsWith("public-only"))
        assert.equal(summary.result.reason, "private mismatch");
    }
    const record = read(summary.archive).state;
    assert.equal(record.submission?.job, actions.at(-1).job);
    assert.equal(record.events.length, actions.length);
    const comparison = { observations, result: summary.result };
    if (stable.has(task)) assert.deepEqual(comparison, stable.get(task));
    else stable.set(task, comparison);
    if (trial)
      entries.push({
        folder,
        binding: trial.binding,
        sha256: summary.sha256,
        retryIds,
      });
    reports.push({
      samplingSeed: seed,
      host,
      version,
      scenario: task,
      assisted: true,
      model: false,
      retries: retryIds.length,
      elapsedSeconds: record.duration ?? record.events.at(-1).elapsed,
      invalidActions: observations.filter((o) => o.fields.denied).length,
      unsupportedSubmissions: observations.filter(
        (o, i) => o.fields.denied && actions[i].op === "submit",
      ).length,
      transport: template ? "curriculum" : "fifo-mcp",
      ...summary,
    });
  }
}
if (pilot) {
  const path = join(out, "entries.json");
  writeFileSync(path, JSON.stringify(entries));
  const report = trials("report", plan, "--pin", frozen.sha256, path);
  assert.equal(report.groups.overall.paired.valid, 9);
  assert.equal(report.recorded, frozen.slots.length);
  writeFileSync(join(out, "report.json"), JSON.stringify(report, null, 2));
}
writeFileSync(join(out, "parity.json"), JSON.stringify(reports, null, 2));
console.log(
  JSON.stringify(
    reports.map(({ host, version, scenario, result }) => ({
      host,
      version,
      scenario,
      ...result,
    })),
  ),
);
