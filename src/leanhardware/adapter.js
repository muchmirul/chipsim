import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { execute } from "../design/process.js";
import { localPath } from "../design/store.js";

export const proofCheck = "lean-refinement";
export const revision = "e739e2a03e9419e4d57427552532abb40f151d06";
export const reportPath = "lean-evidence/replay.json";
const script = fileURLToPath(
  new URL("../../scripts/leanhardware.py", import.meta.url),
);
const sources = [
  "requirements.json",
  "Contract.lean",
  "Relation.lean",
  "stage1/Partial.lean",
  "stage1/extraction.json",
  "stage1/decisions.json",
  "stage1/probe.json",
  "Handoff.lean",
  "Proof.lean",
  "review.json",
];

export function leanInputs(task) {
  const { source, contract, top } = task.options || {};
  if (
    !/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(top || "") ||
    task.tool ||
    Object.keys(task.options || {}).some(
      (k) => !["source", "contract", "top"].includes(k),
    )
  )
    throw Error(
      "LeanHardware requires a source, fixed top and reviewed contract directory",
    );
  if (
    task.bindings?.length ||
    task.checks?.length ||
    task.filesets?.length ||
    task.inputs?.length
  )
    throw Error("LeanHardware captures its own source and proof inputs");
  const dir = localPath(contract);
  return [
    localPath(source),
    ...sources.map((name) => localPath(join(dir, name))),
  ];
}

export async function replay(task, context) {
  const { source, contract, top } = task.definition.options;
  const result = await execute(
    task.tools[0].path,
    [
      script,
      "replay",
      "--source",
      source,
      "--contract",
      contract,
      "--top",
      top,
      "--output",
      "lean-evidence",
    ],
    {
      ...context,
      cwd: context.workspace,
      timeoutMs: task.definition.timeoutMs || 900000,
    },
  );
  const record = await readFile(join(context.workspace, reportPath), "utf8")
    .then(JSON.parse)
    .catch(() => null);
  if (result.ok && record?.status === "proved")
    return { ...result, nativeResult: record };
  const message =
    record?.diagnostic || result.reason || "Lean replay did not finish";
  return {
    ...result,
    ok: false,
    diagnostic: message,
    nativeResult: record,
    failure: {
      category: record?.status || "tool-error",
      stage: "lean-refinement",
      message,
    },
  };
}

export async function leanDoctor(python) {
  if (!python)
    return { status: "tool-error", diagnostic: "Missing python3 on PATH" };
  try {
    const { stdout } = await promisify(execFile)(python, [script, "doctor"], {
      timeout: 30000,
    });
    return JSON.parse(stdout);
  } catch (error) {
    if (error.stdout) {
      try {
        return JSON.parse(error.stdout);
      } catch {}
    }
    return { status: "tool-error", diagnostic: error.message };
  }
}

export function leanCheck(task, execution) {
  const report = execution.nativeResult;
  const source = task.inputs.find(
    (i) => i.path === task.definition.options.source,
  );
  const valid =
    execution.ok &&
    report?.status === "proved" &&
    report.revision === revision &&
    report.stage1?.converged === true &&
    report.handoff === "Release.handoff" &&
    report.theorem === "Release.refinement" &&
    report.sourceSha256 === source?.sha256 &&
    report.top === task.definition.options.top;
  return {
    name: proofCheck,
    verdict: valid
      ? "pass"
      : report?.status === "unproved"
        ? "fail"
        : "inconclusive",
    scope:
      "All finite pin traces from the first synchronous reset, with arbitrary initial registers and import choices",
    assumptions: report?.assumptions || [],
    evidence: [reportPath],
    context: {
      adapter: "leanhardware",
      requirements: report?.requirements || [],
      top: report?.top,
      sourceSha256: report?.sourceSha256,
      review: report?.review,
      theorem: report?.theorem,
      phase: report?.phase,
      trustedBase: report?.trustedBase,
      handoff: report?.handoff,
      requirementTheorems: report?.requirementTheorems,
      status: report?.status || "tool-error",
    },
  };
}
