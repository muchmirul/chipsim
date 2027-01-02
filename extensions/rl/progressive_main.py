"""Trusted operator entry point for chipsim rl progressive."""

import argparse
import json
import sys
from pathlib import Path

from progressive import PROFILE
from progressive.controls import demo, qualify
from progressive.designs import FAMILIES
from progressive.episode import grade, inspect, replay, reset, step


def main():
    parser = argparse.ArgumentParser(prog="chipsim rl progressive")
    sub = parser.add_subparsers(dest="op", required=True)
    sub.add_parser("list")
    for name in (
        "instructions",
        "reset",
        "step",
        "grade",
        "cancel",
        "replay",
        "demo",
        "qualify",
    ):
        p = sub.add_parser(name)
        p.add_argument("folder", type=Path)
        if name in ("demo", "reset", "qualify"):
            p.add_argument("--liberty", type=Path)
            p.add_argument(
                "--transport",
                choices=["local", "mcp"],
                default="local",
                help="architecture review transport",
            )
        if name in ("demo", "reset"):
            p.add_argument("--family", choices=FAMILIES, required=True)
            p.add_argument("--seed", type=int, default=0)
        if name == "demo":
            p.add_argument(
                "--control",
                choices=["correct", "broken", "public-only", "preserve"],
                default="correct",
            )
        if name == "reset":
            p.add_argument("--calls", type=int, default=12)
            p.add_argument("--seconds", type=int, default=300)
        if name == "step":
            p.add_argument("--episode", required=True)
            p.add_argument("--digest", required=True)
            p.add_argument("--id", required=True)
            p.add_argument("--input", required=True)
        if name == "replay":
            p.add_argument("--sha256", required=True)
        if name == "qualify":
            p.add_argument("--seeds", nargs="+", type=int, default=[0, 1, 2])
        if name in ("replay", "qualify"):
            p.add_argument("--execute", action="store_true")
    a = parser.parse_args()
    if a.op == "list":
        return {
            "profile": PROFILE,
            "split": "development",
            "trainingEligible": False,
            "families": {
                k: {"level": level, "goal": summary}
                for k, (level, summary) in FAMILIES.items()
            },
            "guide": "chipsim://guide/progressive",
            "solver": "extensions/rl/progressive/solver.ts",
        }
    if a.op == "reset":
        return reset(
            a.folder,
            a.family,
            a.seed,
            a.calls,
            a.seconds,
            library=a.liberty,
            transport=a.transport,
        )
    if a.op == "instructions":
        return inspect(a.folder)
    if a.op == "step":
        raw = sys.stdin.buffer.read(65537) if a.input == "-" else a.input.encode()
        if len(raw) > 65536:
            raise ValueError("action too large")
        return step(a.folder, json.loads(raw), a.digest, a.id, a.episode)
    if a.op in ("grade", "cancel"):
        return grade(a.folder, a.op == "cancel")
    if a.op == "replay":
        return replay(a.folder, a.sha256, a.execute)
    if a.op == "demo":
        return demo(a.folder, a.family, a.seed, a.control, a.liberty, a.transport)
    if a.op == "qualify":
        return qualify(a.folder, a.seeds, a.liberty, a.transport, a.execute)


if __name__ == "__main__":
    envelope = {"format": "chipsim-rl-result", "version": 1}
    try:
        print(
            json.dumps(
                {**envelope, "ok": True, "result": main()},
                allow_nan=False,
                sort_keys=True,
            )
        )
    except (ValueError, RuntimeError, TypeError, OSError, KeyError) as e:
        print(json.dumps({**envelope, "ok": False, "error": str(e)}))
        sys.exit(1)
