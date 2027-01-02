import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { command, example } from "../src/evaluation/cli.js";
import {
  blind,
  schedule,
  score,
  historical,
  sizes,
} from "../src/evaluation/protocol.js";
import { paired, exactP, holm } from "../src/evaluation/statistics.js";
import { identity } from "../src/design/store.js";

function submissions(jobs) {
  return jobs.map(({ id, ...request }) => {
    const unchanged = request.arm === "inspection";
    return {
      id,
      request,
      answer: unchanged ? request.draft : identity(["answer", id]),
      receipt: identity(["model", id]),
      status: unchanged ? "unchanged" : "submitted",
      activity: {
        automatic: {
          simulation: unchanged ? 0 : 1,
          probe: 0,
          trace: 0,
          other: 0,
        },
        agent: { simulation: 0, probe: unchanged ? 0 : 1, trace: 0, other: 0 },
      },
      cost: {
        inputTokens: 80,
        outputTokens: 20,
        turns: 2,
        toolCalls: unchanged ? 0 : 2,
        wallMs: 300,
        toolMs: unchanged ? 0 : 120,
      },
    };
  });
}
function independent(queue, passing) {
  return queue.map(({ id, grader, answer }) => ({
    id,
    grader,
    answer,
    receipt: identity(["grader", id]),
    verdict: passing.has(answer) ? "pass" : "fail",
  }));
}

test("freeze, blind and score through the CLI with one blinded grade per distinct output", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "review-comparison-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const [spec, jobs, joined, queue, graded] = [
    "spec",
    "jobs",
    "receipts",
    "queue",
    "graded",
  ].map((n) => join(root, n));
  const data = async (path) =>
    (await readFile(path, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  const dump = (path, rows) =>
    writeFile(path, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  await writeFile(spec, JSON.stringify(example()));
  const frozen = await command(["freeze", spec, jobs]);
  await assert.rejects(command(["freeze", spec, jobs]), /EEXIST/);
  assert.equal(frozen.requests, 18);
  const entries = submissions(await data(jobs));
  await dump(joined, entries);
  const { seal, independentGrades } = await command([
    "blind",
    spec,
    frozen.pin,
    joined,
    queue,
  ]);
  assert.equal(independentGrades, 18);
  const tickets = await data(queue);
  assert.ok(
    tickets.every(
      (ticket) =>
        Object.keys(ticket).sort().join(",") ===
        "answer,case,grader,id,problem,suite",
    ),
  );
  const passing = new Set(
    entries.filter((r) => r.request.arm === "improved").map((r) => r.answer),
  );
  await dump(graded, independent(tickets, passing));
  const result = await command([
    "score",
    spec,
    frozen.pin,
    joined,
    seal,
    graded,
  ]);
  assert.equal(result.suites.length, 6);
  for (const s of result.suites) {
    assert.equal(s.contrasts[1].gains, 1);
    assert.equal(s.contrasts[1].interval95PP, null);
    assert.equal(s.drafts.improved.fixed, 1);
    assert.equal(s.outcomes.improved.usedTools, 1);
    assert.equal(s.outcomes.inspection.totals.toolMs, 0);
    assert.equal(s.outcomes.improved.activity.automatic.simulation, 1);
    assert.equal(s.outcomes.improved.activity.agent.tasksSimulated, 0);
    assert.equal(s.outcomes.improved.activity.agent.tasksProbed, 1);
    assert.equal(s.outcomes.improved.changedOutputs, 1);
  }
  assert.equal(result.selection, "pilot");
  assert.equal(result.trainingEligible, false);
});

test("a trained arm has a separate pinned model, with explicit draft policy", () => {
  const plan = example();
  plan.trainedModel = identity("second model");
  for (const suite of plan.suites)
    suite.tasks[0].trainedDraft = suite.tasks[0].draft;
  const { pin, jobs } = schedule(plan);
  assert.equal(jobs.length, 24);
  const entries = submissions(jobs);
  const { seal, tickets } = blind(plan, pin, entries);
  const output = score(
    plan,
    pin,
    entries,
    seal,
    independent(tickets, new Set()),
  );
  assert.equal(output.suites[0].contrasts[3].from, "improved");
  assert.equal(output.suites[0].contrasts[3].to, "trained");
  plan.suites[0].tasks[0].trainedDraft = identity("new draft");
  assert.throws(() => schedule(plan), /shared/);
  plan.draftPolicy = "per-model";
  const second = schedule(plan);
  assert.notEqual(second.pin, pin);
  assert.throws(() => blind(plan, pin, entries), /external pin/);
  plan.trainedModel = plan.model;
  assert.throws(() => schedule(plan), /distinct/);
});

test("missing arms, mixed graders, stale drafts, budget violations and relabeling cannot be scored", () => {
  const plan = example();
  const invalid = example();
  invalid.suites[1].name = [plan.suites[0].name];
  assert.throws(() => schedule(invalid), /unknown or duplicate suite/);
  const { jobs, pin } = schedule(plan);
  const entries = submissions(jobs);
  const { seal, tickets } = blind(plan, pin, entries);
  const grades = independent(tickets, new Set());
  const duplicate = (table) => [table[0], ...table.slice(0, -1)];
  for (const bad of [entries.slice(1), duplicate(entries)])
    assert.throws(() => blind(plan, pin, bad));
  for (const change of [
    (row) => (row.request.draft = identity("different")),
    (row) => (row.request.model = identity("other")),
    (row) => (row.request.reviewPolicy = identity("changed policy")),
    (row) => (row.request.mcp = identity("hidden tools")),
    (row) => (row.cost.outputTokens = 999999),
    (row) => (row.cost.toolCalls = 1),
    (row) => (row.activity.agent.simulation = 1),
    (row) => delete row.activity.automatic,
    (row) => (row.status = "infrastructure"),
    (row) => (row.receipt = entries.at(-1).receipt),
  ]) {
    const bad = structuredClone(entries);
    change(bad.find((r) => r.request.arm === "inspection"));
    assert.throws(() => blind(plan, pin, bad));
  }
  for (const bad of [grades.slice(1), duplicate(grades)])
    assert.throws(() => score(plan, pin, entries, seal, bad));
  for (const change of [
    (r) => (r.grader = identity("wrong")),
    (r) => (r.answer = identity("another")),
    (r) => (r.receipt = grades.at(-1).receipt),
    (r) => (r.receipt = entries[0].receipt),
    (r) => (r.verdict = "unknown"),
  ]) {
    const bad = structuredClone(grades);
    change(bad[0]);
    assert.throws(() => score(plan, pin, entries, seal, bad));
  }
  const mixed = structuredClone(entries);
  mixed[0].cost.inputTokens += 1;
  assert.throws(() => score(plan, pin, mixed, seal, grades), /blinding/);
  for (const modify of [
    (p) => p.suites.pop(),
    (p) => (p.suites[1].name = p.suites[0].name),
    (p) => (p.selection = "reference-counts"),
    (p) => p.suites[1].tasks.push({ ...p.suites[1].tasks[0] }),
    (p) => (p.suites[0].tasks[0].solution = "private"),
  ]) {
    const bad = structuredClone(plan);
    modify(bad);
    assert.throws(() => schedule(bad));
  }
});

test("project clustering, tied projects and family correction", () => {
  assert.equal(exactP([2, -1, 0, 3]), 0.5);
  assert.equal(exactP([0, 0]), 1);
  assert.deepEqual(holm([0.03, 0.01, 0.04]), [0.06, 0.03, 0.06]);
  const rows = Array.from({ length: 10 }, (_, i) => ({
    inspection: 0,
    current: 1,
    project: String(i % 2),
  }));
  const pair = paired(rows, "inspection", "current", 123);
  assert.equal(pair.exactP, 0.5);
  assert.deepEqual(pair.leaveOneOutPP, [100, 100]);
  assert.deepEqual(pair.interval95PP, [100, 100]);
  assert.equal(exactP(Array(10).fill(1)), 2 / 1024);
});

test("all four arms at the six reference counts, using only generated identities and labels", () => {
  const plan = example();
  plan.selection = "reference-counts";
  plan.trainedModel = identity("synthetic second arm");
  for (const suite of plan.suites) {
    suite.tasks = Array.from({ length: sizes[suite.name] }, (_, i) => {
      const draft = identity(["initial", suite.name, i]);
      return {
        case: "case-" + i,
        project: "group-" + (i % 19),
        problem: identity([suite.name, i]),
        draft,
        trainedDraft: draft,
      };
    });
  }
  const { jobs, pin } = schedule(plan);
  assert.equal(jobs.length, 4064);
  const entries = submissions(jobs);
  const { tickets, seal } = blind(plan, pin, entries);
  assert.equal(tickets.length, 4064);
  const positive = new Set(
    entries
      .filter(
        (e) => e.request.arm === "improved" || e.request.arm === "trained",
      )
      .map((e) => e.answer),
  );
  const grades = independent(tickets, positive);
  const report = score(plan, pin, [...entries].reverse(), seal, grades);
  for (const suite of report.suites) {
    assert.equal(suite.assessed, sizes[suite.suite]);
    assert.equal(suite.contrasts[1].gains, suite.assessed);
    assert.equal(suite.contrasts[3].net, 0);
    assert.equal(
      suite.outcomes.trained.activity.agent.tasksProbed,
      suite.assessed,
    );
    assert.equal(
      suite.outcomes.trained.activity.automatic.simulation,
      suite.assessed,
    );
  }
});

test("automatic feedback and timeouts cannot manufacture a solver experiment or grade", () => {
  const plan = example();
  const { jobs, pin } = schedule(plan);
  const entries = submissions(jobs);
  const changed = entries.find((r) => r.request.arm === "improved");
  changed.status = "timeout";
  changed.activity.agent.probe = 0;
  assert.throws(() => blind(plan, pin, entries), /attribution/);
  changed.activity.automatic.other = 1;
  const { tickets, seal } = blind(plan, pin, entries);
  assert.throws(
    () =>
      score(
        plan,
        pin,
        entries,
        seal,
        independent(tickets, new Set([changed.answer])),
      ),
    /timeout/,
  );
  const report = score(
    plan,
    pin,
    entries,
    seal,
    independent(tickets, new Set()),
  );
  const item = report.suites[0].outcomes.improved;
  assert.equal(item.activity.agent.tasks, 0);
  assert.equal(item.activity.automatic.tasksSimulated, 1);
  assert.equal(item.statuses.timeout, 1);
  assert.equal(item.changedOutputs, 0);
});

test("historical label replay includes every task and rejects training or extra fields", () => {
  const rows = Object.entries(sizes).flatMap(([suite, n]) =>
    Array.from({ length: n }, (_, i) => ({
      suite,
      case: String(i),
      project: String(i % 4),
      draft: 0,
      inspection: i % 2,
      current: i % 3 ? 0 : 1,
    })),
  );
  const report = historical(rows);
  assert.equal(
    report.suites.reduce((n, s) => n + s.assessed, 0),
    1016,
  );
  assert.equal(report.suites[0].contrasts.length, 1);
  assert.throws(() => historical(rows.slice(1)), /coverage/);
  assert.throws(() => historical([...rows, rows[0]]), /duplicate/);
  rows[0].improved = 1;
  assert.throws(() => historical(rows), /expected/);
});
