// This file is also copied into generated projects as a standalone command task.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
export const format = "chipsim-riscv-trace-v1";
function mnemonic(word) {
  const op = word & 127,
    f = (word >>> 12) & 7;
  if (op === 19 || op === 51) {
    const name = ["add", "sll", "slt", "sltu", "xor", "srl", "or", "and"][f];
    if (f === 5 && (word >>> 30) & 1) return op === 19 ? "srai" : "sra";
    if (op === 51) return f === 0 && (word >>> 30) & 1 ? "sub" : name;
    return f === 3 ? "sltiu" : name + "i";
  }
  return (
    {
      3: ["lb", "lh", "lw", null, "lbu", "lhu"][f],
      35: ["sb", "sh", "sw"][f],
      99: ["beq", "bne", null, null, "blt", "bge", "bltu", "bgeu"][f],
      55: "lui",
      23: "auipc",
      103: "jalr",
      111: "jal",
      15: "fence",
      115: word === 0x30200073 ? "mret" : "system",
      11: "custom-0",
    }[op] ?? "unknown"
  );
}

export function decode(wave, base) {
  if (wave.format !== "chipsim-waveform" || wave.version !== 1)
    throw Error("Unsupported waveform");
  const instructions = [],
    transactions = [],
    interrupts = [],
    state = Object.create(null);
  function read(key) {
    const value = state["soc_tb." + key];
    if (!/^[01]{1,32}$/.test(value))
      throw Error(
        "Missing or unknown " + key + " at cycle " + state["soc_tb.cycle"],
      );
    return parseInt(value, 2);
  }
  for (const { time, changes } of wave.events) {
    Object.assign(state, changes);
    const stamp = () => ({ time, cycle: read("cycle") });
    if (changes["soc_tb.retired"] && read("retired")) {
      if (read("retired") !== instructions.length + 1)
        throw Error("Retirement gap");
      const rd = read("last_rd"),
        insn = read("last_insn");
      instructions.push({
        ...stamp(),
        pc: read("last_pc"),
        insn,
        mnemonic: mnemonic(insn),
        rd,
        value: rd ? read("last_value") : 0,
      });
    }
    if (changes["soc_tb.transfers"] && read("transfers")) {
      if (read("transfers") !== transactions.length + 1)
        throw Error("Transaction gap");
      transactions.push({
        ...stamp(),
        address: read("last_addr"),
        write: !!read("last_write"),
        mask: read("last_mask"),
        data: read("last_data"),
      });
    }
    if (changes["soc_tb.irq"] && state["soc_tb.resetn"] === "1")
      interrupts.push({ ...stamp(), asserted: !!read("irq") });
  }
  if (
    !instructions.length ||
    !transactions.some(
      (t) => t.write && t.address === base + 8 && t.mask === 15 && t.data === 1,
    ) ||
    !read("finish_at") ||
    read("cycle") < read("finish_at")
  )
    throw Error("Incomplete RTL trace");
  return {
    format,
    timescale: wave.timescale,
    instructions,
    transactions,
    interrupts,
  };
}

export function compare(trace, log, base) {
  if (trace.format !== format) throw Error("Unsupported processor trace");
  let compared = 0,
    bus = 0;
  const fail = (reason, expected, actual) => ({
    match: false,
    compared,
    firstMismatch: { reason, expected, actual: actual ?? null },
  });
  for (const line of log.trimEnd().split(/\r?\n/)) {
    const match =
      /^core\s+0:\s+3\s+(0x[\da-f]+)\s+\((0x[\da-f]+)\)(?:\s+x\s*(\d+)\s+(0x[\da-f]+))?(?:\s+mem\s+(0x[\da-f]+)(?:\s+(0x[\da-f]+))?)?\s*$/i.exec(
        line,
      );
    if (!match)
      return fail(
        "Spike commit syntax",
        "RV32I single hart",
        line.slice(0, 200),
      );
    const [, pc, word, reg, value, addr, data] = match;
    const ref = {
        pc: Number(pc),
        insn: Number(word),
        rd: Number(reg ?? 0),
        value: Number(value ?? 0),
      },
      rtl = trace.instructions[compared];
    if (!rtl || Object.keys(ref).some((k) => ref[k] !== rtl[k]))
      return fail("retirement", ref, rtl);
    const op = ref.insn & 127,
      store = op === 35;
    if (Boolean(addr) !== (store || op === 3) || store !== Boolean(data))
      return fail("Spike memory record", ref, line);
    if (addr) {
      const width = 1 << ((ref.insn >>> 12) & 3),
        address = Number(addr),
        lane = address % 4;
      if (width > 4 || address % width)
        return fail("unsupported misaligned or wide access", ref, address);
      const mask = store ? ((1 << width) - 1) << lane : 0;
      const expected = { address: address - lane, write: store, mask };
      const transaction = trace.transactions[bus++];
      const bytes = 2 ** (width * 8);
      if (store) expected.data = Number(data) % bytes;
      else if (ref.rd) expected.data = ref.value % bytes;
      if (
        !transaction ||
        transaction.address !== expected.address ||
        transaction.write !== store ||
        transaction.mask !== mask ||
        (expected.data !== undefined &&
          (transaction.data >>> (lane * 8)) % bytes !== expected.data)
      )
        return fail("data bus", expected, transaction);
      if (store && address === base + 8 && mask === 15 && expected.data === 1)
        return {
          match: true,
          compared: compared + 1,
          transactions: bus,
          through: "completion store",
        };
    }
    compared++;
  }
  return fail("incomplete reference", "completion store", null);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const json = async (file) => JSON.parse(await readFile(file, "utf8"));
  const save = async (file, data) =>
    writeFile(file, JSON.stringify(data) + "\n");
  const { base } = await json("platform.json");
  if (process.argv[2] === "decode")
    await save("retired.json", decode(await json("wave.json"), base));
  else if (process.argv[2] === "compare")
    await save(
      "comparison.json",
      compare(
        await json("retired.json"),
        await readFile("spike.log", "utf8"),
        base,
      ),
    );
  else throw Error("Expected decode or compare");
}
