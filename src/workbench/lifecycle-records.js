import { fileDigest } from "../design/store.js";
import { verifyEvidence } from "../design/evidence.js";
import { readText, safePath } from "./files.js";
import { stages } from "./lifecycle-catalog.js";

const indexPath = "workflow-evidence.json";
const sha256 = /^[a-f0-9]{64}$/;
const text = (value) =>
  typeof value === "string" && !!value.trim() && value.length <= 256;

export async function readLifecycleRecords(root) {
  try {
    const { text: contents } = await readText(root, indexPath);
    const index = JSON.parse(contents);
    if (
      index?.format !== "chipsim-workflow-evidence" ||
      index.version !== 1 ||
      !Array.isArray(index.records) ||
      index.records.length > 64
    )
      throw Error(
        "Expected chipsim-workflow-evidence version 1 with at most 64 records",
      );
    const byStage = new Map();
    const seen = new Set();
    for (const record of index.records) {
      if (
        !Object.hasOwn(stages, record?.stage) ||
        !text(record.issuer) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(record.date) ||
        new Date(record.date).toJSON()?.slice(0, 10) !== record.date ||
        !["accepted", "pending", "rejected"].includes(record.disposition)
      )
        throw Error(
          "Each record needs a known stage, issuer, date (YYYY-MM-DD), and disposition",
        );
      const key = record.stage + ":" + record.date;
      if (seen.has(key))
        throw Error(
          "Each stage must have at most one disposition for a given date",
        );
      seen.add(key);
      const previous = byStage.get(record.stage);
      if (!previous || record.date > previous.date)
        byStage.set(record.stage, record);
    }
    return { byStage };
  } catch (error) {
    if (error.code === "ENOENT") return { byStage: new Map() };
    return { byStage: new Map(), diagnostic: error.message };
  }
}

export async function inspectLifecycleRecord(
  root,
  store,
  record,
  { archive, handoff } = {},
) {
  const { stage, issuer, date, disposition, subject, report } = record;
  const result = { stage, issuer, date, disposition, status: "invalid" };
  try {
    if (
      !Array.isArray(subject?.inputs) ||
      !subject.inputs.length ||
      subject.inputs.length > 64
    )
      throw Error(
        "Bind the record to 1–64 project inputs and their SHA-256 digests",
      );
    const pins = new Map();
    for (const input of subject.inputs) {
      if (
        typeof input?.path !== "string" ||
        input.path === indexPath ||
        input.path === report?.path ||
        !sha256.test(input.sha256) ||
        pins.has(input.path)
      )
        throw Error(
          "Expected unique hashed input paths distinct from the evidence index and report",
        );
      pins.set(input.path, input.sha256);
    }
    if (["manufacturing", "bringup"].includes(stage)) {
      if (
        !sha256.test(subject.submissionSha256) ||
        (archive
          ? archive.sha256 !== subject.submissionSha256
          : ![...pins.values()].includes(subject.submissionSha256))
      )
        throw Error(
          "Submission digest must match the selected archive or a pinned local submission file",
        );
      if (
        (stage === "bringup" || subject.sample !== undefined) &&
        !text(subject.sample)
      )
        throw Error("Silicon validation needs a sample identity");
      if (
        handoff &&
        (handoff.submissionSha256 !== subject.submissionSha256 ||
          (handoff.sample && handoff.sample !== subject.sample))
      )
        throw Error(
          "Silicon sample or submission differs from the accepted handoff",
        );
    }
    for (const [path, expected] of pins) {
      const actual = await fileDigest(await safePath(root, path));
      if (actual.sha256 !== expected)
        throw Error("Recorded input has changed: " + path);
    }
    if (
      report?.artifact &&
      !Object.hasOwn(report, "path") &&
      sha256.test(report.artifact)
    ) {
      const item = await verifyEvidence(store, report.artifact);
      if (
        item.format !== "chipsim-artifact" ||
        item.completeness !== "complete" ||
        !item.payload.bytes
      )
        throw Error("The cited artifact must be a complete, nonempty report");
      result.report = { artifact: item.id, sha256: item.payload.sha256 };
    } else if (
      typeof report?.path === "string" &&
      !Object.hasOwn(report, "artifact") &&
      sha256.test(report.sha256) &&
      report.path !== indexPath
    ) {
      const actual = await fileDigest(await safePath(root, report.path));
      if (actual.sha256 !== report.sha256 || !actual.bytes)
        throw Error("The cited report is empty or its SHA-256 has changed");
      result.report = { path: report.path, sha256: actual.sha256 };
    } else
      throw Error("Supply a hashed local report or a verified artifact ID");
    result.subject = {
      inputs: subject.inputs.map(({ path, sha256 }) => ({ path, sha256 })),
      submissionSha256: subject.submissionSha256,
      sample: subject.sample,
    };
    result.status = disposition === "accepted" ? "reported" : disposition;
    result.reason = "Disposition recorded by " + issuer;
  } catch (error) {
    result.status =
      error.code === "ENOENT" || /changed|differs/.test(error.message)
        ? "stale"
        : "invalid";
    result.reason = error.message;
  }
  return result;
}
