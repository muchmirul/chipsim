"""Headless CPU controls for ChipSim FIFO and hardware curriculum episodes."""

import argparse
import json
import os
import sys
from pathlib import Path

from chipsim_rl import fifo
from chipsim_rl.episode import cancel, grade, load, reset, step
from chipsim_rl.expression import import_group
from chipsim_rl.replay import execute, offline, scripted, summary


def main():
    if sys.argv[1:2] == ["curriculum"]:
        from curriculum.cli import main as curriculum_main

        return curriculum_main(sys.argv[2:])
    parser = argparse.ArgumentParser(prog="chipsim rl", description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    for name in (
        "instructions",
        "reset",
        "demo",
        "step",
        "cancel",
        "grade",
        "replay",
        "expression",
    ):
        cmd = sub.add_parser(name)
        cmd.add_argument("folder", type=Path)
        if name in ("reset", "demo", "replay"):
            cmd.add_argument("--transport", choices=("local", "mcp"))
        if name in ("reset", "demo"):
            cmd.add_argument("--seed", type=int, default=0)
        if name == "reset":
            cmd.add_argument("--calls", type=int, default=12)
            cmd.add_argument("--seconds", type=int, default=300)
        if name == "step":
            cmd.add_argument("--id", required=True)
            cmd.add_argument("--digest", required=True)
            cmd.add_argument(
                "--input", required=True, help="JSON action or - for stdin"
            )
        if name == "replay":
            cmd.add_argument("--sha256", required=True)
            cmd.add_argument("--execute", type=Path, metavar="NEW_FOLDER")
    if sys.argv[1:] == ["help"]:
        return {
            "task": fifo.TASK,
            "actions": fifo.ACTIONS,
            "goal": fifo.GOAL,
            "commands": [*sub.choices, "curriculum"],
            "curriculum": "chipsim rl curriculum list",
            "guide": "chipsim://guide/rl",
            "usage": "chipsim rl demo NEW_FOLDER [--transport mcp]",
        }
    args = parser.parse_args()
    root = args.folder.resolve()
    if args.command in ("instructions", "step", "grade", "cancel", "replay"):
        state = load(root)
        if args.command == "instructions":
            if state["initial"].get("profile") in (
                "p0-development-v2",
                "timer-integration-v1",
            ):
                from curriculum.episode import check

                check(state, root=root)
            return state["initial"]
        if state["initial"]["task"] != fifo.TASK:
            raise ValueError("use rl curriculum for P0 episodes")
    if args.command == "reset":
        return reset(
            root,
            seed=args.seed,
            calls=args.calls,
            seconds=args.seconds,
            transport=args.transport or "local",
        )
    if args.command == "step":
        raw = args.input if args.input != "-" else sys.stdin.buffer.read(32769)
        if len(raw) > 32768:
            raise ValueError("action too large")
        return step(root, json.loads(raw), args.digest, args.id)
    if args.command == "demo":
        return scripted(
            root, fifo.reference(), seed=args.seed, transport=args.transport or "local"
        )
    if args.command == "cancel":
        cancel(root)
        return summary(root)
    if args.command == "grade":
        grade(root)
        return summary(root)
    if args.command == "expression":
        return import_group(root)
    if args.execute:
        return execute(root, args.sha256, args.execute, args.transport)
    offline(root, args.sha256)
    return summary(root)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        result = main()
        ok = (
            result.get("result") is None
            or result["result"]["outcome"] != "infrastructure"
        )
        print(
            json.dumps(
                {
                    "format": "chipsim-rl-result",
                    "version": 1,
                    "ok": ok,
                    "result": result,
                }
            )
        )
        sys.exit(0 if ok else 1)
    except (ValueError, KeyError, RuntimeError, OSError, TypeError) as exc:
        print(
            json.dumps(
                {
                    "format": "chipsim-rl-result",
                    "version": 1,
                    "ok": False,
                    "error": str(exc),
                }
            )
        )
        sys.exit(1)
