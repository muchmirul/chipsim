import { readFileSync } from "node:fs";

export function pilotHardware(name) {
  const root = new URL(
    "../../examples/leanhardware/" + name + "/hardware/",
    import.meta.url,
  );
  const read = (path) => readFileSync(new URL(path, root), "utf8");
  const pilotAcceptance = JSON.parse(read("acceptance.json"));
  return {
    manufacturingMetadata: JSON.parse(read("metadata.json")),
    cases: pilotAcceptance.cases,
    pilotAcceptance,
    counterRTL: read("project.v"),
    counterTestbench: read("tb.sv"),
  };
}

export const {
  manufacturingMetadata,
  cases,
  pilotAcceptance,
  counterRTL,
  counterTestbench,
} = pilotHardware("counter");
