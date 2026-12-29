// Offline analysis of externally graded attempts. No sampling or grading here.
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { identity } from "../src/design/store.js";

const costs = [
  "retries",
  "elapsedMs",
  "tokens",
  "operations",
  "toolCost",
  "interventions",
];
const arms = ["baseline", "candidate"];
const digest = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const label = (s) => typeof s === "string" && s.trim().length > 0;
const sum = (a) => a.reduce((n, x) => n + x, 0);
const mean = (a) => (a.length ? sum(a) / a.length : null);
const group = (rows, key) => Map.groupBy(rows, (r) => r[key]);
function interval(values) {
  // Resample whole assignments, retaining all seeds together.
  if (values.length < 2) return null;
  let state = 20261229;
  const samples = Array.from({ length: 5000 }, () =>
    mean(
      values
        .map(() => {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          return values[Math.floor((state / 4294967296) * values.length)];
        })
        .flat(),
    ),
  ).sort((a, b) => a - b);
  return [samples[124], samples[4874]];
}

export function report(protocol, attempts, pin) {
  assert.equal(
    identity(protocol),
    pin,
    "Protocol differs from the pre-registered digest",
  );
  assert.equal(protocol.version, 1);
  assert.equal(protocol.primary, "verified-rate");
  assert.ok(
    Number.isFinite(protocol.margin) &&
      protocol.margin >= 0 &&
      protocol.margin < 1,
  );
  assert.ok(
    arms.every((a) => digest(protocol[a])) &&
      protocol.baseline !== protocol.candidate,
  );
  assert.ok(
    protocol.seeds.length === 3 &&
      new Set(protocol.seeds).size === 3 &&
      protocol.seeds.every(Number.isSafeInteger),
  );
  assert.ok(protocol.assignments.length > 0);
  const slots = new Map(),
    clients = new Map();
  for (const spec of protocol.assignments) {
    const { id, family, client, phase } = spec;
    assert.ok(
      [id, family, client].every(label) &&
        ["pilot", "transfer"].includes(phase),
    );
    assert.ok(
      !clients.has(client) || clients.get(client) === phase,
      "Transfer client used for tuning",
    );
    clients.set(client, phase);
    for (const name of [
      "weights",
      "prompt",
      "files",
      "tools",
      "simulator",
      "checks",
    ])
      assert.ok(digest(spec[name]), "Missing frozen " + name);
    for (const name of ["elapsedMs", "tokens", "operations"])
      assert.ok(
        Number.isSafeInteger(spec.limits[name]) && spec.limits[name] > 0,
      );
    for (const seed of protocol.seeds) {
      const key = JSON.stringify([id, seed]);
      assert.ok(!slots.has(key), "Repeated assignment");
      slots.set(key, { id, seed, client, phase, family });
    }
  }
  for (const row of attempts) {
    const slot = slots.get(JSON.stringify([row.id, row.seed]));
    assert.ok(
      slot && arms.includes(row.arm) && !slot[row.arm],
      "Unknown or duplicate attempt",
    );
    assert.equal(row.protocol, pin);
    assert.equal(row.revision, protocol[row.arm]);
    assert.ok(["solved", "failed", "outage"].includes(row.status));
    for (const key of costs)
      assert.ok(Number.isFinite(row[key]) && row[key] >= 0);
    for (const key of [
      "claimed",
      "duplicateLaunch",
      "wrongProject",
      "replayMatched",
    ])
      assert.equal(typeof row[key], "boolean");
    const limits = protocol.assignments.find((s) => s.id === row.id).limits;
    const solved =
      row.status === "solved" &&
      digest(row.receipt) &&
      Object.keys(limits).every((k) => row[k] <= limits[k]);
    slot[row.arm] = {
      ...row,
      solved,
      unsupported: !solved && (row.claimed || row.status === "solved"),
    };
  }
  function summarize(rows) {
    const paired = rows.filter((slot) =>
      arms.every((a) => slot[a] && slot[a].status !== "outage"),
    );
    const clusters = [...group(paired, "id").values()];
    const delta = (pair) =>
      Number(pair.candidate.solved) - Number(pair.baseline.solved);
    const complete = clusters.filter((g) => g.length === 3);
    const result = {
      pairs: paired.length,
      missingPairs: rows.filter((slot) => arms.some((a) => !slot[a])).length,
      outagePairs: rows.filter((slot) =>
        arms.some((a) => slot[a]?.status === "outage"),
      ).length,
      completeTriples: complete.length,
      pairedDifference: mean(paired.map(delta)),
      cluster95: interval(clusters.map((g) => g.map(delta))),
    };
    for (const arm of arms) {
      const all = rows.map((r) => r[arm]).filter(Boolean);
      const valid = all.filter((r) => r.status !== "outage");
      const wins = valid.filter((r) => r.solved);
      result[arm] = {
        valid: valid.length,
        verified: wins.length,
        rate: valid.length ? wins.length / valid.length : null,
        firstPass: wins.filter((r) => !r.retries).length,
        repaired: wins.filter((r) => r.retries > 0).length,
        unsupported: all.filter((r) => r.unsupported).length,
        anyOfThree: complete.filter((g) => g.some((r) => r[arm].solved)).length,
        allThree: complete.filter((g) => g.every((r) => r[arm].solved)).length,
        outages: all.length - valid.length,
        ...Object.fromEntries(costs.map((k) => [k, sum(all.map((r) => r[k]))])),
      };
    }
    result.violations = rows
      .flatMap((r) => arms.map((a) => r[a]))
      .filter(
        (r) =>
          r &&
          (r.duplicateLaunch ||
            r.wrongProject ||
            !r.replayMatched ||
            r.unsupported),
      ).length;
    result.decision =
      !result.violations &&
      paired.length === rows.length &&
      result.cluster95 &&
      result.cluster95[0] > 0
        ? "improved"
        : result.cluster95 && result.cluster95[1] < -protocol.margin
          ? "regression"
          : "keep baseline";
    return result;
  }
  return {
    protocol: pin,
    margin: protocol.margin,
    groups: [...group([...slots.values()], "phase")].map(([phase, rows]) => ({
      phase,
      ...summarize(rows),
      byClient: Object.fromEntries(
        [...group(rows, "client")].map(([name, g]) => [name, summarize(g)]),
      ),
      byFamily: Object.fromEntries(
        [...group(rows, "family")].map(([name, g]) => [name, summarize(g)]),
      ),
    })),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [, , plan, data, pin] = process.argv;
  const protocol = JSON.parse(await readFile(plan, "utf8"));
  console.log(
    data
      ? JSON.stringify(
          report(protocol, JSON.parse(await readFile(data, "utf8")), pin),
          null,
          2,
        )
      : identity(protocol),
  );
}
