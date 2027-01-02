import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const real = process.env.CHIPSIM_TEST_PROGRESSIVE === "1";

async function episode(...args) {
  const { stdout } = await run(process.execPath, [
    join(root, "scripts/chipsim.mjs"),
    "rl",
    "progressive",
    ...args,
  ]);
  const r = JSON.parse(stdout);
  assert.equal(r.ok, true);
  return r.result;
}

test(
  "progressive exercises stay separate from P0, including optional independent HDL controls",
  { skip: process.platform === "win32", timeout: 120000 },
  async () => {
    const info = await episode("list");
    assert.equal(info.profile, "progressive-development-v1");
    assert.equal(info.trainingEligible, false);
    assert.deepEqual(
      [...new Set(Object.values(info.families).map((x) => x.level))].sort(),
      [1, 2, 3, 4, 5, 6],
    );
    const { stderr } = await run("python3", [
      "-B",
      join(root, "extensions/rl/test_progressive.py"),
      "-v",
    ]);
    assert.match(stderr, /\nOK\b/);
    if (real) assert.doesNotMatch(stderr, /skipped/);
  },
);

test(
  "a bound solver receives only public instructions and idempotent step receipts",
  { skip: !real, timeout: 90000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), "chipsim-progressive-"));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const path = join(dir, "episode");
    const first = await episode("reset", path, "--family", "sequence");
    assert.equal(first.phase, "open");
    const previous = process.env.CHIPSIM_RL_EPISODE;
    process.env.CHIPSIM_RL_EPISODE = path;
    t.after(() => {
      if (previous === undefined) delete process.env.CHIPSIM_RL_EPISODE;
      else process.env.CHIPSIM_RL_EPISODE = previous;
    });
    const { default: register } =
      await import("../extensions/rl/progressive/solver.ts");
    const tools = {};
    register({ registerTool: (tool) => (tools[tool.name] = tool) });
    assert.deepEqual(Object.keys(tools), [
      "chipsim_instructions",
      "chipsim_act",
    ]);
    const start = await tools.chipsim_instructions.execute("read", {});
    assert.deepEqual(start.details, first);
    const action = {
      action: { op: "simulate" },
      expected_digest: first.digest,
      request_id: "try-1",
    };
    const a = await tools.chipsim_act.execute("one", action);
    assert.equal(a.details.episode, first.episode);
    assert.equal(a.details.callsLeft, first.callsLeft - 1);
    assert.deepEqual(await tools.chipsim_act.execute("two", action), a);
    assert.doesNotMatch(
      JSON.stringify(a),
      /privateSeed|privateGrade|solution|pins/,
    );
    assert.equal((await episode("cancel", path)).result.reward, null);
  },
);
