import { stages } from "./lifecycle-catalog.js";

const profiles = {
  inspect: [
    "requirements",
    "file_list file_read file_search review_context review_diagnostics",
  ],
  repair: [
    "rtl",
    "file_read file_search file_write candidate_create candidate_list candidate_diff candidate_apply review_context review_result review_probe review_diagnostics trace source inspect_recorded",
  ],
  verify: [
    "verification",
    "verification_plan verification_status review_context review_result review_probe review_diagnostics opentitan_testplan differences trace source inspect_recorded",
  ],
  integrate: [
    "architecture",
    "file_read file_search file_write review_context review_result hardware differences compare",
  ],
  release: [
    "signoff",
    "compare project_acceptance release_status release_package evidence_bundle evidence_import workflow_start workflow_resume workflow_run_status workflow_cancel",
  ],
};
export const focuses = Object.keys(profiles);

export function focusedView(tools, focus, plan = {}) {
  if (!Object.hasOwn(profiles, focus))
    throw Error("Choose a focus from " + focuses.join(", "));
  const [stage, extra] = profiles[focus];
  const names = new Set(
    (
      "project project_preflight environment_check workflow_plan resource_read validate plan job_start job_status job_logs job_retry job_cancel artifacts artifact_read checks evidence " +
      extra
    ).split(" "),
  );
  for (const item of [plan, ...(plan.stages ?? [])]) {
    for (const action of [
      ...(item.nextActions ?? []),
      ...(item.reviewActions ?? []),
    ])
      if (action.tool) names.add(action.tool.replace(/^chipsim_/, ""));
  }
  if (tools.some((t) => t.name === "workspace_projects"))
    names.add("workspace_projects");
  const selected = tools.filter((t) => names.has(t.name));
  if (selected.length !== names.size)
    throw Error("Focus references an unavailable operation");
  return {
    focus,
    guide: stages[stage].uri,
    full: "chipsim://schema/tools",
    schemaPrefix: "chipsim://schema/tools/",
    operations: selected.map((t) => t.name),
  };
}

export function schemaResource(value, tools) {
  const uri = new URL(value);
  if (
    uri.protocol !== "chipsim:" ||
    uri.host !== "schema" ||
    uri.search ||
    uri.hash
  )
    throw Error("Unknown schema URI");
  const entry =
    uri.pathname === "/tools"
      ? tools
      : tools.find((t) => uri.pathname === "/tools/" + t.name);
  if (!entry) throw Error("Unknown workbench schema");
  return {
    uri: value,
    mimeType: "application/json",
    text: JSON.stringify(entry),
  };
}
