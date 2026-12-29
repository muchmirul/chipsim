"""Operator-only, frozen three-seed comparison. No model or optimizer access."""

import argparse
import json
import os
import random
import re
import secrets
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

from chipsim_rl.episode import load, require, save
from chipsim_rl.workbench import digest, encode, sha
from curriculum import timer
from curriculum.audit import action_mask
from curriculum.designs import DESIGNS
from curriculum.episode import PROFILE, catalog, replay, reset
from curriculum.sandbox import pins
from reproduce import manifest as task_manifest

HERE = Path(__file__).resolve().parent
CLIENTS = ("prime", "pi")
PILOT = [("counter", "repair"), ("fifo", "repair"), ("timer", timer.MODE)]
VALID = {"success", "failure"}


def read(path):
    return json.loads(path.read_bytes())


def validate_config(config):
    require(config["arm"] in ("model", "assisted", "scripted"), "unknown arm")
    seeds = config["samplingSeeds"]
    require(
        isinstance(seeds, list)
        and len(seeds) == 3
        and all(type(i) is int and 0 <= i < 2**32 for i in seeds)
        and len(set(seeds)) == 3,
        "need three distinct sampling seeds",
    )
    require(
        set(config["clients"]) == set(CLIENTS)
        and all(isinstance(v, str) and v.strip() for v in config["clients"].values()),
        "pin both clients",
    )
    for key, limit in (
        ("calls", 64),
        ("seconds", 3600),
        ("environmentSeed", 2**32 - 1),
    ):
        require(
            type(config[key]) is int
            and int(key != "environmentSeed") <= config[key] <= limit,
            f"invalid {key}",
        )
    if config["arm"] != "scripted":
        for key in ("checkpoint", "base", "prompt", "tools"):
            require(re.fullmatch("[a-f0-9]{64}", config[key]), f"missing {key} digest")
        for key in ("decoding", "retryPolicy", "thresholds"):
            require(isinstance(config[key], dict) and config[key], f"missing {key}")
        require("seed" not in config["decoding"], "use samplingSeeds for model seeds")
    else:
        require(config["checkpoint"] == "scripted", "scripted checkpoint")


def freeze(config, pilot=False):
    validate_config(config)
    lock = read(HERE / "p0-lock.json")
    require(
        pins() == lock["pins"] and digest(task_manifest()) == lock["manifest"],
        "unqualified grader or task change",
    )
    cases = (
        PILOT if pilot else [(f, m) for f, modes in catalog().items() for m in modes]
    )
    assignments = {}
    for family, mode in cases:
        fault = None
        if mode in ("repair", "diagnose"):
            names = list(DESIGNS[family].faults)
            fault = names[config["environmentSeed"] % len(names)]
            if pilot and family == "fifo":
                fault = "lost-replacement"
        assignments[f"{family}/{mode}"] = {
            "family": family,
            "mode": mode,
            "fault": fault,
            "privateSeed": secrets.randbits(64),
        }
    return {
        "format": "chipsim-trials-v1",
        "pilot": pilot,
        "config": config,
        "lock": lock,
        "runner": sha(Path(__file__).read_bytes()),
        "assignments": assignments,
        "trainingEligible": False,
    }


def slots(plan):
    for name in plan["assignments"]:
        for seed in plan["config"]["samplingSeeds"]:
            for client in CLIENTS:
                yield f"{name}/{seed}/{client}", (name, seed, client)


def pinned(path, pin):
    plan = read(path)
    require(
        digest(plan) == pin
        and plan["format"] == "chipsim-trials-v1"
        and plan["trainingEligible"] is False
        and plan["lock"] == read(HERE / "p0-lock.json")
        and plan["runner"] == sha(Path(__file__).read_bytes()),
        "changed trial manifest or runner",
    )
    validate_config(plan["config"])
    return plan


def start(plan, slot, root):
    """The controller keeps the binding and private seeds. Only reset goes to the solver."""
    name, seed, client = dict(slots(plan))[slot]
    cfg, case = plan["config"], plan["assignments"][name]
    initial = reset(
        root,
        case["family"],
        case["mode"],
        cfg["environmentSeed"],
        cfg["calls"],
        cfg["seconds"],
        fault=case["fault"],
        private_seed=case["privateSeed"],
        origin="scripted" if cfg["arm"] == "scripted" else "external",
    )
    # A missing simulator closes reset with an unscored outage, still reportable.
    runtime = load(root)["pins"]
    require(
        runtime == plan["lock"]["pins"]
        or (not runtime and initial["phase"] == "closed"),
        "runtime changed",
    )
    binding = {"manifest": digest(plan), "slot": slot, "episode": initial["episode"]}
    save(root / "trial.json", binding)
    return {
        "binding": digest(binding),
        "samplingSeed": seed,
        "client": client,
        "reset": initial,
    }


def verified(plan, entries):
    """Read only sealed, independently pinned episodes. One charged episode per slot."""
    index = dict(slots(plan))
    cfg = plan["config"]
    rows, seen = {}, set()
    require(isinstance(entries, list), "expected a list of archives")
    for entry in entries:
        root = Path(entry["folder"]).resolve()
        binding = read(root / "trial.json")
        require(
            digest(binding) == entry["binding"] and binding["manifest"] == digest(plan),
            "wrong trial binding",
        )
        slot = binding["slot"]
        require(slot in index and slot not in rows, "unknown or duplicate trial")
        name, seed, client = index[slot]
        case = plan["assignments"][name]
        result = replay(root, entry["sha256"])["result"]
        s = load(root)
        init = s["initial"]
        require(
            digest(s) == entry["sha256"]
            and init["episode"] == binding["episode"]
            and init["episode"] not in seen,
            "changed or duplicate episode",
        )
        seen.add(init["episode"])
        require(
            init["profile"]
            == (timer.PROFILE if case["mode"] == timer.MODE else PROFILE)
            and all(init[k] == case[k] for k in ("family", "mode"))
            and s["fault"] == case["fault"]
            and s["private_seed"] == case["privateSeed"]
            and init["seed"] == cfg["environmentSeed"]
            and init["calls"] == cfg["calls"]
            and init["seconds"] == cfg["seconds"]
            and (
                s["pins"] == plan["lock"]["pins"]
                or (not s["pins"] and result["outcome"] == "infrastructure")
            ),
            "trial drift",
        )
        events = s["events"]
        tokens = 0
        if cfg["arm"] == "scripted":
            require(
                s["origin"] == "scripted" and "turns" not in entry,
                "wrong scripted origin",
            )
        else:
            require(
                s["origin"] == "external"
                and entry["client"] == client
                and entry["policy"] == cfg["checkpoint"]
                and entry["samplingSeed"] == seed
                and entry["assisted"] is (cfg["arm"] == "assisted"),
                "wrong model arm",
            )
            require(
                type(entry["unsupportedClaims"]) is int
                and entry["unsupportedClaims"] >= 0,
                "missing claim review",
            )
            require(len(entry["turns"]) == len(events), "missing turns")
            tokens = sum(
                action_mask(t, e["request"]["action"])
                for t, e in zip(entry["turns"], events)
            )
        # Retry IDs reference already charged requests. Never count them as another sample.
        retries = entry.get("retryIds", [])
        require(
            isinstance(retries, list)
            and all(i in {e["request"]["id"] for e in events} for i in retries),
            "unmatched retry",
        )
        denied = [e for e in events if "denied" in e["receipt"]["observation"]]
        rows[slot] = {
            "outcome": result["outcome"],
            "seconds": s["duration"],
            "calls": result["calls"],
            "tokens": tokens,
            "retries": len(retries),
            "invalid": len(denied),
            "unsupportedClaims": entry["unsupportedClaims"]
            if cfg["arm"] != "scripted"
            else 0,
            "unsupportedSubmissions": sum(
                e["request"]["action"].get("op") == "submit" for e in denied
            ),
        }
    return rows


def ratio(n, d):
    return n / d if d else None


def interval(effects):
    """Resample complete assignments as clusters, keeping all three paired seeds together."""
    if len(effects) < 2:
        return None
    rng = random.Random(7)
    values = sorted(mean(rng.choices(effects, k=len(effects))) for _ in range(2000))
    return [values[49], values[1949]]


def summarize(plan, rows):
    buckets = defaultdict(lambda: defaultdict(dict))
    for key, (assignment, seed, client) in slots(plan):
        family, mode = assignment.split("/")
        for label in (
            "overall",
            "family/" + family,
            "mode/" + mode,
            "assignment/" + assignment,
        ):
            buckets[label][assignment, seed][client] = rows.get(key)
    groups = {}
    for label, pairs in buckets.items():
        group = {}
        for client in CLIENTS:
            selected = [p[client] for p in pairs.values() if p[client] is not None]
            counts = Counter(r["outcome"] for r in selected)
            valid = counts["success"] + counts["failure"]
            triples = defaultdict(list)
            for (name, _), pair in pairs.items():
                r = pair[client]
                if r and r["outcome"] in VALID:
                    triples[name].append(int(r["outcome"] == "success"))
            complete = [sum(t) for t in triples.values() if len(t) == 3]
            costs = {
                k: sum(r[k] for r in selected)
                for k in (
                    "calls",
                    "seconds",
                    "tokens",
                    "retries",
                    "invalid",
                    "unsupportedSubmissions",
                    "unsupportedClaims",
                )
            }
            group[client] = dict(
                planned=len(pairs),
                missing=len(pairs) - len(selected),
                infrastructure=counts["infrastructure"],
                cancelled=counts["cancelled"],
                valid=valid,
                solves=counts["success"],
                solveRate=ratio(counts["success"], valid),
                completeTriples=len(complete),
                anyOfThree=sum(n > 0 for n in complete),
                allThree=complete.count(3),
                **costs,
                anyOfThreeRate=ratio(sum(n > 0 for n in complete), len(complete)),
                allThreeRate=ratio(complete.count(3), len(complete)),
                callsPerSolve=ratio(costs["calls"], counts["success"]),
                secondsPerSolve=ratio(costs["seconds"], counts["success"]),
                tokensPerSolve=ratio(costs["tokens"], counts["success"])
                if plan["config"]["arm"] != "scripted"
                else None,
            )
        diffs = defaultdict(list)
        for (name, _), pair in pairs.items():
            if all(r and r["outcome"] in VALID for r in pair.values()):
                a, b = (int(pair[c]["outcome"] == "success") for c in CLIENTS)
                diffs[name].append(a - b)
        valid_pairs = [d for ds in diffs.values() for d in ds]
        effects = [mean(ds) for ds in diffs.values() if len(ds) == 3]
        group["paired"] = {
            "valid": len(valid_pairs),
            "missing": sum(None in p.values() for p in pairs.values()),
            "excluded": len(pairs) - len(valid_pairs),
            "primeMinusPi": mean(valid_pairs) if valid_pairs else None,
            "completeAssignments": len(effects),
            "completeDelta": mean(effects) if effects else None,
            "completeBootstrap95": interval(effects),
        }
        groups[label] = group
    return {
        "manifest": digest(plan),
        "pilot": plan["pilot"],
        "arm": plan["config"]["arm"],
        "checkpoint": plan["config"]["checkpoint"],
        "recorded": len(rows),
        "groups": groups,
        "trainingEligible": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    new = commands.add_parser("freeze")
    new.add_argument("config", type=Path)
    new.add_argument("out", type=Path)
    new.add_argument("--pilot", action="store_true")
    for op in ("start", "report"):
        cmd = commands.add_parser(op)
        cmd.add_argument("plan", type=Path)
        cmd.add_argument("--pin", required=True)
        if op == "start":
            cmd.add_argument("slot")
            cmd.add_argument("root", type=Path)
        else:
            cmd.add_argument("entries", type=Path)
    args = parser.parse_args()
    if args.command == "freeze":
        plan = freeze(read(args.config), args.pilot)
        with args.out.open("xb") as stream:
            stream.write(encode(plan))
        return {"sha256": digest(plan), "slots": list(dict(slots(plan)))}
    plan = pinned(args.plan, args.pin)
    if args.command == "start":
        return start(plan, args.slot, args.root)
    entries = read(args.entries)
    return dict(summarize(plan, verified(plan, entries)), entriesSha256=digest(entries))


if __name__ == "__main__":
    os.umask(0o077)
    try:
        print(json.dumps(main(), allow_nan=False))
    except (ValueError, KeyError, TypeError, OSError, RuntimeError) as exc:
        raise SystemExit(str(exc))
