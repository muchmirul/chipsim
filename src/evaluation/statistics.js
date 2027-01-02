import { identity } from "../design/store.js";

const sum = (arr) => arr.reduce((a, b) => a + b, 0);
const pp = (value, n) => Number(((100 * value) / n).toFixed(4));

// Randomize signs once per project/family. A project with several related
// tasks must move as one block. Dynamic programming enumerates the exact
// distribution without drawing an arbitrary set of permutations.
export function exactP(deltas) {
  let dist = new Map([[0, 1]]);
  for (const delta of deltas) {
    if (!delta) continue;
    const next = new Map();
    for (const [score, p] of dist) {
      for (const value of [score + delta, score - delta])
        next.set(value, (next.get(value) ?? 0) + p / 2);
    }
    dist = next;
  }
  const observed = Math.abs(sum(deltas));
  let tail = 0;
  for (const [value, p] of dist) if (Math.abs(value) >= observed) tail += p;
  return Math.min(1, tail);
}

export function holm(probabilities) {
  const indices = probabilities
    .map((_, i) => i)
    .sort((a, b) => probabilities[a] - probabilities[b]);
  let previous = 0;
  const out = [];
  for (const [i, index] of indices.entries()) {
    previous = Math.max(
      previous,
      Math.min(1, (indices.length - i) * probabilities[index]),
    );
    out[index] = previous;
  }
  return out;
}

function interval(blocks, seed) {
  if (blocks.length < 2) return null;
  let state = parseInt(identity(seed).slice(0, 8), 16) || 1;
  const sample = [];
  for (let i = 0; i < 4000; i++) {
    let n = 0,
      score = 0;
    for (let j = 0; j < blocks.length; j++) {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      const block =
        blocks[Math.floor(((state >>> 0) * blocks.length) / 2 ** 32)];
      n += block.n;
      score += block.delta;
    }
    sample.push(pp(score, n));
  }
  sample.sort((a, b) => a - b);
  return [sample[99], sample[3899]];
}

export function paired(rows, from, to, seed) {
  let gains = 0,
    losses = 0,
    both = 0;
  const groups = new Map();
  for (const r of rows) {
    const a = r[from],
      b = r[to];
    if (a === 1 && b === 1) both++;
    else if (b > a) gains++;
    else if (a > b) losses++;
    const cluster = groups.get(r.project) ?? { n: 0, delta: 0 };
    cluster.n++;
    cluster.delta += b - a;
    groups.set(r.project, cluster);
  }
  const n = rows.length,
    net = gains - losses;
  const blocks = [...groups]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, v]) => v);
  const leave = blocks
    .filter((b) => n > b.n)
    .map((b) => pp(net - b.delta, n - b.n));
  return {
    from,
    to,
    n,
    projects: groups.size,
    fromPasses: both + losses,
    toPasses: both + gains,
    gains,
    losses,
    bothPassed: both,
    bothFailed: n - gains - losses - both,
    net,
    deltaPP: pp(net, n),
    interval95PP: interval(blocks, seed),
    leaveOneOutPP: leave.length
      ? [Math.min(...leave), Math.max(...leave)]
      : null,
    exactP: exactP(blocks.map((b) => b.delta)),
    informativeProjects: blocks.filter((b) => b.delta !== 0).length,
  };
}

function totals(rows, arm) {
  const passed = sum(rows.map((r) => r[arm]));
  const out = { passed, total: rows.length, percent: pp(passed, rows.length) };
  if (!rows[0].cost) return out;
  const jobs = rows.map((r) => r.cost[arm]);
  const totals = Object.fromEntries(
    [
      "inputTokens",
      "outputTokens",
      "turns",
      "toolCalls",
      "toolMs",
      "wallMs",
    ].map((key) => [key, sum(jobs.map((j) => j[key]))]),
  );
  const statuses = {};
  for (const j of jobs) statuses[j.status] = (statuses[j.status] ?? 0) + 1;
  const activity = Object.fromEntries(
    ["automatic", "agent"].map((actor) => {
      const requests = jobs.map((j) => j.activity[actor]);
      const byKind = Object.fromEntries(
        ["simulation", "probe", "trace", "other"].map((kind) => [
          kind,
          sum(requests.map((r) => r[kind])),
        ]),
      );
      return [
        actor,
        {
          ...byKind,
          tasks: requests.filter((r) => Object.values(r).some(Boolean)).length,
          tasksSimulated: requests.filter((r) => r.simulation).length,
          tasksProbed: requests.filter((r) => r.probe).length,
        },
      ];
    }),
  );
  return {
    ...out,
    statuses,
    usedTools: jobs.filter((j) => j.toolCalls > 0).length,
    changedOutputs: jobs.filter(
      (j) => j.changed && ["submitted", "unchanged"].includes(j.status),
    ).length,
    activity,
    totals,
    wallMsPerPass: passed ? Math.round(totals.wallMs / passed) : null,
  };
}

export function summarize(groups, arms, seed) {
  const comparisons = [["inspection", "current"]];
  if (arms.includes("improved"))
    comparisons.push(["current", "improved"], ["inspection", "improved"]);
  if (arms.includes("trained"))
    comparisons.push(
      ["improved", "trained"],
      ["current", "trained"],
      ["inspection", "trained"],
    );
  const suites = [];
  for (const [suite, rows] of groups) {
    const outcomes = Object.fromEntries(arms.map((a) => [a, totals(rows, a)]));
    const contrasts = comparisons.map(([from, to]) => {
      const pair = paired(rows, from, to, [seed, suite, from, to]);
      if (rows[0].cost)
        pair.extraWallMs =
          outcomes[to].totals.wallMs - outcomes[from].totals.wallMs;
      return pair;
    });
    const drafts = Object.fromEntries(
      arms.map((arm) => {
        const start = arm === "trained" ? "trainedDraft" : "draft";
        const { fromPasses, gains, losses } = pairedCounts(rows, start, arm);
        return [
          arm,
          { draftPassed: fromPasses, fixed: gains, regressed: losses },
        ];
      }),
    );
    suites.push({ suite, assessed: rows.length, outcomes, contrasts, drafts });
  }
  // Within each predeclared contrast, control the family across suites.
  for (let index = 0; index < comparisons.length; index++) {
    const adjusted = holm(suites.map((s) => s.contrasts[index].exactP));
    for (const [i, suite] of suites.entries())
      suite.contrasts[index].holmP = adjusted[i];
  }
  return suites;
}

function pairedCounts(rows, from, to) {
  return {
    fromPasses: rows.filter((r) => r[from]).length,
    gains: rows.filter((r) => r[from] === 0 && r[to] === 1).length,
    losses: rows.filter((r) => r[from] === 1 && r[to] === 0).length,
  };
}
