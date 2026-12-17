import { join, dirname } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { readBounded } from "../agent/io.js";
import { execute } from "./process.js";
import { hash, json, localPath } from "./store.js";

const sha = /^[a-f0-9]{64}$/;
const integer = (value, lo, hi) =>
  Number.isSafeInteger(value) && value >= lo && value <= hi;
const checksumSize = 2;
const report = (kind) => "out/" + kind + "-assessment.json";

export function validateBridgeAdapter(task) {
  const o = task.options || {};
  if (task.adapter === "image-assemble") {
    if (
      task.tool ||
      o.command ||
      !Array.isArray(o.support ?? []) ||
      o.support?.length > 32 ||
      !integer(o.rowBytes, 1, 128) ||
      !integer(o.maxRows, 1, 4096) ||
      !["little", "big"].includes(o.byteOrder) ||
      !integer(o.expectedRows, 1, o.maxRows) ||
      !sha.test(o.expectedImageSha256)
    )
      throw Error(
        "Image assembly requires explicit row width, capacity, row count, byte order and a pinned binary digest",
      );
    const pins = [o.assembler, o.source, ...(o.support || [])];
    for (const pin of pins) {
      if (!pin || !sha.test(pin.sha256))
        throw Error("Assembly inputs require path and SHA-256");
      localPath(pin.path);
    }
    if (
      !o.assembler.path.endsWith(".py") ||
      new Set(pins.map(({ path }) => path)).size !== pins.length
    )
      throw Error("Declare a pinned Python assembler and distinct input paths");
    if (
      !localPath(o.outputPrefix).startsWith("out/") ||
      [".bin", ".lst", ".meta.json"].some(
        (suffix) =>
          !task.outputs?.some(
            ({ path, required }) =>
              path === o.outputPrefix + suffix && required !== false,
          ),
      )
    )
      throw Error(
        "Declare required binary, listing and row map outputs under out/",
      );
  }
  if (task.adapter === "wire-check") {
    localPath(o.vectors);
    const f = o.frame;
    if (
      !f ||
      !integer(f.prefixBytes, 1, 16) ||
      !integer(f.lengthOffset, 0, f.prefixBytes - 1) ||
      !integer(f.statusBytes, 0, 16) ||
      !["little", "big"].includes(f.crcByteOrder)
    )
      throw Error(
        "Frame check requires prefix size, length offset, counted status bytes and CRC byte order",
      );
  }
}

export function verifyBridgeInputs(task, inputs) {
  if (task.adapter !== "image-assemble") return;
  const o = task.options;
  const pins = [o.assembler, o.source, ...(o.support || [])];
  for (const pin of pins)
    if (inputs.find((input) => input.path === pin.path)?.sha256 !== pin.sha256)
      throw Error(
        "Assembly input differs from its reviewed digest: " + pin.path,
      );
}

export async function executeAssembly(task, context) {
  const o = task.definition.options;
  const { workspace } = context;
  const prefix = join(workspace, o.outputPrefix);
  await mkdir(dirname(prefix), { recursive: true });
  const process = await execute(
    task.tools[0].path,
    [
      "-B",
      "-E",
      "-s",
      "./" + o.assembler.path,
      "assemble",
      "./" + o.source.path,
      "--capacity",
      String(o.rowBytes * o.maxRows),
      "--output-prefix",
      "./" + o.outputPrefix,
    ],
    {
      ...context,
      cwd: workspace,
      timeoutMs: task.definition.timeoutMs ?? 30000,
      capture: [
        { path: prefix + ".bin", limit: o.rowBytes * o.maxRows },
        { path: prefix + ".lst", limit: 1048576 },
        { path: prefix + ".meta.json", limit: 1048576 },
      ],
    },
  );
  if (!process.ok) return process;
  const assessment = {
    ok: false,
    byteOrder: o.byteOrder,
    expectedRows: o.expectedRows,
    maxRows: o.maxRows,
    rowBytes: o.rowBytes,
    expectedSha256: o.expectedImageSha256,
  };
  try {
    const image = await readBounded(prefix + ".bin", o.rowBytes * o.maxRows);
    const rows = (await json(prefix + ".meta.json", 1048576)).rows;
    const listing = (await readBounded(prefix + ".lst", 1048576))
      .toString("utf8")
      .trim()
      .split(/\r?\n/);
    assessment.sha256 = hash(image);
    assessment.bytes = image.length;
    if (
      image.length !== o.expectedRows * o.rowBytes ||
      assessment.sha256 !== o.expectedImageSha256 ||
      !Array.isArray(rows) ||
      rows.length !== o.expectedRows ||
      listing.length !== rows.length
    )
      throw Error(
        "Binary, listing or row count differs from the reviewed inventory",
      );
    for (const [index, row] of rows.entries()) {
      const offset = index * o.rowBytes;
      const bytes = image.subarray(offset, offset + o.rowBytes);
      const word = (
        o.byteOrder === "little" ? Buffer.from(bytes).reverse() : bytes
      ).toString("hex");
      if (
        row.index !== index ||
        row.byte_offset !== offset ||
        row.word_hex !== word ||
        row.bytes_hex !== bytes.toString("hex") ||
        !listing[index].includes(word)
      )
        throw Error("Listing and row map do not match binary at row " + index);
    }
    assessment.ok = true;
  } catch (error) {
    assessment.diagnostic = error.message;
  }
  const path = report("image");
  await writeFile(join(workspace, path), JSON.stringify(assessment, null, 2));
  return {
    ...process,
    ok: assessment.ok,
    reason: assessment.diagnostic ?? null,
  };
}

function crc16(bytes) {
  let crc = 0xffff;
  for (const byte of bytes) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit++)
      crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc;
}

function frameErrors(bytes, vector, frame) {
  const payload = vector.resultBytes + frame.statusBytes;
  const expectedLength = frame.prefixBytes + payload + checksumSize;
  const errors = [];
  if (bytes.length !== expectedLength) errors.push("WIRE_SIZE");
  if (bytes[frame.lengthOffset] !== payload) errors.push("LENGTH_FIELD");
  if (bytes.length >= frame.prefixBytes + checksumSize) {
    const crcOffset = bytes.length - checksumSize;
    const value =
      frame.crcByteOrder === "little"
        ? bytes.readUInt16LE(crcOffset)
        : bytes.readUInt16BE(crcOffset);
    if (value !== crc16(bytes.subarray(0, crcOffset))) errors.push("CRC16");
  } else errors.push("CRC16_MISSING");
  return {
    payload,
    expectedLength,
    wireBytes: bytes.length,
    lengthField: bytes[frame.lengthOffset] ?? null,
    errors,
  };
}

export async function executeWireCheck(task, { workspace }) {
  const { vectors, frame } = task.definition.options;
  const input = await json(join(workspace, vectors), 1048576);
  if (
    input?.version !== 1 ||
    input.format !== "chipsim-wire-vectors" ||
    !Array.isArray(input.cases) ||
    !input.cases.length ||
    input.cases.length > 256
  )
    throw Error("Expected 1–256 declared wire fixture cases");
  const ids = new Set();
  const cases = input.cases.map((vector) => {
    if (
      typeof vector.id !== "string" ||
      !vector.id.trim() ||
      vector.id.length > 128 ||
      ids.has(vector.id) ||
      typeof vector.hex !== "string" ||
      !/^(?:[a-fA-F0-9]{2})*$/.test(vector.hex) ||
      vector.hex.length > 8192 ||
      !integer(vector.resultBytes, 0, 255 - frame.statusBytes) ||
      !Array.isArray(vector.expectedErrors) ||
      vector.expectedErrors.length > 4 ||
      vector.expectedErrors.some(
        (error) =>
          !["WIRE_SIZE", "LENGTH_FIELD", "CRC16", "CRC16_MISSING"].includes(
            error,
          ),
      ) ||
      new Set(vector.expectedErrors).size !== vector.expectedErrors.length
    )
      throw Error(
        "Each wire vector requires a unique case ID, whole bytes and exact expected errors",
      );
    ids.add(vector.id);
    const observed = frameErrors(Buffer.from(vector.hex, "hex"), vector, frame);
    const ok =
      observed.errors.length === vector.expectedErrors.length &&
      observed.errors.every((error) => vector.expectedErrors.includes(error));
    return {
      id: vector.id,
      expectedErrors: vector.expectedErrors,
      ...observed,
      ok,
    };
  });
  const ok = cases.every((entry) => entry.ok);
  const path = join(workspace, report("wire"));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify({ ok, frame, cases }, null, 2));
  return {
    ok,
    reason: ok
      ? null
      : "Wire fixture differed from the declared framing oracle",
  };
}
