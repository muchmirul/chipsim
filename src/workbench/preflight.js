import { isAbsolute } from "node:path";
import { fileDigest } from "../design/store.js";
import { loadDesign } from "../design/project.js";
import {
  candidateRoot,
  editable,
  problem,
  revision,
  safePath,
} from "./files.js";

export async function projectPreflight(
  root,
  {
    integration,
    candidate,
    expectedRoot,
    expectedId,
    expectedRevision,
    expectedFiles,
  },
) {
  if (!(
    integration ||
    expectedRoot ||
    expectedId ||
    expectedRevision ||
    expectedFiles
  ))
    throw problem(
      "INVALID_ARGUMENTS",
      "Supply at least one project expectation",
    );
  if (expectedRoot && !isAbsolute(expectedRoot))
    throw problem(
      "INVALID_ARGUMENTS",
      "expectedRoot must be an absolute canonical path",
    );
  // Compare against the bound root without resolving the caller's path.
  if (expectedRoot && expectedRoot !== root)
    throw problem(
      "PROJECT_ROOT_MISMATCH",
      "Select the expected project handle or connect to that project root",
      {
        expected: expectedRoot,
        actual: root,
      },
    );
  const seen = new Set();
  for (const { path } of expectedFiles ?? []) {
    try {
      editable(path);
    } catch (error) {
      throw problem("INVALID_ARGUMENTS", error.message);
    }
    if (seen.has(path))
      throw problem(
        "INVALID_ARGUMENTS",
        "Duplicate expected source path: " + path,
      );
    seen.add(path);
  }
  const activeRoot = await candidateRoot(root, candidate);
  const result = {
    root,
    activeRoot,
    candidate: candidate ?? null,
    id: null,
    revision: null,
    files: [],
  };
  if (expectedId) {
    try {
      const design = await safePath(activeRoot, "chipsim.design.json");
      await safePath(activeRoot, "chipsim.lock.json");
      result.id = (await loadDesign(design)).config.id;
    } catch (error) {
      throw problem(
        "PROJECT_ID_UNAVAILABLE",
        "Cannot verify ID without valid design and lock manifests",
        {
          expected: expectedId,
          diagnostic: error.message,
        },
      );
    }
    if (result.id !== expectedId)
      throw problem("PROJECT_ID_MISMATCH", "Project ID does not match", {
        expected: expectedId,
        actual: result.id,
      });
  }
  let revisionFiles;
  if (expectedRevision) {
    const current = await revision(activeRoot);
    result.revision = current.id;
    if (result.revision !== expectedRevision)
      throw problem(
        "PROJECT_REVISION_MISMATCH",
        "Project revision does not match",
        {
          expected: expectedRevision,
          actual: result.revision,
        },
      );
    revisionFiles = new Map(current.inputs.map((file) => [file.path, file]));
  }
  for (const { path, sha256: expectedSha256 } of expectedFiles ?? []) {
    const file = revisionFiles
      ? revisionFiles.get(path)
      : await safePath(activeRoot, path)
          .then(fileDigest)
          .catch((error) => {
            if (error.code === "ENOENT") return null;
            throw error;
          });
    const sha256 = file?.sha256 ?? null;
    result.files.push({
      path,
      expectedSha256,
      sha256,
      status: !file
        ? "missing"
        : sha256 === expectedSha256
          ? "match"
          : "changed",
    });
  }
  if (result.files.some(({ status }) => status !== "match"))
    throw problem(
      "PROJECT_SOURCE_MISMATCH",
      "Frozen source files are missing or changed",
      result,
    );
  if (integration) {
    const { subsystemReport } = await import("./integration.js");
    result.integration = await subsystemReport(activeRoot);
  }
  return result;
}
