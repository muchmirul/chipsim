"""One controller-owned directory per episode, with atomic, idempotent transitions."""

import fcntl
import json
import os
import re
import secrets
import tempfile
import time
import uuid
from contextlib import contextmanager
from pathlib import Path

from . import fifo
from .workbench import (
    RTL,
    TARGET,
    Infrastructure,
    Workbench,
    create_project,
    digest,
    encode,
    implementation,
    manifest,
    revision,
    sha,
    tools,
    verify,
)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def save(path, obj):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        stream.write(encode(obj))
        stream.flush()
        os.fsync(stream.fileno())
    os.replace(stream.name, path)
    fd = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def reward(outcome):
    return {"success": 1, "failure": 0, "infrastructure": None, "cancelled": None}[
        outcome
    ]


def terminal(state, outcome, reason):
    state["phase"] = "closed"
    state["result"] = {
        "outcome": outcome,
        "reason": reason,
        "reward": reward(outcome),
        "calls": len(state["events"]),
        "recipe": "binary-v1",
    }


def reset(
    folder, *, seed=0, calls=12, seconds=300, transport="local", private_seed=None
):
    require(type(seed) is int and 0 <= seed < 2**32, "invalid task seed")
    require(1 <= calls <= 64 and 1 <= seconds <= 3600, "invalid budget")
    require(transport in ("local", "mcp"), "unknown transport")
    root = Path(folder).resolve()
    root.mkdir(mode=0o700)
    files = fifo.public_files()
    hashes = manifest(files)
    initial = {
        "episode": str(uuid.uuid4()),
        "task": fifo.TASK,
        "split": "development",
        "trainingEligible": False,
        "seed": seed,
        "calls": calls,
        "seconds": seconds,
        "goal": fifo.GOAL,
        "actions": fifo.ACTIONS,
        "editable": [RTL],
        "digest": hashes[RTL],
    }
    state = {
        "format": "chipsim-rl",
        "version": 1,
        "initial": initial,
        "transport": transport,
        "private_seed": secrets.randbits(64) if private_seed is None else private_seed,
        "manifest": hashes,
        "source": files[RTL],
        "phase": "open",
        "events": [],
        "pending": None,
        "implementation": implementation(),
        "revision": revision(),
        "started": time.time(),
    }
    try:
        state["tools"] = tools()
        create_project(root / "public", files)
        with Workbench(root / "public", transport) as bench:
            info = bench.call("project")
            state["inventory"] = info["toolInventorySha256"]
            state["initial_plan"] = bench.plan(hashes)
    except (Infrastructure, OSError) as error:
        terminal(state, "infrastructure", str(error))
    persist(root, state)
    return {**initial, "phase": state["phase"], "result": state.get("result")}


def persist(root, state):
    save(root / "episode.json", {"state": state, "sha256": digest(state)})


def load(root):
    data = json.loads((root / "episode.json").read_bytes())
    state = data["state"]
    require(data["sha256"] == digest(state), "episode digest mismatch")
    require(
        state["format"] == "chipsim-rl" and state["version"] == 1, "unknown episode"
    )
    return state


@contextmanager
def locked(folder):
    root = Path(folder).resolve()
    with (root / ".lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield root, load(root)


def check_runtime(s):
    if tools() != s["tools"] or implementation() != s["implementation"]:
        raise Infrastructure("toolchain or implementation changed")


def request_key(s, request):
    return "rl-" + digest([s["initial"]["episode"], request])[:40]


def accept_submission(bench, s, action):
    evidence = s.get("simulation")
    if not (
        evidence
        and evidence["passed"]
        and action["job"] == evidence["job"]
        and evidence["manifest"] == s["manifest"]
        and s.get("edited")
        and isinstance(action["report"], str)
        and 0 < len(action["report"]) <= 1024
    ):
        return False
    job = bench.call("job_status", requestId=evidence["request"])
    if (
        job.get("id") != evidence["job"]
        or job.get("run") != evidence["run"]
        or job.get("target") != TARGET
        or job.get("project") != str(bench.root)
        or job.get("state") != "completed"
        or bench.plan(s["manifest"]) != evidence["plan"]
        or bench.checks(evidence["run"]) != evidence["checks"]
    ):
        raise Infrastructure("job evidence changed")
    s["submission"] = {
        "episode": s["initial"]["episode"],
        "source": s["source"],
        "manifest": s["manifest"].copy(),
        "job": evidence["job"],
        "run": evidence["run"],
        "report": action["report"],
    }
    s["seal"] = digest(s["submission"])
    s["phase"] = "submitted"
    return True


def perform(root, s, req):
    action = req["action"]
    op = action.get("op")
    if (
        not isinstance(op, str)
        or op not in fifo.ACTIONS
        or set(action) != {"op", *fifo.ACTIONS[op]}
    ):
        return {"denied": "outside action schema"}
    if req["digest"] != s["manifest"][RTL]:
        return {"denied": "stale digest"}
    if op == "finish":
        terminal(s, "failure", op)
        return {}
    check_runtime(s)
    project = root / "public"
    hashes = s["manifest"]
    if op == "edit":
        if not s.get("inspected"):
            return {"denied": "reproduce and inspect failure first"}
        if not fifo.validate_rtl(action["text"]):
            return {"denied": "unsupported FIFO source or changed interface"}
        # A crash after file_write but before the receipt is durable can leave
        # exactly these bytes. Only the recorded pending request can resume.
        new_hash = sha(action["text"].encode())
        if req["recovering"] and sha((project / RTL).read_bytes()) == new_hash:
            hashes[RTL] = new_hash
        verify(project, hashes)
        if hashes[RTL] != new_hash:
            with Workbench(project, s["transport"]) as bench:
                bench.call(
                    "file_write",
                    path=RTL,
                    text=action["text"],
                    expectedHash=hashes[RTL],
                )
            hashes[RTL] = new_hash
        verify(project, hashes)
        s.update(source=action["text"], edited=True, simulation=None)
        return {"edited": RTL}
    verify(project, hashes)
    if op == "read":
        return {"path": RTL, "text": s["source"]}
    if op in ("trace", "logs"):
        result = s.get("simulation")
        if not result:
            return {"denied": "simulate first"}
        if op == "logs":
            return {"log": result["log"][:4096]}
        trace = fifo.trace(result["log"])
        if not s.get("edited") and not result["passed"] and trace["samples"]:
            s["inspected"] = True
        return trace
    with Workbench(project, s["transport"]) as bench:
        if op == "simulate":
            result = bench.run(
                hashes.copy(),
                request_key(s, req["id"]),
                min(s["started"] + s["initial"]["seconds"], time.time() + 40),
            )
            s["simulation"] = result
            s["events"][-1]["evidence"] = result
            return {
                "job": result["job"],
                "run": result["run"],
                "passed": result["passed"],
                "log": result["log"][:2048],
            }
        if accept_submission(bench, s, action):
            return {"submission": s["seal"]}
        terminal(s, "failure", "invalid submission")
        return {"denied": "require a current passing job and report"}


def step(folder, action, expected_digest, request_id):
    require(isinstance(action, dict) and len(encode(action)) <= 32768, "invalid action")
    require(
        isinstance(request_id, str) and re.fullmatch(r"[\w.-]{1,96}", request_id),
        "invalid request id",
    )
    require(
        isinstance(expected_digest, str) and len(expected_digest) == 64,
        "missing digest",
    )
    request = {"id": request_id, "action": action, "digest": expected_digest}
    with locked(folder) as (root, s):
        for event in s["events"]:
            if event["request"]["id"] == request_id:
                require(
                    encode(event["request"]) == encode(request),
                    "conflicting request id",
                )
                return event["receipt"]
        require(s["phase"] == "open", "episode is sealed")
        recovering = s["pending"] is not None
        if recovering:
            require(
                encode(request) == encode(s["pending"]),
                "resume the pending request first",
            )
        else:
            s["pending"] = request
            persist(root, s)
        event = {"request": request}
        s["events"].append(event)
        limit = s["initial"]
        remaining = limit["calls"] - len(s["events"])
        obs = {}
        try:
            if time.time() >= s["started"] + limit["seconds"] and not recovering:
                terminal(s, "failure", "time budget exhausted")
            else:
                obs = perform(root, s, dict(request, recovering=recovering))
        except (Infrastructure, OSError) as error:
            terminal(s, "infrastructure", str(error))
        elapsed = time.time() - s["started"]
        if s["phase"] == "open" and (not remaining or elapsed >= limit["seconds"]):
            terminal(s, "failure", "budget exhausted")
        receipt = {
            "episode": limit["episode"],
            "id": request_id,
            "digest": s["manifest"][RTL],
            "remaining": remaining,
            "remainingSeconds": max(0, limit["seconds"] - elapsed),
            "phase": s["phase"],
            "observation": obs,
        }
        event.update(receipt=receipt, elapsed=elapsed)
        s["pending"] = None
        persist(root, s)
        return receipt


def cancel(folder):
    """Operator control between actions. A solver can only finish for zero."""
    with locked(folder) as (root, s):
        require(s["phase"] == "open", "episode is sealed")
        if s["pending"]:
            req = s["pending"]
            if req["action"].get("op") == "simulate":
                with Workbench(root / "public", s["transport"]) as bench:
                    job = bench.call("job_status", requestId=request_key(s, req["id"]))
                    if job["state"] in ("running", "accepted", "queued", "starting"):
                        bench.call("job_cancel", job=job["id"])
                    s["interruptedJob"] = job
            s["interruptedRequest"] = req
            s["pending"] = None
        terminal(s, "cancelled", "operator cancelled")
        persist(root, s)


def verified_submission(s):
    sub = s["submission"]
    require(
        s["seal"] == digest(sub)
        and sub["episode"] == s["initial"]["episode"]
        and sub["manifest"] == s["manifest"]
        and sub["source"] == s["source"]
        and sha(sub["source"].encode()) == sub["manifest"][RTL],
        "invalid seal",
    )
    return sub


def record_grade(s, evidence):
    s["grading"] = evidence
    if evidence["passed"]:
        mismatch = fifo.witness(s["private_seed"], evidence["log"])
        s["witness"] = mismatch
        if mismatch is None:
            terminal(s, "success", "verified")
        else:
            terminal(s, "failure", "private mismatch")
    else:
        terminal(s, "failure", "private compilation or simulation failed")


def grade(folder, *, transferred=None):
    """Supervisor only. Never return private logs or the seed to the policy."""
    with locked(folder) as (root, s):
        if s["phase"] == "closed":
            return s["result"]
        require(s["phase"] == "submitted", "submit before grading")
        try:
            check_runtime(s)
            sub = verified_submission(s)
            if transferred is not None and transferred != sub["source"].encode():
                raise Infrastructure("submission transfer mismatch")
            files = fifo.private_files(sub["source"], s["private_seed"])
            project = root / "grader"
            if not project.exists():
                create_project(project, files)
            with Workbench(project, s["transport"]) as bench:
                evidence = bench.run(
                    manifest(files), "grade-" + s["seal"][:40], time.time() + 40
                )
            record_grade(s, evidence)
        except (Infrastructure, OSError) as error:
            terminal(s, "infrastructure", str(error))
        persist(root, s)
        return s["result"]
