"""Host-only reference behavior. The simulator never receives expected outputs."""

import itertools
import random
from collections import deque

from chipsim_rl.episode import require

from .scenarios import stress


def valid_rows(d, rows, limit=64):
    require(
        isinstance(rows, list) and 1 <= len(rows) <= limit, "invalid experiment length"
    )
    for row in rows:
        require(
            isinstance(row, dict) and row.keys() == d.inputs.keys(),
            "provide every input exactly once",
        )
        for name, width in d.inputs.items():
            require(
                type(row[name]) is int and 0 <= row[name] < 2**width,
                "input does not fit " + name,
            )
    require(not d.clocked or rows[0]["rst"] == 1, "first row must assert reset")
    return rows


def directed(d):
    # Input dictionaries keep the same meaning after canonical JSON serialization.
    top = 2**d.width - 1
    zero = {n: 0 for n in d.inputs}
    patterns = {
        "expression": [
            {},
            {"a": 1, "b": top, "c": 1},
            {"a": top, "b": 1},
            {"b": 2, "c": top},
        ],
        "saturate": [{}, {"a": top}, {"a": top, "b": 1}, {"a": 1, "b": 1}],
        "sequence": [
            {"en": 1, "bit_in": v} if v != 2 else {"bit_in": 1}
            for v in [1, 0, 2, 1, 0, 1, 1, 0, 1]
        ],
        "fifo": [
            {"push": 1, "din": 3},
            {"push": 1, "din": 5},
            {"push": 1, "din": 1},
            {"push": 1, "din": 7, "pop": 1},
            {},
            {"pop": 1},
            {"pop": 1},
            {"pop": 1},
        ],
        "arbiter": [
            {"req": 3},
            {"req": 3, "ack": 1},
            {"req": 1, "ack": 1},
            {"req": 3, "ack": 1},
            {"req": 2, "ack": 1},
            {"req": 3},
        ],
        "pipeline": [
            {"valid": 1, "din": top},
            {"hold": 1},
            {"valid": 1, "din": 7},
            {},
            {"flush": 1, "hold": 1},
            {"valid": 1, "din": 1},
            {},
            {},
        ],
        "memory": [
            {"wr": 2, "rd": 2, "din": 195, "mask": 3},
            {"wr": 2, "rd": 1, "din": 42, "mask": 1},
            {"rd": 2},
            {"rd": 2, "wr": 2, "mask": 2, "din": 80},
            {"rd": 2, "rst": 1},
            {"rd": 2},
        ],
        "integration": [
            {"sel": 1, "wr": 1, "din": 5},
            {"sel": 1, "en": 1, "wr": 1, "din": 7},
            {"sel": 1, "en": 1, "din": 3},
            {"sel": 1, "en": 1, "wr": 1, "addr": 1, "din": 4},
            {},
        ],
        "regression": [
            {"alarm": 1},
            {"mask": 1, "alarm": 1},
            {"clear": 1, "alarm": 1},
            {"alarm": 1},
            {"alarm": 1, "rst": 1},
        ],
        "share": [{}, {"a": 1, "b": 3, "c": 5}, {"a": top, "b": 1, "c": 1, "sel": 1}],
    }
    rows = [{**zero, **p} for p in patterns[d.family]]
    if d.clocked:
        rows.insert(0, {**zero, "rst": 1})
    return rows


def challenge(d, private_seed):
    # Exhaust the small combinational domain. Larger designs get fresh seeded
    # traffic plus directed stress patterns. These rows are never agent actions.
    if d.family in ("expression", "saturate"):
        axes = [range(2**n) for n in d.inputs.values()]
        return [dict(zip(d.inputs, vs)) for vs in itertools.product(*axes)]
    rng = random.Random(private_seed)
    rows = directed(d) + stress(d)
    if d.family == "regression":
        rows.extend([{"rst": 1, "alarm": 1, "mask": 0, "clear": 0}])
        rows.extend(
            [
                {"rst": 0, "alarm": 1, "mask": 0, "clear": 0}
                for _ in range(2**d.width + 3)
            ]
        )
    for i in range(192):
        row = {key: rng.randrange(2**width) for key, width in d.inputs.items()}
        if d.clocked:
            row["rst"] = int(i in (0, 7, 71, 99, 156) or rng.randrange(32) == 0)
        if d.family == "sequence" and i % 4:
            row["en"] = 1
        if d.family == "fifo" and 24 <= i <= 32:
            row.update(rst=0, push=1, pop=int(i > 27))
        if d.family == "arbiter" and 54 <= i <= 60:
            row.update(req=3, ack=1)
        if d.family == "integration" and i % 4 == 0:
            row.update(sel=1, en=1, wr=1)
        if d.family == "memory" and i % 3 == 0:
            row.update(rd=row["wr"])
        rows.append(row)
    return rows


def reference(d, seed, rows):
    """Before and after pin names are disjoint. Rows belong to one sequence."""
    valid_rows(d, rows, 4096)
    ceiling = 2**d.width - 1
    queue = deque()
    history = []
    turn = 0
    pipeline = deque([None, None], maxlen=2)
    words = [0] * 4
    total = 0
    expected = []
    for r in rows:
        reset = r.get("rst", 0)
        if d.family == "expression":
            a, b = r["a"], r["b"]
            op = (a ^ b, a | b, a & b)[seed // 3 % 3]
            bias = 1 + (37 * seed + 3) % ceiling
            out = {"y": ((op + r["c"]) ^ bias) & ceiling}
        elif d.family == "saturate":
            value = r["a"] + r["b"]
            out = {"sum": min(value, ceiling), "overflow": int(value > ceiling)}
        elif d.family == "sequence":
            if reset:
                history.clear()
            elif r["en"]:
                history.append(r["bit_in"])
            out = {"hit": int(bool(r["en"]) and history[-3:] == [1, 0, 1])}
        elif d.family == "fifo":
            if reset:
                queue.clear()
            valid = int(bool(queue))
            ready = int(not reset and (len(queue) < 2 or r["pop"]))
            first = queue[0] if valid else 0
            if r["pop"] and valid:
                queue.popleft()
            if r["push"] and ready:
                queue.append(r["din"])
            out = {"valid": valid, "ready": ready, "dout": first, "count": len(queue)}
        elif d.family == "arbiter":
            choices = [i for i in (turn, 1 - turn) if (r["req"] >> i) & 1]
            grant = 0 if reset or not choices else 1 << choices[0]
            if reset:
                turn = 0
            elif grant and r["ack"]:
                turn = 1 - choices[0]
            out = {"grant": grant, "turn": turn}
        elif d.family == "pipeline":
            if reset or r["flush"]:
                pipeline = deque([None, None], maxlen=2)
            elif not r["hold"]:
                pipeline.append((r["din"] + 1) & ceiling if r["valid"] else None)
            out = {"out_valid": int(pipeline[0] is not None), "dout": pipeline[0] or 0}
        elif d.family == "memory":
            if reset:
                words = [0] * 4
            else:
                mask = (0, 15, 240, 255)[r["mask"]]
                addr = r["wr"]
                words[addr] = (words[addr] & ~mask) | (r["din"] & mask)
            out = {"dout": words[r["rd"]]}
        elif d.family == "integration":
            if reset:
                total = 0
            elif r["sel"] and r["en"] and r["wr"]:
                total = 0 if r["addr"] else r["din"]
            out = {"q": total}
        elif d.family == "regression":
            pending = int(r["alarm"] and not (r["mask"] or r["clear"]))
            total = 0 if reset or r["clear"] else min(ceiling, total + pending)
            out = {"pending": pending, "total": total}
        else:
            assert d.family == "share"
            out = {"y": (r["a"] + (r["c"] if r["sel"] else r["b"])) & ceiling}
        expected.append(out)
    return expected
