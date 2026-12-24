"""A sealed, replayable P0 session. The host supplies IDs, budgets and isolation."""

import json
import re
import secrets
import time
import uuid
from copy import deepcopy

from chipsim_rl.episode import load, locked, persist, require, save, terminal
from chipsim_rl.workbench import Infrastructure, digest, encode, revision

from .designs import DESIGNS
from .sandbox import Engine, decode, pins
from .tasks import ACTIONS, allowed, catalog, contract, score, solution, starter

VERSION = "v2"
PROFILE = f"p0-development-{VERSION}"
LEGACY = "p0-development-v1"


def init_state(start, version, fault, private_seed):
    return {
        "format": "chipsim-rl",
        "version": 1,
        "initial": start,
        "pins": version,
        "fault": fault,
        "private_seed": private_seed,
        "phase": "open",
        "events": [],
        "pending": None,
        "artifact": starter(start["family"], start["mode"], fault),
    }


def reset(
    root,
    family,
    mode,
    seed=0,
    calls=12,
    seconds=300,
    *,
    fault=None,
    private_seed=None,
    origin="external",
):
    require(family in catalog() and mode in catalog()[family], "unknown assignment")
    require(
        0 <= seed < 2**32 and 1 <= calls <= 64 and 1 <= seconds <= 3600,
        "invalid seed or budget",
    )
    if mode in ("repair", "diagnose"):
        names = list(DESIGNS[family].faults)
        fault = fault or names[seed % len(names)]
        require(fault in names, "unknown fault")
    else:
        require(fault is None, "fault applies to repair or diagnosis")
    root.mkdir(mode=0o700)
    start = {
        "episode": str(uuid.uuid4()),
        "task": f"p0-{family}-{mode}-{VERSION}",
        "profile": PROFILE,
        "split": "development",
        "trainingEligible": False,
        "family": family,
        "mode": mode,
        "seed": seed,
        "calls": calls,
        "seconds": seconds,
        **contract(family, mode),
    }
    s = init_state(
        start,
        {},
        fault,
        private_seed if private_seed is not None else secrets.randbits(64),
    )
    start["digest"] = digest(s["artifact"])
    s.update(revision=revision(), origin=origin, started=time.time())
    try:
        s["pins"] = pins()
    except Infrastructure as exc:
        terminal(s, "infrastructure", str(exc))
    if s["phase"] == "closed":
        s["duration"] = time.time() - s["started"]
    persist(root, s)
    return {**start, "phase": s["phase"], "result": s.get("result")}


def check(s, *, offline=False):
    start = s["initial"]
    profile = start.get("profile")
    require(
        profile == PROFILE or (offline and profile == LEGACY),
        "expected P0 v2 episode (v1 supports offline replay only)",
    )
    version = "v1" if profile == LEGACY else VERSION
    require(
        start["task"] == f"p0-{start['family']}-{start['mode']}-{version}",
        "P0 task and profile disagree",
    )


def run_case(s, ident, private, root=None, saved=None):
    start = s["initial"]
    family, mode = start["family"], start["mode"]
    seed = s["private_seed"] if private and mode != "diagnose" else start["seed"]
    binding = {
        "episode": start["episode"],
        "task": start["task"],
        "pins": s["pins"],
        "digest": digest(s["artifact"]),
        "contract": digest(start),
        "stimulusSeed": digest(seed),
        "id": ident,
        "private": private,
    }
    job = digest(binding)
    # Persist a claim before launching Icarus. An incomplete claim is unscored,
    # never charged twice or silently re-executed after a process interruption.
    if root:
        if pins() != s["pins"]:
            raise Infrastructure("runtime changed")
        cache = root / (job + ".json")
        if cache.exists():
            existing = json.loads(cache.read_bytes())
            if not existing.get("completed") or existing["job"] != job:
                raise Infrastructure("interrupted simulation")
            saved = existing["records"]
        else:
            save(cache, {"job": job, "completed": False})
    engine = Engine(s["pins"]["image"], saved)
    passed, witness, rows = score(
        engine,
        family,
        mode,
        s["artifact"],
        s["fault"],
        seed,
        private,
        legacy=start["profile"] == LEGACY,
    )
    result = {
        "job": job,
        "binding": binding,
        "records": engine.records,
        "passed": passed,
        "witness": witness,
    }
    if saved is not None:
        require(saved == engine.records, "changed simulation evidence")
    elif root:
        save(cache, {"job": job, "completed": True, "records": engine.records})
    if not private:
        raw = engine.records[-1]["raw"]
        trace = []
        if "raw" in raw:
            samples = decode(family, rows, raw)
            center = (witness or {}).get("cycle", 0)
            first = max(0, center - 5)
            trace = [
                {"cycle": i, "inputs": rows[i], "observed": samples[i]}
                for i in range(first, min(first + 16, len(rows)))
            ]
        result["trace"] = trace
    return result


def apply(s, request, event, root=None, saved=None):
    start = s["initial"]
    family, mode = start["family"], start["mode"]
    op = request["action"].get("op")
    action = request["action"]
    if (
        not isinstance(op, str)
        or op not in ACTIONS
        or set(action) != {"op", *ACTIONS[op]}
    ):
        return {"denied": "outside action schema"}
    if request["digest"] != digest(s["artifact"]):
        return {"denied": "stale digest"}
    if op == "finish":
        terminal(s, "failure", "finish")
        return {}
    if op == "read":
        obs = {"artifact": s["artifact"]}
        if mode == "diagnose":
            obs["rtl"] = DESIGNS[family].source(s["fault"])
        return obs
    if op == "edit":
        if mode in ("repair", "diagnose") and not s.get("inspected"):
            return {"denied": "simulate then inspect the unmodified failure"}
        if not allowed(family, mode, action["artifact"]):
            return {"denied": "invalid artifact or changed interface"}
        s.update(artifact=action["artifact"], edited=True, simulation=None)
        return {"edited": True}
    sim = s.get("simulation")
    if op in ("trace", "logs"):
        if not sim:
            return {"denied": "simulate first"}
        if op == "logs":
            return {"passed": sim["passed"], "witness": sim["witness"]}
        if not s.get("edited") and not sim["passed"] and sim["trace"]:
            s["inspected"] = True
        return {"samples": sim["trace"]}
    if op == "simulate":
        if mode in ("program", "verify") and not s.get("edited"):
            return {"denied": "edit first"}
        sim = run_case(s, request["id"], False, root, saved)
        event["evidence"] = sim
        s["simulation"] = sim
        return {k: sim[k] for k in ("job", "passed", "witness")}
    if not (
        s.get("edited")
        and sim
        and sim["passed"]
        and action["job"] == sim["job"]
        and sim["binding"]["digest"] == digest(s["artifact"])
        and sim["binding"]["episode"] == start["episode"]
        and isinstance(action["report"], str)
        and 1 <= len(action["report"].strip()) <= 1024
    ):
        terminal(s, "failure", "invalid submission")
        return {"denied": "require current passing job and report"}
    s["submission"] = {
        "binding": sim["binding"],
        "job": sim["job"],
        "report": action["report"],
        "artifact": s["artifact"],
    }
    s["seal"] = digest(s["submission"])
    s["phase"] = "submitted"
    return {"submission": s["seal"]}


def transition(s, request, root=None, recorded=None):
    require(s["phase"] == "open", "episode sealed")
    event = {"request": request}
    s["events"].append(event)
    start = s["initial"]
    before = recorded["before"] if recorded else time.time() - s["started"]
    obs = {}
    if before >= start["seconds"]:
        terminal(s, "failure", "time budget exhausted")
    elif recorded and "infrastructure" in recorded:
        event["infrastructure"] = recorded["infrastructure"]
        terminal(s, "infrastructure", event["infrastructure"])
    else:
        try:
            saved = (
                recorded.get("evidence", {}).get("records", []) if recorded else None
            )
            obs = apply(s, request, event, root, saved)
        except (Infrastructure, OSError) as exc:
            event["infrastructure"] = str(exc)
            terminal(s, "infrastructure", str(exc))
    elapsed = recorded["elapsed"] if recorded else time.time() - s["started"]
    left = start["calls"] - len(s["events"])
    if s["phase"] == "open" and (left == 0 or elapsed >= start["seconds"]):
        terminal(s, "failure", "budget exhausted")
    receipt = {
        "id": request["id"],
        "episode": start["episode"],
        "phase": s["phase"],
        "remaining": left,
        "remainingSeconds": max(0, start["seconds"] - elapsed),
        "digest": digest(s["artifact"]),
        "observation": obs,
    }
    event.update(before=before, elapsed=elapsed, receipt=receipt)
    s["pending"] = None
    return receipt


def step(root, action, expected, ident):
    require(isinstance(action, dict) and len(encode(action)) <= 32768, "invalid action")
    require(
        re.fullmatch(r"[a-zA-Z0-9_.-]{1,96}", ident)
        and re.fullmatch(r"[a-f0-9]{64}", expected),
        "invalid id or digest",
    )
    req = {"id": ident, "action": action, "digest": expected}
    with locked(root) as (_, s):
        check(s)
        for event in s["events"]:
            if event["request"]["id"] == ident:
                require(encode(req) == encode(event["request"]), "conflicting request")
                return event["receipt"]
        require(s["phase"] == "open", "episode sealed")
        require(
            s["pending"] is None or encode(s["pending"]) == encode(req),
            "retry the pending request first",
        )
        s["pending"] = req
        persist(root, s)
        result = transition(s, req, root)
        if s["phase"] == "closed":
            s["duration"] = time.time() - s["started"]
        persist(root, s)
        return result


def close(s, root=None, recorded=None):
    require(s["phase"] == "submitted", "submit before grading")
    sub = s["submission"]
    require(
        digest(sub)
        == s["seal"]
        == s["events"][-1]["receipt"]["observation"]["submission"]
        and sub["artifact"] == s["artifact"]
        and digest(sub["binding"]) == sub["job"] == s["simulation"]["job"]
        and sub["binding"]["episode"] == s["initial"]["episode"]
        and sub["binding"]["pins"] == s["pins"]
        and sub["binding"]["contract"] == digest(s["initial"])
        and s["simulation"]
        == next((e["evidence"] for e in reversed(s["events"]) if "evidence" in e), None)
        and s["simulation"]["passed"]
        and sub["binding"]["digest"] == digest(s["artifact"]),
        "invalid submission seal",
    )
    try:
        evidence = run_case(s, s["seal"], True, root, recorded)
        s["grading"] = evidence
        if evidence["passed"]:
            terminal(s, "success", "verified")
        else:
            terminal(s, "failure", "private mismatch")
    except (Infrastructure, OSError) as exc:
        terminal(s, "infrastructure", str(exc))


def summary(root, s):
    require(s["phase"] == "closed", "episode open")
    return {
        k: s["initial"][k] for k in ("episode", "task", "split", "trainingEligible")
    } | {
        "archive": str(root / "episode.json"),
        "sha256": digest(s),
        "result": s["result"],
    }


def grade(root, cancel=False):
    with locked(root) as (_, s):
        check(s)
        if s["phase"] != "closed":
            if cancel:
                require(s["phase"] == "open", "already submitted")
                s["interrupted"] = s["pending"]
                s["pending"] = None
                terminal(s, "cancelled", "operator cancelled")
            else:
                close(s, root)
            s["duration"] = time.time() - s["started"]
            persist(root, s)
        return summary(root, s)


def replay(root, pin, dest=None):
    s = load(root)
    check(s, offline=dest is None)
    start = s["initial"]
    require(
        digest(s) == pin and s["phase"] == "closed" and s["pending"] is None,
        "invalid external pin or incomplete episode",
    )
    require(
        start["split"] == "development" and start["trainingEligible"] is False,
        "invalid split",
    )
    rebuilt = init_state(start, s["pins"], s["fault"], s["private_seed"])
    require(
        start["digest"] == digest(rebuilt["artifact"])
        and all(
            start[k] == v for k, v in contract(start["family"], start["mode"]).items()
        ),
        "changed task contract",
    )
    ids = set()
    for i, event in enumerate(s["events"]):
        req = event["request"]
        require(
            req["id"] not in ids and event["before"] <= event["elapsed"],
            f"invalid request {i}",
        )
        ids.add(req["id"])
        transition(rebuilt, req, recorded=event)
        require(
            digest(rebuilt["events"][-1]) == digest(event),
            f"divergence at event {i + 1}",
        )
    if rebuilt["phase"] == "submitted":
        require(
            rebuilt["submission"] == s["submission"] and s["seal"] == rebuilt["seal"],
            "submission mismatch",
        )
        if "grading" in s:
            close(rebuilt, recorded=s["grading"]["records"])
            require(rebuilt["grading"] == s["grading"], "grade divergence")
        else:
            terminal(rebuilt, "infrastructure", s["result"]["reason"])
    elif rebuilt["phase"] == "open":
        if "interrupted" in s:
            terminal(rebuilt, "cancelled", "operator cancelled")
        elif not s["pins"]:
            terminal(rebuilt, "infrastructure", s["result"]["reason"])
    require(
        rebuilt.get("result") == s["result"] and rebuilt["artifact"] == s["artifact"],
        "outcome divergence",
    )
    if not dest:
        return summary(root, s)
    require(s["pins"] == pins(), "toolchain or implementation differs")
    require(
        s["result"]["reward"] is not None, "rerun outages and cancellations separately"
    )
    reset(
        dest,
        start["family"],
        start["mode"],
        start["seed"],
        start["calls"],
        start["seconds"],
        fault=s["fault"],
        private_seed=s["private_seed"],
        origin="replay",
    )
    remap = {}
    for i, event in enumerate(s["events"]):
        req = deepcopy(event["request"])
        action = req["action"]
        if action.get("op") == "submit" and isinstance(action.get("job"), str):
            action["job"] = remap.get(action["job"], action["job"])
        current = step(dest, action, req["digest"], req["id"])
        old = deepcopy(event["receipt"])
        for key in ("job", "submission"):
            if key in old["observation"] and key in current["observation"]:
                before = old["observation"][key]
                remap[before] = current["observation"][key]
                old["observation"][key] = remap[before]
        require(
            all(
                current[k] == old[k]
                for k in ("phase", "observation", "remaining", "digest")
            ),
            f"fresh divergence at event {i + 1}",
        )
    result = grade(dest)
    require(
        result["result"] == s["result"]
        and load(dest).get("grading", {}).get("records")
        == s.get("grading", {}).get("records"),
        "fresh grade divergence",
    )
    return dict(result, idMap=remap)


def demo(root, family, mode, seed=0, fault=None):
    r = reset(root, family, mode, seed, fault=fault, origin="scripted")
    if r["phase"] == "closed":
        return grade(root)
    s = load(root)
    artifact = solution(s["initial"], s["fault"], s["pins"]["image"])
    ops = (
        ["read"]
        + (["simulate", "trace"] if mode in ("repair", "diagnose") else [])
        + ["edit", "simulate", "submit"]
    )
    for i, op in enumerate(ops):
        action = {"op": op}
        if op == "edit":
            action["artifact"] = artifact
        if op == "submit":
            action.update(job=r["observation"]["job"], report="scripted control")
        r = step(root, action, r["digest"], f"demo-{i}")
        if r["phase"] != "open":
            break
    return grade(root)
