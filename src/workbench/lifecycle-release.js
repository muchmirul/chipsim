import { identity, json } from "../design/store.js";
import { verifyEvidence } from "../design/evidence.js";
import { environmentFromRun } from "../manufacturing/bootstrap.js";
import { releaseStatus } from "../manufacturing/release.js";
import { activeJob } from "./lifecycle-targets.js";

async function serviceRequest(store, job, operation) {
  const plan = await store.get(job.plan, "execution-plan");
  return plan.tasks.find(
    (t) =>
      t.definition.adapter === "@manufacturing" &&
      t.definition.options?.operation === operation,
  )?.definition.options.request;
}

export async function inspectSetup(root, store, jobs, profile) {
  for (const job of jobs.filter((j) => j.target === "manufacturing-setup")) {
    const request = await serviceRequest(store, job, "setup");
    if (request?.profile !== profile.id) continue;
    if (activeJob(job)) return { job: job.id };
    if (job.state === "completed" && job.ready && job.run) {
      try {
        await environmentFromRun(root, job.run, profile);
        return { run: job.run };
      } catch (error) {
        return { reason: error.message };
      }
    }
    return {
      reason: job.error || "Last setup did not publish a ready environment",
    };
  }
  return {};
}

export async function inspectRelease(
  root,
  store,
  jobs,
  runId,
  packageRequested,
  targetResult,
) {
  const status = await releaseStatus(root, runId, {
    allowMetadataParser: false,
    inspectOnly: true,
  });
  const evidence = {
    ...targetResult.evidence,
    run: status.run,
    proofs: status.verification?.proofs,
    requirements:
      status.verification?.requirementResults ||
      targetResult.evidence?.requirements,
    deliverables: status.deliverables.slice(0, 30),
  };
  const parser =
    status.blockers.length === 1 &&
    status.blockers[0].includes(
      "YAML metadata requires explicit release_status",
    );
  if (
    !status.ready &&
    !(parser && packageRequested && targetResult.status === "verified")
  ) {
    return {
      status: parser
        ? "inconclusive"
        : targetResult.status === "verified"
          ? "blocked"
          : targetResult.status,
      reason: parser
        ? "Inspect the selected run through release_status to evaluate YAML metadata"
        : status.blockers[0],
      missing: status.blockers.slice(0, 24),
      evidence,
      ...(parser ? { inspectRelease: status.run } : {}),
      job: targetResult.job,
    };
  }

  if (!packageRequested)
    return {
      status: "verified",
      reason: "The selected release passes its native policy",
      evidence,
    };

  for (const job of jobs.filter((j) => j.target === "manufacturing-package")) {
    const request = await serviceRequest(store, job, "package");
    if (request?.run !== status.run) continue;
    if (activeJob(job))
      return {
        status: "active",
        reason: "The selected release is being packaged",
        job: job.id,
        evidence,
      };
    if (job.state !== "completed" || !job.ready || !job.run) continue;
    try {
      const run = await verifyEvidence(store, job.run);
      if (
        run.target !== "manufacturing-package" ||
        !run.readiness.ready ||
        run.state !== "completed"
      )
        continue;
      const artifacts = await Promise.all(
        run.artifacts.map((id) => store.get(id, "artifact")),
      );
      const manifest = artifacts.find(
        (a) => a.path === "release-manifest.json",
      );
      const archive = artifacts.find(
        (a) =>
          a.path === "submission.zip" &&
          a.completeness === "complete" &&
          a.payload.bytes > 0,
      );
      const recorded =
        manifest && (await json(store.blobPath(manifest.payload.sha256)));
      const companions = ["SHA256SUMS", "evidence.zip"].every((path) =>
        artifacts.some(
          (a) =>
            a.path === path &&
            a.completeness === "complete" &&
            a.payload.bytes > 0,
        ),
      );
      if (
        archive &&
        companions &&
        recorded?.run === status.run &&
        recorded.policy &&
        identity(recorded.policy) === identity(status.comparison)
      ) {
        return {
          status: "verified",
          reason:
            "The selected release has a verified local submission archive",
          evidence: {
            ...evidence,
            packageRun: run.id,
            archive: { id: archive.id, ...archive.payload },
            packageArtifacts: run.artifacts.slice(0, 24),
          },
        };
      }
    } catch {
      // A damaged package remains in the evidence store for diagnosis.
    }
  }
  if (parser)
    return {
      status: "inconclusive",
      reason:
        "Inspect the selected run through release_status to evaluate YAML metadata, then package if ready",
      evidence,
      inspectRelease: status.run,
    };
  return {
    status: "missing",
    reason: "Package the verified release to produce a local tapeout archive",
    evidence,
    packageRun: status.run,
  };
}
