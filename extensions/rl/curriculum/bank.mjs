// Fixed, developer-authored CSV fixture, with no vendor or firmware inputs.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import { registerModel } from "../../../src/models/index.js";
import { ProgramDebugger } from "../../../src/program/engine.js";
import { parseProgram } from "../../../src/program/parse.js";
const here = import.meta.dirname;
const out = process.argv[2];
const table = JSON.parse(
  execFileSync(
    process.execPath,
    [
      join(here, "../../../scripts/chipsim.mjs"),
      "table",
      "registers",
      join(here, "bank.csv"),
      "--width",
      "32",
      "--priority",
      "after",
      "--name",
      "p0",
      "--out",
      out,
    ],
    { encoding: "utf8" },
  ),
);
assert.ok(table.ok && table.checks.every((check) => check.passed));
const model = registerModel(
  JSON.parse(readFileSync(join(out, "model.json"), "utf8")),
);
const program = parseProgram(readFileSync(join(here, "bank.chip"), "utf8"));
const session = new ProgramDebugger(model, program);
const debug = session.continue();
assert.equal(debug.status, "halted", JSON.stringify(debug.diagnostics));
const rows = session.trace.slice(1).map(({ signals: s }) => {
  assert.ok(s.valid && !s.error);
  return {
    input: [0, s.write ? 2 : 1, s.address, s.write_data],
    read: s.write ? null : s.read_data,
  };
});
console.log(JSON.stringify({ source: table.source.sha256, debug, rows }));
