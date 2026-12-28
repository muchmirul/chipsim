"""Development-only program, diagnosis, repair and regression in one episode."""

from chipsim_rl.workbench import Infrastructure, digest

from .coverage import coverage
from .designs import TIMER, alternative, verification_design
from .oracle import IDLE, RESET, rd, valid_rows, vectors, wr
from .sandbox import decode, valid_source
from .tasks import allowed, contract, program

PROFILE = "timer-integration-v1"
MODE = "integrate"
FAULT = "ack-priority"


def instructions():
    base = contract("timer", "program")
    base["goal"] += (
        " First edit only program in the starter object. Simulate the original RTL"
        " and inspect trace. Compare irq after each edge against the specification."
        " Keep those writes fixed. Edit the complete object with repaired rtl,"
        " diagnosis {cycle,signal,expected,actual} for the first mismatch (absolute"
        " cycle, reset is 0), and regression rows [rst,op,addr,wdata,expected_irq]"
        " starting in reset (1..64 rows). Check irq after each edge. Accept correct"
        " alternatives and expose the original bug. Simulate again before submitting."
    )
    return base


def starter():
    return {
        "rtl": TIMER.source(FAULT),
        "program": [],
        "diagnosis": None,
        "regression": [],
    }


def editable(artifact, inspected, previous):
    if not isinstance(artifact, dict) or set(artifact) != set(previous):
        return False
    if not allowed("timer", "program", artifact["program"]):
        return False
    if not inspected:
        return artifact == dict(starter(), program=artifact["program"])
    answer, test = artifact["diagnosis"], artifact["regression"]
    return (
        artifact["program"] == previous["program"]
        and valid_source("timer", artifact["rtl"])
        and isinstance(answer, dict)
        and set(answer) == {"cycle", "signal", "expected", "actual"}
        and isinstance(answer["signal"], str)
        and all(type(answer[k]) is int for k in ("cycle", "expected", "actual"))
        and isinstance(test, list)
        and 1 <= len(test) <= 64
        and all(
            isinstance(r, list) and len(r) == 5 and type(r[4]) is int and r[4] in (0, 1)
            for r in test
        )
        and valid_rows("timer", [r[:4] for r in test])
    )


def private_rows(seed, writes):
    rows = vectors("timer", seed, True)
    coverage("timer", rows)
    timing = []
    # Reset at or around the first expiry. Then move W1C over the next expiry.
    for offset in (-1, 0, 1):
        setup = [wr(a, v) for a, v in writes]
        timing += [RESET, *setup] + [IDLE] * (7 + offset) + [RESET, rd(20)]
        timing += [RESET, *setup] + [IDLE] * (7 + offset) + [wr(20, 1), rd(20), rd(12)]
    return rows, timing


def score(engine, artifact, seed, private):
    writes = artifact["program"]
    rows, configured = program("timer", writes, False)
    source = artifact["rtl"]
    if not private:
        [run] = engine.run("timer", [(source, rows)])
        if not configured:
            return False, {"error": "check the requested programming sequence"}, rows
        if artifact["diagnosis"] is None:
            if run["passed"] or "error" in run["raw"]:
                raise Infrastructure("unconfirmed starter failure")
            # The solver must locate the divergence from the actual samples.
            return False, None, rows
        return run["passed"], run["witness"], rows

    test = [r[:4] for r in artifact["regression"]]
    expected = [r[4] for r in artifact["regression"]]
    original = TIMER.source(FAULT)
    correct = TIMER.source()
    checks, timing = private_rows(seed, writes)
    # Each case starts in reset. Keep batches below the monitor's row bound.
    replay, baseline, reference, other, mutant, candidate, hidden, edges = engine.run(
        "timer",
        [
            (source, rows),
            (original, rows),
            (correct, test),
            (alternative("timer"), test),
            (original, test),
            (source, test),
            (source, checks),
            (source, timing),
        ],
    )
    if (
        not reference["passed"]
        or not other["passed"]
        or any("error" in r["raw"] for r in (baseline, mutant))
        or baseline["passed"]
    ):
        raise Infrastructure("invalid timer control")

    def accepts(result):
        return expected == [
            sample["irq"] for sample in decode("timer", test, result["raw"])
        ]

    witness = {
        "program": configured and replay["passed"],
        "diagnosis": digest(artifact["diagnosis"]) == digest(baseline["witness"]),
        "falseAlarms": sum(not accepts(r) for r in (reference, other)),
        "detected": not accepts(mutant),
        "repair": candidate["passed"] and hidden["passed"] and edges["passed"],
        "mismatch": hidden["witness"] or candidate["witness"] or edges["witness"],
    }
    passed = all(witness[k] for k in ("program", "diagnosis", "detected", "repair"))
    return passed and witness["falseAlarms"] == 0, witness, rows


def control(kind):
    """Operator-only controls. Both programming and regression are explicit."""
    initial = dict(starter(), program=[[4, 1], [8, 3], [16, 1], [0, 3]])
    source = {
        "correct": TIMER.source(),
        "broken": TIMER.source(FAULT),
        "public-only": verification_design("timer").source("partial-address"),
    }[kind]
    repaired = dict(
        initial,
        rtl=source,
        diagnosis={"cycle": 20, "signal": "irq", "expected": 1, "actual": 0},
        regression=[
            [*RESET, 0],
            [*wr(16, 1), 0],
            [*wr(0, 3), 0],
            [*wr(20, 1), 1],
            [*rd(20), 1],
        ],
    )
    return initial, repaired
