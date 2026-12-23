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
