import { readText } from "./files.js";

const profiles = {
  automotive: {
    references: ["ISO 26262", "ISO/SAE 21434"],
    obligations: [
      "safety-requirements",
      "hardware-verification",
      "cybersecurity-requirements",
    ],
  },
  industrial: {
    references: ["IEC 61508"],
    obligations: ["safety-functions", "failure-response", "verification"],
  },
  aerospace: {
    references: ["RTCA DO-254", "FAA AC 20-152A"],
    obligations: [
      "hardware-requirements",
      "requirements-verification",
      "configuration-review",
    ],
  },
  medical: {
    references: ["IEC 60601-1"],
    obligations: ["essential-performance", "risk-controls", "verification"],
  },
  fpga: {
    references: [],
    obligations: [
      "pin-and-timing-constraints",
      "timing-closure",
      "configuration-verification",
    ],
  },
  research: {
    references: [],
    obligations: ["reproducibility", "experiment-verification"],
  },
};

const validId = (value) =>
  typeof value === "string" && /^[\w.-]{1,128}$/.test(value);
const isObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value);

export async function readStandards(root) {
  let file;
  try {
    file = await readText(root, "chipsim.standards.json");
  } catch (error) {
    if (error.code === "ENOENT") return { sha256: null, selected: [] };
    throw error;
  }
  const data = JSON.parse(file.text);
  if (
    data?.format !== "chipsim-standards" ||
    data.version !== 1 ||
    !Array.isArray(data.profiles) ||
    data.profiles.length > 24
  )
    throw Error(
      "Expected chipsim-standards version 1 with a bounded profiles array",
    );
  const selected = [];
  const used = new Set();
  for (const item of data.profiles) {
    if (
      !validId(item?.id) ||
      used.has(item.id) ||
      !["disabled", "advisory", "enforced"].includes(item.mode)
    )
      throw Error(
        "Each standards profile needs a unique ID and an explicit supported mode",
      );
    used.add(item.id);
    const builtin = Object.hasOwn(profiles, item.id) ? profiles[item.id] : null;
    const obligations = builtin?.obligations ?? item.obligations;
    if (
      !Array.isArray(obligations) ||
      !obligations.length ||
      obligations.length > 64 ||
      !obligations.every(validId) ||
      new Set(obligations).size !== obligations.length
    )
      throw Error("Custom standards profiles need 1–64 unique obligation IDs");
    if (builtin && item.obligations !== undefined)
      throw Error("Use a custom profile to declare custom obligations");
    if (
      item.requirements !== undefined &&
      (!isObject(item.requirements) ||
        Object.entries(item.requirements).some(
          ([obligation, ids]) =>
            !obligations.includes(obligation) ||
            !Array.isArray(ids) ||
            !ids.length ||
            ids.length > 32 ||
            !ids.every(validId) ||
            new Set(ids).size !== ids.length,
        ))
    )
      throw Error(
        "Map standards obligations to unique declared requirement IDs",
      );
    selected.push({
      id: item.id,
      mode: item.mode,
      obligations,
      requirements: item.requirements ?? {},
    });
  }
  return { sha256: file.sha256, selected };
}

export async function standardsReport(
  root,
  { declared = [], covered = [] } = {},
) {
  const policy = await readStandards(root);
  const blockers = [];
  const assessments = policy.selected.map(
    ({ id, mode, obligations, requirements }) => {
      const checks =
        mode === "disabled"
          ? []
          : obligations.map((obligation) => {
              const required = Object.hasOwn(requirements, obligation)
                ? requirements[obligation]
                : [];
              const missing = required.filter(
                (name) => !declared.includes(name) || !covered.includes(name),
              );
              const status = !required.length
                ? "unmapped"
                : missing.length
                  ? "missing-evidence"
                  : "covered";
              if (mode === "enforced" && status !== "covered")
                blockers.push(id + "/" + obligation);
              return { obligation, required, missing, status };
            });
      return { id, mode, checks };
    },
  );
  return {
    catalog: profiles,
    policySha256: policy.sha256,
    assessments,
    blockers,
    scope: "Project evidence mapping for selected obligations",
  };
}
