"""Independent reference, confirmed mutations and compact reproducible triggers."""

import time
from concurrent.futures import ThreadPoolExecutor

from chipsim_rl.episode import require, save
from chipsim_rl.workbench import digest, revision

from .coverage import coverage
from .designs import DESIGNS, verification_design
from .oracle import model, producer, valid_rows, vectors
from .sandbox import Engine, pins


def signature(witness):
    if not witness or "error" in witness:
        return None
    return [witness[k] for k in ("signal", "expected", "actual")]


def reduce_fault(image, family, fault, rows, witness):
    design = verification_design(family)
    source = design.source(fault)
    rows = rows[: witness["cycle"] + 1]
    # Remove blocks, then individual edges until no single legal deletion
    # preserves the first signal and values. Always retain a valid reset.
    width = max(1, len(rows) // 2)
    while True:
        tries = [
            rows[:i] + rows[i + width :] for i in range(0, len(rows) - width + 1, width)
        ]
        tries = [t for t in tries if valid_rows(family, t)]
        if tries:
            tested = Engine(image).run(family, [(source, t) for t in tries])
            keep = next(
                (
                    t
                    for t, r in zip(tries, tested)
                    if signature(r["witness"]) == signature(witness)
                ),
                None,
            )
            if keep:
                rows = keep
                continue
        if width == 1:
            break
        width = max(1, width // 2)
    good, bad = Engine(image).run(family, [(design.source(), rows), (source, rows)])
    require(
        good["passed"] and signature(bad["witness"]) == signature(witness),
        "unstable mutation",
    )
    return {
        "rule": design.faults[fault],
        "inputs": rows,
        "expected": list(model(family, rows)),
        "reference": good,
        "mutant": bad,
    }


def qualify(root, seed):
    root.mkdir(mode=0o700)
    version = pins()
    image = version["image"]
    report = {
        "format": "p0-controls-v2",
        "seed": seed,
        "revision": revision(),
        "pins": version,
        "families": {},
    }
    for family in DESIGNS:
        design = verification_design(family)
        start = time.monotonic()
        rows = vectors(family, seed, True)
        counts = coverage(family, rows)
        cases = [(design.source(f), rows) for f in [None, *design.faults]]
        good, *mutants = Engine(image).run(family, cases)
        require(good["passed"], f"{family} reference failed")
        for name, bad in zip(design.faults, mutants):
            require(
                signature(bad["witness"]), f"{family}/{name} has no functional witness"
            )
        record = {
            "inputs": rows,
            "expected": list(model(family, rows)),
            "reference": good,
            "mutants": dict(zip(design.faults, mutants)),
        }
        if family in ("fifo", "buffer"):
            adversarial = producer(4 if family == "fifo" else 1, seed, robust=True)
            [result] = Engine(image).run(
                family, [(design.source(), adversarial)], robust=True
            )
            require(result["passed"], "robustness reference failed")
            record["robustness_only"] = {"inputs": adversarial, "evidence": result}
        with ThreadPoolExecutor(3) as pool:
            jobs = {
                name: pool.submit(
                    reduce_fault, image, family, name, rows, bad["witness"]
                )
                for name, bad in record["mutants"].items()
            }
            record["triggers"] = {
                name: future.result() for name, future in jobs.items()
            }
        save(root / (family + ".json"), record)
        report["families"][family] = {
            "coverage": counts,
            "cycles": len(rows),
            "detected": len(mutants),
            "reducedCycles": sum(len(t["inputs"]) for t in record["triggers"].values()),
            "seconds": round(time.monotonic() - start, 3),
            "sha256": digest(record),
        }
        save(root / "report.json", report)
    return {"archive": str(root), "sha256": digest(report), **report}


def bank_check(root):
    """Drive the same CTRL/DATA accesses through the CSV model and Icarus."""
    import json
    import subprocess

    from chipsim_rl.workbench import Infrastructure, sha

    from .oracle import RESET
    from .sandbox import ROOT, decode

    root.mkdir(mode=0o700)
    version = pins()
    try:
        run = subprocess.run(
            ["node", ROOT / "bank.mjs", root / "csv"],
            capture_output=True,
            timeout=30,
            check=True,
        )
    except subprocess.SubprocessError as exc:
        raise Infrastructure("CSV or experiment execution failed") from exc
    logged = json.loads(run.stdout)
    rows = [RESET] + [event["input"] for event in logged["rows"]]
    [rtl] = Engine(version["image"]).run("bank", [(DESIGNS["bank"].source(), rows)])
    require(rtl["passed"], "RTL and independent bank model disagree")
    samples = decode("bank", rows, rtl["raw"])
    reads = 0
    for event, sample in zip(logged["rows"], samples[1:], strict=True):
        if event["read"] is not None:
            require(event["read"] == sample["rdata"], "CSV and RTL read mismatch")
            reads += 1
    require(reads == 5 and len(rows) == 9, "missing transactions")
    record = {
        "pins": version,
        "revision": revision(),
        "experiment": logged,
        "rtl": rtl,
        "program": sha((ROOT / "bank.chip").read_bytes()),
    }
    save(root / "comparison.json", record)
    return {
        "sha256": digest(record),
        "transactions": len(rows) - 1,
        "matchedReads": reads,
        "trainingEligible": False,
    }
