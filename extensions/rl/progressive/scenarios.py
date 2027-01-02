"""Required control combinations on the private schedule, before simulation."""

from itertools import product

from chipsim_rl.workbench import Infrastructure

# Number of reference states to exercise before each combination of these pins.
MATRIX = {
    "sequence": (3, ("rst", "en", "bit_in")),
    "fifo": (3, ("rst", "push", "pop")),
    "arbiter": (2, ("rst", "req", "ack")),
    "pipeline": (4, ("rst", "flush", "hold", "valid")),
    "memory": (1, ("rst", "wr", "rd", "mask")),
    "integration": (2, ("rst", "sel", "en", "wr", "addr")),
    "regression": (2, ("rst", "alarm", "mask", "clear")),
}


def combinations(d):
    states, names = MATRIX[d.family]
    return product(range(states), *(range(2 ** d.inputs[n]) for n in names))


def stress(d):
    """Set up reachable histories, exercise priority, then drain or read back."""
    if not d.clocked:
        return []
    names = MATRIX[d.family][1]
    base = {key: 0 for key in d.inputs}
    rows = []
    top = 2**d.width - 1
    for state, *levels in combinations(d):
        rows.append({**base, "rst": 1})
        operation = dict(zip(names, levels, strict=True))
        setup = []
        finish = []
        if d.family == "sequence":
            setup = [{"en": 1, "bit_in": b} for b in (1, 0)[:state]]
            finish = [{"en": 1, "bit_in": b} for b in (1, 0, 1)]
        elif d.family == "fifo":
            setup = [{"push": 1, "din": n + 1} for n in range(state)]
            operation["din"] = top
            finish = [{"pop": 1}] * 3
        elif d.family == "arbiter":
            if state:
                setup = [{"req": 1, "ack": 1}]
            finish = [{"req": 3, "ack": 1}, {"req": 3}]
        elif d.family == "pipeline":
            setup = [{"valid": state >> 1, "din": 1}, {"valid": state & 1, "din": 2}]
            operation["din"] = top
            finish = [{}, {}]
        elif d.family == "memory":
            setup = [{"wr": n, "mask": 3, "din": 17 * (n + 1)} for n in range(4)]
            operation["din"] = 0xA5
            finish = [{"rd": operation["wr"]}, {"rd": operation["rd"]}]
        elif d.family == "integration":
            if state:
                setup = [{"sel": 1, "en": 1, "wr": 1, "din": 3}]
            operation["din"] = top
            finish = [{}]
        elif d.family == "regression" and state:
            setup = [{"alarm": 1}]
        rows.extend({**base, **r} for r in [*setup, operation, *finish])
    return rows


def observe(d, rows, expected):
    """Count what the completed stimuli actually reach, independent of construction."""
    if not d.clocked:
        if d.family == "share":
            return {"kind": "architecture SAT required"}
        count = len({tuple(row[n] for n in d.inputs) for row in rows})
        return {
            "kind": "input vectors",
            "observed": count,
            "required": 2 ** sum(d.inputs.values()),
        }
    _, names = MATRIX[d.family]
    seen = set()
    saturated = False
    state = 0
    for i, (r, out) in enumerate(zip(rows, expected, strict=True)):
        if i:
            seen.add((state, *(r[n] for n in names)))
        if d.family == "sequence":
            if r["rst"]:
                state = 0
            elif r["en"]:
                state = 1 if r["bit_in"] else (2 if state == 1 else 0)
        elif d.family == "fifo":
            state = out["count"]
        elif d.family == "arbiter":
            state = out["turn"]
        elif d.family == "pipeline":
            if r["rst"] or r["flush"]:
                state = 0
            elif not r["hold"]:
                state = (2 * state + r["valid"]) & 3
        elif d.family == "integration":
            state = int(out["q"] != 0)
        elif d.family == "regression":
            if state == 2**d.width - 1 and not r["rst"] and out["pending"]:
                saturated = True
            state = out["total"]
    required = set(combinations(d))
    return {
        "kind": "reference state and controls",
        "observed": len(required & seen) + int(saturated),
        "required": len(required) + int(d.family == "regression"),
    }


def certify(d, rows, expected):
    summary = observe(d, rows, expected)
    if summary.get("observed") != summary.get("required"):
        raise Infrastructure("incomplete private coverage for " + d.family)
    return summary
