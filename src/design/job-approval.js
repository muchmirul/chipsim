import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { atomic, json, recordId } from "./store.js";
import { problem } from "../workbench/files.js";

export function requiresApproval(plan) {
  return (
    plan.policy.approval === "one-shot" ||
    plan.tasks.some((task) => task.definition.adapter === "gate-replay")
  );
}

export async function oneShotApproval(
  store,
  root,
  plan,
  { requestId, reuse, expectedPlan },
) {
  if (!requiresApproval(plan)) return null;
  if (expectedPlan !== plan.id || !requestId || reuse !== false)
    throw problem(
      "APPROVAL_REQUIRED",
      "A scored job requires the reviewed plan ID, stable requestId and reuse:false",
    );
  const grantPath = join(store.root, "approvals", recordId(plan.id) + ".json");
  const grant = await json(grantPath, 16384).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (
    grant?.format !== "chipsim-job-approval" ||
    grant.version !== 1 ||
    grant.root !== root ||
    grant.projectId !== plan.projectId ||
    grant.target !== plan.target ||
    grant.plan !== plan.id
  )
    throw problem(
      "APPROVAL_REQUIRED",
      "No operator grant matches this project, target and plan",
    );
  const claimPath = join(store.root, "approval-claims", plan.id + ".json");
  const claim = await json(claimPath, 16384).catch((error) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  if (claim && claim.requestId !== requestId)
    throw problem(
      "APPROVAL_SPENT",
      "This plan has already consumed its one-shot grant",
    );
  if (grant.requestId !== requestId)
    throw problem(
      "APPROVAL_REQUIRED",
      "Request ID differs from the operator grant",
    );
  return {
    claimedJob: claim?.job,
    consume: (job) => atomic(claimPath, { job, requestId }),
  };
}

// A server may stop after committing the claim and before publishing the
// request alias. The accepted state is still reachable without starting again.
export async function approvalJobForRequest(store, requestId) {
  const directory = join(store.root, "approval-claims");
  const files = await readdir(directory).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  for (const path of files) {
    if (!/^[a-f0-9]{64}\.json$/.test(path)) continue;
    const claim = await json(join(directory, path), 16384);
    if (claim.requestId === requestId) return claim.job;
  }
  return null;
}
