"""Public artifact contracts and private scoring for P0 development episodes."""

from chipsim_rl.workbench import Infrastructure, digest

from .coverage import coverage
from .designs import DESIGNS, verification_design
from .oracle import IDLE, RESET, legacy_vectors, model, rd, valid_rows, vectors, wr
from .qualify import reduce_fault, signature
from .sandbox import valid_source

MODES = ("implement", "repair", "verify", "diagnose")
ACTIONS = {
    "read": [],
    "simulate": [],
    "trace": [],
    "logs": [],
    "edit": ["artifact"],
    "submit": ["job", "report"],
    "finish": [],
}


def catalog():
    return {
        name: [*MODES, *(["program"] if name in ("bank", "timer") else [])]
        for name in DESIGNS
    }


def contract(family, mode):
    design = DESIGNS[family]
    instructions = {
        "implement": "Complete the RTL from the interface. Edit the full module, preserving its exact header.",
        "repair": "Reproduce the defect, inspect the trace and edit the full RTL, preserving its exact header.",
        "verify": "Supply up to 128 input rows starting in reset that distinguishes every hidden faulty design. A public pass only checks the reference.",
        "diagnose": "Reproduce and inspect the failure. Submit an object with cycle, signal, expected, actual, cause and trigger. Use the first mismatch, a cause code and a deletion-minimal list of at most 64 input rows starting in reset reproducing that signal and values.",
        "program": (
            "Supply four [address,value] writes, one each to PRESCALE, PERIOD, IRQ_ENABLE and finally CTRL. Configure periodic counting, one tick every two enabled edges and expiry every four ticks. Enable IRQ. The host acknowledges on edges 9 and 16."
            if family == "timer"
            else "Supply one [address,value] write to each of CTRL, DATA, FLAGS. Enable pins, output 165 and clear the pending flag."
        ),
    }
    return {
        "goal": design.goal + " " + instructions[mode],
        "timing": "Rising edge, synchronous active-high reset has priority. Cycles start at zero.",
        "inputs": list(design.inputs),
        "widths": design.inputs,
        "before": list(design.before),
        "after": list(design.after),
        "causes": sorted(design.faults) if mode == "diagnose" else [],
        "actions": ACTIONS,
    }


def starter(family, mode, fault):
    d = DESIGNS[family]
    if mode == "implement":
        return d.header + "\nendmodule\n"
    if mode == "repair":
        return d.source(fault)
    if mode == "diagnose":
        return {}
    return []


def allowed(family, mode, artifact):
    if mode in ("implement", "repair"):
        return valid_source(family, artifact)
    if mode == "verify":
        return valid_rows(family, artifact) and len(artifact) <= 128
    if mode == "diagnose":
        return (
            isinstance(artifact, dict)
            and set(artifact)
            == {"cycle", "signal", "expected", "actual", "cause", "trigger"}
            and isinstance(artifact["cause"], str)
            and artifact["cause"] in DESIGNS[family].faults
            and valid_rows(family, artifact["trigger"])
            and len(artifact["trigger"]) <= 64
        )
    offsets = [0, 4, 8, 16] if family == "timer" else [0, 4, 12]
    return (
        isinstance(artifact, list)
        and len(artifact) == len(offsets)
        and all(
            isinstance(pair, list)
            and len(pair) == 2
            and type(pair[0]) is int
            and pair[0] in offsets
            and type(pair[1]) is int
            and 0 <= pair[1] < 2**32
            for pair in artifact
        )
        and sorted(p[0] for p in artifact) == offsets
        and (family != "timer" or artifact[-1][0] == 0)
    )


def program(family, artifact, private):
    rows = [RESET] + [wr(a, v) for a, v in artifact]
    if family == "bank":
        rows += [rd(8), rd(12)]
        if private:
            rows += [rd(0), rd(4), wr(0, 0), rd(8), wr(0, 1), rd(8)]
        result = list(model(family, rows))[3]
        return rows, result == {"error": 0, "rdata": 0, "pins": 165, "pending": 0}
    rows += [IDLE] * 8 + [wr(20, 1)] + [IDLE] * 6 + [wr(20, 1)]
    if private:
        rows += [rd(20), rd(0), wr(20, 1)] + [IDLE] * 6 + [rd(20)]
    schedule = list(model(family, rows))[4:]
    correct = all(
        edge["count"] == (i // 2) % 4
        and edge["irq"] == int(i == 8 or 16 <= i < 19 or i >= 24)
        for i, edge in enumerate(schedule)
    )
    return rows, correct


def score(engine, family, mode, artifact, fault, seed, private, *, legacy=False):
    d = DESIGNS[family]
    if mode in ("implement", "repair"):
        generate = legacy_vectors if legacy else vectors
        rows = generate(family, seed, private)
        if private and not legacy:
            coverage(family, rows)
        [result] = engine.run(family, [(artifact, rows)])
        return result["passed"], result["witness"], rows
    if mode == "program":
        rows, ok = program(family, artifact, private)
        [good] = engine.run(family, [(d.source(), rows)])
        if not good["passed"]:
            raise Infrastructure("fixed peripheral failed")
        return (
            ok,
            None if ok else {"error": "program did not achieve requested outputs"},
            rows,
        )
    if mode == "verify":
        if not legacy:
            d = verification_design(family)
        cases = [(d.source(), artifact)]
        if private:
            cases.extend((d.source(f), artifact) for f in d.faults)
        good, *bad = engine.run(family, cases)
        if not good["passed"] or any("error" in b["raw"] for b in bad):
            raise Infrastructure("invalid reference or mutant")
        detected = [name for name, b in zip(d.faults, bad) if not b["passed"]]
        return (
            len(detected) == len(bad),
            {"detected": detected, "required": len(bad), "falseAlarms": 0}
            if private
            else None,
            artifact,
        )
    # Diagnose against the original public schedule. A private run additionally
    # checks the mechanism and reproducer against both reference and mutant.
    rows = vectors(family, seed)
    good, bad = engine.run(family, [(d.source(), rows), (d.source(fault), rows)])
    witness = bad["witness"]
    if not good["passed"] or not signature(witness):
        raise Infrastructure("unconfirmed diagnosis fault")
    if not artifact:
        return False, witness, rows
    if not private:
        return True, None, rows
    trigger = artifact["trigger"]
    deletions = [trigger[:i] + trigger[i + 1 :] for i in range(len(trigger))]
    candidates = [t for t in deletions if valid_rows(family, t)]
    good, bad, *smaller = engine.run(
        family,
        [(d.source(), trigger), (d.source(fault), trigger)]
        + [(d.source(fault), t) for t in candidates],
    )
    correct = (
        digest({k: artifact[k] for k in witness}) == digest(witness)
        and artifact["cause"] == fault
        and good["passed"]
        and signature(bad["witness"]) == signature(witness)
        and all(signature(entry["witness"]) != signature(witness) for entry in smaller)
    )
    return correct, witness, rows


def solution(initial, fault, image):
    family, mode, seed = (initial[k] for k in ("family", "mode", "seed"))
    if mode in ("implement", "repair"):
        return DESIGNS[family].source()
    if mode == "program":
        return (
            [[4, 1], [8, 3], [16, 1], [0, 3]]
            if family == "timer"
            else [[0, 1], [4, 165], [12, 1]]
        )
    if mode == "verify":
        rows = vectors(family, seed)
        if family == "counter":
            return rows + [[0, 0, 1, 0, 5]]
        if family == "fsm":
            return rows + [RESET, [0, 1, 0, 0], [0, 0, 1, 0]]
        if family in ("buffer", "fifo"):
            return rows + [RESET, [0, 1, 255, 0], [0, 0, 0, 1]]
        return rows + [rd(1 << 31)]
    from .sandbox import Engine

    _, witness, rows = score(Engine(image), family, mode, {}, fault, seed, False)
    trigger = reduce_fault(image, family, fault, rows, witness)["inputs"]
    return dict(witness, cause=fault, trigger=trigger)
