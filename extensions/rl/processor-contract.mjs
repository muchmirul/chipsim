// Operator-side preflight. No imports from a provider and no solver actions.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { Store, identity } from "../../src/design/store.js";
import { checksForTarget } from "../../src/design/service.js";

const token = (s) =>
  typeof s === "string" && /^[a-z0-9][a-z0-9_.+-]{0,79}$/.test(s);
const scalar = ["architecture", "isa", "abi", "trace"];
const choices = { cpu: "processors", bus: "buses", target: "targets" };
const header = {
  format: "chipsim-processor-preflight",
  version: 1,
  trainingEligible: false,
  reward: null,
};
export function negotiate(provider, requirements) {
  if (
    provider?.format !== "chipsim-processor-extension" ||
    provider.version !== 1
  )
    throw Error("Unsupported processor extension contract");
  const selected = {};
  for (const key of scalar) {
    if (
      !token(provider[key]) ||
      (requirements[key] !== undefined && requirements[key] !== provider[key])
    )
      throw Error("Invalid or incompatible " + key);
    selected[key] = provider[key];
  }
  for (const [key, field] of Object.entries(choices)) {
    const options = provider[field];
    if (
      !Array.isArray(options) ||
      !options.every(token) ||
      new Set(options).size !== options.length ||
      !options.includes(requirements[key])
    )
      throw Error("Invalid or unsupported " + key);
    selected[key] = requirements[key];
  }
  return {
    ...header,
    compatible: true,
    selected,
    capabilitiesSha256: identity(provider),
    evidence: null,
  };
}

export async function preflight(provider, options) {
  const result = negotiate(provider, options);
  const { project, run, target, require: required } = options;
  if (project === undefined && run === undefined && required === undefined)
    return result;
  if (!project || !/^[0-9a-f]{64}$/.test(run) || !required?.length)
    throw Error(
      "Evidence requires --project, --run SHA256 and --require task:check",
    );
  const checks = await checksForTarget(project, target, run);
  if (!checks.ready || checks.changes?.length || checks.run !== run)
    throw Error("Missing, failed or stale processor evidence");
  for (const name of required) {
    if (
      !checks.required.some(
        (row) => row.name === name && row.verdict === "pass",
      )
    )
      throw Error("Missing required check " + name);
  }
  const store = new Store(project);
  const record = await store.get(run, "run");
  const snapshot = await store.get(record.snapshot, "input-snapshot");
  const platform = snapshot.inputs.find((i) => i.path === "platform.json");
  const cpu = snapshot.inputs.find((i) => i.path === "processor.v");
  if (!platform || !cpu || platform.bytes > 65536)
    throw Error("Missing or oversized platform inputs");
  await store.verifyBlob(platform);
  const config = JSON.parse(
    await readFile(store.blobPath(platform.sha256), "utf8"),
  );
  if (
    config.cpu !== options.cpu ||
    config.bus !== options.bus ||
    config.processorSha256 !== cpu.sha256 ||
    config.capabilitiesSha256 !== result.capabilitiesSha256
  )
    throw Error("Captured platform differs from processor selection");
  return {
    ...result,
    evidence: {
      run,
      snapshot: record.snapshot,
      platformSha256: platform.sha256,
      processorSha256: cpu.sha256,
      required: checks.required,
    },
  };
}

async function main() {
  const fields = [...scalar, ...Object.keys(choices), "project", "run"];
  const { values } = parseArgs({
    options: {
      ...Object.fromEntries(fields.map((k) => [k, { type: "string" }])),
      require: { type: "string", multiple: true },
    },
  });
  let source = "";
  process.stdin.setEncoding("utf8");
  for await (const chunk of process.stdin) {
    source += chunk;
    if (source.length > 65536) throw Error("Oversized provider declaration");
  }
  console.log(JSON.stringify(await preflight(JSON.parse(source), values)));
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.log(
      JSON.stringify({ ...header, compatible: false, error: error.message }),
    );
    process.exitCode = 1;
  });
}
