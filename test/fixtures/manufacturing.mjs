import { readFileSync } from "node:fs";

export function pilotHardware(name) {
  const root = new URL(
    "../../examples/leanhardware/" + name + "/hardware/",
    import.meta.url,
  );
  const read = (path) => readFileSync(new URL(path, root), "utf8");
  return {
    manufacturingMetadata: JSON.parse(read("metadata.json")),
    cases: JSON.parse(read("acceptance.json")).cases,
    counterRTL: read("project.v"),
    counterTestbench: read("tb.sv"),
  };
}

export const { manufacturingMetadata, cases, counterRTL, counterTestbench } =
  pilotHardware("counter");
