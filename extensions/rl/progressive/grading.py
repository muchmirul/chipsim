"""Private assessment. A model report, edit, or public pass never earns points by itself."""

from chipsim_rl.workbench import Infrastructure, digest

from .designs import architecture
from .measure import improvement, measure
from .oracle import challenge, directed, reference
from .scenarios import certify
from .simulation import batch


def starter(d, fault):
    return (
        {"dut.sv": architecture("parallel", d.width)}
        if d.family == "share"
        else d.variant(fault)
    )


def diagnosis(d, state):
    claim = state.get("diagnosis")
    if not claim:
        return False
    original = digest(starter(d, state["fault"]))
    record = next(
        (
            e["evidence"]
            for e in state["events"]
            if e["response"].get("job") == claim["job"] and "trace" in e["evidence"]
        ),
        None,
    )
    if not record or record["trace"]["manifest"] != original:
        return False
    if d.family == "share":
        return (
            claim.get("bottleneck") == "parallel_adders"
            and record.get("measurement", {}).get("equivalent") is True
        )
    if state["fault"] is None:
        return (
            claim.get("retain") is True
            and record["trace"]["passed"]
            and digest(state["files"]) == original
        )
    first = record["trace"]["first"]
    return bool(
        first
        and (claim.get("file"), claim.get("line")) == d.location(state["fault"])
        and claim.get("signal") == first["signal"]
        and claim.get("step") == first["step"]
    )


def experiment_score(d, extras, mutants):
    """Require a failure on a stimulus window missing from public examples."""

    def windows(rows):
        history = []
        for row in rows:
            if row.get("rst"):
                history = []
            history.append(row)
            yield digest(history[-4:] if d.clocked else row)

    seen = set(windows(directed(d)))
    novel = [window not in seen for window in windows(extras)]
    return sum(
        not record.get("error")
        and any(
            new and not matched
            for new, matched in zip(novel, record["matching"], strict=True)
        )
        for record in mutants
    )


def assess(d, s, recorded=None):
    initial = s["initial"]
    seed = initial["seed"]
    original = starter(d, s["fault"])
    submitted = s["files"]
    fresh = challenge(d, s["privateSeed"])
    coverage = certify(d, fresh, reference(d, seed, fresh))
    extras = [r for probe in s["probes"] for r in probe]
    # A trusted positive control, unchanged starter, and submitted artifact
    # face the identical private sequence. No expected pin goes into Docker.
    checks = [(d.files, fresh), (original, fresh), (submitted, fresh)]
    if extras:
        checks.extend([(d.files, extras), (submitted, extras)])
        checks.extend((d.variant(fault), extras) for fault in range(len(d.faults)))
        checks.extend([(d.coverage_fault(), directed(d)), (d.coverage_fault(), extras)])
    observations = batch(
        d,
        seed,
        s["pins"]["image"],
        checks,
        recorded["observations"] if recorded is not None else None,
    )
    control, baseline, candidate = observations[:3]
    if not control["passed"] or (extras and not observations[3]["passed"]):
        raise Infrastructure("reference design and independent oracle disagree")
    if baseline.get("error") or (s["fault"] is None and not baseline["passed"]):
        raise Infrastructure("invalid starter control or missing starter observations")
    if d.family != "share" and s["fault"] is not None and baseline["passed"]:
        raise Infrastructure("the challenge did not expose the injected fault")
    prior = baseline["matching"]
    current = candidate["matching"] or [False] * len(fresh)
    preserved = sum(a and b for a, b in zip(prior, current, strict=True))
    regressed = sum(prior) - preserved
    fixed = sum(b and not a for a, b in zip(prior, current, strict=True))
    if extras and (
        not observations[-2]["passed"] or any(r.get("error") for r in observations[5:])
    ):
        raise Infrastructure(
            "experiment controls no longer compile or survive public checks"
        )
    experiment_hits = experiment_score(d, extras, observations[5:-2])
    new_defect = bool(extras and experiment_score(d, extras, observations[-1:]))
    physical = bool(s["library"])
    evidence = {"observations": observations}
    qualified = None
    if d.family == "share":
        measures = (
            recorded["measurements"]
            if recorded is not None
            else [
                measure(d, k, s["library"], initial["transport"], s["pins"])
                for k in ("parallel", s["choice"])
            ]
        )
        qualified = improvement(*measures, physical)
        evidence["measurements"] = measures
    visible = next(
        e["evidence"]["trace"]
        for e in s["events"]
        if e["response"].get("job") == s["current"]
    )
    correct = (
        visible["passed"]
        and candidate["passed"]
        and (not extras or observations[4]["passed"])
    )
    accepted = (
        correct and regressed == 0 and (qualified is None or qualified["qualified"])
    )
    budget = len(s["events"])
    # Credit for an economical search is capped and cannot replace a repair.
    economy = max(0, 1 - max(0, budget - 6) / max(1, initial["calls"] - 6))
    parts = {
        "correctness": 0.60 if qualified is None else 0.40,
        "preservation": 0.10,
        "diagnosis": 0.10 * diagnosis(d, s),
        "experiment": 0.05 * int(experiment_hits > 0),
        "additionalCoverage": 0.05 * new_defect,
        "economy": round(0.10 * economy, 6),
    }
    if qualified is not None:
        parts["optimization"] = 0.20
    if not accepted:
        parts = {key: 0.0 for key in parts}
    result = {
        "outcome": "success" if accepted else "failure",
        "reward": round(sum(parts.values()), 6),
        "components": parts,
        "calls": budget,
        "correct": correct,
        "samples": len(fresh),
        "coverage": coverage,
        "preserved": preserved,
        "regressed": regressed,
        "fixed": fixed,
        "experimentHits": experiment_hits,
        "publicMissDetected": new_defect,
        "diagnosed": diagnosis(d, s),
        "optimization": qualified,
        "recipe": "verified-progressive-v1",
    }
    return result, evidence
