import { inspectModel, page } from "./inspect.js";
import { verifyEvidence } from "../design/evidence.js";
import { problem } from "./files.js";

async function binding(store, id, kinds) {
  const record = await verifyEvidence(store, id);
  if (record.format !== "chipsim-input-binding" || !kinds.includes(record.kind))
    throw problem(
      "INPUT_KIND_MISMATCH",
      "Binding has the wrong evidence kind",
      { id, kinds },
    );
  return record;
}

export async function inspectRecorded(store, args, readArtifact) {
  const {
    netlist,
    waveform,
    log,
    reports = [],
    scope,
    signals,
    start,
    end,
    offset = 0,
    limit = 50,
  } = args;
  if (!netlist && !waveform && !log && !reports.length)
    throw problem(
      "MISSING_RECORDING",
      "Select at least one approved input binding",
    );
  const result = {
    ...(netlist
      ? { netlist: await binding(store, netlist, ["mapped-netlist"]) }
      : {}),
    ...(log ? { log: await binding(store, log, ["log"]) } : {}),
    reports: await Promise.all(
      reports.map((id) => binding(store, id, ["report", "sta"])),
    ),
  };
  if (!waveform) {
    if (scope || signals || start !== undefined || end !== undefined)
      throw problem(
        "MISSING_TRACE",
        "No waveform binding was supplied for this window",
      );
    return {
      ...result,
      status: log ? "log-only" : "missing-trace",
      trace: {
        available: false,
        reason: args.missingTraceReason ?? "No archived waveform was provided",
      },
      ...(log
        ? {
            logChunk: await readArtifact(store, {
              artifact: log,
              offset,
              limit: args.limit ?? 16384,
            }),
          }
        : {}),
    };
  }
  const trace = await verifyEvidence(store, waveform);
  if (
    !(trace.format === "chipsim-artifact" && trace.kind === "waveform") &&
    !(
      trace.format === "chipsim-input-binding" &&
      ["vcd", "fst"].includes(trace.kind)
    )
  )
    throw problem(
      "INPUT_KIND_MISMATCH",
      "Select a managed waveform or VCD/FST binding",
    );
  if (trace.kind === "fst")
    return {
      ...result,
      status: "unsupported-trace",
      trace: {
        available: false,
        artifact: waveform,
        reason:
          "FST inspection requires a qualified reader; original bytes are available through artifact_read",
      },
    };
  if (start !== undefined && end !== undefined && BigInt(start) > BigInt(end))
    throw problem("EVENT_RANGE", "Window starts after its end");
  const { wave } = await inspectModel(store, waveform);
  if (!wave)
    throw problem("UNSUPPORTED_ARTIFACT", "Expected a recorded waveform");
  const matching = wave.signals.filter(
    (signal) => !scope || signal.id.startsWith(scope + "."),
  );
  if (!matching.length)
    throw problem(
      "UNKNOWN_SCOPE",
      "Scope was absent from the captured waveform",
      { scope },
    );
  const selected = signals
    ? signals.map((id) => {
        const signal = matching.find((item) => item.id === id);
        if (!signal)
          throw problem(
            "UNKNOWN_OBJECT",
            "Signal was absent from the selected scope",
            { id, scope },
          );
        return signal;
      })
    : matching;
  const rows = [];
  const values = Object.fromEntries(selected.map(({ id }) => [id, null]));
  let initial;
  for (const event of wave.events) {
    const time = BigInt(event.time);
    if (end !== undefined && time > BigInt(end)) break;
    const inRange = start === undefined || time >= BigInt(start);
    if (inRange && initial === undefined) initial = { ...values };
    const changes = Object.fromEntries(
      selected.flatMap(({ id }) =>
        Object.hasOwn(event.changes, id) ? [[id, event.changes[id]]] : [],
      ),
    );
    Object.assign(values, changes);
    if (inRange) rows.push({ time: event.time, changes });
  }
  return {
    ...result,
    status: "waveform",
    trace: {
      available: true,
      artifact: waveform,
      timescale: wave.timescale,
      semantics: wave.semantics,
      signals: selected,
      initial: initial ?? null,
      lastTimestamp: wave.events.at(-1)?.time ?? null,
      captureComplete: null,
      captureReason:
        "VCD does not attest that capture completed or expose simulator sample regions",
      ...page(rows, offset, limit),
    },
  };
}
