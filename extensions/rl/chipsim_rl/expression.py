"""Read-only adapter for previously audited NoHalt simulate(expr?) rollout groups."""

import json
import math
from pathlib import Path

from .episode import require
from .workbench import digest


def import_attempt(row):
    calls, turns, score = row["calls"], row["turns"], row["score"]
    require(
        len(calls) <= 5
        and len(turns) == len(calls) + 1
        and row["assisted"] is False
        and row["effort"] == "high"
        and row["mode"] == "solve",
        "wrong expression profile",
    )
    events, jobs, tokens = [], set(), 0
    for i, t in enumerate(turns):
        n = len(t["ids"])
        require(
            0 < n == t["tokens"] == len(t["logp"]) <= 512
            and t["prefix"]
            and n + len(t["prefix"]) <= 2048
            and t["seed"] == row["seed"] + i
            and t["scale"] == t["policy"] == row["policy"]
            and all(math.isfinite(p) and p <= 0 for p in t["logp"]),
            "invalid action trace",
        )
        event = {
            "prefix": t["prefix"],
            "action": t["ids"],
            "logp": t["logp"],
            "mask": [0] * len(t["prefix"]) + [1] * n,
        }
        tokens += n
        if i < len(calls):
            c = calls[i]
            result = c["result"]
            if "job" in result:
                require(
                    result["job"] not in jobs
                    and c["request"].get("tool") == "simulate"
                    and c["expr"] == c["request"].get("expr", row["original"])
                    and result["verdict"] in ("pass", "fail")
                    and c["independent_pass"] == (result["verdict"] == "pass"),
                    "invalid receipt",
                )
                jobs.add(result["job"])
            else:
                require("error" in result, "missing rejection")
            event.update(request=c["request"], observation=result)
        events.append(event)
    last = calls[-1]["result"] if calls else {}
    original = row["original"]
    repaired = original is None or (
        len(calls) >= 2
        and calls[0].get("expr") == original
        and calls[0]["result"].get("verdict") == "fail"
        and calls[-1].get("expr") != original
    )
    solved = bool(
        repaired
        and last.get("verdict") == "pass"
        and row["stop"] == "final"
        and row["final"] == {"job": last["job"], "verdict": "pass"}
        and not score["unsupported_success"]
        and not score["pass_fragment"]
    )
    require(
        score["solved"] == solved
        and score["attempted_calls"] == len(calls)
        and score["valid_calls"] == len(jobs),
        "expression verdict changed",
    )
    reward = (
        1 + 0.1 * (1 - len(calls) / 30) - 0.2 * min(1, tokens / 65536)
        if solved
        else 0.0
    )
    return {"events": events, "solved": solved, "reward": reward, "jobs": sorted(jobs)}


def import_group(folder):
    root = Path(folder)
    report = json.loads((root / "report.json").read_bytes())
    rows = [
        json.loads(p.read_bytes())
        for p in root.glob("*.json")
        if p.name != "report.json"
    ]
    rows.sort(key=lambda row: row["seed"])
    require(
        len(rows) == 8 == len({r["session"] for r in rows})
        and [r["seed"] for r in rows] == list(range(75, 776, 100))
        and all(
            r["policy"] == report["policy"] and r["task"] == rows[0]["task"]
            for r in rows
        ),
        "mixed or incomplete group",
    )
    attempts = [import_attempt(r) for r in rows]
    jobs = [j for a in attempts for j in a["jobs"]]
    scores = [a["reward"] for a in attempts]
    advantages = (
        [v - sum(scores) / 8 for v in scores]
        if any(scores) and not all(scores)
        else None
    )
    require(
        len(set(jobs)) == len(jobs)
        and scores == report["rewards"]
        and advantages == report["advantages"],
        "historical group divergence",
    )
    return {
        "profile": "simulate-v5",
        "attempts": 8,
        "jobs": len(jobs),
        "solved": sum(a["solved"] for a in attempts),
        "calls": sum(len(r["calls"]) for r in rows),
        "traceSha256": digest(attempts),
        "trainingEligible": False,
    }
