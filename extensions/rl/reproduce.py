"""Operator-only P0 v2 reproduction. Run from the checkout on a clean CPU host."""

import argparse
import json
import os
import platform
import subprocess
from pathlib import Path

from chipsim_rl.episode import load, require, save
from chipsim_rl.workbench import digest, revision, sha
from curriculum.coverage import coverage
from curriculum.designs import EXTRA_FAULTS, alternative, verification_design
from curriculum.episode import PROFILE, demo, grade, replay, reset, step
from curriculum.oracle import vectors
from curriculum.sandbox import Engine, pins
from curriculum.tasks import catalog, contract


def manifest():
    cases = {}
    for family, modes in catalog().items():
        design = verification_design(family)
        cases[family] = {
            "tasks": {m: digest(contract(family, m)) for m in modes},
            "faults": {f: sha(design.source(f).encode()) for f in design.faults},
            "reference": sha(design.source().encode()),
            "alternative": sha(alternative(family).encode()),
            "audit": list(EXTRA_FAULTS[family]),
            "auditSeed": 6 if family == "counter" else 7,
            "stimulus": digest(vectors(family, 7, True)),
        }
    return {"profile": PROFILE, "seed": 7, "cases": cases}


def audit(root, family, seed):
    (fault,) = EXTRA_FAULTS[family]
    source = verification_design(family).source(fault)
    start = reset(root, family, "implement", seed, private_seed=seed, origin="scripted")
    edit = step(root, {"op": "edit", "artifact": source}, start["digest"], "edit")
    run = step(root, {"op": "simulate"}, edit["digest"], "simulate")
    job = run["observation"]["job"]
    step(root, {"op": "submit", "job": job, "report": "audit"}, run["digest"], "submit")
    return grade(root)


def reproduce(out, lock):
    out.mkdir(mode=0o700)
    runtime = pins()
    tasks = manifest()
    require(
        runtime == lock["pins"]
        and digest(tasks) == lock["manifest"]
        and sha(Path(__file__).read_bytes()) == lock["runner"],
        "runtime or task manifest differs from reproduction lock",
    )
    save(out / "manifest.json", tasks)
    report = {
        "format": "chipsim-p0-reproduction-v1",
        "revision": revision(),
        "host": platform.node(),
        "pins": runtime,
        "manifest": digest(tasks),
        "runner": sha(Path(__file__).read_bytes()),
        "model": False,
        "trainingEligible": False,
        "optimizerUpdates": 0,
        "completed": False,
        "controls": {},
        "coverage": {},
    }
    if report["revision"]:
        patch = subprocess.check_output(
            ["git", "diff", "--binary", "HEAD"], cwd=Path(__file__).resolve().parents[2]
        )
        # Preserve new RL source files too, even before they are staged in Git.
        repo = Path(__file__).resolve().parents[2]
        for name in (
            subprocess.check_output(
                [
                    "git",
                    "ls-files",
                    "--others",
                    "--exclude-standard",
                    "-z",
                    "--",
                    "extensions/rl",
                ],
                cwd=repo,
            )
            .decode()
            .split("\0")
        ):
            if name and Path(name).suffix in {".py", ".ts", ".mjs", ".json", ".md"}:
                added = subprocess.run(
                    ["git", "diff", "--binary", "--no-index", "/dev/null", name],
                    cwd=repo,
                    check=False,
                    stdout=subprocess.PIPE,
                )
                require(added.returncode == 1, "cannot capture new RL file")
                patch += added.stdout
        (out / "source.patch").write_bytes(patch)
        report["sourceDiff"] = sha(patch)

    def record(name, expected, actual, **evidence):
        report["controls"][name] = dict(expected=expected, actual=actual, **evidence)
        save(out / "report.json", report)
        require(digest(actual) == digest(expected), f"disagreement at {name}")

    for family, modes in catalog().items():
        design = verification_design(family)
        rows = vectors(family, 7, True)
        report["coverage"][family] = coverage(family, rows)
        sources = [design.source(), alternative(family)]
        sources.extend(design.source(f) for f in design.faults)
        results = Engine(runtime["image"]).run(family, [(s, rows) for s in sources])
        save(out / f"{family}.json", results)
        for name, result in zip(
            ["reference", "alternative", *design.faults], results, strict=True
        ):
            verdict = (
                "pass"
                if result["passed"]
                else ("mismatch" if "signal" in result["witness"] else "tool error")
            )
            record(
                f"{family}/{name}",
                "pass" if name in ("reference", "alternative") else "mismatch",
                verdict,
                evidence=digest(result),
            )
        for mode in [*modes, "audit"]:
            root = out / f"{family}-{mode}"
            if mode == "audit":
                result = audit(root, family, tasks["cases"][family]["auditSeed"])
                expected = [True, 0, "private mismatch"]
            else:
                result = demo(root, family, mode, 7, private_seed=7)
                expected = [True, 1, "verified"]
            replay(root, result["sha256"])
            state = load(root)
            actual = [
                state["simulation"]["passed"],
                result["result"]["reward"],
                result["result"]["reason"],
            ]
            record(
                f"{family}/{mode}",
                expected,
                actual,
                archive=result["sha256"],
                calls=result["result"]["calls"],
            )
    require(
        len(report["controls"]) == 78 and pins() == runtime, "incomplete or changed run"
    )
    report["completed"] = True
    save(out / "report.json", report)
    print(
        json.dumps(
            {
                "report": str(out / "report.json"),
                "sha256": digest(report),
                "matched": len(report["controls"]),
                "manifest": digest(tasks),
            }
        )
    )


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    reproduce(
        args.out, json.loads(Path(__file__).with_name("p0-lock.json").read_bytes())
    )
