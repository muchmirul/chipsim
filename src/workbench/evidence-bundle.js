import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { exportEvidence, verifyEvidence } from "../design/evidence.js";
import { problem } from "./files.js";

export async function bundleEvidence(store, id) {
  const dir = await mkdtemp(join(tmpdir(), "chipsim-result-"));
  try {
    const evidence = join(dir, "evidence"),
      zip = join(dir, "evidence.zip");
    const origin = await verifyEvidence(store, id);
    if (!["chipsim-run", "chipsim-input-binding"].includes(origin.format))
      throw problem(
        "UNSUPPORTED_ARTIFACT",
        "Select a managed run or an input binding",
      );
    await exportEvidence(store, id, evidence, { maxBytes: 256 * 1048576 });
    try {
      await promisify(execFile)(
        "python3",
        [
          fileURLToPath(
            new URL("../../scripts/manufacturing-archive.py", import.meta.url),
          ),
          evidence,
          zip,
          "--evidence",
        ],
        { timeout: 120000, maxBuffer: 65536 },
      );
    } catch (error) {
      if (error.code === "ENOENT")
        throw problem(
          "MISSING_TOOL",
          "Evidence ZIP packaging requires Python 3",
        );
      throw error;
    }
    const payload = await store.putFile(zip);
    const record = await store.put("evidence-bundle-archive", {
      path: "evidence.zip",
      payload,
      evidence: id,
      provenance: "verified-evidence-export",
    });
    return { artifact: record.id, evidence: id, ...payload };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
