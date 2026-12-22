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
  for (const stage of config.stages) {
    if (
      !name(stage?.id) ||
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
    stages: config.stages.map(({ id, kind, target, profile, prompt }) => ({
      id,
      kind,
      ...(kind === "target" ? { target } : {}),
      ...(kind === "setup" ? { profile } : {}),
      ...(["decision", "edit", "handoff"].includes(kind) ? { prompt } : {}),
    })),
  };
}

export async function workflowStart(root, requestId) {
  const id = identity({ operation: "workflow", requestId });
  const dir = location(root, id);
  return withProjectLock(dir, async () => {
    const stateFile = join(dir, "state.json");
    const previous = await json(stateFile).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (previous) return previous;
    const pipeline = await readPipeline(root);
    const state = {
      format: "chipsim-workflow-run",
      version: 1,
      id,
      requestId,
      pipelineSha256: pipeline.sha256,
      status: "paused",
      cursor: 0,
      steps: pipeline.stages.map((stage) => ({ ...stage, status: "pending" })),
    };
    await atomic(stateFile, state);
    return state;
  });
}

export async function workflowRunStatus(root, id) {
  return json(join(location(root, id), "state.json"));
}

export async function workflowResume(
  root,
  { workflow, expectedPlan, setup = false, record, retry = false },
) {
  const directory = location(root, workflow);
  return withProjectLock(directory, async () => {
    const state = await workflowRunStatus(root, workflow);
    if (["completed", "cancelled"].includes(state.status)) return state;
    if ((await readPipeline(root)).sha256 !== state.pipelineSha256)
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
    const state = await workflowRunStatus(root, id);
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
