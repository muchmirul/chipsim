import { identity } from "../design/store.js";
import { summarize } from "./statistics.js";

// The previously evaluated selections. Counts are a coverage check, never a
// substitute for the operator's versioned problem and grader identities.
export const sizes = Object.freeze({
  verilogeval: 156,
  rtllm: 50,
  cvdp: 92,
  "hwe-bench": 211,
  "phoenix-bench": 413,
  siliconbench: 94,
});
const format = "chipsim-rtl-comparison";
export function ensure(ok, reason) {
  if (!ok) throw new Error("Comparison: " + reason);
}
function exact(entry, keys) {
  ensure(
    entry &&
      typeof entry === "object" &&
      !Array.isArray(entry) &&
      Object.keys(entry).length === keys.length &&
      keys.every((k) => Object.hasOwn(entry, k)),
    "expected exactly " + keys.join(", "),
  );
}
function sha(str) {
  ensure(
    typeof str === "string" && /^[0-9a-f]{64}$/.test(str),
    "expected a SHA-256 identity",
  );
}
function label(value) {
  ensure(
    typeof value === "string" && /^[a-zA-Z0-9_.-]{1,128}$/.test(value),
    "use short opaque case and project labels",
  );
}
function count(value, high, low = 0) {
  ensure(
    Number.isSafeInteger(value) && value >= low && value <= high,
    "counter, budget or seed outside range",
  );
}
const costs = ["inputTokens", "outputTokens", "turns", "toolCalls", "wallMs"];
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byId = (a, b) => order(a.id, b.id);

export function validateProtocol(plan) {
  exact(plan, [
    "format",
    "version",
    "selection",
    "seed",
    "model",
    "trainedModel",
    "draftPolicy",
    "currentMcp",
    "improvedMcp",
    "reviewPolicy",
    "suites",
  ]);
  ensure(plan.format === format && plan.version === 1, "unsupported plan");
  ensure(
    ["pilot", "reference-counts"].includes(plan.selection),
    "unknown selection",
  );
  count(plan.seed, 0xffffffff);
  const trained = plan.trainedModel !== null;
  ensure(
    plan.draftPolicy === "shared" ||
      (trained && plan.draftPolicy === "per-model"),
    "choose shared drafts or a declared per-model training comparison",
  );
  for (const key of ["model", "currentMcp", "improvedMcp", "reviewPolicy"])
    sha(plan[key]);
  if (trained) sha(plan.trainedModel);
  ensure(
    plan.currentMcp !== plan.improvedMcp && plan.model !== plan.trainedModel,
    "model and MCP contrasts need distinct identities",
  );
  ensure(
    Array.isArray(plan.suites) && plan.suites.length === 6,
    "declare all six suites",
  );
  const suites = new Set();
  for (const suite of plan.suites) {
    exact(suite, ["name", "budget", "grader", "tasks"]);
    const { name, budget, tasks } = suite;
    ensure(
      typeof name === "string" &&
        Object.hasOwn(sizes, name) &&
        !suites.has(name),
      "unknown or duplicate suite",
    );
    suites.add(name);
    sha(suite.grader);
    exact(budget, costs);
    for (const key of costs)
      count(budget[key], key === "wallMs" ? 86400000 : 10000000, 1);
    ensure(
      Array.isArray(tasks) &&
        tasks.length > 0 &&
        tasks.length <= sizes[name] &&
        (plan.selection !== "reference-counts" || tasks.length === sizes[name]),
      "wrong task count for " + name,
    );
    const cases = new Set(),
      problems = new Set();
    for (const row of tasks) {
      exact(row, [
        "case",
        "project",
        "problem",
        "draft",
        ...(trained ? ["trainedDraft"] : []),
      ]);
      label(row.case);
      label(row.project);
      sha(row.problem);
      sha(row.draft);
      if (trained) {
        sha(row.trainedDraft);
        ensure(
          plan.draftPolicy !== "shared" || row.draft === row.trainedDraft,
          "trained arm must use the shared draft",
        );
      }
      ensure(
        !cases.has(row.case) && !problems.has(row.problem),
        "duplicate case or problem in " + name,
      );
      cases.add(row.case);
      problems.add(row.problem);
    }
  }
  return ["inspection", "current", "improved", ...(trained ? ["trained"] : [])];
}

export function schedule(plan) {
  const arms = validateProtocol(plan);
  const pin = identity(plan);
  const jobs = [];
  for (const suite of plan.suites) {
    for (const row of suite.tasks) {
      const group = [];
      for (const arm of arms) {
        const request = {
          pin,
          suite: suite.name,
          case: row.case,
          problem: row.problem,
          arm,
          reviewPolicy: plan.reviewPolicy,
          seed: plan.seed,
          budget: suite.budget,
          model: arm === "trained" ? plan.trainedModel : plan.model,
          draft: arm === "trained" ? row.trainedDraft : row.draft,
          mcp:
            arm === "inspection"
              ? null
              : arm === "current"
                ? plan.currentMcp
                : plan.improvedMcp,
        };
        group.push({ id: identity(request), ...request });
      }
      // Public, reproducible ordering. Run each request with a new session.
      jobs.push(...group.sort(byId));
    }
  }
  return { pin, jobs, arms };
}

function uniqueSet(rows, size, kind) {
  ensure(rows.length === size, "incomplete or oversized " + kind + " table");
  const seen = new Set();
  for (const r of rows) {
    ensure(
      r && typeof r === "object" && typeof r.id === "string" && !seen.has(r.id),
      "duplicate or missing " + kind + " ID",
    );
    seen.add(r.id);
  }
  return new Map(rows.map((r) => [r.id, r]));
}
function checkSubmission(r, job) {
  exact(r, [
    "id",
    "request",
    "answer",
    "receipt",
    "status",
    "cost",
    "activity",
  ]);
  // Match what the collector actually used, including the model, policy,
  // initial draft, seed, active tool inventory and limits.
  ensure(
    identity({ ...r.request, id: r.id }) === identity(job) &&
      identity(r.request) === job.id,
    "execution binding differs from frozen job",
  );
  sha(r.answer);
  sha(r.receipt);
  ensure(
    ["submitted", "unchanged", "timeout", "invalid"].includes(r.status),
    "handle infrastructure failures before scoring",
  );
  if (r.status === "unchanged")
    ensure(r.answer === job.draft, "unchanged output differs from draft");
  exact(r.cost, [...costs, "toolMs"]);
  for (const key of costs) count(r.cost[key], job.budget[key]);
  count(r.cost.toolMs, r.cost.wallMs);
  // Count the agent's own experiments separately from automatic feedback.
  // Each top-level request is classified once, including unsuccessful calls.
  exact(r.activity, ["automatic", "agent"]);
  let observed = 0;
  for (const actor of Object.values(r.activity)) {
    exact(actor, ["simulation", "probe", "trace", "other"]);
    for (const n of Object.values(actor)) {
      count(n, r.cost.toolCalls);
      observed += n;
    }
  }
  ensure(
    observed === r.cost.toolCalls,
    "tool attribution differs from total calls",
  );
  ensure(job.mcp !== null || !r.cost.toolCalls, "tool access in inspection");
  ensure(r.cost.toolCalls > 0 || r.cost.toolMs === 0, "unattributed tool cost");
  ensure(
    r.status !== "submitted" || r.cost.turns > 0,
    "submission needs an agent turn",
  );
}
function gradingRequest(pin, suite, row, answer) {
  const item = {
    suite: suite.name,
    case: row.case,
    problem: row.problem,
    grader: suite.grader,
    answer,
  };
  return { id: identity([pin, item]), ...item };
}

// The grader receives only this queue and independently resolves the pinned
// problem and answer bytes. Grade identical outputs on one problem once.
export function blind(plan, pin, submissions) {
  const frozen = schedule(plan);
  ensure(frozen.pin === pin, "plan differs from external pin");
  const byJob = uniqueSet(submissions, frozen.jobs.length, "submission");
  const receipts = new Set();
  const index = new Map();
  for (const job of frozen.jobs) {
    const r = byJob.get(job.id);
    checkSubmission(r, job);
    ensure(!receipts.has(r.receipt), "duplicate solver receipt");
    receipts.add(r.receipt);
    index.set(identity([job.suite, job.case, job.arm]), r);
  }
  const tickets = new Map();
  const roster = [];
  for (const suite of plan.suites)
    for (const row of suite.tasks) {
      const assign = (answer) => {
        const ticket = gradingRequest(pin, suite, row, answer);
        tickets.set(ticket.id, ticket);
        return ticket.id;
      };
      const cases = { draft: assign(row.draft) };
      if (row.trainedDraft) cases.trainedDraft = assign(row.trainedDraft);
      const cost = {};
      for (const arm of frozen.arms) {
        const entry = index.get(identity([suite.name, row.case, arm]));
        cases[arm] = assign(entry.answer);
        cost[arm] = {
          ...entry.cost,
          status: entry.status,
          activity: entry.activity,
          changed: entry.answer !== entry.request.draft,
        };
      }
      roster.push({ suite: suite.name, project: row.project, cases, cost });
    }
  return {
    arms: frozen.arms,
    seal: identity([pin, [...submissions].sort(byId)]),
    tickets: [...tickets.values()].sort(byId),
    roster,
  };
}
const scope =
  "Gains and losses use the same problems. Exact two-sided sign flips and percentile bootstrap intervals use projects as blocks. Holm adjustment covers six suites separately for each contrast. Small project counts limit inference.";
export function score(plan, pin, submissions, seal, grades) {
  const frozen = blind(plan, pin, submissions);
  ensure(frozen.seal === seal, "submissions changed after blinding");
  const answers = uniqueSet(grades, frozen.tickets.length, "independent grade");
  const receipts = new Set(submissions.map((s) => s.receipt));
  for (const ticket of frozen.tickets) {
    const grade = answers.get(ticket.id);
    exact(grade, ["id", "grader", "answer", "receipt", "verdict"]);
    ensure(
      grade.grader === ticket.grader && grade.answer === ticket.answer,
      "grader or answer hash mismatch",
    );
    sha(grade.receipt);
    ensure(!receipts.has(grade.receipt), "duplicate grading receipt");
    receipts.add(grade.receipt);
    ensure(
      ["pass", "fail"].includes(grade.verdict),
      "unresolved independent grade",
    );
  }
  const values = frozen.roster.map(({ suite, project, cases, cost }) => {
    const row = { suite, project, cost };
    for (const [arm, key] of Object.entries(cases)) {
      const value = answers.get(key).verdict === "pass" ? 1 : 0;
      // A collection failure cannot be converted into a free pass by
      // selecting a different fallback from the same task after grading.
      if (["timeout", "invalid"].includes(cost[arm]?.status))
        ensure(!value, "timeout or invalid submission marked passing");
      row[arm] = value;
    }
    return row;
  });
  return {
    format: format + "-report",
    version: 1,
    selection: plan.selection,
    pin,
    seal,
    grades: identity([...grades].sort(byId)),
    gradedArtifacts: answers.size,
    arms: frozen.arms,
    primary: "current to improved",
    scope,
    trainingEligible: false,
    draftPolicy: plan.draftPolicy,
    suites: summarize(
      Map.groupBy(values, (r) => r.suite),
      frozen.arms,
      plan.seed,
    ),
  };
}

export function historical(rows) {
  const groups = new Map(Object.keys(sizes).map((name) => [name, []]));
  const cases = new Set();
  for (const row of rows) {
    exact(row, ["suite", "case", "project", "draft", "inspection", "current"]);
    label(row.case);
    label(row.project);
    const key = identity([row.suite, row.case]);
    ensure(
      groups.has(row.suite) && !cases.has(key),
      "unknown suite or duplicate historical case",
    );
    cases.add(key);
    for (const arm of ["draft", "inspection", "current"]) count(row[arm], 1);
    groups.get(row.suite).push(row);
  }
  for (const [name, items] of groups)
    ensure(
      items.length === sizes[name],
      "historical coverage changed in " + name,
    );
  return {
    format: format + "-historical",
    version: 1,
    selection: "archived paired labels only",
    trainingEligible: false,
    scope: scope + " No new model, tool, receipt or grader validation.",
    suites: summarize(groups, ["inspection", "current"], 0),
  };
}
