import { open } from "node:fs/promises";
import { fileDigest, hash } from "../design/store.js";
import { problem } from "./files.js";

export function decodeChunk({ data = "", chunkSha256 }) {
  const chunk = Buffer.from(data, "base64");
  if (chunk.toString("base64") !== data || chunk.length > 65536)
    throw problem(
      "INVALID_CHUNK",
      "Expected a canonical base64 chunk of at most 64 KiB",
    );
  if (chunkSha256 !== undefined && hash(chunk) !== chunkSha256)
    throw problem("INVALID_CHUNK", "Chunk SHA-256 does not match");
  return chunk;
}

export async function receiveChunk(
  path,
  { offset = 0, data = "", bytes, sha256, finish, chunkSha256 },
  mismatchCode = "INCOMPLETE_UPLOAD",
) {
  const chunk = decodeChunk({ data, chunkSha256 });
  const handle = await open(path, "a+");
  let nextOffset;
  try {
    nextOffset = (await handle.stat()).size;
    if (
      offset > nextOffset ||
      offset + chunk.length > bytes ||
      nextOffset > bytes
    )
      throw problem("BYTE_RANGE", "Invalid upload offset or size");
    const overlap = Math.min(nextOffset - offset, chunk.length);
    const prefix = Buffer.alloc(overlap);
    if (
      (await handle.read(prefix, 0, overlap, offset)).bytesRead !== overlap ||
      !prefix.equals(chunk.subarray(0, overlap))
    )
      throw problem("EDIT_CONFLICT", "Conflicting upload bytes");
    if (overlap < chunk.length) {
      await handle.writeFile(chunk.subarray(overlap));
      await handle.sync();
      nextOffset = offset + chunk.length;
    }
  } finally {
    await handle.close();
  }
  if (finish) {
    if (nextOffset !== bytes)
      throw problem(
        "INCOMPLETE_UPLOAD",
        "Upload size differs from its declaration",
      );
    if ((await fileDigest(path, bytes)).sha256 !== sha256)
      throw problem(
        mismatchCode,
        "Upload SHA-256 differs from its declaration",
      );
  }
  return nextOffset;
}
