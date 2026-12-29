import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

test(
  "P0 task discovery and CPU contracts, with optional isolated HDL checks",
  { skip: process.platform === "win32", timeout: 300000 },
  async () => {
    const run = promisify(execFile);
    const cli = fileURLToPath(
      new URL("../scripts/chipsim.mjs", import.meta.url),
    );
    const { stdout } = await run(process.execPath, [
      cli,
      "rl",
      "curriculum",
      "list",
    ]);
    const { result } = JSON.parse(stdout);
    assert.equal(result.profile, "p0-development-v2");
    assert.equal(result.trainingEligible, false);
    assert.deepEqual(result.profiles["timer-integration-v1"], {
      timer: ["integrate"],
    });
    assert.deepEqual(result.assignments.timer, [
      "implement",
      "repair",
      "verify",
      "diagnose",
      "program",
    ]);
    const file = fileURLToPath(
      new URL("../extensions/rl/test_curriculum.py", import.meta.url),
    );
    const { stderr } = await run("python3", ["-B", file, "-v"]);
    assert.match(stderr, /\nOK\b/);
    if (process.env.CHIPSIM_RL_DOCKER === "1")
      assert.doesNotMatch(stderr, /skipped/);
  },
);

test(
  "frozen three-seed comparison and operator controls",
  {
    skip: process.platform === "win32",
  },
  async () => {
    const file = fileURLToPath(
      new URL("../extensions/rl/test_trials.py", import.meta.url),
    );
    const { stderr } = await promisify(execFile)("python3", ["-B", file, "-v"]);
    assert.match(stderr, /\nOK\b/);
  },
);
