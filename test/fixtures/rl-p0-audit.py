"""Read-only P0 audit. Run from the repo root with python3 -B test/fixtures/rl-p0-audit.py."""

import sys
from itertools import product
from pathlib import Path
from tempfile import TemporaryDirectory

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "extensions/rl"))
from curriculum.designs import DESIGNS
from curriculum.episode import grade, reset, step
from curriculum.oracle import RESET, model, rd, vectors, wr
from curriculum.sandbox import Engine, pins


def directed(family):
    if family == "counter":
        return [[1, 0, 0, 0, 0]] + [[0, 0, 1, 0, n] for n in range(16)]
    if family == "fsm":
        request = [0, 1, 0, 0]
        prefixes = [
            [RESET],
            [RESET, request],
            [RESET, request, [0, 1, 1, 0]],
            [RESET, [0, 0, 0, 1]],
        ]
        return [
            row
            for prefix in prefixes
            for bits in product(range(2), repeat=3)
            for row in [*prefix, [0, *bits]]
        ]
    if family in ("buffer", "fifo"):
        depth = 1 if family == "buffer" else 4
        rows = []
        for level, valid, ready in product(range(depth + 1), range(2), range(2)):
            rows.append(RESET)
            rows.extend([0, 1, 128 + i, 0] for i in range(level))
            rows.append([0, valid, 255, ready])
            if level == depth and valid and not ready:
                rows.append([0, 1, 255, 1])  # Keep the stalled offer until accepted.
            rows.extend([[0, 0, 0, 1]] * depth)
        return rows
    return [RESET, wr(0, 1), rd(1 << 31), wr(1 << 31, 0), rd(0)]


def bins(family, rows):
    if family == "counter":
        return {d for rst, _, load, _, d in rows if not rst and load}
    if family in ("bank", "timer"):
        return {op for rst, op, addr, _ in rows if not rst and op and addr >= 2**31}
    # Each output is the pre-state for the following input row.
    pairs = zip(model(family, rows), rows[1:])
    if family == "fsm":
        return {(o["state"], *r[1:]) for o, r in pairs if not r[0]}
    return {(o["level"], r[1], r[3]) for o, r in pairs if not r[0]}


def exercise(family, seed, bad):
    with TemporaryDirectory() as folder:
        root = Path(folder) / "audit"
        state = reset(
            root, family, "implement", seed, private_seed=seed, origin="scripted"
        )
        state = step(root, {"op": "edit", "artifact": bad}, state["digest"], "edit")
        state = step(root, {"op": "simulate"}, state["digest"], "simulate")
        public = state["observation"]
        submit = {"op": "submit", "job": public["job"], "report": "audit probe"}
        step(root, submit, state["digest"], "submit")
        result = grade(root)["result"]
        if result["reward"] is None:
            raise RuntimeError(f"{family} unscored episode")
        return public["passed"], result["reward"]


def main():
    runtime = pins()
    print(runtime)
    # Six additional faults beyond the original 28 controls.
    cases = {
        "counter": (6, "count <= data;", "count <= (data == 5 ? 0 : data);"),
        "fsm": (7, "1: if (done)", "1: if (done && req)"),
        "buffer": (7, "head <= data;", "head <= data[6:0];"),
        "fifo": (7, "words[back] <= data;", "words[back] <= data[6:0];"),
        "bank": (7, "addr > 12", "addr[15:0] > 12"),
        "timer": (7, "addr > 20", "addr[15:0] > 20"),
    }
    for family, (seed, before, after) in cases.items():
        good = DESIGNS[family].source()
        if good.count(before) != 1:
            raise ValueError(f"Review changed {family} reference")
        bad = good.replace(before, after)
        fixed = directed(family)
        existing = vectors(family, 7, True)
        print(
            family, "seed 7 bins", len(bins(family, existing)),
            "directed bins", len(bins(family, fixed)),
        )
        public, reward = exercise(family, seed, bad)
        reference, mutant = Engine(runtime["image"]).run(
            family, [(good, fixed), (bad, fixed)]
        )
        if not reference["passed"] or "error" in mutant["raw"] or mutant["passed"]:
            raise RuntimeError(f"{family} needs a passing reference and a witness")
        print(
            "  seed", seed, "public pass", public, "reward", reward,
            "directed mismatch", mutant["witness"],
        )

    for family, target in [("counter", 5), ("fsm", (1, 0, 1, 0))]:
        misses = sum(
            target not in bins(family, vectors(family, s, True)) for s in range(1000)
        )
        print(family, "private schedules missing", target, misses, "of 1000")


if __name__ == "__main__":
    main()
