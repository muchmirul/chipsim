"""Operator-only positive, negative and public-overfit controls. No agent results."""

import random
from pathlib import Path

from chipsim_rl.episode import load, require, save
from chipsim_rl.workbench import Infrastructure

from . import PROFILE
from .designs import FAMILIES, design
from .episode import grade, replay, reset, step
from .oracle import challenge, directed, reference
from .scenarios import certify
from .simulation import batch


def experiment(d):
    # Independent operator probes. Never reuse the private challenge seed.
    rows = directed(d)
    rng = random.Random(6109)
    if d.family == "regression":
        rows.extend(
            [
                {"rst": 0, "alarm": 1, "mask": 0, "clear": 0}
                for _ in range(2**d.width + 1)
            ]
        )
        rows.append({"rst": 0, "alarm": 0, "mask": 0, "clear": 1})
    else:
        for i in range(96):
            row = {k: rng.randrange(2**w) for k, w in d.inputs.items()}
            if d.clocked:
                row["rst"] = int(i == 0)
            rows.append(row)
    # Independent boundary probes. The negative-control designs live only
    # in grading. Run complete sequences even if a public row already failed.
    extra = {
        "expression": [{"a": 1, "b": 1, "c": 0}],
        "saturate": [{"b": 1}],
        "sequence": [{"bit_in": 1}, {"en": 1}, {"en": 1, "bit_in": 1}],
        "fifo": [{"push": 1, "pop": 1, "din": 3}],
        "arbiter": [{"req": 1, "ack": 1}, {"ack": 1}],
        "pipeline": [{"din": 2}, {}],
        "memory": [{"mask": 3, "din": 125}, {}],
        "integration": [{"wr": 1, "en": 1, "din": 6}],
        "regression": [{"alarm": 1, "mask": 1, "clear": 1}],
        "share": [{"sel": 1, "b": 3}],
    }
    zero = {k: 0 for k in d.inputs}
    if d.clocked:
        rows.append({**zero, "rst": 1})
    rows.extend({**zero, **step} for step in extra[d.family])
    return rows


def demo(folder, family, seed=0, control="correct", library=None, transport="local"):
    root = Path(folder)
    require(
        control in ("correct", "broken", "public-only", "preserve"), "invalid control"
    )
    require(
        control != "public-only" or family == "expression",
        "public-only control uses expression",
    )
    d = design(family, seed)
    state = reset(
        root,
        family,
        seed,
        library=library,
        transport=transport,
        scripted=True,
        clean=control == "preserve",
    )
    if state["phase"] == "closed":
        return grade(root)
    fault = load(root)["fault"]
    counter = 0

    def act(op, **kw):
        nonlocal state, counter
        counter += 1
        state = step(
            root,
            dict(op=op, **kw),
            state["digest"],
            "control-" + str(counter),
            state["episode"],
        )
        if state["phase"] == "closed" or "error" in state:
            raise Infrastructure(
                "scripted control failed at "
                + op
                + ": "
                + str(state.get("error", "closed episode"))
            )
        return state

    if control not in ("broken", "public-only"):
        if family == "share":
            trial = act("simulate")
            act("diagnose", job=trial["job"], bottleneck="parallel_adders")
            act("experiment", rows=experiment(d))
            act("select", name="shared")
        else:
            trial = act("experiment", rows=experiment(d))
            first = trial["first"]
            act(
                "trace",
                job=trial["job"],
                offset=max(0, first["step"] - 1) if first else 0,
                limit=3,
            )
            if fault is None:
                act("diagnose", job=trial["job"], retain=True)
            else:
                require(first, "scripted experiment missed a fault")
                path, line = d.location(fault)
                act(
                    "diagnose",
                    job=trial["job"],
                    file=path,
                    line=line,
                    signal=first["signal"],
                    step=first["step"],
                )
                act("edit", path=path, text=d.files[path])
    elif control == "public-only":
        broken = d.files["dut.sv"].replace(
            "assign y = ", "assign y = (a==1 && b==1 && c==1) ? 'bx : "
        )
        act("edit", path="dut.sv", text=broken)
    final = act("simulate")
    if control == "public-only":
        require(final["passed"], "negative control must pass visible tests")
    act("submit", job=final["job"])
    return grade(root)


def qualify(folder, seeds, library=None, transport="local", execute=False):
    root = Path(folder)
    require(
        1 <= len(seeds) <= 16
        and len(set(seeds)) == len(seeds)
        and all(0 <= seed < 2**32 for seed in seeds),
        "expected 1 to 16 distinct seeds",
    )
    root.mkdir(mode=0o700)
    rows = []
    for seed in seeds:
        for family in FAMILIES:
            controls = ["correct", "broken"]
            if family == "expression":
                controls.append("public-only")
            if family == "regression":
                controls.append("preserve")
            for control in controls:
                name = f"{family}-{seed}-{control}"
                dest = root / name
                record = demo(
                    dest,
                    family,
                    seed,
                    control,
                    library if family == "share" else None,
                    transport,
                )
                replay(dest, record["sha256"], execute=execute)
                result = record["result"]
                expected = control in ("correct", "preserve")
                require(
                    result["outcome"] == ("success" if expected else "failure")
                    and result["reward"] == (1 if expected else 0),
                    "unexpected " + name + " result: " + str(result),
                )
                rows.append({"name": name, "seed": seed, "control": control, **record})
    # Check every authored fault even if it was not selected as the starter.
    mutations = 0
    for family in FAMILIES:
        for seed in seeds:
            d = design(family, seed)
            tests = challenge(d, seed ^ 0x5C33A)
            certify(d, tests, reference(d, seed, tests))
            records = batch(
                d,
                seed,
                load(root / f"{family}-{seed}-correct")["pins"]["image"],
                [(d.files, tests)]
                + [(d.variant(i), tests) for i in range(len(d.faults))],
            )
            require(
                records[0]["passed"]
                and all(not r["passed"] and r["first"] for r in records[1:]),
                "mutation control failed for " + family,
            )
            mutations += len(d.faults)
    report = {
        "profile": PROFILE,
        "seeds": seeds,
        "controls": len(rows),
        "mutationsRejected": mutations,
        "missesFound": sum(
            r["control"] == "correct" and r["result"]["publicMissDetected"]
            for r in rows
        ),
        "transport": transport,
        "executedReplay": execute,
        "measured": bool(library),
        "trainingEligible": False,
        "agentAttempts": 0,
    }
    save(root / "qualification.json", {**report, "records": rows})
    return report
