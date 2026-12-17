export const lifecycleUri = "chipsim://guide/lifecycle";
export const lifecycleVersion = 1;

// Each entry supplies the published playbook and the planner's exit criteria.
export const stages = Object.fromEntries(
  [
    [
      "requirements",
      "Define the product or IP",
      [],
      "Design owner",
      [
        "Intended use and project boundary",
        "Operating conditions and stakeholder needs",
      ],
      [
        "Assign stable requirement IDs and measurable acceptance criteria.",
        "Record assumptions, open decisions, and the verification method for each requirement.",
      ],
      "Reviewed requirements baseline with traceable acceptance criteria",
      "Resolve decisions that affect the requested behavior and record approval for the revised baseline.",
    ],
    [
      "architecture",
      "Define architecture and interfaces",
      ["requirements"],
      "Architect",
      [
        "Requirements baseline",
        "Interface, clock, reset, power, and process constraints",
      ],
      [
        "Partition hardware, IP, and firmware responsibilities.",
        "Document protocols, register semantics, clock and reset domains, IO, and budgets with units. Review early test and physical feasibility.",
      ],
      "Reviewed architecture, interfaces, and allocated requirements",
      "Revisit the allocation or interface budget with the owner and revise affected requirements.",
    ],
    [
      "verification-plan",
      "Plan verification and manufacturing test",
      ["requirements"],
      "Verification and test owners",
      [
        "Requirements and known interface assumptions",
        "Intended test and manufacturing scope",
      ],
      [
        "Map requirements to independent tests, assertions, proofs, analysis, or review.",
        "Define coverage and closure criteria. Plan scan, memory self-test, test access, and tester needs when applicable.",
      ],
      "Reviewed verification plan with named checks, independent expectations, coverage goals, and owners",
      "Resolve missing expected results and testability gaps before depending on the affected checks.",
    ],
    [
      "rtl",
      "Implement RTL and integrate IP",
      ["architecture"],
      "RTL owner",
      [
        "Interface specification",
        "Ordered sources, DUT top, and generated input producers",
      ],
      [
        "Implement or import RTL and pin IP revisions.",
        "Elaborate the design and review lint, clock and reset crossings, and firmware-visible interfaces as applicable.",
      ],
      "Reproducible RTL baseline with elaboration and applicable integration checks",
      "Inspect the failing task and captured sources, correct the design, then rerun the relevant checks.",
    ],
    [
      "verification",
      "Verify function and close coverage",
      ["rtl", "verification-plan"],
      "Verification owner",
      [
        "RTL or selected verification subject",
        "Independent expected behavior and the appropriate harness or proof",
      ],
      [
        "For OpenTitan testplans and seed campaigns read chipsim://guide/verification and inspect verification_status for missing witnesses.",
        "Run declared regressions and applicable formal or equivalence targets.",
        "Review failures, proof scope, assumptions, coverage gaps, and linked requirement results.",
      ],
      "Passing requested tests or proof with scoped evidence and the applicable requirement results",
      "Inspect logs, waveform, or proof diagnostics. Preserve the independent oracle and rerun on the corrected revision.",
    ],
    [
      "synthesis",
      "Synthesize and implement test structures",
      ["rtl"],
      "Synthesis and test owners",
      [
        "Synthesizable RTL",
        "Target libraries and constraints for a technology-mapped run",
      ],
      [
        "Synthesize and review unmapped logic and timing exceptions.",
        "Run equivalence and scan or pattern generation when required by the project.",
      ],
      "Produced netlist and synthesis results with applicable equivalence or test evidence",
      "Fix top, constraints, libraries, unmapped logic, or test structures and regenerate the netlist.",
    ],
    [
      "physical",
      "Implement the physical design",
      ["synthesis"],
      "Physical design owner",
      [
        "Mapped design or a configured RTL-to-layout flow",
        "Process kit, libraries, IO plan, and physical constraints",
      ],
      [
        "Floorplan, place, build clocks, route, and extract parasitics.",
        "Iterate on congestion, timing, power distribution, and electrical constraints.",
      ],
      "Version-matched layout, netlist, constraints, parasitics, and physical reports appropriate to the requested deliverable",
      "Review the failing flow stage and adjust the floorplan, constraints, or design before rerunning affected stages.",
    ],
    [
      "signoff",
      "Close signoff and prepare tapeout",
      ["verification", "physical"],
      "Physical signoff or tapeout owner",
      [
        "Selected design and governing signoff rules",
        "Constraints, modes, corners, and applicable native deliverables",
      ],
      [
        "Review setup, hold, unconstrained paths, DRC, LVS, antenna, and applicable electrical or reliability checks.",
        "Use release_status for profile-backed signoff and retrieve a verified archive through release_package when requested.",
      ],
      "Scoped passing signoff checks and, for tapeout, a verified submission archive",
      "Resolve each missing, stale, or failed check under the governing project or profile policy, then recheck the selected release.",
    ],
    [
      "manufacturing",
      "Hand off for fabrication, packaging, and test",
      ["signoff"],
      "Shuttle, foundry, packaging, or production-test owner",
      [
        "Submission archive digest",
        "Approved package, pinout, and test definitions as applicable",
      ],
      [
        "Match submission and disposition to the delivered archive.",
        "Track lot, package revision, and wafer-sort or final-test results for the requested handoff.",
      ],
      "Documented external disposition tied to the submitted archive and applicable lot or sample",
      "Reconcile the reported rejection or mismatch with the external owner and capture the updated disposition.",
    ],
    [
      "bringup",
      "Bring up and validate silicon",
      ["manufacturing"],
      "Silicon validation owner",
      [
        "Identified device or sample and associated lot or submission",
        "Board, firmware, test conditions, and expected behavior",
      ],
      [
        "Check power, clock, reset, interfaces, and functional behavior.",
        "Compare measured results with requirements, then track characterization, qualification, and errata as applicable.",
      ],
      "Sample-linked measurements, defined conditions, deviations, and validation disposition",
      "Reproduce the measurement, record the deviation, and reopen the affected requirements or design work for a respin.",
    ],
  ].map(([id, title, dependencies, owner, inputs, steps, exit, recovery]) => [
    id,
    {
      id,
      title,
      dependencies,
      owner,
      inputs,
      steps,
      exit,
      recovery,
      uri: lifecycleUri + "/" + id,
    },
  ]),
);

export const goals = Object.fromEntries(
  [
    ["requirements", "requirements", "requirements"],
    ["architecture", "architecture", "architecture"],
    ["verification-plan", "verification-plan", "verification-plan"],
    ["rtl", "rtl", "rtl"],
    ["simulation", "verification", "verification"],
    ["verification", "verification", "verification"],
    ["formal", "verification", "verification"],
    ["equivalence", "verification", "verification"],
    ["synthesis", "synthesis", "synthesis"],
    ["physical", "physical", "physical"],
    ["timing", "signoff", "signoff"],
    ["signoff", "signoff", "signoff"],
    ["tapeout", "signoff", "signoff"],
    ["manufacturing", "manufacturing", "manufacturing"],
    ["bringup", "bringup", "bringup"],
    ["lifecycle", "requirements", "bringup"],
  ].map(([id, from, through]) => [id, { id, from, through }]),
);

const accellera = "https://www.accellera.org/downloads/ieee";
export const standards = [
  [
    "ISO/IEC/IEEE 15288",
    "2023",
    "ISO/IEC/IEEE",
    "standard",
    Object.keys(stages),
    "Tailor lifecycle processes to the requested scope",
    "Lifecycle and evidence plan",
    "https://www.iso.org/standard/81702.html",
  ],
  [
    "ISO/IEC/IEEE 29148",
    "2018",
    "ISO/IEC/IEEE",
    "standard",
    ["requirements", "architecture", "verification-plan", "verification"],
    "Requirements engineering and traceability",
    "Identified requirements and verification links",
    "https://www.iso.org/standard/72089.html",
  ],
  [
    "IEEE 1800",
    "2023",
    "IEEE",
    "standard",
    ["rtl", "verification"],
    "Applicable when SystemVerilog is selected",
    "Source standard, tool configuration, and supported language scope",
    accellera,
  ],
  [
    "IEEE 1800.2",
    "2020",
    "IEEE",
    "standard",
    ["verification-plan", "verification"],
    "Applicable when UVM is selected",
    "Verification components and supported UVM library",
    accellera,
  ],
  [
    "IEEE 1685",
    "2022",
    "IEEE",
    "standard",
    ["architecture", "rtl"],
    "Applicable when exchanging IP-XACT IP metadata",
    "Versioned component and integration metadata",
    accellera,
  ],
  [
    "IEEE 1801",
    "2024",
    "IEEE",
    "standard",
    ["architecture", "verification", "physical"],
    "Applicable when UPF power intent is selected",
    "Versioned power intent and applicable checks",
    accellera,
  ],
  [
    "OpenTitan hardware development stages",
    "Project documentation",
    "OpenTitan",
    "methodology",
    ["requirements", "verification-plan", "rtl", "verification"],
    "Example of separate design and verification maturity reviews",
    "Stage checklists and review dispositions",
    "https://opentitan.org/book/doc/project_governance/development_stages.html",
  ],
  [
    "OpenROAD Flow Scripts",
    "Project documentation",
    "OpenROAD",
    "methodology",
    ["synthesis", "physical", "signoff"],
    "Digital implementation sequence and physical-flow terminology",
    "Layout and implementation reports",
    "https://openroad-flow-scripts.readthedocs.io/en/latest/tutorials/FlowTutorial.html",
  ],
  [
    "Selected process kit and shuttle rules",
    "Pinned project profile",
    "Selected foundry or shuttle",
    "process-rule",
    ["physical", "signoff", "manufacturing"],
    "Applies when a project selects a fabrication route",
    "Applicable decks, corners, thresholds, and required delivery files",
    "chipsim://guide/manufacturing",
  ],
  [
    "ISO 26262-11",
    "2018",
    "ISO",
    "standard",
    [
      "requirements",
      "architecture",
      "verification-plan",
      "verification",
      "signoff",
      "bringup",
    ],
    "Semiconductor guidance for applicable automotive functional safety work",
    "Evidence and reviews under the project safety plan",
    "https://www.iso.org/standard/69604.html",
  ],
].map(([id, edition, publisher, kind, stages, applies, workProduct, uri]) => ({
  id,
  edition,
  publisher,
  kind,
  stages,
  applies,
  workProduct,
  uri,
}));

export const lifecycleResources = [
  { uri: lifecycleUri, name: "Digital chip lifecycle and outcomes" },
  ...Object.values(stages).map(({ uri, title }) => ({ uri, name: title })),
].map((resource) => ({ ...resource, mimeType: "application/json" }));

export function lifecycleResource(path) {
  if (path === "/lifecycle")
    return {
      version: lifecycleVersion,
      guide: "chipsim://docs/CHIP_LIFECYCLE.md",
      goals: Object.values(goals),
      stages: Object.values(stages).map(({ id, title, dependencies, uri }) => ({
        id,
        title,
        dependencies,
        uri,
      })),
      standards,
    };
  const stage = stages[path.slice("/lifecycle/".length)];
  if (!Object.hasOwn(stages, path.slice("/lifecycle/".length))) return null;
  return {
    version: lifecycleVersion,
    ...stage,
    standards: standards.filter((reference) =>
      reference.stages.includes(stage.id),
    ),
  };
}
