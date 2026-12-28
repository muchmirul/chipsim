"""Offline curriculum checks. No model, provider or optimizer access."""

import json
import math
import re
from pathlib import Path

from chipsim_rl import fifo
from chipsim_rl.episode import load, require, save
from chipsim_rl.workbench import digest, revision, sha

from .designs import DESIGNS, alternative, verification_design
from .episode import replay

TARGETS = {
    "registers": 150,
    "fsm": 200,
    "ready-valid": 200,
    "fifo": 300,
    "arbiter": 150,
    "pipeline": 200,
    "memory": 150,
    "verification": 300,
}


def audit_split(records):
    """Check curator-declared identities before generating seeded variants."""
    require(isinstance(records, list) and records, "empty manifest")
    public = {
        sha(d.source(f).encode())
        for d in map(verification_design, DESIGNS)
        for f in [None, *d.faults]
    }
    public.update(sha(text.encode()) for text in (fifo.reference(), fifo.faulty()))
    public.update(sha(alternative(f).encode()) for f in DESIGNS)
    counts = {s: {} for s in ("development", "train", "held-out")}
    owners = {}
    unique = set()
    assignments = set()
    for r in records:
        split = r["split"]
        require(
            split in counts and r["family"] in TARGETS,
            "unknown split or primary family",
        )
        for k in ("lineage", "equivalence", "faultFamily", "source", "configuration"):
            value = r[k]
            require(isinstance(value, str) and value.strip(), f"missing {k}")
            require(owners.setdefault((k, value), split) == split, f"cross-split {k}")
        require(r["configuration"] not in unique, "duplicate configuration")
        unique.add(r["configuration"])
        require(re.fullmatch("[0-9a-f]{64}", r["source"]), "invalid source SHA-256")
        require(
            r["mode"]
            in (
                "repair",
                "implement",
                "verify",
                "program",
                "diagnose",
                "prove",
                "optimize",
            ),
            "unknown mode",
        )
        identity = (r["equivalence"], r["faultFamily"], r["mode"])
        require(identity not in assignments, "duplicate functional assignment")
        assignments.add(identity)
        if split != "development":
            require(
                r["source"] not in public
                and r["lineage"] != "fifo-stall-v1"
                and not r["lineage"].startswith(("p0-", "timer-integration-")),
                "public development fixture",
            )
        group = counts[split]
        group[r["family"]] = group.get(r["family"], 0) + 1
    return {
        "sha256": digest(records),
        "counts": counts,
        "targets": TARGETS,
        "trainingEligible": False,
        "review": "curator identities only",
    }


def freeze_pool(manifest, destination):
    """Freeze private, curator-assigned task splits without modifying the originals."""
    rows = json.loads(manifest.read_bytes())
    plan = audit_split(rows)
    require(all(plan["counts"].values()), "need all three independent splits")
    snapshots = []
    for r in rows:
        path = (manifest.parent / r["path"]).resolve(strict=True)
        require(
            path.is_relative_to(manifest.parent.resolve()) and path.is_file(),
            "source outside manifest directory",
        )
        data = path.read_bytes()
        require(sha(data) == r["source"], "source changed")
        snapshots.append(data)
    destination.mkdir(mode=0o700)
    for name in plan["counts"]:
        folder = destination / name
        folder.mkdir(mode=0o700)
        split = []
        for r, data in zip(rows, snapshots):
            if r["split"] == name:
                filename = r["source"] + ".sv"
                (folder / filename).write_bytes(data)
                split.append(dict(r, path=filename))
        save(folder / "manifest.json", split)
    plan.update(revision=revision(), profile="private-candidate-v1")
    save(destination / "pool.json", plan)
    return plan


def action_mask(turn, action):
    prefix, ids, logp = turn["prefix"], turn["ids"], turn["logp"]
    require(
        prefix
        and ids
        and len(ids) == len(logp)
        and all(type(t) is int and t >= 0 for t in prefix + ids),
        "invalid token sequence",
    )
    require(
        all(type(p) in (float, int) and math.isfinite(p) and p <= 0 for p in logp),
        "invalid probabilities",
    )
    require(
        digest(json.loads(turn["output"])) == digest(action),
        "emitted action differs from request",
    )
    mask = [0] * len(prefix) + [1] * len(ids)
    require(mask == turn["mask"], "invalid loss mask")
    if "replayedLogp" in turn:
        replayed = turn["replayedLogp"]
        require(
            len(replayed) == len(logp)
            and all(
                math.isclose(x, y, abs_tol=1e-5, rel_tol=0)
                for x, y in zip(replayed, logp)
            ),
            "probability replay mismatch",
        )
    return len(ids)


def report(entries):
    """Regrade pinned episodes. Keep intervention and unassisted totals separate."""
    require(isinstance(entries, list) and entries, "empty episode list")
    seen = set()
    buckets = {}
    for entry in entries:
        root = Path(entry["folder"]).resolve()
        summary = replay(root, entry["sha256"])
        require(summary["episode"] not in seen, "duplicate episode")
        seen.add(summary["episode"])
        s = load(root)
        result = s["result"]
        tokens = None
        origin = s["origin"]
        if "turns" in entry:
            require(
                origin == "external" and type(entry["assisted"]) is bool,
                "scripted run cannot become a model attempt",
            )
            require(
                len(entry["turns"]) == len(s["events"]) > 0
                and entry["policy"]
                and entry["client"],
                "missing turns or actor",
            )
            tokens = sum(
                action_mask(t, e["request"]["action"])
                for t, e in zip(entry["turns"], s["events"])
            )
            origin = "assisted" if entry["assisted"] else "model"
        key = digest(
            [summary["task"], origin, entry.get("policy"), entry.get("client")]
        )
        group = buckets.setdefault(
            key,
            {
                "task": summary["task"],
                "origin": origin,
                "policy": entry.get("policy"),
                "client": entry.get("client"),
                "success": 0,
                "failure": 0,
                "infrastructure": 0,
                "cancelled": 0,
                "calls": 0,
                "seconds": 0,
                "denied": 0,
                "tokens": 0 if tokens is not None else None,
                "firstValid": [],
                "detected": [],
                "falseAlarms": 0,
                "unsupportedSubmissions": 0,
            },
        )
        group[result["outcome"]] += 1
        group["calls"] += result["calls"]
        group["seconds"] += s.get("duration", 0)
        if tokens is not None:
            group["tokens"] += tokens
        valid = None
        for i, e in enumerate(s["events"], 1):
            if "denied" in e["receipt"]["observation"]:
                group["denied"] += 1
                if e["request"]["action"].get("op") == "submit":
                    group["unsupportedSubmissions"] += 1
            elif (
                "infrastructure" not in e
                and valid is None
                and e["receipt"]["observation"]
            ):
                valid = i
        group["firstValid"].append(valid)
        if s["initial"]["mode"] == "integrate" and "grading" in s:
            w = s["grading"]["witness"]
            group["falseAlarms"] += w["falseAlarms"]
            if w["detected"]:
                group["detected"] = ["ack-priority"]
        if s["initial"]["mode"] == "verify" and "grading" in s:
            w = s["grading"]["witness"]
            group["detected"] = sorted(set(group["detected"]) | set(w["detected"]))
            group["falseAlarms"] += w["falseAlarms"]
    for group in buckets.values():
        n = group["success"] + group["failure"]
        group["solveRate"] = group["success"] / n if n else None
        group["secondsPerSolve"] = (
            group["seconds"] / group["success"] if group["success"] else None
        )
    return {
        "attempts": len(seen),
        "groups": list(buckets.values()),
        "manifest": digest(entries),
        "trainingEligible": False,
    }
