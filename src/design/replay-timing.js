import { scaleFs } from "../hdl/time.js";

const tick = (value) =>
  typeof value === "string" && /^(0|[1-9]\d{0,39})$/.test(value);
const absolute = (value) => (value < 0n ? -value : value);

export function validateEdgeWindows(windows, cases) {
  if (!Array.isArray(windows) || windows.length > 64)
    throw Error("Replay supports up to 64 recorded edge windows");
  for (const window of windows) {
    if (
      !cases.includes(window.case) ||
      typeof window.signal !== "string" ||
      !window.signal ||
      !["rising", "falling"].includes(window.edge) ||
      ![window.start, window.end, window.tolerance].every(tick) ||
      BigInt(window.start) >= BigInt(window.end) ||
      !Array.isArray(window.expected) ||
      window.expected.length > 1024 ||
      window.expected.some(
        (time, index) =>
          !tick(time) ||
          BigInt(time) < BigInt(window.start) ||
          BigInt(time) > BigInt(window.end) ||
          (index > 0 && BigInt(time) <= BigInt(window.expected[index - 1])),
      ) ||
      (window.usefulBits !== undefined &&
        (!Number.isSafeInteger(window.usefulBits) || window.usefulBits < 0))
    )
      throw Error(
        "Edge window requires a case, exact time bounds, edge, ordered expected timestamps and tolerance",
      );
  }
}

export function assessEdges(wave, window) {
  const { signal, start, end, edge, expected, tolerance, usefulBits } = window;
  const observation = "direct";
  if (
    wave.signals.find(({ id }) => id === signal)?.width !== 1 ||
    BigInt(wave.events.at(-1)?.time ?? 0) < BigInt(end)
  )
    return {
      ...window,
      observation,
      verdict: "inconclusive",
      reason: "Signal or complete timestamp window unavailable",
    };
  const observed = [];
  let last = null,
    entered = false,
    unobserved = false;
  const from = edge === "rising" ? "0" : "1";
  const to = edge === "rising" ? "1" : "0";
  for (const event of wave.events) {
    const time = BigInt(event.time);
    if (time > BigInt(end)) break;
    const value = event.changes[signal] ?? last;
    if (time >= BigInt(start)) {
      if (!entered && time > BigInt(start) && last !== "0" && last !== "1")
        unobserved = true;
      entered = true;
      if (
        (value !== "0" && value !== "1") ||
        (value !== last &&
          last !== "0" &&
          last !== "1" &&
          !(time === 0n && last === null))
      )
        unobserved = true;
      if (value === to && last === from) observed.push(event.time);
    }
    last = value;
  }
  if (!entered && last !== "0" && last !== "1") unobserved = true;
  if (observed.length > 1024)
    return {
      ...window,
      observation,
      verdict: "inconclusive",
      reason: "Observed edge count exceeds 1024",
    };
  const deviations = expected.map((time, index) =>
    observed[index] === undefined
      ? null
      : (BigInt(observed[index]) - BigInt(time)).toString(),
  );
  const peak = deviations.reduce(
    (max, delta) =>
      delta !== null && absolute(BigInt(delta)) > max
        ? absolute(BigInt(delta))
        : max,
    0n,
  );
  const duration = BigInt(end) - BigInt(start);
  const verdict = unobserved
    ? "inconclusive"
    : observed.length === expected.length && peak <= BigInt(tolerance)
      ? "pass"
      : "fail";
  return {
    ...window,
    observation,
    observed,
    deviations,
    verdict,
    durationTicks: duration.toString(),
    peakAbsoluteJitterTicks:
      observed.length === expected.length && !unobserved
        ? peak.toString()
        : null,
    ...(verdict === "pass" && usefulBits !== undefined
      ? {
          rate: {
            bits: usefulBits,
            elapsedFemtoseconds: (
              duration * scaleFs(wave.timescale)
            ).toString(),
          },
        }
      : {}),
  };
}
