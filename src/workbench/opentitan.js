import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { identity } from "../design/store.js";
import { problem, readText } from "./files.js";

const helper = fileURLToPath(
  new URL("../../extensions/opentitan/testplan.py", import.meta.url),
);

export async function openTitanPlan(root, { path, imports = [] }, signal) {
  const python = process.env.CHIPSIM_DVSIM_PYTHON;
  if (!python || !isAbsolute(python))
    throw problem(
      "DVSIM_UNAVAILABLE",
      "Configure CHIPSIM_DVSIM_PYTHON as an absolute path. See chipsim://guide/verification",
    );
  if (!Array.isArray(imports) || imports.length > 31)
    throw problem("INVALID_PLAN", "At most 31 explicit imports");
  let bytes = 0;
  const files = [];
  for (const name of [path, ...imports]) {
    if (typeof name !== "string" || !name.endsWith(".hjson"))
      throw problem("INVALID_PLAN", "Expected .hjson input");
    const file = await readText(root, name);
    bytes += file.bytes;
    if (bytes > 1048576)
      throw problem("FILE_LIMIT", "Testplan sources exceed 1 MiB");
    files.push(file);
  }
  const parsed = await new Promise((resolve, reject) => {
    const child = execFile(
      python,
      ["-I", "-B", helper],
      {
        signal,
        timeout: 10000,
        maxBuffer: 384 * 1024,
        env: { LANG: "C.UTF-8" },
      },
      (error, stdout, stderr) => {
        if (error)
          return reject(
            problem(
              "DVSIM_TESTPLAN",
              (stderr || error.message).trim().slice(0, 512),
            ),
          );
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(problem("DVSIM_TESTPLAN", "Invalid parser output"));
        }
      },
    );
    child.stdin.on("error", () => {}); // execFile reports early parser exit
    child.stdin.end(JSON.stringify(files));
  });
  const sources = files.map(({ path, sha256, bytes }) => ({
    path,
    sha256,
    bytes,
  }));
  return {
    ...parsed,
    sources,
    digest: identity({ parsed, sources }),
    scope:
      "Planned tests and coverage only. No execution or measured coverage.",
  };
}
