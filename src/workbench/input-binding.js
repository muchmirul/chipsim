import { mkdir, open, rm } from "node:fs/promises";
import { join } from "node:path";
import { atomic, identity, json } from "../design/store.js";
import { requireMappedTop } from "../design/replay.js";
import { verifyEvidence } from "../design/evidence.js";
import { editable, problem, withProjectLock } from "./files.js";
import { decodeChunk, receiveChunk } from "./resumable-upload.js";

export function bindInput(root, store, args) {
  const { requestId, path, kind, sha256, bytes, original, artifact, top } =
    args;
  editable(path); // A logical evidence label only. It is never opened.
  if ((kind === "mapped-netlist") !== Boolean(top))
    throw problem(
      "INVALID_ARGUMENTS",
      "Only mapped netlists require a top module pin",
    );
  if (
    artifact &&
    (args.data !== undefined ||
      args.offset !== undefined ||
      args.finish !== undefined ||
      args.chunkSha256 !== undefined ||
      original !== undefined)
  )
    throw problem(
      "INVALID_ARGUMENTS",
      "Select a producer artifact or upload chunks",
    );
  if (!artifact && !original?.trim())
    throw problem(
      "INVALID_ARGUMENTS",
      "Supply the original evidence identifier for an upload",
    );
  const declaration = {
    path,
    kind,
    payload: { sha256, bytes },
    ...(top ? { top } : {}),
    provenance: artifact
      ? { kind: "producer-artifact", artifact }
      : { kind: "historical-upload", original },
  };
  const key = identity(declaration);
  return withProjectLock(root, async () => {
    const dir = join(store.root, "input-uploads", identity(requestId));
    const receipt = join(dir, "receipt.json");
    const payloadPath = join(dir, "payload");
    let state = await json(receipt).catch((error) => {
      if (error.code === "ENOENT") return null;
      throw error;
    });
    if (state && state.key !== key)
      throw problem(
        "REQUEST_CONFLICT",
        "Request already binds different evidence",
      );
    if (state?.binding) {
      const binding = await verifyEvidence(store, state.binding);
      if (
        args.data !== undefined ||
        args.offset !== undefined ||
        args.chunkSha256 !== undefined
      ) {
        const chunk = decodeChunk(args);
        const offset = args.offset ?? 0;
        if (offset + chunk.length > bytes)
          throw problem(
            "BYTE_RANGE",
            "Chunk goes beyond the bound evidence size",
          );
        const handle = await open(store.blobPath(sha256), "r");
        try {
          const verified = Buffer.alloc(chunk.length);
          const { bytesRead } = await handle.read(
            verified,
            0,
            chunk.length,
            offset,
          );
          if (bytesRead !== chunk.length || !verified.equals(chunk))
            throw problem(
              "EDIT_CONFLICT",
              "Chunk differs from the completed input binding",
            );
        } finally {
          await handle.close();
        }
      }
      return { complete: true, nextOffset: bytes, binding };
    }
    let payload;
    if (artifact) {
      const source = await verifyEvidence(store, artifact);
      if (
        source.format !== "chipsim-artifact" ||
        !source.producer ||
        source.provenance !== "captured"
      )
        throw problem(
          "UNSUPPORTED_ARTIFACT",
          "Expected a captured producer artifact in this project",
        );
      payload = source.payload;
    } else {
      if (!state) {
        await mkdir(dir, { recursive: true });
        await atomic(receipt, { key });
      }
      const nextOffset = await receiveChunk(
        payloadPath,
        args,
        "INPUT_DIGEST_MISMATCH",
      );
      if (!args.finish) return { complete: false, nextOffset };
      payload = await store.putFile(payloadPath);
    }
    if (payload.sha256 !== sha256 || payload.bytes !== bytes)
      throw problem(
        "INPUT_DIGEST_MISMATCH",
        "Evidence does not match the independently pinned size and digest",
      );
    if (top) await requireMappedTop(store, payload, top);
    const binding = await store.put("input-binding", declaration);
    await atomic(receipt, { key, binding: binding.id });
    if (!artifact) await rm(payloadPath, { force: true });
    return { complete: true, nextOffset: bytes, binding };
  });
}
