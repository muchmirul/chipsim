import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

test(
  "FIFO episode contract, replay, fault controls and frozen expression masks",
  { timeout: 180000, skip: process.platform === "win32" },
  async () => {
    const run = promisify(execFile);
    const script = fileURLToPath(
      new URL("../extensions/rl/test_episode.py", import.meta.url),
    );
    const { stderr } = await run("python3", ["-B", script, "-v"]);
    assert.match(stderr, /\nOK\b/);
  },
);

test(
  "archived FIFO controls reproduce offline without an HDL installation",
  { skip: process.platform === "win32" },
  async () => {
    const run = promisify(execFile);
    const cli = fileURLToPath(
      new URL("../scripts/chipsim.mjs", import.meta.url),
    );
    for (const [name, pin, reward] of [
      [
        "correct",
        "725b90ca2e15bbb77300453f75a090f4e623448d7f02c2d57d9c9637783b8428",
        1,
      ],
      [
        "public-only",
        "a9d7ddf7bb205341b10c2302edd41b75fdd00b8fdccfb419975679a114f35ccb",
        0,
      ],
    ]) {
      const folder = fileURLToPath(
        new URL("./fixtures/rl-fifo-v1/" + name, import.meta.url),
      );
      const { stdout } = await run(process.execPath, [
        cli,
        "rl",
        "replay",
        folder,
        "--sha256",
        pin,
      ]);
      const { result } = JSON.parse(stdout);
      assert.equal(result.trainingEligible, false);
      assert.equal(result.result.calls, 6);
      assert.equal(result.result.reward, reward);
    }
  },
);
