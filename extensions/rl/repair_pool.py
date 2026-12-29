"""Qualify private RTL pairs against curator traces before freezing broken sources."""

import argparse
import json
import os
import re
from pathlib import Path

from chipsim_rl import fifo
from chipsim_rl.episode import require
from chipsim_rl.workbench import digest, sha
from curriculum.audit import audit_split
from curriculum.designs import DESIGNS, alternative, verification_design
from curriculum.sandbox import decode, monitor, pins, simulate, valid_source


def fingerprint(source):
    """Ignore whitespace, line comments and consistent identifier renaming."""
    names = {}
    tokens = re.findall(r"[A-Za-z_]\w*|\d+|\S", re.sub(r"//[^\n]*", "", source))
    return digest(
        [
            names.setdefault(t, len(names)) if re.match(r"[A-Za-z_]", t) else t
            for t in tokens
        ]
    )


def public_sources():
    yield fifo.reference()
    yield fifo.faulty()
    for family in DESIGNS:
        design = verification_design(family)
        yield alternative(family)
        for fault in [None, *design.faults]:
            yield design.source(fault)


def traces(family, tests):
    design = DESIGNS[family]
    widths = design.before | design.after
    require(set(tests) == {"target", "regression"}, "need target and regression")
    for label, case in tests.items():
        rows, expected = case["inputs"], case["expected"]
        require(1 <= len(rows) == len(expected) <= 512, "invalid trace length")
        for row, sample in zip(rows, expected):
            require(
                len(row) == len(design.inputs) and set(sample) == set(widths),
                "trace interface mismatch",
            )
            for v, w in [
                *zip(row, design.inputs.values()),
                *((sample[k], w) for k, w in widths.items()),
            ]:
                require(type(v) is int and 0 <= v < 2**w, "invalid trace value")
        yield label, rows, expected


def qualify(manifest, output):
    rows = json.loads(manifest.read_bytes())
    split = audit_split(rows)
    runtime = pins()
    require(
        runtime
        == json.loads(Path(__file__).with_name("p0-lock.json").read_bytes())["pins"],
        "unqualified simulator",
    )
    owners = {fingerprint(s): "public" for s in public_sources()}
    seen = set()
    results = []
    for r in rows:

        def read(field, expected, r=r):
            path = (manifest.parent / r[field]).resolve(strict=True)
            require(
                path.is_relative_to(manifest.parent.resolve()), "outside private root"
            )
            data = path.read_bytes()
            require(sha(data) == r[expected], f"changed {field}")
            return data.decode()

        family = r["interface"]
        require(r["mode"] == "repair" and family in DESIGNS, "unknown repair interface")
        broken = read("path", "source")
        fixed = read("repair", "fixedSha256")
        tests = json.loads(read("tests", "testsSha256"))
        for source in (broken, fixed):
            require(valid_source(family, source), "invalid RTL")
            key = fingerprint(source)
            require(
                owners.setdefault(key, r["split"]) == r["split"],
                "public or cross-split RTL overlap",
            )
        require(digest(tests) not in seen, "reused test suite")
        seen.add(digest(tests))
        cases = list(traces(family, tests))
        raw = simulate(
            runtime["image"],
            [
                (source, monitor(family, inputs))
                for source in (broken, fixed)
                for _, inputs, _ in cases
            ],
        )
        require(len(raw) == 4, "incomplete simulation")
        result = {"configuration": r["configuration"], "samples": raw}
        for i, record in enumerate(raw):
            label, inputs, expected = cases[i % 2]
            require("error" not in record, "compile error is not a functional witness")
            samples = decode(family, inputs, record)
            require(
                all(type(v) is int for row in samples for v in row.values()),
                "unknown signal",
            )
            if i < 2 and label == "target":
                require(samples != expected, "original unexpectedly passes")
                j = next(j for j, (a, b) in enumerate(zip(samples, expected)) if a != b)
                result["firstMismatch"] = {
                    "cycle": j + 1,
                    "expected": expected[j],
                    "actual": samples[j],
                }
            else:
                require(samples == expected, f"failed {label} for {r['configuration']}")
        results.append(result)
    with output.open("xb") as stream:
        stream.write(
            json.dumps(
                {
                    "split": split,
                    "pins": runtime,
                    "results": results,
                    "trainingEligible": False,
                }
            ).encode()
        )
    return {
        "pairs": len(results),
        "manifest": digest(rows),
        "report": sha(output.read_bytes()),
        "trainingEligible": False,
    }


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    print(json.dumps(qualify(args.manifest, args.output)))
