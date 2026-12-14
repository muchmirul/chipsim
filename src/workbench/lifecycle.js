import { loadDesign } from "../design/project.js";
import { listJobs } from "../design/jobs.js";
import { Store } from "../design/store.js";
import { manufacturingProfiles } from "../manufacturing/profiles.js";
import { pendingBootstrapReceipts } from "../manufacturing/bootstrap.js";
import { problem, readText, safePath } from "./files.js";
import { projectPreflight } from "./preflight.js";
import {
  goals,
  lifecycleUri,
  lifecycleVersion,
  stages,
} from "./lifecycle-catalog.js";
import {
  readLifecycleRecords,
  inspectLifecycleRecord,
} from "./lifecycle-records.js";
import {
  activeJob,
  inspectLifecycleTarget,
  rankedTargets,
  stageAccepted,
  targetSummary,
} from "./lifecycle-targets.js";
import { inspectRelease, inspectSetup } from "./lifecycle-release.js";

const stageIds = Object.keys(stages);
const nativeStages = {
  rtl: "rtl",
  verification: "verification",
  synthesis: "synthesis",
  physical: "physical",
  signoff: "signoff",
};
const handoffStages = new Set(["manufacturing", "bringup"]);

export async function workflowPlan(boundRoot, root, args) {
  const store = new Store(root);
  const { candidate = null, goal, from, through, profile, run } = args;
  if (!goal && (from || through || args.target || run || profile))
    throw problem(
      "INVALID_ARGUMENTS",
      "Select a goal before supplying workflow selectors",
    );
  const requested = goal ? goals[goal] : null;
  const lower = stageIds.indexOf(from ?? requested?.from);
  const upper = stageIds.indexOf(through ?? requested?.through);
  if (requested && lower > upper)
    throw problem(
      "INVALID_ARGUMENTS",
      "The from stage must precede or equal through",
    );

  const tool = (name, input = {}, needs = []) => ({
    kind: "tool",
    tool: "chipsim_" + name,
    arguments: candidate ? { ...input, candidate } : input,
    ...(needs.length ? { needs } : {}),
  });
  const author = (stage, workProduct = stage.exit) => ({
    kind: handoffStages.has(stage.id) ? "external" : "author",
    owner: stage.owner,
    workProduct,
    acceptance: stage.exit,
  });
  const observe = (job) => [
    tool("job_status", { job, waitMs: 10000 }),
    tool("job_logs", { job, offset: 0 }),
  ];
  const result = {
    version: lifecycleVersion,
    guide: lifecycleUri,
    root: boundRoot,
    activeRoot: root,
    candidate,
    goal: goal ?? null,
    status: goal ? "open" : "catalog",
    targets: [],
    stages: [],
    nextActions: [],
  };
  if (args.preflight) {
    try {
      result.preflight = {
        status: "match",
        ...(await projectPreflight(boundRoot, {
          ...args.preflight,
          candidate,
        })),
      };
    } catch (error) {
      if (error.code === "INVALID_ARGUMENTS") throw error;
      result.status = "blocked";
      result.preflight = {
        status: "mismatch",
        code: error.code,
        message: error.message,
        details: error.details,
      };
      return result;
    }
  }

  let config;
  try {
    await safePath(root, "chipsim.design.json");
    await safePath(root, "chipsim.lock.json");
    ({ config } = await loadDesign(root));
  } catch (error) {
    const missingDesign =
      error.code === "ENOENT" && error.path === root + "/chipsim.design.json";
    result.projectDiagnostic = {
      path:
        error.projectFile ||
        (error.path === root + "/chipsim.lock.json"
          ? "chipsim.lock.json"
          : "chipsim.design.json"),
      status: missingDesign ? "unconfigured" : "invalid",
      message: error.message,
    };
  }
  result.project = config ? { id: config.id, name: config.name ?? null } : null;
  result.targets = Object.keys(config?.targets || {})
    .sort()
    .map((name) => targetSummary(config, name));
  if (!goal) return { ...result, goals: Object.values(goals) };
  const included = stageIds.slice(lower, upper + 1);
  const scopedGoal = (id) =>
    id === requested.through &&
    Object.hasOwn(nativeStages, id) &&
    goal !== "lifecycle"
      ? goal
      : nativeStages[id];
  const packageRequested =
    goal === "tapeout" ||
    included.includes("manufacturing") ||
    included.includes("bringup");
  const manufacturingFlow =
    included.includes("signoff") &&
    (packageRequested || scopedGoal("signoff") === "signoff");
  if (manufacturingFlow) {
    const pending = await pendingBootstrapReceipts(root);
    if (pending.length) {
      const reason =
        "Resume the interrupted project bootstrap with its original requestId and metadata";
      const parameters = pending.length === 1 ? pending[0] : {};
      const input = Object.fromEntries(
        ["profile", "environment"]
          .filter((key) => parameters[key])
          .map((key) => [key, parameters[key]]),
      );
      const nextActions = [
        tool(
          "project_bootstrap",
          input,
          ["profile", "environment", "metadata", "requestId"].filter(
            (key) => !Object.hasOwn(input, key),
          ),
        ),
      ];
      return {
        ...result,
        status: "blocked",
        bootstrapRecovery: { reason, pending },
        nextActions,
        stages: included.map((id) => ({
          ...stageEntry(id),
          status: "blocked",
          reason,
          nextActions: id === "signoff" ? nextActions : [],
        })),
      };
    }
  }
  if (
    args.target &&
    !result.targets.some((entry) => entry.target === args.target)
  )
    throw problem(
      "INVALID_ARGUMENTS",
      "Unknown target in the selected project: " + args.target,
    );

  const nativeIncluded = included.filter((id) =>
    Object.hasOwn(nativeStages, id),
  );
  const endpoint = nativeIncluded.at(-1);
  if ((args.target || run) && !endpoint)
    throw problem(
      "INVALID_ARGUMENTS",
      "A target or run requires an included managed stage",
    );
  let selectedTarget = args.target;
  if (run) {
    const selected = await store.get(run, "run").catch(() => {
      throw problem(
        "WORKFLOW_RUN_UNAVAILABLE",
        "Run is missing or invalid in the selected project or candidate",
      );
    });
    if (selectedTarget && selected.target !== selectedTarget)
      throw problem(
        "INVALID_ARGUMENTS",
        "The selected run belongs to a different target",
      );
    selectedTarget = selected.target;
  }

  let settings;
  if (manufacturingFlow) {
    try {
      const { text } = await readText(root, "manufacturing.json");
      settings = JSON.parse(text);
      if (
        settings?.format !== "chipsim-manufacturing" ||
        settings.version !== 1 ||
        typeof settings.profile !== "string"
      )
        throw Error("Expected version 1 manufacturing settings");
    } catch (error) {
      settings = undefined;
      if (error.code !== "ENOENT")
        result.manufacturingDiagnostic = error.message;
    }
    if (settings && profile && profile !== settings.profile)
      throw problem(
        "INVALID_ARGUMENTS",
        "Requested profile differs from the configured manufacturing profile",
      );
  }
  if (profile && !included.includes("signoff"))
    throw problem(
      "INVALID_ARGUMENTS",
      "A manufacturing profile requires an included signoff stage",
    );
  const manufacturing = profile || settings?.profile;
  const profiles = manufacturing ? await manufacturingProfiles() : [];
  const selectedProfile = profiles.find((entry) => entry.id === manufacturing);
  if (manufacturing && !selectedProfile)
    throw problem(
      "INVALID_ARGUMENTS",
      "Unknown manufacturing profile: " + manufacturing,
    );
  result.profile = selectedProfile
    ? { id: selectedProfile.id, status: selectedProfile.status }
    : null;
  const jobs =
    config || selectedProfile ? await listJobs(store, { recover: false }) : [];
  const records = await readLifecycleRecords(root);
  if (records.diagnostic) result.recordsDiagnostic = records.diagnostic;

  let releaseTarget, release, archive, handoff;
  if (settings && config?.targets.release && included.includes("signoff")) {
    if (
      endpoint === "signoff" &&
      selectedTarget &&
      selectedTarget !== "release" &&
      packageRequested
    )
      throw problem(
        "INVALID_ARGUMENTS",
        "A verified local package requires the manufacturing release target",
      );
    if (
      !selectedTarget ||
      selectedTarget === "release" ||
      endpoint !== "signoff"
    ) {
      releaseTarget = await inspectLifecycleTarget(
        root,
        store,
        config,
        "release",
        endpoint === "signoff" ? run : undefined,
        "release",
      );
      if (releaseTarget.evidence?.run) {
        release = await inspectRelease(
          root,
          store,
          jobs,
          releaseTarget.evidence.run,
          packageRequested,
          releaseTarget,
        );
        archive = release.evidence?.archive;
      }
    }
  }

  for (const id of included) {
    const stage = stages[id];
    const entry = stageEntry(id);
    if (records.diagnostic && (!nativeStages[id] || handoffStages.has(id))) {
      entry.status = "invalid";
      entry.reason = records.diagnostic;
      entry.nextActions = [
        tool("file_read", { path: "workflow-evidence.json" }),
      ];
    }
    const record = records.byStage.get(id);
    if (record && (!nativeStages[id] || id === "rtl")) {
      const observed = await inspectLifecycleRecord(root, store, record, {
        archive,
        handoff,
      });
      entry.status = observed.status;
      entry.reason = observed.reason;
      entry.evidence = { record: observed };
      if (stageAccepted(entry)) {
        entry.missing = [];
        entry.nextActions = [];
        if (id === "manufacturing") handoff = observed.subject;
      }
    }

    const method = scopedGoal(id);
    if (method && !stageAccepted(entry)) {
      if (
        id === "signoff" &&
        result.manufacturingDiagnostic &&
        (packageRequested || method === "signoff")
      ) {
        Object.assign(entry, {
          status: "blocked",
          reason: result.manufacturingDiagnostic,
          nextActions: [tool("file_read", { path: "manufacturing.json" })],
        });
      } else if (id === "signoff" && packageRequested && !settings) {
        if (config || result.projectDiagnostic?.status === "invalid") {
          Object.assign(entry, {
            status: "blocked",
            reason:
              "Configure the manufacturing release profile for this project",
            nextActions: [
              author(
                stage,
                "Prepare a profile-backed release without overwriting the existing design",
              ),
              tool("manufacturing_profiles"),
            ],
          });
        } else if (!selectedProfile) {
          entry.nextActions = [tool("manufacturing_profiles")];
          entry.reason = "Select the intended process and shuttle profile";
        } else {
          const setup = await inspectSetup(root, store, jobs, selectedProfile);
          entry.status = setup.job ? "active" : "missing";
          entry.reason =
            setup.reason ||
            "Prepare the pinned manufacturing environment and starter";
          entry.nextActions = setup.job
            ? observe(setup.job)
            : setup.run
              ? [
                  tool(
                    "project_bootstrap",
                    { profile: manufacturing, environment: setup.run },
                    ["metadata", "requestId"],
                  ),
                ]
              : [
                  tool("environment_check", { profile: manufacturing }),
                  tool("environment_setup", { profile: manufacturing }, [
                    "requestId",
                  ]),
                ];
        }
      } else if (id === "signoff" && releaseTarget) {
        applyTarget(entry, "release", release ?? releaseTarget);
      } else if (id === "signoff" && settings && packageRequested) {
        Object.assign(entry, {
          status: "blocked",
          reason:
            "The configured manufacturing profile needs a valid release target",
          nextActions: [
            tool("file_read", {
              path: result.projectDiagnostic?.path || "chipsim.design.json",
            }),
            author(
              stage,
              "Restore the configured manufacturing release target",
            ),
          ],
        });
      } else if (
        ["rtl", "verification", "synthesis", "physical"].includes(id) &&
        releaseTarget?.status === "verified" &&
        method === nativeStages[id] &&
        !(selectedTarget && id === endpoint)
      ) {
        applyTarget(entry, "release", releaseTarget);
        entry.reason =
          "The current native release captures this stage under its profile";
      } else if (config) {
        const ranked = rankedTargets(result.targets, method);
        const choices = ranked.filter((item) => item.tasks === ranked[0].tasks);
        const explicit = id === endpoint ? selectedTarget : null;
        const target =
          explicit || (choices.length === 1 ? choices[0].target : null);
        if (target) {
          const info = result.targets.find((item) => item.target === target);
          if (!info?.goals.includes(method)) {
            Object.assign(entry, {
              target,
              status: "blocked",
              reason:
                info?.diagnostic ||
                "Target policy does not declare checks for this deliverable",
              missing: [stage.exit],
            });
          } else {
            const observed = await inspectLifecycleTarget(
              root,
              store,
              config,
              target,
              id === endpoint ? run : undefined,
              method,
            );
            applyTarget(entry, target, observed);
          }
        } else if (choices.length) {
          Object.assign(entry, {
            status: "needs-selection",
            reason: "Multiple equally scoped targets match the deliverable",
            targetChoices: choices.map((item) => item.target),
            nextActions: [tool("workflow_plan", args, ["target"])],
          });
        } else {
          entry.reason =
            "Configure a target with checks for the requested deliverable";
        }
      } else if (result.projectDiagnostic?.status === "invalid") {
        Object.assign(entry, {
          status: "blocked",
          reason: result.projectDiagnostic.message,
          nextActions: [
            tool("file_read", { path: result.projectDiagnostic.path }),
          ],
        });
      }
    }
    if (
      !stageAccepted(entry) &&
      entry.dependencies.some(
        (dep) => !stageAccepted(result.stages.find((s) => s.id === dep)),
      )
    ) {
      entry.waitingFor = entry.dependencies.filter(
        (dep) => !stageAccepted(result.stages.find((s) => s.id === dep)),
      );
    }
    result.stages.push(entry);
  }

  const available = result.stages.filter(
    (entry) => !stageAccepted(entry) && !entry.waitingFor,
  );
  result.status = result.stages.every(stageAccepted) ? "complete" : "open";
  result.nextActions = available.flatMap((entry) => entry.nextActions);
  // A fresh manufacturing starter can provide the RTL and target manifests
  // needed earlier in the lifecycle. Offer preparation alongside scope work.
  if (
    packageRequested &&
    !config &&
    result.projectDiagnostic.status === "unconfigured"
  ) {
    const signoff = result.stages.find((entry) => entry.id === "signoff");
    if (signoff?.waitingFor) result.nextActions.push(...signoff.nextActions);
  }
  return result;

  function stageEntry(id) {
    const stage = stages[id];
    return {
      id,
      title: stage.title,
      guide: stage.uri,
      owner: stage.owner,
      dependencies: stage.dependencies.filter((dependency) =>
        included.includes(dependency),
      ),
      status: "missing",
      reason: "The requested work product is still needed",
      missing: stage.inputs,
      evidence: {},
      nextActions: [author(stage)],
    };
  }

  function applyTarget(entry, target, observed) {
    const { status, reason, evidence = {}, missing = [], job } = observed;
    Object.assign(entry, {
      target,
      status,
      reason,
      evidence,
      missing,
      ...(job ? { job } : {}),
    });
    if (observed.inspectRelease)
      entry.nextActions = [
        tool("release_status", { run: observed.inspectRelease }),
      ];
    else if (observed.packageRun)
      entry.nextActions = [
        tool("release_package", { run: observed.packageRun }, ["requestId"]),
      ];
    else if (observed.status === "verified") {
      entry.nextActions = [];
      entry.reviewActions = evidence.packageRun
        ? [
            tool("artifacts", { run: evidence.packageRun }),
            tool("artifact_read", { artifact: evidence.archive.id }),
          ]
        : [tool("checks", { target, run: evidence.run })];
    } else if (job && (status === "active" || status === "failed")) {
      entry.nextActions = observe(job);
      if (status === "failed")
        entry.nextActions.push(
          author(
            stages[entry.id],
            "Repair the failing task and submit a fresh run",
          ),
        );
    } else if (status === "missing" || status === "stale") {
      entry.nextActions = [
        tool("validate", { target }),
        tool("job_start", { target, reuse: false }, ["requestId"]),
      ];
    } else {
      entry.nextActions = evidence.run
        ? [
            tool(
              target === "release" ? "release_status" : "checks",
              target === "release"
                ? { run: evidence.run }
                : { target, run: evidence.run },
            ),
            author(stages[entry.id], "Resolve the reported evidence gaps"),
          ]
        : [tool("validate", { target }), author(stages[entry.id])];
    }
  }
}
