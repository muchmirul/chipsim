import { checksForTarget, projectSummary } from "../design/service.js";
import { orderTasks } from "../design/project.js";

const netlist = (task) =>
  task.outputs?.some((out) => ["netlist", "netlist-graph"].includes(out.kind));
const layout = (task) => task.outputs?.some((out) => out.kind === "layout");
const simulation = (check) =>
  ["simulation", "tests", "replay-assessment"].includes(check);
const formal = ({ check, definition }) =>
  check === "formal" ||
  (check === "lean-refinement" && definition.adapter === "leanhardware");
const terminal = new Set(["completed", "failed", "cancelled", "interrupted"]);
const accepted = (stage) => ["verified", "reported"].includes(stage.status);

export function stageAccepted(stage) {
  return accepted(stage);
}

export function activeJob(job) {
  return !terminal.has(job.state);
}

export function targetSummary(config, target) {
  try {
    const tasks = new Set(orderTasks(config, target));
    const required = (config.targets[target].requiredChecks || []).flatMap(
      (key) => {
        const [task, check] = key.split(":");
        return tasks.has(task)
          ? [{ task, check, definition: config.tasks[task] }]
          : [];
      },
    );
    const checks = required.map((r) => r.check);
    const outputs = required.filter((r) => r.check === "outputs");
    const timing = checks.includes("timing");
    return {
      target,
      tasks: tasks.size,
      goals: [
        ...(checks.some((check) => ["elaboration", "lint"].includes(check))
          ? ["rtl"]
          : []),
        ...(checks.some(simulation) ? ["simulation"] : []),
        ...(required.some(formal) ? ["formal"] : []),
        ...(checks.includes("equivalence") ? ["equivalence"] : []),
        ...(required.some(
          (entry) =>
            simulation(entry.check) ||
            formal(entry) ||
            ["equivalence", "wire-framing"].includes(entry.check),
        )
          ? ["verification"]
          : []),
        ...(outputs.some(
          (r) =>
            netlist(r.definition) &&
            (r.definition.options?.operation === "synthesis" ||
              !["orfs", "tinytapeout"].includes(r.definition.adapter)),
        )
          ? ["synthesis"]
          : []),
        ...(outputs.some((r) => layout(r.definition)) ? ["physical"] : []),
        ...(timing ? ["timing"] : []),
        ...(timing && checks.includes("drc") && checks.includes("lvs")
          ? ["signoff"]
          : []),
      ],
    };
  } catch (error) {
    return { target, tasks: null, goals: [], diagnostic: error.message };
  }
}

export function rankedTargets(targets, goal) {
  return targets
    .filter((item) => item.goals.includes(goal))
    .sort((a, b) => a.tasks - b.tasks || a.target.localeCompare(b.target));
}

function verdict(required) {
  const kinds = new Set(required.map((r) => r.verdict));
  for (const [value, status] of [
    ["invalid", "invalid"],
    ["stale", "stale"],
    ["fail", "failed"],
    ["inconclusive", "inconclusive"],
    ["missing", "missing"],
  ]) {
    if (kinds.has(value)) return status;
  }
  return "inconclusive";
}

function timingScope(check, artifacts, task) {
  const context =
    check.context ||
    artifacts.find((a) => check.artifacts.includes(a.id))?.context ||
    {};
  const corners = Array.isArray(context.corners)
    ? context.corners
    : [context.corner];
  if (
    !context.stage ||
    !context.units?.time ||
    !context.constraints?.length ||
    !corners.length ||
    corners.some((corner) => typeof corner !== "string" || !corner.trim())
  )
    return null;
  // In generic flows a separate required timing task declares each analyzed corner.
  // The captured check and linked report give the observed context.
  return {
    ...context,
    corners,
    expectedCorner: task?.options?.context?.corner,
  };
}

export async function inspectLifecycleTarget(
  root,
  store,
  config,
  target,
  runId,
  goal,
) {
  const summary = await projectSummary(root, {
    target,
    runId,
    latestOnly: !runId,
    recoverJobs: false,
  });
  const active = runId ? null : summary.jobs.find(activeJob);
  if (active)
    return {
      status: "active",
      reason: "A job for the selected target is active",
      job: active.id,
    };
  const run = summary.runs[0];
  if (summary.errors.length && !run)
    return {
      status: "blocked",
      reason: summary.errors[0],
      missing: summary.errors,
    };
  if (!run) {
    const last = summary.jobs[0];
    if (last && last.state !== "completed")
      return {
        status: "failed",
        reason: "The selected target's last job did not publish a run",
        job: last.id,
      };
    return {
      status: "missing",
      reason: "No captured run for the selected target",
    };
  }
  const evaluated = await checksForTarget(root, target, run.id, summary);
  const required = evaluated.required;
  const evidence = {
    run: run.id,
    checks: (evaluated.checks || [])
      .filter((check) => required.some((r) => r.check === check.id))
      .map((check) => ({
        id: check.id,
        name: check.name,
        task: check.subject.task,
        verdict: required.find((r) => r.check === check.id).verdict,
        scope: check.scope,
        assumptions: check.assumptions,
        context: check.context,
        artifacts: check.evidence,
      })),
    artifacts: run.valid ? run.artifacts.slice(0, 64) : [],
    artifactCount: run.valid ? run.artifacts.length : 0,
    requirements: evaluated.requirementResults || [],
    requirementCoverage: evaluated.requirementCoverage,
  };
  if (!evaluated.ready)
    return {
      status: !run.valid
        ? "invalid"
        : run.stale === true
          ? "stale"
          : verdict(required),
      reason:
        evaluated.reason ||
        "Required target checks or requirement evidence are incomplete",
      job: run.job,
      evidence,
      missing: required.filter((r) => r.verdict !== "pass").map((r) => r.name),
    };

  if (["timing", "signoff"].includes(goal)) {
    const artifacts = await Promise.all(
      run.artifacts.map((id) => store.get(id, "artifact")),
    );
    const timing = evidence.checks.filter((c) => c.name === "timing");
    for (const check of timing) {
      const task = config.tasks[check.task];
      const scope = timingScope(check, artifacts, task);
      const requested = task.options?.context?.requiredCorners;
      if (
        !scope ||
        (scope.expectedCorner &&
          !scope.corners.includes(scope.expectedCorner)) ||
        (requested !== undefined &&
          (!Array.isArray(requested) ||
            !requested.length ||
            requested.some((corner) => !scope.corners.includes(corner))))
      )
        return {
          status: "inconclusive",
          reason:
            "Timing evidence needs captured SDC, stage, time units, and the declared corner",
          evidence,
        };
      check.context = scope;
    }
  }

  if (["synthesis", "physical"].includes(goal)) {
    const kind = goal === "synthesis" ? netlist : layout;
    const tasks = new Set(
      evidence.checks
        .filter((c) => c.name === "outputs" && kind(config.tasks[c.task]))
        .map((c) => c.task),
    );
    const artifacts = await Promise.all(
      run.artifacts.map((id) => store.get(id, "artifact")),
    );
    const observed = artifacts.some(
      (a) =>
        tasks.has(a.producer.task) &&
        a.completeness === "complete" &&
        a.payload.bytes &&
        (goal === "synthesis"
          ? ["netlist", "netlist-graph"].includes(a.kind)
          : a.kind === "layout"),
    );
    if (!observed)
      return {
        status: "inconclusive",
        reason: "The run did not produce the requested complete output",
        evidence,
      };
  }
  return {
    status: "verified",
    reason: "Current target policy and the requested checks pass",
    evidence,
  };
}
