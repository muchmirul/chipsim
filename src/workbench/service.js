import { focusedView, schemaResource } from "./focus.js";
import { workspaceTools } from "./workspace-schema.js";
import { receiveEvidence } from "./evidence-import.js";
import { bundleEvidence } from "./evidence-bundle.js";
import { bindInput } from "./input-binding.js";
import { inspectRecorded } from "./recorded.js";
import { artifactReader } from "./artifact-transfer.js";
import { workflowProgress, workflowStatus } from "./workflow.js";
import { projectPreflight } from "./preflight.js";
import {
  lifecycleResource,
  lifecycleResources,
  lifecycleUri,
} from "./lifecycle-catalog.js";
import { bindActions, plannerMethods } from "./actions.js";
import { launchBinding } from "./files.js";
import { workflowPlan } from "./lifecycle.js";
import { realpath, lstat, readFile, open } from "node:fs/promises";
import { dirname, join, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import {
  loadDesign,
  initDesign,
  planDesign,
  orderTasks,
  runtimeIdentity,
  toolIdentity,
} from "../design/project.js";
import { Store, localPath, json } from "../design/store.js";
import {
  startJob,
  jobStatus,
  waitJob,
  jobLogs,
  cancelJob,
  retryJob,
} from "../design/jobs.js";
import {
  publishedArtifacts,
  inspectArtifact,
  verifyEvidence,
  exportEvidence,
} from "../design/evidence.js";
import {
  checksForTarget,
  compareRuns,
  projectAcceptance,
} from "../design/service.js";
import { adapters } from "../design/adapters.js";
import { workbenchIdentity, workbenchTools, validate } from "./schema.js";
import { agentDocumentation, agentGuideResources } from "../agent/discovery.js";
import {
  fileList,
  fileSearch,
  readText,
  writeText,
  revision,
  candidateRoot,
  createCandidate,
  listCandidates,
  candidateDiff,
  applyCandidate,
  safePath,
  problem,
  withProjectLock,
} from "./files.js";
import {
  inspectModel,
  graphWindow,
  traceWindow,
  page,
  schematicLines,
} from "./inspect.js";

export const guidePath = fileURLToPath(
  new URL("../../docs/WORKBENCH_MCP.md", import.meta.url),
);
const starterFiles = [
  "README.md",
  "chipsim.design.json",
  "chipsim.lock.json",
  "contract.json",
  "engine.sv",
  "engine_tb.sv",
  "program.json",
  "second-program.json",
  "sim.project.json",
  "synthesis.ys",
];
export const workbenchResources = [
  ...lifecycleResources,
  ...agentDocumentation.map((name) => ({
    uri: "chipsim://docs/" + name,
    name,
    mimeType: "text/markdown",
  })),
  ...Object.entries(agentGuideResources).map(([topic, file]) => ({
    uri: "chipsim://guide/" + topic,
    name: file,
    mimeType: "text/markdown",
  })),
  ...starterFiles.map((file) => ({
    uri: "chipsim://examples/programmable/" + file,
    name: "Programmable starter / " + file,
    mimeType: "text/plain",
  })),
  {
    uri: "chipsim://guide/recipes",
    name: "Design input recipes",
    mimeType: "application/json",
  },
];
const envelope = (result) => ({
  format: "chipsim-workbench-result",
  version: 1,
  ok: true,
  result,
});
export const textPage = (text, offset = 0, limit = 16384) => {
  const points = Array.from(text);
  return {
    text: points.slice(offset, offset + limit).join(""),
    offset,
    total: points.length,
    nextOffset: offset + limit < points.length ? offset + limit : null,
  };
};
const planSummary = ({ plan, snapshot }) => ({
  plan: plan.id || null,
  snapshot: snapshot.id,
  target: plan.target,
  policy: plan.policy,
  tasks: plan.tasks.map((t) => ({
    task: t.task,
    fingerprint: t.fingerprint,
    needs: t.needs,
    definition: t.definition,
    profile: t.profile,
    dependencies: t.dependencies,
    tools: t.tools,
    inputs: t.inputs.map(({ path, sha256, generated, binding, bytes }) => ({
      path,
      sha256,
      generated,
      ...(binding ? { binding, bytes } : {}),
    })),
  })),
});
export async function workbenchResult(operation) {
  try {
    const output = await operation();
    if (Buffer.byteLength(JSON.stringify(output)) > 524288)
      throw problem(
        "RESPONSE_LIMIT",
        "Response exceeds 512 KiB; use a narrower query or smaller page",
      );
    return envelope(output);
  } catch (error) {
    return {
      format: "chipsim-workbench-result",
      version: 1,
      ok: false,
      error: {
        code:
          typeof error.code === "string" && error.code
            ? error.code
            : "WORKBENCH_ERROR",
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    };
  }
}
export async function createWorkbench(path, options) {
  const root = await realpath(path);
  if (!(await lstat(root)).isDirectory())
    throw new Error("--project requires an existing project directory");
  return bindWorkbench(root, options);
}
/** @param {string | null} root @param {{project?: string, identity?: typeof workbenchIdentity}} [options] */
export function bindWorkbench(
  root,
  { project, identity = workbenchIdentity } = {},
) {
  const readArtifact = artifactReader();
  const uri = (kind, id, candidate, benchmarkJob) => {
    const args = new URLSearchParams();
    if (project) args.set("project", project);
    if (candidate) args.set("candidate", candidate);
    if (benchmarkJob) args.set("benchmarkJob", benchmarkJob);
    return `chipsim://project/${kind}/${encodeURIComponent(id)}${args.size ? "?" + args : ""}`;
  };
  /** @param {string} name @param {Record<string, unknown>} args @param {{signal?: AbortSignal, client?: object}} [options] */
  async function call(name, args = {}, { signal, client } = {}) {
    return workbenchResult(async () => {
      const tool = workbenchTools.find((t) => t.name === name);
      if (!tool)
        throw problem("UNKNOWN_TOOL", "Unknown workbench tool: " + name);
      try {
        validate(tool.inputSchema, args);
      } catch (error) {
        throw problem("INVALID_ARGUMENTS", error.message);
      }
      if (name === "repository_catalog" || name === "github_search") {
        const catalog = await import("../catalog/repositories.js");
        return name === "repository_catalog"
          ? catalog.toolCatalog(args.query)
          : catalog.searchRepositories(args, signal);
      }
      if (!root)
        throw problem("PROJECT_REQUIRED", "Choose a workspace project");
      if (name === "project_preflight") return projectPreflight(root, args);
      if (
        name === "project_import" ||
        name === "project_enable_imported_tools"
      ) {
        if (args.candidate || args.benchmarkJob)
          throw problem(
            "INVALID_ARGUMENTS",
            "Repository operations require the primary project",
          );
        const catalog = await import("../catalog/repositories.js");
        return name === "project_import"
          ? catalog.importRepository(root, args, signal)
          : withProjectLock(root, () =>
              catalog.enableImportedTools(root, args.commit),
            );
      }
      if (
        [
          "plan",
          "verification_plan",
          "job_start",
          "job_retry",
          "benchmark_start",
          "benchmark_prepare",
          "environment_setup",
          "release_package",
          "workflow_resume",
        ].includes(name)
      ) {
        const { importReceipt } = await import("../catalog/repositories.js");
        const imported = await importReceipt(root);
        if (imported && imported.toolsEnabled !== true)
          throw problem(
            "IMPORTED_TOOLS_DISABLED",
            "Review the imported sources and tool profiles before enabling execution",
            { commit: imported.commit },
          );
      }
      let active = await candidateRoot(root, args.candidate);
      if (args.benchmarkJob) {
        const { benchmarkInspectionProject } =
          await import("../benchmark/service.js");
        active = await benchmarkInspectionProject(
          new Store(active),
          args.benchmarkJob,
          name,
          args,
        );
      }
      const output = await perform(
        name,
        args,
        active,
        new Store(active),
        signal,
      );
      if (client && plannerMethods.has(name)) {
        const launch = [output, ...(output.stages ?? [])].some((s) =>
          s.nextActions?.some((a) =>
            ["chipsim_job_start", "job_start"].includes(a.tool),
          ),
        );
        const binding = launch ? await launchBinding(active) : undefined;
        if (launch && args.preflight)
          await projectPreflight(root, {
            ...args.preflight,
            candidate: args.candidate,
          });
        return bindActions(output, { ...client, root, project, binding });
      }
      return output;
    });
  }
  async function perform(name, a, active, store, signal) {
    if (name === "repository_scan")
      return (await import("../catalog/repositories.js")).localRepositories(
        active,
        a,
      );
    if (name === "project_init")
      return withProjectLock(active, () => initDesign(active));
    if (name.startsWith("benchmark_")) {
      const { prepareBenchmark, startBenchmark, benchmarkResult } =
        await import("../benchmark/service.js");
      if (name === "benchmark_prepare") {
        const prepared = await prepareBenchmark(active, a);
        return {
          ...prepared,
          candidateResource: uri(
            "benchmark-baseline",
            prepared.context,
            a.candidate,
          ),
        };
      }
      if (name === "benchmark_start") return startBenchmark(active, a);
      return benchmarkResult(store, a.job);
    }
    if (
      [
        "manufacturing_profiles",
        "environment_setup",
        "project_bootstrap",
        "release_status",
        "release_package",
      ].includes(name)
    ) {
      const { manufacturingTool } = await import("../manufacturing/service.js");
      return manufacturingTool(active, name, a);
    }
    if (name === "evidence_import") return receiveEvidence(active, store, a);
    if (name === "evidence_bundle") return bundleEvidence(store, a.id);
    if (name === "input_bind") return bindInput(active, store, a);
    if (name === "inspect_recorded")
      return inspectRecorded(store, a, readArtifact);
    if (name === "environment_check") {
      const result = {
        adapters: Object.keys(adapters),
        targets: [],
        observer: await (await import("../hdl/debug/tools.js")).debugTools(),
      };
      if (a.target) {
        const { config } = await loadDesign(active);
        if (!Object.hasOwn(config.targets, a.target))
          throw problem(
            "TARGET_UNAVAILABLE",
            "No declared target for the selected workflow",
            { target: a.target },
          );
        for (const id of orderTasks(config, a.target)) {
          const definition = config.tasks[id],
            profile = config.tools?.[definition.tool];
          const entry = { task: id, adapter: definition.adapter, tools: [] };
          if (definition.adapter === "gate-replay") {
            entry.features = {
              fourState: true,
              mode: "functional",
              sdf: false,
              sampleRegions: false,
            };
            entry.inputs = [
              ...(definition.inputBindings ?? []).map(
                ({ path, sha256, id }) => ({ path, sha256, binding: id }),
              ),
              ...definition.options.sources,
            ];
          }
          try {
            const command = profile?.command || definition.options?.command;
            const commands = command
              ? [[command]]
              : await adapters[definition.adapter].tools(definition, active);
            for (const [command, versionArgs] of commands) {
              const fingerprint = await toolIdentity(command, versionArgs, {
                probe: false,
              });
              entry.tools.push({
                ...fingerprint,
                path: fingerprint.path ?? null,
              });
            }
          } catch (error) {
            entry.diagnostic = error.message;
          }
          result.targets.push(entry);
        }
      }
      if (a.profile) {
        const { manufacturingProfile } =
          await import("../manufacturing/profiles.js");
        const p = await manufacturingProfile(a.profile);
        const { homedir } = await import("node:os");
        const cache = join(
          process.env.CHIPSIM_MANUFACTURING_CACHE ||
            join(homedir(), ".cache/chipsim/manufacturing"),
          p.digest,
        );
        result.cache = {
          profile: p.id,
          path: cache,
          present:
            (await lstat(cache).catch(() => null))?.isDirectory() || false,
        };
      }
      return result;
    }
    if (name === "artifact_read") return readArtifact(store, a);
    if (
      [
        "workflow_start",
        "workflow_run_status",
        "workflow_resume",
        "workflow_cancel",
      ].includes(name)
    ) {
      const run = await import("./workflow-run.js");
      if (name === "workflow_start")
        return run.workflowStart(active, a.requestId, a.candidate);
      if (name === "workflow_run_status")
        return run.workflowRunStatus(active, a.workflow);
      if (name === "workflow_resume") return run.workflowResume(active, a);
      return run.workflowCancel(active, a.workflow);
    }
    if (name === "workflow_progress") return workflowProgress(active, a);
    if (name === "standards_status") {
      const { standardsReport } = await import("./standards.js");
      const config = (await loadDesign(active).catch(() => null))?.config;
      const requirements = config?.engineering?.requirements ?? [];
      const acceptance =
        config?.acceptanceTarget && (await projectAcceptance(active, a.run));
      return (
        acceptance?.standards ??
        standardsReport(active, {
          declared: requirements.map(({ id }) => id),
        })
      );
    }
    if (name === "project_acceptance") return projectAcceptance(active, a.run);
    if (name === "workflow_status") return workflowStatus(active, a);
    if (name === "workflow_plan") {
      const plan = await workflowPlan(root, active, a);
      if (a.focus)
        plan.view = focusedView(
          project ? workspaceTools : workbenchTools,
          a.focus,
          plan,
        );
      return plan;
    }
    if (name === "resource_read") return resource(a.uri, a.candidate);
    if (name === "project") {
      let config, diagnostic;
      try {
        config = (await loadDesign(active)).config;
      } catch (e) {
        diagnostic = e.message;
      }
      let current, revisionDiagnostic;
      try {
        current = await revision(active);
      } catch (error) {
        revisionDiagnostic = error.message;
      }
      return {
        ...identity,
        runtime: await runtimeIdentity(),
        root: active,
        ...(project ? { projectHandle: project } : {}),
        candidate: a.candidate || null,
        id: config?.id,
        name: config?.name,
        engineering: config?.engineering || null,
        reviewGate: config?.reviewGate || null,
        repositoryImport: await (
          await import("../catalog/repositories.js")
        ).importReceipt(root),
        revision: current?.id ?? null,
        fileCount: current?.inputs.length ?? null,
        revisionDiagnostic,
        targets: config?.targets || {},
        diagnostic,
        capabilities: {
          adapters: Object.keys(adapters),
          fileEditing: "UTF-8/CAS",
          candidates: true,
          inspection: [
            "elaborated-rtl",
            "recorded-waveform",
            "synthesized-module-definitions",
          ],
          interactiveFrontend: "terminal",
          nextState:
            "Only explicit connected-circuit contracts support hypothetical evaluation; RTL/netlist queries are static or recorded",
        },
        guide: "chipsim://guide/workbench",
        lifecycle: lifecycleUri,
      };
    }
    if (name.startsWith("review_"))
      return (await import("../review/workbench.js")).reviewOperation(
        root,
        active,
        name,
        a,
      );
    if (name === "file_list") return fileList(active, a);
    if (name === "file_search") return fileSearch(active, a);
    if (name === "file_read") {
      const { text, ...meta } = await readText(active, a.path);
      return {
        ...meta,
        ...textPage(text, a.offset, a.limit),
        resource: uri("files", a.path, a.candidate),
      };
    }
    if (name === "file_write") return writeText(active, a);
    if (name === "candidate_create")
      return createCandidate(root, a.label, a.candidate, a.requestId);
    if (name === "candidate_list") return listCandidates(root, a.candidate, a);
    if (name === "candidate_diff") return candidateDiff(root, a);
    if (name === "candidate_apply") return applyCandidate(root, a);
    if (name === "revision") {
      const r = await withProjectLock(active, () =>
        revision(active, { capture: true }),
      );
      return { revision: r.id, fileCount: r.inputs.length };
    }
    if (name === "opentitan_testplan")
      return (await import("./opentitan.js")).openTitanPlan(active, a, signal);
    if (name === "verification_plan" || name === "verification_status") {
      const { planCampaign, campaignStatus } =
        await import("./verification.js");
      return withProjectLock(active, () =>
        name === "verification_plan"
          ? planCampaign(active, store, a, signal)
          : campaignStatus(active, store, a.campaign, signal),
      );
    }
    if (name === "validate" || name === "plan")
      return withProjectLock(active, async () => {
        const captured = await planDesign(active, a.target, {
          capture: name === "plan",
          probe: name === "plan",
          verifyCapabilities: name === "plan",
        });
        if (a.expectedFiles) {
          const inputs = new Map(
            captured.snapshot.inputs.map((input) => [input.path, input.sha256]),
          );
          const mismatches = a.expectedFiles.filter(
            ({ path, sha256 }) => inputs.get(path) !== sha256,
          );
          if (mismatches.length)
            throw problem(
              "PLAN_INPUT_MISMATCH",
              "Reviewed files are absent from the target or have changed",
              {
                files: mismatches.map(({ path, sha256 }) => ({
                  path,
                  expected: sha256,
                  actual: inputs.get(path) ?? null,
                })),
              },
            );
        }
        return { valid: true, ...planSummary(captured) };
      });
    if (name === "job_start")
      return startJob(active, a.target, {
        requestId: a.requestId,
        reuse: a.reuse ?? true,
        expectedBinding: a.expectedBinding,
        expectedPlan: a.expectedPlan,
      });
    if (name === "job_status") {
      if (!!a.job === !!a.requestId)
        throw new Error("Specify exactly one of job or requestId");
      let id = a.job;
      if (a.requestId) {
        const { identity } = await import("../design/store.js");
        const binding = await json(
          join(store.root, "requests", identity(a.requestId) + ".json"),
        ).catch((e) => {
          if (e.code === "ENOENT") return null;
          throw e;
        });
        const { approvalJobForRequest } =
          await import("../design/job-approval.js");
        id = binding?.id ?? (await approvalJobForRequest(store, a.requestId));
        if (!id) return { state: "unknown" };
      }
      const job = await (a.waitMs
        ? waitJob(store, id, { timeoutMs: a.waitMs, signal })
        : jobStatus(store, id));
      if (
        a.diagnose &&
        (["failed", "cancelled", "interrupted"].includes(job.state) ||
          (job.ready === false && job.run))
      ) {
        const { diagnose } = await import("./diagnostics.js");
        return { ...job, guidance: await diagnose(store, job, a.candidate) };
      }
      return job;
    }
    if (name === "job_logs") return jobLogs(store, a.job, a);
    if (name === "job_cancel") return cancelJob(store, a.job);
    if (name === "job_retry") return retryJob(store, a.job);
    if (name === "artifacts") {
      const records = a.run
        ? await Promise.all(
            (await verifyEvidence(store, a.run)).artifacts.map((id) =>
              store.get(id, "artifact"),
            ),
          )
        : await publishedArtifacts(store);
      return page(
        records.map((r) => ({
          id: r.id,
          path: r.path,
          kind: r.kind,
          bytes: r.payload.bytes,
          sha256: r.payload.sha256,
          snapshot: r.snapshot,
          resource: uri("artifacts", r.id, a.candidate, a.benchmarkJob),
        })),
        a.offset,
        a.limit,
      );
    }
    if (name === "evidence") return inspectArtifact(store, a.id, a);
    if (name === "checks") return checksForTarget(active, a.target, a.run);
    if (name === "compare") {
      const left = await candidateRoot(root, a.leftCandidate || a.candidate);
      const right = await candidateRoot(root, a.rightCandidate || a.candidate);
      const result = await compareRuns(
        new Store(left),
        a.left,
        a.right,
        new Store(right),
      );
      if (a.objective) {
        const { assessPair } = await import("./optimization.js");
        result.selection = await assessPair(result, [left, right], a.objective);
      }
      return result;
    }
    if (name === "differences") {
      const artifact = await verifyEvidence(store, a.artifact);
      if (artifact.format !== "chipsim-artifact")
        throw problem("UNSUPPORTED_ARTIFACT", "Expected comparison artifact");
      let report;
      try {
        report = await json(store.blobPath(artifact.payload.sha256));
      } catch {
        throw problem(
          "UNSUPPORTED_ARTIFACT",
          "Expected version-1 mapped HDL comparison report",
        );
      }
      if (
        report.format !== "chipsim-hdl-comparison" ||
        report.version !== 1 ||
        !Array.isArray(report.differences)
      )
        throw problem(
          "UNSUPPORTED_ARTIFACT",
          "Expected version-1 mapped HDL comparison report",
        );
      const { differences, ...context } = report;
      return {
        artifact: a.artifact,
        ...context,
        ...page(differences, a.offset, a.limit),
      };
    }
    if (name === "export") {
      const destination = await safePath(active, a.destination, true);
      return {
        ...(await exportEvidence(store, a.id, destination)),
        destination,
      };
    }
    const model = await inspectModel(store, a.artifact);
    if (name === "hardware")
      return { artifact: a.artifact, ...graphWindow(model, a) };
    if (name === "trace")
      return { artifact: a.artifact, ...traceWindow(model, a) };
    if (name === "source") {
      const source = model.sources.find((s) => s.id === a.source);
      if (!source)
        throw problem(
          "UNKNOWN_SOURCE",
          "Source ID is not captured in this artifact",
        );
      let sourcePath = isAbsolute(source.path)
        ? relative(active, source.path)
        : source.path;
      if (model.artifact.snapshot) {
        const snapshot = await store.get(
            model.artifact.snapshot,
            "input-snapshot",
          ),
          task = snapshot.config?.tasks?.[model.artifact.producer?.task];
        // Recording paths are relative to the HDL manifest, not the design
        // root. Use the captured task, never the possibly edited live manifest.
        sourcePath = null;
        if (task?.adapter === "hdl" && !isAbsolute(source.path))
          try {
            sourcePath = join(
              dirname(localPath(task.options?.project)),
              localPath(source.path),
            );
          } catch {
            /* Source origins that cannot be mapped safely remain unknown. */
          }
        if (
          sourcePath &&
          !model.artifact.inputs?.some((input) => input.path === sourcePath)
        )
          sourcePath = null;
      }
      let current = null;
      try {
        if (sourcePath) current = (await readText(active, sourcePath)).sha256;
      } catch {
        /* absent or outside project */
      }
      return {
        artifact: a.artifact,
        source: source.id,
        path: source.path,
        currentPath: sourcePath,
        sha256: source.sha256,
        currentHash: current,
        stale: current === null ? "unknown" : current !== source.sha256,
        ...textPage(source.text, a.offset, a.limit),
      };
    }
    if (name === "snapshot") {
      const columns = a.columns ?? 120,
        rows = a.rows ?? 40,
        view = a.view ?? "schematic";
      let text,
        command = null;
      if (model.recording) {
        const { TuiState } = await import("../tui/state.js");
        const { screenText } = await import("../tui/render.js");
        const { selectDebugObject } = await import("../tui/debug-state.js");
        const state = new TuiState();
        await state.loadDebugFile(
          store.blobPath(model.artifact.payload.sha256),
        );
        if ((a.at ?? 0) >= model.recording.data.events.length)
          throw problem("EVENT_RANGE", "Event index outside capture");
        if (a.object && !model.recording.objects.has(a.object))
          throw problem("UNKNOWN_OBJECT", "Unknown object ID");
        state.seek(a.at ?? 0);
        if (a.object) selectDebugObject(state, a.object);
        state.setView(view);
        state.columns = columns;
        state.rows = rows;
        text = screenText(state, { color: false });
        command = [
          "chipsim",
          "--hdl-debug",
          store.blobPath(model.artifact.payload.sha256),
          "--at-event",
          String(a.at ?? 0),
          "--view",
          view,
        ];
      } else if (model.abstraction === "synthesized-module-definitions") {
        const { TuiState } = await import("../tui/state.js");
        const { screenText } = await import("../tui/render.js");
        const state = new TuiState();
        await state.loadNetlistFile(
          store.blobPath(model.artifact.payload.sha256),
        );
        if (a.object && !model.objects.some((o) => o.id === a.object))
          throw problem("UNKNOWN_OBJECT", "Unknown netlist object ID");
        state.netlistSelection = a.object || state.netlistSelection;
        state.columns = columns;
        state.rows = rows;
        text = screenText(state);
        command = [
          "chipsim",
          "--netlist",
          store.blobPath(model.artifact.payload.sha256),
        ];
      } else
        text = [
          model.abstraction,
          "Recorded waveform; use trace queries for values",
          ...schematicLines(model, { object: a.object, limit: rows - 2 }),
        ]
          .map((line) => line.slice(0, columns))
          .join("\n");
      return {
        artifact: a.artifact,
        text,
        command,
        columns,
        rows,
        abstraction: model.abstraction,
      };
    }
    throw problem("UNKNOWN_TOOL", name);
  }
  /** @param {string} value @param {string} [candidate] */
  async function resource(value, candidate) {
    const parsed = new URL(value);
    if (parsed.protocol !== "chipsim:")
      throw new Error("Expected chipsim resource URI");
    if (
      parsed.host === "guide" &&
      (parsed.pathname === "/lifecycle" ||
        parsed.pathname.startsWith("/lifecycle/"))
    ) {
      const guide = lifecycleResource(parsed.pathname);
      if (!guide || parsed.search || parsed.hash)
        throw Error("Unknown lifecycle resource");
      return {
        uri: value,
        mimeType: "application/json",
        text: JSON.stringify(guide),
      };
    }
    if (
      parsed.host === "docs" &&
      agentDocumentation.includes(parsed.pathname.slice(1))
    )
      return {
        uri: value,
        mimeType: "text/markdown",
        text: await readFile(
          new URL("../../docs/" + parsed.pathname.slice(1), import.meta.url),
          "utf8",
        ),
      };
    if (parsed.host === "guide" && parsed.pathname === "/recipes") {
      const { designGuide } = await import("../design/guide.js");
      for (const key of parsed.searchParams.keys())
        if (key !== "topic") throw new Error("Unknown recipe parameter");
      const topic = parsed.searchParams.get("topic") || "overview";
      if (topic.length > 128) throw new Error("Recipe topic exceeds limit");
      return {
        uri: value,
        mimeType: "application/json",
        text: JSON.stringify(designGuide(topic)),
      };
    }
    if (
      parsed.host === "guide" &&
      Object.hasOwn(agentGuideResources, parsed.pathname.slice(1))
    )
      return {
        uri: value,
        mimeType: "text/markdown",
        text: await readFile(
          new URL(
            "../../docs/" + agentGuideResources[parsed.pathname.slice(1)],
            import.meta.url,
          ),
          "utf8",
        ),
      };
    if (
      parsed.host === "examples" &&
      parsed.pathname.startsWith("/programmable/")
    ) {
      const file = parsed.pathname.slice("/programmable/".length);
      if (!starterFiles.includes(file))
        throw new Error("Unknown starter resource");
      return {
        uri: value,
        mimeType: "text/plain",
        text: await readFile(
          new URL(
            "../../examples/workbench/programmable/" + file,
            import.meta.url,
          ),
          "utf8",
        ),
      };
    }
    if (parsed.host === "schema") return schemaResource(value, workbenchTools);
    if (parsed.host !== "project")
      throw new Error("Unknown resource authority");
    if (!root) throw problem("PROJECT_REQUIRED", "Choose a workspace project");
    const [kind, ...parts] = parsed.pathname.slice(1).split("/");
    const id = decodeURIComponent(parts.join("/"));
    const args = {};
    for (const [key, val] of parsed.searchParams) {
      if (key === "project" && val === project) continue;
      if (!["candidate", "offset", "limit", "benchmarkJob"].includes(key))
        throw new Error("Unknown resource parameter");
      args[key] = ["candidate", "benchmarkJob"].includes(key)
        ? val
        : Number(val);
    }
    if (candidate && args.candidate && args.candidate !== candidate)
      throw problem(
        "CANDIDATE_CONFLICT",
        "Candidate argument and resource URI disagree",
      );
    if (candidate) args.candidate = candidate;
    if (kind === "benchmark-baseline") {
      const store = new Store(await candidateRoot(root, args.candidate));
      const context = await store.get(id, "benchmark-context");
      const entry = context.inputs.find(
        (e) => e.path === "assets/" + context.definition.candidate,
      );
      if (!entry || entry.bytes > 65536)
        throw Error("Invalid benchmark baseline");
      await store.verifyBlob(entry);
      return {
        uri: value,
        mimeType: "text/plain",
        text: await readFile(store.blobPath(entry.sha256), "utf8"),
      };
    }
    const response =
      kind === "files"
        ? await call("file_read", { ...args, path: localPath(id) })
        : kind === "artifacts"
          ? await call("evidence", { ...args, id })
          : id === "" && kind === "status"
            ? await call("project", args)
            : null;
    if (!response) throw new Error("Unknown resource");
    return {
      uri: value,
      mimeType: "application/json",
      text: JSON.stringify(response),
    };
  }
  return { root, call, resource, tools: workbenchTools };
}
