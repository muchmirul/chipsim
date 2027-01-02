import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { identity } from "../design/store.js";
import { requireThat } from "./spec.js";

export const unitFiles = (s) => s.sources.filter((p) => /\.s?v$/.test(p));
export function iverilogArgs(spec) {
  return [
    "-g2012",
    "-grelative-include",
    "-Wall",
    "-s",
    "chipsim_review",
    ...spec.includeDirs.flatMap((d) => ["-I", d]),
    ...spec.flags,
    "-o",
    "review-work/sim",
    ...unitFiles(spec),
    "review-work/bench.sv",
  ];
}
const wire = (type, name, w) =>
  type + " [" + (w - 1) + ":0] rv_pin_" + name + ";";
export function testbench(spec, tests) {
  const { clock, inputs, outputs, watch } = spec;
  const lines = [
    "\u0060timescale 1ns/1ps",
    "module chipsim_review;",
    "integer rv_fd;",
  ];
  for (const [name, w] of Object.entries(inputs))
    lines.push(wire("reg", name, w));
  for (const [name, w] of Object.entries(outputs))
    lines.push(wire("wire", name, w));
  if (clock) lines.push("reg rv_pin_" + clock + " = 0;");
  const ports = [
    ...Object.keys(inputs),
    ...Object.keys(outputs),
    ...(clock ? [clock] : []),
  ];
  const read = [
    ...Object.keys(outputs).map((n) => "rv_pin_" + n),
    ...watch.map((n) => "rv_dut." + n),
  ];
  lines.push(
    spec.data.top +
      " rv_dut(" +
      ports.map((n) => "." + n + "(rv_pin_" + n + ")").join(",") +
      ");",
    "initial begin",
    // Check the elaborated DUT pins themselves, before any implicit
    // testbench padding or truncation. Compiler warning formats vary.
    ...ports.map((name) => {
      const bits =
        name === clock
          ? 1
          : Object.hasOwn(inputs, name)
            ? inputs[name]
            : outputs[name];
      return (
        "if ($bits(rv_dut." +
        name +
        ") !== " +
        bits +
        ') $fatal(1,"Port width mismatch: ' +
        name +
        '");'
      );
    }),
    'rv_fd = $fopen("review-work/samples.txt","w");',
    'if (!rv_fd) $fatal(1,"Cannot create samples");',
    '$dumpfile("out/review.vcd");',
    "$dumpvars(0," +
      [...new Set([...ports.map((n) => "rv_pin_" + n), ...read])].join(",") +
      ");",
  );
  let k = 0;
  for (const c of tests)
    for (const row of c.steps) {
      for (const [name, value] of Object.entries(row.inputs))
        lines.push(
          "rv_pin_" + name + " = " + inputs[name] + "'h" + value.slice(2) + ";",
        );
      // A combinational input to a register can change again immediately
      // after that register updates. Preserve both sides of the edge.
      if (clock) {
        lines.push("#2;");
        if (watch.length)
          lines.push(
            '$fwrite(rv_fd,"' +
              watch.map(() => "%b ").join("") +
              '",' +
              watch.map((n) => "rv_dut." + n).join(",") +
              ");",
          );
        lines.push("rv_pin_" + clock + " = 1;");
      }
      lines.push(
        "#2;",
        '$fdisplay(rv_fd,"' +
          k++ +
          " " +
          read.map(() => "%b").join(" ") +
          '",' +
          read.join(",") +
          ");",
      );
      if (clock) lines.push("rv_pin_" + clock + " = 0; #2;");
    }
  lines.push(
    '$fdisplay(rv_fd,"END");',
    "$fclose(rv_fd);",
    "$finish;",
    "end",
    "endmodule",
  );
  return lines.join("\n") + "\n";
}

function compact(bits) {
  requireThat(/^[01xz]{1,1024}$/i.test(bits), "invalid observed value");
  return /[xz]/i.test(bits)
    ? "0b" + bits.toLowerCase()
    : "0x" + BigInt("0b" + bits).toString(16);
}
export function checkSamples(spec, tests, text) {
  const lines = text.trimEnd().split(/\r?\n/);
  requireThat(
    lines.pop() === "END",
    "simulator ended without completing every sample",
  );
  const trace = [],
    cases = [];
  const names = Object.keys(spec.outputs);
  const leading = spec.clock ? spec.watch.length : 0;
  const counts = Object.fromEntries(names.map((n) => [n, 0]));
  const eventHits = Object.fromEntries(
    Object.keys(spec.events).map((n) => [n, 0]),
  );
  let first = null,
    cursor = 0;
  for (const test of tests) {
    const recent = new Map();
    let failure = null,
      mismatches = 0;
    for (const [step, row] of test.steps.entries()) {
      for (const name of row.events ?? []) {
        eventHits[name]++;
        if (!failure) recent.set(name, step);
      }
      const cells = lines[cursor]?.trim().split(/\s+/);
      requireThat(
        cells?.[leading] === String(cursor) &&
          cells.length === leading + 1 + names.length + spec.watch.length,
        "missing or malformed sample " + cursor,
      );
      const actual = {},
        watch = {};
      const preWatch = {};
      for (let j = 0; j < leading; j++)
        preWatch[spec.watch[j]] = compact(cells[j]);
      for (const [j, bits] of cells.slice(leading + 1).entries()) {
        if (j >= names.length) {
          if (leading)
            requireThat(
              cells[j - names.length].length === bits.length,
              "inconsistent watch width",
            );
          watch[spec.watch[j - names.length]] = compact(bits);
          continue;
        }
        const signal = names[j];
        requireThat(
          bits.length === spec.outputs[signal],
          "output width mismatch for " + signal,
        );
        actual[signal] = compact(bits);
        if (actual[signal] !== row.expected[signal]) {
          counts[signal]++;
          mismatches++;
          failure ??= {
            sample: cursor,
            step,
            signal,
            expected: row.expected[signal],
            actual: actual[signal],
          };
        }
      }
      trace.push({
        case: test.key,
        step,
        inputs: row.inputs,
        expected: row.expected,
        actual,
        ...(row.events ? { events: row.events } : {}),
        ...(leading ? { preWatch } : {}),
        watch,
      });
      cursor++;
    }
    if (failure && !first) {
      first = {
        ...failure,
        case: test.key,
        events: Object.fromEntries(recent),
        frames: trace.slice(
          Math.max(failure.sample - 2, cursor - test.steps.length),
          Math.min(cursor, failure.sample + 2),
        ),
      };
    }
    cases.push({
      key: test.key,
      sha256: test.sha256,
      samples: test.steps.length,
      verdict: failure ? "fail" : "pass",
      mismatches,
      failure,
    });
  }
  requireThat(cursor === lines.length, "unexpected extra samples");
  const passed = cases.filter((c) => c.verdict === "pass").length;
  return {
    trace,
    report: {
      verdict: first ? "fail" : "pass",
      passed,
      total: cases.length,
      samples: cursor,
      counts,
      eventHits,
      cases,
      first,
    },
  };
}

export async function samples(workspace, spec, tests) {
  const path = join(workspace, "review-work/samples.txt");
  const info = await stat(path);
  requireThat(
    info.isFile() && info.size <= 16 * 1048576,
    "oversized simulation output",
  );
  return checkSamples(spec, tests, await readFile(path, "utf8"));
}

// A starter may fail for one reason while an edit introduces a second.
// Keep location in the identity. A line move is an uncertain match, never
// proof that exactly the same failure was present in the starter.
export function diagnostics(log, stage, limit = 32) {
  const result = [],
    seen = new Set();
  for (const line of log.split(/\r?\n/)) {
    if (result.length >= limit) break;
    const part = line.trim();
    if (
      !part ||
      !/error|warning|failed|fatal|unknown module|not found|cannot|syntax|timed out|timeout|unsupported|mismatch|not supported|sorry:/i.test(
        part,
      )
    )
      continue;
    const m =
      /^(?:(%?(?:ERROR|WARNING|FATAL)(?:-[A-Z0-9_]+)?):\s*)?(?:\.\/)?([A-Za-z0-9_.+/-]+\.(?:svh?|vh?)):(\d+)(?:[.:](\d+))?:?\s*(.*)/i.exec(
        part,
      );
    const text = (m ? (m[1] ? m[1] + ": " : "") + m[5] : part)
      .replace(/\s+/g, " ")
      .trim();
    const category = /unsupported|not supported|sorry:/i.test(text)
      ? "unsupported"
      : /missing tool|executable|enoent|timeout|timed out|unavailable/i.test(
            text,
          )
        ? "environment"
        : /cannot open|include file.*not found|unknown module|cannot find module|unable to find/i.test(
              text,
            )
          ? "dependency"
          : /warning/i.test(text)
            ? "warning"
            : stage;
    const path = m?.[2] ?? null,
      lineNumber = m ? Number(m[3]) : null,
      column = m?.[4] ? Number(m[4]) : null;
    const id = identity({
      stage,
      category,
      path,
      line: lineNumber,
      column,
      text,
    });
    if (seen.has(id)) continue;
    result.push({
      id,
      stage,
      category,
      path: path?.slice(0, 512) ?? null,
      line: lineNumber,
      column,
      message: text.slice(0, 600),
    });
    seen.add(id);
  }
  return result;
}
export function compareDiagnostics(previous, current) {
  const a = new Set(previous.map((e) => e.id)),
    b = new Set(current.map((e) => e.id));
  return {
    added: current.filter((e) => !a.has(e.id)),
    persistent: current.filter((e) => a.has(e.id)),
    absent: previous.filter((e) => !b.has(e.id)),
  };
}
export function compareLogs({ stage, original, candidateLog }) {
  const left = diagnostics(original, stage, 65),
    right = diagnostics(candidateLog, stage, 65);
  return {
    ...compareDiagnostics(left.slice(0, 64), right.slice(0, 64)),
    truncated: left.length > 64 || right.length > 64,
    scope:
      "Caller-supplied logs. Match by stage, normalized text and source location. Blank or missing errors do not establish success. Review shifted lines and dependency errors manually.",
  };
}
