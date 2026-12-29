import { join } from "node:path";
import {
  Store,
  atomic,
  fileDigest,
  identity,
  json,
  recordId,
} from "../design/store.js";
import { cancelJob, jobStatus, startJob, terminal } from "../design/jobs.js";
import { checksForTarget, projectAcceptance } from "../design/service.js";
import { manufacturingTool } from "../manufacturing/service.js";
import { problem, readText, safePath, withProjectLock } from "./files.js";

import { goals, stages } from "./lifecycle-catalog.js";
import { verifyEvidence } from "../design/evidence.js";
const path = "chipsim.workflow.json";
const name = (value) =>
  typeof value === "string" && /^[a-zA-Z][\w.-]{0,63}$/.test(value);
const kinds = new Set([
  "target",
  "setup",
  "acceptance",
  "package",
  "decision",
  "edit",
  "handoff",
]);

function location(root, id) {
  return join(root, ".chipsim", "workflows", recordId(id));
}
async function readPipeline(root) {
  const file = await readText(root, path);
  const config = JSON.parse(file.text);
  const used = new Set();
  if (
    config?.format !== "chipsim-workflow" ||
    config.version !== 1 ||
    !Array.isArray(config.stages) ||
    !config.stages.length ||
    config.stages.length > 32
  )
    throw Error("Expected chipsim-workflow version 1 with 1–32 stages");
  if (config.goal !== undefined && !Object.hasOwn(goals, config.goal))
    throw Error("Unknown workflow goal");
  if (
    config.maxLaunches !== undefined &&
    (!Number.isSafeInteger(config.maxLaunches) ||
      config.maxLaunches < 1 ||
      config.maxLaunches > 128)
  )
    throw Error("Expected a launch budget of 1–128");
  if (
    config.assumptions !== undefined &&
    (!Array.isArray(config.assumptions) ||
      config.assumptions.length > 32 ||
      config.assumptions.some(
        (a) => typeof a !== "string" || !a.trim() || a.length > 512,
      ))
  )
    throw Error("Invalid workflow assumptions");
  for (const stage of config.stages) {
    if (
      !name(stage?.id) ||
      (stage.lifecycle !== undefined &&
        !Object.hasOwn(stages, stage.lifecycle)) ||
      used.has(stage.id) ||
      !kinds.has(stage.kind) ||
      (stage.kind === "target" && !name(stage.target)) ||
      (stage.kind === "setup" && !name(stage.profile)) ||
      (["decision", "edit", "handoff"].includes(stage.kind) &&
        (typeof stage.prompt !== "string" ||
          !stage.prompt.trim() ||
          stage.prompt.length > 2048))
    )
      throw Error("Invalid configured workflow stage");
    if (
      stage.kind === "package" &&
      !config.stages
        .slice(0, used.size)
        .some((item) => item.kind === "acceptance")
    )
      throw Error("A package stage requires a preceding acceptance stage");
    used.add(stage.id);
  }
  return {
    sha256: file.sha256,
    goal: config.goal ?? null,
    assumptions: config.assumptions ?? [],
    maxLaunches: config.maxLaunches ?? null,
    stages: config.stages.map(
      ({ id, kind, target, profile, prompt, lifecycle }) => ({
        ...(lifecycle
          ? {
              lifecycle,
              dependencies: stages[lifecycle].dependencies,
              guide: stages[lifecycle].uri,
            }
          : {}),
        id,
        kind,
        ...(kind === "target" ? { target } : {}),
        ...(kind === "setup" ? { profile } : {}),
        ...(["decision", "edit", "handoff"].includes(kind) ? { prompt } : {}),
      }),
    ),
  };
}

export async function workflowStart(root, requestId, candidate = null) {
  const id = identity({ operation: "workflow", requestId });
  const dir = location(root, id);
  return withProjectLock(dir, async () => {
    const stateFile = join(dir, "state.json");
    const previous = await json(stateFile).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (previous) return workflowRunStatus(root, id);
    const pipeline = await readPipeline(root);
    const state = {
      format: "chipsim-workflow-run",
      version: 1,
      id,
      requestId,
      pipelineSha256: pipeline.sha256,
      project: root,
      candidate,
      goal: pipeline.goal,
      assumptions: pipeline.assumptions,
      maxLaunches: pipeline.maxLaunches,
      launches: 0,
      status: "paused",
      cursor: 0,
      steps: pipeline.stages.map((stage) => ({ ...stage, status: "pending" })),
    };
    await atomic(stateFile, state);
    return state;
  });
}

async function checkpoint(root, state) {
  if (state.project && state.project !== root)
    throw problem("WORKFLOW_CHANGED", "Workflow project identity changed");
  const store = new Store(root);
  for (let index = 0; index < state.cursor; index++) {
    const step = state.steps[index];
    try {
      if (step.record) {
        const asset = await fileDigest(await safePath(root, step.record.path));
        if (asset.sha256 !== step.record.sha256 || !asset.bytes) return index;
      }
      if (
        step.kind === "target" &&
        !(await checksForTarget(root, step.target, step.run)).ready
      )
        return index;
      if (
        step.kind === "acceptance" &&
        !(await projectAcceptance(root, step.run)).ready
      )
        return index;
      if (["package", "setup"].includes(step.kind))
        await verifyEvidence(store, step.run);
    } catch {
      return index;
    }
  }
  return null;
}
async function savedState(root, id) {
  return json(join(location(root, id), "state.json"));
}
export async function workflowRunStatus(root, id) {
  const state = await savedState(root, id);
  if (state.status === "cancelled") return state;
  if ((await readPipeline(root)).sha256 !== state.pipelineSha256)
    throw problem(
      "WORKFLOW_CHANGED",
      "The workflow definition changed. Review a new workflow.",
    );
  const reopen = await checkpoint(root, state);
  if (reopen !== null)
    return {
      ...state,
      status: "paused",
      reopen,
      reason:
        "A completed stage needs review. Resume to reconcile the checkpoint.",
    };
  return state;
}

export async function workflowResume(
  root,
  { workflow, expectedPlan, setup = false, record, retry = false },
) {
  const directory = location(root, workflow);
  return withProjectLock(directory, async () => {
    const state = await savedState(root, workflow);
    if (state.status === "cancelled") return state;
    const pipeline = await readPipeline(root);
    if (pipeline.sha256 !== state.pipelineSha256)
      throw problem(
        "WORKFLOW_CHANGED",
        "The workflow definition changed. Start a new request for the new definition",
      );
    const store = new Store(root);
    const save = async (status, reason) => {
      Object.assign(state, { status, reason });
      await atomic(join(directory, "state.json"), state);
      return state;
    };
    const reopen = await checkpoint(root, state);
    if (reopen !== null) {
      const current = state.steps[state.cursor];
      // Reconcile a lost launch reply before invalidating its request.
      if (current?.requestId) {
        const job =
          current.job ??
          (
            await json(
              join(
                store.root,
                "requests",
                identity(current.requestId) + ".json",
              ),
            ).catch((error) => {
              if (error.code !== "ENOENT") throw error;
            })
          )?.id;
        if (job && !terminal.has((await jobStatus(store, job)).state))
          return save(
            "running",
            "A dependency changed. Finish or cancel the current job before reopening stages.",
          );
        if (job) current.job = job;
      }
      for (let i = reopen; i < state.steps.length; i++) {
        const old = state.steps[i];
        if (!old.requestId && !old.record && !old.run) continue;
        const { history = [], ...previous } = old;
        state.steps[i] = {
          ...pipeline.stages[i],
          status: "pending",
          retries: (old.retries ?? 0) + 1,
          history: [...history, previous].slice(-4),
        };
      }
      state.cursor = reopen;
      return save(
        "paused",
        "Reopened " +
          state.steps[reopen].id +
          " and subsequent stages. Review fresh evidence and approvals.",
      );
    }
    if (state.status === "completed") return state;
    let approvals = { expectedPlan, setup, record, retry };
    while (state.cursor < state.steps.length) {
      const step = state.steps[state.cursor];
      if (step.status === "failed" && approvals.retry) {
        step.retries = (step.retries ?? 0) + 1;
        delete step.job;
        delete step.reviewedPlan;
        delete step.requestId;
        delete step.run;
        step.status = "pending";
      }
      if (step.status === "failed")
        return save(
          "paused",
          "Inspect the failed job and explicitly retry this stage",
        );
      if (step.kind === "acceptance") {
        const acceptance = await projectAcceptance(root);
        if (!acceptance.ready)
          return save("paused", acceptance.blockers.join("\n"));
        step.run = acceptance.run;
      } else if (["decision", "edit", "handoff"].includes(step.kind)) {
        if (!approvals.record) return save("paused", step.prompt);
        const asset = await fileDigest(
          await safePath(root, approvals.record.path),
        );
        if (asset.sha256 !== approvals.record.sha256 || !asset.bytes)
          throw problem(
            "WORKFLOW_EVIDENCE_MISMATCH",
            "The stage record is empty or differs from its reviewed digest",
          );
        step.record = approvals.record;
      } else {
        if (step.kind === "package") {
          const acceptance = await projectAcceptance(root);
          if (!acceptance.ready)
            return save("paused", acceptance.blockers.join("\n"));
          const release = state.steps
            .slice(0, state.cursor)
            .findLast(
              (entry) =>
                entry.kind === "target" &&
                entry.target === "release" &&
                entry.run,
            );
          if (!release)
            return save(
              "paused",
              "A verified local archive requires a preceding release target run",
            );
          step.releaseRun = release.run;
        }
        if (!step.requestId) {
          if (state.maxLaunches != null && state.launches >= state.maxLaunches)
            return save(
              "paused",
              "Launch budget exhausted. Review a new workflow before continuing.",
            );
          if (step.kind === "target" && !approvals.expectedPlan)
            return save(
              "paused",
              "Review the target plan and resume with expectedPlan",
            );
          if (step.kind === "setup" && !approvals.setup)
            return save(
              "paused",
              "Approve the configured environment setup before resuming",
            );
          state.launches = (state.launches ?? 0) + 1;
          if (step.kind === "setup") step.approved = true;
          step.requestId =
            workflow + ":" + state.cursor + ":" + (step.retries ?? 0);
          if (step.kind === "target")
            step.reviewedPlan = approvals.expectedPlan;
          await save("running");
        }
        // A request is persisted before launch. After reconnect the managed
        // job API recovers that request even if its reply was never received.
        let job;
        try {
          if (step.job) job = await jobStatus(store, step.job);
          else if (step.kind === "target")
            job = await startJob(root, step.target, {
              requestId: step.requestId,
              expectedPlan: step.reviewedPlan,
            });
          else if (step.kind === "setup")
            job = await manufacturingTool(root, "environment_setup", {
              profile: step.profile,
              requestId: step.requestId,
            });
          else
            job = await manufacturingTool(root, "release_package", {
              run: step.releaseRun,
              requestId: step.requestId,
            });
        } catch (error) {
          if (!step.job) {
            step.status = "failed";
            return save("paused", error.message);
          }
          throw error;
        }
        step.job = job.id;
        if (!terminal.has(job.state)) return save("running");
        if (
          job.state !== "completed" ||
          job.ready !== true ||
          (step.kind === "target" &&
            !(await checksForTarget(root, step.target, job.run)).ready)
        ) {
          step.status = "failed";
          step.run = job.run ?? null;
          return save(
            "paused",
            "The stage has failed or its current checks do not pass",
          );
        }
        step.run = job.run;
        if (step.kind === "package") {
          const run = await verifyEvidence(store, job.run);
          const artifacts = await Promise.all(
            run.artifacts.map((id) => store.get(id, "artifact")),
          );
          step.archives = artifacts
            .filter((a) => a.path.endsWith(".zip"))
            .map((a) => ({
              artifact: a.id,
              sha256: a.payload.sha256,
              bytes: a.payload.bytes,
            }));
          if (!step.archives.length) {
            step.status = "failed";
            return save("paused", "Verified package archive missing");
          }
        }
      }
      step.status = "completed";
      state.cursor++;
      approvals = {};
      // Persist completed work before attempting the next configured stage.
      await save("running");
    }
    return save("completed");
  });
}

export async function workflowCancel(root, id) {
  const directory = location(root, id);
  return withProjectLock(directory, async () => {
    const state = await savedState(root, id);
    if (["completed", "cancelled"].includes(state.status)) return state;
    const store = new Store(root);
    const step = state.steps[state.cursor];
    const binding =
      step?.requestId &&
      (await json(
        join(store.root, "requests", identity(step.requestId) + ".json"),
      ).catch((error) => {
        if (error.code === "ENOENT") return null;
        throw error;
      }));
    const job = step?.job || binding?.id;
    if (job) await cancelJob(store, job);
    state.status = "cancelled";
    delete state.reason;
    await atomic(join(directory, "state.json"), state);
    return state;
  });
}
