// Attach the replay to an existing Tiny Tapeout bootstrap manifest.
import { leanInputs, proofCheck, reportPath } from "./adapter.js";

export function attachLeanProfile(
  config,
  acceptance,
  { directory, top, requirements },
) {
  const task = "lean";
  if (
    !config.tasks?.synthesis ||
    !config.targets?.release ||
    config.tasks[task] ||
    config.targets.proof ||
    acceptance.leanHardware
  )
    throw Error(
      "Expected a fresh manufacturing project without a Lean proof target",
    );
  const sources = config.tasks.synthesis.options?.sources || [];
  if (sources.length !== 1 || config.tasks.synthesis.options.top !== top)
    throw Error("Proof requires the same single source and top as synthesis");
  const definition = {
    adapter: "leanhardware",
    options: { source: sources[0], top, contract: directory },
    outputs: [{ path: reportPath, kind: "proof-report" }],
  };
  leanInputs(definition);
  const required = task + ":" + proofCheck;
  const ids = Object.keys(requirements);
  if (
    !ids.length ||
    ids.some((id) => !id.trim() || typeof requirements[id] !== "string")
  )
    throw Error("Expected named requirements with descriptions");
  config.engineering ||= {};
  config.engineering.requirements ||= [];
  for (const id of ids) {
    const existing = config.engineering.requirements.find((r) => r.id === id);
    if (existing && existing.description !== requirements[id])
      throw Error("Requirement already has a different description: " + id);
    if (!existing)
      config.engineering.requirements.push({
        id,
        description: requirements[id],
      });
  }
  config.tasks[task] = definition;
  config.targets.proof = { tasks: [task], requiredChecks: [required] };
  config.tasks.synthesis.needs = [
    ...new Set([...(config.tasks.synthesis.needs || []), task]),
  ];
  config.targets.release.requiredChecks.push(required);
  config.targets.release.evidencePolicy = [
    ...(config.targets.release.evidencePolicy || []),
    ...ids.map((id) => ({ id, kind: proofCheck, task })),
  ];
  acceptance.leanHardware = { task, requirements: ids };
}
