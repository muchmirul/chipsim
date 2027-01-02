"""Operator-owned episode ledger and bounded, idempotent solver transactions."""

import os
import re
import secrets
import subprocess
import sys
import time
import uuid
from pathlib import Path

from chipsim_rl.episode import load, locked, persist, require
from chipsim_rl.workbench import (
    Infrastructure,
    digest,
    encode,
    implementation,
    revision,
    sha,
)
from curriculum.sandbox import pins

from . import PROFILE
from .actions import instructions, perform
from .designs import FAMILIES, design
from .grading import assess, starter


def runtime(d, library):
    own = Path(__file__).resolve().parent
    sources = [*own.glob("*.py"), own / "solver.ts", own.parent / "progressive_main.py"]
    result = {
        **pins(),
        "progressive": digest({p.name: sha(p.read_bytes()) for p in sources}),
        "python": sys.version.split()[0],
    }
    result["workbench"] = implementation()
    try:
        pin = subprocess.run(
            ["node", own / "runtime.mjs", d.family, "mapped" if library else "generic"],
            env={
                k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR") if k in os.environ
            },
            stdin=subprocess.DEVNULL,
            capture_output=True,
            text=True,
            timeout=30,
            check=True,
        ).stdout.strip()
    except (OSError, subprocess.SubprocessError) as error:
        raise Infrastructure(
            "cannot identify ChipSim runtime or required host tools"
        ) from error
    if not re.fullmatch(r"[0-9a-f]{64}", pin):
        raise Infrastructure("invalid ChipSim tool identity")
    result["toolchain"] = pin
    if d.family == "share":
        result["library"] = sha(Path(library).read_bytes()) if library else None
    return result


def finish(s, outcome, reason):
    s["phase"] = "closed"
    s["result"] = {
        "outcome": outcome,
        "reason": reason,
        "reward": 0 if outcome == "failure" else None,
        "calls": len(s["events"]),
        "recipe": "verified-progressive-v1",
    }
    s["pending"] = None


def init(d, initial, fault, private_seed, library, version):
    original = starter(d, fault)
    start = {**initial, **instructions(d, original), "manifest": digest(original)}
    start["digest"] = digest(start)
    return {
        "format": "chipsim-rl",
        "version": 1,
        "initial": start,
        "privateSeed": private_seed,
        "pins": version,
        "library": library,
        "fault": fault,
        "files": original,
        "phase": "open",
        "events": [],
        "current": None,
        "diagnosis": None,
        "probes": [],
        "pending": None,
        "digest": start["digest"],
        "choice": "parallel" if d.family == "share" else None,
    }


def reset(
    folder,
    family,
    seed=0,
    calls=12,
    seconds=300,
    *,
    library=None,
    transport="local",
    scripted=False,
    clean=False,
):
    require(type(seed) is int and 0 <= seed < 2**32, "invalid seed")
    require(
        type(calls) is int
        and 1 <= calls <= 48
        and type(seconds) is int
        and 1 <= seconds <= 3600,
        "invalid budget",
    )
    require(transport in ("local", "mcp"), "unsupported transport")
    d = design(family, seed)
    require(not clean or (family == "regression" and scripted), "invalid control")
    require(not library or family == "share", "library is for the area exercise")
    if library:
        lib = Path(library).resolve(strict=True)
        require(
            lib.is_file()
            and lib.suffix == ".lib"
            and lib.stat().st_size <= 64 * 1024**2,
            "provide a Liberty file up to 64 MiB",
        )
        library = str(lib)
    # Some repository reviews have a healthy starter. A hidden choice is
    # not derived from the public assignment seed.
    fault = (
        None
        if family == "share" or clean
        else (seed % len(d.faults) if scripted else secrets.randbelow(len(d.faults)))
    )
    if not scripted and family == "regression" and secrets.randbelow(4) == 0:
        fault = None
    folder = Path(folder).resolve()
    folder.mkdir(mode=0o700)
    initial = {
        "episode": str(uuid.uuid4()),
        "profile": PROFILE,
        "task": "review-" + family + "-v1",
        "split": "development",
        "trainingEligible": False,
        "family": family,
        "level": FAMILIES[family][0],
        "seed": seed,
        "calls": calls,
        "seconds": seconds,
        "transport": transport,
        "physical": bool(library),
    }
    s = init(d, initial, fault, secrets.randbits(64), library, {})
    s.update(
        project=digest(str(folder)),
        revision=revision(),
        origin="scripted" if scripted else "external",
    )
    try:
        s["pins"] = runtime(d, library)
    except (Infrastructure, OSError) as e:
        finish(s, "infrastructure", str(e))
    s["started"] = time.time()
    persist(folder, s)
    return public(s)


def check(s, root=None, episode=None):
    start = s["initial"]
    require(
        start.get("profile") == PROFILE
        and start.get("trainingEligible") is False
        and start.get("split") == "development",
        "unexpected progressive profile",
    )
    require(
        root is None or s["project"] == digest(str(Path(root).resolve())),
        "wrong episode directory",
    )
    require(episode is None or start["episode"] == episode, "wrong episode")
    return design(start["family"], start["seed"])


def public(s):
    return {
        **s["initial"],
        "phase": s["phase"],
        "digest": s["digest"],
        "manifest": digest(s["files"]),
        "callsLeft": s["initial"]["calls"] - len(s["events"]),
    }


def inspect(root):
    s = load(Path(root))
    check(s, root)
    return public(s)


def preflight(s, d):
    if runtime(d, s["library"]) != s["pins"]:
        raise Infrastructure("runtime or library changed")


def elapsed(s):
    return int((time.time() - s["started"]) * 1000)


def transition(d, s, request, action, recorded=None, elapsed_ms=None):
    # Invalid solver actions still consume a turn. Framework errors never
    # generate negative training labels.
    previous = s["digest"]
    require(s["phase"] == "open", "episode sealed")
    try:
        output, evidence = perform(d, s, action, request, recorded)
    except (ValueError, TypeError, KeyError) as e:
        output, evidence = {"error": str(e)[:300]}, {}
    duration = elapsed(s) if elapsed_ms is None else elapsed_ms
    left = s["initial"]["calls"] - len(s["events"]) - 1
    timed_out = duration < 0 or duration >= s["initial"]["seconds"] * 1000
    require(left >= 0, "call limit")
    if s["phase"] == "finished" or timed_out or (left == 0 and s["phase"] == "open"):
        finish(s, "failure", "time limit" if timed_out else "no submission")
        s["result"]["calls"] += 1
    response = {
        **output,
        "episode": s["initial"]["episode"],
        "request": request,
        "callsLeft": left,
        "manifest": digest(s["files"]),
        "phase": s["phase"],
    }
    s["digest"] = digest([previous, action, response])
    response["digest"] = s["digest"]
    s["events"].append(
        {
            "request": request,
            "expected": previous,
            "action": action,
            "response": response,
            "evidence": evidence,
            "elapsedMs": duration,
        }
    )
    s["pending"] = None
    return response


def step(folder, action, expected, ident, episode):
    require(
        isinstance(ident, str) and re.fullmatch(r"[A-Za-z0-9_.-]{1,96}", ident),
        "invalid request ID",
    )
    require(isinstance(episode, str) and episode, "supply the public episode ID")
    require(len(encode(action)) <= 65536, "action exceeds 64 KiB")
    with locked(folder) as (root, s):
        d = check(s, root, episode)
        for event in s["events"]:
            if event["request"] == ident:
                require(
                    event["expected"] == expected
                    and digest(event["action"]) == digest(action),
                    "request ID conflict",
                )
                return event["response"]
        require(
            s["phase"] == "open" and expected == s["digest"],
            "closed episode or stale digest",
        )
        try:
            if s["pending"] is not None:
                raise Infrastructure("interrupted transaction")
            if not 0 <= elapsed(s) < s["initial"]["seconds"] * 1000:
                finish(s, "failure", "time limit")
                persist(root, s)
                return public(s)
            preflight(s, d)
            s["pending"] = {"id": ident, "expected": expected, "action": action}
            persist(root, s)
            response = transition(d, s, ident, action)
        except (Infrastructure, OSError) as e:
            finish(s, "infrastructure", str(e))
            response = public(s)
        persist(root, s)
        return response


def rebuild(s, d, execute=False):
    start = s["initial"]
    params = {
        k: start[k]
        for k in [
            "episode",
            "profile",
            "task",
            "split",
            "trainingEligible",
            "family",
            "level",
            "seed",
            "calls",
            "seconds",
            "transport",
            "physical",
        ]
    }
    rebuilt = init(d, params, s["fault"], s["privateSeed"], s["library"], s["pins"])
    require(rebuilt["initial"] == start, "public contract differs")
    seen = set()
    for e in s["events"]:
        ident = e["request"]
        require(
            ident not in seen and e["expected"] == rebuilt["digest"],
            "invalid request chain",
        )
        seen.add(ident)
        transition(
            d,
            rebuilt,
            ident,
            e["action"],
            None if execute else e["evidence"],
            e["elapsedMs"],
        )
        require(digest(rebuilt["events"][-1]) == digest(e), "event replay diverged")
    for key in ("files", "choice", "digest", "diagnosis", "probes", "current"):
        require(digest(rebuilt[key]) == digest(s[key]), "episode state differs: " + key)
    return rebuilt


def summary(s):
    return {
        "episode": s["initial"]["episode"],
        "family": s["initial"]["family"],
        "origin": s["origin"],
        "trainingEligible": False,
        "phase": s["phase"],
        "sha256": digest(s),
        "result": s["result"],
    }


def grade(folder, cancel=False):
    with locked(folder) as (root, s):
        d = check(s, root)
        if s["phase"] == "closed":
            return summary(s)
        if s["pending"] is not None:
            finish(s, "infrastructure", "interrupted transaction")
        elif cancel:
            require(s["phase"] == "open", "cannot cancel a submission")
            finish(s, "cancelled", "operator cancelled")
        elif (
            s["phase"] == "open"
            and not 0 <= elapsed(s) < s["initial"]["seconds"] * 1000
        ):
            finish(s, "failure", "time limit")
        else:
            require(s["phase"] == "submitted", "submit before grading")
            try:
                preflight(s, d)
                rebuilt = rebuild(s, d)
                require(rebuilt["phase"] == "submitted", "no valid submission")
                result, evidence = assess(d, rebuilt)
                preflight(s, d)
                s.update(phase="closed", result=result, privateGrade=evidence)
            except (Infrastructure, OSError) as e:
                finish(s, "infrastructure", str(e))
        persist(root, s)
        return summary(s)


def replay(folder, pin, execute=False):
    s = load(Path(folder))
    require(
        s["phase"] == "closed" and not s["pending"] and digest(s) == pin,
        "external episode pin or phase differs",
    )
    d = check(s)
    if execute:
        preflight(s, d)
    rebuilt = rebuild(s, d, execute)
    if "privateGrade" in s:
        require(rebuilt["phase"] == "submitted", "missing submission")
        result, evidence = assess(d, rebuilt, None if execute else s["privateGrade"])
        require(
            digest(result) == digest(s["result"])
            and digest(evidence) == digest(s["privateGrade"]),
            "grade replay diverged",
        )
    else:
        require(
            s["result"]["reward"] in (None, 0) and s["result"]["outcome"] != "success",
            "unverified success",
        )
    return {**summary(s), "replayed": "executed" if execute else "recorded"}
