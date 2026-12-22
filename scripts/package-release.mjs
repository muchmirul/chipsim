import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import metadata from "../package.json" with { type: "json" };
import { runtimeIdentity } from "../src/design/project.js";
import { json, fileDigest } from "../src/design/store.js";
import { manufacturingProfiles } from "../src/manufacturing/profiles.js";
import { standardsReport } from "../src/workbench/standards.js";
import { toolCatalog } from "../src/catalog/repositories.js";

const exec = promisify(execFile);
const cwd = fileURLToPath(new URL("../", import.meta.url));
const [destination, ...args] = process.argv.slice(2);
const candidate = args.length === 1 && args[0] === "--candidate";
if (
  !destination ||
  (!candidate && (args.length !== 2 || args[0] !== "--matrix-log"))
)
  throw Error(
    "Usage: node scripts/package-release.mjs NEW_DIRECTORY (--candidate | --matrix-log FILE)",
  );
assert.equal(metadata.private, true);
const output = resolve(destination);
const runtime = await runtimeIdentity();
const profiles = await manufacturingProfiles();
const profile = profiles.find(({ id }) => id === "tinytapeout-ihp-v1");
const qualification = {
  format: "chipsim-release-qualification",
  version: 1,
  packageVersion: metadata.version,
  runtime,
  status: "candidate",
};
if (!candidate) {
  const log = await readFile(args[1], "utf8");
  const files = Array.from(
    log.matchAll(/^# Acceptance record: (.*)$/gm),
    ([, file]) => file,
  );
  const fixtures = [];
  for (const file of files) {
    const record = await json(file);
    assert.deepEqual(record.runtime, runtime);
    assert.equal(record.profile, profile.id);
    assert.equal(record.digest, profile.digest);
    assert.equal(record.failure.state, "failed");
    assert.equal(record.release.state, "completed");
    assert.equal(record.package.state, "completed");
    assert.equal(record.readiness.ready, true);
    assert.equal(record.reviewedPlan, record.release.plan);
    assert.ok(
      record.readiness.required.every(({ verdict }) => verdict === "pass"),
    );
    const archive = await fileDigest(
      join(dirname(file), "retrieved-submission.zip"),
    );
    assert.equal(archive.sha256, record.archive.sha256);
    fixtures.push({
      fixture: record.fixture,
      review: record.reviewedPlan,
      releaseRun: record.release.run,
      packageRun: record.package.run,
      archive,
      checks: record.readiness.required,
      raceScenarios: record.raceScenarios,
    });
  }
  assert.deepEqual(fixtures.map(({ fixture }) => fixture).sort(), [
    "counter",
    "fifo",
    "power",
    "uart",
  ]);
  const recovery = [];
  for (const [, file] of log.matchAll(
    /^# Bootstrap recovery record: (.*)$/gm,
  )) {
    const record = await json(file);
    assert.deepEqual(record.runtime, runtime);
    assert.equal(record.complete, true);
    assert.equal(record.editedSourcePreserved, true);
    recovery.push(record.mode);
  }
  assert.deepEqual(recovery.sort(), ["partial", "reply"]);
  Object.assign(qualification, {
    status: "native-ihp-verified",
    profile: profile.id,
    profileDigest: profile.digest,
    fixtures,
    recovery,
    matrixLog: await fileDigest(args[1]),
  });
}

await mkdir(output);
const write = (name, body) =>
  writeFile(join(output, name), body, { flag: "wx" });
const save = (name, data) => write(name, JSON.stringify(data, null, 2) + "\n");
const pack = await exec(
  "npm",
  ["pack", "--ignore-scripts", "--json", "--pack-destination", output],
  { cwd, maxBuffer: 4 * 1048576 },
);
const packed = JSON.parse(pack.stdout)[0];
assert.equal(packed.version, metadata.version);
assert.equal(basename(packed.filename), packed.filename);
qualification.tarball = await fileDigest(join(output, packed.filename));
await save("QUALIFICATION.json", qualification);

const catalog = await toolCatalog();
await save("CATALOG.json", {
  ...catalog,
  tools: catalog.tools.map(({ executable, ...entry }) => entry),
});
const standards = await standardsReport(cwd);
await save("STANDARDS.json", standards.catalog);
for (const path of [".", "extensions/mcp"]) {
  const sbom = await exec(
    "npm",
    [
      "sbom",
      "--package-lock-only",
      "--omit=dev",
      "--sbom-format=spdx",
      "--prefix",
      path,
    ],
    { cwd, maxBuffer: 8 * 1048576 },
  );
  await write(
    path === "." ? "chipsim.spdx.json" : "optional-mcp.spdx.json",
    sbom.stdout,
  );
}
await write(
  "RELEASE-NOTES.md",
  await readFile(join(cwd, "docs", "RELEASE-1.0.md")),
);
let sums = "";
for (const name of (await readdir(output)).sort()) {
  const { sha256 } = await fileDigest(join(output, name));
  sums += sha256 + "  " + name + "\n";
}
await write("SHA256SUMS", sums);
console.log(
  JSON.stringify({
    version: metadata.version,
    status: qualification.status,
    output,
  }),
);
