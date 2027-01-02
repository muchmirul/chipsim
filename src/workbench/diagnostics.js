// Interpret recorded observations only. A log excerpt is never a command.
export function classify(state, diagnostic = {}) {
  const text = diagnostic.message ?? "";
  if (["cancelled", "interrupted", "unknown"].includes(state)) return state;
  if (
    diagnostic.category === "timeout" ||
    /timed out|firmware timeout/i.test(text)
  )
    return "timeout";
  if (/missing tool|not found in PATH|spawn .* ENOENT/i.test(text))
    return "unavailable-tool";
  if (/syntax error|compilation failed|cannot elaborate/i.test(text))
    return "compilation";
  if (
    /proof failed|equivalence failed|not equivalent|counterexample/i.test(text)
  )
    return "failed-proof";
  if (
    /expected.*actual|assertion failed|signature failed|missing interrupt service/i.test(
      text,
    )
  )
    return "functional-mismatch";
  if (/missing (?:artifact|evidence|output)/i.test(text))
    return "missing-evidence";
  return "unknown";
}

export async function diagnose(store, job, candidate) {
  const first = job.diagnostics?.[0] ?? {};
  const excerpt = (first.message ?? "").slice(0, 512);
  const match =
    /\bcycle=(\d+).*?expected(?: ([\w/]+))?=([\w/]+) actual=([\w/]+)/i.exec(
      excerpt,
    );
  const location = /(?:^|\s)(?:\.\/)?([\w./-]+\.(?:sv|v|vhd|c)):(\d+)/i.exec(
    excerpt,
  );
  const category = classify(job.state, first);
  const nextActions = [];
  const suggest = (tool, args) =>
    nextActions.push({
      tool,
      arguments: { ...args, ...(candidate ? { candidate } : {}) },
    });
  if (job.id) suggest("job_logs", { job: job.id, offset: 0, limit: 2048 });
  if (category === "interrupted") suggest("job_retry", { job: job.id });
  if (category === "unavailable-tool")
    suggest("environment_check", { target: job.target });
  const result = {
    category,
    stage: first.stage ?? first.task ?? job.target,
    artifact: first.artifact ?? null,
    snapshot: job.snapshot,
    run: job.run,
    job: job.id,
    excerpt,
    nextActions,
    advice:
      {
        timeout: "Review the time limit and progress before a new run.",
        cancelled:
          "Execution was stopped. Request approval before starting again.",
        interrupted:
          "Retry only to replay the captured snapshot. Use a new request for edits.",
        "unavailable-tool":
          "Inspect target capabilities and missing dependencies.",
        "functional-mismatch":
          "Compare the observed values with the checker and captured inputs before editing.",
        "failed-proof":
          "Review proof scope, assumptions and the counterexample.",
        compilation: "Review the first compiler diagnostic and source order.",
        "missing-evidence":
          "Restore verified evidence or run the target again.",
      }[category] ??
      "Inspect the recorded logs and required checks before drawing conclusions.",
  };
  if (match)
    result.observation = {
      cycle: match[1],
      signal: match[2] ?? null,
      expected: match[3],
      actual: match[4],
    };
  if (location)
    result.source = { path: location[1], line: Number(location[2]) };
  if (job.run) {
    suggest("checks", { target: job.target, run: job.run });
    try {
      const { verifyEvidence } = await import("../design/evidence.js");
      const run = await verifyEvidence(store, job.run);
      if (run.job !== job.id || run.snapshot !== job.snapshot)
        throw Error("Run differs from job");
      const checks = await Promise.all(
        run.checks.map((id) => store.get(id, "check")),
      );
      for (const check of checks)
        if (check.name === "rtl-review" && check.verdict !== "pass")
          suggest("review_result", { run: run.id, task: check.subject.task });
      result.failingChecks = checks
        .filter((c) => c.verdict !== "pass")
        .map((c) => c.subject.task + ":" + c.name)
        .slice(0, 32);
      const artifacts = await Promise.all(
        run.artifacts.map((id) => store.get(id, "artifact")),
      );
      const wave = artifacts.find(
        (a) => a.kind === "waveform" && a.producer?.task === first.task,
      );
      if (wave) suggest("inspect_recorded", { waveform: wave.id, limit: 20 });
      if (result.source) {
        const snapshot = await store.get(job.snapshot, "input-snapshot");
        const input = snapshot.inputs.find(
          (i) => i.path === result.source.path,
        );
        if (input) result.source.sha256 = input.sha256;
      }
    } catch (error) {
      result.evidenceError = error.message.slice(0, 256);
    }
  }
  return result;
}
