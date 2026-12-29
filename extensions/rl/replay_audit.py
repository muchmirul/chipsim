"""Replay the original 26 development successes offline and with fresh HDL runs."""

import argparse
import json
import os
from pathlib import Path

from chipsim_rl.episode import require
from chipsim_rl.workbench import digest
from curriculum.episode import catalog, replay

REPORT = "aeff769573998b9b4b1bd7712472a7537205023fd47bc9aaf31eda1ecdf48542"


def audit(original, out):
    report = json.loads((original / "report.json").read_bytes())
    require(digest(report) == REPORT, "original report differs")
    out.mkdir(mode=0o700)
    checked = {}
    for family, modes in catalog().items():
        for mode in modes:
            key = f"{family}/{mode}"
            pin = report["controls"][key]["archive"]
            folder = f"{family}-{mode}"
            print(f"Checking {key}", flush=True)
            # Execution replay first reconstructs the offline events and verdict.
            fresh = replay(original / folder, pin, out / folder)
            require(
                fresh["result"]["outcome"] == "success", f"unexpected verdict {key}"
            )
            checked[key] = fresh["sha256"]
    require(len(checked) == 26, "incomplete catalog")
    (out / "replayed.json").write_text(json.dumps(checked, indent=2))
    print(f"Matched {len(checked)} archives")


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("original", type=Path)
    parser.add_argument("out", type=Path)
    args = parser.parse_args()
    audit(args.original, args.out)
