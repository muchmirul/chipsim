import { Store, identity } from "../design/store.js";
import { checksForTarget } from "../design/service.js";
import { jobStatus } from "../design/jobs.js";

// One challenger per decision. This is read-only, with no implied promotion,
// layout signoff or authorization to spend another workflow launch.
export async function assessPair(comparison, projects, objective) {
  const { check, field, unit, kind, library, constraints, activity, design } =
    objective;
  const reasons = [];
  const evidence = await Promise.all(
    projects.map(async (root, index) => {
      const store = new Store(root);
      const id = index ? comparison.right : comparison.left;
      const run = await store.get(id, "run");
      const snapshot = await store.get(run.snapshot, "input-snapshot");
      const captured = await store.get(run.plan, "execution-plan");
      const current = await checksForTarget(root, run.target, id);
      const job = await jobStatus(store, run.job).catch(() => null);
      if (
        !current.ready ||
        current.changes?.length ||
        current.required.some((c) => c.verdict !== "pass") ||
        !current.required.some((c) => c.name === check) ||
        current.requirementResults?.some((r) => r.verdict !== "pass")
      )
        reasons.push("Missing, failed or stale required evidence for " + id);
      const metricTask = captured.tasks.find(
        (t) => t.task === check.split(":")[0],
      );
      const fixed = [
        library,
        constraints,
        ...(kind === "power" ? [activity] : []),
      ];
      if (
        new Set([...fixed, design]).size !== fixed.length + 1 ||
        fixed.some(
          (path) =>
            !metricTask?.inputs.some((i) => i.path === path && i.sha256),
        ) ||
        !/\.lib(?:\.gz)?$/i.test(library) ||
        !constraints.endsWith(".sdc") ||
        !/\.(?:sv|v|vhdl|vhd)$/i.test(design) ||
        [...fixed, design].some(
          (path) =>
            !path || !snapshot.inputs.some((i) => i.path === path && i.sha256),
        )
      )
        reasons.push("Missing or overlapping input roles");
      const inputs = snapshot.inputs
        .filter((i) => i.path !== design)
        .map(({ path, sha256 }) => ({ path, sha256 }))
        .sort((a, b) => a.path.localeCompare(b.path));
      const frozen = identity({
        target: run.target,
        config: snapshot.config,
        lock: snapshot.lock,
        runtime: snapshot.runtime,
        inputs,
        policy: captured.policy,
        tools: captured.tasks.map((t) => [t.profile, t.dependencies, t.tools]),
      });
      return {
        id,
        frozen,
        snapshot: run.snapshot,
        attempts: run.attempts.length,
        elapsedMs:
          job?.generation === run.generation
            ? Date.parse(job.updated) - Date.parse(job.created)
            : null,
      };
    }),
  );
  if (evidence[0].frozen !== evidence[1].frozen)
    reasons.push("Target, toolchain or fixed inputs changed");
  const row = comparison.checks.find((c) => c.name === check);
  const metrics =
    row?.metrics.filter((m) => m.field === field && m.unit === unit) ?? [];
  const metric = metrics[0];
  const context = row?.left?.context;
  if (
    !row?.matchingReportedContext ||
    !context?.stage ||
    !Array.isArray(context.constraints) ||
    !context.constraints.some(
      (item) => item.path === constraints && item.sha256,
    ) ||
    (kind === "slack" && context.units?.time !== unit) ||
    (kind !== "slack" && context.units?.[kind] !== unit) ||
    (context.requiredCorners?.length &&
      (!Array.isArray(context.requiredCorners) ||
        !context.requiredCorners.every((corner) =>
          [
            context.corner,
            ...(Array.isArray(context.corners) ? context.corners : []),
          ].includes(corner),
        ))) ||
    !context?.corner ||
    !String(context.corner).trim() ||
    metrics.length !== 1 ||
    !metric.comparable ||
    row.left.verdict !== "pass" ||
    row.right.verdict !== "pass"
  )
    reasons.push(
      "Missing or incompatible stage, corner, unit, scope or metric",
    );
  if (
    kind === "power" &&
    (!activity || !["estimated", "measured"].includes(context?.powerMethod))
  )
    reasons.push("Power requires frozen activity and a reported power method");
  const eligible = !reasons.length;
  const improved =
    eligible && (kind === "slack" ? metric.delta > 0 : metric.delta < 0);
  return {
    eligible,
    reasons,
    retained: improved ? comparison.right : comparison.left,
    improved,
    objective,
    measurement: eligible ? metric : null,
    evidence,
    budget: 1,
    scope:
      "One challenger and the declared target checks only. Review the limiting constraint and rerun all required stages before applying a change.",
  };
}
