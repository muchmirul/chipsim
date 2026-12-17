import { mkdir, rm, mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { hash, json, atomic } from "../design/store.js";
import { importEvidence } from "../design/evidence.js";
import { problem, withProjectLock } from "./files.js";
import { receiveChunk } from "./resumable-upload.js";

export function receiveEvidence(root, store, args) {
  return withProjectLock(root, async () => {
    const dir = join(store.root, "imports", hash(args.requestId));
    await mkdir(dir, { recursive: true });
    const receipt = join(dir, "upload.json"),
      path = join(dir, "evidence.zip");
    let state = await json(receipt).catch((e) => {
      if (e.code === "ENOENT") return null;
      throw e;
    });
    if (!state) {
      state = { sha256: args.sha256, bytes: args.bytes, complete: false };
      await atomic(receipt, state);
    }
    if (state.sha256 !== args.sha256 || state.bytes !== args.bytes)
      throw problem(
        "REQUEST_CONFLICT",
        "Upload request identifies another bundle",
      );
    if (state.complete) return state;
    const nextOffset = await receiveChunk(path, args);
    if (!args.finish) return { ...state, nextOffset };
    const staged = await mkdtemp(join(dir, "staged-"));
    try {
      await promisify(execFile)(
        "python3",
        [
          fileURLToPath(
            new URL("../../scripts/unpack-evidence.py", import.meta.url),
          ),
          path,
          staged,
        ],
        { timeout: 300000 },
      );
      const result = await importEvidence(store, staged);
      state = { ...state, complete: true, nextOffset, ...result };
      await atomic(receipt, state);
      await rm(path, { force: true });
      return state;
    } finally {
      await rm(staged, { recursive: true, force: true });
    }
  });
}
