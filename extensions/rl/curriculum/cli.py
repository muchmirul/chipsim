"""CPU-only, versioned development assignments."""

import argparse
import json
import sys
from pathlib import Path

from . import timer
from .audit import audit_split, freeze_pool, report
from .episode import PROFILE, catalog, demo, grade, replay, reset, step
from .qualify import bank_check, qualify


def main(argv):
    parser = argparse.ArgumentParser(prog="chipsim rl curriculum", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list")
    for name in (
        "reset",
        "demo",
        "step",
        "grade",
        "cancel",
        "replay",
        "qualify",
        "bank-check",
        "audit-split",
        "freeze-pool",
        "report",
    ):
        cmd = commands.add_parser(name)
        cmd.add_argument("path", type=Path)
        if name == "freeze-pool":
            cmd.add_argument("--out", type=Path, required=True)
        if name in ("reset", "demo", "qualify"):
            cmd.add_argument("--seed", type=int, default=0)
        if name in ("reset", "demo"):
            cmd.add_argument("--family", choices=catalog(), required=True)
            cmd.add_argument("--mode", required=True)
            cmd.add_argument("--fault")
        if name == "reset":
            cmd.add_argument("--scripted", action="store_true")
            cmd.add_argument("--calls", type=int, default=12)
            cmd.add_argument("--seconds", type=int, default=300)
        if name == "demo":
            cmd.add_argument(
                "--control",
                choices=["correct", "broken", "public-only"],
                default="correct",
            )
        if name == "step":
            cmd.add_argument("--episode")
            cmd.add_argument("--digest", required=True)
            cmd.add_argument("--id", required=True)
            cmd.add_argument("--input", required=True)
        if name == "replay":
            cmd.add_argument("--sha256", required=True)
            cmd.add_argument("--execute", type=Path)
            cmd.add_argument("--public", type=Path)
    args = parser.parse_args(argv)
    name = args.command
    if name == "list":
        return {
            "profile": PROFILE,
            "assignments": catalog(),
            "profiles": {timer.PROFILE: {"timer": [timer.MODE]}},
            "trainingEligible": False,
        }
    root = args.path.resolve()
    if name == "reset":
        return reset(
            root,
            args.family,
            args.mode,
            args.seed,
            args.calls,
            args.seconds,
            fault=args.fault,
            origin="scripted" if args.scripted else "external",
            private_seed=args.seed if args.scripted else None,
        )
    if name == "demo":
        return demo(
            root, args.family, args.mode, args.seed, args.fault, control=args.control
        )
    if name == "step":
        raw = sys.stdin.buffer.read(32769) if args.input == "-" else args.input
        if len(raw) > 32768:
            raise ValueError("action too large")
        return step(root, json.loads(raw), args.digest, args.id, episode=args.episode)
    if name == "replay":
        return replay(
            root,
            args.sha256,
            args.execute.resolve() if args.execute else None,
            public=args.public,
        )
    if name == "bank-check":
        return bank_check(root)
    if name == "qualify":
        return qualify(root, args.seed)
    if name == "audit-split":
        return audit_split(json.loads(root.read_bytes()))
    if name == "freeze-pool":
        return freeze_pool(root, args.out.resolve())
    if name == "report":
        return report(json.loads(root.read_bytes()))
    return grade(root, cancel=name == "cancel")
