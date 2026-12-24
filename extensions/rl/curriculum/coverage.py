"""Required private P0 v2 cases. Measure the actual schedule before grading."""

from itertools import product

from chipsim_rl.workbench import Infrastructure

from .oracle import EXPIRY, EXPIRY_SETUP, model, rd, valid_rows, walking

BITS = (0, 1)


def coverage(family, rows):
    """Check independent targets against observed pre-states and transactions."""
    if not valid_rows(family, rows):
        raise Infrastructure(f"{family} invalid private stimulus")
    samples = list(model(family, rows))
    edges = list(zip(samples, rows[1:]))
    counts = {}

    def check(name, required, observed):
        required = set(required)
        missing = required.difference(observed)
        if missing:
            raise Infrastructure(f"{family} missing {len(missing)} cases for {name}")
        counts[name] = len(required)

    if family == "counter":
        check(
            "controls",
            product(range(16), BITS, BITS, BITS),
            ((s["count"], *r[1:4]) for s, r in edges if not r[0]),
        )
        check("reset", range(16), (s["count"] for s, r in edges if r[0]))
        check("load", range(16), (v for rst, _, load, _, v in rows if not rst and load))
    elif family == "fsm":
        check(
            "transitions",
            product(range(4), BITS, BITS, BITS, BITS),
            ((s["state"], *r) for s, r in edges),
        )
    elif family in ("buffer", "fifo"):
        levels = range(2 if family == "buffer" else 5)
        check(
            "handshakes",
            product(levels, BITS, BITS),
            ((s["level"], r[1], r[3]) for s, r in edges if not r[0]),
        )
        check("reset", levels, (s["level"] for s, r in edges if r[0]))
        check(
            "dequeued",
            walking(8),
            (s["head"] for s, r in zip(samples, rows) if s["present"] and r[3]),
        )
    else:
        check(
            "addressBits",
            product((1, 2), (1 << i for i in range(32))),
            ((op, addr) for rst, op, addr, _ in rows if not rst),
        )
        check(
            "deniedReadback",
            (0x80000000, 0x80000004, 0xFFFFFFFF),
            (
                r[2]
                for i, r in enumerate(rows)
                if not r[0]
                and r[1] == 2
                and samples[i]["error"]
                and rows[i + 1 : i + 3] == [rd(0), rd(4)]
            ),
        )
        reads = {
            (r[2], s["rdata"])
            for r, s in zip(rows, samples)
            if not r[0] and r[1] == 1 and not s["error"]
        }
        if family == "bank":
            check("data", product((4, 8), walking(8)), reads)
        else:
            check("prescale", ((4, 1 << i) for i in range(32)), reads)
            check("period", ((8, 0xFFFFFFFF ^ (1 << i)) for i in range(32)), reads)
            check(
                "expiry",
                map(tuple, EXPIRY),
                (
                    tuple(rows[i])
                    for i in range(3, len(rows) - 1)
                    if rows[i - 3 : i] == EXPIRY_SETUP and rows[i + 1] == rd(20)
                ),
            )
    return counts
